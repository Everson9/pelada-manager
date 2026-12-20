-- Account self-service. The function never accepts a user id: it can only
-- delete the authenticated caller, and foreign-key cascades remove their data.
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = auth, public
as $$
begin
  if auth.uid() is null then
    raise exception 'Autenticação obrigatória';
  end if;

  delete from auth.users where id = auth.uid();
end;
$$;

revoke all on function public.delete_my_account() from public;
grant execute on function public.delete_my_account() to authenticated;
