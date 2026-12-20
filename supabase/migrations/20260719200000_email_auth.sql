-- Fase 2 / M2.0 — real email+password auth.
-- Signup no longer supplies a username, so profiles.username stops being
-- required/unique. Column kept (nullable) so M2.2 can repurpose it as a display
-- name without a churny rename. Email itself lives on auth.users, not here.

alter table profiles alter column username drop not null;

do $$
begin
  if exists (
    select 1 from pg_constraint
    where conname = 'profiles_username_key' and conrelid = 'profiles'::regclass
  ) then
    alter table profiles drop constraint profiles_username_key;
  end if;
end $$;

-- Auto-create a profiles row whenever an auth user is created. Runs security
-- definer so it bypasses the "user manages own profile" insert policy (the row
-- is created for the user by the system, atomically at signup — a client that
-- dies right after signUp never leaves an account with no profile).
create or replace function handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id) values (new.id)
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function handle_new_user();
