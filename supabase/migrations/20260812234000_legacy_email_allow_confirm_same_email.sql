-- Some legacy accounts (created before email confirmation was mandatory) used
-- a REAL address that was simply never confirmed — not a fake placeholder.
-- Those users have nothing to "migrate to": they just need their existing
-- address confirmed. But email_already_registered() checked ALL of
-- auth.users with no exclusion, so a user typing their own current email hit
-- a false "email_taken" (it found their own row). Add an exclusion param so
-- checking "is this email taken by someone ELSE" actually excludes self.
create or replace function public.email_already_registered(p_email text, p_exclude_user_id uuid default null)
returns boolean
language sql
security definer
set search_path = auth, public
stable
as $$
  select exists (
    select 1 from auth.users
    where lower(email) = lower(p_email)
      and (p_exclude_user_id is null or id <> p_exclude_user_id)
  );
$$;

revoke all on function public.email_already_registered(text, uuid) from public, anon, authenticated;
grant execute on function public.email_already_registered(text, uuid) to service_role;

-- Old single-arg overload is no longer called by the Edge Function; drop it
-- so nothing accidentally keeps using the self-blocking version.
drop function if exists public.email_already_registered(text);
