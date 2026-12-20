import { createClient } from 'jsr:@supabase/supabase-js@2';

// Ferramenta de recuperação manual — existe porque um webhook desativado
// (achado em 2026-08-18: "Pelada Manager - Assinaturas" tava com Situação
// "Desativado" no painel Asaas, ninguém percebeu na hora de configurar)
// deixa uma assinatura paga sem NENHUM registro local, e reativar o webhook
// não reenvia os eventos que já passaram. Isso busca o estado real direto
// na Asaas e grava exatamente como o webhook teria gravado — mesmo formato
// de upsert de asaas-webhook/index.ts, propositalmente duplicado (funções
// aqui não compartilham módulo entre si).
const ASAAS_API_KEY = Deno.env.get('ASAAS_API_KEY')!;
const ASAAS_BASE_URL = Deno.env.get('ASAAS_BASE_URL') ?? 'https://api.asaas.com/v3';

// Mesmos valores que `asaas-checkout` cobra. Servem de guarda na adoção por
// e-mail abaixo: sem comparar o VALOR, uma assinatura de Jogador Pro (R$ 12)
// podia ser adotada como Pelada Pro (R$ 41).
const ASAAS_VALUE_BY_SCOPE: Record<'pelada' | 'member', number> = {
  pelada: Number(Deno.env.get('ASAAS_VALUE_PELADA') ?? '41.00'),
  member: Number(Deno.env.get('ASAAS_VALUE_MEMBER') ?? '12.00'),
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

interface AsaasSubscription {
  id: string;
  customer: string;
  status: string;
  value?: number | null;
  nextDueDate?: string;
  externalReference?: string | null;
}

interface AsaasPayment {
  id: string;
  subscription?: string | null;
  value: number;
  netValue?: number | null;
  status: string;
  billingType?: string | null;
  dueDate?: string | null;
  paymentDate?: string | null;
  confirmedDate?: string | null;
  clientPaymentDate?: string | null;
  invoiceUrl?: string | null;
}

function mapStatus(asaasStatus: string): 'active' | 'past_due' | 'incomplete' {
  const upper = asaasStatus.toUpperCase();
  if (upper === 'ACTIVE') return 'active';
  if (upper === 'OVERDUE' || upper === 'EXPIRED') return 'past_due';
  return 'incomplete';
}

// Achado 2026-08-19: endpoints diferentes da Asaas devolvem `nextDueDate` em
// formatos diferentes (às vezes "YYYY-MM-DD" puro, às vezes ISO completo com
// offset) — concatenar `T23:59:59Z` sem checar gerava data errada em
// silêncio (deu "ativa até 26/09" num teste que devia terminar 26/08).
function dueDateToPeriodEnd(nextDueDate: string | undefined | null): string | null {
  if (!nextDueDate) return null;
  const raw = nextDueDate.includes('T') ? nextDueDate : `${nextDueDate}T23:59:59Z`;
  const parsed = new Date(raw);
  return Number.isFinite(parsed.getTime()) ? parsed.toISOString() : null;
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

    // Teto por conta (`20260827160000`). Fica DEPOIS da autenticacao, pra
    // contar por pessoa, e ANTES de qualquer chamada a Asaas, que e o custo
    // que se quer evitar.
    //
    // Falha aberta de proposito: se a propria checagem der erro, a chamada
    // segue. Este e o caminho por onde entra dinheiro — um teto quebrado nao
    // pode virar uma loja fechada.
    try {
      const { data: podeSeguir } = await supabaseAdmin.rpc('registra_chamada_e_checa_teto', {
        p_user_id: user.id,
        p_acao: 'asaas-resync-subscription',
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

    const rawBody = await req.text();
    let parsed: { scope?: string; scopeId?: string } = {};
    try {
      parsed = rawBody ? JSON.parse(rawBody) : {};
    } catch {
      return new Response(JSON.stringify({ error: 'corpo inválido (não é JSON)' }), { status: 400, headers: CORS_HEADERS });
    }
    const { scope, scopeId } = parsed;
    if (scope !== 'pelada' && scope !== 'member') {
      return new Response(JSON.stringify({ error: 'scope must be "pelada" or "member"' }), { status: 400, headers: CORS_HEADERS });
    }
    if (!scopeId) {
      return new Response(JSON.stringify({ error: 'scopeId is required' }), { status: 400, headers: CORS_HEADERS });
    }

    // Mesma regra de autorização do checkout/cancel.
    if (scope === 'pelada') {
      const { data: pelada } = await supabaseAdmin.from('peladas').select('owner_id').eq('id', scopeId).maybeSingle();
      if (!pelada || pelada.owner_id !== user.id) {
        return new Response(JSON.stringify({ error: 'só o dono da pelada pode sincronizar a assinatura dela' }), { status: 403, headers: CORS_HEADERS });
      }
    } else if (scopeId !== user.id) {
      return new Response(JSON.stringify({ error: 'só é possível sincronizar a própria assinatura' }), { status: 403, headers: CORS_HEADERS });
    }

    const externalReference = `${scope}:${scopeId}`;
    const subRes = await fetch(
      `${ASAAS_BASE_URL}/subscriptions?externalReference=${encodeURIComponent(externalReference)}`,
      { headers: { access_token: ASAAS_API_KEY } }
    );
    const subBody = await subRes.json();
    if (!subRes.ok) {
      return new Response(JSON.stringify({ error: subBody?.errors?.[0]?.description ?? 'Não foi possível consultar a Asaas.' }), { status: 502, headers: CORS_HEADERS });
    }
    let subs: AsaasSubscription[] = subBody?.data ?? [];

    // Achado em 2026-08-18 testando de verdade: o checkout hospedado da
    // Asaas NÃO copia o externalReference do checkout pra dentro da
    // assinatura que ele cria — a busca acima sempre vem vazia pra
    // assinatura vinda de checkout. Sem outro jeito de saber o e-mail que a
    // pessoa digitou na Asaas, o fallback é achar o cliente Asaas pelo
    // e-mail da própria conta aqui (supabaseUser.auth.getUser().email) e
    // pegar a assinatura mais recente dele. Só funciona quando o e-mail
    // bate nos dois lados — normal, é o que a pessoa mais provavelmente
    // digita lá.
    let sub: AsaasSubscription | undefined = subs[subs.length - 1];
    if (!sub && user.email) {
      const custRes = await fetch(`${ASAAS_BASE_URL}/customers?email=${encodeURIComponent(user.email)}`, {
        headers: { access_token: ASAAS_API_KEY },
      });
      const custBody = await custRes.json();
      const customerId: string | undefined = custRes.ok ? custBody?.data?.[0]?.id : undefined;
      if (customerId) {
        const bySubRes = await fetch(`${ASAAS_BASE_URL}/subscriptions?customer=${customerId}`, {
          headers: { access_token: ASAAS_API_KEY },
        });
        const bySubBody = await bySubRes.json();
        subs = bySubRes.ok ? bySubBody?.data ?? [] : [];
        // Só assinatura SEM dono declarado pode ser adotada aqui.
        //
        // Antes pegava a mais recente da conta, de QUALQUER escopo. O dono que
        // tinha Jogador Pro (R$12) e clicava "sincronizar" dentro da pelada
        // reescrevia o `externalReference` da assinatura paga pra
        // `pelada:<id>` — ou seja, desbloqueava Pelada Pro (R$41) de graça e,
        // pior, quebrava a correlação: os webhooks seguintes passavam a
        // resolver pro escopo errado e eram descartados, deixando o assinante
        // pagante sem acesso.
        // Duas condições, não uma. `externalReference` vazio NÃO é sinal de
        // "assinatura deste escopo": o checkout hospedado nunca copia esse
        // campo, então TODA assinatura vinda de checkout nasce sem dono
        // declarado — inclusive a de R$ 12 do Jogador Pro. O filtro sozinho
        // deixava o dono adotar a assinatura barata como Pelada Pro (R$ 41),
        // e ainda carimbava `externalReference='pelada:<id>'` nela. O valor é
        // o que distingue um plano do outro na Asaas.
        const valorEsperado = ASAAS_VALUE_BY_SCOPE[scope];
        const semDono = subs.filter(
          (s) => !s.externalReference && Number(s.value ?? 0) === valorEsperado
        );
        sub = semDono[semDono.length - 1];
        // Autocura: grava o externalReference certo direto na Asaas, assim
        // a cobrança do mês que vem já chega com o campo preenchido e o
        // webhook normal resolve sozinho, sem precisar desse resync de novo.
        if (sub && !sub.externalReference) {
          await fetch(`${ASAAS_BASE_URL}/subscriptions/${sub.id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', access_token: ASAAS_API_KEY },
            body: JSON.stringify({ externalReference }),
          });
        }
      }
    }
    if (!sub) {
      return new Response(JSON.stringify({ error: 'Nenhuma assinatura encontrada na Asaas pra essa conta.' }), { status: 404, headers: CORS_HEADERS });
    }

    // A assinatura não pode já pertencer a OUTRO escopo. `asaas_subscription_id`
    // é unique: sem esta checagem o upsert falhava em silêncio (o erro nunca
    // era lido) e a função respondia "sincronizado" pra um usuário que
    // continuava sem acesso.
    const { data: donoAtual } = await supabaseAdmin
      .from('subscriptions')
      .select('scope, scope_id')
      .eq('asaas_subscription_id', sub.id)
      .maybeSingle();
    if (donoAtual && !(donoAtual.scope === scope && donoAtual.scope_id === scopeId)) {
      return new Response(
        JSON.stringify({ error: 'Essa assinatura já está vinculada a outra pelada ou conta.' }),
        { status: 409, headers: CORS_HEADERS }
      );
    }

    const { error: upsertError } = await supabaseAdmin.from('subscriptions').upsert(
      {
        scope,
        scope_id: scopeId,
        provider: 'asaas',
        asaas_customer_id: sub.customer,
        asaas_subscription_id: sub.id,
        status: mapStatus(sub.status),
        trial_end: null,
        current_period_end: dueDateToPeriodEnd(sub.nextDueDate),
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'scope,scope_id' }
    );
    if (upsertError) {
      return new Response(JSON.stringify({ error: upsertError.message }), { status: 500, headers: CORS_HEADERS });
    }

    const paymentsRes = await fetch(`${ASAAS_BASE_URL}/payments?subscription=${sub.id}`, {
      headers: { access_token: ASAAS_API_KEY },
    });
    const paymentsBody = await paymentsRes.json();
    const payments: AsaasPayment[] = paymentsRes.ok ? paymentsBody?.data ?? [] : [];
    for (const payment of payments) {
      await supabaseAdmin.from('subscription_payments').upsert(
        {
          scope,
          scope_id: scopeId,
          asaas_subscription_id: sub.id,
          asaas_payment_id: payment.id,
          value: payment.value,
          net_value: payment.netValue ?? null,
          status: payment.status,
          billing_type: payment.billingType ?? null,
          due_date: payment.dueDate ?? null,
          // Mesmo motivo do asaas-webhook: cartao confirmado so tem
        // `confirmedDate`/`clientPaymentDate`; `paymentDate` chega na liquidacao.
        payment_date: payment.paymentDate ?? payment.confirmedDate ?? payment.clientPaymentDate ?? null,
          invoice_url: payment.invoiceUrl ?? null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'asaas_payment_id' }
      );
    }

    return new Response(JSON.stringify({ synced: true, status: mapStatus(sub.status), paymentsSynced: payments.length }), {
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : 'unknown error' }), {
      status: 500,
      headers: CORS_HEADERS,
    });
  }
});
