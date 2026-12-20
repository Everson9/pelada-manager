import { createClient } from 'jsr:@supabase/supabase-js@2';

// Cancelamento self-service — a Asaas não tem um "Billing Portal" hospedado
// confirmado (diferente do stripe-portal), então o botão de cancelar vive no
// próprio app e chama isto direto. Pedido explícito do dono (2026-08-18):
// cancelar precisa ser tão fácil quanto assinar, sem depender de suporte.
const ASAAS_API_KEY = Deno.env.get('ASAAS_API_KEY')!;
const ASAAS_BASE_URL = Deno.env.get('ASAAS_BASE_URL') ?? 'https://api.asaas.com/v3';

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

    // Mesma regra de autorização do checkout: quem pode assinar é quem pode
    // cancelar.
    if (scope === 'pelada') {
      const { data: pelada } = await supabaseAdmin.from('peladas').select('owner_id').eq('id', scopeId).maybeSingle();
      if (!pelada || pelada.owner_id !== user.id) {
        return new Response(JSON.stringify({ error: 'só o dono da pelada pode cancelar a assinatura dela' }), { status: 403, headers: CORS_HEADERS });
      }
    } else if (scopeId !== user.id) {
      return new Response(JSON.stringify({ error: 'só é possível cancelar a própria assinatura' }), { status: 403, headers: CORS_HEADERS });
    }

    const { data: subRow } = await supabaseAdmin
      .from('subscriptions')
      .select('asaas_subscription_id, provider')
      .eq('scope', scope)
      .eq('scope_id', scopeId)
      .maybeSingle();

    // Assinatura da Play: quem cobra é o Google e o cancelamento acontece na
    // conta da Play Store — a política da loja exige isso. Antes caía no 404
    // abaixo e o assinante do Android lia "nenhuma assinatura Asaas
    // encontrada", como se não tivesse pagado nada.
    if (subRow?.provider === 'google_play') {
      return new Response(
        JSON.stringify({
          error: 'Essa assinatura é cobrada pela Google Play. Cancele pela sua conta da Play Store — o acesso segue até o fim do período já pago.',
        }),
        { status: 409, headers: CORS_HEADERS }
      );
    }

    if (!subRow || subRow.provider !== 'asaas' || !subRow.asaas_subscription_id) {
      return new Response(JSON.stringify({ error: 'nenhuma assinatura Asaas encontrada pra cancelar' }), { status: 404, headers: CORS_HEADERS });
    }

    const res = await fetch(`${ASAAS_BASE_URL}/subscriptions/${subRow.asaas_subscription_id}`, {
      method: 'DELETE',
      headers: { access_token: ASAAS_API_KEY },
    });
    const body = await res.json().catch(() => null);
    // 404 = a assinatura já não existe do lado da Asaas. Isso NÃO é falha: é o
    // estado que o usuário pediu. Tratar como erro era o defeito — quem
    // cancelasse, tomasse um tropeço de rede e tentasse de novo caía aqui e
    // ficava sem o estorno de arrependimento e sem o e-mail de confirmação,
    // que são justamente as duas coisas que a lei exige. Segue o fluxo.
    if (!res.ok && res.status !== 404) {
      return new Response(JSON.stringify({ error: body?.errors?.[0]?.description ?? 'Não foi possível cancelar agora.' }), {
        status: 502,
        headers: CORS_HEADERS,
      });
    }

    // Não espera o webhook confirmar — atualiza na hora pra UI responder de
    // imediato. O SUBSCRIPTION_DELETED que chega depois só reconfirma o
    // mesmo estado (upsert idempotente).
    await supabaseAdmin
      .from('subscriptions')
      .update({ status: 'canceled', updated_at: new Date().toISOString() })
      .eq('scope', scope)
      .eq('scope_id', scopeId);

    // -----------------------------------------------------------------
    // Direito de arrependimento (art. 49 do CDC), automático.
    //
    // O teste grátis era a resposta ao art. 49 — mas ele vale UMA VEZ por
    // conta e por função (`pro_trials`, 2026-08-28). A segunda assinatura
    // cobra na conclusão do checkout, e sobre ESSE contrato novo o art. 49
    // continua valendo: 7 dias corridos para desistir e receber de volta.
    //
    // Estes 7 dias NÃO acompanham o teste grátis. Em 14/09/2026 o teste subiu
    // para 14 dias e este prazo ficou onde estava, porque ele é da lei e não
    // da oferta. Antes os dois números eram iguais e dava para confundi-los
    // sem consequência; agora não dá.
    // Deixar isso no caminho manual ("fale com o suporte") é o que vira
    // reclamação no consumidor.gov — e a lei ganha de qualquer cláusula.
    //
    // A régua, para ser justa dos dois lados:
    //   - só a PRIMEIRA cobrança da assinatura (renovação do mês 6 não é
    //     contrato novo, e devolver ali seria dar mês de graça a quem usou);
    //   - só dentro de 7 dias corridos dela;
    //   - devolvido o dinheiro, o acesso acaba NA HORA — quem foi reembolsado
    //     não fica com o mês;
    //   - e o trial continua queimado: reembolso não devolve o teste grátis,
    //     senão assinar-e-estornar viraria Pro infinito de graça.
    let reembolso: { valor: number } | null = null;
    const { data: pagamentos } = await supabaseAdmin
      .from('subscription_payments')
      .select('asaas_payment_id, value, status, payment_date, created_at')
      .eq('scope', scope)
      .eq('scope_id', scopeId)
      .order('created_at', { ascending: true });

    const pagos = (pagamentos ?? []).filter((p) => p.status === 'CONFIRMED' || p.status === 'RECEIVED');
    const primeira = pagos[0];
    if (pagos.length === 1 && primeira?.asaas_payment_id) {
      const quando = new Date(primeira.payment_date ?? primeira.created_at).getTime();
      const dentroDoPrazo = Date.now() - quando <= 7 * 24 * 60 * 60 * 1000;
      if (dentroDoPrazo) {
        // Mesma trava do estorno do /admin: do outro lado tem dinheiro
        // saindo, e duplo toque não pode virar dois estornos.
        const { error: lockError } = await supabaseAdmin
          .from('asaas_refund_locks')
          .insert({ asaas_payment_id: primeira.asaas_payment_id, requested_by: user.id });
        if (!lockError) {
          const rf = await fetch(`${ASAAS_BASE_URL}/payments/${primeira.asaas_payment_id}/refund`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', access_token: ASAAS_API_KEY },
            body: JSON.stringify({ description: 'Arrependimento em 7 dias (art. 49 CDC) — cancelamento pelo app' }),
          });
          if (rf.ok) {
            await supabaseAdmin
              .from('subscription_payments')
              .update({ status: 'REFUNDED', updated_at: new Date().toISOString() })
              .eq('asaas_payment_id', primeira.asaas_payment_id);
            // Devolvido o dinheiro, o acesso termina agora — não se fica com
            // o mês depois de recebê-lo de volta.
            await supabaseAdmin
              .from('subscriptions')
              .update({ current_period_end: new Date().toISOString(), updated_at: new Date().toISOString() })
              .eq('scope', scope)
              .eq('scope_id', scopeId);
            reembolso = { valor: Number(primeira.value ?? 0) };
          } else {
            // Estorno falhou: solta a trava para o /admin poder tentar, e
            // registra — cancelamento não pode falhar por causa disto.
            await supabaseAdmin.from('asaas_refund_locks').delete().eq('asaas_payment_id', primeira.asaas_payment_id);
            console.error('[asaas-cancel] estorno de arrependimento falhou', primeira.asaas_payment_id, await rf.text());
          }
        }
      }
    }

    // -----------------------------------------------------------------
    // Confirmação por e-mail — exigência, não cortesia.
    //
    // Decreto 7.962/2013, art. 4º, V e art. 5º, § 4º: o fornecedor tem que
    // "confirmar imediatamente o recebimento" da demanda do consumidor e, no
    // arrependimento, da manifestação. Confirmação só na tela não serve: ela
    // some quando o app fecha, e quem precisa provar que pediu o cancelamento
    // fica sem nada. O e-mail é o registro que fica com ELE, do lado dele.
    //
    // Falhar aqui NÃO derruba o cancelamento: o pedido foi atendido, o
    // dinheiro já voltou. Um e-mail que não sai é problema a registrar, não
    // motivo pra desfazer o que a pessoa pediu.
    try {
      const quando = new Date().toLocaleString('pt-BR', { timeZone: 'America/Recife' });
      const linhaReembolso = reembolso
        ? `<p>Como o cancelamento aconteceu dentro de <strong>7 dias da primeira cobrança</strong>, exercemos por você o direito de arrependimento previsto no art. 49 do Código de Defesa do Consumidor: <strong>R$ ${reembolso.valor.toFixed(2).replace('.', ',')}</strong> foram estornados para o mesmo cartão. A operadora costuma levar de 2 a 10 dias para mostrar o valor de volta na fatura. Como o pagamento foi devolvido, o acesso Pro encerrou agora.</p>`
        : '<p>As cobranças futuras foram interrompidas. Seu acesso Pro continua liberado até o fim do período que você já pagou, e nada do que você registrou no app é apagado por causa do cancelamento.</p>';
      await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: { accept: 'application/json', 'content-type': 'application/json', 'api-key': Deno.env.get('BREVO_API_KEY') ?? '' },
        body: JSON.stringify({
          sender: { name: 'Pelada Manager', email: 'contato@exemplo.com' },
          to: [{ email: user.email }],
          subject: 'Confirmação: sua assinatura foi cancelada',
          htmlContent: `<div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;font-size:15px;line-height:1.55;color:#111">
<p>Recebemos e concluímos o seu pedido de cancelamento em <strong>${quando}</strong>.</p>
${linhaReembolso}
<p>Guarde este e-mail: ele é o comprovante do seu pedido.</p>
<p>Se algo não bater com o que você esperava, responda esta mensagem ou escreva para contato@exemplo.com. Respondemos em até 5 dias, como determina o Decreto 7.962/2013.</p>
<p style="color:#666;font-size:13px">Pelada Manager — Everson José do Nascimento, CPF 000.000.000-00<br>exemplo.com</p>
</div>`,
        }),
      });
    } catch (e) {
      console.error('[asaas-cancel] confirmação por e-mail não saiu', e instanceof Error ? e.message : e);
    }

    return new Response(JSON.stringify({ canceled: true, reembolso }), {
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : 'unknown error' }), {
      status: 500,
      headers: CORS_HEADERS,
    });
  }
});
