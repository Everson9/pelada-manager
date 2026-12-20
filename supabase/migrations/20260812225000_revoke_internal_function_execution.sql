-- Trigger functions and these helpers are implementation details. They run as
-- the trigger/function owner or service_role, never as an app user.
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
      and procedure.prorettype = 'trigger'::regtype
  loop
    execute format('revoke execute on function %s from authenticated', function_record.identity);
    revoked_count := revoked_count + 1;
  end loop;

  raise notice 'Revoked signed-in execution from % trigger functions.', revoked_count;
end;
$$;

revoke execute on function public.notif_fire_push(uuid, text, text) from authenticated;
revoke execute on function public.notif_organizer_recipients(uuid) from authenticated;
revoke execute on function public.sync_monthly_delinquency(uuid) from authenticated;
revoke execute on function public.mensalista_effective_limit(uuid, uuid) from authenticated;
revoke execute on function public.mensalista_try_promote(uuid) from authenticated;
revoke execute on function public.collect_platform_usage() from authenticated;
