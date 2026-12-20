-- Ferramenta de UAT: põe todos os membros de uma pelada de TESTE dentro de
-- uma rodada (confirmação e, opcionalmente, check-in) sem disparar
-- notificação nem push.
--
-- Por que existe: marcar presença em massa por PostgREST dispara
-- `notify_on_confirmation` e `notify_on_arrival` uma vez por linha. Foi assim
-- que 2026-08-14 gerou ~1000 pushes reais pro dono (item 14 do STATE.md), e
-- foi assim que o seed de 2026-08-15 escapou 29 notificações de rodada
-- aberta. Desligar gatilho exige SQL numa transação, o que PostgREST não faz
-- — daí a função.
--
-- TRÊS GUARDAS, porque isso escreve direto em dado de rodada:
--   1. só aceita pelada cujo `invite_code` comece com 'TESTE' — numa pelada
--      real levanta exceção e não escreve nada;
--   2. só quem está em `platform_admins` pode executar;
--   3. os gatilhos são reativados no fim, e qualquer erro no meio faz o
--      rollback devolver a tabela com eles ligados.
--
-- `chegou_em` é escalonado em minutos: a ordem de chegada é critério real do
-- sorteio, então todo mundo com o mesmo horário deixaria o desempate
-- indefinido e o teste não provaria nada.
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
begin
  -- `service_role` é o caminho usado pela máquina de quem faz o UAT (chave
  -- de servidor, sem sessão de usuário, então auth.uid() é nulo). Pelo app,
  -- só administrador da plataforma.
  if current_user <> 'service_role'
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
