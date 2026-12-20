import { createClient } from 'jsr:@supabase/supabase-js@2';

// Revalidador das assinaturas do Google Play.
//
// Por que existe: a `google-play-verify-purchase` grava `current_period_end`
// com o `expiryTime` do período comprado (~30 dias) e nunca mais toca na
// linha. Como `is_pelada_pro`/`is_member_pro` exigem `current_period_end >
// now()`, a assinatura MORRIA sozinha na primeira renovação — o Google cobrava
// o mês 2, o cliente pagava, e o app tirava o Pro. Pelo mesmo buraco, no
// sentido inverso, um cancelamento, reembolso ou `REVOKED` feito na Play nunca
// chegava aqui: o acesso continuava até a data antiga.
//
// O jeito ideal é RTDN (notificação em tempo real por Pub/Sub). Isto é o
// caminho barato e sem infraestrutura nova: uma varredura diária que
// reconsulta cada assinatura viva na Play Developer API e regrava status e
// validade. Some minutos de atraso, não dias — e não depende de o Google
// conseguir entregar uma notificação.
//
// Secrets (os MESMOS da verify-purchase):
//   GOOGLE_PLAY_PACKAGE_NAME
//   GOOGLE_PLAY_SERVICE_ACCOUNT_JSON
// Sem eles a função sai limpa, sem erro: enquanto o Play Billing não estiver
// ligado de verdade, não há nada para revalidar e um alarme diário seria só
// ruído.

const GOOGLE_PLAY_PACKAGE_NAME = Deno.env.get('GOOGLE_PLAY_PACKAGE_NAME') ?? '';
const SERVICE_ACCOUNT_JSON = Deno.env.get('GOOGLE_PLAY_SERVICE_ACCOUNT_JSON') ?? '';
const CRON_SECRET = Deno.env.get('PLATFORM_MONITOR_CRON_SECRET') ?? '';

const supabase = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
);

// Comparação de segredo em tempo constante, igual ao `send-push` e ao webhook
// da Asaas.
function timingSafeEqual(a: string, b: string): boolean {
  const aBytes = new TextEncoder().encode(a);
  const bBytes = new TextEncoder().encode(b);
  if (aBytes.length !== bBytes.length) return false;
  let diff = 0;
  for (let i = 0; i < aBytes.length; i++) diff |= aBytes[i] ^ bBytes[i];
  return diff === 0;
}

// ---- Autenticação de service account (JWT RS256 -> access token) ----
// Duplicado da `google-play-verify-purchase` de propósito: functions deste
// projeto não compartilham módulo entre si (não há `_shared/`).

function base64UrlEncode(bytes: ArrayBuffer | Uint8Array): string {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let str = '';
  for (const b of arr) str += String.fromCharCode(b);
  return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function pemToPkcs8(pem: string): ArrayBuffer {
  const clean = pem
    .replace(/-----BEGIN PRIVATE KEY-----/, '')
    .replace(/-----END PRIVATE KEY-----/, '')
    .replace(/\s+/g, '');
  const raw = atob(clean);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes.buffer;
}

let cachedToken: { value: string; expiresAt: number } | null = null;

async function getAccessToken(): Promise<string> {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 30_000) return cachedToken.value;

  const account = JSON.parse(SERVICE_ACCOUNT_JSON) as { client_email: string; private_key: string };
  const nowSec = Math.floor(Date.now() / 1000);
  const header = { alg: 'RS256', typ: 'JWT' };
  const claims = {
    iss: account.client_email,
    scope: 'https://www.googleapis.com/auth/androidpublisher',
    aud: 'https://oauth2.googleapis.com/token',
    iat: nowSec,
    exp: nowSec + 3600,
  };
  const encHeader = base64UrlEncode(new TextEncoder().encode(JSON.stringify(header)));
  const encClaims = base64UrlEncode(new TextEncoder().encode(JSON.stringify(claims)));
  const signingInput = `${encHeader}.${encClaims}`;

  const key = await crypto.subtle.importKey(
    'pkcs8',
    pemToPkcs8(account.private_key),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(signingInput));
  const jwt = `${signingInput}.${base64UrlEncode(signature)}`;

  const resp = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }),
  });
  if (!resp.ok) throw new Error(`token do Google recusado: ${resp.status} ${await resp.text()}`);
  const json = (await resp.json()) as { access_token: string; expires_in: number };
  cachedToken = { value: json.access_token, expiresAt: Date.now() + json.expires_in * 1000 };
  return json.access_token;
}

interface SubscriptionPurchaseV2 {
  subscriptionState?: string;
  lineItems?: { productId: string; expiryTime?: string }[];
}

// Mesmo mapeamento da verify-purchase, e pela mesma razão: no Google,
// CANCELED quer dizer "renovação desligada", não "acabou" — o direito vai até
// `expiryTime`, e o predicado do banco entende "cancelada com período futuro"
// como ativa.
function mapSubscriptionState(state: string | undefined): 'active' | 'past_due' | 'canceled' | 'incomplete' {
  switch (state) {
    case 'SUBSCRIPTION_STATE_ACTIVE':
    case 'SUBSCRIPTION_STATE_IN_GRACE_PERIOD':
      return 'active';
    case 'SUBSCRIPTION_STATE_ON_HOLD':
    case 'SUBSCRIPTION_STATE_PAUSED':
      return 'past_due';
    case 'SUBSCRIPTION_STATE_CANCELED':
    case 'SUBSCRIPTION_STATE_EXPIRED':
      return 'canceled';
    default:
      return 'incomplete';
  }
}

Deno.serve(async (req) => {
  const token = req.headers.get('x-google-play-refresh-cron');
  if (!CRON_SECRET || !token || !timingSafeEqual(token, CRON_SECRET)) {
    return new Response('unauthorized', { status: 401 });
  }

  if (!GOOGLE_PLAY_PACKAGE_NAME || !SERVICE_ACCOUNT_JSON) {
    // Play Billing ainda não ligado (falta a conta do Play Console e os
    // secrets). Sair calado é proposital: alarme diário por algo que ninguém
    // pode resolver hoje é o jeito de ensinar a ignorar alarme.
    return new Response(JSON.stringify({ pulado: 'secrets do Google Play ausentes' }), {
      headers: { 'Content-Type': 'application/json' },
    });
  }

  try {
    // Tudo que ainda pode mudar de estado. `canceled` com período já vencido
    // não volta atrás — deixar de fora evita bater na API por linha morta.
    const { data: linhas, error: readError } = await supabase
      .from('subscriptions')
      .select('id, scope, scope_id, status, google_play_purchase_token, google_play_product_id, current_period_end')
      .eq('provider', 'google_play')
      .not('google_play_purchase_token', 'is', null)
      .or(`status.neq.canceled,current_period_end.gt.${new Date().toISOString()}`);
    if (readError) throw readError;

    let conferidas = 0;
    let atualizadas = 0;
    const falhas: string[] = [];

    for (const linha of linhas ?? []) {
      conferidas += 1;
      try {
        const accessToken = await getAccessToken();
        const url =
          `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/` +
          `${encodeURIComponent(GOOGLE_PLAY_PACKAGE_NAME)}/purchases/subscriptionsv2/tokens/` +
          `${encodeURIComponent(linha.google_play_purchase_token as string)}`;
        const resp = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
        if (!resp.ok) {
          falhas.push(`${linha.scope}/${linha.scope_id}: HTTP ${resp.status}`);
          continue;
        }
        const compra = (await resp.json()) as SubscriptionPurchaseV2;

        const item =
          compra.lineItems?.find((i) => i.productId === linha.google_play_product_id) ?? compra.lineItems?.[0];
        const expira = item?.expiryTime ? Date.parse(item.expiryTime) : NaN;
        if (!Number.isFinite(expira)) {
          // Nunca gravar `current_period_end` nulo: o predicado do banco lê
          // período nulo como "ativa sem prazo", ou seja, Pro vitalício de
          // graça. Sem data confiável, a linha fica como está.
          falhas.push(`${linha.scope}/${linha.scope_id}: resposta sem expiryTime`);
          continue;
        }

        const status = mapSubscriptionState(compra.subscriptionState);
        const fimNovo = new Date(expira).toISOString();
        const mudou = status !== linha.status || fimNovo !== linha.current_period_end;
        if (!mudou) continue;

        const { error: updateError } = await supabase
          .from('subscriptions')
          .update({ status, current_period_end: fimNovo, updated_at: new Date().toISOString() })
          .eq('id', linha.id);
        if (updateError) {
          falhas.push(`${linha.scope}/${linha.scope_id}: ${updateError.message}`);
          continue;
        }
        atualizadas += 1;
      } catch (e) {
        falhas.push(`${linha.scope}/${linha.scope_id}: ${e instanceof Error ? e.message : 'erro'}`);
      }
    }

    if (falhas.length > 0) {
      console.error('[google-play-refresh-subscriptions] falhas:', falhas.join(' | '));
    }
    return new Response(JSON.stringify({ conferidas, atualizadas, falhas: falhas.length }), {
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (e) {
    console.error('[google-play-refresh-subscriptions] erro inesperado', e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : 'unknown error' }), { status: 500 });
  }
});
