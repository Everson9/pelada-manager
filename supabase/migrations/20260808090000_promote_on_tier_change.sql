-- Follow-up to 20260808080000: same symptom, different trigger. A member who
-- confirms 'quero jogar' BEFORE the diretoria sets them as mensalista stayed
-- stuck in the diarista waitlist forever after the tier flip — set_member_tier
-- only ever updated `members.tier`, never re-evaluated their
-- event_participants row. Now that they're mensalista, they should get
-- promoted the same way any waiting mensalista does when a slot frees up.
--
-- Reuses mensalista_try_promote as-is (no new logic): it already promotes
-- the earliest-confirmou_em waiting mensalista up to capacity, and this
-- member is now visible to that query as soon as members.tier is updated.
-- Scoped to 'aberta' events only — once a round is 'em_jogo' teams are
-- already drawn, so silently flipping someone to 'confirmado' there would be
-- confusing rather than helpful.

create or replace function set_member_tier(p_pelada_id uuid, p_member_id uuid, p_tier text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_event_id uuid;
begin
  if p_tier not in ('mensalista','diarista') then raise exception 'tier inválido'; end if;
  if not is_pelada_organizer(p_pelada_id) then raise exception 'sem permissão'; end if;
  update members set tier = p_tier where id = p_member_id and pelada_id = p_pelada_id;

  if p_tier = 'mensalista' then
    for v_event_id in select id from events where pelada_id = p_pelada_id and status = 'aberta'
    loop
      perform mensalista_try_promote(v_event_id);
    end loop;
  end if;
end;
$$;
