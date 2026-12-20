create table platform_financial_snapshots (
  period_start date not null,
  currency text not null,
  gross_cents bigint not null default 0 check (gross_cents >= 0),
  stripe_fees_cents bigint not null default 0 check (stripe_fees_cents >= 0),
  refunds_cents bigint not null default 0 check (refunds_cents >= 0),
  net_cents bigint not null default 0,
  mrr_cents bigint not null default 0 check (mrr_cents >= 0),
  active_subscriptions integer not null default 0 check (active_subscriptions >= 0),
  trialing_subscriptions integer not null default 0 check (trialing_subscriptions >= 0),
  collected_at timestamptz not null default now(),
  primary key (period_start, currency)
);

alter table platform_financial_snapshots enable row level security;

create or replace function admin_get_financial_summary()
returns table (
  period_start date,
  currency text,
  gross_cents bigint,
  stripe_fees_cents bigint,
  refunds_cents bigint,
  net_cents bigint,
  mrr_cents bigint,
  active_subscriptions integer,
  trialing_subscriptions integer,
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
    select s.period_start, s.currency, s.gross_cents, s.stripe_fees_cents,
      s.refunds_cents, s.net_cents, s.mrr_cents, s.active_subscriptions,
      s.trialing_subscriptions, s.collected_at
    from platform_financial_snapshots s
    order by s.period_start desc, s.collected_at desc
    limit 1;
end;
$$;

revoke all on function admin_get_financial_summary() from public;
grant execute on function admin_get_financial_summary() to authenticated;
