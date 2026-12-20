import { supabase } from '@/src/lib/supabase';
import type {
  AppState,
  HistoryEntry,
  Member,
  Participant,
  Pelada,
  PeladaEvent,
  Subscription,
  VetoCount,
  VoteAverage,
  VoteCompletion,
  VoteProgress,
} from './types';

import { applyProfileDisplayData } from './memberDisplay';
import { assinarFotosDasLinhas } from '@/src/lib/fotoAssinada';
import { eventosTocados, type Resumo, type TabelaParcial } from '@/src/lib/syncIncremental';

interface SubscriptionRow {
  scope: 'pelada' | 'member';
  scope_id: string;
  status: Subscription['status'];
  trial_end: string | null;
  current_period_end: string | null;
  provider: Subscription['provider'];
  is_comp: boolean;
}

interface PeladaRow {
  id: string;
  name: string;
  owner_id: string | null;
  crest_url: string | null;
  created_at: string;
  default_hora: string | null;
  default_hora_fim: string | null;
  default_local: string | null;
  default_capacidade: number | null;
  default_capacidade_goleiros: number | null;
  mensalista_mode: boolean;
  mensalista_limit: number | null;
  diarista_limit: number | null;
  mensalista_limit_enabled: boolean;
  mensalista_vencimento_dia: number | null;
  mensalista_cobranca_dia: number | null;
  mensalista_valor: number | null;
  diarista_valor: number | null;
  goleiro_mode: boolean;
  modo_times: string | null;
  goleiro_limit: number | null;
  goleiro_fixo: boolean;
  convite_limit_por_membro: number | null;
  auto_abertura_enabled: boolean;
  auto_abertura_dia_semana: number | null;
  auto_abertura_hora: string | null;
  auto_encerramento_enabled: boolean;
  mercado_voting_window_hours: number;
  contestar_stats_enabled: boolean | null;
  sorteio_mensalista_prioridade: boolean;
  sorteio_mensalista_cutoff_hora: string | null;
  default_team_size: number | null;
  sorteio_ordem_chegada_enabled: boolean;
  sorteio_retardatario_enabled: boolean | null;
  sorteio_retardatario_minutos: number | null;
  sorteio_classificacao_enabled: boolean;
  estrelas_visiveis_para_todos: boolean | null;
  financeiro_transparente: boolean;
}

/** Pelada IDs where the current user is diretoria (co-owner) — used for role
 *  gating (dono/diretoria can manage; membro is read-mostly + self-report).
 *  Throws on failure instead of swallowing it into an empty array — the
 *  caller must keep the previous known-good value on error, not wipe a real
 *  diretoria's management permissions because of a transient network blip. */
export async function pullMyOrganizerPeladaIds(userId: string): Promise<string[]> {
  const { data, error } = await supabase.from('pelada_organizers').select('pelada_id').eq('user_id', userId);
  if (error) throw error;
  return (data ?? []).map((r) => r.pelada_id as string);
}

interface MemberRow {
  id: string;
  pelada_id: string;
  name: string;
  user_id: string | null;
  gols: number;
  assistencias: number;
  faltas: number;
  desarmes: number;
  defesas_dificeis: number;
  defesas: number;
  dribles: number;
  tier: string;
  mensalista_desde: string | null;
  mensalista_suspenso: boolean | null;
  bloqueado: boolean | null;
  inadimplente_bloqueado: boolean | null;
  is_guest: boolean | null;
  convidado_por_member_id: string | null;
  posicao_override: string | null;
}

interface EventRow {
  id: string;
  pelada_id: string;
  date: string;
  hora: string | null;
  hora_fim: string | null;
  local: string;
  lat: number | null;
  lon: number | null;
  roster_closed: boolean;
  team_size: number | null;
  pre_organized_team_count: number | null;
  proximos_times: string[][] | null;
  proximos_times_trancados: string[][] | null;
  gerente_trocas: number | null;
  status: string | null;
  capacidade: number | null;
  capacidade_goleiros: number | null;
  aberta_em: string | null;
  corte_pagamento: string | null;
  match_day_started_at: string | null;
  matches_played: number | null;
  updated_at: string | null;
  match_state: {
    status: 'running' | 'paused' | 'ended';
    durationSeconds: number;
    startedAt: number;
    pausedRemainingSeconds?: number;
    events: { memberId: string; type: 'gol' | 'assistencia' | 'falta' | 'desarme' | 'defesa_dificil' | 'substituicao'; elapsedSeconds?: number; relatedMemberId?: string }[];
  } | null;
  match_history: {
    id: string;
    winnerTeamId: 'A' | 'B' | null;
    timestamp: string;
    durationSeconds?: number;
    playedSeconds?: number;
    goalsA?: number;
    goalsB?: number;
    events?: { memberId: string; type: 'gol' | 'assistencia' | 'falta' | 'desarme' | 'defesa_dificil' | 'substituicao'; elapsedSeconds?: number; relatedMemberId?: string }[];
    teamARoster?: string[];
    teamBRoster?: string[];
  }[] | null;
}

interface ParticipantRow {
  id: string;
  event_id: string;
  member_id: string;
  status: string;
  presente: boolean;
  chegou_em: string | null;
  pinned: boolean;
  team_id: string | null;
  queue_position: number | null;
  group_label: number | null;
  confirmou_em: string | null;
  pagou_em: string | null;
  gols_dia: number | null;
  assistencias_dia: number | null;
  faltas_dia: number | null;
  desarmes_dia: number | null;
  defesas_dificeis_dia: number | null;
  defesas_dia: number | null;
  dribles_dia: number | null;
  vitorias_dia: number | null;
  empates_dia: number | null;
  derrotas_dia: number | null;
  games_played: number | null;
  fora_da_rotacao: boolean | null;
  saida_motivo: string | null;
  chegada_ordem: number | null;
  gol_dispensado: boolean | null;
  updated_at: string | null;
}

interface HistoryRow {
  id: string;
  pelada_id: string;
  season_id: string | null;
  event_id: string | null;
  started_at: string | null;
  finished_at: string;
  matches_count: number;
  voting_closes_at: string;
  review_started_at?: string | null;
}

interface HistoryParticipantRow {
  history_id: string;
  member_id: string | null;
  name: string;
  gols_dia: number;
  assistencias_dia: number;
  faltas_dia: number;
  desarmes_dia: number;
  defesas_dificeis_dia: number;
  defesas_dia: number;
  dribles_dia: number;
  vitorias_dia: number;
  empates_dia: number;
  derrotas_dia: number;
  games_played: number | null;
}

interface VoteAverageRow {
  history_id: string;
  ratee_member_id: string;
  avg_stars: number;
  vote_count: number;
}

interface VetoCountRow {
  history_id: string;
  ratee_member_id: string;
  veto_count: number;
}

interface VoteProgressRow {
  history_id: string;
  voter_count: number;
}

interface VoteCompletionStatusRow {
  history_id: string;
  member_id: string;
  name: string;
  completed: boolean;
}

export const HISTORY_PAGE_SIZE = 20;

export interface HistoryPage {
  history: HistoryEntry[];
  voteAverages: VoteAverage[];
  vetoCounts: VetoCount[];
  voteProgress: VoteProgress[];
  voteCompletions: VoteCompletion[];
  hasMore: boolean;
}

function mapHistoryPage(
  historyRows: HistoryRow[],
  historyParticipantRows: HistoryParticipantRow[],
  voteAverageRows: VoteAverageRow[],
  vetoCountRows: VetoCountRow[],
  voteProgressRows: VoteProgressRow[],
  voteCompletionStatusRows: VoteCompletionStatusRow[],
): Omit<HistoryPage, 'hasMore'> {
  const historyParticipantsByHistoryId = new Map<string, HistoryParticipantRow[]>();
  for (const participant of historyParticipantRows) {
    const list = historyParticipantsByHistoryId.get(participant.history_id);
    if (list) list.push(participant);
    else historyParticipantsByHistoryId.set(participant.history_id, [participant]);
  }

  return {
    history: historyRows.map((history) => ({
      id: history.id,
      peladaId: history.pelada_id,
      seasonId: history.season_id ?? undefined,
      eventId: history.event_id ?? undefined,
      startedAt: history.started_at,
      finishedAt: history.finished_at,
      matchesCount: history.matches_count,
      votingClosesAt: history.voting_closes_at,
      reviewStartedAt: history.review_started_at ?? null,
      participants: (historyParticipantsByHistoryId.get(history.id) ?? []).map((participant) => ({
        memberId: participant.member_id ?? '',
        name: participant.name,
        golsDia: participant.gols_dia,
        assistenciasDia: participant.assistencias_dia,
        faltasDia: participant.faltas_dia,
        desarmesDia: participant.desarmes_dia,
        defesasDificeisDia: participant.defesas_dificeis_dia,
        defesasDia: participant.defesas_dia,
        driblesDia: participant.dribles_dia,
        vitoriasDia: participant.vitorias_dia,
        empatesDia: participant.empates_dia,
        derrotasDia: participant.derrotas_dia,
        gamesPlayed: participant.games_played ?? undefined,
      })),
    })),
    voteAverages: voteAverageRows.map((vote) => ({
      historyId: vote.history_id,
      rateeMemberId: vote.ratee_member_id,
      avgStars: Number(vote.avg_stars),
      voteCount: vote.vote_count,
    })),
    vetoCounts: vetoCountRows.map((veto) => ({
      historyId: veto.history_id,
      rateeMemberId: veto.ratee_member_id,
      vetoCount: veto.veto_count,
    })),
    voteProgress: voteProgressRows.map((progress) => ({
      historyId: progress.history_id,
      voterCount: progress.voter_count,
    })),
    voteCompletions: voteCompletionStatusRows.map((completion) => ({
      historyId: completion.history_id,
      memberId: completion.member_id,
      name: completion.name,
      completed: completion.completed,
    })),
  };
}

/** Fetches one global, newest-first history page plus every detail the history screens need. */
export async function pullHistoryPage(peladaIds: string[], offset: number): Promise<HistoryPage | null> {
  if (peladaIds.length === 0) return { history: [], voteAverages: [], vetoCounts: [], voteProgress: [], voteCompletions: [], hasMore: false };
  try {
    // Read one extra row so the UI knows whether the next button is useful,
    // without an extra COUNT query on every page.
    const { data } = await supabase
      .from('pelada_history')
      .select('*')
      .in('pelada_id', peladaIds)
      .order('finished_at', { ascending: false })
      .range(offset, offset + HISTORY_PAGE_SIZE);
    if (!data) return null;

    const rows = (data as HistoryRow[]).slice(0, HISTORY_PAGE_SIZE);
    const historyIds = rows.map((history) => history.id);
    const [participantsRes, averagesRes, vetosRes, progressRes, completionsRes] = await Promise.all([
      historyIds.length > 0 ? supabase.from('pelada_history_participants').select('*').in('history_id', historyIds) : Promise.resolve({ data: [] as HistoryParticipantRow[] }),
      historyIds.length > 0 ? supabase.from('pelada_vote_averages').select('*').in('history_id', historyIds) : Promise.resolve({ data: [] as VoteAverageRow[] }),
      historyIds.length > 0 ? supabase.from('pelada_veto_counts').select('*').in('history_id', historyIds) : Promise.resolve({ data: [] as VetoCountRow[] }),
      historyIds.length > 0 ? supabase.from('pelada_vote_progress').select('*').in('history_id', historyIds) : Promise.resolve({ data: [] as VoteProgressRow[] }),
      historyIds.length > 0 ? supabase.from('pelada_vote_completion_status').select('*').in('history_id', historyIds) : Promise.resolve({ data: [] as VoteCompletionStatusRow[] }),
    ]);
    return {
      ...mapHistoryPage(
        rows,
        (participantsRes.data ?? []) as HistoryParticipantRow[],
        (averagesRes.data ?? []) as VoteAverageRow[],
        (vetosRes.data ?? []) as VetoCountRow[],
        (progressRes.data ?? []) as VoteProgressRow[],
        (completionsRes.data ?? []) as VoteCompletionStatusRow[],
      ),
      hasMore: (data as HistoryRow[]).length > HISTORY_PAGE_SIZE,
    };
  } catch {
    return null;
  }
}

/** Best-effort: fetches every pelada, while hydrating only the newest history page. Returns null if offline or none exists. */

// Linha do banco -> modelo do app. Extraídos do corpo do pullLatest para a
// busca parcial (pullParcial) usar os MESMOS mapeamentos — dois tradutores da
// mesma linha divergem na primeira coluna nova.
function mapPelada(p: PeladaRow): Pelada {
  return {

      id: p.id,
      name: p.name,
      ownerId: p.owner_id ?? undefined,
      crestUrl: p.crest_url ?? undefined,
      defaultHora: p.default_hora ?? undefined,
      defaultHoraFim: p.default_hora_fim ?? undefined,
      defaultLocal: p.default_local ?? undefined,
      defaultCapacidade: p.default_capacidade ?? undefined,
      defaultCapacidadeGoleiros: p.default_capacidade_goleiros ?? undefined,
      mensalistaMode: p.mensalista_mode,
      mensalistaLimit: p.mensalista_limit ?? undefined,
      diaristaLimit: p.diarista_limit ?? undefined,
      mensalistaLimitEnabled: p.mensalista_limit_enabled,
      mensalistaVencimentoDia: p.mensalista_vencimento_dia ?? undefined,
      mensalistaCobrancaDia: p.mensalista_cobranca_dia ?? undefined,
      mensalistaValor: p.mensalista_valor ?? undefined,
      diaristaValor: p.diarista_valor ?? undefined,
      financeiroTransparente: p.financeiro_transparente,
      goleiroMode: p.goleiro_mode,
      modoTimes: (p.modo_times as 'sorteio' | 'fechados' | null) ?? 'sorteio',
      goleiroLimit: p.goleiro_limit ?? undefined,
      goleiroFixo: p.goleiro_fixo,
      conviteLimitPorMembro: p.convite_limit_por_membro ?? 0,
      autoAberturaEnabled: p.auto_abertura_enabled,
      autoAberturaDiaSemana: p.auto_abertura_dia_semana ?? undefined,
      autoAberturaHora: p.auto_abertura_hora ?? undefined,
      autoEncerramentoEnabled: p.auto_encerramento_enabled,
      mercadoVotingWindowHours: p.mercado_voting_window_hours,
      contestarStatsEnabled: p.contestar_stats_enabled ?? true,
      sorteioMensalistaPrioridade: p.sorteio_mensalista_prioridade,
      sorteioMensalistaCutoffHora: p.sorteio_mensalista_cutoff_hora ?? undefined,
      defaultTeamSize: p.default_team_size ?? undefined,
      sorteioOrdemChegadaEnabled: p.sorteio_ordem_chegada_enabled,
      // `?? true` / `?? 5`: a coluna nasce com esses defaults, mas um cliente
      // que leia uma linha anterior a' migration nao pode inventar outra regra.
      sorteioRetardatarioEnabled: p.sorteio_retardatario_enabled ?? true,
      sorteioRetardatarioMinutos: p.sorteio_retardatario_minutos ?? 5,
      sorteioClassificacaoEnabled: p.sorteio_classificacao_enabled,
      estrelasVisiveisParaTodos: p.estrelas_visiveis_para_todos ?? true,
  };
}

function mapMember(m: MemberRow): Member {
  return {

      id: m.id,
      peladaId: m.pelada_id,
      name: m.name,
      userId: m.user_id ?? undefined,
      stats:
        m.gols || m.assistencias || m.faltas || m.desarmes || m.defesas_dificeis || m.defesas || m.dribles
          ? {
              gols: m.gols,
              assistencias: m.assistencias,
              faltas: m.faltas,
              desarmes: m.desarmes,
              defesasDificeis: m.defesas_dificeis,
              defesas: m.defesas,
              dribles: m.dribles,
            }
          : undefined,
      tier: (m.tier === 'mensalista' ? 'mensalista' : 'diarista') as 'mensalista' | 'diarista',
      mensalistaDesde: m.mensalista_desde,
      mensalistaSuspenso: m.mensalista_suspenso ?? false,
      inadimplenteBloqueado: m.inadimplente_bloqueado ?? false,
      bloqueado: m.bloqueado ?? false,
      isGuest: m.is_guest ?? false,
      convidadoPorMemberId: m.convidado_por_member_id ?? undefined,
      posicaoOverride: (m.posicao_override as Member['posicaoOverride']) ?? undefined,
  };
}

function mapParticipant(p: ParticipantRow): Participant {
  return {

        memberId: p.member_id,
        status: p.status as Participant['status'],
        presente: p.presente,
        chegouEm: p.chegou_em ?? undefined,
        pinned: p.pinned,
        teamId: (p.team_id as 'A' | 'B' | null) ?? null,
        queuePosition: p.queue_position,
        groupLabel: p.group_label ?? null,
        confirmouEm: p.confirmou_em ?? undefined,
        pagouEm: p.pagou_em ?? undefined,
        golsDia: p.gols_dia ?? undefined,
        assistenciasDia: p.assistencias_dia ?? undefined,
        faltasDia: p.faltas_dia ?? undefined,
        desarmesDia: p.desarmes_dia ?? undefined,
        defesasDificeisDia: p.defesas_dificeis_dia ?? undefined,
        defesasDia: p.defesas_dia ?? undefined,
        driblesDia: p.dribles_dia ?? undefined,
        vitoriasDia: p.vitorias_dia ?? undefined,
        empatesDia: p.empates_dia ?? undefined,
        derrotasDia: p.derrotas_dia ?? undefined,
        gamesPlayed: p.games_played ?? undefined,
        foraDaRotacao: p.fora_da_rotacao ?? undefined,
        saidaMotivo: p.saida_motivo ?? undefined,
        chegadaOrdem: p.chegada_ordem ?? undefined,
        golDispensado: p.gol_dispensado ?? undefined,
  };
}

function mapEvent(row: EventRow, participants: Participant[]): PeladaEvent {
  return {

      id: row.id,
      peladaId: row.pelada_id,
      date: row.date,
      hora: row.hora ?? undefined,
      horaFim: row.hora_fim ?? undefined,
      local: row.local,
      lat: row.lat ?? undefined,
      lon: row.lon ?? undefined,
      started: row.roster_closed,
      status: (row.status as PeladaEvent['status']) ?? undefined,
      capacidade: row.capacidade ?? undefined,
      capacidadeGoleiros: row.capacidade_goleiros ?? undefined,
      abertaEm: row.aberta_em ?? undefined,
      cortePagamento: row.corte_pagamento ?? undefined,
      teamSize: row.team_size ?? undefined,
      preOrganizedTeamCount: row.pre_organized_team_count ?? undefined,
      proximosTimes: row.proximos_times ?? null,
      proximosTimesTrancados: row.proximos_times_trancados ?? null,
      // Só de leitura no cliente: quem escreve gerente_* é o gatilho e o RPC
      // `assumir_comando`. O upsert de `pushLocal` não lista a coluna, então
      // o contador não é zerado por um sync de volta.
      gerenteTrocas: row.gerente_trocas ?? undefined,
      matchDayStartedAt: row.match_day_started_at ?? undefined,
      matchesPlayed: row.matches_played ?? undefined,
      match: row.match_state ?? null,
      matchHistory: row.match_history ?? undefined,
      participants,
  };
}

export async function pullLatest(): Promise<AppState | null> {
  try {
    // Erro em QUALQUER sub-consulta aborta o pull inteiro. O supabase-js não
    // lança: devolve `{ data: null, error }`, e `?? []` transformava um 401 de
    // token em renovação ou um timeout em "esta conta não tem rodada/assinatura"
    // — o estado vazio ia pro cache, o incremental dizia "nada mudou" e o
    // organizador marcava rodada DUPLICADA em cima de uma que existia.
    const [peladasRes, subscriptionsRes, trialsRes] = await Promise.all([
      supabase.from('peladas').select('*').order('created_at', { ascending: false }),
      // RLS scopes this to what the account can see (own 'member' row +
      // 'pelada' rows for peladas it organizes) — fetched independent of
      // peladaIds since a 'member' subscription doesn't need any pelada at
      // all (e.g. an account with zero peladas that still bought Jogador Pro).
      supabase.from('subscriptions').select('scope, scope_id, status, trial_end, current_period_end, provider, is_comp'),
      // RLS entrega só as linhas da própria conta — é o histórico de teste
      // grátis dela, e é o que deixa o paywall dizer a verdade ANTES do clique
      // em vez de prometer um teste grátis que o checkout vai recusar.
      supabase.from('pro_trials').select('escopo'),
    ]);
    if (peladasRes.error || subscriptionsRes.error || trialsRes.error) return null;
    const peladaRows = peladasRes.data;
    const subscriptionRows = subscriptionsRes.data;
    const trialRows = trialsRes.data;
    const trialsUsados = ((trialRows ?? []) as { escopo: 'pelada' | 'member' }[]).map((t) => t.escopo);
    const subscriptions: Subscription[] = ((subscriptionRows ?? []) as SubscriptionRow[]).map((s) => ({
      scope: s.scope,
      scopeId: s.scope_id,
      status: s.status,
      trialEnd: s.trial_end ?? undefined,
      currentPeriodEnd: s.current_period_end ?? undefined,
      provider: s.provider,
      isComp: s.is_comp,
    }));

    // A successful empty response is authoritative: this account has no
    // accessible peladas. Returning null here used to preserve an old local
    // cache forever, creating a ghost pelada that could not invite anyone.
    if (!peladaRows) return null;
    if (peladaRows.length === 0) {
      return {
        peladas: [],
        activePeladaId: null,
        members: [],
        events: [],
        history: [],
        voteAverages: [],
        vetoCounts: [],
        voteProgress: [],
        voteCompletions: [],
        subscriptions,
        trialsUsados,
      };
    }

    const peladaIds = (peladaRows as PeladaRow[]).map((p) => p.id);

    const peladas: Pelada[] = (peladaRows as PeladaRow[]).map(mapPelada);

    // Batched by pelada_id/event_id/history_id `.in()` lists instead of one
    // round-trip per pelada (then per event, then per history entry) — that
    // used to be O(peladas + events + history*4) sequential requests, which
    // is what made every pullRemote (fired after every write, including a
    // single check-in tap) feel like it hung for several seconds once a
    // pelada accumulated more than a couple of rounds/history entries. Fixed
    // depth now: members/events/history run in parallel (all keyed off
    // peladaIds), then participants/history-subtables run in parallel (keyed
    // off the ids just fetched) — 2 round-trips deep regardless of scale.
    const [memberRowsRes, eventRowsRes, historyRowsResults] = await Promise.all([
      supabase.from('members').select('*').in('pelada_id', peladaIds).order('created_at', { ascending: true }),
      supabase.from('events').select('*').in('pelada_id', peladaIds).order('created_at', { ascending: true }),
      // One capped query PER pelada, not a single `.in(peladaIds).limit(N)` —
      // that flat form returns the newest N rows across every pelada the
      // account organizes combined, so a busier pelada could eat the whole
      // page and starve a quieter one of any history at all. Fetching each
      // pelada's own top-N separately guarantees every pelada always gets
      // its slice, same guarantee loadOlderHistory already has per-pelada.
      Promise.all(
        peladaIds.map((id) =>
          supabase.from('pelada_history').select('*').eq('pelada_id', id).order('finished_at', { ascending: false }).limit(HISTORY_PAGE_SIZE)
        )
      ),
    ]);

    if (memberRowsRes.error || eventRowsRes.error || historyRowsResults.some((res) => res.error)) return null;
    const members: Member[] = ((memberRowsRes.data ?? []) as MemberRow[]).map(mapMember);

    // Fetch EVERY event for every pelada (not just the latest) — a pelada now
    // has one event per week, finalizada ones kept as history.
    const eventRows = (eventRowsRes.data ?? []) as EventRow[];
    const historyRows = historyRowsResults.flatMap((res) => (res.data ?? []) as HistoryRow[]);
    const eventIds = eventRows.map((e) => e.id);
    const historyIds = historyRows.map((h) => h.id);

    const [
      participantRowsRes,
      historyParticipantRowsRes,
      voteAverageRowsRes,
      vetoCountRowsRes,
      voteProgressRowsRes,
      voteCompletionStatusRowsRes,
    ] = await Promise.all([
      eventIds.length > 0
        ? supabase.from('event_participants').select('*').in('event_id', eventIds).order('created_at', { ascending: true })
        : Promise.resolve({ data: [] as ParticipantRow[] }),
      historyIds.length > 0
        ? supabase.from('pelada_history_participants').select('*').in('history_id', historyIds)
        : Promise.resolve({ data: [] as HistoryParticipantRow[] }),
      historyIds.length > 0
        ? supabase.from('pelada_vote_averages').select('*').in('history_id', historyIds)
        : Promise.resolve({ data: [] as VoteAverageRow[] }),
      historyIds.length > 0
        ? supabase.from('pelada_veto_counts').select('*').in('history_id', historyIds)
        : Promise.resolve({ data: [] as VetoCountRow[] }),
      historyIds.length > 0
        ? supabase.from('pelada_vote_progress').select('*').in('history_id', historyIds)
        : Promise.resolve({ data: [] as VoteProgressRow[] }),
      historyIds.length > 0
        ? supabase.from('pelada_vote_completion_status').select('*').in('history_id', historyIds)
        : Promise.resolve({ data: [] as VoteCompletionStatusRow[] }),
    ]);

    if (
      [participantRowsRes, historyParticipantRowsRes, voteAverageRowsRes, vetoCountRowsRes, voteProgressRowsRes, voteCompletionStatusRowsRes].some(
        (res) => 'error' in res && res.error
      )
    ) {
      return null;
    }
    const participantsByEventId = new Map<string, Participant[]>();
    for (const p of (participantRowsRes.data ?? []) as ParticipantRow[]) {
      const participant = mapParticipant(p);
      const list = participantsByEventId.get(p.event_id);
      if (list) list.push(participant);
      else participantsByEventId.set(p.event_id, [participant]);
    }

    // Ordered ascending so array order matches chronology: getActiveEventForPelada
    // picks the last non-finalizada entry as "the current round".
    const events: PeladaEvent[] = eventRows.map((row) => mapEvent(row, participantsByEventId.get(row.id) ?? []));

    const historyParticipantsByHistoryId = new Map<string, HistoryParticipantRow[]>();
    for (const p of (historyParticipantRowsRes.data ?? []) as HistoryParticipantRow[]) {
      const list = historyParticipantsByHistoryId.get(p.history_id);
      if (list) list.push(p);
      else historyParticipantsByHistoryId.set(p.history_id, [p]);
    }

    // History is read-only from the client — written server-side by the
    // archive_pelada_history RPC.
    const history: HistoryEntry[] = historyRows.map((h) => ({
      id: h.id,
      peladaId: h.pelada_id,
      seasonId: h.season_id ?? undefined,
      eventId: h.event_id ?? undefined,
      startedAt: h.started_at,
      finishedAt: h.finished_at,
      matchesCount: h.matches_count,
      votingClosesAt: h.voting_closes_at,
      reviewStartedAt: h.review_started_at ?? null,
      participants: (historyParticipantsByHistoryId.get(h.id) ?? []).map((p) => ({
        memberId: p.member_id ?? '',
        name: p.name,
        golsDia: p.gols_dia,
        assistenciasDia: p.assistencias_dia,
        faltasDia: p.faltas_dia,
        desarmesDia: p.desarmes_dia,
        defesasDificeisDia: p.defesas_dificeis_dia,
        defesasDia: p.defesas_dia,
        driblesDia: p.dribles_dia,
        vitoriasDia: p.vitorias_dia,
        empatesDia: p.empates_dia,
        derrotasDia: p.derrotas_dia,
        gamesPlayed: p.games_played ?? undefined,
      })),
    }));

    const voteAverages: VoteAverage[] = ((voteAverageRowsRes.data ?? []) as VoteAverageRow[]).map((v) => ({
      historyId: v.history_id,
      rateeMemberId: v.ratee_member_id,
      avgStars: Number(v.avg_stars),
      voteCount: v.vote_count,
    }));
    const vetoCounts: VetoCount[] = ((vetoCountRowsRes.data ?? []) as VetoCountRow[]).map((v) => ({
      historyId: v.history_id,
      rateeMemberId: v.ratee_member_id,
      vetoCount: v.veto_count,
    }));
    const voteProgress: VoteProgress[] = ((voteProgressRowsRes.data ?? []) as VoteProgressRow[]).map((v) => ({
      historyId: v.history_id,
      voterCount: v.voter_count,
    }));
    const voteCompletions: VoteCompletion[] = ((voteCompletionStatusRowsRes.data ?? []) as VoteCompletionStatusRow[]).map((v) => ({
      historyId: v.history_id,
      memberId: v.member_id,
      name: v.name,
      completed: v.completed,
    }));

    // Public identity lives on `profiles` (account-level), not `members` —
    // one batched fetch for every member-with-account across all pulled
    // peladas instead of a per-screen query. This also prevents an outdated
    // member row from briefly replacing a saved apelido after a sync.
    const userIds = [...new Set(members.map((m) => m.userId).filter((id): id is string => !!id))];
    if (userIds.length > 0) {
      const { data: profileRows } = await supabase
        .from('profiles')
      .select('id, apelido, foto_url, foto_carta_url, carta_cosmetico, carta_visual_level, carta_brasao_pelada_id')
        .in('id', userIds);
      // O bucket é privado: o que vem do banco é caminho, e vira URL assinada
      // aqui, antes de encostar em qualquer tela.
      applyProfileDisplayData(
        members,
        await assinarFotosDasLinhas((profileRows ?? []) as {
          id: string;
          apelido: string | null;
          foto_url: string | null;
          foto_carta_url: string | null;
          carta_cosmetico: string | null;
          carta_visual_level: number | null;
          carta_brasao_pelada_id: string | null;
        }[])
      );
    }

    return { peladas, activePeladaId: null, members, events, history, voteAverages, vetoCounts, voteProgress, voteCompletions, subscriptions, trialsUsados };
  } catch {
    return null;
  }
}

/** A linha de `event_participants` como o servidor a guarda — SEM `updated_at`.
 *
 *  Existe para ser usada nos dois lados: é ela que o push escreve e é ela que a
 *  comparação usa para decidir se há o que escrever. Se o carimbo entrasse aqui,
 *  toda linha pareceria diferente de si mesma e a comparação não filtraria nada.
 */
export function linhaDeParticipante(eventId: string, p: Participant): Record<string, string | number | boolean | null> {
  return {
    event_id: eventId,
    member_id: p.memberId,
    status: p.status,
    presente: p.presente ?? false,
    chegou_em: p.chegouEm ?? null,
    pinned: p.pinned ?? false,
    confirmou_em: p.confirmouEm ?? null,
    pagou_em: p.pagouEm ?? null,
    team_id: p.teamId ?? null,
    queue_position: p.queuePosition ?? null,
    group_label: p.groupLabel ?? null,
    gols_dia: p.golsDia ?? 0,
    assistencias_dia: p.assistenciasDia ?? 0,
    faltas_dia: p.faltasDia ?? 0,
    desarmes_dia: p.desarmesDia ?? 0,
    defesas_dificeis_dia: p.defesasDificeisDia ?? 0,
    defesas_dia: p.defesasDia ?? 0,
    dribles_dia: p.driblesDia ?? 0,
    vitorias_dia: p.vitoriasDia ?? 0,
    empates_dia: p.empatesDia ?? 0,
    derrotas_dia: p.derrotasDia ?? 0,
    games_played: p.gamesPlayed ?? 0,
    fora_da_rotacao: p.foraDaRotacao ?? false,
    saida_motivo: p.saidaMotivo ?? null,
    chegada_ordem: p.chegadaOrdem ?? null,
    gol_dispensado: p.golDispensado ?? false,
  };
}

/** Esta linha mudou desde o último sync bem-sucedido?
 *
 *  Comparação por VALOR, não por identidade de objeto: o reducer devolve
 *  participante novo em cada alteração, então comparar referência marcaria os 26
 *  como sujos quando um chegou. Sem baseline (linha que este aparelho nunca
 *  enviou) a resposta é sempre "mudou" — a direção segura de errar.
 */
export function participanteMudou(eventId: string, antes: Participant | undefined, agora: Participant): boolean {
  if (!antes) return true;
  const a = linhaDeParticipante(eventId, antes);
  const b = linhaDeParticipante(eventId, agora);
  for (const campo of Object.keys(b)) if (a[campo] !== b[campo]) return true;
  return false;
}

/** Best-effort: upserts one pelada's members + events snapshot to Supabase. Fire-and-forget, swallows network errors — local AsyncStorage cache is the resilience layer. */
export async function pushState(
  ownerId: string,
  pelada: Pelada,
  members: Member[],
  events: PeladaEvent[],
  // Event ids whose PARTICIPANTS this device actually changed — the caller
  // (AppStateContext) tracks this separately from "event row changed" (e.g.
  // editing local/hora doesn't touch participants). Reconciling participants
  // for an event outside this set would delete/overwrite another device's
  // more recent confirmations using this device's possibly-stale copy.
  eventIdsWithDirtyParticipants?: Set<string>,
  // memberIds this device had for each event at its last successful sync.
  // The prune below may only remove rows that were in THAT baseline and are
  // gone locally now (i.e. this device really removed them). A row the
  // baseline never had is one we've simply never seen — created server-side
  // (add_guest RPC, claim_pelada_invites, auto-confirm de mensalista) or by
  // another device between our last pull and this push — and deleting it
  // would be this device destroying data it doesn't know about.
  knownParticipantIdsByEvent?: Map<string, Set<string>>,
  // Quais PARTICIPANTES mudaram em cada evento, por valor. Antes daqui o push
  // reenviava o array inteiro sempre que a referência mudava: uma pessoa
  // chegando reescrevia as 26 linhas, e N chegadas custavam N² escritas — 59%
  // de uma rodada real, medido em 29/08
  // (`.specs/MEDICAO-ESCRITAS-POR-ACAO-2026-08-29.md`).
  // Ausente = manda todo mundo, que é o comportamento antigo e continua sendo o
  // certo para um aparelho sem baseline (primeiro sync).
  dirtyMemberIdsByEvent?: Map<string, Set<string>>,
  // false = this device hasn't changed the pelada row itself since its last
  // successful sync — skip re-upserting it so a stale copy of unrelated
  // settings can't overwrite a fresher edit from another device. Still true
  // by default: a brand-new locally-created pelada must always be pushed on
  // its first sync (nothing to compare against yet).
  pushPeladaRow = true
): Promise<string | null> {
  try {
    if (pushPeladaRow) {
      // owner_id is only meaningful on first insert (RLS requires it to match the
      // creator); re-sending it on every upsert is harmless — it's already correct.
      const { error: peladaError } = await supabase.from('peladas').upsert({
        id: pelada.id,
        name: pelada.name,
        owner_id: ownerId,
        crest_url: pelada.crestUrl ?? null,
        default_hora: pelada.defaultHora ?? null,
        default_hora_fim: pelada.defaultHoraFim ?? null,
        default_local: pelada.defaultLocal ?? null,
        default_capacidade: pelada.defaultCapacidade ?? null,
        default_capacidade_goleiros: pelada.defaultCapacidadeGoleiros ?? null,
        mensalista_mode: pelada.mensalistaMode ?? false,
        mensalista_limit: pelada.mensalistaLimit ?? null,
        diarista_limit: pelada.diaristaLimit ?? null,
        // Preserve an explicit false; `?? true` is only safe for undefined.
        mensalista_limit_enabled: pelada.mensalistaLimitEnabled === undefined ? true : pelada.mensalistaLimitEnabled,
        mensalista_vencimento_dia: pelada.mensalistaVencimentoDia ?? null,
        mensalista_cobranca_dia: pelada.mensalistaCobrancaDia ?? null,
        mensalista_valor: pelada.mensalistaValor ?? null,
        diarista_valor: pelada.diaristaValor ?? null,
        financeiro_transparente: pelada.financeiroTransparente ?? false,
        goleiro_mode: pelada.goleiroMode ?? false,
        modo_times: pelada.modoTimes ?? 'sorteio',
        goleiro_limit: pelada.goleiroLimit ?? null,
        goleiro_fixo: pelada.goleiroFixo ?? true,
        convite_limit_por_membro: pelada.conviteLimitPorMembro ?? 0,
        auto_abertura_enabled: pelada.autoAberturaEnabled ?? false,
        auto_abertura_dia_semana: pelada.autoAberturaDiaSemana ?? null,
        auto_abertura_hora: pelada.autoAberturaHora ?? null,
        auto_encerramento_enabled: pelada.autoEncerramentoEnabled ?? false,
        mercado_voting_window_hours: pelada.mercadoVotingWindowHours ?? 5,
        contestar_stats_enabled: pelada.contestarStatsEnabled ?? true,
        sorteio_mensalista_prioridade: pelada.sorteioMensalistaPrioridade ?? false,
        sorteio_mensalista_cutoff_hora: pelada.sorteioMensalistaCutoffHora ?? null,
        default_team_size: pelada.defaultTeamSize ?? null,
        sorteio_ordem_chegada_enabled: pelada.sorteioOrdemChegadaEnabled ?? true,
        sorteio_retardatario_enabled: pelada.sorteioRetardatarioEnabled ?? true,
        sorteio_retardatario_minutos: pelada.sorteioRetardatarioMinutos ?? 5,
        sorteio_classificacao_enabled: pelada.sorteioClassificacaoEnabled ?? true,
        estrelas_visiveis_para_todos: pelada.estrelasVisiveisParaTodos ?? true,
      });
      if (peladaError) return peladaError.message;
    }

    if (members.length > 0) {
      // O erro aqui era DESCARTADO: `pushState` devolvia null (= sucesso), o
      // chamador avançava `syncedMembersRef` pra um dado que o servidor nunca
      // recebeu, e essas linhas nunca mais ficavam sujas — nunca reenviadas,
      // sem aviso nenhum. Mesma coisa nos participantes e no prune abaixo.
      const { error: membersError } = await supabase.from('members').upsert(
        members.map((m) => ({
          id: m.id,
          pelada_id: pelada.id,
          name: m.name,
          user_id: m.userId ?? null,
          gols: m.stats?.gols ?? 0,
          assistencias: m.stats?.assistencias ?? 0,
          faltas: m.stats?.faltas ?? 0,
          desarmes: m.stats?.desarmes ?? 0,
          defesas_dificeis: m.stats?.defesasDificeis ?? 0,
          defesas: m.stats?.defesas ?? 0,
          dribles: m.stats?.dribles ?? 0,
          // `tier`, `mensalista_suspenso`, `inadimplente_bloqueado` e
          // `bloqueado` NÃO vão: quem escreve neles é RPC (`set_member_tier`,
          // `set_member_blocked`) e cron. Mandar a cópia local reescrevia o
          // bloqueio por inadimplência posto pelo cron com o valor velho de
          // quem só registrou um gol. Na inserção os defaults do banco
          // (`diarista`/false) são os certos.
          is_guest: m.isGuest ?? false,
          convidado_por_member_id: m.convidadoPorMemberId ?? null,
        })),
        { onConflict: 'id' }
      );
      if (membersError) return membersError.message;
    }

    for (const event of events) {
      const { error: eventError } = await supabase.from('events').upsert({
        id: event.id,
        pelada_id: pelada.id,
        date: event.date,
        hora: event.hora ?? null,
        hora_fim: event.horaFim ?? null,
        local: event.local,
        lat: event.lat ?? null,
        lon: event.lon ?? null,
        roster_closed: event.started,
        status: event.status ?? null,
        capacidade: event.capacidade ?? null,
        capacidade_goleiros: event.capacidadeGoleiros ?? null,
        aberta_em: event.abertaEm ?? null,
        corte_pagamento: event.cortePagamento ?? null,
        team_size: event.teamSize ?? null,
        pre_organized_team_count: event.preOrganizedTeamCount ?? null,
        proximos_times: event.proximosTimes ?? null,
        proximos_times_trancados: event.proximosTimesTrancados ?? null,
        match_day_started_at: event.matchDayStartedAt ?? null,
        matches_played: event.matchesPlayed ?? 0,
        match_state: event.match ?? null,
        match_history: event.matchHistory ?? [],
        updated_at: new Date().toISOString(),
      });
      if (eventError) return eventError.message;
      if (!eventIdsWithDirtyParticipants?.has(event.id)) continue;

      // Só as linhas que mudaram de valor. Quando o chamador não sabe dizer
      // quais (primeiro sync), vai todo mundo — é o comportamento antigo.
      const sujos = dirtyMemberIdsByEvent?.get(event.id);
      const aEnviar = sujos ? event.participants.filter((p) => sujos.has(p.memberId)) : event.participants;

      if (aEnviar.length > 0) {
        const { error: participantsError } = await supabase.from('event_participants').upsert(
          aEnviar.map((p) => ({
            ...linhaDeParticipante(event.id, p),
            updated_at: new Date().toISOString(),
          })),
          { onConflict: 'event_id,member_id' }
        );
        if (participantsError) return participantsError.message;
      }

      // Prune ONLY rows this device knew about at its last sync and that are
      // gone from the local snapshot now — a real local removal. Deleting
      // "everything on the server that isn't in my snapshot" (the previous
      // behavior) also wiped rows created server-side that this device hadn't
      // pulled yet: a guest added via the add_guest RPC exists remotely
      // immediately, so any push that raced the follow-up pull deleted the
      // brand-new convidado's participation, leaving an orphan members row
      // (visible in Financeiro, missing from the round — exactly the 19-guest
      // incident of 2026-08-12, hit again on 08-15 with one guest).
      const currentMemberIds = new Set(event.participants.map((p) => p.memberId));
      const knownIds = knownParticipantIdsByEvent?.get(event.id);
      const removedIds = knownIds ? [...knownIds].filter((id) => !currentMemberIds.has(id)) : [];
      if (removedIds.length > 0) {
        const { error: pruneError } = await supabase
          .from('event_participants')
          .delete()
          .eq('event_id', event.id)
          .in('member_id', removedIds);
        if (pruneError) return pruneError.message;
      }
    }
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : 'Falha de conexão ao sincronizar.';
  }
}

/** Apaga o membro no servidor (cascateia pra event_participants pela FK).
 *
 *  Devolve a mensagem de erro em vez de engolir: sumir da tela um membro que o
 *  servidor manteve fazia o pull seguinte ressuscitá-lo SEM as participações
 *  (o push já as tinha podado). Quem chama decide o que mostrar. */
export async function deleteMemberRemote(memberId: string): Promise<string | null> {
  try {
    const { error } = await supabase.from('members').delete().eq('id', memberId);
    return error ? error.message : null;
  } catch (e) {
    return e instanceof Error ? e.message : 'Falha ao excluir o jogador.';
  }
}

/** Resumo barato de "o que mudou" (`sync_mudancas()`, ~400 bytes). null em
 *  qualquer falha — RPC ausente (deploy antigo), offline, resposta estranha —
 *  e null vira releitura completa no chamador. */
export async function pullResumo(): Promise<Resumo | null> {
  try {
    const { data, error } = await supabase.rpc('sync_mudancas');
    if (error || !data || typeof data !== 'object' || typeof (data as { agora?: unknown }).agora !== 'string') {
      return null;
    }
    return data as Resumo;
  } catch {
    return null;
  }
}

/** Busca parcial: relê SÓ as tabelas que o resumo apontou, e devolve um
 *  AppState completo (as fatias novas por cima do estado atual) pronto pro
 *  mesmo caminho de hidratação do pull completo — mesmas guardas, mesmos refs.
 *
 *  null significa "não dá pra fazer parcial com segurança": o chamador cai na
 *  releitura completa. Casos que devolvem null de propósito:
 *  - o CONJUNTO de peladas mudou (o escopo de tudo abaixo muda junto);
 *  - participantes mudaram mas nenhum evento aparece como tocado (não dá pra
 *    saber qual lista reler — só acontece se o carimbo de delete falhar);
 *  - qualquer erro de rede no meio.
 */
export async function pullParcial(
  atual: AppState,
  tabelas: Set<TabelaParcial>,
  desde: string
): Promise<AppState | null> {
  try {
    const peladaIds = atual.peladas.map((p) => p.id);
    if (peladaIds.length === 0) return null;
    const precisaEventos = tabelas.has('events') || tabelas.has('event_participants');

    const [peladasRes, membersRes, eventsRes, mudadosRes] = await Promise.all([
      tabelas.has('peladas')
        ? supabase.from('peladas').select('*').order('created_at', { ascending: false })
        : Promise.resolve(null),
      tabelas.has('members')
        ? supabase.from('members').select('*').in('pelada_id', peladaIds).order('created_at', { ascending: true })
        : Promise.resolve(null),
      // events sempre que participantes mudaram: é o updated_at do evento que
      // carrega o carimbo de "alguém saiu daqui" (ver migration 20260828010000).
      precisaEventos
        ? supabase.from('events').select('*').in('pelada_id', peladaIds).order('created_at', { ascending: true })
        : Promise.resolve(null),
      tabelas.has('event_participants')
        ? supabase.from('event_participants').select('event_id').gt('updated_at', desde)
        : Promise.resolve(null),
    ]);
    if (peladasRes?.error || membersRes?.error || eventsRes?.error || mudadosRes?.error) return null;

    let peladas = atual.peladas;
    if (peladasRes) {
      peladas = ((peladasRes.data ?? []) as PeladaRow[]).map(mapPelada);
      const ids = new Set(peladas.map((p) => p.id));
      if (ids.size !== atual.peladas.length || atual.peladas.some((p) => !ids.has(p.id))) return null;
    }

    let members = atual.members;
    if (membersRes) {
      members = ((membersRes.data ?? []) as MemberRow[]).map(mapMember);
      const userIds = [...new Set(members.map((m) => m.userId).filter((id): id is string => !!id))];
      if (userIds.length > 0) {
        const { data: profileRows, error } = await supabase
          .from('profiles')
          .select('id, apelido, foto_url, foto_carta_url, carta_cosmetico, carta_visual_level, carta_brasao_pelada_id')
          .in('id', userIds);
        if (error) return null;
        applyProfileDisplayData(
          members,
          await assinarFotosDasLinhas((profileRows ?? []) as {
            id: string;
            apelido: string | null;
            foto_url: string | null;
            foto_carta_url: string | null;
            carta_cosmetico: string | null;
            carta_visual_level: number | null;
            carta_brasao_pelada_id: string | null;
          }[])
        );
      }
    }

    let events = atual.events;
    if (eventsRes) {
      const eventRows = (eventsRes.data ?? []) as EventRow[];
      const participantesPorEvento = new Map(atual.events.map((e) => [e.id, e.participants]));
      if (mudadosRes) {
        const tocados = eventosTocados(
          (mudadosRes.data ?? []) as { event_id: string }[],
          eventRows.map((r) => ({ id: r.id, updated_at: r.updated_at })),
          desde
        );
        if (tocados.size === 0) return null;
        const { data: participantRows, error } = await supabase
          .from('event_participants')
          .select('*')
          .in('event_id', [...tocados])
          .order('created_at', { ascending: true });
        if (error) return null;
        // Substituição por inteiro, evento a evento: é isso que faz o delete
        // funcionar — a linha que sumiu simplesmente não volta.
        for (const id of tocados) participantesPorEvento.set(id, []);
        for (const p of (participantRows ?? []) as ParticipantRow[]) {
          participantesPorEvento.get(p.event_id)?.push(mapParticipant(p));
        }
      }
      events = eventRows.map((row) => mapEvent(row, participantesPorEvento.get(row.id) ?? []));
    }

    return { ...atual, activePeladaId: null, peladas, members, events };
  } catch {
    return null;
  }
}
