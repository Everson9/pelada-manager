-- R2.3: infrastructure service health and deduplicated platform alerts.
-- Raw CPU counters are kept separately so percent usage can be calculated
-- from the delta between two trusted Supabase Metrics API samples.

create table platform_runtime_samples (
  provider text not null check (provider = 'supabase'),
  metric text not null check (metric = 'database_cpu_counters'),
  total_seconds numeric not null,
  idle_seconds numeric not null,
  collected_at timestamptz not null default now(),
  primary key (provider, metric, collected_at)
);

create table platform_service_checks (
  service text primary key check (service in ('website', 'supabase_metrics', 'brevo', 'vercel')),
  status text not null check (status in ('healthy', 'warning', 'critical', 'unavailable')),
  detail text not null,
  response_ms integer check (response_ms is null or response_ms >= 0),
  checked_at timestamptz not null default now()
);

create table platform_alerts (
  fingerprint text primary key,
  severity text not null check (severity in ('warning', 'critical')),
  title text not null,
  detail text not null,
  first_detected_at timestamptz not null default now(),
  last_detected_at timestamptz not null default now(),
  resolved_at timestamptz
);

alter table platform_runtime_samples enable row level security;
alter table platform_service_checks enable row level security;
alter table platform_alerts enable row level security;

create or replace function admin_get_service_checks()
returns table (service text, status text, detail text, response_ms integer, checked_at timestamptz)
language plpgsql security definer stable set search_path = public
as $$
begin
  if not is_platform_admin() then raise exception 'sem permissÃ£o'; end if;
  return query select c.service, c.status, c.detail, c.response_ms, c.checked_at
    from platform_service_checks c order by c.service;
end;
$$;

create or replace function admin_get_platform_alerts(p_limit integer default 20)
returns table (fingerprint text, severity text, title text, detail text, first_detected_at timestamptz, last_detected_at timestamptz, resolved_at timestamptz)
language plpgsql security definer stable set search_path = public
as $$
begin
  if not is_platform_admin() then raise exception 'sem permissÃ£o'; end if;
  return query select a.fingerprint, a.severity, a.title, a.detail, a.first_detected_at, a.last_detected_at, a.resolved_at
    from platform_alerts a
    order by (a.resolved_at is null) desc, a.last_detected_at desc
    limit greatest(1, least(coalesce(p_limit, 20), 100));
end;
$$;

revoke all on function admin_get_service_checks() from public;
revoke all on function admin_get_platform_alerts(integer) from public;
grant execute on function admin_get_service_checks() to authenticated;
grant execute on function admin_get_platform_alerts(integer) to authenticated;
