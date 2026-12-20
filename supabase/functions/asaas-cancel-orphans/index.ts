import { createClient } from 'jsr:@supabase/supabase-js@2';

// Cancela na Asaas a assinatura que ficou SEM DONO.
//
// Por que existe: `asaas-cancel-subscription` resolve o caso normal, mas exige
// a sessão de quem cancela — e é exatamente ela que não existe mais quando a
// CONTA foi apagada. Apagar a conta é direito de eliminação (LGPD, Art. 18,
// VI), então não dá para trancar esse caminho como se faz com a pelada
// (20260903040000 recusa apagar pelada com cobrança viva). Sobra a linha de
// `subscriptions` preservada de propósito — a prova de que existe cobrança viva
// — e alguém precisa ir até a Asaas encerrar. É este alguém.
//
// A fila é a view `assinaturas_pagas_orfas`: assinatura paga (não cortesia),
// não cancelada, cujo alvo não existe mais. Ela esvazia à medida que o job
// trabalha, e é assim que se sabe que ele está funcionando — sem depender do
// "succeeded" do agendador, que só prova enfileiramento.
//
// O que este job NÃO faz, de propósito:
//   - não estorna. O estorno do art. 49 (CDC) precisa decidir sobre a primeira
//     cobrança e avisar o titular; sem conta não há para quem avisar, e devolver
//     dinheiro sozinho, sem ninguém pedir, é decisão do dono e não de um cron.
//     O que a lei cobra aqui é PARAR de cobrar, e é isso que se faz.
//   - não e-mail. O endereço foi apagado junto com a conta.
const CRON_SECRET = Deno.env.get('PLATFORM_MONITOR_CRON_SECRET')!;
const ASAAS_API_KEY = Deno.env.get('ASAAS_API_KEY')!;
const ASAAS_BASE_URL = Deno.env.get('ASAAS_BASE_URL') ?? 'https://api.asaas.com/v3';

const supabase = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
);

type Resumo = {
  total: number;
  canceladas: number;
  jaNaoExistiam: number;
  falhas: number;
  semComoCancelar: number;
};

Deno.serve(async (req) => {
  if (req.headers.get('x-asaas-cancel-orphans-cron') !== CRON_SECRET) {
    return new Response('unauthorized', { status: 401 });
  }

  const { data: orfas, error } = await supabase
    .from('assinaturas_pagas_orfas')
    .select('id, scope, scope_id, provider, status, asaas_subscription_id')
    .limit(50);

  if (error) {
    console.error('[cancel-orphans] não deu pra ler a fila', error.message);
    return new Response(JSON.stringify({ error: error.message }), { status: 500 });
  }

  const resumo: Resumo = { total: orfas?.length ?? 0, canceladas: 0, jaNaoExistiam: 0, falhas: 0, semComoCancelar: 0 };

  for (const orfa of orfas ?? []) {
    // Cada assinatura é isolada das outras.
    //
    // `fetch` REJEITA em falha de rede (DNS, TLS, conexão cortada) — não
    // devolve resposta com status. Sem este `try`, uma instabilidade de um
    // segundo na Asaas derrubava o handler inteiro e todas as órfãs seguintes
    // ficavam sem processar até a próxima hora, com o job devolvendo 500 em vez
    // do resumo. Uma falha por linha é o desfecho certo: conta como falha,
    // aparece no log, e a fila continua andando.
    try {
      await processar(orfa, resumo);
    } catch (e) {
      resumo.falhas += 1;
      console.error(
        `[cancel-orphans] falhou em ${orfa.scope}/${orfa.scope_id}:`,
        e instanceof Error ? e.message : e
      );
    }
  }

  if (resumo.falhas > 0 || resumo.semComoCancelar > 0) {
    console.error('[cancel-orphans] fila não esvaziou', JSON.stringify(resumo));
  }
  return new Response(JSON.stringify(resumo), { headers: { 'Content-Type': 'application/json' } });
});

type Orfa = {
  id: string;
  scope: string;
  scope_id: string;
  provider: string | null;
  status: string | null;
  asaas_subscription_id: string | null;
};

async function processar(orfa: Orfa, resumo: Resumo): Promise<void> {
// Só a Asaas tem caminho de cancelamento hoje. Stripe é legado e o Play
  // (AD-021) ainda nem cabe no `subscriptions_provider_fields_check`. Deixar
  // gritar é melhor que cancelar errado: a linha fica na fila e aparece aqui
  // toda rodada até alguém resolver na mão.
  if (orfa.provider !== 'asaas' || !orfa.asaas_subscription_id) {
    resumo.semComoCancelar += 1;
    console.error(
      `[cancel-orphans] sem como cancelar: ${orfa.scope}/${orfa.scope_id} provider=${orfa.provider} status=${orfa.status}`
    );
    return;
  }

  const res = await fetch(`${ASAAS_BASE_URL}/subscriptions/${orfa.asaas_subscription_id}`, {
    method: 'DELETE',
    headers: { access_token: ASAAS_API_KEY },
  });

  // 404 = já não existe do lado da Asaas. É o estado desejado, não uma falha
  // — mesma leitura de `asaas-cancel-subscription`. Segue e marca local.
  if (!res.ok && res.status !== 404) {
    resumo.falhas += 1;
    console.error(
      `[cancel-orphans] Asaas recusou ${orfa.asaas_subscription_id}: ${res.status} ${await res.text()}`
    );
    return;
  }
  if (res.status === 404) resumo.jaNaoExistiam += 1;

  // Só marca local DEPOIS de a Asaas confirmar. A ordem inversa apagaria a
  // linha da fila com a cobrança ainda de pé — e ninguém voltaria a olhar.
  const { error: erroUpdate } = await supabase
    .from('subscriptions')
    .update({ status: 'canceled', updated_at: new Date().toISOString() })
    .eq('id', orfa.id);

  if (erroUpdate) {
    resumo.falhas += 1;
    console.error(`[cancel-orphans] cancelou na Asaas mas não gravou aqui: ${orfa.id}`, erroUpdate.message);
    return;
  }
  resumo.canceladas += 1;
}
