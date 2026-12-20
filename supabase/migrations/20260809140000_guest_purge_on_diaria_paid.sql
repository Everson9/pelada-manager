-- Guests ("convidado temporário", is_guest=true) used to be purged the
-- instant a round got finalized (archive_pelada_history) — before the dono
-- had any real chance to collect/track their diária payment, since the
-- member row (and, via CASCADE, their diarista_pagamentos row) was already
-- gone. Correct behavior: a guest sticks around — visible in Cobranças,
-- payable like anyone else — until the diretoria actually dá baixa on their
-- diária. Only then do they disappear. If never paid, they stay forever
-- (dono's call to resolve or ignore).

-- 1) diarista_pagamentos.member_id must survive a guest's deletion (CASCADE
--    would erase the paid entry from Caixa's cash-flow history the moment
--    the guest who generated it gets purged — an already-collected real
--    payment shouldn't vanish from the ledger).
alter table diarista_pagamentos drop constraint diarista_pagamentos_member_id_fkey;
alter table diarista_pagamentos
  add constraint diarista_pagamentos_member_id_fkey
  foreign key (member_id) references members(id) on delete set null;

-- 2) Stop purging guests at finalize time.
create or replace function archive_pelada_history(p_event_id uuid, p_voting_window_hours integer default 5)
returns uuid
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_pelada_id uuid;
  v_started_at timestamptz;
  v_matches_played integer;
  v_history_id uuid;
  v_eligible_voters integer;
  v_status text;
  v_date text;
  v_hora_fim text;
  v_auto_encerramento_enabled boolean;
  v_auto_eligible boolean := false;
begin
  select pelada_id, match_day_started_at, matches_played, status, date, hora_fim
    into v_pelada_id, v_started_at, v_matches_played, v_status, v_date, v_hora_fim
    from events where id = p_event_id;

  if v_pelada_id is null then raise exception 'evento não encontrado'; end if;

  if not is_pelada_organizer(v_pelada_id) then
    select auto_encerramento_enabled into v_auto_encerramento_enabled
      from peladas where id = v_pelada_id;
    if v_auto_encerramento_enabled and v_status = 'em_jogo' and v_hora_fim is not null then
      v_auto_eligible := timezone('America/Recife', now()) >= (to_date(v_date, 'DD/MM/YYYY') + v_hora_fim::time);
    end if;
    if not v_auto_eligible then
      raise exception 'apenas diretoria pode finalizar a pelada';
    end if;
  end if;

  insert into pelada_history (pelada_id, event_id, started_at, finished_at, matches_count, voting_closes_at)
  values (v_pelada_id, p_event_id, v_started_at, now(), coalesce(v_matches_played, 0), now())
  returning id into v_history_id;

  insert into pelada_history_participants
    (history_id, member_id, name, gols_dia, assistencias_dia, faltas_dia, desarmes_dia, defesas_dificeis_dia,
     vitorias_dia, empates_dia, derrotas_dia, games_played)
  select v_history_id, m.id, m.name, ep.gols_dia, ep.assistencias_dia, ep.faltas_dia,
         ep.desarmes_dia, ep.defesas_dificeis_dia, ep.vitorias_dia, ep.empates_dia, ep.derrotas_dia,
         coalesce(ep.games_played, 0)
    from event_participants ep
    join members m on m.id = ep.member_id
   where ep.event_id = p_event_id and ep.presente = true;

  select count(*) into v_eligible_voters
    from pelada_history_participants hp
    join members m on m.id = hp.member_id
   where hp.history_id = v_history_id and m.user_id is not null;

  if v_eligible_voters >= 2 then
    update pelada_history
       set voting_closes_at = now() + (p_voting_window_hours || ' hours')::interval
     where id = v_history_id;
  end if;

  -- Guest purge REMOVED here — see trg_delete_paid_guest below, fires once
  -- their diária is actually settled instead of unconditionally right now.

  return v_history_id;
end;
$function$;

-- 3) A guest disappears the moment their diária gets marked paid.
create or replace function trg_delete_paid_guest()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.pago_em is not null then
    delete from members where id = new.member_id and is_guest = true;
  end if;
  return new;
end;
$$;

drop trigger if exists delete_paid_guest_trigger on diarista_pagamentos;
create trigger delete_paid_guest_trigger
  after insert or update on diarista_pagamentos
  for each row execute function trg_delete_paid_guest();
