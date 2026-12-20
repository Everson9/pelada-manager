-- Supabase Advisor: Auth RLS Initialization Plan
--
-- Calling auth.uid() directly in an RLS predicate can make Postgres evaluate
-- it once per candidate row. Wrapping it in a scalar SELECT lets the planner
-- initialise it once per statement. The authorization result is identical.
--
-- Work from pg_policy so this fixes every currently active public policy,
-- including policies that were introduced by later migrations.
do $$
declare
  policy_record record;
  using_expression text;
  check_expression text;
  updated_count integer := 0;
begin
  for policy_record in
    select
      policy.polname,
      namespace.nspname as schema_name,
      relation.relname as table_name,
      pg_get_expr(policy.polqual, policy.polrelid) as using_expression,
      pg_get_expr(policy.polwithcheck, policy.polrelid) as check_expression
    from pg_policy policy
    join pg_class relation on relation.oid = policy.polrelid
    join pg_namespace namespace on namespace.oid = relation.relnamespace
    where namespace.nspname = 'public'
      and (
        coalesce(pg_get_expr(policy.polqual, policy.polrelid), '') like '%auth.uid()%' or
        coalesce(pg_get_expr(policy.polwithcheck, policy.polrelid), '') like '%auth.uid()%'
      )
  loop
    using_expression := replace(policy_record.using_expression, 'auth.uid()', '(select auth.uid())');
    check_expression := replace(policy_record.check_expression, 'auth.uid()', '(select auth.uid())');

    if using_expression is not null and check_expression is not null then
      execute format(
        'alter policy %I on %I.%I using (%s) with check (%s)',
        policy_record.polname, policy_record.schema_name, policy_record.table_name,
        using_expression, check_expression
      );
    elsif using_expression is not null then
      execute format(
        'alter policy %I on %I.%I using (%s)',
        policy_record.polname, policy_record.schema_name, policy_record.table_name,
        using_expression
      );
    elsif check_expression is not null then
      execute format(
        'alter policy %I on %I.%I with check (%s)',
        policy_record.polname, policy_record.schema_name, policy_record.table_name,
        check_expression
      );
    end if;

    updated_count := updated_count + 1;
  end loop;

  raise notice 'Optimized auth.uid() initialization in % active RLS policies.', updated_count;
end;
$$;
