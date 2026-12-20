-- R2.1: normalized daily capacity snapshots for the private platform dashboard.
-- Provider secrets stay in Edge Function secrets; this table only stores
-- aggregate usage numbers that are safe for the platform administrator.

create table platform_usage_snapshots (
  provider text not null check (provider in ('supabase', 'brevo')),
  metric text not null,
  measured_on date not null,
  used_value numeric not null check (used_value >= 0),
  limit_value numeric check (limit_value is null or limit_value > 0),
  unit text not null,
  collected_at timestamptz not null default now(),
  primary key (provider, metric, measured_on)
);

alter table platform_usage_snapshots enable row level security;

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
begin
  v_database_bytes := pg_database_size(current_database());
  select coalesce(sum(coalesce((metadata ->> 'size')::bigint, 0)), 0)
    into v_storage_bytes
    from storage.objects;
  select count(*) into v_auth_mau
    from auth.users
    where last_sign_in_at >= now() - interval '30 days';

  insert into platform_usage_snapshots (provider, metric, measured_on, used_value, limit_value, unit)
  values
    ('supabase', 'database_bytes', v_today, v_database_bytes, 500 * 1024 * 1024, 'bytes'),
    ('supabase', 'storage_bytes', v_today, v_storage_bytes, 1024 * 1024 * 1024, 'bytes'),
    ('supabase', 'auth_mau', v_today, v_auth_mau, 50000, 'users')
  on conflict (provider, metric, measured_on) do update
    set used_value = excluded.used_value,
        limit_value = excluded.limit_value,
        unit = excluded.unit,
        collected_at = now();
end;
$$;

revoke all on function collect_platform_usage() from public;
grant execute on function collect_platform_usage() to service_role;

create or replace function admin_get_platform_usage()
returns table (
  provider text,
  metric text,
  used_value numeric,
  limit_value numeric,
  unit text,
  collected_at timestamptz
)
language plpgsql
security definer
stable
set search_path = public
as $$
begin
  if not is_platform_admin() then raise exception 'sem permissão'; end if;

  return query
    select distinct on (s.provider, s.metric)
      s.provider, s.metric, s.used_value, s.limit_value, s.unit, s.collected_at
    from platform_usage_snapshots s
    order by s.provider, s.metric, s.measured_on desc, s.collected_at desc;
end;
$$;

revoke all on function admin_get_platform_usage() from public;
grant execute on function admin_get_platform_usage() to authenticated;
