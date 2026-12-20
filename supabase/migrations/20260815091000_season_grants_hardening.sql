-- Fecha o acesso `anon` às funções de temporada.
--
-- `revoke all ... from public` NÃO tira concessão feita diretamente aos papéis:
-- o Supabase concede execute a `anon` e `authenticated` por default privilege
-- no momento em que a função é criada. As migrations de temporada
-- (20260815070000 e 20260815090000) revogaram só de PUBLIC, então todas as
-- funções ficaram executáveis por usuário NÃO autenticado.
--
-- O caso grave era `pelada_stat_totals`: é `security definer` e não checa
-- participação nenhuma, porque foi escrita pra ser chamada apenas por outras
-- funções definer que já checam. Exposta, ela entregava estatística agregada de
-- qualquer pelada pra quem soubesse um `pelada_id`, passando por cima do RLS.
--
-- Padrão da auditoria de 2026-08-12, conferido em `is_pelada_pro`,
-- `is_pelada_organizer` e `submit_vote`: `anon` nunca executa nada.

-- Auxiliares internas: chamadas de dentro de funções `security definer`, que
-- rodam como dono. Nenhum papel de cliente precisa de execute direto.
revoke execute on function pelada_stat_totals(uuid, uuid, date, date) from anon, authenticated;
revoke execute on function season_id_for_date(uuid, date) from anon, authenticated;
revoke execute on function assert_season_range_free() from anon, authenticated;

-- RPCs chamadas pelo app: só quem está autenticado. A checagem de
-- membro/organizador continua dentro de cada uma.
revoke execute on function pelada_season_ranking(uuid, uuid, date, date) from anon;
revoke execute on function pelada_season_summary(uuid) from anon;
revoke execute on function upsert_pelada_season(uuid, text, date, date, uuid) from anon;
revoke execute on function plan_pelada_seasons(uuid, jsonb) from anon;
revoke execute on function restamp_pelada_history(uuid) from anon;

-- Vieram abertas da 20260815070000, antes deste trabalho.
revoke execute on function create_pelada_season(uuid, text, date) from anon;
revoke execute on function finish_pelada_season(uuid) from anon;
