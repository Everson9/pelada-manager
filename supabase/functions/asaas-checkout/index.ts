import { createClient } from 'jsr:@supabase/supabase-js@2';

// Sem "Price ID" opaco tipo Stripe — a Asaas cobra o valor que a gente manda
// direto na requisição, então o preço vive em env var (não hardcoded), pra
// mudar sem precisar reimplantar a function. Mesma sensação do
// STRIPE_PRICE_ID_PELADA/MEMBER, dado de config, não segredo.
const ASAAS_VALUE_BY_SCOPE: Record<'pelada' | 'member', string> = {
  pelada: Deno.env.get('ASAAS_VALUE_PELADA') ?? '41.00',
  member: Deno.env.get('ASAAS_VALUE_MEMBER') ?? '12.00',
};

const ASAAS_API_KEY = Deno.env.get('ASAAS_API_KEY')!;
// Produção por padrão — muda pra sandbox só trocando esta env var, sem
// tocar em código, quando for hora de testar sem cobrar de verdade.
const SITE_URL = Deno.env.get('SITE_URL') ?? 'https://exemplo.com';
const ASAAS_BASE_URL = Deno.env.get('ASAAS_BASE_URL') ?? 'https://api.asaas.com/v3';

/** Devolve a URL só quando ela aponta para o nosso próprio site; qualquer
 *  outra coisa vira `null` e o chamador cai no padrão. */
function urlDoNossoSite(candidata: string | undefined | null): string | null {
  if (!candidata) return null;
  try {
    const alvo = new URL(candidata);
    const nosso = new URL(SITE_URL);
    return alvo.origin === nosso.origin ? candidata : null;
  } catch {
    return null;
  }
}

const supabaseAdmin = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
);

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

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
        p_acao: 'asaas-checkout',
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

    // Menor de 18 não assina. Não é LGPD, é Código Civil: entre 16 e 18 a
    // pessoa é relativamente incapaz e o contrato firmado sem assistência do
    // responsável é anulável — a assinatura poderia ser desfeita depois, com
    // devolução. Barrar antes é mais barato, e evita cobrar de quem não podia
    // contratar. Quem não informou a data não é bloqueado: ausência de dado
    // não é prova de nada (`pode_assinar_por_idade`, 20260828190000).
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
      // Falha FECHADA, ao contrário do teto de chamadas: aqui o risco não é
      // perder uma venda, é cobrar de quem não podia contratar.
      console.error('checagem de idade indisponivel', idadeError);
      return new Response(
        JSON.stringify({ error: 'Não foi possível validar sua conta agora. Tente de novo em instantes.' }),
        { status: 503, headers: CORS_HEADERS }
      );
    }

    const rawBody = await req.text();
    let parsed: { scope?: string; scopeId?: string; successUrl?: string; cancelUrl?: string } = {};
    try {
      parsed = rawBody ? JSON.parse(rawBody) : {};
    } catch {
      return new Response(JSON.stringify({ error: 'corpo inválido (não é JSON)' }), { status: 400, headers: CORS_HEADERS });
    }
    const { scope, scopeId, successUrl, cancelUrl } = parsed;
    if (scope !== 'pelada' && scope !== 'member') {
      return new Response(JSON.stringify({ error: 'scope must be "pelada" or "member"' }), { status: 400, headers: CORS_HEADERS });
    }
    if (!scopeId) {
      return new Response(JSON.stringify({ error: 'scopeId is required' }), { status: 400, headers: CORS_HEADERS });
    }

    // Mesma regra do stripe-checkout: Pelada Pro só o dono compra (a
    // assinatura fica na pelada, diretoria já se beneficia sem poder
    // iniciar a compra); Jogador Pro só a própria conta.
    if (scope === 'pelada') {
      const { data: pelada } = await supabaseAdmin.from('peladas').select('owner_id').eq('id', scopeId).maybeSingle();
      if (!pelada || pelada.owner_id !== user.id) {
        return new Response(JSON.stringify({ error: 'só o dono da pelada pode assinar por ela' }), { status: 403, headers: CORS_HEADERS });
      }
    } else if (scopeId !== user.id) {
      return new Response(JSON.stringify({ error: 'só é possível assinar a própria conta' }), { status: 403, headers: CORS_HEADERS });
    }

    // Achado testando de verdade (2026-08-19): nada impedia abrir um
    // checkout novo com uma assinatura Asaas já ativa por baixo — a Asaas
    // cria uma SEGUNDA assinatura de verdade, cobrando duas vezes. A tabela
    // `subscriptions` só rastreia uma linha por scope, então a mais antiga
    // vira órfã (some do app, continua cobrando sozinha na Asaas).
    const { data: existing } = await supabaseAdmin
      .from('subscriptions')
      .select('status, provider')
      .eq('scope', scope)
      .eq('scope_id', scopeId)
      .maybeSingle();
    // Bloqueia qualquer status que NÃO seja cancelado — não só active/trialing.
    //
    // Uma assinatura `past_due` (cobrança vencida) continua VIVA na Asaas,
    // tentando cobrar. Como `is_pelada_pro` não considera `past_due` como Pro,
    // o usuário via o paywall de novo e comprava outra: duas assinaturas
    // reais cobrando ao mesmo tempo. O caminho certo pra ele é regularizar ou
    // cancelar a que existe.
    if (existing?.provider === 'asaas' && existing.status !== 'canceled') {
      const mensagem =
        existing.status === 'past_due'
          ? 'Você já tem uma assinatura com pagamento em aberto. Regularize ou cancele antes de assinar de novo, pra não pagar duas vezes.'
          : 'Você já tem uma assinatura ativa — cancele-a antes de assinar de novo, pra não pagar duas vezes.';
      return new Response(JSON.stringify({ error: mensagem }), { status: 409, headers: CORS_HEADERS });
    }
    // Segunda trava, e é a que pega o caso real: um checkout recente ainda não
    // resolvido pelo webhook.
    //
    // A checagem acima só enxerga `subscriptions`, escrita SÓ pelo webhook,
    // depois do pagamento. Entre pagar e o webhook chegar existe uma janela em
    // que o app ainda mostra o paywall — e foi exatamente aí que o dono clicou
    // de novo e criou uma segunda assinatura de verdade. Devolver o mesmo link
    // é seguro: se ele já pagou, a página da Asaas mostra isso; se abandonou,
    // continua de onde parou.
    const JANELA_CHECKOUT_MS = 60 * 60 * 1000;
    const { data: pendente } = await supabaseAdmin
      .from('asaas_pending_checkouts')
      .select('checkout_url, created_at')
      .eq('scope', scope)
      .eq('scope_id', scopeId)
      .is('resolved_at', null)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (
      pendente?.checkout_url &&
      Date.now() - new Date(pendente.created_at).getTime() < JANELA_CHECKOUT_MS
    ) {
      return new Response(JSON.stringify({ url: pendente.checkout_url, reused: true }), {
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
      });
    }

    // A linha em `subscriptions` nunca é apagada (upsert por scope/scope_id,
    // status vira 'canceled' no cancelamento) — qualquer linha existente aqui
    // significa que esse scope já usou o teste grátis antes. Sem isso,
    // cancelar e assinar de novo dava trial infinito (achado 2026-08-19).
    // Duas perguntas, não uma. A linha em `subscriptions` responde "essa
    // PELADA já assinou?"; `pro_trials` responde "essa CONTA já usou o teste
    // grátis dessa função?". Só a segunda fecha o furo: com a primeira
    // sozinha, criar uma pelada nova rendia outro teste grátis, para sempre
    // (decisão do dono, 2026-08-28 — um trial por conta, por função).
    const dono =
      scope === 'member'
        ? user.id
        : (await supabaseAdmin.from('peladas').select('owner_id').eq('id', scopeId).maybeSingle()).data?.owner_id ?? user.id;
    const { data: trialUsado } = await supabaseAdmin
      .from('pro_trials')
      .select('primeiro_em')
      .eq('user_id', dono)
      .eq('escopo', scope)
      .maybeSingle();
    const alreadyHadTrial = existing != null || trialUsado != null;

    // externalReference é a única forma de o webhook depois saber a que
    // scope/scopeId essa assinatura pertence — equivalente ao
    // `metadata: {scope, scope_id}` do Stripe. Formato "scope:scopeId",
    // texto livre (a Asaas não valida JSON aqui).
    const externalReference = `${scope}:${scopeId}`;

    // TRIAL_DIAS dias grátis só na primeira vez (o PaywallCard promete isso).
    // Quem já teve assinatura nesse scope (mesmo cancelada) cai pra
    // nextDueDate=hoje — a Asaas cobra na conclusão do checkout. Formato
    // "YYYY-MM-DD", igual ao exemplo oficial da doc.
    //
    // 14/09/2026: subiu de 7 para 14, na véspera de publicar na Play. Edge
    // function roda no Deno e não importa de `src/`, então o número está
    // duplicado aqui de propósito — a fonte de verdade da PROMESSA é
    // `TRIAL_DIAS` em `src/components/pro/proCatalog.ts`, e o SKU da Play
    // Console é o terceiro lugar. Mudou um, muda os três.
    //
    // O que este número NÃO é: o direito de arrependimento do art. 49 do CDC,
    // que continua em 7 dias (`ARREPENDIMENTO_DIAS`) e vale só para quem foi
    // cobrado. Antes de 14/09 os dois eram 7 e a diferença não aparecia —
    // agora aparece, e trocar um pelo outro é erro de consumidor.
    const TRIAL_DIAS = 14;
    const trialEndsAt = alreadyHadTrial
      ? new Date().toISOString().slice(0, 10)
      : new Date(Date.now() + TRIAL_DIAS * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

    const res = await fetch(`${ASAAS_BASE_URL}/checkouts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', access_token: ASAAS_API_KEY },
      body: JSON.stringify({
        // Achado testando de verdade (2026-08-18): pro checkout hospedado
        // com chargeTypes RECURRENT, a Asaas só aceita CREDIT_CARD — Pix
        // rejeita a requisição inteira mesmo com chave cadastrada
        // ("O método de pagamento CREDIT_CARD é o único método de pagamento
        // permitido para operações RECURRENT"). Isso é regra do produto
        // checkout, não config de conta — Pix recorrente de verdade exigiria
        // criar a assinatura direto em POST /v3/subscriptions, não via
        // checkout hospedado.
        billingTypes: ['CREDIT_CARD'],
        chargeTypes: ['RECURRENT'],
        minutesToExpire: 60,
        externalReference,
        callback: {
          // http(s) OBRIGATORIAMENTE: a Asaas recusa o checkout inteiro com
          // "campo successUrl é inválido" se vier `peladascaffold://`. O
          // padrão antigo era o deep link, herdado do Stripe, e por causa
          // dele assinar pelo app instalado nunca funcionou (2026-08-28). O
          // cliente já manda https nas duas plataformas; este padrão é a rede
          // de segurança pra chamada que vier sem os campos.
          // Só URL do nosso domínio. O link do checkout hospedado é
          // compartilhável, e uma página de "sucesso" apontando para domínio
          // de terceiro é phishing pronto — a Asaas aceita o que mandarmos.
          successUrl: urlDoNossoSite(successUrl) ?? `${SITE_URL}/checkout-success?scope=${scope}&app=1`,
          cancelUrl: urlDoNossoSite(cancelUrl) ?? `${SITE_URL}/checkout-cancel?app=1`,
        },
        items: [{ name: scope === 'pelada' ? 'Pelada Pro' : 'Jogador Pro', quantity: 1, value: Number(ASAAS_VALUE_BY_SCOPE[scope]) }],
        // Sem customerData de propósito — a Asaas coleta nome/CPF/e-mail na
        // própria página hospedada. Pré-preencher exigiria coletar CPF no
        // app, que hoje não existe em lugar nenhum do cadastro.
        subscription: { cycle: 'MONTHLY', nextDueDate: trialEndsAt },
      }),
    });

    const body = await res.json();
    if (!res.ok) {
      return new Response(JSON.stringify({ error: body?.errors?.[0]?.description ?? 'Não foi possível abrir o checkout.' }), {
        status: 502,
        headers: CORS_HEADERS,
      });
    }

    // externalReference não sobrevive até a assinatura criada pela Asaas
    // (achado em 2026-08-18/19, não documentado) — isso grava a correlação
    // pelo id do checkout ANTES do usuário nem começar a pagar, pro webhook
    // completar via `customer` assim que CHECKOUT_CREATED chegar. Falha aqui
    // não deve travar o checkout em si (o link já foi gerado com sucesso) —
    // só significa que essa venda específica cairia de volta pro fluxo de
    // sincronização manual.
    if (body.id) {
      await supabaseAdmin.from('asaas_pending_checkouts').upsert(
        // `checkout_url` guardado pra poder devolver ESTE link se o usuário
        // voltar antes do webhook resolver, em vez de criar outra assinatura.
        { asaas_checkout_id: body.id, scope, scope_id: scopeId, checkout_url: body.link },
        { onConflict: 'asaas_checkout_id' }
      );
    }

    return new Response(JSON.stringify({ url: body.link }), {
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : 'unknown error' }), {
      status: 500,
      headers: CORS_HEADERS,
    });
  }
});
