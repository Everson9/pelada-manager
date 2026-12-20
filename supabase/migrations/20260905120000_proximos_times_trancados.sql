-- Times trancados na fila dos próximos times (PTE-07).
--
-- O organizador monta o próximo time à mão e quer congelá-lo: nada mais mexe
-- nele — nem um lote dele mesmo, nem o "voltar pra sugestão do sorteio" — até
-- que ele destranque. Pode trancar quantos times quiser da fila.
--
-- Guardado pelo ELENCO, não pelo índice: a fila reordena a cada apito (o time
-- que entra em quadra é consumido, o bloco vazio é descartado), e um índice
-- guardado apontaria para outro time sem ninguém ter tocado na tranca.
-- Formato: jsonb com uma lista por tranca, cada uma com os member_id do time.
alter table events add column if not exists proximos_times_trancados jsonb;

comment on column events.proximos_times_trancados is
  'PTE-07 — times da fila congelados pelo organizador, guardados pelos member_id do bloco (não pelo índice, que muda a cada apito). null = nenhuma tranca.';

-- O bastão do comando também guarda esta coluna: trancar/destrancar é decisão
-- de dia de jogo como qualquer outra, e duas pessoas mexendo na mesma fila é
-- exatamente o que o bastão existe para evitar.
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
  if v_uid is null then return new; end if;
  if old.status = 'finalizada' then return new; end if;

  v_vivo :=
    new.match_state is distinct from old.match_state
    or new.match_history is distinct from old.match_history
    or new.matches_played is distinct from old.matches_played
    or new.match_day_started_at is distinct from old.match_day_started_at
    or new.roster_closed is distinct from old.roster_closed
    or new.proximos_times is distinct from old.proximos_times
    or new.proximos_times_trancados is distinct from old.proximos_times_trancados
    or (new.status is distinct from old.status and new.status = 'finalizada');
  if not v_vivo then return new; end if;

  if not public.is_pelada_organizer(new.pelada_id) then return new; end if;
  if public.is_pelada_pro(new.pelada_id) then return new; end if;

  if old.gerente_user_id is null then
    new.gerente_user_id := v_uid;
    new.gerente_desde := now();
  elsif old.gerente_user_id <> v_uid then
    raise exception '%', public.recusa_do_bastao(new.pelada_id, old.gerente_user_id, old.gerente_desde);
  end if;

  if new.status = 'finalizada' then
    new.gerente_user_id := null;
    new.gerente_desde := null;
  end if;
  return new;
end;
$$;
