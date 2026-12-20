-- Native push (Android/iOS standalone builds) uses Expo's push token format
-- instead of the Web Push endpoint+keys shape push_subscriptions stores —
-- separate table rather than nullable columns bolted onto that one.
create table expo_push_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  token text not null unique,
  created_at timestamptz not null default now()
);

alter table expo_push_tokens enable row level security;
create policy "manage own expo push tokens" on expo_push_tokens for all
  using (user_id = auth.uid())
  with check (user_id = auth.uid());
