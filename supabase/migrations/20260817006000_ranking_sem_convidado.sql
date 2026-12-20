-- O fix de 20260817000000 parou de ARQUIVAR convidado daqui pra frente, mas
-- a AGREGAÇÃO do Ranking (`pelada_stat_totals`) nunca filtrou — rodada
-- arquivada antes daquele fix continua com o convidado contando gol,
-- assistência etc no Ranking. Achado pelo dono ao testar (2026-08-17).
--
-- Join com `members` em vez de filtro por coluna: como member_id é
-- `on delete set null` (sobrevive à remoção do membro/purga do convidado),
-- um INNER JOIN também resolve de graça um bug lateral — antes, uma linha
-- com member_id nulo (convidado purgado, ou membro removido normalmente)
-- entrava no `group by hp.member_id` como um grupo NULL só, somando
-- estatística de gente diferente sob um único "líder" fantasma.
create or replace function pelada_stat_totals(
  p_pelada_id uuid,
  p_season_id uuid default null,
  p_since date default null,
  p_until date default null
)
returns table (
  member_id uuid, name text, gols bigint, assistencias bigint, desarmes bigint,
  defesas_dificeis bigint, defesas bigint, dribles bigint, faltas bigint, vitorias bigint, empates bigint,
  derrotas bigint, jogos bigint, rodadas bigint
)
language sql stable security definer set search_path = public as $$
  select hp.member_id,
         max(hp.name) as name,
         coalesce(sum(hp.gols_dia), 0) as gols,
         coalesce(sum(hp.assistencias_dia), 0) as assistencias,
         coalesce(sum(hp.desarmes_dia), 0) as desarmes,
         coalesce(sum(hp.defesas_dificeis_dia), 0) as defesas_dificeis,
         coalesce(sum(hp.defesas_dia), 0) as defesas,
         coalesce(sum(hp.dribles_dia), 0) as dribles,
         coalesce(sum(hp.faltas_dia), 0) as faltas,
         coalesce(sum(hp.vitorias_dia), 0) as vitorias,
         coalesce(sum(hp.empates_dia), 0) as empates,
         coalesce(sum(hp.derrotas_dia), 0) as derrotas,
         coalesce(sum(hp.games_played), 0) as jogos,
         count(distinct h.id) as rodadas
  from pelada_history h
  join pelada_history_participants hp on hp.history_id = h.id
  join members m on m.id = hp.member_id and coalesce(m.is_guest, false) = false
  where h.pelada_id = p_pelada_id
    and (p_season_id is null or h.season_id = p_season_id)
    and (p_since is null or h.finished_at >= p_since::timestamptz)
    and (p_until is null or h.finished_at < (p_until + 1)::timestamptz)
  group by hp.member_id
  having coalesce(sum(hp.gols_dia), 0) > 0
      or coalesce(sum(hp.assistencias_dia), 0) > 0
      or coalesce(sum(hp.desarmes_dia), 0) > 0
      or coalesce(sum(hp.defesas_dificeis_dia), 0) > 0
      or coalesce(sum(hp.defesas_dia), 0) > 0
      or coalesce(sum(hp.dribles_dia), 0) > 0
  order by 3 desc, 4 desc, 5 desc, 6 desc;
$$;

revoke all on function pelada_stat_totals(uuid, uuid, date, date) from public;
revoke execute on function pelada_stat_totals(uuid, uuid, date, date) from anon, authenticated;
