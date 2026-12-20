-- The Advisor's "Public Can Execute" finding refers to PostgreSQL's PUBLIC
-- pseudo-role. Remove that inherited grant from every SECURITY DEFINER
-- function, then explicitly expose only the authenticated client RPC surface.
do $$
declare
  function_record record;
  revoked_count integer := 0;
begin
  for function_record in
    select procedure.oid::regprocedure as identity
    from pg_proc procedure
    join pg_namespace namespace on namespace.oid = procedure.pronamespace
    where namespace.nspname = 'public'
      and procedure.prosecdef
  loop
    execute format('revoke execute on function %s from public', function_record.identity);
    revoked_count := revoked_count + 1;
  end loop;

  raise notice 'Removed PUBLIC execution from % SECURITY DEFINER functions.', revoked_count;
end;
$$;

-- Permission predicates used by RLS.
grant execute on function public.is_pelada_member(uuid) to authenticated;
grant execute on function public.is_pelada_organizer(uuid) to authenticated;
grant execute on function public.is_platform_admin() to authenticated;

-- Authenticated RPC surface used by the app.
grant execute on function public.add_guest(uuid, text) to authenticated;
grant execute on function public.archive_pelada_history(uuid, integer) to authenticated;
grant execute on function public.auto_close_peladas() to authenticated;
grant execute on function public.auto_open_peladas() to authenticated;
grant execute on function public.charge_member_payment(uuid, uuid, text) to authenticated;
grant execute on function public.claim_expo_push_token(text) to authenticated;
grant execute on function public.claim_expo_push_token(text, text) to authenticated;
grant execute on function public.claim_pelada_invites() to authenticated;
grant execute on function public.claim_push_subscription(text, text, text) to authenticated;
grant execute on function public.complete_voting(uuid) to authenticated;
grant execute on function public.delete_my_account() to authenticated;
grant execute on function public.get_pelada_cash_summary(uuid) to authenticated;
grant execute on function public.get_pelada_veto_counts() to authenticated;
grant execute on function public.get_pelada_vote_averages() to authenticated;
grant execute on function public.get_pelada_vote_completion_status() to authenticated;
grant execute on function public.get_pelada_vote_progress() to authenticated;
grant execute on function public.get_received_votes(uuid) to authenticated;
grant execute on function public.join_pelada_by_code(text) to authenticated;
grant execute on function public.postpone_event(uuid, text, text) to authenticated;
grant execute on function public.resolve_stat_contestation(uuid, boolean) to authenticated;
grant execute on function public.send_my_test_push() to authenticated;
grant execute on function public.set_member_blocked(uuid, uuid, boolean) to authenticated;
grant execute on function public.set_member_posicao_override(uuid, text) to authenticated;
grant execute on function public.set_member_tier(uuid, uuid, text) to authenticated;
grant execute on function public.set_my_presence(uuid, boolean) to authenticated;
grant execute on function public.set_my_status(uuid, text, text) to authenticated;
grant execute on function public.set_participant_status(uuid, uuid, text, text) to authenticated;
grant execute on function public.submit_stat_contestation(uuid, jsonb) to authenticated;
grant execute on function public.submit_veto(uuid, uuid) to authenticated;
grant execute on function public.submit_vote(uuid, uuid, integer) to authenticated;

-- The admin RPCs still verify is_platform_admin() internally.
grant execute on function public.admin_get_adoption_stats() to authenticated;
grant execute on function public.admin_get_cost_snapshots() to authenticated;
grant execute on function public.admin_get_financial_summary() to authenticated;
grant execute on function public.admin_get_platform_alerts(integer) to authenticated;
grant execute on function public.admin_get_platform_usage() to authenticated;
grant execute on function public.admin_get_recent_errors(integer) to authenticated;
grant execute on function public.admin_get_service_checks() to authenticated;
grant execute on function public.admin_get_subscription_summary() to authenticated;
