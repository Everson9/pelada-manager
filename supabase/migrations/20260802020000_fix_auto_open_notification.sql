-- Bug found in review: auto_open_peladas() inserted the new event row
-- already with status='aberta' in a single INSERT. trg_notify_on_round_opened
-- only fires `after update on events` (never on insert) — so an
-- auto-opened round silently skipped the "Pelada aberta" notification that a
-- manually-opened round always gets. Fix: insert as 'rascunho' first, then a
-- separate UPDATE to 'aberta' right after, so the existing trigger fires
-- exactly like the manual OPEN_PELADA path (which always updates an
-- existing row's status, never inserts pre-opened).
create or replace function auto_open_peladas()
returns void language plpgsql security definer set search_path = public as $$
declare
  p record;
  v_today date;
  v_candidate_date date;
  v_target timestamptz;
  v_has_active boolean;
  v_event_id uuid;
begin
  for p in
    select * from peladas
    where auto_abertura_enabled and auto_abertura_dia_semana is not null and auto_abertura_hora is not null
  loop
    v_today := timezone('America/Recife', now())::date;

    select (v_today - n) into v_candidate_date
      from generate_series(0, 6) as n
      where extract(dow from (v_today - n)) = p.auto_abertura_dia_semana
      order by n asc
      limit 1;
    if v_candidate_date is null then continue; end if;

    v_target := (v_candidate_date::text || ' ' || p.auto_abertura_hora)::timestamp at time zone 'America/Recife';
    if v_target > now() then continue; end if;
    if p.auto_abertura_last_fired_at is not null and p.auto_abertura_last_fired_at >= v_target then continue; end if;

    select exists(select 1 from events where pelada_id = p.id and status is distinct from 'finalizada')
      into v_has_active;
    if v_has_active then
      update peladas set auto_abertura_last_fired_at = v_target where id = p.id;
      continue;
    end if;

    insert into events (id, pelada_id, date, hora, local, valor, status, capacidade)
    values (
      gen_random_uuid(), p.id, v_candidate_date::text,
      coalesce(p.default_hora, ''), coalesce(p.default_local, ''), coalesce(p.default_valor, 0),
      'rascunho', p.default_capacidade
    )
    returning id into v_event_id;

    -- This UPDATE (not the insert above) is what fires trg_notify_on_round_opened.
    update events set status = 'aberta', aberta_em = now() where id = v_event_id;

    update peladas set auto_abertura_last_fired_at = v_target where id = p.id;
  end loop;
end;
$$;

revoke all on function auto_open_peladas() from public;
revoke execute on function auto_open_peladas() from anon;
grant execute on function auto_open_peladas() to authenticated;
