-- legacy-email-migration's Edge Function requested a confirmation to
-- whatever address the caller typed with no check that the address already
-- belongs to another account — Supabase's own unique constraint only fires
-- later, at updateUserById(), so an already-registered email got a spurious
-- "confirm your new email" message with no way to complete it. This lets the
-- Edge Function (service role) reject that case before sending.
create or replace function public.email_already_registered(p_email text)
returns boolean
language sql
security definer
set search_path = auth, public
stable
as $$
  select exists (select 1 from auth.users where lower(email) = lower(p_email));
$$;

revoke all on function public.email_already_registered(text) from public, anon, authenticated;
grant execute on function public.email_already_registered(text) to service_role;
