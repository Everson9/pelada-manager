-- Hora torta não derruba as automações — o mesmo tratamento que a data levou.
--
-- Continuação direta de `20260827220000`. Ali eu consertei o `to_date` do
-- `auto_close_peladas` e deixei passar, **na mesma linha**, o `e.hora_fim::time`.
-- É o mesmo defeito, um campo ao lado.
--
-- `events.hora` já tem `dadas` e `Ggssc` em produção. `hora_fim` está limpo por
-- enquanto, e é o mesmo formulário — então é questão de tempo, não de sorte.
--
-- Três pontos com a mesma falha, e o segundo é o que mais assusta:
--
-- 1. `auto_close_peladas`: `e.hora_fim::time` no WHERE do cursor. Estoura antes
--    do laço, onde nenhum `exception` alcança.
--
-- 2. `check_encerramento_warning`: monta `(to_date(date) || ' ' || hora_fim)`
--    **dentro do laço e sem `exception` nenhum**. Uma rodada torta aborta a
--    função inteira. E esta função roda a cada 10 minutos, hoje, no
--    `notification-checks`.
--
-- 3. `auto_open_peladas`: `(data || ' ' || p.auto_abertura_hora)::timestamp`,
--    também dentro do laço e sem proteção. Hoje só há uma pelada com abertura
--    automática e a hora dela é `07:40`, válida — mas o campo aceita texto
--    livre igual aos outros.
--
-- O agravante que amarra tudo: o cron `auto-open-close-checks` roda
-- `select auto_open_peladas(); select auto_close_peladas();` no MESMO comando.
-- Se o primeiro estoura, o segundo não chega a rodar. Uma hora digitada errada
-- numa pelada derrubaria a abertura E o fechamento automáticos de todas.
--
-- Nada disso jamais aconteceu porque `auto_encerramento_enabled` está em zero
-- peladas e a única com abertura automática tem os campos certos. É a mesma
-- mina de sempre: escrita, agendada, sem primeiro caso real.

-- ---------------------------------------------------------------------------
-- Parse de hora com a mesma disciplina do de data: formato canônico do app
-- (`HH:MM`), e NULL pra qualquer outra coisa.
--
-- `::time` sozinho não serve: ele aceita '7' e devolve 07:00:00, aceita '24:00'
-- e estoura, e aceita 'dadas' estourando. Um parse que às vezes adivinha e às
-- vezes explode é pior do que um que recusa.
create or replace function hora_da_rodada(p_texto text)
returns time
language plpgsql
immutable
set search_path = public
as $$
begin
  if p_texto is null then
    return null;
  end if;
  if btrim(p_texto) !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
    return null;
  end if;
  return btrim(p_texto)::time;
exception when others then
  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- 1. Encerramento automático.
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
       and data_da_rodada(e.date) is not null
       and hora_da_rodada(e.hora_fim) is not null
       and timezone('America/Recife', now()) >= (data_da_rodada(e.date) + hora_da_rodada(e.hora_fim) + interval '20 minutes')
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

-- ---------------------------------------------------------------------------
-- 2. Aviso de "perto de encerrar".
--
-- O cálculo sai de dentro do laço e vira filtro do cursor, com os dois parses
-- seguros. Rodada com data ou hora ilegível não recebe aviso — o que é o
-- comportamento certo: não dá pra avisar sobre um horário que ninguém
-- consegue ler.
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
       and data_da_rodada(e.date) is not null
       and hora_da_rodada(e.hora_fim) is not null
       and e.encerramento_warning_sent_at is null
       and is_pelada_pro(p.id)
  loop
    v_target := (data_da_rodada(ev.date) + hora_da_rodada(ev.hora_fim)) at time zone 'America/Recife';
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

-- ---------------------------------------------------------------------------
-- 3. Abertura automática.
--
-- A pelada com hora ilegível é pulada, e o pulo é REGISTRADO — diferente dos
-- outros dois casos. Aqui o silêncio seria cruel: o dono ligou a abertura
-- automática, ela simplesmente não aconteceria, e não haveria onde olhar. Uma
-- linha por pelada, agregada pelo contador de `app_errors`, não vira barulho.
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
  v_hora time;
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
    v_hora := hora_da_rodada(p.auto_abertura_hora);
    if v_hora is null then
      begin
        insert into app_errors (source, message, platform, pelada_id, context)
        values (
          'abertura_automatica_hora_invalida',
          'A pelada "' || p.name || '" tem abertura automática ligada, mas o horário não é legível: "' || p.auto_abertura_hora || '". A rodada não vai abrir sozinha.',
          'database',
          p.id,
          jsonb_build_object('hora', p.auto_abertura_hora)
        );
      exception when others then
        raise warning 'auto_open_peladas: nao consegui registrar hora invalida: %', sqlerrm;
      end;
      continue;
    end if;

    v_today := timezone('America/Recife', now())::date;

    select v_today - n into v_candidate_date
    from generate_series(0, 6) as n
    where extract(dow from (v_today - n)) = p.auto_abertura_dia_semana
    order by n asc
    limit 1;
    if v_candidate_date is null then continue; end if;

    v_target := (v_candidate_date + v_hora) at time zone 'America/Recife';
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
         set date = to_char(v_candidate_date, 'DD/MM/YYYY'),
             hora = coalesce(p.default_hora, ''),
             local = coalesce(p.default_local, ''),
             capacidade = p.default_capacidade,
             capacidade_goleiros = p.default_capacidade_goleiros,
             status = 'aberta',
             aberta_em = now()
       where id = v_draft_event_id;
    else
      insert into events (id, pelada_id, date, hora, local, status, capacidade, capacidade_goleiros)
      values (
        gen_random_uuid(), p.id, to_char(v_candidate_date, 'DD/MM/YYYY'),
        coalesce(p.default_hora, ''), coalesce(p.default_local, ''),
        'rascunho', p.default_capacidade, p.default_capacidade_goleiros
      )
      returning id into v_event_id;

      update events set status = 'aberta', aberta_em = now() where id = v_event_id;
    end if;

    update peladas set auto_abertura_last_fired_at = v_target where id = p.id;
  end loop;
end;
$$;
