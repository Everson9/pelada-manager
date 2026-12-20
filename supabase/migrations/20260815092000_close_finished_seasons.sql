-- Temporada encerrada precisa ter data de fim.
--
-- `ends_on` nulo significa "vale até segunda ordem" em todo o resto do sistema
-- (`season_id_for_date`, o trigger de sobreposição, os recortes da tela). Uma
-- temporada `finished` com `ends_on` nulo é uma contradição: o ranking dela está
-- congelado, mas ela continuaria capturando toda rodada finalizada dali pra
-- frente.
--
-- Isso existe porque `finish_pelada_season` só passou a preencher `ends_on` na
-- migration 20260815090000; quem encerrou antes disso ficou sem a data. Em
-- produção era uma linha, na `Pelada Teste`.
--
-- A correção é fechar a data, e não fazer `season_id_for_date` ignorar
-- temporada encerrada: o recarimbo (`restamp_pelada_history`) usa essa mesma
-- função pra devolver rodada antiga à temporada certa, e ignorar as encerradas
-- deixaria todo o histórico já fechado sem temporada nenhuma.

update pelada_seasons
   set ends_on = greatest(coalesce(ended_at::date, starts_on), starts_on)
 where status = 'finished'
   and ends_on is null;
