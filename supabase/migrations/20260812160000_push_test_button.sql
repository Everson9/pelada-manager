-- Lets a signed-in person verify their own remote push delivery without
-- exposing the generic sender or letting them target somebody else.
create table if not exists push_test_log (
  user_id uuid primary key references auth.users(id) on delete cascade,
  last_sent_at timestamptz not null default now()
);

alter table push_test_log enable row level security;

create or replace function send_my_test_push()
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_sent_user_id uuid;
begin
  if auth.uid() is null then raise exception 'sessão expirada'; end if;

  insert into push_test_log (user_id, last_sent_at)
  values (auth.uid(), now())
  on conflict (user_id) do update
    set last_sent_at = excluded.last_sent_at
    where push_test_log.last_sent_at < now() - interval '5 minutes'
  returning user_id into v_sent_user_id;

  if v_sent_user_id is null then
    raise exception 'Aguarde cinco minutos para testar de novo.';
  end if;

  perform notif_fire_push(
    auth.uid(),
    'Teste de notificação',
    'Tudo certo: este dispositivo está pronto para receber os avisos da pelada.'
  );
end;
$$;

revoke all on function send_my_test_push() from public;
grant execute on function send_my_test_push() to authenticated;
