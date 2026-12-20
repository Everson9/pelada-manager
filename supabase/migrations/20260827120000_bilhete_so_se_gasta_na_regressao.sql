-- O bilhete de regressão só se gasta na regressão — não em qualquer escrita.
--
-- Terceira e última correção da guarda de `20260827100000`. As duas anteriores
-- consumiam o bilhete no ramo de ENTRADA, antes de saber se aquele update era
-- sequer uma regressão. Consequência: entre o toque em "Desfazer início" (que
-- pede o bilhete) e o push que de fato desfaz, QUALQUER outra escrita em
-- `events` gastava o bilhete — outro aparelho da diretoria salvando o horário,
-- o robô de abertura, um push de retentativa. O desfazer seguinte era
-- bloqueado, e a rodada teimava em não voltar sem nada aparecer na tela.
--
-- A forma certa é a ordem inversa: decidir primeiro se isto é uma regressão e
-- só então perguntar se há autorização. Assim o bilhete é gasto exatamente uma
-- vez, na escrita pra qual foi emitido, e uma escrita inocente no meio do
-- caminho não tem efeito nenhum sobre ele.
--
-- Vale a pena registrar como os dois defeitos apareceram, porque foi o mesmo
-- teste: exercitar o caminho feliz DUAS vezes seguidas, e depois intercalar
-- uma escrita boba no meio. Guarda que só é testada uma vez, em sequência
-- limpa, é guarda não testada.
create or replace function trg_events_guarda_de_regressao()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_fase_antes int := rodada_fase(old.status);
  v_fase_depois int := rodada_fase(new.status);
  v_regride boolean := false;
  v_motivo text;
begin
  -- Fase pra frente libera tudo, e nem chega a olhar o bilhete. É o que faz
  -- "Finalizar pelada" continuar funcionando: ela vai de `em_jogo` pra
  -- `finalizada` e, no caminho, solta `roster_closed` — que fora desse
  -- contexto seria justamente uma regressão.
  if v_fase_antes is not null and v_fase_depois is not null and v_fase_depois > v_fase_antes then
    return new;
  end if;

  if v_fase_antes is not null and v_fase_depois is not null and v_fase_depois < v_fase_antes then
    v_regride := true;
    v_motivo := format('status %s -> %s', old.status, new.status);
  elsif old.roster_closed and not coalesce(new.roster_closed, false) then
    v_regride := true;
    v_motivo := 'roster_closed true -> false';
  elsif old.match_day_started_at is not null and new.match_day_started_at is null then
    v_regride := true;
    v_motivo := 'match_day_started_at deixou de existir';
  elsif coalesce(new.matches_played, 0) < coalesce(old.matches_played, 0) then
    v_regride := true;
    v_motivo := format('matches_played %s -> %s', old.matches_played, new.matches_played);
  end if;

  -- Escrita comum: passa direto e NÃO encosta no bilhete. Ele expira sozinho
  -- em dois minutos se ninguém usar.
  if not v_regride then
    return new;
  end if;

  -- Regressão com bilhete válido: passa, e o bilhete se gasta aqui — no único
  -- lugar onde gastá-lo significa alguma coisa.
  if old.regressao_autorizada_ate is not null and old.regressao_autorizada_ate > now() then
    new.regressao_autorizada_ate := null;
    return new;
  end if;

  -- Regressão sem bilhete: o ciclo de vida volta inteiro, e o resto do update
  -- segue. Ignorar a coluna em vez de abortar é deliberado — abortar faria o
  -- aparelho atrasado perder a edição que ele de fato fez, e mostraria um erro
  -- por causa de uma linha que o usuário nem tocou.
  new.status                   := old.status;
  new.roster_closed            := old.roster_closed;
  new.match_day_started_at     := old.match_day_started_at;
  new.matches_played           := old.matches_played;
  new.match_state              := old.match_state;
  new.match_history            := old.match_history;
  new.regressao_autorizada_ate := old.regressao_autorizada_ate;

  begin
    insert into app_errors (source, message, platform, user_id, pelada_id, context)
    values (
      'sync_regressao_bloqueada',
      'Rodada tentou voltar no tempo sem autorização: ' || v_motivo,
      'database',
      auth.uid(),
      old.pelada_id,
      jsonb_build_object('event_id', old.id, 'motivo', v_motivo)
    );
  exception when others then
    raise warning 'guarda de regressao: nao consegui registrar em app_errors: %', sqlerrm;
  end;

  return new;
end;
$$;
