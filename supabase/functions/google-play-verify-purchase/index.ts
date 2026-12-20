import { createClient } from 'jsr:@supabase/supabase-js@2';

// Confirma no lado do Google que um purchaseToken reportado pelo cliente é de
// verdade — o cliente nunca ativa Pro sozinho, mesma regra do asaas-checkout/
// asaas-webhook (o gate real é `is_pelada_pro`/`is_member_pro`, sempre
// server-side, olhando `subscriptions.status`/`current_period_end`).
//
// Não testado de ponta a ponta: precisa de um produto real cadastrado no Play
// Console (pendência separada, `pend.js` — conta ainda não paga) e da service
// account com acesso à Play Console vinculada.
//
// Segredos exigidos (Supabase secrets, não .env — nunca chega no cliente):
//   GOOGLE_PLAY_PACKAGE_NAME        — ex: com.peladamanager.app
//   GOOGLE_PLAY_SERVICE_ACCOUNT_JSON — JSON da service account (Play Console
//     > Configurações > Acesso à API), com o papel "Ver dados financeiros" +
//     "Gerenciar pedidos e assinaturas" no mínimo.

const GOOGLE_PLAY_PACKAGE_NAME = Deno.env.get('GOOGLE_PLAY_PACKAGE_NAME')!;
const SERVICE_ACCOUNT_JSON = Deno.env.get('GOOGLE_PLAY_SERVICE_ACCOUNT_JSON')!;

const GOOGLE_PRODUCT_ID_BY_SCOPE: Record<'pelada' | 'member', string> = {
  pelada: 'pelada_pro_mensal',
  member: 'jogador_pro_mensal',
};

const supabaseAdmin = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
);

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

// ---- Autenticação de service account (JWT assinado -> access token OAuth2) ----
// Sem biblioteca: Deno tem WebCrypto nativo, e trocar por uma dependência só
// pra assinar um JWT RS256 seria peso a mais numa function que já é pequena.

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
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    }),
  });
  if (!resp.ok) throw new Error(`token do Google recusado: ${resp.status} ${await resp.text()}`);
  const json = (await resp.json()) as { access_token: string; expires_in: number };
  cachedToken = { value: json.access_token, expiresAt: Date.now() + json.expires_in * 1000 };
  return json.access_token;
}

// ---- Play Developer API ----

// subscriptionState vem em MAIÚSCULO com prefixo, ex:
// "SUBSCRIPTION_STATE_ACTIVE". Ver
// https://developers.google.com/android-publisher/api-ref/rest/v3/purchases.subscriptionsv2
interface SubscriptionPurchaseV2 {
  subscriptionState?: string;
  lineItems?: { productId: string; expiryTime?: string }[];
  acknowledgementState?: string;
  latestOrderId?: string;
  externalAccountIdentifiers?: {
    obfuscatedExternalAccountId?: string;
    obfuscatedExternalProfileId?: string;
  };
}

function mapSubscriptionState(state: string | undefined): 'active' | 'past_due' | 'canceled' | 'incomplete' {
  switch (state) {
    case 'SUBSCRIPTION_STATE_ACTIVE':
    case 'SUBSCRIPTION_STATE_IN_GRACE_PERIOD':
      return 'active';
    case 'SUBSCRIPTION_STATE_ON_HOLD':
      return 'past_due';
    case 'SUBSCRIPTION_STATE_CANCELED':
    case 'SUBSCRIPTION_STATE_EXPIRED':
      return 'canceled';
    default:
      return 'incomplete';
  }
}

async function fetchSubscriptionV2(purchaseToken: string): Promise<SubscriptionPurchaseV2> {
  const accessToken = await getAccessToken();
  const url =
    `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/` +
    `${encodeURIComponent(GOOGLE_PLAY_PACKAGE_NAME)}/purchases/subscriptionsv2/tokens/` +
    `${encodeURIComponent(purchaseToken)}`;
  const resp = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!resp.ok) throw new Error(`Play Developer API recusou o token: ${resp.status} ${await resp.text()}`);
  return (await resp.json()) as SubscriptionPurchaseV2;
}

// Acknowledgement continua sendo o endpoint v1 — a v2 é só leitura. Compra
// não confirmada em 3 dias, o Google reembolsa sozinha.
async function acknowledgeSubscription(purchaseToken: string, productId: string): Promise<void> {
  const accessToken = await getAccessToken();
  const url =
    `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/` +
    `${encodeURIComponent(GOOGLE_PLAY_PACKAGE_NAME)}/purchases/subscriptions/` +
    `${encodeURIComponent(productId)}/tokens/${encodeURIComponent(purchaseToken)}:acknowledge`;
  const resp = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: '{}',
  });
  // 400 aqui costuma ser "já confirmado" — não é motivo pra falhar a ativação,
  // que já rodou antes desta chamada.
  if (!resp.ok && resp.status !== 400) {
    console.error('[google-play-verify-purchase] acknowledge falhou', resp.status, await resp.text());
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS });
  try {
    const authHeader = req.headers.get('Authorization') ?? '';
    const supabaseUser = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_ANON_KEY')!,
      { global: { headers: { Authorization: authHeader } } }
    );
    const { data: { user }, error: userError } = await supabaseUser.auth.getUser();
    if (userError || !user) {
      return new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401, headers: CORS_HEADERS });
    }

    // Mesmo teto por conta do asaas-checkout, antes de qualquer chamada à
    // API do Google (o custo de quota que se quer evitar). Falha aberta: um
    // teto quebrado não pode travar quem já pagou de verdade.
    try {
      const { data: podeSeguir } = await supabaseAdmin.rpc('registra_chamada_e_checa_teto', {
        p_user_id: user.id,
        p_acao: 'google-play-verify-purchase',
      });
      if (podeSeguir === false) {
        return new Response(
          JSON.stringify({ error: 'Muitas tentativas seguidas — espere alguns minutos e tente de novo.' }),
          { status: 429, headers: CORS_HEADERS }
        );
      }
    } catch (throttleError) {
      console.error('teto de chamadas indisponivel, seguindo mesmo assim', throttleError);
    }

    let parsed: { scope?: string; scopeId?: string; purchaseToken?: string; productId?: string } = {};
    try {
      parsed = await req.json();
    } catch {
      return new Response(JSON.stringify({ error: 'corpo inválido (não é JSON)' }), { status: 400, headers: CORS_HEADERS });
    }
    const { scope, scopeId, purchaseToken, productId } = parsed;
    if (scope !== 'pelada' && scope !== 'member') {
      return new Response(JSON.stringify({ error: 'scope must be "pelada" or "member"' }), { status: 400, headers: CORS_HEADERS });
    }
    if (!scopeId || !purchaseToken || !productId) {
      return new Response(JSON.stringify({ error: 'scopeId, purchaseToken e productId são obrigatórios' }), { status: 400, headers: CORS_HEADERS });
    }
    // O produto comprado tem que ser o produto ESPERADO pro scope — sem isso
    // dava pra comprar o plano barato (jogador) e mandar productId/scope de
    // pelada, ativando o plano caro de graça.
    if (productId !== GOOGLE_PRODUCT_ID_BY_SCOPE[scope]) {
      return new Response(JSON.stringify({ error: 'productId não corresponde ao scope' }), { status: 400, headers: CORS_HEADERS });
    }

    // Mesma regra do asaas-checkout: Pelada Pro só o dono; Jogador Pro só a
    // própria conta.
    if (scope === 'pelada') {
      const { data: pelada } = await supabaseAdmin.from('peladas').select('owner_id').eq('id', scopeId).maybeSingle();
      if (!pelada || pelada.owner_id !== user.id) {
        return new Response(JSON.stringify({ error: 'só o dono da pelada pode assinar por ela' }), { status: 403, headers: CORS_HEADERS });
      }
    } else if (scopeId !== user.id) {
      return new Response(JSON.stringify({ error: 'só é possível assinar a própria conta' }), { status: 403, headers: CORS_HEADERS });
    }

    // Menor de 18 não assina — mesma régua do `asaas-checkout` (Código Civil,
    // `pode_assinar_por_idade`, 20260828190000). Faltava aqui, e o Android é o
    // canal majoritário: a regra valia em metade do produto.
    try {
      const { data: podeAssinar } = await supabaseAdmin.rpc('pode_assinar_por_idade', {
        p_user_id: user.id,
      });
      if (podeAssinar === false) {
        return new Response(
          JSON.stringify({
            error: 'A assinatura só pode ser contratada por maiores de 18 anos. Fale com quem é responsável por você.',
          }),
          { status: 403, headers: CORS_HEADERS }
        );
      }
    } catch (idadeError) {
      console.error('[google-play-verify-purchase] checagem de idade indisponível, seguindo', idadeError);
    }

    // Já existe assinatura VIVA de outro provedor neste escopo?
    //
    // O upsert abaixo usa `onConflict: 'scope,scope_id'` e reescreve
    // `provider` para 'google_play', deixando os campos da Asaas preenchidos.
    // Só que `asaas-cancel-subscription` só age quando `provider === 'asaas'`:
    // a cobrança antiga continuava saindo todo mês, sem nenhum caminho no app
    // para cancelá-la, e sem entrar na fila de órfãs (a pelada ainda existe).
    // Mesma guarda que o `asaas-checkout` já aprendeu a fazer.
    const { data: existente } = await supabaseAdmin
      .from('subscriptions')
      .select('provider, status')
      .eq('scope', scope)
      .eq('scope_id', scopeId)
      .maybeSingle();
    if (existente && existente.provider !== 'google_play' && existente.status !== 'canceled') {
      return new Response(
        JSON.stringify({
          error: 'Você já tem uma assinatura ativa contratada fora da Play Store. Cancele-a antes de assinar por aqui, pra não pagar duas vezes.',
        }),
        { status: 409, headers: CORS_HEADERS }
      );
    }

    let purchase: SubscriptionPurchaseV2;
    try {
      purchase = await fetchSubscriptionV2(purchaseToken);
    } catch (e) {
      console.error('[google-play-verify-purchase] falha ao consultar o Google', e);
      return new Response(JSON.stringify({ error: 'Não foi possível confirmar a compra com a Google Play agora. Tente de novo.' }), { status: 502, headers: CORS_HEADERS });
    }

    const lineItem = purchase.lineItems?.find((item) => item.productId === productId);
    if (!lineItem) {
      return new Response(JSON.stringify({ error: 'A compra não corresponde ao produto esperado.' }), { status: 400, headers: CORS_HEADERS });
    }

    // A compra tem que ser DESTA conta. O app carimba o id em
    // `obfuscatedAccountId` no `launchBillingFlow` e o Google devolve aqui.
    // Sem esta checagem, qualquer `purchaseToken` válido que caísse na mão de
    // outra pessoa podia ser vinculado à pelada dela — a única barreira era o
    // unique da coluna, isto é, quem apresentasse primeiro levava.
    //
    // Exigido, não opcional: o Play Billing ainda não processou nenhuma compra
    // real (o produto nem existe no console), então não há recibo antigo, sem
    // carimbo, para acomodar. Se um dia houver, a exceção entra aqui com data
    // de corte — nunca como "aceita quando vier vazio".
    const contaDaCompra = purchase.externalAccountIdentifiers?.obfuscatedExternalAccountId;
    if (contaDaCompra !== user.id) {
      console.error('[google-play-verify-purchase] compra de outra conta', purchaseToken, 'carimbo:', contaDaCompra ?? '(vazio)');
      return new Response(
        JSON.stringify({ error: 'Essa compra foi feita por outra conta. Entre com a conta que comprou para ativar o Pro.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const status = mapSubscriptionState(purchase.subscriptionState);

    // `expiryTime` é OBRIGATÓRIO aqui. O predicado do banco
    // (`is_pelada_pro`/`is_member_pro`) trata `current_period_end is null`
    // como "ativa sem prazo": gravar null entregaria Pro vitalício de graça
    // pra qualquer resposta da Play que viesse sem a data.
    const expiraEm = lineItem.expiryTime ? Date.parse(lineItem.expiryTime) : NaN;
    if (!Number.isFinite(expiraEm)) {
      console.error('[google-play-verify-purchase] compra sem expiryTime', purchaseToken);
      return new Response(JSON.stringify({ error: 'A Google Play não informou até quando essa compra vale. Tente de novo em instantes.' }), { status: 400, headers: CORS_HEADERS });
    }

    // 'canceled' no Google quer dizer "renovação desligada", NÃO "acabou": o
    // direito vai até `expiryTime`, e o predicado do banco já entende
    // "cancelada com período futuro" como ativa. Recusar aqui fazia quem
    // desligou a renovação e reinstalou o app perder o mês que já pagou.
    const temPeriodoVivo = expiraEm > Date.now();
    const aceita = status === 'active' || status === 'past_due' || (status === 'canceled' && temPeriodoVivo);
    if (!aceita) {
      return new Response(JSON.stringify({ error: 'A Google Play não confirma essa compra como ativa.' }), { status: 400, headers: CORS_HEADERS });
    }

    // O erro do upsert era descartado, e `google_play_purchase_token` é
    // UNIQUE: o mesmo recibo apresentado por outra pelada/conta estourava
    // 23505, a função seguia em frente, reconhecia a compra no Google e
    // respondia `ativo: true` — app mostrando Pro que o servidor não liberou.
    const { error: upsertError } = await supabaseAdmin.from('subscriptions').upsert(
      {
        scope,
        scope_id: scopeId,
        provider: 'google_play',
        google_play_purchase_token: purchaseToken,
        google_play_product_id: productId,
        // Uma linha pertence a UM provedor. Deixar id de Asaas/Stripe para
        // trás numa linha marcada como Play confunde toda consulta que
        // pergunta "quem cobra isto".
        asaas_customer_id: null,
        asaas_subscription_id: null,
        stripe_customer_id: null,
        stripe_subscription_id: null,
        status,
        trial_end: null,
        current_period_end: new Date(expiraEm).toISOString(),
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'scope,scope_id' }
    );
    if (upsertError) {
      console.error('[google-play-verify-purchase] falha ao gravar assinatura', upsertError.message);
      const jaVinculada = upsertError.code === '23505';
      return new Response(
        JSON.stringify({
          error: jaVinculada
            ? 'Essa compra já está vinculada a outra pelada ou conta.'
            : 'Não foi possível registrar a compra agora. Tente de novo em instantes.',
        }),
        { status: jaVinculada ? 409 : 500, headers: CORS_HEADERS }
      );
    }

    // Mesmo carimbo de trial gasto que a Asaas grava — sem isso, cancelar
    // pela Play e assinar de novo pela Asaas (ou vice-versa) rendia 7 dias
    // grátis de novo, do mesmo jeito que o achado de 2026-08-19.
    const { data: dono } = await supabaseAdmin.rpc('dono_do_escopo', { p_escopo: scope, p_scope_id: scopeId });
    if (dono) {
      await supabaseAdmin
        .from('pro_trials')
        .upsert({ user_id: dono, escopo: scope, origem_scope_id: scopeId }, { onConflict: 'user_id,escopo', ignoreDuplicates: true });
    }

    if (purchase.acknowledgementState !== 'ACKNOWLEDGED') {
      await acknowledgeSubscription(purchaseToken, productId);
    }

    return new Response(JSON.stringify({ ativo: true }), { headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } });
  } catch (e) {
    console.error('[google-play-verify-purchase] erro inesperado', e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : 'unknown error' }), { status: 500, headers: CORS_HEADERS });
  }
});
