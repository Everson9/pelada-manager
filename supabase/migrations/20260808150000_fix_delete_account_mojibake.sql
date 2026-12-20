-- 20260808120000 saved this error string as UTF-8 read/written through
-- Latin-1, corrupting it to "AutenticaÃ§Ã£o obrigatÃ³ria". Re-create with the
-- correct text; function body otherwise unchanged.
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
