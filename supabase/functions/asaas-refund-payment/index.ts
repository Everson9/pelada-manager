import { createClient } from 'jsr:@supabase/supabase-js@2';

// Reembolso manual de um pagamento Asaas já cobrado, disparado pelo dono
// direto do /admin — sem isto, a única forma era entrar no painel da Asaas.
// Cancelar assinatura (asaas-cancel-subscription) só para cobranças
// FUTURAS; isto reembolsa uma cobrança PASSADA específica (pedido do
// dono, 2026-08-20 — necessário pra CDC art. 49 quando alguém pede
// reembolso depois do período de teste, ou por decisão comercial).
const ASAAS_API_KEY = Deno.env.get('ASAAS_API_KEY')!;
const ASAAS_BASE_URL = Deno.env.get('ASAAS_BASE_URL') ?? 'https://api.asaas.com/v3';

const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
const supabaseAdmin = createClient(supabaseUrl, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

async function requirePlatformAdmin(authHeader: string): Promise<{ id: string } | null> {
  const caller = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authHeader } } });
  const { data: { user }, error: userError } = await caller.auth.getUser();
  if (userError || !user) return null;
  const { data, error } = await caller.rpc('is_platform_admin');
  return !error && data === true ? { id: user.id } : null;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS });
  try {
    const admin = await requirePlatformAdmin(req.headers.get('Authorization') ?? '');
    if (!admin) {
      return new Response(JSON.stringify({ error: 'forbidden' }), { status: 403, headers: CORS_HEADERS });
    }

    const rawBody = await req.text();
    let parsed: { asaasPaymentId?: string } = {};
    try {
      parsed = rawBody ? JSON.parse(rawBody) : {};
    } catch {
      return new Response(JSON.stringify({ error: 'corpo inválido (não é JSON)' }), { status: 400, headers: CORS_HEADERS });
    }
    const { asaasPaymentId } = parsed;
    if (!asaasPaymentId) {
      return new Response(JSON.stringify({ error: 'asaasPaymentId is required' }), { status: 400, headers: CORS_HEADERS });
    }

    // Claim atômico ANTES de chamar a Asaas. Do outro lado tem dinheiro
    // saindo: a trava do /admin é de tela, e tela não segura duplo clique,
    // duas abas nem retentativa de rede. Quem conseguir inserir estorna; o
    // segundo recebe a violação de chave e para aqui.
    const { error: lockError } = await supabaseAdmin
      .from('asaas_refund_locks')
      .insert({ asaas_payment_id: asaasPaymentId, requested_by: admin.id });
    if (lockError) {
      if (lockError.code === '23505') {
        return new Response(
          JSON.stringify({ error: 'Esta cobrança já teve um reembolso solicitado. Confira o extrato antes de tentar de novo.' }),
          { status: 409, headers: CORS_HEADERS }
        );
      }
      // Não dá pra garantir unicidade: recusa em vez de arriscar estorno
      // duplo. Devolver dinheiro duas vezes não tem desfazer.
      return new Response(
        JSON.stringify({ error: 'Não foi possível garantir que o reembolso não seria duplicado. Tente de novo em instantes.' }),
        { status: 503, headers: CORS_HEADERS }
      );
    }

    const res = await fetch(`${ASAAS_BASE_URL}/payments/${asaasPaymentId}/refund`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', access_token: ASAAS_API_KEY },
    });
    const body = await res.json();
    if (!res.ok) {
      // O estorno NÃO aconteceu — libera o claim, senão a cobrança fica
      // travada pra sempre sem nunca ter sido devolvida. Se a liberação
      // também falhar, o registro fica: preso é recuperável na mão, estorno
      // duplo não é.
      const { error: unlockError } = await supabaseAdmin
        .from('asaas_refund_locks')
        .delete()
        .eq('asaas_payment_id', asaasPaymentId);
      if (unlockError) {
        console.error('[asaas-refund-payment] estorno falhou E o claim nao pode ser liberado — destravar na mao', asaasPaymentId, unlockError.message);
      }
      return new Response(JSON.stringify({ error: body?.errors?.[0]?.description ?? 'Não foi possível reembolsar agora.' }), {
        status: 502,
        headers: CORS_HEADERS,
      });
    }

    // Não espera o webhook PAYMENT_REFUNDED — atualiza a linha na hora pra
    // UI responder de imediato, mesmo padrão do asaas-cancel-subscription.
    // O webhook que chega depois só reconfirma o mesmo estado (upsert
    // idempotente por asaas_payment_id).
    const { data: pagamento } = await supabaseAdmin
      .from('subscription_payments')
      .select('scope, scope_id, asaas_subscription_id')
      .eq('asaas_payment_id', asaasPaymentId)
      .maybeSingle();

    await supabaseAdmin
      .from('subscription_payments')
      .update({ status: 'REFUNDED', updated_at: new Date().toISOString() })
      .eq('asaas_payment_id', asaasPaymentId);

    // O acesso também cai aqui, e não só quando o `PAYMENT_REFUNDED` chegar.
    // O webhook faz isso desde 20260821, mas se ele falhar (ou for descartado)
    // o dono devolvia o dinheiro e a pelada seguia Pro — renovando, porque a
    // assinatura continuava viva. Só a assinatura VIGENTE é encerrada: um
    // estorno de cobrança antiga não derruba a assinatura nova.
    if (pagamento?.scope && pagamento.scope_id) {
      const { data: vigente } = await supabaseAdmin
        .from('subscriptions')
        .select('asaas_subscription_id')
        .eq('scope', pagamento.scope)
        .eq('scope_id', pagamento.scope_id)
        .maybeSingle();
      const deOutraAssinatura =
        vigente?.asaas_subscription_id &&
        pagamento.asaas_subscription_id &&
        vigente.asaas_subscription_id !== pagamento.asaas_subscription_id;
      if (!deOutraAssinatura) {
        const { error: cancelError } = await supabaseAdmin
          .from('subscriptions')
          .update({
            status: 'canceled',
            current_period_end: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          })
          .eq('scope', pagamento.scope)
          .eq('scope_id', pagamento.scope_id);
        if (cancelError) {
          console.error('[asaas-refund-payment] dinheiro devolvido mas o acesso NAO foi encerrado — encerrar na mao', asaasPaymentId, cancelError.message);
        }
      }
    }

    return new Response(JSON.stringify({ refunded: true }), {
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : 'unknown error' }), {
      status: 500,
      headers: CORS_HEADERS,
    });
  }
});
