-- R2: observability and the private, cross-pelada admin dashboard.
--
-- Bootstrap a platform administrator manually, after this migration is
-- applied, with a real account created by Supabase Auth:
--   insert into platform_admins (user_id)
--   select id from auth.users where email = '<seu-email>';

create table platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table platform_admins enable row level security;

create or replace function is_platform_admin()
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1 from platform_admins where user_id = auth.uid()
  );
$$;

revoke all on function is_platform_admin() from public;
grant execute on function is_platform_admin() to authenticated;

create table app_errors (
  id uuid primary key default gen_random_uuid(),
  occurred_at timestamptz not null default now(),
  platform text not null check (platform in ('web', 'native', 'edge-function')),
  source text not null,
  message text not null,
  stack text,
  user_id uuid references auth.users(id) on delete set null,
  pelada_id uuid references peladas(id) on delete set null,
  context jsonb,
  created_at timestamptz not null default now()
);

create index app_errors_occurred_at_idx on app_errors (occurred_at desc);
alter table app_errors enable row level security;

create policy "authenticated users report own errors" on app_errors
  for insert to authenticated
  with check (user_id is null or user_id = auth.uid());

create table platform_cost_snapshots (
  id uuid primary key default gen_random_uuid(),
  competencia date not null,
  service text not null,
  usage_label text not null,
  limit_label text,
  plan text not null,
  updated_at timestamptz not null default now()
);

create index platform_cost_snapshots_service_competencia_idx
  on platform_cost_snapshots (service, competencia desc);
alter table platform_cost_snapshots enable row level security;

create policy "platform admin manages cost snapshots" on platform_cost_snapshots
  for all to authenticated
  using (is_platform_admin())
  with check (is_platform_admin());

create or replace function admin_get_adoption_stats()
returns table (
  total_peladas bigint,
  total_members_with_account bigint,
  active_last_7d bigint
)
language plpgsql
security definer
stable
set search_path = public, auth
as $$
begin
  if not is_platform_admin() then raise exception 'sem permissão'; end if;

  return query select
    (select count(*) from public.peladas),
    (select count(*) from public.members where user_id is not null),
    (select count(*) from auth.users where last_sign_in_at > now() - interval '7 days');
end;
$$;

create or replace function admin_get_recent_errors(p_limit integer default 50)
returns table (
  source text,
  message text,
  occurrences bigint,
  last_occurred_at timestamptz
)
language plpgsql
security definer
stable
set search_path = public
as $$
begin
  if not is_platform_admin() then raise exception 'sem permissão'; end if;
  if p_limit is null or p_limit < 1 or p_limit > 100 then
    raise exception 'limite inválido';
  end if;

  return query
    select e.source, e.message, count(*) as occurrences, max(e.occurred_at) as last_occurred_at
    from app_errors e
    group by e.source, e.message
    order by occurrences desc, last_occurred_at desc
    limit p_limit;
end;
$$;

create or replace function admin_get_subscription_summary()
returns table (scope text, status text, total bigint)
language plpgsql
security definer
stable
set search_path = public
as $$
begin
  if not is_platform_admin() then raise exception 'sem permissão'; end if;

  return query
    select s.scope, s.status, count(*) as total
    from subscriptions s
    group by s.scope, s.status
    order by s.scope, s.status;
end;
$$;

create or replace function admin_get_cost_snapshots()
returns table (
  competencia date,
  service text,
  usage_label text,
  limit_label text,
  plan text,
  updated_at timestamptz
)
language plpgsql
security definer
stable
set search_path = public
as $$
begin
  if not is_platform_admin() then raise exception 'sem permissão'; end if;

  return query
    select distinct on (c.service)
      c.competencia, c.service, c.usage_label, c.limit_label, c.plan, c.updated_at
    from platform_cost_snapshots c
    order by c.service, c.competencia desc;
end;
$$;

revoke all on function admin_get_adoption_stats() from public;
revoke all on function admin_get_recent_errors(integer) from public;
revoke all on function admin_get_subscription_summary() from public;
revoke all on function admin_get_cost_snapshots() from public;
grant execute on function admin_get_adoption_stats() to authenticated;
grant execute on function admin_get_recent_errors(integer) to authenticated;
grant execute on function admin_get_subscription_summary() to authenticated;
grant execute on function admin_get_cost_snapshots() to authenticated;
