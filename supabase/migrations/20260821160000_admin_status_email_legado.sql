-- Estado da migração de e-mail legado, visível no /admin.
--
-- Motivo de existir, achado em 2026-08-21: `LegacyEmailExpiryGate` é bloqueio
-- DURO — um modal sobre o app inteiro, sem fechar, cujas saídas são confirmar
-- um e-mail novo ou sair da conta. Ele acende SOZINHO quando `grace_ends_at`
-- vence; ninguém precisa publicar nada.
--
-- A verificação de 20260821150000 mostrou 32 de 34 contas ainda pendentes, com
-- o primeiro bloqueio em 2026-09-10. Ou seja: o aviso está no ar há dez dias e
-- converteu 6%. Sem alguém acompanhando esse número, a data chega e tranca a
-- base inteira sem aviso pra quem opera.
--
-- Por isso vira painel e não consulta avulsa: o dono precisa desse número
-- várias vezes até a data, e um número que só existe quando alguém lembra de
-- perguntar é um número que ninguém olha.
create or replace function admin_get_legacy_email_status()
returns table (
  total bigint,
  completed bigint,
  pending bigint,
  confirmation_sent bigint,
  blocked_now bigint,
  first_deadline date,
  days_to_first_deadline integer
)
language plpgsql
security definer
stable
set search_path = public
as $$
begin
  if not is_platform_admin() then raise exception 'sem permissão'; end if;

  return query
  select
    (select count(*) from legacy_email_migrations),
    (select count(*) from legacy_email_migrations where status = 'completed'),
    (select count(*) from legacy_email_migrations where status = 'pending'),
    (select count(*) from legacy_email_migrations where status = 'confirmation_sent'),
    -- Já trancadas AGORA: prazo vencido e não resolvido. Enquanto for zero, o
    -- problema é futuro; quando passar de zero, tem gente sem conseguir usar o
    -- app neste minuto.
    (select count(*) from legacy_email_migrations
      where status <> 'completed' and grace_ends_at <= now()),
    (select min(grace_ends_at)::date from legacy_email_migrations
      where status <> 'completed'),
    (select (min(grace_ends_at)::date - current_date)::integer from legacy_email_migrations
      where status <> 'completed');
end;
$$;

revoke all on function admin_get_legacy_email_status() from public;
revoke execute on function admin_get_legacy_email_status() from anon;
grant execute on function admin_get_legacy_email_status() to authenticated;
