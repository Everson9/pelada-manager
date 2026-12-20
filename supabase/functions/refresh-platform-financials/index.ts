import { createClient } from 'jsr:@supabase/supabase-js@2';

const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, { auth: { autoRefreshToken: false, persistSession: false } });

// A Asaas é o único provedor desde 2026-08-21, quando a Stripe foi aposentada
// (migration 20260821050000): nenhuma das linhas `provider='stripe'` que
// sobraram era cobrança real — todas viraram cortesia permanente, e a
// migration falha se alguma não-cortesia aparecer. Com isso saíram daqui o
// laço de `subscriptions.retrieve()` (que só produzia chamada falha pra cada
// sentinela `comp_*`) e o `invoices.list({ limit: 100 })`, que travava em 100
// faturas por não paginar.
const ASAAS_VALUE_BY_SCOPE: Record<'pelada' | 'member', number> = {
  pelada: Number(Deno.env.get('ASAAS_VALUE_PELADA') ?? '41.00'),
  member: Number(Deno.env.get('ASAAS_VALUE_MEMBER') ?? '12.00'),
};
const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Content-Type': 'application/json' };

function json(body: Record<string, unknown>, status = 200) { return new Response(JSON.stringify(body), { status, headers }); }
function monthStart() { const now = new Date(); return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)); }

async function requirePlatformAdmin(authHeader: string) {
  const caller = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authHeader } }, auth: { autoRefreshToken: false, persistSession: false } });
  const { data: { user }, error: userError } = await caller.auth.getUser();
  if (userError || !user) return false;
  const { data, error } = await caller.rpc('is_platform_admin');
  return !error && data === true;
}

// A Asaas entrega o líquido pronto em cada pagamento —
// `subscription_payments.net_value` foi gravado pelo webhook com o valor que
// a própria Asaas calculou (`value - net_value` = taxa). Não precisa chamar a
// API da Asaas de novo aqui, só somar o que já está no nosso banco.
async function asaasFinancials(periodStart: Date) {
  const periodStartStr = periodStart.toISOString().slice(0, 10);

  // Cortesia fora da conta: `is_comp` é liberação manual, ninguém paga por
  // ela. Contar como MRR inventa receita recorrente que não existe — e é
  // justamente o número que decide quando abrir MEI (gatilho de faturamento
  // registrado no STATE), então inflar aqui tem consequência fora do app.
  // Elas continuam aparecendo na aba Assinaturas com o selo CORTESIA/TESTE;
  // o que sai é só a contribuição pra receita.
  // Paginado: o PostgREST corta em 1000 linhas por padrão, SEM erro. Passando
  // de mil assinaturas, o MRR simplesmente passaria a mentir para baixo — e é
  // esse número que serve de gatilho de faturamento. Mesmo motivo pelo qual o
  // `limit: 100` da Stripe saiu daqui.
  const PAGINA = 1000;
  const subs: { scope: string; status: string; is_comp: boolean | null }[] = [];
  for (let inicio = 0; ; inicio += PAGINA) {
    const { data: pagina, error: subsError } = await supabaseAdmin
      .from('subscriptions')
      .select('scope, status, is_comp')
      .eq('provider', 'asaas')
      .order('id', { ascending: true })
      .range(inicio, inicio + PAGINA - 1);
    if (subsError) throw subsError;
    subs.push(...((pagina ?? []) as typeof subs));
    if (!pagina || pagina.length < PAGINA) break;
  }

  let mrr = 0, active = 0;
  for (const row of subs ?? []) {
    if (row.status !== 'active' || row.is_comp === true) continue;
    active += 1;
    const scope = row.scope as 'pelada' | 'member';
    mrr += Math.round((ASAAS_VALUE_BY_SCOPE[scope] ?? 0) * 100);
  }

  // Mesma paginação, mesmo motivo: mil cobranças num mês deixaria o bruto,
  // as taxas e os estornos todos truncados sem aviso.
  const payments: { value: number | null; net_value: number | null; status: string | null; payment_date: string | null; updated_at: string | null }[] = [];
  for (let inicio = 0; ; inicio += PAGINA) {
    const { data: pagina, error: paymentsError } = await supabaseAdmin
      .from('subscription_payments')
      .select('value, net_value, status, payment_date, updated_at')
      .or(`payment_date.gte.${periodStartStr},updated_at.gte.${periodStart.toISOString()}`)
      .order('asaas_payment_id', { ascending: true })
      .range(inicio, inicio + PAGINA - 1);
    if (paymentsError) throw paymentsError;
    payments.push(...((pagina ?? []) as typeof payments));
    if (!pagina || pagina.length < PAGINA) break;
  }

  let gross = 0, fees = 0, refunds = 0;
  for (const payment of payments ?? []) {
    const valueCents = Math.round(Number(payment.value) * 100);
    const status = (payment.status ?? '').toUpperCase();
    // 'CONFIRMED' é cartão aprovado na hora; 'RECEIVED' é quando o dinheiro
    // efetivamente cai (Pix/boleto) — os dois contam como recebido de
    // verdade, igual ao filtro `status: 'paid'` que já se usa pro Stripe.
    // 'REFUNDED' também já foi recebido antes (o webhook sobrescreve o
    // status na mesma linha, `payment_date` continua com a data original do
    // recebimento) — não é `else if` porque gross/refund são dois eventos
    // independentes, cada um com sua própria data. Achado 2026-08-20: um
    // pagamento recebido e estornado no mesmo mês estava contando só o
    // refund e nada no gross, dobrando o prejuízo aparente.
    if ((status === 'CONFIRMED' || status === 'RECEIVED' || status === 'REFUNDED') && payment.payment_date && payment.payment_date >= periodStartStr) {
      gross += valueCents;
      const netCents = payment.net_value != null ? Math.round(Number(payment.net_value) * 100) : valueCents;
      fees += Math.max(0, valueCents - netCents);
    }
    if (status === 'REFUNDED' && payment.updated_at >= periodStart.toISOString()) {
      refunds += valueCents;
    }
  }

  return { gross, fees, refunds, mrr, active };
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers });
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  if (!await requirePlatformAdmin(request.headers.get('Authorization') ?? '')) return json({ error: 'forbidden' }, 403);

  try {
    const start = monthStart();

    let gross = 0, fees = 0, refunds = 0, mrr = 0, active = 0;
    const currency = 'brl';
    // `trialing` deixou de ser contado quando a Stripe saiu: quem está nos 7
    // dias grátis da Asaas fica com `status='active'` no nosso banco desde o
    // começo (a Asaas não expõe um status de teste separado), então o número
    // seria sempre zero. A coluna continua no snapshot pro histórico antigo
    // não mudar de forma.
    const trialing = 0;

    // Diferente do laço antigo da Stripe, aqui uma falha derruba o refresh:
    // a Asaas é a única fonte agora, e gravar um snapshot zerado seria pior
    // que não gravar — apareceria no /admin como "receita zero" em vez de
    // "não consegui coletar".
    const asaas = await asaasFinancials(start);
    gross += asaas.gross;
    fees += asaas.fees;
    refunds += asaas.refunds;
    mrr += asaas.mrr;
    active += asaas.active;

    const periodStart = start.toISOString().slice(0, 10);
    const { error: upsertError } = await supabaseAdmin.from('platform_financial_snapshots').upsert({
      period_start: periodStart, currency, gross_cents: gross, stripe_fees_cents: fees,
      refunds_cents: refunds, net_cents: gross - fees - refunds, mrr_cents: mrr,
      active_subscriptions: active, trialing_subscriptions: trialing, collected_at: new Date().toISOString(),
    }, { onConflict: 'period_start,currency' });
    if (upsertError) throw upsertError;
    return json({ ok: true });
  } catch (error) {
    console.error('Could not refresh platform financials', error instanceof Error ? error.message : 'unknown error');
    return json({ error: 'financials_unavailable' }, 502);
  }
});
