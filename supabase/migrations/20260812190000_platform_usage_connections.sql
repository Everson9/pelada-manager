-- Add the live database connection count to the daily capacity snapshot.

create or replace function collect_platform_usage()
returns void
language plpgsql
security definer
set search_path = public, storage, auth
as $$
declare
  v_today date := current_date;
  v_database_bytes bigint;
  v_storage_bytes bigint;
  v_auth_mau bigint;
  v_database_connections bigint;
begin
  v_database_bytes := pg_database_size(current_database());
  select coalesce(sum(coalesce((metadata ->> 'size')::bigint, 0)), 0)
    into v_storage_bytes
    from storage.objects;
  select count(*) into v_auth_mau
    from auth.users
    where last_sign_in_at >= now() - interval '30 days';
  select count(*) into v_database_connections
    from pg_stat_activity
    where datname = current_database();

  insert into platform_usage_snapshots (provider, metric, measured_on, used_value, limit_value, unit)
  values
    ('supabase', 'database_bytes', v_today, v_database_bytes, 500 * 1024 * 1024, 'bytes'),
    ('supabase', 'storage_bytes', v_today, v_storage_bytes, 1024 * 1024 * 1024, 'bytes'),
    ('supabase', 'auth_mau', v_today, v_auth_mau, 50000, 'users'),
    ('supabase', 'database_connections', v_today, v_database_connections, 60, 'connections')
  on conflict (provider, metric, measured_on) do update
    set used_value = excluded.used_value,
        limit_value = excluded.limit_value,
        unit = excluded.unit,
        collected_at = now();
end;
$$;
