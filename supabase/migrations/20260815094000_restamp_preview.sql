-- Prévia do recarimbo, pra oferecer depois do ASSISTENTE também.
--
-- `upsert_pelada_season` já contava quantas rodadas mudariam de temporada ao
-- editar uma existente, mas o assistente (`plan_pelada_seasons`) monta o
-- calendário inteiro de uma vez e não tinha equivalente — pelada com rodada
-- antiga e calendário novo cobrindo essas datas ficava com a rodada órfã até
-- alguém entrar em "Ajustar" numa temporada só pra disparar o recarimbo.
--
-- Mesma regra de `restamp_pelada_history`: conta quem mudaria de lugar sob o
-- calendário atual. Não aplica nada — só informa, pra manter REGRA-02b
-- (recarimbo é ação consciente, nunca em silêncio).
create or replace function count_rounds_needing_restamp(p_pelada_id uuid)
returns bigint language sql stable security definer set search_path = public as $$
  select count(*) from pelada_history h
   where h.pelada_id = p_pelada_id
     and h.season_id is distinct from season_id_for_date(p_pelada_id, (h.finished_at at time zone 'America/Recife')::date);
$$;

revoke all on function count_rounds_needing_restamp(uuid) from public;
revoke execute on function count_rounds_needing_restamp(uuid) from anon;
