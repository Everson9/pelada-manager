import { createClient } from 'jsr:@supabase/supabase-js@2';

// Rede de segurança automática pra quando o webhook falha — pedido do dono
// (2026-08-20): reenviar evento na mão pelo painel da Asaas não escala se
// vários usuários assinarem enquanto o webhook tá fora do ar por algum
// motivo (desativado sem querer, instabilidade, o que for). Roda de tempos
// em tempos, sozinho, achando checkout pago sem assinatura correspondente
// aqui e resolvendo — sem precisar de ninguém notar ou reenviar nada.
const CRON_SECRET = Deno.env.get('PLATFORM_MONITOR_CRON_SECRET')!;
const ASAAS_API_KEY = Deno.env.get('ASAAS_API_KEY')!;
const ASAAS_BASE_URL = Deno.env.get('ASAAS_BASE_URL') ?? 'https://api.asaas.com/v3';

const supabase = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
);

interface AsaasPayment {
  id: string;
  subscription?: string | null;
  customer: string;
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

// Mesma lógica de asaas-webhook/index.ts (duplicado de propósito — funções
// aqui não compartilham módulo entre si).
function dueDateToPeriodEnd(date: string | undefined | null): string | null {
  if (!date) return null;
  const raw = date.includes('T') ? date : `${date}T23:59:59Z`;
  const parsed = new Date(raw);
  return Number.isFinite(parsed.getTime()) ? parsed.toISOString() : null;
}


// Comparação de segredo em tempo constante — mesma função que o `send-push`
// já usava, repetida aqui porque estas funções não compartilham módulo. O
// token da Asaas é estático e é o ÚNICO fator de autenticação deste webhook
// (não há HMAC por payload), então vale não devolver sinal de tempo sobre
// quantos caracteres iniciais o atacante acertou.
function timingSafeEqual(a: string, b: string): boolean {
  const aBytes = new TextEncoder().encode(a);
  const bBytes = new TextEncoder().encode(b);
  if (aBytes.length !== bBytes.length) return false;
  let diff = 0;
  for (let i = 0; i < aBytes.length; i++) diff |= aBytes[i] ^ bBytes[i];
  return diff === 0;
}

Deno.serve(async (req) => {
  const cronToken = req.headers.get('x-asaas-reconcile-cron');
  if (!cronToken || !timingSafeEqual(cronToken, CRON_SECRET)) {
    return new Response('unauthorized', { status: 401 });
  }

  // Janela: pelo menos 15 min de idade (dá tempo do webhook normal
  // processar antes de a gente ir atrás na mão) e no máximo 24h (o link do
  // checkout expira sozinho em 60 min na Asaas — depois disso não tem mais
  // o que recuperar, só lixo de checkout abandonado).
  const { data: pending, error: pendingError } = await supabase
    .from('asaas_pending_checkouts')
    .select('asaas_checkout_id, scope, scope_id, created_at')
    // Só o que ainda está PENDENTE. O webhook carimba `resolved_at` quando
    // processa o checkout; sem este filtro, um checkout já resolvido (e depois
    // cancelado pelo usuário) voltava aqui a cada rodada e era reativado.
    .is('resolved_at', null)
    .lt('created_at', new Date(Date.now() - 15 * 60 * 1000).toISOString())
    .gt('created_at', new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString());

  if (pendingError) {
    return new Response(JSON.stringify({ error: pendingError.message }), { status: 500 });
  }

  let reconciled = 0;
  for (const row of pending ?? []) {
    const { data: existing } = await supabase
      .from('subscriptions')
      .select('id, status, asaas_subscription_id, updated_at')
      .eq('scope', row.scope)
      .eq('scope_id', row.scope_id)
      .maybeSingle();
    // Cancelamento POSTERIOR ao checkout é decisão do usuário, não falha de
    // webhook. Quem assina e cancela no mesmo dia, dentro da janela de 24h,
    // era reativado por esta rotina — de novo a cada execução, porque a
    // cobrança segue CONFIRMED na Asaas quando o estorno do art. 49 não roda.
    const canceladoDepoisDoCheckout =
      existing?.status === 'canceled' &&
      existing.updated_at != null &&
      Date.parse(existing.updated_at) > Date.parse(row.created_at);
    if (canceladoDepoisDoCheckout) continue;
    // Antes era `if (existing) continue`, e a linha em `subscriptions` NUNCA é
    // apagada (cancelar só vira status). Ou seja: quem já teve assinatura
    // alguma vez e reassinava era pulado pela rede de segurança — pagava, o
    // webhook falhava, e ficava sem acesso em silêncio pra sempre. Agora só
    // pula quem já tem assinatura VIVA registrada.
    const jaTemAssinaturaViva =
      existing != null && existing.status !== 'canceled' && existing.status !== 'past_due';
    if (jaTemAssinaturaViva) continue;

    const res = await fetch(`${ASAAS_BASE_URL}/payments?checkoutSession=${row.asaas_checkout_id}`, {
      headers: { access_token: ASAAS_API_KEY },
    });
    if (!res.ok) continue;
    const body = await res.json();
    const payment: AsaasPayment | undefined = body?.data?.[0];
    // Sem pagamento nenhum pra esse checkout = ninguém completou o
    // pagamento (link expirado/abandonado) — nada a recuperar, não é falha.
    if (!payment?.subscription) continue;
    // E o pagamento precisa estar LIQUIDADO. Antes bastava existir uma
    // cobrança ligada a uma assinatura: uma `PENDING`/`OVERDUE` (link aberto,
    // boleto não pago) virava Pro ativo de graça.
    if (payment.status !== 'CONFIRMED' && payment.status !== 'RECEIVED') continue;

    await supabase.from('subscriptions').upsert(
      {
        scope: row.scope,
        scope_id: row.scope_id,
        provider: 'asaas',
        asaas_customer_id: payment.customer,
        asaas_subscription_id: payment.subscription,
        status: 'active',
        trial_end: null,
        current_period_end: dueDateToPeriodEnd(payment.dueDate),
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'scope,scope_id' }
    );

    await supabase.from('subscription_payments').upsert(
      {
        scope: row.scope,
        scope_id: row.scope_id,
        asaas_subscription_id: payment.subscription,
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

    reconciled++;
  }

  return new Response(JSON.stringify({ checked: (pending ?? []).length, reconciled }), {
    headers: { 'Content-Type': 'application/json' },
  });
});
