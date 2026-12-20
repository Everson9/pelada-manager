import type {
  AppState,
  Member,
  MatchEvent,
  MatchEventType,
  Participant,
  Pelada,
  PeladaEvent,
  PlayerStatus,
} from './types';
import { priorityOrder } from '@/src/lib/drawOrder';
import { alternarTranca, aplicarComTrancas, podarFilaMontada, sanearTrancas } from '@/src/lib/nextTeams';

function nowISO(): string {
  return new Date().toISOString();
}

/** Quanto tempo de partida em andamento ainda conta como "chegou junto".
 *  Passado isso, o retardatário entra pelo fim da fila — ver TOGGLE_PRESENTE.
 *
 *  Continua sendo o padrão: é o valor que toda pelada tinha antes de A8 e o
 *  default da coluna `peladas.sorteio_retardatario_minutos`. Quem passa outro
 *  valor manda na action, porque o reducer não enxerga a pelada. */
export const LATE_ARRIVAL_GRACE_SECONDS = 5 * 60;

export type AppAction =
  | {
      type: 'CREATE_PELADA';
      ownerId: string;
      /** The creator also plays in this pelada when supplied by the app. */
      ownerMemberName?: string;
      peladaId?: string;
      eventId?: string;
      ownerMemberId?: string;
      peladaName: string;
      date: string;
      hora: string;
      local: string;
      lat?: number;
      lon?: number;
    }
  | { type: 'SELECT_PELADA'; peladaId: string }
  | { type: 'DELETE_PELADA'; peladaId: string }
  | { type: 'ADD_PARTICIPANTS'; names: string[] }
  | { type: 'ADD_MEMBER_TO_EVENT'; memberId: string }
  | { type: 'SET_PARTICIPANT_STATUS'; memberId: string; status: PlayerStatus; motivo?: string }
  | { type: 'RENAME_MEMBER'; memberId: string; name: string }
  | { type: 'REMOVE_PARTICIPANT'; memberId: string }
  | { type: 'DELETE_MEMBER'; memberId: string }
  | { type: 'RENAME_PELADA'; name: string }
  | {
      type: 'UPDATE_PELADA_DEFAULTS';
      defaultHora?: string;
      defaultHoraFim?: string;
      defaultLocal?: string;
      defaultCapacidade?: number;
      mensalistaMode?: boolean;
      mensalistaLimit?: number;
      diaristaLimit?: number;
      mensalistaLimitEnabled?: boolean;
      goleiroMode?: boolean;
      goleiroLimit?: number;
      modoTimes?: 'sorteio' | 'fechados';
      goleiroFixo?: boolean;
      conviteLimitPorMembro?: number;
      autoAberturaEnabled?: boolean;
      autoAberturaDiaSemana?: number;
      autoAberturaHora?: string;
      autoEncerramentoEnabled?: boolean;
      mercadoVotingWindowHours?: number;
      sorteioMensalistaPrioridade?: boolean;
      sorteioMensalistaCutoffHora?: string;
      defaultTeamSize?: number;
      sorteioOrdemChegadaEnabled?: boolean;
      sorteioRetardatarioEnabled?: boolean;
      sorteioRetardatarioMinutos?: number;
      sorteioClassificacaoEnabled?: boolean;
      estrelasVisiveisParaTodos?: boolean;
      financeiroTransparente?: boolean;
      contestarStatsEnabled?: boolean;
    }
  // Goleiro-conta-no-sorteio toggled live, mid-round — a real partial
  // update (unlike UPDATE_PELADA_DEFAULTS, which replaces every field and
  // would wipe hora/local/etc if fired with only this one set).
  | { type: 'SET_GOLEIRO_MODE_LIVE'; enabled: boolean }
  | {
      type: 'UPDATE_EVENT';
      date: string;
      hora: string;
      local: string;
      lat?: number;
      lon?: number;
    }
  // Encerramento automático prompt (matchday.tsx): "+15min" pushes hora_fim
  // back instead of letting the grace period archive a round still rolling.
  | { type: 'EXTEND_HORA_FIM'; minutes: number }
  // Diretoria "abre a pelada" for the week: sets date/local/valor/capacidade and
  // (optionally) the payment-priority cutoff. Updates the current non-finalizada
  // event in place, or — if the last round was already finalizada — creates a
  // fresh archivable event for the new week.
  | {
      type: 'OPEN_PELADA';
      date: string;
      hora: string;
      horaFim?: string;
      local: string;
      lat?: number;
      lon?: number;
      capacidade?: number;
      capacidadeGoleiros?: number;
      cortePagamento?: string;
    }
  | { type: 'CANCEL_OPEN_PELADA' }
  | { type: 'START_MATCH_DAY' }
  | { type: 'UNDO_START_MATCH_DAY' }
  // `retardatario` carrega a regra da PELADA porque o reducer não enxerga a
  // pelada, só o estado da rodada (A8). Ausente = o padrão de sempre: ligada,
  // `LATE_ARRIVAL_GRACE_SECONDS`.
  | {
      type: 'TOGGLE_PRESENTE';
      memberId: string;
      retardatario?: { enabled: boolean; graceSeconds: number };
    }
  // Full new arrival order for whoever's presente right now (drag-to-reorder
  // in the check-in list) — stamps sequential chegadaOrdem 0..n-1.
  | { type: 'REORDER_CHEGADA'; orderedMemberIds: string[] }
  | { type: 'TOGGLE_FORA_DA_ROTACAO'; memberId: string }
  | { type: 'SET_TEAM_SIZE'; teamSize: number }
  // Keeps the already-marked round's own capacity in step with the pelada's
  // "Capacidade (vagas)" setting — they're separate columns (events.capacidade
  // is frozen at marking time so a later default change can't retroactively
  // resize a round nobody asked to resize), which read as a bug when someone
  // edits the setting mid-round and the list keeps the old number.
  | { type: 'SET_EVENT_CAPACIDADE'; capacidade?: number }
  /** Quantos times a organização prévia está montando — persistido na rodada
   *  para não sumir ao trocar de aba/recarregar/abrir noutro aparelho. */
  | { type: 'SET_PRE_ORGANIZED_TEAM_COUNT'; count: number }
  // orderedMemberIds: eligible pool (presente, not currently on a team), pre-sorted by
  // the caller (fewest games-played first, random tiebreak within a games-played group).
  // Fills ONLY the empty team slot(s) — a full team is left untouched.
  | {
      type: 'DRAW_TEAMS';
      orderedMemberIds: string[];
      /** Quem está marcado como goleiro — usado só para repartir os LADOS
       *  (GSF-03), nunca para decidir quem entra. A seleção sai inteira de
       *  `orderedMemberIds`, que já vem de uma fila única. */
      goalkeeperMemberIds?: string[];
    }
  | { type: 'START_MATCH'; durationSeconds: number }
  | { type: 'PAUSE_MATCH' }
  | { type: 'RESUME_MATCH' }
  | { type: 'END_MATCH_TIME' }
  | { type: 'ADD_MATCH_TIME'; seconds: number }
  | { type: 'LOG_MATCH_EVENT'; memberId: string; eventType: MatchEventType }
  | {
      type: 'RECORD_RESULT';
      winnerTeamId: 'A' | 'B';
      /** PTE-04 — quem está marcado goleiro, para o time que a fila editada
       *  faz entrar já começar com alguém no gol. */
      goalkeeperMemberIds?: string[];
    }
  /** PTE-04 — a fila de próximos times montada à mão. `null` devolve a fila ao
   *  motor (PTE-05). */
  | { type: 'SET_PROXIMOS_TIMES'; teams: string[][] | null }
  /** PTE-07 — tranca/destranca um time da fila pelo elenco dele. Trancado,
   *  o bloco não recebe nem perde ninguém: nem por lote, nem pelo "voltar pra
   *  sugestão". Destrancar é o mesmo gesto. */
  | { type: 'ALTERNAR_TRANCA_PROXIMO_TIME'; membros: string[] }
  // Empate — neither team "wins", both go back to the queue for a full
  // redraw instead of RECORD_RESULT's one-side-rotates-out.
  | { type: 'RECORD_TIE' }
  // Mid-match substitution — outMemberId leaves their team (injury, etc);
  // inMemberId (if given, from the waiting queue) takes their spot and
  // gamesPlayed counts for them too. markForaDaRotacao excludes the outgoing
  // player from future sorteios this round instead of sending them back to
  // the queue — for a real injury, not a tactical rest.
  | { type: 'SUBSTITUTE_PARTICIPANT'; outMemberId: string; inMemberId?: string; markForaDaRotacao: boolean }
  // Manual pick into an empty team slot, bypassing the sorteio priority
  // entirely (e.g. the person who'd be next doesn't want to play). Doesn't
  // touch gamesPlayed/stats for anyone — same as a real draw pick, just
  // chosen by hand instead of randomly. No-op if the team already has a
  // full roster (caller should only offer this while a slot is empty).
  | { type: 'ASSIGN_PARTICIPANT_TO_TEAM'; memberId: string; teamId: 'A' | 'B' }
  // Põe alguém numa vaga aberta de um time, VENHA ELE DE ONDE VIER — da fila
  // ou do outro time em quadra. O `ASSIGN_PARTICIPANT_TO_TEAM` só aceita quem
  // está sem time, e por isso não servia para a vaga do gol: desde 29/08 ela
  // fica aberta quando não há goleiro, e quem tapa o buraco muitas vezes é
  // alguém que já está jogando do outro lado.
  //
  // `asGoalkeeper` carimba a pessoa como goleiro do time de destino — é o que
  // diferencia "preencher a vaga do gol" de "completar o time".
  | { type: 'MOVE_PARTICIPANT_TO_TEAM'; memberId: string; teamId: 'A' | 'B'; asGoalkeeper?: boolean }
  // Commits an edited "próximo time (prévia)" straight to a team — the whole
  // list at once, hand-picked (swapped names in the preview card), instead
  // of one person at a time via ASSIGN_PARTICIPANT_TO_TEAM. Silently skips
  // any memberId that's no longer valid (not presente, already on a team) —
  // the caller built the list from live preview data so this should be rare,
  // not worth failing the whole commit over.
  | {
      type: 'ASSIGN_TEAM_MANUAL';
      teamId: 'A' | 'B';
      memberIds: string[];
      eligibility?: 'presente' | 'confirmado';
      /** Quem, dentre `memberIds`, ocupa a vaga do gol. Sem isto o reducer cai
       *  na heurística antiga ("o último da lista"), que só acertava quando o
       *  lote era o time inteiro. */
      goalkeeperMemberId?: string;
    }
  // Pre-organized "times fixos" (ahead of match day, not the live A/B pitch
  // slots): tags/untags which numbered group a still-unassigned confirmado
  // belongs to. groupLabel=null removes the tag (back to plain "aguardando").
  | { type: 'SET_PARTICIPANT_GROUP'; memberId: string; groupLabel: number | null }
  // Moves every member of one group onto A/B in one shot (same slots
  // ASSIGN_TEAM_MANUAL fills) and clears their groupLabel — used both to
  // seed the pitch from the first two groups and to bring in the next
  // fixed group after a match ends.
  // goalkeeperMemberIds: who's tagged goleiro (lives outside AppState, so the
  // caller passes it). When given, the group's keeper slot is filled by the
  // first keeper to have checked in and still be free — arrival order, which
  // is how the rodízio actually works at the field.
  // borrowedMemberIds: gente de OUTRO grupo puxada pra completar este time
  // quando ele não fecha sozinho (times fechados, TF-04). Eles passam a
  // pertencer ao grupo de destino — o empréstimo é definitivo (TF-05), e é
  // isso que faz o buraco girar pela fila em vez de ficar preso num time só.
  | { type: 'APPLY_GROUP_TO_TEAM'; groupLabel: number; teamId: 'A' | 'B'; goalkeeperMemberIds?: string[]; borrowedMemberIds?: string[] }
  // Times fechados (TF-13): o dono reordena a fila de times na mão. A fila é
  // DERIVADA de `queuePosition` (menor valor do grupo), então reordenar é
  // reescrever esses números na sequência pedida — não existe campo de ordem
  // pra editar, e criar um seria um segundo lugar guardando a mesma verdade.
  // Cobre os dois momentos com um ramo só: antes da 1ª partida a ordem vinha
  // do `groupLabel`, e a partir daqui passa a ser explícita.
  | { type: 'REORDER_TEAM_QUEUE'; orderedGroupLabels: number[] }
  // Clears a just-drawn team back to the eligible pool (queuePosition null,
  // not back-of-queue) so it can be redrawn — dono caught a mistake before
  // the match started. No-op once a match is running (roster is locked).
  | { type: 'UNDO_DRAW'; teamId: 'A' | 'B' }
  | { type: 'SWAP_PARTICIPANTS'; memberIdA: string; memberIdB: string }
  | { type: 'RESET_GAMES_PLAYED' }
  | { type: 'FINISH_PELADA' }
  | { type: 'HYDRATE'; state: AppState };

function uuid(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

/** A que time o lance pertence.
 *
 *  Usa o time congelado no próprio lance; só cai pro time atual do jogador
 *  quando o lance é anterior a essa mudança (partidas já gravadas). Sem isso o
 *  placar mudava sozinho ao substituir alguém — e o resultado ia errado pro
 *  histórico, que é irrecuperável. */
export function teamOfMatchEvent(
  matchEvent: MatchEvent,
  participants: Participant[]
): 'A' | 'B' | null | undefined {
  if (matchEvent.teamId !== undefined) return matchEvent.teamId;
  return participants.find((p) => p.memberId === matchEvent.memberId)?.teamId;
}

export const initialAppState: AppState = {
  peladas: [],
  activePeladaId: null,
  members: [],
  events: [],
  history: [],
  voteAverages: [],
  vetoCounts: [],
  voteProgress: [],
  voteCompletions: [],
  subscriptions: [],
  trialsUsados: [],
};

/** Merges names into the pelada's members pool, deduping case-insensitively within that pelada; returns { members, resolvedIds }. */
function resolveMembers(
  members: Member[],
  peladaId: string,
  names: string[]
): { members: Member[]; resolvedIds: string[] } {
  const scoped = members.filter((m) => m.peladaId === peladaId);
  const byLower = new Map(scoped.map((m) => [m.name.trim().toLowerCase(), m]));
  const merged = [...members];
  const resolvedIds: string[] = [];
  for (const rawName of names) {
    const name = rawName.trim();
    const key = name.toLowerCase();
    let member = byLower.get(key);
    if (!member) {
      member = { id: uuid(), peladaId, name };
      byLower.set(key, member);
      merged.push(member);
    }
    resolvedIds.push(member.id);
  }
  return { members: merged, resolvedIds };
}

/** The pelada's current round: the latest non-finalizada event (array order —
 *  callers append new events at the end, and sync.ts pulls in chronological
 *  order — so the last match is the most recent). Undefined once the last
 *  round was finalizada and no new one has been opened yet. */
function getActiveEventForPelada(state: AppState, peladaId: string): PeladaEvent | undefined {
  const candidates = state.events.filter((e) => e.peladaId === peladaId && e.status !== 'finalizada');
  return candidates[candidates.length - 1];
}

function getActiveEvent(state: AppState): PeladaEvent | undefined {
  if (!state.activePeladaId) return undefined;
  return getActiveEventForPelada(state, state.activePeladaId);
}

function replaceEvent(state: AppState, updated: PeladaEvent): AppState {
  return {
    ...state,
    events: state.events.map((e) => (e.id === updated.id ? updated : e)),
  };
}

export function appStateReducer(state: AppState, action: AppAction): AppState {
  switch (action.type) {
    case 'HYDRATE':
      return action.state;

    case 'CREATE_PELADA': {
      const pelada: Pelada = {
        id: action.peladaId ?? uuid(),
        name: action.peladaName,
        ownerId: action.ownerId,
      };
      const event: PeladaEvent = {
        id: action.eventId ?? uuid(),
        peladaId: pelada.id,
        date: action.date,
        hora: action.hora,
        local: action.local,
        lat: action.lat,
        lon: action.lon,
        started: false,
        status: 'rascunho',
        participants: [],
      };
      return {
        ...state,
        peladas: [...state.peladas, pelada],
        members: action.ownerMemberName
          ? [
              ...state.members,
              {
                id: action.ownerMemberId ?? uuid(),
                peladaId: pelada.id,
                name: action.ownerMemberName,
                userId: action.ownerId,
              },
            ]
          : state.members,
        events: [...state.events, event],
        activePeladaId: pelada.id,
      };
    }

    case 'SELECT_PELADA': {
      if (!state.peladas.some((p) => p.id === action.peladaId)) return state;
      return { ...state, activePeladaId: action.peladaId };
    }

    case 'DELETE_PELADA': {
      const removedHistoryIds = new Set(
        state.history.filter((h) => h.peladaId === action.peladaId).map((h) => h.id)
      );
      return {
        ...state,
        peladas: state.peladas.filter((p) => p.id !== action.peladaId),
        members: state.members.filter((m) => m.peladaId !== action.peladaId),
        events: state.events.filter((e) => e.peladaId !== action.peladaId),
        history: state.history.filter((h) => h.peladaId !== action.peladaId),
        voteAverages: state.voteAverages.filter((v) => !removedHistoryIds.has(v.historyId)),
        activePeladaId: state.activePeladaId === action.peladaId ? null : state.activePeladaId,
      };
    }

    case 'ADD_PARTICIPANTS': {
      const event = getActiveEvent(state);
      if (!event) return state;
      const { members, resolvedIds } = resolveMembers(state.members, event.peladaId, action.names);
      const existingMemberIds = new Set(event.participants.map((p) => p.memberId));
      const newParticipants: Participant[] = [...new Set(resolvedIds)]
        .filter((id) => !existingMemberIds.has(id))
        .map((memberId) => ({
          memberId,
          status: 'confirmou',
          presente: false,
          pinned: false,
          teamId: null,
          queuePosition: null,
        }));
      return replaceEvent(
        { ...state, members },
        { ...event, participants: [...event.participants, ...newParticipants] }
      );
    }

    case 'ADD_MEMBER_TO_EVENT': {
      const event = getActiveEvent(state);
      if (!event) return state;
      if (event.participants.some((p) => p.memberId === action.memberId)) return state;
      const newParticipant: Participant = {
        memberId: action.memberId,
        status: 'confirmou',
        presente: false,
        pinned: false,
        teamId: null,
        queuePosition: null,
      };
      return replaceEvent(state, {
        ...event,
        participants: [...event.participants, newParticipant],
      });
    }

    case 'SET_PARTICIPANT_STATUS': {
      const event = getActiveEvent(state);
      if (!event) return state;
      const existing = event.participants.find((p) => p.memberId === action.memberId);
      if (!existing) {
        const timestamp = nowISO();
        return replaceEvent(state, {
          ...event,
          participants: [
            ...event.participants,
            {
              memberId: action.memberId,
              status: action.status,
              presente: false,
              pinned: false,
              teamId: null,
              queuePosition: null,
              confirmouEm: action.status === 'desistiu' ? undefined : timestamp,
              // "Confirmado" only marks presence now — no longer an implicit
              // payment record. Paying is a separate, explicit "dar baixa" in
              // Financeiro (togglePayment/toggleDiaristaPayment), so a
              // confirmed diarista shows up there as owing until the
              // organizer actually marks them paid.
              saidaMotivo: action.status === 'desistiu' ? action.motivo : undefined,
            },
          ],
        });
      }
      return replaceEvent(state, {
        ...event,
        participants: event.participants.map((p) =>
          p.memberId === action.memberId
            ? {
                ...p,
                status: action.status,
                saidaMotivo: action.status === 'desistiu' ? action.motivo : undefined,
                confirmouEm:
                  action.status === 'confirmou' || action.status === 'confirmado'
                    ? p.confirmouEm ?? nowISO()
                    : p.confirmouEm,
                // pagouEm no longer set here — "Confirmado" is presence only,
                // payment is a separate explicit action (see comment above).
              }
            : p
        ),
      });
    }

    case 'RENAME_MEMBER': {
      const name = action.name.trim();
      if (!name) return state;
      return {
        ...state,
        members: state.members.map((m) => (m.id === action.memberId ? { ...m, name } : m)),
      };
    }

    case 'REMOVE_PARTICIPANT': {
      const event = getActiveEvent(state);
      if (!event) return state;
      return replaceEvent(state, {
        ...event,
        participants: event.participants.filter((p) => p.memberId !== action.memberId),
      });
    }

    case 'DELETE_MEMBER': {
      return {
        ...state,
        members: state.members.filter((m) => m.id !== action.memberId),
        // Só recria o evento em que o membro realmente estava.
        //
        // Reconstruir TODOS (`map` com spread em cada um) marcava como "suja"
        // até rodada finalizada e evento em que ele nunca entrou — e a camada
        // de sync detecta sujeira por identidade de referência. O push seguinte
        // então reenviava e RECONCILIAVA os participantes de todas as rodadas a
        // partir do retrato possivelmente velho deste aparelho. É exatamente o
        // caminho do incidente dos 19 convidados apagados (08-12).
        events: state.events.map((e) =>
          e.participants.some((p) => p.memberId === action.memberId)
            ? { ...e, participants: e.participants.filter((p) => p.memberId !== action.memberId) }
            : e
        ),
      };
    }

    case 'RENAME_PELADA': {
      const name = action.name.trim();
      if (!name || !state.activePeladaId) return state;
      return {
        ...state,
        peladas: state.peladas.map((p) =>
          p.id === state.activePeladaId ? { ...p, name } : p
        ),
      };
    }

    case 'UPDATE_PELADA_DEFAULTS': {
      if (!state.activePeladaId) return state;
      // Mensalista/diarista pool fields feed live confirmation math for a
      // round that's already marked (orderConfirmedWithTiers reads them
      // straight off the pelada) — AppStateContext's updatePeladaDefaults
      // already resolves these to the CURRENT value (ignoring the action's)
      // when a round is open, so this is just mirroring that here instead
      // of re-deriving it. Everything else applies unconditionally: it only
      // affects the next round or a not-yet-happened action, so there's no
      // reason to drop the whole dispatch like this case used to.
      return {
        ...state,
        peladas: state.peladas.map((p) =>
          p.id === state.activePeladaId
            ? {
                ...p,
                defaultHora: action.defaultHora,
                defaultHoraFim: action.defaultHoraFim,
                defaultLocal: action.defaultLocal,
                defaultCapacidade: action.defaultCapacidade,
                mensalistaMode: action.mensalistaMode,
                mensalistaLimit: action.mensalistaLimit,
                diaristaLimit: action.diaristaLimit,
                mensalistaLimitEnabled: action.mensalistaLimitEnabled,
                modoTimes: action.modoTimes,
                goleiroMode: action.goleiroMode,
                goleiroLimit: action.goleiroLimit,
                goleiroFixo: action.goleiroFixo,
                conviteLimitPorMembro: action.conviteLimitPorMembro,
                autoAberturaEnabled: action.autoAberturaEnabled,
                autoAberturaDiaSemana: action.autoAberturaDiaSemana,
                autoAberturaHora: action.autoAberturaHora,
                autoEncerramentoEnabled: action.autoEncerramentoEnabled,
                mercadoVotingWindowHours: action.mercadoVotingWindowHours,
                sorteioMensalistaPrioridade: action.sorteioMensalistaPrioridade,
                sorteioMensalistaCutoffHora: action.sorteioMensalistaCutoffHora,
                defaultTeamSize: action.defaultTeamSize,
                sorteioOrdemChegadaEnabled: action.sorteioOrdemChegadaEnabled,
                sorteioRetardatarioEnabled: action.sorteioRetardatarioEnabled,
                sorteioRetardatarioMinutos: action.sorteioRetardatarioMinutos,
                sorteioClassificacaoEnabled: action.sorteioClassificacaoEnabled,
                estrelasVisiveisParaTodos: action.estrelasVisiveisParaTodos,
                financeiroTransparente: action.financeiroTransparente,
                contestarStatsEnabled: action.contestarStatsEnabled,
              }
            : p
        ),
      };
    }

    case 'SET_GOLEIRO_MODE_LIVE': {
      if (!state.activePeladaId) return state;
      return {
        ...state,
        peladas: state.peladas.map((p) =>
          p.id === state.activePeladaId ? { ...p, goleiroMode: action.enabled } : p
        ),
      };
    }

    case 'UPDATE_EVENT': {
      const event = getActiveEvent(state);
      if (!event) return state;
      return replaceEvent(state, {
        ...event,
        date: action.date,
        hora: action.hora,
        local: action.local,
        lat: action.lat,
        lon: action.lon,
      });
    }

    case 'EXTEND_HORA_FIM': {
      const event = getActiveEvent(state);
      if (!event || !event.horaFim) return state;
      const [h, m] = event.horaFim.split(':').map(Number);
      const total = (h * 60 + m + action.minutes + 24 * 60) % (24 * 60);
      const horaFim = `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
      return replaceEvent(state, { ...event, horaFim });
    }

    case 'OPEN_PELADA': {
      if (!state.activePeladaId) return state;
      const current = getActiveEvent(state);
      const fields = {
        date: action.date,
        hora: action.hora,
        horaFim: action.horaFim,
        local: action.local,
        lat: action.lat,
        lon: action.lon,
        capacidade: action.capacidade,
        capacidadeGoleiros: action.capacidadeGoleiros,
        cortePagamento: action.cortePagamento,
        abertaEm: nowISO(),
        status: 'aberta' as const,
      };
      // Whatever the dono/diretoria just marked becomes the new persistent
      // default (everything except date, which changes every round on
      // purpose) — otherwise a brand-new event after "Finalizar Pelada"
      // starts blank and "Marcar pelada" looks like it reset every field.
      const peladas = state.peladas.map((p) =>
        p.id === state.activePeladaId
          ? {
              ...p,
              defaultHora: action.hora,
              defaultHoraFim: action.horaFim,
              defaultLocal: action.local,
              defaultCapacidade: action.capacidade,
              defaultCapacidadeGoleiros: action.capacidadeGoleiros,
            }
          : p
      );
      if (current) {
        // Round already exists (rascunho or already aberta) — update in place,
        // no new event/history entry.
        return { ...replaceEvent(state, { ...current, ...fields }), peladas };
      }
      // Last round was finalizada (or none ever existed) — a fresh archivable
      // event for the new week.
      const event: PeladaEvent = {
        id: uuid(),
        peladaId: state.activePeladaId,
        started: false,
        participants: [],
        ...fields,
      };
      return { ...state, events: [...state.events, event], peladas };
    }

    case 'CANCEL_OPEN_PELADA': {
      const event = getActiveEvent(state);
      if (!event || event.started) return state;
      // Keep the event as the next-round draft, but clear the active schedule
      // and every RSVP so the pelada is visibly unmarked again.
      return replaceEvent(state, {
        ...event,
        started: false,
        status: 'rascunho',
        abertaEm: undefined,
        capacidade: undefined,
        cortePagamento: undefined,
        participants: [],
        teamSize: undefined,
        match: null,
        matchDayStartedAt: undefined,
        matchesPlayed: undefined,
      });
    }

    case 'START_MATCH_DAY': {
      const event = getActiveEvent(state);
      if (!event) return state;
      return replaceEvent(state, {
        ...event,
        started: true,
        status: 'em_jogo',
        matchDayStartedAt: event.matchDayStartedAt ?? nowISO(),
      });
    }

    case 'UNDO_START_MATCH_DAY': {
      const event = getActiveEvent(state);
      if (!event) return state;
      // "Desfazer início" must wipe every match-day artifact, not just flip
      // the status flag — otherwise presence, teams, and stats from the
      // undone day-of-game stuck around looking like it had actually
      // happened. Confirmation-flow data (status/confirmouEm/pagouEm/
      // foraDaRotacao/saidaMotivo) is untouched — only what the day-of-game
      // screen itself produced gets reset.
      return replaceEvent(state, {
        ...event,
        started: false,
        status: 'aberta',
        // teamSize is NO LONGER cleared: it used to be set only during the
        // sorteio, so wiping it was "undo the match day". It's now also the
        // planning value the organizer sets in the "Times" tab before the
        // round, so clearing it threw away work that has nothing to do with
        // the match day — desfazer deve voltar ao estado anterior, não apagar
        // o planejamento. Same reasoning keeps preOrganizedTeamCount and the
        // participants' groupLabel (not touched in the map below).
        matchDayStartedAt: undefined,
        matchesPlayed: undefined,
        match: null,
        matchHistory: undefined,
        participants: event.participants.map((p) => ({
          ...p,
          presente: false,
          chegouEm: undefined,
          pinned: false,
          teamId: null,
          queuePosition: null,
          gamesPlayed: undefined,
          golsDia: undefined,
          assistenciasDia: undefined,
          faltasDia: undefined,
          desarmesDia: undefined,
          defesasDificeisDia: undefined,
          // Escritos por RECORD_RESULT/RECORD_TIE; sem zerar, um dia refeito
          // somava V/E/D do dia desfeito no histórico e no Tribunal.
          vitoriasDia: undefined,
          empatesDia: undefined,
          derrotasDia: undefined,
          defesasDia: undefined,
          driblesDia: undefined,
        })),
      });
    }

    case 'TOGGLE_PRESENTE': {
      const event = getActiveEvent(state);
      if (!event) return state;
      const maxQueuePosition = Math.max(
        -1,
        ...event.participants.map((p) => p.queuePosition ?? -1)
      );
      // Onde entra quem chega com a pelada já rolando (decisão do dono,
      // 2026-08-22, durante o UAT).
      //
      // "Nunca entrou em quadra" é a prioridade máxima da fila — quem esperou
      // a noite toda sem jogar entra antes de quem já jogou. Um retardatário
      // nasce nesse estado, então sem corte ele furaria todo mundo: chegou
      // 21:30, entra na próxima.
      //
      // O corte é o mesmo espírito do TF-10 dos times fechados
      // (`teamQueue.ts`): não é relógio puro, é o estado da rodada. Ele mantém
      // a prioridade enquanto a rodada ainda não engrenou, e vai pro FIM da
      // fila quando:
      //   - a partida em andamento já passou de 5 min (o próximo time já está
      //     sendo montado), ou
      //   - a primeira partida já foi jogada e ele chegou no intervalo.
      // Antes disso — pelada começando, primeira bola rolando há pouco — ele é
      // tratado como quem estava lá desde o início, que é o caso do cara que
      // chegou atrasado por cinco minutos.
      const partida = event.match;
      const elapsedSeconds =
        partida?.status === 'running'
          ? Math.max(0, Math.floor((Date.now() - partida.startedAt) / 1000))
          : partida?.status === 'paused'
            ? Math.max(0, partida.durationSeconds - (partida.pausedRemainingSeconds ?? 0))
            : null;
      // Com bola rolando, quem manda é o relógio DESTA partida — é a regra
      // que o dono deu ("se a partida que tiver rolando passar de 5 min, ele
      // perde a prioridade, porque o próximo time já está sendo montado").
      // Só quando não há partida em curso o critério passa a ser o estado da
      // rodada: no intervalo, com pelo menos uma partida jogada, o próximo
      // time já está se formando e o chegante espera a vez.
      //
      // A primeira versão disto somava as duas condições com OU, e o
      // `matchesPlayed > 0` matava a janela de 5 min em toda partida depois da
      // primeira — quem chegasse aos 2 min do terceiro jogo já caía no fim da
      // fila. Pego em campo no UAT.
      //
      // A8: a janela virou ajuste da pelada. Desligada, a regra inteira sai de
      // cena — o retardatário volta a ser tratado como quem estava lá desde o
      // início, que é o comportamento de quem não quer corte nenhum.
      const graceSeconds = action.retardatario?.graceSeconds ?? LATE_ARRIVAL_GRACE_SECONDS;
      const regraLigada = action.retardatario?.enabled ?? true;
      const rodadaEngrenou =
        !regraLigada
          ? false
          : elapsedSeconds != null
            ? elapsedSeconds >= graceSeconds
            : (event.matchesPlayed ?? 0) > 0;
      return replaceEvent(state, {
        ...event,
        participants: event.participants.map((p) => {
          if (p.memberId !== action.memberId) return p;
          const nowPresente = !p.presente;
          const chegouEm = nowPresente ? nowISO() : undefined;
          // Un-checking (or re-checking-in later) drops any manual drag-reorder
          // index from the last time they were presente — otherwise a stale
          // chegadaOrdem would keep outranking chegouEm on their next arrival.
          const chegadaOrdem = undefined;
          // Chegou com a rodada já engrenada: entra pelo fim da fila.
          if (nowPresente && rodadaEngrenou && p.teamId == null && p.queuePosition == null) {
            return { ...p, presente: nowPresente, chegouEm, chegadaOrdem, queuePosition: maxQueuePosition + 1 };
          }
          return { ...p, presente: nowPresente, chegouEm, chegadaOrdem };
        }),
      });
    }

    case 'REORDER_CHEGADA': {
      const event = getActiveEvent(state);
      if (!event) return state;
      const orderIndex = new Map(action.orderedMemberIds.map((id, i) => [id, i]));
      return replaceEvent(state, {
        ...event,
        participants: event.participants.map((p) =>
          orderIndex.has(p.memberId) ? { ...p, chegadaOrdem: orderIndex.get(p.memberId) } : p
        ),
      });
    }

    case 'TOGGLE_FORA_DA_ROTACAO': {
      const event = getActiveEvent(state);
      if (!event) return state;
      // Only flips the flag — doesn't touch status/presente/teamId/gamesPlayed.
      // If the player is mid-match (teamId set), they stay on court; the flag
      // only excludes them from the NEXT sorteio's eligible pool.
      return replaceEvent(state, {
        ...event,
        participants: event.participants.map((p) =>
          p.memberId === action.memberId ? { ...p, foraDaRotacao: !p.foraDaRotacao } : p
        ),
      });
    }

    case 'SET_TEAM_SIZE': {
      const event = getActiveEvent(state);
      if (!event || action.teamSize < 1) return state;
      return replaceEvent(state, { ...event, teamSize: action.teamSize });
    }

    case 'SET_PRE_ORGANIZED_TEAM_COUNT': {
      const event = getActiveEvent(state);
      if (!event || action.count < 2) return state;
      return replaceEvent(state, { ...event, preOrganizedTeamCount: action.count });
    }

    case 'SET_EVENT_CAPACIDADE': {
      const event = getActiveEvent(state);
      if (!event) return state;
      // Only the number of slots changes. Participants, confirmations,
      // payments and everything else on the round are left exactly as they
      // are — who ends up "dentro" vs "espera" is derived from this at render
      // time (orderConfirmed), never stored, so nothing is lost either way.
      return replaceEvent(state, { ...event, capacidade: action.capacidade });
    }

    case 'SET_PROXIMOS_TIMES': {
      const event = getActiveEvent(state);
      if (!event) return state;
      // PTE-06 — só o campo da fila muda. Nenhum `queuePosition`, nenhum
      // `teamId`: montar o próximo time é declarar intenção sobre o futuro, e
      // não pode reescrever quanto alguém já esperou. Toda a família de
      // defeitos SEP nasceu de escalação escrevendo na fila de espera.
      // PTE-07 — a tranca é aplicada AQUI, e não só na tela. Trava que mora
      // no cliente vaza pelo primeiro diálogo novo que alguém escreve (foi
      // assim com a trava de escalação em 30/08): quem está num time trancado
      // sai do que a tela mandou, e o bloco trancado volta pra posição dele.
      const comTrancas =
        action.teams == null
          ? aplicarComTrancas(event.proximosTimes, [], event.proximosTimesTrancados)
          : aplicarComTrancas(event.proximosTimes, action.teams, event.proximosTimesTrancados);
      const fila = comTrancas.length > 0 ? comTrancas : null;
      return replaceEvent(state, {
        ...event,
        proximosTimes: fila,
        proximosTimesTrancados: sanearTrancas(fila, event.proximosTimesTrancados),
      });
    }

    case 'ALTERNAR_TRANCA_PROXIMO_TIME': {
      const event = getActiveEvent(state);
      if (!event) return state;
      // Só se tranca o que está SALVO na fila. Trancar um bloco que ainda é
      // sugestão do motor seria congelar uma proposta que ninguém escolheu —
      // e ela mudaria de elenco no apito seguinte, com a tranca junto.
      const naFila = new Set((event.proximosTimes ?? []).flat());
      const membros = action.membros.filter((id) => naFila.has(id));
      if (membros.length === 0) return state;
      return replaceEvent(state, {
        ...event,
        proximosTimesTrancados: sanearTrancas(
          event.proximosTimes,
          alternarTranca(event.proximosTimesTrancados, membros)
        ),
      });
    }

    case 'DRAW_TEAMS': {
      const event = getActiveEvent(state);
      if (!event || !event.teamSize) return state;
      const teamSize = event.teamSize;

      // Capacity, not just empty/full — a team can already be partially
      // filled by a manual pick (ASSIGN_PARTICIPANT_TO_TEAM) before "Sortear"
      // runs for the rest. Only draws however many MORE each team needs.
      const teamACount = event.participants.filter((p) => p.teamId === 'A').length;
      const teamBCount = event.participants.filter((p) => p.teamId === 'B').length;
      const teamAHasGoalkeeper = event.participants.some((p) => p.teamId === 'A' && p.pinned);
      const teamBHasGoalkeeper = event.participants.some((p) => p.teamId === 'B' && p.pinned);
      const slots: { teamId: 'A' | 'B'; capacity: number; needsGoalkeeper: boolean }[] = [];
      if (teamACount < teamSize) slots.push({ teamId: 'A', capacity: teamSize - teamACount, needsGoalkeeper: !teamAHasGoalkeeper });
      if (teamBCount < teamSize) slots.push({ teamId: 'B', capacity: teamSize - teamBCount, needsGoalkeeper: !teamBHasGoalkeeper });
      if (slots.length === 0) return state; // both teams already full — nothing to draw

      // GSF-01/GSF-02 — uma fila só. `orderedMemberIds` já traz goleiros e
      // linha misturados, na mesma ordem de prioridade, e cada time consome
      // `capacity` vagas cheias. Não existe mais vaga reservada esperando uma
      // fila de goleiros: era ela que deixava os dois times permanentemente
      // incompletos quando `goleiro_limit` era 0, sem erro nenhum na tela.
      // GSF-01/GSF-02 — uma fila só. `orderedMemberIds` já traz goleiros e
      // linha misturados, na mesma ordem de prioridade, e cada time consome
      // `capacity` vagas cheias. Não existe mais limite de goleiros nem uma
      // fila paralela: era ela que deixava os dois times permanentemente
      // incompletos quando `goleiro_limit` era 0, sem erro nenhum na tela.
      const pool = [...action.orderedMemberIds];
      const isGoalkeeper = new Set(action.goalkeeperMemberIds ?? []);

      // GSF-03 (reescrito em campo, 26/08) — a vaga do gol é DO GOLEIRO, e ela
      // é resolvida ANTES de fatiar os times.
      //
      // A primeira versão dizia que ser goleiro não podia influenciar quem
      // entra, só de que lado a pessoa cai. O campo mostrou o custo: numa
      // rodada com três goleiros, o sorteio alcançou um só, os outros dois
      // ficaram sentados, e um time entrou com jogador de linha no gol. A
      // segunda versão puxava goleiro do pool só quando o bloco não tinha
      // nenhum — e aí dois goleiros que caíssem no mesmo bloco continuavam
      // juntos, deixando o outro time sem.
      //
      // Resolvendo antes do fatiamento, os dois problemas somem de uma vez:
      // cada time que precisa de gol reserva o goleiro livre de maior
      // prioridade, e nunca dois no mesmo lado. É furar a fila, sim, e é
      // deliberado — o goleiro não toma uma vaga qualquer, toma a vaga dele.
      // As outras `capacity - 1` vagas seguem a fila comum, sem privilégio.
      const goleiroDoSlot = new Map<'A' | 'B', string>();
      for (const slot of slots) {
        if (!slot.needsGoalkeeper) continue;
        const i = pool.findIndex((id) => isGoalkeeper.has(id));
        if (i === -1) break; // acabaram os goleiros — o resto cai no fallback
        goleiroDoSlot.set(slot.teamId, pool.splice(i, 1)[0]);
      }

      // A vaga do gol existe quando a pelada TEM goleiro — modo ligado e alguém
      // marcado. Sem isso não há vaga nenhuma a guardar, e o time é todo de
      // linha como sempre foi.
      const peladaTemGoleiro = isGoalkeeper.size > 0;

      const chunks = slots.map((slot) => {
        const gk = goleiroDoSlot.get(slot.teamId);
        // Reserva a vaga do gol MESMO SEM goleiro para ocupá-la: o bloco leva
        // `capacity - 1` de linha e a vaga fica aberta.
        const reservaGol = peladaTemGoleiro && slot.needsGoalkeeper;
        const resto = pool.splice(0, Math.max(0, slot.capacity - (reservaGol ? 1 : 0)));
        return { slot, ids: gk ? [gk, ...resto] : resto, gk };
      });

      const assignments = new Map<string, { teamId: 'A' | 'B'; isGoalkeeper: boolean }>();
      for (const { slot, ids, gk } of chunks) {
        // Mudou em 2026-08-29, por decisão do dono. O GSF-04 dizia: "sem
        // goleiro disponível, o último do bloco começa no gol", para que falta
        // de goleiro nunca travasse o jogo. O efeito em campo era outro — o app
        // escolhia alguém e o carimbava de goleiro sem ninguém combinar, e o
        // time só descobria em quadra.
        //
        // Agora só goleiro de verdade é carimbado. A vaga fica ABERTA e
        // visível, o time entra com um a menos (`canStartMatch` reconhece a
        // vaga de gol aberta como buraco deliberado, não como time incompleto),
        // e quem preenche é gente, pelo modal dos times.
        const pinnedId = gk;
        ids.forEach((id) => assignments.set(id, { teamId: slot.teamId, isGoalkeeper: id === pinnedId }));
      }

      // Anyone left over keeps waiting exactly where they were.
      const leftover = new Set(pool);

      // PTE-05 — o time da fila que perde alguém para a quadra é desfeito; o
      // time que ninguém tocou continua de pé. O dono agrupou pessoas: "esses
      // dois entram juntos". Escalando metade de um time, o que sobra não é a
      // intenção dele encolhida — é destroço, e em campo isso apareceu como
      // três times de uma pessoa só. Mas os times 2 e 3, intactos, continuam
      // valendo, e descartá-los junto era perder intenção sem motivo.
      const proximosTimesPodados = podarFilaMontada(
        event.proximosTimes,
        new Set(assignments.keys())
      );

      return replaceEvent(state, {
        ...event,
        proximosTimes: proximosTimesPodados,
        // A tranca morre com o bloco: quem entrou em quadra saiu da fila, e
        // guardar o elenco dele prenderia esses nomes onde reaparecessem.
        proximosTimesTrancados: sanearTrancas(proximosTimesPodados, event.proximosTimesTrancados),
        participants: event.participants.map((p) => {
          const assigned = assignments.get(p.memberId);
          if (assigned) {
            // `queuePosition` NÃO é zerado ao escalar. Quem tem `teamId` já
            // está fora da fila por definição — é o critério que `teamQueue.ts`
            // usa nos times fechados. Zerar aqui destruía a única memória de
            // quanto a pessoa esperou, e o preço aparecia em toda saída de
            // quadra que não passa por `RECORD_RESULT`: `UNDO_DRAW` devolvia o
            // time inteiro marcado como "nunca entrou" (SEP-03/SEP-04).
            return { ...p, teamId: assigned.teamId, pinned: assigned.isGoalkeeper };
          }
          if (leftover.has(p.memberId)) {
            // Sobrar de um sorteio não consome a espera. Renumerar aqui (era
            // `queuePosition: leftoverIdx`) apagava o `null` de "nunca entrou" e
            // ainda gravava na fila a ordem pós-balanceamento — o erro do
            // sorteio virava estado persistido e piorava a cada rodada. No teste
            // de fogo de 22/08 o Túlio terminou o dia com `queue_position 8` e
            // zero partidas jogadas (SEP-02).
            return { ...p, teamId: null, pinned: false };
          }
          return p;
        }),
      });
    }

    case 'START_MATCH': {
      const event = getActiveEvent(state);
      if (!event) return state;
      const courtMemberIds = new Set(
        event.participants.filter((p) => p.teamId != null).map((p) => p.memberId)
      );
      return replaceEvent(state, {
        ...event,
        match: {
          status: 'running',
          durationSeconds: action.durationSeconds,
          startedAt: Date.now(),
          events: [],
        },
        participants: event.participants.map((p) =>
          courtMemberIds.has(p.memberId)
            ? { ...p, gamesPlayed: (p.gamesPlayed ?? 0) + 1 }
            : p
        ),
      });
    }

    case 'PAUSE_MATCH': {
      const event = getActiveEvent(state);
      if (!event || !event.match || event.match.status !== 'running') return state;
      const remaining = Math.max(
        0,
        event.match.durationSeconds - Math.floor((Date.now() - event.match.startedAt) / 1000)
      );
      return replaceEvent(state, {
        ...event,
        match: { ...event.match, status: 'paused', pausedRemainingSeconds: remaining },
      });
    }

    case 'RESUME_MATCH': {
      const event = getActiveEvent(state);
      if (!event || !event.match || event.match.status !== 'paused') return state;
      const remaining = event.match.pausedRemainingSeconds ?? event.match.durationSeconds;
      // Shifts startedAt forward by however long was paused, so the running
      // countdown formula (durationSeconds - (now - startedAt)) picks back up
      // exactly where it left off instead of losing/gaining the paused time.
      return replaceEvent(state, {
        ...event,
        match: {
          ...event.match,
          status: 'running',
          startedAt: Date.now() - (event.match.durationSeconds - remaining) * 1000,
          pausedRemainingSeconds: undefined,
        },
      });
    }

    case 'END_MATCH_TIME': {
      const event = getActiveEvent(state);
      if (!event || !event.match || (event.match.status !== 'running' && event.match.status !== 'paused')) return state;
      // Guarda quanto sobrava. Zero quando o tempo acabou sozinho; positivo
      // quando encerraram antes. Sem isso, acrescentar tempo depois teria que
      // adivinhar quanto de partida já tinha rolado.
      const endedRemainingSeconds =
        event.match.status === 'paused'
          ? event.match.pausedRemainingSeconds ?? 0
          : Math.max(0, event.match.durationSeconds - Math.floor((Date.now() - event.match.startedAt) / 1000));
      return replaceEvent(state, {
        ...event,
        match: { ...event.match, status: 'ended', endedRemainingSeconds },
      });
    }

    // "Mais 2 minutinhos" é a coisa mais comum da quadra, e até aqui o
    // encerramento por tempo era terminal: zerou, só restava escolher o
    // vencedor. Agora dá pra esticar em qualquer estado, inclusive depois do
    // apito — nesse caso a partida VOLTA a correr, com o relógio marcando só
    // o acréscimo.
    case 'ADD_MATCH_TIME': {
      const event = getActiveEvent(state);
      if (!event || !event.match || action.seconds <= 0) return state;
      const match = event.match;

      if (match.status === 'running') {
        // O relógio não para: só a duração cresce, então o restante sobe na
        // mesma proporção sem mexer no que já foi jogado.
        return replaceEvent(state, {
          ...event,
          match: { ...match, durationSeconds: match.durationSeconds + action.seconds },
        });
      }

      if (match.status === 'paused') {
        return replaceEvent(state, {
          ...event,
          match: {
            ...match,
            durationSeconds: match.durationSeconds + action.seconds,
            pausedRemainingSeconds: (match.pausedRemainingSeconds ?? 0) + action.seconds,
          },
        });
      }

      // Encerrada: reabre. `startedAt` é recuado pelo tempo já jogado pra que
      // a conta de sempre (duração - (agora - início)) devolva exatamente o
      // acréscimo, e pra que o minuto dos eventos registrados continue certo.
      const played = Math.max(0, match.durationSeconds - (match.endedRemainingSeconds ?? 0));
      return replaceEvent(state, {
        ...event,
        match: {
          ...match,
          status: 'running',
          durationSeconds: played + action.seconds,
          startedAt: Date.now() - played * 1000,
          pausedRemainingSeconds: undefined,
          endedRemainingSeconds: undefined,
        },
      });
    }

    case 'LOG_MATCH_EVENT': {
      const event = getActiveEvent(state);
      if (!event || !event.match) return state;
      const elapsedSeconds =
        event.match.status === 'paused'
          ? event.match.durationSeconds - (event.match.pausedRemainingSeconds ?? event.match.durationSeconds)
          : Math.min(event.match.durationSeconds, Math.max(0, Math.floor((Date.now() - event.match.startedAt) / 1000)));
      return replaceEvent(state, {
        ...event,
        match: {
          ...event.match,
          events: [
            ...event.match.events,
            {
              memberId: action.memberId,
              type: action.eventType,
              elapsedSeconds,
              // Congela o time DO MOMENTO. Ver a justificativa em `MatchEvent`.
              teamId: event.participants.find((p) => p.memberId === action.memberId)?.teamId ?? null,
            },
          ],
        },
      });
    }

    case 'RECORD_RESULT': {
      const event = getActiveEvent(state);
      if (!event) return state;
      const loserTeamId = action.winnerTeamId === 'A' ? 'B' : 'A';

      const playedSeconds = event.match
        ? event.match.status === 'paused'
          ? event.match.durationSeconds - (event.match.pausedRemainingSeconds ?? event.match.durationSeconds)
          : Math.min(event.match.durationSeconds, Math.max(0, Math.floor((Date.now() - event.match.startedAt) / 1000)))
        : undefined;
      const goals = (event.match?.events ?? []).reduce(
        (total, current) => {
          if (current.type !== 'gol') return total;
          const teamId = teamOfMatchEvent(current, event.participants);
          if (teamId === 'A') total.a += 1;
          if (teamId === 'B') total.b += 1;
          return total;
        },
        { a: 0, b: 0 }
      );

      const tally = new Map<
        string,
        {
          gols: number;
          assistencias: number;
          faltas: number;
          desarmes: number;
          defesasDificeis: number;
          defesas: number;
          dribles: number;
        }
      >();
      for (const e of event.match?.events ?? []) {
        const entry =
          tally.get(e.memberId) ?? {
            gols: 0,
            assistencias: 0,
            faltas: 0,
            desarmes: 0,
            defesasDificeis: 0,
            defesas: 0,
            dribles: 0,
          };
        if (e.type === 'gol') entry.gols++;
        else if (e.type === 'assistencia') entry.assistencias++;
        else if (e.type === 'falta') entry.faltas++;
        else if (e.type === 'desarme') entry.desarmes++;
        else if (e.type === 'defesa_dificil') entry.defesasDificeis++;
        else if (e.type === 'defesa') entry.defesas++;
        else if (e.type === 'drible') entry.dribles++;
        // 'substituicao' isn't a stat — deliberately not counted here.
        tally.set(e.memberId, entry);
      }

      // Captured BEFORE the rotation below clears the loser's teamId — this
      // is "who was actually on the field for this specific match".
      const teamARoster = event.participants.filter((p) => p.teamId === 'A').map((p) => p.memberId).sort();
      const teamBRoster = event.participants.filter((p) => p.teamId === 'B').map((p) => p.memberId).sort();

      const maxQueuePosition = Math.max(
        -1,
        ...event.participants.map((p) => p.queuePosition ?? -1)
      );
      let nextQueuePos = maxQueuePosition + 1;

      // GSF-06 — o time que perde sai INTEIRO, goleiro incluído, e volta pra
      // fila inteiro. O goleiro não tem rodízio próprio: o `queuePosition` que
      // ele recebe abaixo é o mesmo de todo mundo, e é ele que faz "o goleiro
      // que está de fora há mais tempo volta primeiro" sair de graça.
      //
      // PTE-04 REVOGADO (26/08, decisão do dono depois de ver rodando) — a fila
      // montada NÃO entra sozinha em quadra. Ela continua sendo calculada pela
      // mesma lógica do sorteio (rodízio, quem esperou mais, a vaga do gol é do
      // goleiro), mas serve como PROPOSTA: no apito o organizador dá uma
      // revisada e põe o time em quadra com um toque. O motivo é o de sempre —
      // ele quer decidir quem entra, e a máquina propondo é útil, a máquina
      // decidindo não é. Por isso `proximosTimes` sobrevive ao apito: a
      // proposta tem que estar lá quando a vaga abre.

      const withRotation = replaceEvent(state, {
        ...event,
        match: null,
        matchesPlayed: (event.matchesPlayed ?? 0) + 1,
        // A proposta sobrevive ao apito: é agora que ela serve.
        proximosTimes: event.proximosTimes ?? null,
        // Was never populated here — matchesPlayed incremented but no entry
        // ever landed in matchHistory, so "Partidas" (mercado.tsx) always
        // rendered empty regardless of how many matches were actually played.
        matchHistory: [
          ...(event.matchHistory ?? []),
          {
            id: uuid(),
            winnerTeamId: action.winnerTeamId,
            timestamp: new Date().toISOString(),
            durationSeconds: event.match?.durationSeconds,
            playedSeconds,
            goalsA: goals.a,
            goalsB: goals.b,
            events: event.match?.events,
            teamARoster,
            teamBRoster,
          },
        ],
        participants: event.participants.map((p) => {
          const delta = tally.get(p.memberId);
          const withStats = delta
            ? {
                ...p,
                golsDia: (p.golsDia ?? 0) + delta.gols,
                assistenciasDia: (p.assistenciasDia ?? 0) + delta.assistencias,
                faltasDia: (p.faltasDia ?? 0) + delta.faltas,
                desarmesDia: (p.desarmesDia ?? 0) + delta.desarmes,
                defesasDificeisDia: (p.defesasDificeisDia ?? 0) + delta.defesasDificeis,
                defesasDia: (p.defesasDia ?? 0) + delta.defesas,
                driblesDia: (p.driblesDia ?? 0) + delta.dribles,
              }
            : p;
          // Credited to everyone on the team regardless of whether they
          // personally logged a stat event — a win/loss is a team result.
          const withDay =
            withStats.teamId === action.winnerTeamId
              ? { ...withStats, vitoriasDia: (withStats.vitoriasDia ?? 0) + 1 }
              : withStats.teamId === loserTeamId
                ? { ...withStats, derrotasDia: (withStats.derrotasDia ?? 0) + 1 }
                : withStats;
          if (withDay.teamId === loserTeamId) {
            return { ...withDay, teamId: null, queuePosition: nextQueuePos++, pinned: false };
          }
          return withDay;
        }),
      });

      if (tally.size === 0) return withRotation;
      return {
        ...withRotation,
        members: withRotation.members.map((m) => {
          const delta = tally.get(m.id);
          if (!delta) return m;
          return {
            ...m,
            stats: {
              gols: (m.stats?.gols ?? 0) + delta.gols,
              assistencias: (m.stats?.assistencias ?? 0) + delta.assistencias,
              faltas: (m.stats?.faltas ?? 0) + delta.faltas,
              desarmes: (m.stats?.desarmes ?? 0) + delta.desarmes,
              defesasDificeis: (m.stats?.defesasDificeis ?? 0) + delta.defesasDificeis,
              defesas: (m.stats?.defesas ?? 0) + delta.defesas,
              dribles: (m.stats?.dribles ?? 0) + delta.dribles,
            },
          };
        }),
      };
    }

    case 'UNDO_DRAW': {
      const event = getActiveEvent(state);
      if (!event || event.match) return state;
      let nextQueuePosition =
        Math.max(-1, ...event.participants.map((p) => p.queuePosition ?? -1)) + 1;
      return replaceEvent(state, {
        ...event,
        // `queuePosition` intocado: como `DRAW_TEAMS` não zera mais ao escalar,
        // cada um ainda carrega a posição que tinha antes do sorteio, e desfazer
        // devolve todo mundo ao lugar exato de onde saiu — sem nenhuma lógica de
        // undo escrita à mão. Zerar aqui marcava seis jogadores como "nunca
        // entraram", eles furavam a fila inteira e o sorteio seguinte propunha
        // os mesmos: é o laço que obrigou o dono a montar os times na mão em
        // 22/08 (SEP-04).
        //
        // A exceção é quem VENCEU e ficou. Esse time nunca passou pela fila, e
        // por isso carrega `queuePosition` nulo — que significa "nunca entrou".
        // Devolvê-lo assim faria um time que acabou de jogar (e ganhar) furar a
        // fila inteira, inclusive quem perdeu pra ele. Quem já jogou e não tem
        // número pega o próximo, indo pro fim: sair da quadra custa a vez, e
        // desfazer não é bilhete de volta pra frente.
        participants: event.participants.map((p) =>
          p.teamId === action.teamId
            ? {
                ...p,
                teamId: null,
                pinned: false,
                queuePosition:
                  p.queuePosition ?? ((p.gamesPlayed ?? 0) > 0 ? nextQueuePosition++ : null),
              }
            : p
        ),
      });
    }

    case 'ASSIGN_PARTICIPANT_TO_TEAM': {
      const event = getActiveEvent(state);
      if (!event) return state;
      const target = event.participants.find((p) => p.memberId === action.memberId);
      if (!target || target.teamId != null || !target.presente || target.foraDaRotacao) return state;
      // Never exceed teamSize — a manual pick fills a real open slot, not an
      // extra one on top of it.
      const currentCount = event.participants.filter((p) => p.teamId === action.teamId).length;
      if (event.teamSize != null && currentCount >= event.teamSize) return state;
      return replaceEvent(state, {
        ...event,
        // Mantém `queuePosition` (SEP-03): escolher a dedo põe em quadra, não
        // apaga a espera. Se o organizador desfizer, ele volta pro mesmo lugar.
        participants: event.participants.map((p) =>
          p.memberId === action.memberId ? { ...p, teamId: action.teamId } : p
        ),
      });
    }

    case 'MOVE_PARTICIPANT_TO_TEAM': {
      const event = getActiveEvent(state);
      if (!event) return state;
      const alvo = event.participants.find((p) => p.memberId === action.memberId);
      if (!alvo || !alvo.presente || alvo.foraDaRotacao) return state;
      if (alvo.teamId === action.teamId) return state; // já está lá
      const ocupantes = event.participants.filter((p) => p.teamId === action.teamId);
      if (event.teamSize != null && ocupantes.length >= event.teamSize) return state; // sem vaga
      // A vaga do gol é uma só: entrar como goleiro num time que já tem um
      // deixaria dois carimbados, e a tela mostraria duas etiquetas GOLEIRO.
      const jaTemGoleiro = ocupantes.some((p) => p.pinned);
      const vaiDeGoleiro = !!action.asGoalkeeper && !jaTemGoleiro;
      return replaceEvent(state, {
        ...event,
        participants: event.participants.map((p) =>
          p.memberId === action.memberId
            // `queuePosition` preservado (SEP-03): mudar de time em quadra não
            // apaga a espera de quem ainda não jogou.
            ? { ...p, teamId: action.teamId, pinned: vaiDeGoleiro }
            : p
        ),
      });
    }

    case 'ASSIGN_TEAM_MANUAL': {
      const event = getActiveEvent(state);
      if (!event || !event.teamSize) return state;
      const currentCount = event.participants.filter((p) => p.teamId === action.teamId).length;
      const capacity = Math.max(0, event.teamSize - currentCount);
      const valid = action.memberIds
        .filter((memberId) => {
          const p = event.participants.find((participant) => participant.memberId === memberId);
          const eligible = action.eligibility === 'confirmado' ? p?.status === 'confirmado' : p?.presente;
          return p && p.teamId == null && eligible && !p.foraDaRotacao;
        })
        .slice(0, capacity);
      if (valid.length === 0) return state;
      const validSet = new Set(valid);
      const alreadyHasGoalkeeper = event.participants.some((p) => p.teamId === action.teamId && p.pinned);
      // Quem é o goleiro deste lote, dito pelo chamador. Sem isso a única
      // pista era "o último id da lista", herança de quando o previsor mandava
      // o time inteiro de uma vez: um jogador de LINHA acabava pinado como
      // goleiro, e quando o lote passou a trazer só a linha (a vaga do gol é
      // reservada) o time entrava sem goleiro nenhum. Os dois defeitos vinham
      // da mesma adivinhação por posição.
      const explicitGoalkeeperId =
        action.goalkeeperMemberId && validSet.has(action.goalkeeperMemberId)
          ? action.goalkeeperMemberId
          : undefined;
      // Mudou em 2026-08-29, mesma decisão do `DRAW_TEAMS`: goleiro só é
      // carimbado quando ALGUÉM diz quem ele é. Antes, um lote que completava o
      // time sem informar goleiro pinava o último id da lista — a mesma
      // adivinhação por posição que o comentário acima já descrevia como
      // defeito, só que sobrevivendo num caso a menos. Sem goleiro informado, o
      // time entra sem goleiro e a vaga aparece aberta.
      // PTE-05 — a mesma poda do `DRAW_TEAMS`. "Confirmar como desafiante" põe
      // o time em quadra sem passar pelo sorteio, e por isso escapava da
      // guarda antiga; sem ela a fila guardava gente que já estava em quadra.
      const proximosTimesPodados = podarFilaMontada(event.proximosTimes, validSet);
      return replaceEvent(state, {
        ...event,
        proximosTimes: proximosTimesPodados,
        proximosTimesTrancados: sanearTrancas(proximosTimesPodados, event.proximosTimesTrancados),
        participants: event.participants.map((p) =>
          validSet.has(p.memberId)
            ? {
                // `queuePosition` preservado (SEP-03) — ver `DRAW_TEAMS`.
                ...p,
                teamId: action.teamId,
                pinned: !alreadyHasGoalkeeper && p.memberId === explicitGoalkeeperId,
              }
            : p
        ),
      });
    }

    case 'SET_PARTICIPANT_GROUP': {
      const event = getActiveEvent(state);
      if (!event) return state;
      return replaceEvent(state, {
        ...event,
        participants: event.participants.map((p) =>
          p.memberId === action.memberId && p.teamId == null ? { ...p, groupLabel: action.groupLabel } : p
        ),
      });
    }

    case 'APPLY_GROUP_TO_TEAM': {
      const event = getActiveEvent(state);
      if (!event || !event.teamSize) return state;
      const currentCount = event.participants.filter((p) => p.teamId === action.teamId).length;
      const capacity = Math.max(0, event.teamSize - currentCount);
      // Capped same as ASSIGN_TEAM_MANUAL — if the group ended up bigger than
      // what's actually open (teamSize changed after grouping, etc), only
      // fill what fits; the overflow stays tagged in the group instead of
      // silently vanishing or overfilling the team past teamSize.
      const groupMembers = event.participants
        .filter((p) => p.groupLabel === action.groupLabel && p.teamId == null)
        .slice(0, capacity);
      // Puxados de outro grupo pra completar (TF-04). Entram junto e, ao entrar,
      // MUDAM de grupo — ver o bloco de groupLabel mais abaixo.
      const borrowed = (action.borrowedMemberIds ?? []).length
        ? event.participants.filter(
            (p) =>
              action.borrowedMemberIds!.includes(p.memberId) &&
              p.teamId == null &&
              p.groupLabel !== action.groupLabel &&
              p.presente &&
              !p.foraDaRotacao
          ).slice(0, Math.max(0, capacity - groupMembers.length))
        : [];
      if (groupMembers.length === 0 && borrowed.length === 0) return state;
      const groupIds = new Set([...groupMembers, ...borrowed].map((p) => p.memberId));
      // Never the "last of the batch" fallback used by ASSIGN_TEAM_MANUAL/
      // DRAW_TEAMS: a pre-organized group is line players only. The keeper
      // slot the group deliberately left open is filled here by the first
      // goleiro to have checked in and still be free — arrival order, matching
      // how the rodízio runs at the field. None checked in yet just leaves the
      // slot open; the usual substituição/troca fills it whenever they show up.
      const keeperPool = new Set(action.goalkeeperMemberIds ?? []);
      // TF-11: o goleiro entra por MAIOR ESPERA, não por ordem de chegada.
      // Mesma regra dos jogadores de linha — quem nunca defendeu vem antes de
      // quem já defendeu, e entre os que já saíram vale quem saiu primeiro.
      // Antes de 2026-08-21 era só `chegouEm`, o que fazia o goleiro que chegou
      // cedo entrar sempre, mesmo tendo acabado de sair da quadra.
      const keeperCandidates = event.participants.filter(
        (p) =>
          keeperPool.has(p.memberId) &&
          p.teamId == null &&
          !groupIds.has(p.memberId) &&
          p.presente &&
          !p.foraDaRotacao
      );
      const keeperOrder = priorityOrder(keeperCandidates);
      const nextKeeper =
        keeperPool.size > 0 && groupIds.size < capacity
          ? keeperCandidates.find((p) => p.memberId === keeperOrder[0])
          : undefined;
      // groupLabel is deliberately KEPT while the group is on the pitch. It
      // used to be cleared here, which quietly destroyed the pre-organized
      // team: "Desfazer" (or losing a match) sent everyone back as loose
      // individuals and the group vanished from the picker for good. Keeping
      // the tag makes the team survive a round-trip — the picker only lists
      // groups whose players have no teamId, so an on-pitch group doesn't
      // show up as pending. The keeper is NOT tagged (they're picked per
      // match by arrival order, not part of any fixed group).
      return replaceEvent(state, {
        ...event,
        participants: event.participants.map((p) =>
          p.memberId === nextKeeper?.memberId
            ? // `queuePosition` preservado (SEP-03) — ver `DRAW_TEAMS`.
              { ...p, teamId: action.teamId, pinned: true }
            : groupIds.has(p.memberId)
            ? // groupLabel passa a ser o do time de DESTINO. Pra quem já era do
              // grupo isso é no-op; pra quem foi puxado, é a mudança de time —
              // definitiva, sem registro de "empréstimo", porque não existe
              // empréstimo: existe troca de time, e por isso não há o que
              // devolver depois (TF-01/TF-05).
              //
              // Sem esta linha o modelo inteiro não roda: o puxado voltaria pra
              // fila marcado com o grupo antigo, o time de origem ficaria
              // inteiro de novo e o buraco ficaria grudado no mesmo time pra
              // sempre — o oposto do ciclo.
              // `queuePosition` preservado (SEP-03) — ver `DRAW_TEAMS`.
              { ...p, teamId: action.teamId, groupLabel: action.groupLabel }
            : p
        ),
      });
    }

    case 'REORDER_TEAM_QUEUE': {
      const event = getActiveEvent(state);
      if (!event || action.orderedGroupLabels.length === 0) return state;
      // Só reordena quem está esperando. Grupo com alguém em quadra está
      // jogando, não na fila — mexer no `queuePosition` dele aqui atropelaria
      // o número que `RECORD_RESULT` vai dar quando ele sair.
      const waiting = new Set(
        action.orderedGroupLabels.filter((label) =>
          event.participants.some((p) => p.groupLabel === label && p.teamId == null) &&
          !event.participants.some((p) => p.groupLabel === label && p.teamId != null)
        )
      );
      if (waiting.size === 0) return state;
      // Começa depois do maior número já usado: quem está em quadra ainda vai
      // receber o seu ao perder, e tem que cair ATRÁS de quem já espera.
      let nextPosition = Math.max(-1, ...event.participants.map((p) => p.queuePosition ?? -1)) + 1;
      const positions = new Map<string, number>();
      for (const label of action.orderedGroupLabels) {
        if (!waiting.has(label)) continue;
        for (const p of event.participants) {
          if (p.groupLabel === label && p.teamId == null) positions.set(p.memberId, nextPosition++);
        }
      }
      return replaceEvent(state, {
        ...event,
        participants: event.participants.map((p) =>
          positions.has(p.memberId) ? { ...p, queuePosition: positions.get(p.memberId)! } : p
        ),
      });
    }

    case 'SUBSTITUTE_PARTICIPANT': {
      const event = getActiveEvent(state);
      if (!event) return state;
      const out = event.participants.find((p) => p.memberId === action.outMemberId);
      if (!out || out.teamId == null) return state;
      const maxQueuePosition = Math.max(-1, ...event.participants.map((p) => p.queuePosition ?? -1));
      // Only shows up in the live timeline when there's actually a running
      // match to log it against — a pre-match substitution (roster tap
      // before kickoff) is just a normal roster edit, nothing to timeline.
      const match =
        event.match
          ? {
              ...event.match,
              events: [
                ...event.match.events,
                {
                  memberId: action.outMemberId,
                  type: 'substituicao' as const,
                  relatedMemberId: action.inMemberId,
                  elapsedSeconds:
                    event.match.status === 'paused'
                      ? event.match.durationSeconds - (event.match.pausedRemainingSeconds ?? event.match.durationSeconds)
                      : Math.min(
                          event.match.durationSeconds,
                          Math.max(0, Math.floor((Date.now() - event.match.startedAt) / 1000))
                        ),
                },
              ],
            }
          : event.match;
      return replaceEvent(state, {
        ...event,
        match,
        participants: event.participants.map((p) => {
          if (p.memberId === action.outMemberId) {
            return {
              ...p,
              teamId: null,
              pinned: false,
              foraDaRotacao: action.markForaDaRotacao ? true : p.foraDaRotacao,
              queuePosition: action.markForaDaRotacao ? null : maxQueuePosition + 1,
            };
          }
          if (action.inMemberId && p.memberId === action.inMemberId) {
            // `queuePosition` continua preservado (SEP-03): entrar de favor no
            // meio da partida não pode custar o lugar na fila.
            //
            // A7 (UAT 22/08) — `gamesPlayed` volta a contar. Ele deixava de ser
            // incrementado aqui de propósito, pra não penalizar quem entrou de
            // favor: na época `gamesPlayed` DECIDIA a fila. Não decide mais
            // (`queuePosition` assumiu), então o efeito que sobrou era só o
            // colateral — o cara jogava e a tela dizia que não. Estatística
            // exibida, não critério.
            //
            // Só conta com partida em curso. Substituição feita ANTES do apito
            // é edição de escalação: `START_MATCH` incrementa todo mundo que
            // estiver em quadra, e contar aqui também contaria a mesma partida
            // duas vezes.
            const emJogo = event.match?.status === 'running' || event.match?.status === 'paused';
            return {
              ...p,
              teamId: out.teamId,
              pinned: out.pinned,
              gamesPlayed: emJogo ? (p.gamesPlayed ?? 0) + 1 : p.gamesPlayed,
            };
          }
          return p;
        }),
      });
    }

    case 'RECORD_TIE': {
      const event = getActiveEvent(state);
      if (!event) return state;

      const playedSeconds = event.match
        ? event.match.status === 'paused'
          ? event.match.durationSeconds - (event.match.pausedRemainingSeconds ?? event.match.durationSeconds)
          : Math.min(event.match.durationSeconds, Math.max(0, Math.floor((Date.now() - event.match.startedAt) / 1000)))
        : undefined;
      const goals = (event.match?.events ?? []).reduce(
        (total, current) => {
          if (current.type !== 'gol') return total;
          const teamId = teamOfMatchEvent(current, event.participants);
          if (teamId === 'A') total.a += 1;
          if (teamId === 'B') total.b += 1;
          return total;
        },
        { a: 0, b: 0 }
      );

      const tally = new Map<
        string,
        {
          gols: number;
          assistencias: number;
          faltas: number;
          desarmes: number;
          defesasDificeis: number;
          defesas: number;
          dribles: number;
        }
      >();
      for (const e of event.match?.events ?? []) {
        const entry =
          tally.get(e.memberId) ?? {
            gols: 0,
            assistencias: 0,
            faltas: 0,
            desarmes: 0,
            defesasDificeis: 0,
            defesas: 0,
            dribles: 0,
          };
        if (e.type === 'gol') entry.gols++;
        else if (e.type === 'assistencia') entry.assistencias++;
        else if (e.type === 'falta') entry.faltas++;
        else if (e.type === 'desarme') entry.desarmes++;
        else if (e.type === 'defesa_dificil') entry.defesasDificeis++;
        else if (e.type === 'defesa') entry.defesas++;
        else if (e.type === 'drible') entry.dribles++;
        // 'substituicao' isn't a stat — deliberately not counted here.
        tally.set(e.memberId, entry);
      }

      const teamARoster = event.participants.filter((p) => p.teamId === 'A').map((p) => p.memberId).sort();
      const teamBRoster = event.participants.filter((p) => p.teamId === 'B').map((p) => p.memberId).sort();

      const maxQueuePosition = Math.max(-1, ...event.participants.map((p) => p.queuePosition ?? -1));
      let nextQueuePos = maxQueuePosition + 1;

      // Empate manda os DOIS times pra fila, e eles precisam ir em bloco.
      //
      // Qual bloco volta antes: o que jogou MENOS nesta permanência. Num
      // empate ninguém venceu, então o desempate honesto é o mesmo princípio de
      // todo o resto — quem jogou menos volta antes. O time que já estava em
      // quadra (venceu antes e ficou) tem gamesPlayed maior e vai pro fundo.
      const tieTeamGames = (teamId: 'A' | 'B') =>
        event.participants
          .filter((p) => p.teamId === teamId)
          .reduce((total, p) => total + (p.gamesPlayed ?? 0), 0);
      const tieOrder: ('A' | 'B')[] = tieTeamGames('A') <= tieTeamGames('B') ? ['A', 'B'] : ['B', 'A'];
      const tiePositions = new Map<string, number>();
      for (const teamId of tieOrder) {
        for (const p of event.participants.filter((x) => x.teamId === teamId)) {
          tiePositions.set(p.memberId, nextQueuePos++);
        }
      }

      const withRotation = replaceEvent(state, {
        ...event,
        match: null,
        matchesPlayed: (event.matchesPlayed ?? 0) + 1,
        matchHistory: [
          ...(event.matchHistory ?? []),
          {
            id: uuid(),
            winnerTeamId: null,
            timestamp: new Date().toISOString(),
            durationSeconds: event.match?.durationSeconds,
            playedSeconds,
            goalsA: goals.a,
            goalsB: goals.b,
            events: event.match?.events,
            teamARoster,
            teamBRoster,
          },
        ],
        participants: event.participants.map((p) => {
          const delta = tally.get(p.memberId);
          const withStats = delta
            ? {
                ...p,
                golsDia: (p.golsDia ?? 0) + delta.gols,
                assistenciasDia: (p.assistenciasDia ?? 0) + delta.assistencias,
                faltasDia: (p.faltasDia ?? 0) + delta.faltas,
                desarmesDia: (p.desarmesDia ?? 0) + delta.desarmes,
                defesasDificeisDia: (p.defesasDificeisDia ?? 0) + delta.defesasDificeis,
                defesasDia: (p.defesasDia ?? 0) + delta.defesas,
                driblesDia: (p.driblesDia ?? 0) + delta.dribles,
              }
            : p;
          // Both teams tied — everyone on either team gets an empate credit.
          const withDay =
            withStats.teamId === 'A' || withStats.teamId === 'B'
              ? { ...withStats, empatesDia: (withStats.empatesDia ?? 0) + 1 }
              : withStats;
          // Both teams (not just a "loser") go back to the queue — mas em
          // BLOCO, cada time inteiro antes do outro (tiePositions). Antes de
          // 2026-08-21 os dois eram numerados na ordem do array de
          // participantes, que INTERCALA os times: num modo de times fechados
          // isso embaralharia os dois na fila e o time deixaria de existir como
          // unidade. Ver TF-12.
          if (withDay.teamId === 'A' || withDay.teamId === 'B') {
            return { ...withDay, teamId: null, queuePosition: tiePositions.get(withDay.memberId) ?? nextQueuePos++, pinned: false };
          }
          return withDay;
        }),
      });

      if (tally.size === 0) return withRotation;
      return {
        ...withRotation,
        members: withRotation.members.map((m) => {
          const delta = tally.get(m.id);
          if (!delta) return m;
          return {
            ...m,
            stats: {
              gols: (m.stats?.gols ?? 0) + delta.gols,
              assistencias: (m.stats?.assistencias ?? 0) + delta.assistencias,
              faltas: (m.stats?.faltas ?? 0) + delta.faltas,
              desarmes: (m.stats?.desarmes ?? 0) + delta.desarmes,
              defesasDificeis: (m.stats?.defesasDificeis ?? 0) + delta.defesasDificeis,
              defesas: (m.stats?.defesas ?? 0) + delta.defesas,
              dribles: (m.stats?.dribles ?? 0) + delta.dribles,
            },
          };
        }),
      };
    }

    case 'SWAP_PARTICIPANTS': {
      const event = getActiveEvent(state);
      if (!event) return state;
      const a = event.participants.find((p) => p.memberId === action.memberIdA);
      const b = event.participants.find((p) => p.memberId === action.memberIdB);
      if (!a || !b) return state;

      /**
       * O lugar na fila de quem SAI de quadra numa troca manual.
       *
       * Trocar os dois `queuePosition` às cegas — o que se fazia até
       * 2026-08-26 — dava um resultado errado num caso concreto, pego no UAT:
       * o Wesley, com ZERO partidas jogadas, saiu de quadra e recebeu o número
       * do Kaio, que já tinha jogado. Ele perdeu o `null` de "nunca entrou em
       * quadra", que é a prioridade mais alta do app, sem nunca ter entrado.
       * Bastava alguém novo chegar pra passar na frente de quem esperava a
       * noite toda.
       *
       * `null` não quer dizer "nunca jogou" — quer dizer "nunca esteve na
       * fila", e quem está em quadra desde o sorteio também tem `null` mesmo
       * tendo jogado. Por isso o critério aqui é `gamesPlayed`, o único dado
       * que responde à pergunta certa.
       */
      function lugarDeQuemSai(saindo: Participant, entrando: Participant): number | null | undefined {
        // Nunca jogou: continua sem ter jogado. Mantém a prioridade máxima —
        // ser tirado do time pela diretoria não é ter entrado em quadra.
        if ((saindo.gamesPlayed ?? 0) === 0) return null;
        // Já jogou: herda o lugar de quem entrou (decisão do dono, 26/08). A
        // vaga na fila troca de dono junto com a vaga em quadra, e ninguém é
        // punido por uma decisão que não foi dele.
        if (entrando.queuePosition != null) return entrando.queuePosition;
        // Quem entrou também não tinha número (veio de outro time): não há
        // lugar a herdar, então vai pro fim — ele já jogou, não pode furar.
        return Math.max(-1, ...event!.participants.map((p) => p.queuePosition ?? -1)) + 1;
      }

      // Só quem de fato deixa a quadra muda de lugar. Numa troca entre os dois
      // times ninguém sai, e aí `queuePosition` não é assunto: os dois seguem
      // com o que tinham (SEP-03).
      const aSai = a.teamId != null && b.teamId == null;
      const bSai = b.teamId != null && a.teamId == null;

      return replaceEvent(state, {
        ...event,
        participants: event.participants.map((p) => {
          if (p.memberId === a.memberId) {
            return {
              ...p,
              teamId: b.teamId,
              pinned: b.pinned,
              queuePosition: aSai ? lugarDeQuemSai(a, b) : p.queuePosition,
            };
          }
          if (p.memberId === b.memberId) {
            return {
              ...p,
              teamId: a.teamId,
              pinned: a.pinned,
              queuePosition: bSai ? lugarDeQuemSai(b, a) : p.queuePosition,
            };
          }
          return p;
        }),
      });
    }

    case 'RESET_GAMES_PLAYED': {
      const event = getActiveEvent(state);
      if (!event) return state;
      return replaceEvent(state, {
        ...event,
        participants: event.participants.map((p) => ({ ...p, gamesPlayed: 0 })),
      });
    }

    case 'FINISH_PELADA': {
      const event = getActiveEvent(state);
      if (!event) return state;
      // Archives this round (status=finalizada) rather than resetting it in
      // place — members/participants/stats stay as a historical record (feeds
      // the M2.5 pelada-history view). getActiveEvent excludes finalizada
      // events, so the next "Abrir pelada" (OPEN_PELADA) creates a brand-new
      // event for the following week instead of reusing this one.
      return replaceEvent(state, {
        ...event,
        started: false,
        status: 'finalizada',
        match: null,
      });
    }

    default:
      return state;
  }
}

export { getActiveEvent, getActiveEventForPelada };
