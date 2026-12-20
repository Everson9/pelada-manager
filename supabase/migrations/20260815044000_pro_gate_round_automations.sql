-- Gating do plano Pro no servidor — camada 2b: automações de rodada.
--
-- Abertura e encerramento automáticos são Pelada Pro (decisão do dono,
-- 2026-08-15). Rodam por pg_cron a cada 1 min desde 20260812230000, sem
-- olhar assinatura nenhuma.
--
-- Definições copiadas das últimas versões — auto_open_peladas de
-- 20260812140000_fix_auto_open_existing_draft, e as duas de encerramento de
-- 20260807110000_encerramento_warning_and_grace — com uma única mudança: o
-- filtro `is_pelada_pro`.
--
-- CONSEQUÊNCIA CONSCIENTE: pelada free que já tem `auto_abertura_enabled`
-- ligado para de abrir rodada sozinha a partir daqui. A coluna NÃO é
-- desligada — continua salva e volta a valer se a pelada assinar. O toggle
-- aparece sob ProLock na tela de configurações pra que o motivo fique
-- visível, em vez de virar um botão que silenciosamente não faz mais nada.
--
-- Abrir e encerrar rodada MANUALMENTE continua free.

create or replace function auto_open_peladas()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  p record;
  v_today date;
  v_candidate_date date;
  v_target timestamptz;
  v_has_live_round boolean;
  v_draft_event_id uuid;
  v_event_id uuid;
begin
  for p in
    select * from peladas
    where auto_abertura_enabled
      and auto_abertura_dia_semana is not null
      and auto_abertura_hora is not null
      and is_pelada_pro(id)
  loop
    v_today := timezone('America/Recife', now())::date;

    select v_today - n into v_candidate_date
    from generate_series(0, 6) as n
    where extract(dow from (v_today - n)) = p.auto_abertura_dia_semana
    order by n asc
    limit 1;
    if v_candidate_date is null then continue; end if;

    v_target := (v_candidate_date::text || ' ' || p.auto_abertura_hora)::timestamp at time zone 'America/Recife';
    if v_target > now() then continue; end if;
    if p.auto_abertura_last_fired_at is not null and p.auto_abertura_last_fired_at >= v_target then continue; end if;

    select exists (
      select 1 from events
      where pelada_id = p.id and status in ('aberta', 'em_jogo')
    ) into v_has_live_round;
    if v_has_live_round then
      update peladas set auto_abertura_last_fired_at = v_target where id = p.id;
      continue;
    end if;

    select id into v_draft_event_id
    from events
    where pelada_id = p.id and status = 'rascunho'
    order by created_at desc
    limit 1;

    if v_draft_event_id is not null then
      -- Updating status is intentional: the existing round-opened trigger
      -- sends the same notification as a manual opening.
      update events
         set date = v_candidate_date::text,
             hora = coalesce(p.default_hora, ''),
             local = coalesce(p.default_local, ''),
             capacidade = p.default_capacidade,
             status = 'aberta',
             aberta_em = now()
       where id = v_draft_event_id;
    else
      insert into events (id, pelada_id, date, hora, local, status, capacidade)
      values (
        gen_random_uuid(), p.id, v_candidate_date::text,
        coalesce(p.default_hora, ''), coalesce(p.default_local, ''),
        'rascunho', p.default_capacidade
      )
      returning id into v_event_id;

      update events set status = 'aberta', aberta_em = now() where id = v_event_id;
    end if;

    update peladas set auto_abertura_last_fired_at = v_target where id = p.id;
  end loop;
end;
$$;

create or replace function check_encerramento_warning()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  ev record;
  v_target timestamptz;
  v_title text;
  v_body text;
  r record;
begin
  for ev in
    select e.id, e.pelada_id, e.date, e.hora_fim
      from events e
      join peladas p on p.id = e.pelada_id
     where e.status = 'em_jogo'
       and p.auto_encerramento_enabled
       and e.hora_fim is not null
       and e.encerramento_warning_sent_at is null
       and is_pelada_pro(p.id)
  loop
    v_target := (to_date(ev.date, 'DD/MM/YYYY')::text || ' ' || ev.hora_fim)::timestamp at time zone 'America/Recife';
    if timezone('America/Recife', now()) < v_target - interval '15 minutes' then continue; end if;
    if timezone('America/Recife', now()) >= v_target then continue; end if;

    v_title := 'Pelada perto de encerrar';
    v_body := 'Encerramento automático às ' || ev.hora_fim || '. Ainda rolando? Ajuste o horário de término se precisar de mais tempo.';
    for r in select user_id from notif_organizer_recipients(ev.pelada_id) loop
      insert into notifications (user_id, pelada_id, event_id, type, title, body)
      values (r.user_id, ev.pelada_id, ev.id, 'encerramento_warning', v_title, v_body);
      perform notif_fire_push(r.user_id, v_title, v_body);
    end loop;
    update events set encerramento_warning_sent_at = now() where id = ev.id;
  end loop;
end;
$$;

create or replace function auto_close_peladas()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
begin
  for r in
    select e.id
      from events e
      join peladas p on p.id = e.pelada_id
     where e.status = 'em_jogo'
       and p.auto_encerramento_enabled
       and e.hora_fim is not null
       and timezone('America/Recife', now()) >= (to_date(e.date, 'DD/MM/YYYY') + e.hora_fim::time + interval '20 minutes')
       and is_pelada_pro(p.id)
  loop
    begin
      perform archive_pelada_history(r.id);
      update events set status = 'finalizada', roster_closed = false, match_state = null
       where id = r.id;
    exception when others then
      raise warning 'auto_close_peladas failed for event %: %', r.id, sqlerrm;
    end;
  end loop;
end;
$$;

revoke all on function auto_open_peladas() from public;
revoke all on function check_encerramento_warning() from public;
revoke all on function auto_close_peladas() from public;
revoke execute on function auto_open_peladas() from anon;
revoke execute on function check_encerramento_warning() from anon;
revoke execute on function auto_close_peladas() from anon;
grant execute on function auto_open_peladas() to authenticated;
grant execute on function check_encerramento_warning() to authenticated;
grant execute on function auto_close_peladas() to authenticated;
