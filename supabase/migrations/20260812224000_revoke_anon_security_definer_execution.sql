-- Supabase grants anon EXECUTE on new public functions by default. SECURITY
-- DEFINER functions must never be callable without a session; trigger and
-- service-role execution are unaffected by revoking this client-facing grant.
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
    execute format('revoke execute on function %s from anon', function_record.identity);
    revoked_count := revoked_count + 1;
  end loop;

  raise notice 'Revoked anonymous execution from % SECURITY DEFINER functions.', revoked_count;
end;
$$;
