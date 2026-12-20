-- Abertura automática também copia a cota de goleiros.
--
-- `auto_open_peladas` copia `default_hora`, `default_local` e
-- `default_capacidade` da pelada pra rodada nova, mas `default_capacidade_goleiros`
-- ficou de fora quando a cota nasceu (20260824000000). Não quebra nada — a
-- leitura tem fallback pra `goleiro_limit` enquanto a coluna for nula — mas a
-- rodada aberta pelo robô saía diferente da aberta pela mão, e essa diferença
-- é justamente o tipo de coisa que ninguém liga a nada quando reclamarem
-- semanas depois que "só na quarta a vaga do gol some".
--
-- Aditiva: só passa a copiar mais uma coluna, nas duas pernas (rascunho
-- reaproveitado e rodada criada do zero).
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
             capacidade_goleiros = p.default_capacidade_goleiros,
             status = 'aberta',
             aberta_em = now()
       where id = v_draft_event_id;
    else
      insert into events (id, pelada_id, date, hora, local, status, capacidade, capacidade_goleiros)
      values (
        gen_random_uuid(), p.id, v_candidate_date::text,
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
