-- Correção de 20260815060000: a guarda usava `current_user` pra reconhecer a
-- chave de servidor, mas dentro de uma função `security definer` o
-- `current_user` é o DONO da função (postgres), nunca o papel de quem
-- chamou. A checagem então falhava sempre, inclusive pro caminho legítimo.
--
-- O papel real de quem chamou está no claim do JWT que o PostgREST repassa.
create or replace function seed_test_participation(
  p_event_id uuid,
  p_checkin boolean default false
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pelada_id uuid;
  v_invite text;
  v_count integer;
  v_jwt_role text := coalesce(
    nullif(current_setting('request.jwt.claims', true), '')::json ->> 'role',
    ''
  );
begin
  if v_jwt_role <> 'service_role'
     and not exists (select 1 from platform_admins where user_id = auth.uid()) then
    raise exception 'apenas administradores da plataforma';
  end if;

  select e.pelada_id, p.invite_code into v_pelada_id, v_invite
    from events e join peladas p on p.id = e.pelada_id
   where e.id = p_event_id;
  if v_pelada_id is null then
    raise exception 'rodada não encontrada';
  end if;
  if v_invite is null or v_invite not like 'TESTE%' then
    raise exception 'seed_test_participation só funciona em pelada de teste (invite_code TESTE*)';
  end if;

  alter table event_participants disable trigger notify_on_confirmation;
  alter table event_participants disable trigger notify_on_arrival;

  with ordered as (
    select m.id as member_id, row_number() over (order by m.name) as rn
      from members m where m.pelada_id = v_pelada_id
  )
  insert into event_participants (event_id, member_id, status, confirmou_em, pagou_em, presente, chegou_em)
  select
    p_event_id, o.member_id, 'confirmado', now(), now(),
    p_checkin,
    case when p_checkin then now() - make_interval(mins => (100 - o.rn)::int) else null end
  from ordered o
  on conflict (event_id, member_id) do update set
    status = 'confirmado',
    confirmou_em = coalesce(event_participants.confirmou_em, now()),
    pagou_em = coalesce(event_participants.pagou_em, now()),
    presente = excluded.presente,
    chegou_em = coalesce(event_participants.chegou_em, excluded.chegou_em);

  get diagnostics v_count = row_count;

  alter table event_participants enable trigger notify_on_confirmation;
  alter table event_participants enable trigger notify_on_arrival;

  return v_count;
end;
$$;

revoke all on function seed_test_participation(uuid, boolean) from public;
revoke execute on function seed_test_participation(uuid, boolean) from anon;
grant execute on function seed_test_participation(uuid, boolean) to authenticated;
