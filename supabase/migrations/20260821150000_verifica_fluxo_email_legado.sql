-- VERIFICAÇÃO — não altera nada. Só lê e reporta.
--
-- `LegacyEmailExpiryGate` é bloqueio DURO: um `<Modal visible>` sobre o app
-- inteiro, sem fechar, cujas únicas saídas são confirmar um e-mail novo ou
-- sair da conta. Ele acende sozinho quando `grace_ends_at` vence — ninguém
-- precisa publicar nada pra isso acontecer.
--
-- As linhas nasceram em 2026-08-11 com `default (now() + interval '30 days')`,
-- então o prazo vence por volta de 2026-09-10. A pendência registrada no STATE
-- ("revisar o fluxo legado próximo ao fim da janela antes de decidir por
-- bloqueio obrigatório") tem, portanto, data marcada.
--
-- O que decide se isso é detalhe ou problema é QUANTA gente ainda está
-- pendente — e isso só a produção responde.
do $$
declare
  v_total int;
  v_pending int;
  v_sent int;
  v_completed int;
  v_vence date;
begin
  select count(*) into v_total from legacy_email_migrations;
  select count(*) into v_pending from legacy_email_migrations where status = 'pending';
  select count(*) into v_sent from legacy_email_migrations where status = 'confirmation_sent';
  select count(*) into v_completed from legacy_email_migrations where status = 'completed';
  select min(grace_ends_at)::date into v_vence from legacy_email_migrations where status <> 'completed';

  raise notice '--- Migração de e-mail legado ---';
  raise notice 'Total de contas no programa: %', v_total;
  raise notice 'Já resolvidas (completed): %', v_completed;
  raise notice 'AINDA PENDENTES: % sem agir + % com confirmação enviada = %',
    v_pending, v_sent, v_pending + v_sent;
  raise notice 'Primeiro bloqueio duro em: %', coalesce(v_vence::text, 'ninguem pendente');
end $$;
