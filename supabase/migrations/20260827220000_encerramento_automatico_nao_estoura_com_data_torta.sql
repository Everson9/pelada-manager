-- O encerramento automático não pode estourar por causa de uma data torta.
--
-- Achado em 2026-08-27, seguindo a pista das automações que nunca dispararam.
-- `auto_encerramento_enabled` está ligado em ZERO peladas, então
-- `auto_close_peladas()` nunca teve um caso real. É a terceira mina do dia com
-- essa cara.
--
-- `events.date` é **texto livre**. O que há hoje em produção:
--
--   24/08/2026 · 22/08 (sem ano) · Sábado · dasda · Ffafaf · Ghhh
--
-- Uma dessas ("Sábado") está numa rodada **aberta agora**.
--
-- E `auto_close_peladas()` faz `to_date(e.date, 'DD/MM/YYYY')` no WHERE do
-- cursor. Testado no banco:
--
--   to_date('Sábado','DD/MM/YYYY')     -> ERRO 22007
--   to_date('2026-09-03','DD/MM/YYYY') -> ERRO 22008
--
-- O `begin ... exception` que existe na função protege só o CORPO do laço. A
-- explosão acontece antes, montando o cursor — e não adianta confiar nos
-- filtros `auto_encerramento_enabled`/`status = 'em_jogo'` que vêm ao lado: o
-- planejador pode avaliar a função em linhas que você achou que tinha
-- filtrado. Uma rodada torta de QUALQUER pelada derruba o encerramento de
-- TODAS.
--
-- O segundo erro acima é o pior, porque não depende de usuário nenhum digitar
-- besteira: `2026-09-03` é exatamente o que `auto_open_peladas()` grava
-- (`v_candidate_date::text` sai em ISO), enquanto o app inteiro grava
-- `DD/MM/YYYY`. Ou seja, a rodada aberta pelo robô nasceria com data que o
-- fechamento automático não consegue ler. Nunca apareceu porque a única pelada
-- com abertura automática caiu no ramo "já tem rodada viva", que só atualiza o
-- carimbo de horário.
--
-- Três consertos, nesta ordem de importância:
--   1. parse que devolve NULL em vez de estourar;
--   2. o robô passa a gravar no mesmo formato que a mão;
--   3. o encerramento passa a usar o parse seguro.

-- ---------------------------------------------------------------------------
-- 1. Parse tolerante. plpgsql com `exception` é o único jeito de garantir que
-- não estoura, independente de ordem de avaliação do planejador.
create or replace function data_da_rodada(p_texto text)
returns date
language plpgsql
immutable
set search_path = public
as $$
begin
  if p_texto is null or btrim(p_texto) = '' then
    return null;
  end if;
  return to_date(p_texto, 'DD/MM/YYYY');
exception when others then
  -- Data que a pessoa digitou como "Sábado" não é erro do sistema, é texto
  -- livre num campo que sempre aceitou texto livre. Quem chama decide o que
  -- fazer com o nulo.
  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. A abertura automática grava no formato da casa.
--
-- `v_candidate_date::text` sai em ISO (`2026-09-03`). Todo o resto do app
-- grava `DD/MM/YYYY`. A diferença nunca mordeu porque a única pelada com
-- abertura automática nunca chegou a criar rodada — mas ela morderia na
-- primeira vez, e do jeito mais chato: a rodada abriria certa e o fechamento
-- não a enxergaria.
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

-- ---------------------------------------------------------------------------
-- 3. O encerramento passa a usar o parse seguro.
--
-- Rodada com data ilegível simplesmente não é candidata a fechar sozinha — o
-- organizador finaliza na mão, como já faz hoje. Silenciar é aceitável aqui
-- porque o efeito é NÃO agir; o barulho seria pior que o silêncio, e uma
-- rodada aberta com data "Sábado" é visível na tela pra quem olha.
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
       and data_da_rodada(e.date) is not null
       and timezone('America/Recife', now()) >= (data_da_rodada(e.date) + e.hora_fim::time + interval '20 minutes')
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
