-- `set_my_presence`: ler `startedAt` como numeric em vez de bigint.
--
-- Achado exercitando a RPC de verdade (A9) logo depois de publicá-la: um
-- `startedAt` com casa decimal derrubava a função inteira com
-- `invalid input syntax for type bigint`. Não é falha ativa — o app grava
-- `Date.now()`, que é inteiro, e o JSON sai sem fração. Mas o modo de falhar é
-- o pior que existe: o membro comum não consegue fazer check-in, e o que ele vê
-- é um erro cru do Postgres.
--
-- `::numeric` aceita os dois formatos e a divisão por 1000.0 já era numeric de
-- qualquer forma — o `::bigint` não estava comprando precisão nenhuma, só
-- estreitando o que a função aceita.
--
-- Nada mais muda: o resto do corpo é idêntico ao de
-- `20260824040000_self_checkin_respeita_retardatario.sql`.
create or replace function set_my_presence(p_event_id uuid, p_presente boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_member_id uuid;
  v_pelada_id uuid;
  v_match jsonb;
  v_matches_played integer;
  v_regra_ligada boolean;
  v_grace_seconds integer;
  v_elapsed_seconds numeric;
  v_rodada_engrenou boolean;
  v_max_queue integer;
  v_queue_position integer;
begin
  select m.id, e.pelada_id, e.match_state, coalesce(e.matches_played, 0)
    into v_member_id, v_pelada_id, v_match, v_matches_played
    from members m
    join events e on e.id = p_event_id
   where m.pelada_id = e.pelada_id
     and m.user_id = auth.uid();

  if v_member_id is null then
    raise exception 'não é membro desta pelada';
  end if;

  if not exists (
    select 1 from event_participants
     where event_id = p_event_id
       and member_id = v_member_id
       and status = 'confirmado'
  ) then
    raise exception 'somente jogador confirmado pode fazer check-in';
  end if;

  -- Sair da lista nunca move ninguém na fila — só chegar é que custa.
  if not p_presente then
    update event_participants
       set presente = false,
           chegou_em = null,
           -- A ordem manual de chegada (arrastar na lista) morre junto com a
           -- presença: guardá-la faria a próxima chegada dele entrar com um
           -- lugar velho, na frente de quem chegou de verdade.
           chegada_ordem = null
     where event_id = p_event_id
       and member_id = v_member_id;
    return;
  end if;

  select coalesce(p.sorteio_retardatario_enabled, true),
         coalesce(p.sorteio_retardatario_minutos, 5) * 60
    into v_regra_ligada, v_grace_seconds
    from peladas p
   where p.id = v_pelada_id;

  -- Com bola rolando manda o relógio DESTA partida; parado, manda o estado da
  -- rodada. Somar os dois com OU foi o bug pego em campo — `matches_played > 0`
  -- matava a janela em toda partida depois da primeira.
  v_elapsed_seconds := case v_match->>'status'
    when 'running' then greatest(
      0,
      extract(epoch from now()) - ((v_match->>'startedAt')::numeric / 1000.0)
    )
    when 'paused' then greatest(
      0,
      (v_match->>'durationSeconds')::numeric
        - coalesce((v_match->>'pausedRemainingSeconds')::numeric, 0)
    )
    else null
  end;

  v_rodada_engrenou := case
    when not coalesce(v_regra_ligada, true) then false
    when v_elapsed_seconds is not null then v_elapsed_seconds >= v_grace_seconds
    else v_matches_played > 0
  end;

  v_queue_position := null;
  if v_rodada_engrenou then
    -- `max(queue_position) + 1` lido sem trava daria o MESMO número pra dois
    -- membros que fizerem check-in no mesmo instante (a coluna não tem unique),
    -- e a ordem entre eles no sorteio viraria acaso. Travar a linha do evento
    -- serializa só os check-ins da mesma rodada — que é exatamente o escopo em
    -- que o número precisa ser único.
    perform 1 from events where id = p_event_id for update;

    select coalesce(max(queue_position), -1) + 1
      into v_max_queue
      from event_participants
     where event_id = p_event_id;

    -- Só entra pelo fim da fila quem chega DE FORA: já estar em quadra ou já
    -- ter número não pode ser renumerado por um check-in repetido.
    select case
             when ep.team_id is null and ep.queue_position is null then v_max_queue
             else ep.queue_position
           end
      into v_queue_position
      from event_participants ep
     where ep.event_id = p_event_id
       and ep.member_id = v_member_id;
  else
    select ep.queue_position
      into v_queue_position
      from event_participants ep
     where ep.event_id = p_event_id
       and ep.member_id = v_member_id;
  end if;

  update event_participants
     set presente = true,
         chegou_em = coalesce(chegou_em, now()),
         chegada_ordem = null,
         queue_position = v_queue_position
   where event_id = p_event_id
     and member_id = v_member_id;
end;
$$;

revoke execute on function set_my_presence(uuid, boolean) from anon;
grant execute on function set_my_presence(uuid, boolean) to authenticated;
