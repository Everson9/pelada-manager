-- Existing accounts may have been created before e-mail confirmation existed.
-- This snapshot is intentionally taken only once, at migration time: accounts
-- created afterwards are never considered legacy, regardless of confirmation
-- state. A separate server-side flow lets an owner prove a new e-mail without
-- relying on the potentially fake old address.
create table public.legacy_email_migrations (
  user_id uuid primary key references auth.users(id) on delete cascade,
  status text not null default 'pending'
    check (status in ('pending', 'confirmation_sent', 'completed')),
  grace_ends_at timestamptz not null default (now() + interval '30 days'),
  pending_email text,
  confirmation_token_hash text,
  confirmation_expires_at timestamptz,
  redirect_to text,
  last_requested_at timestamptz,
  request_window_started_at timestamptz,
  request_count_in_window integer not null default 0,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index legacy_email_migrations_pending_token_idx
  on public.legacy_email_migrations (confirmation_token_hash)
  where confirmation_token_hash is not null and status <> 'completed';

-- This is the cutover. Do not replace it with an email_confirmed_at check:
-- confirmation is mandatory for every new account after this migration.
insert into public.legacy_email_migrations (user_id)
select id from auth.users
on conflict (user_id) do nothing;

alter table public.legacy_email_migrations enable row level security;

create policy "Users can read their own legacy email migration"
  on public.legacy_email_migrations
  for select to authenticated
  using (user_id = auth.uid());

-- State changes happen exclusively in the Edge Function with the service key.
revoke all on public.legacy_email_migrations from anon, authenticated;
grant select on public.legacy_email_migrations to authenticated;
