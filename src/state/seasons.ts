import { useCallback, useEffect, useRef, useState } from 'react';

import { supabase } from '@/src/lib/supabase';
import {
  seasonErrorMessage,
  toISODate,
  type Season,
  type SeasonDraft,
  type SeasonSummary,
} from '@/src/lib/seasonCalendar';

interface SeasonRow {
  id: string;
  pelada_id: string;
  name: string;
  starts_on: string;
  ends_on: string | null;
  status: Season['status'];
  ended_at: string | null;
  summary: SeasonSummary | null;
}

interface RankingRow {
  member_id: string;
  name: string;
  gols: number;
  assistencias: number;
  desarmes: number;
  defesas_dificeis: number;
  defesas: number;
  dribles: number;
  faltas: number;
  vitorias: number;
  empates: number;
  derrotas: number;
  jogos: number;
  rodadas: number;
}

export interface RankedPlayer {
  memberId: string;
  name: string;
  gols: number;
  assistencias: number;
  desarmes: number;
  defesasDificeis: number;
  defesas: number;
  dribles: number;
  faltas: number;
  vitorias: number;
  empates: number;
  derrotas: number;
  jogos: number;
  rodadas: number;
}

export interface RankingScope {
  seasonId?: string;
  /** ISO `YYYY-MM-DD`. */
  since?: string;
  until?: string;
}

function fromRow(row: SeasonRow): Season {
  return {
    id: row.id,
    peladaId: row.pelada_id,
    name: row.name,
    startsOn: row.starts_on,
    endsOn: row.ends_on,
    status: row.status,
    endedAt: row.ended_at,
    summary: row.summary,
  };
}

function fromRankingRow(row: RankingRow): RankedPlayer {
  return {
    memberId: row.member_id,
    name: row.name,
    // As somas voltam como `bigint`, que o PostgREST serializa em string.
    gols: Number(row.gols),
    assistencias: Number(row.assistencias),
    desarmes: Number(row.desarmes),
    defesasDificeis: Number(row.defesas_dificeis),
    defesas: Number(row.defesas),
    dribles: Number(row.dribles),
    faltas: Number(row.faltas),
    vitorias: Number(row.vitorias),
    empates: Number(row.empates),
    derrotas: Number(row.derrotas),
    jogos: Number(row.jogos),
    rodadas: Number(row.rodadas),
  };
}

/** "Hoje" do calendário. Datas de temporada são de calendário, não instantes:
 *  o dia local é o que o dono enxerga na tela e o que o servidor usa
 *  (`timezone('America/Recife', now())::date`) pra carimbar a rodada. */
export function todayISO(): string {
  const now = new Date();
  return toISODate(new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())));
}

/** Calendário de temporadas de uma pelada.
 *
 *  Sem cópia otimista de propósito: toda ação recarrega do servidor. O trigger
 *  de sobreposição pode recusar uma escrita que a tela achava válida, e um
 *  calendário local divergindo do real seria pior que meio segundo de espera —
 *  é ele que decide em qual temporada cada rodada cai. */
export function useSeasons(peladaId: string | null) {
  const [seasons, setSeasons] = useState<Season[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const peladaIdRef = useRef<string | null>(null);
  peladaIdRef.current = peladaId;

  const refresh = useCallback(async () => {
    if (!peladaIdRef.current) {
      setSeasons([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const pedidoPara = peladaIdRef.current;
    const { data, error: queryError } = await supabase
      .from('pelada_seasons')
      .select('*')
      .eq('pelada_id', pedidoPara)
      .order('starts_on', { ascending: false });
    // Trocou de pelada enquanto a resposta viajava: é dado de OUTRA pelada.
    if (peladaIdRef.current !== pedidoPara) return;
    setError(seasonErrorMessage(queryError));
    if (!queryError) setSeasons(((data ?? []) as SeasonRow[]).map(fromRow));
    setLoading(false);
  }, []);

  useEffect(() => {
    void refresh();
  }, [peladaId, refresh]);

  /** Grava o calendário inteiro do assistente. */
  async function planSeasons(drafts: SeasonDraft[]): Promise<string | null> {
    const { error: rpcError } = await supabase.rpc('plan_pelada_seasons', {
      p_pelada_id: peladaIdRef.current,
      p_seasons: drafts.map((draft) => ({ name: draft.name.trim(), startsOn: draft.startsOn, endsOn: draft.endsOn })),
    });
    await refresh();
    return seasonErrorMessage(rpcError);
  }

  /** Cria avulsa (sem `seasonId`) ou ajusta nome/datas de uma existente.
   *  Devolve quantas rodadas já arquivadas mudariam de temporada se o
   *  recarimbo fosse aplicado — quem decide aplicar é o usuário, não isto. */
  async function saveSeason(input: {
    seasonId?: string;
    name: string;
    startsOn: string;
    endsOn: string | null;
  }): Promise<{ error: string | null; roundsWouldMove: number }> {
    const { data, error: rpcError } = await supabase.rpc('upsert_pelada_season', {
      p_pelada_id: peladaIdRef.current,
      p_name: input.name.trim(),
      p_starts_on: input.startsOn,
      p_ends_on: input.endsOn,
      p_season_id: input.seasonId ?? null,
    });
    await refresh();
    const row = (Array.isArray(data) ? data[0] : data) as { out_rounds_would_move?: number } | null;
    return { error: seasonErrorMessage(rpcError), roundsWouldMove: Number(row?.out_rounds_would_move ?? 0) };
  }

  /** Só funciona no servidor quando a temporada não tem rodada gravada
   *  (`delete_pelada_season` recusa senão) — evita apagar em silêncio o
   *  carimbo de uma rodada já exibida. */
  async function deleteSeason(seasonId: string): Promise<string | null> {
    const { error: rpcError } = await supabase.rpc('delete_pelada_season', { p_season_id: seasonId });
    await refresh();
    return seasonErrorMessage(rpcError);
  }

  async function finishSeason(seasonId: string): Promise<string | null> {
    const { error: rpcError } = await supabase.rpc('finish_pelada_season', { p_season_id: seasonId });
    await refresh();
    return seasonErrorMessage(rpcError);
  }

  /** Reaplica a regra de data em todo o histórico. Só depois de o usuário ver
   *  quantas rodadas mudam de lugar (REGRA-02b da spec). */
  async function restampHistory(): Promise<{ error: string | null; moved: number }> {
    const { data, error: rpcError } = await supabase.rpc('restamp_pelada_history', {
      p_pelada_id: peladaIdRef.current,
    });
    return { error: seasonErrorMessage(rpcError), moved: Number(data ?? 0) };
  }

  /** Quantas rodadas já arquivadas mudariam de temporada sob o calendário
   *  ATUAL — sem aplicar nada. Usado depois do assistente montar um calendário
   *  do zero, que (diferente de ajustar uma temporada existente) não tinha
   *  essa prévia. */
  async function previewRestampCount(): Promise<number> {
    const { data } = await supabase.rpc('count_rounds_needing_restamp', { p_pelada_id: peladaIdRef.current });
    return Number(data ?? 0);
  }

  return { seasons, loading, error, refresh, planSeasons, saveSeason, deleteSeason, finishSeason, restampHistory, previewRestampCount };
}

/** Ranking somado NO SERVIDOR.
 *
 *  Somar no cliente devolvia número errado sem avisar: desde a paginação do
 *  histórico (`fcfedb5`), `state.history` só tem as 20 rodadas mais recentes,
 *  então uma temporada mais longa que isso perdia jogo no meio da conta. */
export async function fetchRanking(
  peladaId: string,
  scope: RankingScope
): Promise<{ players: RankedPlayer[]; error: string | null }> {
  const { data, error } = await supabase.rpc('pelada_season_ranking', {
    p_pelada_id: peladaId,
    p_season_id: scope.seasonId ?? null,
    p_since: scope.since ?? null,
    p_until: scope.until ?? null,
  });
  if (error) return { players: [], error: seasonErrorMessage(error) };
  return { players: ((data ?? []) as RankingRow[]).map(fromRankingRow), error: null };
}

/** Quantas rodadas já arquivadas não caem em temporada nenhuma (CAL-05).
 *  Vem por COUNT do servidor, não de `state.history`: o app só tem as 20 mais
 *  recentes em memória e a resposta seria menor que a verdade. */
export async function countRoundsOutsideCalendar(peladaId: string): Promise<number> {
  const { count } = await supabase
    .from('pelada_history')
    .select('id', { count: 'exact', head: true })
    .eq('pelada_id', peladaId)
    .is('season_id', null);
  return count ?? 0;
}

export async function fetchSeasonSummary(
  seasonId: string
): Promise<{ summary: SeasonSummary | null; error: string | null }> {
  const { data, error } = await supabase.rpc('pelada_season_summary', { p_season_id: seasonId });
  if (error) return { summary: null, error: seasonErrorMessage(error) };
  return { summary: (data ?? null) as SeasonSummary | null, error: null };
}
