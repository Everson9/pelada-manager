-- Quem organiza a pelada também precisa saber que a votação fechou.
--
-- O dono estranhou não receber nada na conta do tio (UAT de 24/08): o aviso de
-- "votação encerrada" ia só para quem JOGOU a rodada, e a diretoria só levava
-- recado extra se houvesse contestação pendente. Só que é a diretoria que
-- destrava o fechamento — e é ela que precisa saber que a janela de uma hora
-- começou a correr, tendo jogado ou não.
--
-- Dois textos, não um: para quem jogou, o convite é revisar as PRÓPRIAS notas;
-- para quem não jogou, o que importa é que a rodada entrou em revisão e fecha
-- em uma hora. Mandar o texto do jogador para quem não pisou na quadra seria
-- convidá-lo a revisar notas que não existem.
--
-- Ninguém recebe dois avisos: o segundo laço exclui quem já apareceu no
-- primeiro.
create or replace function public.complete_voting(p_history_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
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

    -- Dono e diretoria que NÃO jogaram. Sem isto, quem administra a pelada
    -- descobria que a rodada tinha entrado em revisão só abrindo o app por
    -- conta própria — e a janela é de uma hora.
    for r in
      select distinct m.user_id
        from members m
       where m.pelada_id = v_pelada_id
         and m.user_id is not null
         and (
           exists (select 1 from peladas p where p.id = v_pelada_id and p.owner_id = m.user_id)
           or exists (select 1 from pelada_organizers o where o.pelada_id = v_pelada_id and o.user_id = m.user_id)
         )
         and not exists (
           select 1
             from pelada_history_participants hp
             join members jogou on jogou.id = hp.member_id
            where hp.history_id = p_history_id and jogou.user_id = m.user_id
         )
    loop
      insert into notifications (user_id, pelada_id, type, title, body)
      values (
        r.user_id, v_pelada_id, 'tribunal_review',
        'Votação encerrada',
        'Todo mundo já votou nesta rodada. O Tribunal fica aberto por 1 hora pra revisão e contestação, e fecha depois disso.'
      );
      perform notif_fire_push(r.user_id, 'Votação encerrada', 'A rodada entrou em revisão. O Tribunal fecha em 1 hora.');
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
$function$;
