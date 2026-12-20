-- Auditoria de segurança 2026-09-03: três RPCs `security definer` recebiam um
-- id (pelada_id/user_id) e nunca cruzavam com quem estava chamando. Não davam
-- escrita nem dado financeiro completo, mas qualquer autenticado conseguia
-- sondar pelada/conta alheia — vazamento de status Pro, indício de menoridade
-- e contagem de rodadas de terceiro. Todo uso legítimo já era: RLS/trigger que
-- já checava organizador/membro por fora (is_pelada_pro, is_member_pro), cron
-- sem sessão (auth.uid() nulo), ou o dono chamando com o próprio id — nenhum
-- desses caminhos quebra com as checagens abaixo.

-- 1) is_pelada_pro: só revela status pra quem já é organizador/membro daquela
-- pelada, admin da plataforma, ou contexto sem sessão (cron/trigger interno).
create or replace function is_pelada_pro(p_pelada_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from subscriptions
    where scope = 'pelada' and scope_id = p_pelada_id
      and (
        (status in ('trialing', 'active') and (current_period_end is null or current_period_end > now()))
        or (status = 'canceled' and current_period_end > now())
      )
  )
  and (
    auth.uid() is null
    or is_pelada_organizer(p_pelada_id)
    or is_pelada_member(p_pelada_id)
    or is_platform_admin()
  );
$$;

-- 2) is_member_pro: só revela status Pro pessoal pro próprio dono, admin da
-- plataforma, ou contexto sem sessão.
create or replace function is_member_pro(p_user_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from subscriptions
    where scope = 'member' and scope_id = p_user_id
      and (
        (status in ('trialing', 'active') and (current_period_end is null or current_period_end > now()))
        or (status = 'canceled' and current_period_end > now())
      )
  )
  and (
    auth.uid() is null
    or p_user_id = auth.uid()
    or is_platform_admin()
  );
$$;

-- 3) pode_assinar_por_idade: o único chamador real é asaas-checkout via
-- service_role (supabaseAdmin.rpc(...), passando o id do próprio usuário
-- decodificado do JWT dele). O app nunca chama essa RPC direto do cliente —
-- o grant a `authenticated` sobrava e deixava qualquer logado consultar a
-- maioridade de outra conta pelo id.
revoke execute on function pode_assinar_por_idade(uuid) from authenticated;

-- 4) count_rounds_needing_restamp: é chamada direto do cliente
-- (src/state/seasons.ts, com o pelada_id da pelada aberta), então o grant a
-- `authenticated` continua — mas agora só devolve contagem pra quem é
-- organizador/membro daquela pelada, ou admin da plataforma.
create or replace function count_rounds_needing_restamp(p_pelada_id uuid)
returns bigint language sql stable security definer set search_path = public as $$
  select case
    when is_pelada_organizer(p_pelada_id) or is_pelada_member(p_pelada_id) or is_platform_admin()
    then (
      select count(*) from pelada_history h
       where h.pelada_id = p_pelada_id
         and h.season_id is distinct from season_id_for_date(p_pelada_id, (h.finished_at at time zone 'America/Recife')::date)
    )
    else 0
  end;
$$;
