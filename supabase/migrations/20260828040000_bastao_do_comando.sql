-- Bastão do comando (spec .specs/features/bastao-do-comando/spec.md, AD na
-- sessão de 28/08): no free, UMA pessoa gerencia a rodada por vez; qualquer
-- diretor assume com um toque. No Pro a guarda não roda — dono e diretoria
-- mexem juntos, que é o que o plano vende (redundância).
--
-- A guarda mora em GATILHO, não nas RPCs: as escritas do dia de jogo chegam
-- por dois caminhos (RPCs e upsert direto do pushState via PostgREST), e
-- guardar função por função deixaria buraco na primeira RPC esquecida — a
-- própria spec apontou esse risco. No gatilho, todo caminho passa pelo mesmo
-- funil.
--
-- Desvio deliberado da spec: a coluna é gerente_USER_id, não member_id. O
-- que o banco compara é auth.uid(), e organizador sem linha de membro não
-- pode ficar imune à guarda. O nome pra tela sai de members/profiles na hora
-- da recusa.
--
-- Escopo (o que o gatilho olha) = só o caminho do dia de jogo:
--   events:  match_state, match_history, matches_played, match_day_started_at,
--            roster_closed, proximos_times, e o próprio finalizar.
--   event_participants: presença/chegada, times/fila, números do dia.
-- Fora, DE PROPÓSITO: status de confirmação, pagou_em (financeiro), cadastro,
-- marcar rodada, ajustes — diretoria de pelada free continua fazendo tudo
-- isso em paralelo. O corte é na simultaneidade durante a partida.

alter table public.events add column if not exists gerente_user_id uuid;
alter table public.events add column if not exists gerente_desde timestamptz;
alter table public.events add column if not exists gerente_trocas int not null default 0;

-- Nome de quem está com o bastão, para a mensagem de recusa.
create or replace function public.nome_do_gerente(p_pelada_id uuid, p_user_id uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select nullif(trim(p.apelido), '') from profiles p where p.id = p_user_id),
    (select m.name from members m where m.pelada_id = p_pelada_id and m.user_id = p_user_id limit 1),
    'Outro organizador'
  );
$$;
revoke all on function public.nome_do_gerente(uuid, uuid) from public;
revoke all on function public.nome_do_gerente(uuid, uuid) from anon;

create or replace function public.recusa_do_bastao(p_pelada_id uuid, p_gerente uuid, p_desde timestamptz)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select format(
    '%s assumiu o comando às %s. Toque em Assumir para voltar.',
    public.nome_do_gerente(p_pelada_id, p_gerente),
    to_char(coalesce(p_desde, now()) at time zone 'America/Sao_Paulo', 'HH24:MI')
  );
$$;
revoke all on function public.recusa_do_bastao(uuid, uuid, timestamptz) from public;
revoke all on function public.recusa_do_bastao(uuid, uuid, timestamptz) from anon;

-- Guarda na própria linha da rodada (gol, relógio, próximos times, finalizar).
create or replace function public.guarda_bastao_events()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_vivo boolean;
begin
  -- Sistema (cron, service_role) não disputa bastão.
  if v_uid is null then return new; end if;
  -- Rodada já arquivada: contestação e afins têm caminho próprio.
  if old.status = 'finalizada' then return new; end if;

  v_vivo :=
    new.match_state is distinct from old.match_state
    or new.match_history is distinct from old.match_history
    or new.matches_played is distinct from old.matches_played
    or new.match_day_started_at is distinct from old.match_day_started_at
    or new.roster_closed is distinct from old.roster_closed
    or new.proximos_times is distinct from old.proximos_times
    or (new.status is distinct from old.status and new.status = 'finalizada');
  if not v_vivo then return new; end if;

  -- Membro comum só alcança as próprias linhas pelo RLS; a guarda é para quem
  -- gerencia. Pro não tem bastão.
  if not public.is_pelada_organizer(new.pelada_id) then return new; end if;
  if public.is_pelada_pro(new.pelada_id) then return new; end if;

  if old.gerente_user_id is null then
    -- Primeira escrita do dia de jogo: o bastão nasce aqui, sem cerimônia.
    new.gerente_user_id := v_uid;
    new.gerente_desde := now();
  elsif old.gerente_user_id <> v_uid then
    raise exception '%', public.recusa_do_bastao(new.pelada_id, old.gerente_user_id, old.gerente_desde);
  end if;

  -- A rodada fecha, o bastão morre com ela.
  if new.status = 'finalizada' then
    new.gerente_user_id := null;
    new.gerente_desde := null;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_events_guarda_bastao on public.events;
create trigger trg_events_guarda_bastao
  before update on public.events
  for each row execute function public.guarda_bastao_events();

-- Guarda nas escritas de participante do dia de jogo (chegada, times, fila,
-- números do dia). O lock `for update` na linha do evento serializa dois
-- organizadores reivindicando o bastão no mesmo instante.
create or replace function public.guarda_bastao_participants()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_vivo boolean;
  v_gerente uuid;
  v_desde timestamptz;
  v_status text;
begin
  if v_uid is null then return new; end if;

  v_vivo :=
    new.presente is distinct from old.presente
    or new.chegou_em is distinct from old.chegou_em
    or new.chegada_ordem is distinct from old.chegada_ordem
    or new.team_id is distinct from old.team_id
    or new.group_label is distinct from old.group_label
    or new.queue_position is distinct from old.queue_position
    or new.pinned is distinct from old.pinned
    or new.gols_dia is distinct from old.gols_dia
    or new.assistencias_dia is distinct from old.assistencias_dia
    or new.faltas_dia is distinct from old.faltas_dia
    or new.desarmes_dia is distinct from old.desarmes_dia
    or new.defesas_dificeis_dia is distinct from old.defesas_dificeis_dia
    or new.defesas_dia is distinct from old.defesas_dia
    or new.dribles_dia is distinct from old.dribles_dia
    or new.vitorias_dia is distinct from old.vitorias_dia
    or new.empates_dia is distinct from old.empates_dia
    or new.derrotas_dia is distinct from old.derrotas_dia
    or new.games_played is distinct from old.games_played
    or new.fora_da_rotacao is distinct from old.fora_da_rotacao
    or new.gol_dispensado is distinct from old.gol_dispensado;
  if not v_vivo then return new; end if;

  if not public.is_pelada_organizer(new.pelada_id) then return new; end if;
  if public.is_pelada_pro(new.pelada_id) then return new; end if;

  select e.gerente_user_id, e.gerente_desde, e.status
    into v_gerente, v_desde, v_status
    from public.events e where e.id = new.event_id
    for update;
  if v_status is not distinct from 'finalizada' then return new; end if;

  if v_gerente is null then
    update public.events
      set gerente_user_id = v_uid, gerente_desde = now()
      where id = new.event_id;
  elsif v_gerente <> v_uid then
    raise exception '%', public.recusa_do_bastao(new.pelada_id, v_gerente, v_desde);
  end if;
  return new;
end;
$$;

drop trigger if exists trg_event_participants_guarda_bastao on public.event_participants;
create trigger trg_event_participants_guarda_bastao
  before update on public.event_participants
  for each row execute function public.guarda_bastao_participants();

-- Assumir: um toque, com confirmação na tela. Não desfaz nada do que o
-- gerente anterior escreveu. O contador de trocas alimenta a oferta do fim
-- da rodada (3+ trocas = revezamento de verdade, o retrato de quem o
-- "Comando em dupla" serve) — a primeira posse não conta como troca.
create or replace function public.assumir_comando(p_event_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_pelada uuid;
begin
  if v_uid is null then
    raise exception 'sessão expirada';
  end if;
  select pelada_id into v_pelada from public.events where id = p_event_id;
  if v_pelada is null then
    raise exception 'rodada não encontrada';
  end if;
  if not public.is_pelada_organizer(v_pelada) then
    raise exception 'Só dono e diretoria podem assumir o comando.';
  end if;
  if public.is_pelada_pro(v_pelada) then
    return; -- Pro não tem bastão; assumir vira não-operação
  end if;
  update public.events
    set gerente_trocas = gerente_trocas + (case when gerente_user_id is not null and gerente_user_id <> v_uid then 1 else 0 end),
        gerente_user_id = v_uid,
        gerente_desde = now()
    where id = p_event_id;
end;
$$;
revoke all on function public.assumir_comando(uuid) from public;
revoke all on function public.assumir_comando(uuid) from anon;
grant execute on function public.assumir_comando(uuid) to authenticated;
