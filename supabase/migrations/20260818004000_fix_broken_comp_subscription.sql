-- Jogador Pro "eterno" do dono (item 29) apontava pra um stripe_customer_id
-- que não existe mais na Stripe (deletado, ou de outro modo test/live) —
-- "gerenciar assinatura" quebrava com "No such customer". Não era uma
-- assinatura Stripe real pra começo de conversa, era liberação manual;
-- corrige o registro pra bater com o padrão comp_manual/is_comp usado no
-- resto do sistema, e o cliente passa a nunca tentar abrir o portal Stripe
-- pra uma linha comp (ver AppStateContext.tsx/peladas.tsx).
update subscriptions
set stripe_customer_id = 'comp_manual',
    stripe_subscription_id = 'comp_jogador_pro_dono',
    is_comp = true
where scope = 'member'
  and scope_id = 'c4d71a68-77bb-47ff-9ee9-907ce33c7d13'
  and stripe_customer_id = 'cus_V1F4xkhQmFqWH3';
