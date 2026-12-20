-- O bilhete de regressão não pode se queimar na hora em que é emitido.
--
-- Defeito no gatilho de `20260827100000`, achado testando: o ramo que consome
-- o bilhete zerava `regressao_autorizada_ate` em QUALQUER update feito com um
-- bilhete válido na mão — inclusive no update que a própria
-- `autorizar_regressao_da_rodada()` faz pra emitir um bilhete novo.
--
-- Efeito prático: dois toques em "Desfazer início" (ou um toque com a rede
-- ruim, que faz o app repetir o pedido) emitiam o segundo bilhete e o
-- apagavam no mesmo movimento. O desfazer seguinte era bloqueado, e o usuário
-- veria a rodada teimando em não voltar — sem erro nenhum na tela.
--
-- A distinção que faltava: consumir o bilhete só faz sentido quando quem
-- escreve NÃO está falando dessa coluna. O sync manda a rodada inteira sem
-- `regressao_autorizada_ate`, então nesse caminho o valor chega igual ao que
-- já estava — é ali que o bilhete deve ser gasto. Quando o valor chega
-- DIFERENTE, quem escreveu está emitindo, não usando.
create or replace function trg_events_guarda_de_regressao()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_fase_antes int := rodada_fase(old.status);
  v_fase_depois int := rodada_fase(new.status);
  v_regride boolean;
  v_motivo text;
begin
  if old.regressao_autorizada_ate is not null and old.regressao_autorizada_ate > now() then
    -- Só queima quando este update não está mexendo na própria coluna do
    -- bilhete; senão a emissão de um bilhete novo se anularia.
    if new.regressao_autorizada_ate is not distinct from old.regressao_autorizada_ate then
      new.regressao_autorizada_ate := null;
    end if;
    return new;
  end if;

  -- Fase pra frente libera tudo. É o que faz "Finalizar pelada" continuar
  -- funcionando: ela vai de `em_jogo` pra `finalizada` e, no caminho, solta
  -- `roster_closed` — que fora desse contexto seria justamente uma regressão.
  if v_fase_antes is not null and v_fase_depois is not null and v_fase_depois > v_fase_antes then
    return new;
  end if;

  v_regride := false;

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

  if not v_regride then
    return new;
  end if;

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
