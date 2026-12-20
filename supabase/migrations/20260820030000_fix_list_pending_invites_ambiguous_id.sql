-- `supabase db lint` pegou: RETURNS TABLE(id uuid, ...) cria uma variável
-- plpgsql chamada `id` no escopo da function, que colide com
-- `auth.users.id` — "where id = auth.uid()" ficava ambíguo (sqlState
-- 42702). Corrige qualificando a coluna.
create or replace function list_my_pending_invites()
returns table (id uuid, pelada_id uuid, pelada_name text, invited_at timestamptz)
language plpgsql security definer set search_path = public as $$
declare
  v_email text;
begin
  select email into v_email from auth.users where auth.users.id = auth.uid();
  if v_email is null then return; end if;
  return query
    select pi.id, pi.pelada_id, p.name, pi.created_at
    from pelada_invites pi
    join peladas p on p.id = pi.pelada_id
    where lower(pi.email) = lower(v_email);
end;
$$;
