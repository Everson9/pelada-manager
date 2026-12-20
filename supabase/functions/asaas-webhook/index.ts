import { createClient } from 'jsr:@supabase/supabase-js@2';

// Deployed com --no-verify-jwt (a Asaas chama direto, sem JWT do Supabase) —
// igual ao stripe-webhook. Autenticação real é comparar o header
// `asaas-access-token` com um token fixo que a gente escolhe e cadastra dos
// dois lados (aqui como secret, lá em Integrações > Webhooks). Diferente do
// Stripe: não é assinatura HMAC por payload, é token estático — mais simples
// de verificar, mas se vazar precisa trocar na mão nos dois lugares.
const WEBHOOK_TOKEN = Deno.env.get('ASAAS_WEBHOOK_TOKEN')!;

const supabase = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
);

interface AsaasSubscription {
  id: string;
  customer: string;
  status: string;
  nextDueDate?: string;
  externalReference?: string | null;
  checkoutSession?: string | null;
}

interface AsaasPayment {
  id: string;
  subscription?: string | null;
  customer?: string;
  checkoutSession?: string | null;
  value: number;
  netValue?: number | null;
  status: string;
  billingType?: string | null;
  dueDate?: string | null;
  paymentDate?: string | null;
  // Cartao confirmado nao traz `paymentDate` — a Asaas so preenche esse campo
  // quando o dinheiro liquida (D+30). Quem marca "foi pago agora" e
  // `confirmedDate`/`clientPaymentDate`. Sem eles, o financeiro do /admin nao
  // conta a entrada e um estorno no mesmo mes vira prejuizo sozinho.
  confirmedDate?: string | null;
  clientPaymentDate?: string | null;
  invoiceUrl?: string | null;
}

// Status da Asaas confirmados na doc: 'ACTIVE' é o único valor visto em
// exemplo de webhook — o resto é inferência defensiva. O evento
// (created/updated vs deleted/inactivated) manda mais que o campo `status`
// pra decidir cancelamento, então esse mapa só cobre o caminho feliz.
function mapStatus(asaasStatus: string): 'active' | 'past_due' | 'incomplete' {
  const upper = asaasStatus.toUpperCase();
  if (upper === 'ACTIVE') return 'active';
  if (upper === 'OVERDUE' || upper === 'EXPIRED') return 'past_due';
  return 'incomplete';
}

type Resolved = { scope: 'pelada' | 'member'; scopeId: string };

async function resolveScopeByCheckout(checkoutSessionId: string, customerId?: string | null): Promise<Resolved | null> {
  const { data } = await supabase
    .from('asaas_pending_checkouts')
    .select('scope, scope_id')
    .eq('asaas_checkout_id', checkoutSessionId)
    .maybeSingle();
  if (!data) return null;
  // Marca como resolvido: enquanto essa linha estiver pendente, o
  // `asaas-checkout` devolve o link antigo em vez de abrir um novo. Sem isso a
  // trava anti-cobrança-dupla nunca liberaria, e o usuário ficaria preso ao
  // checkout velho por uma hora mesmo depois de tudo dar certo.
  await supabase
    .from('asaas_pending_checkouts')
    .update({ resolved_at: new Date().toISOString() })
    .eq('asaas_checkout_id', checkoutSessionId)
    .is('resolved_at', null);

  // Grava o cliente da Asaas na linha do checkout. Sem isto,
  // `resolveScopeByCustomer` (o ÚLTIMO recurso de correlação) era código
  // morto: ninguém nunca escrevia `asaas_customer_id`, então a consulta dele
  // sempre voltava vazia e um pagamento sem `checkoutSession` nem
  // `externalReference` ficava sem dono. O `customer` só existe depois que a
  // Asaas processa o pagamento, por isso ele chega aqui e não na criação.
  if (customerId) {
    await supabase
      .from('asaas_pending_checkouts')
      .update({ asaas_customer_id: customerId })
      .eq('asaas_checkout_id', checkoutSessionId)
      .is('asaas_customer_id', null);
  }
  return { scope: data.scope as 'pelada' | 'member', scopeId: data.scope_id };
}

async function resolveScopeByCustomer(customerId: string): Promise<Resolved | null> {
  const { data } = await supabase
    .from('asaas_pending_checkouts')
    .select('scope, scope_id')
    .eq('asaas_customer_id', customerId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!data) return null;
  return { scope: data.scope as 'pelada' | 'member', scopeId: data.scope_id };
}

// Achado testando de verdade (2026-08-19/20), nessa ordem de confiabilidade:
// 1. externalReference direto na assinatura — nunca visto preenchido num
//    payload real até agora, mas de graça manter como tentativa primeiro.
// 2. checkoutSession — confirmado presente em SUBSCRIPTION_CREATED e em
//    PAYMENT_*, sempre com o id do checkout que a gente já grava ANTES do
//    usuário nem pagar (asaas-checkout escreve em asaas_pending_checkouts
//    de forma síncrona). Essa é a correlação real, sem corrida de evento.
// 3. customer via CHECKOUT_CREATED — descartado como caminho principal:
//    confirmado que checkout.customer vem sempre null nesse evento (o
//    cliente só existe depois que a Asaas processa o pagamento), então
//    CHECKOUT_CREATED nunca tinha nada útil pra gravar. Mantido só como
//    último recurso via payment.customer, que esse sim vem preenchido.
async function resolveScope(sub: AsaasSubscription): Promise<Resolved | null> {
  const ref = sub.externalReference ?? '';
  const sep = ref.indexOf(':');
  if (sep >= 0) {
    const scope = ref.slice(0, sep);
    const scopeId = ref.slice(sep + 1);
    if ((scope === 'pelada' || scope === 'member') && scopeId) return { scope, scopeId };
  }
  if (sub.checkoutSession) {
    const byCheckout = await resolveScopeByCheckout(sub.checkoutSession, sub.customer);
    if (byCheckout) return byCheckout;
  }
  return resolveScopeByCustomer(sub.customer);
}

// Achado 2026-08-19/20: diferentes endpoints/objetos da Asaas devolvem data
// em formatos diferentes — às vezes "YYYY-MM-DD" puro, às vezes ISO completo
// com hora/offset. Concatenar `T23:59:59Z` sem checar gerava string tipo
// "2026-08-26T03:00:00+0000T23:59:59Z", que o Date do V8 não rejeita limpo,
// só interpreta errado em silêncio. Nunca concatenar sem checar.
function dueDateToPeriodEnd(date: string | undefined | null): string | null {
  if (!date) return null;
  const raw = date.includes('T') ? date : `${date}T23:59:59Z`;
  const parsed = new Date(raw);
  return Number.isFinite(parsed.getTime()) ? parsed.toISOString() : null;
}

// O supabase-js NÃO lança em erro de PostgREST: devolve `{ error }`. Toda
// escrita deste arquivo ignorava esse retorno, então uma violação de unique,
// uma recusa de RLS ou um timeout viravam resposta 200 pra Asaas — que nunca
// reenvia depois disso. O evento se perdia, e o cliente pagante ficava sem
// acesso em silêncio. Lançar aqui aciona o rollback da marca de idempotência
// lá embaixo e devolve 500, que é o que faz a Asaas retentar.
function exigir(resultado: { error: { message?: string; code?: string } | null }, oque: string) {
  if (resultado.error) {
    throw new Error(`${oque}: ${resultado.error.message ?? resultado.error.code ?? 'erro desconhecido'}`);
  }
}

async function upsertFromSubscription(sub: AsaasSubscription, forceStatus?: 'canceled') {
  const resolved = await resolveScope(sub);
  if (!resolved) {
    // Antes isso era um `return` mudo: um cliente pagante cuja correlação
    // falhasse sumia sem deixar rastro nenhum. Agora fica registrado pra
    // aparecer no painel e poder ser reconciliado à mão.
    console.error('[asaas-webhook] scope não resolvido para subscription', sub.id, 'customer', sub.customer);
    return;
  }
  const { scope, scopeId } = resolved;

  // Cancelamento NÃO pode reescrever o período pago.
  //
  // `asaas-cancel-subscription` preserva `current_period_end` de propósito
  // (quem pagou o mês usa até o fim). Só que o `SUBSCRIPTION_DELETED` que a
  // Asaas manda logo depois caía aqui e regravava `current_period_end` com
  // `sub.nextDueDate` — a PRÓXIMA data de vencimento, que ninguém pagou.
  // Resultado: cancelar dava um mês grátis de brinde.
  if (forceStatus === 'canceled') {
    // A Asaas reenvia evento quando não recebe confirmação, e a linha local é
    // uma por escopo. Sem cruzar o id, o `SUBSCRIPTION_DELETED` reenviado de
    // uma assinatura ANTIGA cancelava a assinatura NOVA e paga de quem
    // cancelou e reassinou. Quando a linha não tem id gravado (veio de
    // reconciliação antiga), segue o comportamento anterior.
    const { data: atual } = await supabase
      .from('subscriptions')
      .select('asaas_subscription_id')
      .eq('scope', scope)
      .eq('scope_id', scopeId)
      .maybeSingle();
    if (atual?.asaas_subscription_id && atual.asaas_subscription_id !== sub.id) {
      console.warn('[asaas-webhook] cancelamento de assinatura antiga ignorado', sub.id, '— vigente:', atual.asaas_subscription_id);
      return;
    }
    exigir(
      await supabase
        .from('subscriptions')
        .update({ status: 'canceled', updated_at: new Date().toISOString() })
        .eq('scope', scope)
        .eq('scope_id', scopeId),
      'cancelar assinatura'
    );
    return;
  }

  exigir(
    await supabase.from('subscriptions').upsert(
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
    ),
    'gravar assinatura'
  );

  // Carimba o trial como gasto. Vale para QUALQUER assinatura, não só as que
  // nasceram em trial: depois de assinar uma vez, o teste grátis daquela
  // função acabou para aquela conta. É este carimbo que impede o loop de
  // "crio pelada nova, ganho o teste de novo" — a linha de `subscriptions`
  // morre com a pelada, esta não.
  const { data: dono } = await supabase.rpc('dono_do_escopo', { p_escopo: scope, p_scope_id: scopeId });
  if (dono) {
    await supabase
      .from('pro_trials')
      .upsert({ user_id: dono, escopo: scope, origem_scope_id: scopeId }, { onConflict: 'user_id,escopo', ignoreDuplicates: true });
  } else {
    console.error('[asaas-webhook] dono não resolvido para', scope, scopeId, '— trial não carimbado');
  }
}

// Cobrança individual não carrega scope/scopeId direto — resolve por
// checkoutSession (confiável, achado ao vivo) ou pela subscription já
// gravada. `subscriptions` só guarda UMA linha por scope: se essa cobrança é
// de uma assinatura mais antiga já substituída ali (assinatura duplicada),
// a busca por asaas_subscription_id nunca mais bate — checkoutSession/
// customer não dependem de qual assinatura tá "vigente" agora.
async function upsertPayment(payment: AsaasPayment, evento?: string) {
  if (!payment.subscription) return;
  const { data: subRow } = await supabase
    .from('subscriptions')
    .select('scope, scope_id')
    .eq('asaas_subscription_id', payment.subscription)
    .maybeSingle();
  let resolved: Resolved | { scope: string; scopeId: string } | null = subRow ? { scope: subRow.scope, scopeId: subRow.scope_id } : null;
  if (!resolved && payment.checkoutSession) resolved = await resolveScopeByCheckout(payment.checkoutSession, payment.customer);
  if (!resolved && payment.customer) resolved = await resolveScopeByCustomer(payment.customer);
  if (!resolved) return;
  const scope = resolved.scope;
  const scopeId = resolved.scopeId;

  // Autocura: `payment.dueDate` é mais confiável que `subscription.
  // nextDueDate` (achado ao vivo, 2026-08-20 — a assinatura recém-criada
  // veio com nextDueDate um mês a mais do que o combinado no checkout, mas
  // o pagamento da mesma assinatura tem a data certa). Corrige na hora, sem
  // esperar um SUBSCRIPTION_UPDATED que talvez nunca chegue com o valor
  // certo. Também garante que a assinatura já exista aqui mesmo que o
  // SUBSCRIPTION_CREATED tenha chegado antes dessa correlação (ordem entre
  // categorias de webhook não é garantida).
  // SÓ avança o período com pagamento de fato liquidado.
  //
  // Antes isso rodava em TODO evento `PAYMENT_*`, inclusive `PAYMENT_CREATED`
  // — e a Asaas cria a cobrança do ciclo seguinte com antecedência. O usuário
  // ganhava o mês seguinte antes de pagar; se o cartão falhasse e ele
  // cancelasse, a regra "cancelada + período futuro = ainda ativa"
  // (20260818005000) entregava esse mês de graça.
  const liquidado = evento === 'PAYMENT_CONFIRMED' || evento === 'PAYMENT_RECEIVED';
  if (payment.dueDate && liquidado) {
    const novoFim = dueDateToPeriodEnd(payment.dueDate);
    // AVANÇA, nunca recua.
    //
    // A Asaas não garante ordem entre categorias de webhook (já registrado
    // acima), e reenvia evento antigo quando não recebe confirmação. Sem esta
    // comparação, o pagamento de agosto chegando depois do de setembro —
    // ou reenviado dias depois — regravava `current_period_end` com a data
    // ANTIGA e encurtava um período que já tinha sido pago.
    //
    // A trava de idempotência por id de evento cobre o reenvio; esta cobre
    // também a chegada fora de ordem, que é evento legítimo e distinto, e por
    // isso passaria por lá.
    const { data: atual } = await supabase
      .from('subscriptions')
      .select('current_period_end')
      .eq('scope', scope)
      .eq('scope_id', scopeId)
      .maybeSingle();
    const fimAtual = atual?.current_period_end ? Date.parse(atual.current_period_end) : null;
    const fimNovo = novoFim ? Date.parse(novoFim) : null;
    const avanca = fimNovo != null && (fimAtual == null || !Number.isFinite(fimAtual) || fimNovo > fimAtual);

    exigir(
      await supabase
        .from('subscriptions')
        .update({
          // Período só é reescrito quando avança; o status vira 'active' de
          // qualquer jeito, porque houve pagamento liquidado de verdade.
          ...(avanca ? { current_period_end: novoFim } : {}),
          status: 'active',
          updated_at: new Date().toISOString(),
        })
        .eq('scope', scope)
        .eq('scope_id', scopeId),
      'ativar assinatura por pagamento'
    );
  }

  // Cobrança vencida: marca inadimplência em vez de deixar como ativa.
  if (evento === 'PAYMENT_OVERDUE') {
    exigir(
      await supabase
        .from('subscriptions')
        .update({ status: 'past_due', updated_at: new Date().toISOString() })
        .eq('scope', scope)
        .eq('scope_id', scopeId),
      'marcar inadimplência'
    );
  }

  // Estorno encerra o acesso na hora. Antes o admin devolvia o dinheiro e a
  // pelada seguia Pro até o fim do período — e renovando, porque a assinatura
  // continuava viva.
  if (evento === 'PAYMENT_REFUNDED') {
    // Só encerra o acesso se o estorno for da assinatura VIGENTE. Um estorno
    // de cobrança antiga (ou reenviado) zerava o período de uma assinatura
    // nova e paga.
    const { data: vigente } = await supabase
      .from('subscriptions')
      .select('asaas_subscription_id')
      .eq('scope', scope)
      .eq('scope_id', scopeId)
      .maybeSingle();
    const deOutraAssinatura =
      vigente?.asaas_subscription_id &&
      payment.subscription &&
      vigente.asaas_subscription_id !== payment.subscription;
    if (deOutraAssinatura) {
      console.warn('[asaas-webhook] estorno de assinatura antiga ignorado', payment.subscription, '— vigente:', vigente?.asaas_subscription_id);
    } else {
      exigir(
        await supabase
          .from('subscriptions')
          .update({
            status: 'canceled',
            current_period_end: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          })
          .eq('scope', scope)
          .eq('scope_id', scopeId),
        'encerrar acesso por estorno'
      );
    }
  }

  // A data de pagamento so entra no upsert quando existe. Omitir a coluna
  // preserva o que ja estava gravado: o PAYMENT_REFUNDED chega sem data e
  // apagava a data que o PAYMENT_CONFIRMED tinha deixado, entao o mesmo
  // pagamento saia do bruto e ficava so no estorno.
  // Ultimo recurso: pagamento que a Asaas ja da por recebido e chega sem data
  // nenhuma vira a data de HOJE. O webhook chega no momento do fato, entao hoje
  // e a melhor aproximacao existente — e e infinitamente melhor que null, que
  // tira a entrada do bruto e deixa so o estorno, virando prejuizo inventado.
  // Nao vale pra PENDING/OVERDUE: esses ainda nao foram pagos e a coluna deve
  // continuar vazia mesmo.
  const statusUpper = (payment.status ?? '').toUpperCase();
  const recebido = statusUpper === 'CONFIRMED' || statusUpper === 'RECEIVED';
  const pagoEm = payment.paymentDate ?? payment.confirmedDate ?? payment.clientPaymentDate
    ?? (recebido ? new Date().toISOString().slice(0, 10) : null);
  exigir(
    await supabase.from('subscription_payments').upsert(
    {
      scope,
      scope_id: scopeId,
      asaas_subscription_id: payment.subscription,
      asaas_payment_id: payment.id,
      value: payment.value,
      net_value: payment.netValue ?? null,
      status: payment.status,
      billing_type: payment.billingType ?? null,
      due_date: payment.dueDate ?? null,
      ...(pagoEm ? { payment_date: pagoEm } : {}),
      invoice_url: payment.invoiceUrl ?? null,
      updated_at: new Date().toISOString(),
    },
      { onConflict: 'asaas_payment_id' }
    ),
    'gravar cobrança'
  );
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
  const token = req.headers.get('asaas-access-token');
  if (!token || !timingSafeEqual(token, WEBHOOK_TOKEN)) {
    return new Response('invalid webhook token', { status: 401 });
  }

  let payload: {
    id?: string;
    event?: string;
    subscription?: AsaasSubscription;
    payment?: AsaasPayment;
  };
  try {
    payload = await req.json();
  } catch {
    return new Response('invalid JSON', { status: 400 });
  }

  // Idempotência: a Asaas reenvia evento quando não recebe confirmação, e o
  // reenvio de um `PAYMENT_CONFIRMED` antigo sobre assinatura já cancelada
  // voltava a marcar `status='active'` — acesso pago ressuscitado pra quem
  // cancelou.
  //
  // O insert é a própria trava: a PK em `event_id` faz a segunda tentativa
  // falhar, sem race entre duas entregas simultâneas (checar-depois-inserir
  // teria essa janela).
  //
  // Sem `id` no payload, processa normalmente em vez de inventar uma chave.
  // Deduplicar por conteúdo poderia descartar em silêncio um evento legítimo
  // e distinto — perder cobrança é pior que processar duas vezes, que é o que
  // já acontece hoje.
  if (payload.id) {
    const { error: dedupeError } = await supabase.from('asaas_webhook_events').insert({
      event_id: payload.id,
      event: payload.event ?? null,
      object_id: payload.payment?.id ?? payload.subscription?.id ?? null,
    });
    if (dedupeError) {
      // 23505 = unique_violation: já processado. Responde 200 de propósito —
      // um erro faria a Asaas reenviar de novo, em loop.
      if (dedupeError.code === '23505') {
        return new Response(JSON.stringify({ received: true, duplicate: true }), {
          headers: { 'Content-Type': 'application/json' },
        });
      }
      // Qualquer outra falha (tabela fora do ar) não pode engolir o evento:
      // 500 faz a Asaas reenviar, que é o comportamento desejado aqui.
      console.error('[asaas-webhook] falha ao registrar evento para idempotência', dedupeError.message);
      return new Response(JSON.stringify({ error: 'dedupe_unavailable' }), { status: 500 });
    }
  } else {
    console.warn('[asaas-webhook] evento sem id — processado sem trava de idempotência', payload.event);
  }

  try {
    switch (payload.event) {
      case 'SUBSCRIPTION_CREATED':
      case 'SUBSCRIPTION_UPDATED':
        if (payload.subscription) await upsertFromSubscription(payload.subscription);
        break;
      case 'SUBSCRIPTION_DELETED':
      case 'SUBSCRIPTION_INACTIVATED':
        if (payload.subscription) await upsertFromSubscription(payload.subscription, 'canceled');
        break;
      case 'PAYMENT_CREATED':
      case 'PAYMENT_CONFIRMED':
      case 'PAYMENT_RECEIVED':
      case 'PAYMENT_OVERDUE':
      case 'PAYMENT_REFUNDED':
      case 'PAYMENT_DELETED':
        if (payload.payment) await upsertPayment(payload.payment, payload.event);
        break;
    }
    return new Response(JSON.stringify({ received: true }), { headers: { 'Content-Type': 'application/json' } });
  } catch (e) {
    // A marca de idempotência foi gravada ANTES de processar (é o que fecha a
    // corrida entre duas entregas simultâneas). Se o processamento falhou, ela
    // vira uma mentira: o reenvio da Asaas — que é exatamente o que deveria
    // consertar esta falha — seria descartado como duplicado e o evento se
    // perderia de vez. Apagar devolve o direito de retentar.
    if (payload.id) {
      const { error: rollbackError } = await supabase
        .from('asaas_webhook_events')
        .delete()
        .eq('event_id', payload.id);
      if (rollbackError) {
        console.error(
          '[asaas-webhook] evento falhou E a marca de idempotencia nao pode ser removida — reenvio sera ignorado, reconciliar na mao',
          payload.id,
          rollbackError.message
        );
      }
    }
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : 'unknown error' }), { status: 500 });
  }
});
