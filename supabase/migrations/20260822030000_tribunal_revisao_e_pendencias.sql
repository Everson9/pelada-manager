-- Fechamento do Tribunal: hora de revisão + pendência da diretoria.
-- Spec: .specs/features/tribunal-fechamento/spec.md
--
-- Dois problemas que o UAT expôs:
--
-- 1) Quando o último jogador concluía, `complete_voting` encurtava a janela pra
--    AGORA — a rodada morria no mesmo segundo, sem chance de rever uma nota
--    depois de ver como ficou o resultado.
-- 2) Contestação pendente não segurava nada: o prazo vencia, a rodada virava
--    histórico com o número errado e o pedido de correção ficava pendurado
--    pra sempre, sem ninguém ser avisado.
--
-- Agora "votação encerrada" (relógio) e "Tribunal finalizado" (relógio E sem
-- contestação pendente) são coisas diferentes.

alter table pelada_history
  add column if not exists review_started_at timestamptz;

comment on column pelada_history.review_started_at is
  'Quando o último votante concluiu e a hora de revisão começou. Marca a '
  'transição UMA vez: sem isso, cada conclusão repetida empurraria '
  'voting_closes_at pra frente eternamente.';

alter table notifications drop constraint if exists notifications_type_check;
alter table notifications add constraint notifications_type_check check (
  type in (
    'confirmation', 'round_opened', 'round_cancelled', 'payment_reminder',
    'monthly_payment_open', 'monthly_due_reminder', 'monthly_payment_overdue',
    'round_finished', 'round_postponed', 'round_local_changed',
    'confirmation_deadline_reminder', 'arrival', 'payment_confirmed',
    'round_started', 'mural_post', 'birthday', 'mercado_results',
    'stat_contestation', 'payment_charge',
    -- TR-03
    'tribunal_review', 'tribunal_pending_contestations'
  )
);

-- ---------------------------------------------------------------------------
-- Quantas contestações ainda esperam decisão, por rodada.
--
-- `stat_contestations` só é legível pelo autor e pela diretoria (anonimato do
-- pedido). Mas TODO membro precisa saber que a rodada está travada esperando a
-- diretoria — o número, nunca o conteúdo. Daí a view: ela é dona da consulta e
-- devolve só a contagem, com o mesmo teste de pertencimento das outras.
create or replace view pelada_pending_contestations as
  select h.id as history_id,
         h.pelada_id,
         count(c.id) filter (where c.status = 'pending') as pending_count
    from pelada_history h
    left join stat_contestations c on c.history_id = h.id
   where is_pelada_organizer(h.pelada_id) or is_pelada_member(h.pelada_id)
   group by h.id, h.pelada_id;

grant select on pelada_pending_contestations to authenticated;

-- ---------------------------------------------------------------------------
-- TR-01/TR-03: o último a concluir abre a hora de revisão e avisa todo mundo.
create or replace function complete_voting(p_history_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pelada_id uuid;
  v_voter_member_id uuid;
  v_voting_closes_at timestamptz;
  v_review_started_at timestamptz;
  v_total_eligible integer;
  v_total_completed integer;
  v_pendentes integer;
  r record;
begin
  select pelada_id, voting_closes_at, review_started_at
    into v_pelada_id, v_voting_closes_at, v_review_started_at
    from pelada_history where id = p_history_id;
  if v_pelada_id is null then raise exception 'histórico não encontrado'; end if;
  if now() > v_voting_closes_at then raise exception 'janela de votação encerrada'; end if;

  select m.id into v_voter_member_id
    from members m where m.pelada_id = v_pelada_id and m.user_id = auth.uid();
  if v_voter_member_id is null then raise exception 'você não é membro desta pelada'; end if;

  if not exists (
    select 1 from pelada_history_participants
    where history_id = p_history_id and member_id = v_voter_member_id
  ) then raise exception 'você não jogou nesta pelada'; end if;

  insert into pelada_vote_completions (history_id, voter_member_id)
  values (p_history_id, v_voter_member_id)
  on conflict (history_id, voter_member_id) do nothing;

  -- Eleitorado = quem jogou a rodada E tem conta pra votar.
  select count(*) into v_total_eligible
    from pelada_history_participants hp
    join members m on m.id = hp.member_id
   where hp.history_id = p_history_id and m.user_id is not null;

  select count(*) into v_total_completed
    from pelada_vote_completions
   where history_id = p_history_id;

  -- Só na PRIMEIRA vez que todo mundo está concluído. A janela passa a ser
  -- exatamente uma hora a partir de agora — pode encurtar (todos votaram cedo)
  -- ou esticar (o último votou faltando dez minutos), porque o que importa é
  -- ter uma hora de revisão de verdade, não o que sobrava do prazo.
  if v_total_eligible > 0 and v_total_completed >= v_total_eligible and v_review_started_at is null then
    update pelada_history
       set review_started_at = now(),
           voting_closes_at = now() + interval '1 hour'
     where id = p_history_id;

    select count(*) into v_pendentes
      from stat_contestations
     where history_id = p_history_id and status = 'pending';

    for r in
      select distinct m.user_id, hp.member_id
        from pelada_history_participants hp
        join members m on m.id = hp.member_id
       where hp.history_id = p_history_id and m.user_id is not null
    loop
      insert into notifications (user_id, pelada_id, type, title, body)
      values (
        r.user_id, v_pelada_id, 'tribunal_review',
        'Votação encerrada',
        'Todo mundo votou. Você tem 1 hora pra revisar suas notas e contestar algum número antes do Tribunal fechar.'
      );
      perform notif_fire_push(r.user_id, 'Votação encerrada', 'Você tem 1 hora pra revisar suas notas antes do Tribunal fechar.');
    end loop;

    -- A diretoria leva um recado a mais: é ela que destrava o fechamento.
    if v_pendentes > 0 then
      for r in
        select distinct m.user_id from members m
         where m.pelada_id = v_pelada_id and m.user_id is not null
           and (
             exists (select 1 from peladas p where p.id = v_pelada_id and p.owner_id = m.user_id)
             or exists (select 1 from pelada_organizers o where o.pelada_id = v_pelada_id and o.user_id = m.user_id)
           )
      loop
        insert into notifications (user_id, pelada_id, type, title, body)
        values (
          r.user_id, v_pelada_id, 'tribunal_pending_contestations',
          'Contestações esperando você',
          v_pendentes || ' contestação(ões) pendente(s). O Tribunal não fecha e a próxima pelada não pode ser marcada até você aprovar ou recusar.'
        );
        perform notif_fire_push(r.user_id, 'Contestações esperando você', 'O Tribunal não fecha enquanto houver contestação pendente.');
      end loop;
    end if;
  end if;
end;
$$;

revoke all on function complete_voting(uuid) from public;
revoke execute on function complete_voting(uuid) from anon;
grant execute on function complete_voting(uuid) to authenticated;
