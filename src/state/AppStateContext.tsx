import React, { createContext, useContext, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { AppState as RNAppState, Platform } from 'react-native';
import { usePathname } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { supabase } from '@/src/lib/supabase';
import { canalUnico } from '@/src/lib/realtime';
import { functionErrorMessage } from '@/src/lib/functionError';
import { comprarProGooglePlay } from '@/src/lib/googlePlayBilling';
import { confirmAction } from '@/src/lib/confirm';
import { ehRecusaDoBastao, fraseDaRecusa } from '@/src/lib/bastao';
import { reportError } from '@/src/lib/errorReporting';
import { SITE_URL } from '@/src/lib/site';
import { loadOrganizerPeladaIds, loadState, saveOrganizerPeladaIds, saveState } from './storage';
import { deleteMemberRemote, participanteMudou, pullHistoryPage, pullLatest, pullMyOrganizerPeladaIds, pullParcial, pullResumo, pushState } from './sync';
import { decidirPull, type Resumo } from '@/src/lib/syncIncremental';
import { appStateReducer, getActiveEvent, initialAppState } from './reducer';
import { effectiveSorteioOptions, isSubscriptionLive } from './proEntitlement';
import { useAuth } from './AuthContext';
import { orderForDraw } from '@/src/lib/drawOrder';
import { markFeedbackTrigger } from '@/src/lib/feedbackTriggers';
import { ARREPENDIMENTO_DIAS } from '@/src/components/pro/proCatalog';
import type { MatchEventType, Member, MemberTier, Participant, Pelada, PeladaEvent, PendingInvite, PlayerStatus } from './types';

// Screens where teammates are plausibly acting at the same moment (check-in,
// live score) — everywhere else (Ranking, Histórico, Financeiro, etc.) a
// missed live update just waits for the next explicit pull, so the Realtime
// socket doesn't need to stay open there. Shrinks how many concurrent
// connections the free tier's Realtime cap actually sees at once.
// A fila dos próximos times entrou aqui em 26/08: é uma tela em que o
// organizador FICA parado enquanto a rodada muda debaixo dele (gente chegando,
// time saindo de quadra), e sem o canal aberto ela só saía do lugar com um F5.
const LIVE_SYNC_ROUTES = new Set(['/roster', '/matchday', '/proximos-times']);

// Depois disso um push sem resposta é tratado como travado e o retry de
// reconexão pode tentar de novo. Folgado de propósito: numa rede ruim um push
// legítimo demora, e tentar cedo demais só gera par concorrente à toa.
const PUSH_STALL_MS = 30_000;

export type PeladaRole = 'dono' | 'diretoria' | 'membro' | null;

interface AppStateContextValue {
  state: ReturnType<typeof appStateReducer>;
  activePelada: Pelada | null;
  activeEvent: PeladaEvent | null;
  loaded: boolean;
  /** True quando a última tentativa de gravar no servidor falhou e a mudança
   *  ainda só existe neste aparelho. `pushState` engole erro de rede de
   *  propósito (o cache local é a camada de resiliência), mas sem isso exposto
   *  o usuário fazia uma ação, ela não subia, e nada na tela dizia. Volta a
   *  false sozinho quando o retry de reconexão consegue enviar. */
  hasUnsavedChanges: boolean;
  createPelada: (
    peladaName: string,
    date: string,
    hora: string,
    local: string,
    lat?: number,
    lon?: number
  ) => Promise<string | null>;
  /** Diretoria "abre" the week's round — sets date/local/capacidade/cutoff. */
  openPelada: (
    date: string,
    hora: string,
    local: string,
    capacidade?: number,
    cortePagamento?: string,
    lat?: number,
    lon?: number,
    horaFim?: string,
    capacidadeGoleiros?: number
  ) => Promise<string | null>;
  /** Cancels the currently scheduled round while keeping the pelada itself. */
  cancelOpenPelada: () => Promise<string | null>;
  /** dono (owner) / diretoria (co-owner) / membro (joined player) / null (no relation yet). */
  roleFor: (peladaId: string) => PeladaRole;
  /** Pelada Pro (comprada só pelo dono, mas destrava Financeiro/Mural/etc
   *  pra quem administra a pelada — dono e diretoria). Síncrono: RLS já
   *  deixa qualquer organizador ler a linha 'pelada' de subscriptions
   *  direto, sem precisar de RPC. */
  isPeladaPro: (peladaId: string) => boolean;
  /** Jogador Pro (perks pessoais da própria conta — trialing/active). */
  isMemberPro: () => boolean;
  /** Abre o Checkout hospedado da Asaas (navegador) pro escopo pedido.
   *  scope='pelada' só pode ser chamado pelo dono daquela pelada;
   *  scope='member' é sempre a própria conta. Retorna mensagem de erro,
   *  ou null se abriu com sucesso. */
  startCheckout: (scope: 'pelada' | 'member', scopeId: string) => Promise<string | null>;
  /** Cancela direto (a Asaas não tem Billing Portal hospedado). */
  cancelSubscription: (scope: 'pelada' | 'member', scopeId: string) => Promise<string | null>;
  /** Busca o estado real na Asaas e grava manualmente — recuperação pro caso
   *  de o webhook ter ficado desativado/fora do ar no momento do checkout. */
  resyncSubscription: (scope: 'pelada' | 'member', scopeId: string) => Promise<string | null>;
  selectPelada: (peladaId: string) => void;
  /** Dono only (enforced client-side; RLS currently also allows diretoria —
   *  see design note in PeladaSettingsModal). Cascades server-side to every
   *  related table (members/events/history/etc, all `on delete cascade`). */
  deletePelada: (peladaId: string) => Promise<string | null>;
  /** Convites por email pendentes pra este usuário — precisam de aceite
   *  explícito, não juntam sozinhos (achado 2026-08-20). */
  pendingInvites: PendingInvite[];
  acceptInvite: (inviteId: string) => Promise<string | null>;
  declineInvite: (inviteId: string) => Promise<string | null>;
  addParticipants: (names: string[]) => void;
  addMemberToEvent: (memberId: string) => void;
  setParticipantStatus: (memberId: string, status: PlayerStatus, motivo?: string) => Promise<string | null>;
  /** Dono/diretoria only — tira (ou devolve) este goleiro da disputa pela cota
   *  de gol NESTA rodada. Ver `.specs/features/goleiro-dispensado-por-rodada/`. */
  setParticipantGolDispensado: (memberId: string, dispensado: boolean) => Promise<string | null>;
  /** Dono/diretoria only — baixa da diária desta rodada. Escreve na mesma
   *  `diarista_pagamentos` do Financeiro, que é onde o estorno acontece. */
  setDiariaPaga: (memberId: string, paga: boolean) => Promise<string | null>;
  /** Dono/diretoria only — mensalista/diarista tier, only meaningful while
   *  the pelada's mensalistaMode is on. */
  setMemberTier: (memberId: string, tier: MemberTier) => Promise<string | null>;
  /** Bloqueio administrativo por pelada. A validação que impede confirmação
   * acontece no banco, não apenas nesta tela. */
  setMemberBlocked: (memberId: string, blocked: boolean) => Promise<string | null>;
  renameMember: (memberId: string, name: string) => void;
  removeParticipant: (memberId: string) => void;
  /** Devolve a mensagem de erro, ou null se apagou de verdade. */
  deleteMember: (memberId: string) => Promise<string | null>;
  renamePelada: (name: string) => void;
  updatePeladaDefaults: (defaults: {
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
  }) => Promise<string | null>;
  /** Goleiro-conta-no-sorteio, mas editável mesmo com a pelada rolando
   *  (updatePeladaDefaults trava fora do status 'rascunho') — só esse
   *  campo, pra ligar/desligar em cima da hora sem precisar reabrir Config
   *  antes da rodada começar. */
  setGoleiroModeLive: (enabled: boolean) => Promise<string | null>;
  /** "Adiar pelada" — moves an already-open round's date/hora without
   *  cancel+recreate (postpone_event RPC; fires a round_postponed notif). */
  postponeEvent: (eventId: string, newDate: string, newHora?: string) => Promise<string | null>;
  updateEvent: (
    date: string,
    hora: string,
    local: string,
    lat?: number,
    lon?: number
  ) => void;
  startMatchDay: () => Promise<string | null>;
  undoStartMatchDay: () => Promise<string | null>;
  /** Encerramento automático prompt: push hora_fim back instead of letting
   *  the grace period archive a round that's still genuinely rolling. */
  extendHoraFim: (minutes: number) => void;
  /** Resolves only once the flip is confirmed server-side (direct targeted
   *  write + authoritative pull) — lets the UI hold a loading state open
   *  until the value is truly settled, instead of a fixed-timeout mask. */
  togglePresente: (memberId: string) => Promise<string | null>;
  toggleForaDaRotacao: (memberId: string) => void;
  /** dono/diretoria only — full new arrival order after a drag-to-reorder in
   *  the check-in list. */
  reorderChegada: (orderedMemberIds: string[]) => void;
  setTeamSize: (teamSize: number) => void;
  /** PTE-04 — grava a fila de próximos times montada à mão. `null` devolve a
   *  fila ao motor. */
  setProximosTimes: (teams: string[][] | null) => void;
  /** PTE-07 — tranca (ou destranca) o time da fila formado por estes membros.
   *  Trancado, o bloco não muda mais: nem por lote, nem pelo "voltar pra
   *  sugestão do sorteio". */
  alternarTrancaProximoTime: (membros: string[]) => void;
  /** goalkeeperMemberIds: pelada members tagged posicao='goleiro' (fetched
   *  by the caller — profiles live outside AppState). Only used when the
   *  pelada's goleiroMode is on; ignored otherwise. */
  /** eligibility: 'presente' (default) is match-day check-in — only players
   *  physically checked in. 'confirmado' is for organizing teams ahead of
   *  match day, before anyone's checked in — anyone who paid/confirmed is
   *  eligible regardless of presença. */
  drawTeams: (goalkeeperMemberIds?: Set<string>, skillRatings?: Map<string, number>, eligibility?: 'presente' | 'confirmado') => void;
  startMatch: (durationSeconds: number) => void;
  pauseMatch: () => void;
  resumeMatch: () => void;
  endMatchTime: () => void;
  /** Acrescenta tempo à partida. Depois do apito, reabre o cronômetro com o
   *  acréscimo — a prorrogação da quadra. */
  addMatchTime: (seconds: number) => void;
  logMatchEvent: (memberId: string, eventType: MatchEventType) => void;
  /** O vencedor fica em quadra com o time inteiro, goleiro incluído. Só o
   *  goleiro de quem perdeu volta pro pool e entra no rodízio. */
  /** `goalkeeperMemberIds` só é necessário quando existe fila de próximos
   *  times montada à mão (PTE-04): o time que entra é escalado dentro do
   *  próprio RECORD_RESULT e precisa saber quem começa no gol. */
  recordResult: (winnerTeamId: 'A' | 'B', goalkeeperMemberIds?: Set<string>) => void;
  /** Empate — both teams go back to the queue for a full redraw. */
  recordTie: () => void;
  /** Clears a just-drawn team back to the pool so it can be redrawn — no-op once the match starts. */
  undoDraw: (teamId: 'A' | 'B') => void;
  /** Mid-match substitution. inMemberId omitted = leaves the team a player
   *  short, no one comes in. markForaDaRotacao = a real injury (excludes
   *  from future sorteios this round) vs just resting (back to the queue). */
  substituteParticipant: (outMemberId: string, inMemberId: string | undefined, markForaDaRotacao: boolean) => void;
  /** Manual pick into an empty team slot, bypassing sorteio priority. */
  assignParticipantToTeam: (memberId: string, teamId: 'A' | 'B') => void;
  /** Move alguém para um time com vaga, venha ele da fila ou do outro time. */
  moveParticipantToTeam: (memberId: string, teamId: 'A' | 'B', asGoalkeeper?: boolean) => void;
  /** Commits a hand-edited "próximo time (prévia)" straight to a team.
   *  `goalkeeperMemberId` diz qual dos ids ocupa a vaga do gol — sem ele o
   *  reducer adivinha pela posição na lista e o time pode entrar sem goleiro
   *  (ou com um jogador de linha pinado como um). */
  assignTeamManual: (
    teamId: 'A' | 'B',
    memberIds: string[],
    eligibility?: 'presente' | 'confirmado',
    goalkeeperMemberId?: string
  ) => Promise<string | null>;
  /** Times fixos: tags/untags which pre-organized group a still-unassigned confirmado belongs to. */
  setParticipantGroup: (memberId: string, groupLabel: number | null) => void;
  /** Times fixos: quantos times a organização prévia está montando. */
  setPreOrganizedTeamCount: (count: number) => void;
  /** Times fixos: moves a whole tagged group onto A/B in one shot, filling the
   *  team's keeper slot with the first checked-in goleiro still free. */
  applyGroupToTeam: (groupLabel: number, teamId: 'A' | 'B', goalkeeperMemberIds?: Set<string>, borrowedMemberIds?: string[]) => void;
  /** Times fechados (TF-13): reescreve a ordem da fila de times na sequência pedida. */
  reorderTeamQueue: (orderedGroupLabels: number[]) => void;
  swapParticipants: (memberIdA: string, memberIdB: string) => void;
  resetGamesPlayed: () => void;
  /** Archives the round server-side (source of truth for history/voting) before archiving locally. Returns an error message, or null on success. */
  finishPelada: () => Promise<string | null>;
  refreshFromRemote: () => Promise<void>;
  /** Busca a próxima página global de rodadas antigas. `false` = não há mais dados. `null` = a rede falhou (tentar de novo). */
  loadOlderHistory: () => Promise<boolean | null>;
  /** Fase 2: any member brings a guest into the current round via the
   *  add_guest RPC (regular members can't write `members` directly). Guest
   *  joins as a normal diarista — no login, purged when the round archives.
   *  Returns the new member's id on success (lets the caller immediately
   *  offer rating/posição for canManage callers), or an error message. */
  addGuest: (name: string) => Promise<{ memberId: string | null; error: string | null }>;
}

const AppStateContext = createContext<AppStateContextValue | null>(null);

function clientId(): string {
  return globalThis.crypto?.randomUUID?.() ?? 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}



export function AppStateProvider({ children }: { children: React.ReactNode }) {
  const { session, loaded: authLoaded } = useAuth();
  const userId = session?.user.id ?? null;
  const [state, rawDispatch] = useReducer(appStateReducer, initialAppState);
  // A pull that was already querying the server before a local action (marcar
  // pelada, tô dentro, cancelar...) fired can still resolve AFTER that
  // action's own optimistic dispatch — its snapshot was taken before the
  // change, so applying it flips the UI back to the old value for a moment
  // ("bugando") until the next pull (triggered by the action's own write
  // landing) corrects it again. Stamping every non-HYDRATE dispatch here lets
  // pullRemoteRaw compare against its own start time and skip applying a
  // response that's provably older than the user's latest local action,
  // instead of relying on response ARRIVAL order.
  const lastLocalMutationAtRef = useRef(0);
  // True from the moment a local action is dispatched until the push carrying
  // it succeeds. The timestamp above only catches a pull whose REQUEST predates
  // the action; it can't catch the far more common race where the action is
  // dispatched and a pull starts right after but before the (useEffect-driven,
  // post-paint) push has even been created — that pull legitimately reads
  // "older" server data and its HYDRATE silently reverted the change the user
  // just made (e.g. editing capacidade from 23 to 25 and seeing 23 come back).
  const hasUnpushedLocalChangeRef = useRef(false);
  // Ligado quando um pull foi descartado por haver mudança local em voo. O
  // `pullRemote` usa isso pra tentar de novo em vez de deixar a tela parada
  // até o próximo evento — que pode nunca vir.
  const stalePullRef = useRef(false);
  // Quantas ações locais já foram despachadas. O push guarda esse número no
  // momento em que nasce e só libera o hydrate se ele não tiver mudado até a
  // resposta chegar — sem isso, duas edições em sequência rápida geram dois
  // pushes concorrentes e o sucesso do MAIS ANTIGO limpava a trava enquanto o
  // push da edição mais nova ainda estava em voo, reabrindo a mesma janela de
  // reversão silenciosa que a trava existe pra fechar.
  const localMutationSeqRef = useRef(0);
  // Espelho em state do ref acima, só pro que a UI precisa saber: "tem coisa
  // que não subiu". Ref não re-renderiza, então o banner não veria a mudança.
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  // Incrementado quando a conexão volta com algo pendente. Entra na lista de
  // dependências do efeito de push só pra reexecutá-lo: sem isso, um push que
  // falhou por rede só era tentado de novo quando o usuário fazia OUTRA ação,
  // e quem só editou uma coisa e guardou o celular perdia a alteração.
  const [pushRetryTick, setPushRetryTick] = useState(0);
  // Identidade do push mais recente. `seqAtPushStart` sozinho não basta: ele
  // distingue EDIÇÕES diferentes, mas o retry de reconexão pode criar um
  // segundo push pra MESMA edição (mesma seq) enquanto o primeiro ainda está
  // em voo. Aí o sucesso do mais antigo destravava o hydrate enquanto o mais
  // novo ainda podia falhar, deixando a alteração só no aparelho sem trava e
  // sem aviso. Só o push mais recente tem direito de destravar.
  const pushGenerationRef = useRef(0);
  // Quando o push atual começou (0 = nenhum em voo). O retry não cria outro por
  // cima de um push em andamento — evita o par concorrente em vez de só
  // remediar o efeito dele. É timestamp e não booleano de propósito: `fetch`
  // não tem timeout no React Native, então uma conexão pendurada deixaria um
  // booleano preso em `true` pra sempre e mataria o retry justamente na quadra
  // sem sinal, que é onde ele precisa funcionar. Esse projeto já levou essa
  // mordida uma vez (`b600d7c`, "signOut podia travar pra sempre sem erro
  // nenhum"). Passado o limite, o push é dado como travado e o retry volta a
  // valer; se aquele fantasma responder depois, a checagem de geração impede
  // que ele mexa em qualquer trava.
  const pushStartedAtRef = useRef(0);
  function dispatch(action: Parameters<typeof rawDispatch>[0]) {
    // Só carimba "tem mudança local sem push" quando a ação MUDA algo. Ação
    // no-op (sortear com times cheios, desfazer sem time, deep link de pelada
    // apagada) não gera push, e a trava ficava de pé: todo pull remoto era
    // descartado como velho até o próximo foco do app — check-ins e
    // resultados dos outros aparelhos paravam de aparecer.
    if (action.type !== 'HYDRATE') {
      const atual = stateRef.current ?? state;
      if (appStateReducer(atual, action) !== atual) {
        lastLocalMutationAtRef.current = Date.now();
        hasUnpushedLocalChangeRef.current = true;
        localMutationSeqRef.current += 1;
      }
    }
    rawDispatch(action);
  }
  const [loaded, setLoaded] = useState(false);
  // Peladas where the current user is diretoria (co-owner, not the dono) — used
  // for role gating. Refreshed alongside the remote pull.
  const [organizerPeladaIds, setOrganizerPeladaIds] = useState<Set<string>>(new Set());
  const [pendingInvites, setPendingInvites] = useState<PendingInvite[]>([]);

  async function refreshPendingInvitesOuRemove(inviteId: string) {
    try {
      await refreshPendingInvites();
    } catch {
      setPendingInvites((prev) => prev.filter((i) => i.id !== inviteId));
    }
  }
  async function refreshPendingInvites() {
    const { data, error } = await supabase.rpc('list_my_pending_invites');
    if (error) throw error;
    setPendingInvites(
      (data ?? []).map((row: { id: string; pelada_id: string; pelada_name: string; invited_at: string }) => ({
        id: row.id,
        peladaId: row.pelada_id,
        peladaName: row.pelada_name,
        invitedAt: row.invited_at,
      }))
    );
  }

  // Mirrors the freshest activePeladaId so async callbacks (which capture a stale
  // `state` from their defining render) can still preserve the current selection.
  const activePeladaIdRef = useRef<string | null>(null);
  // Espelha o state mais recente. `commitConfirmed` precisa do estado no
  // momento do TOQUE, não do render que criou a função: entre dois toques
  // rápidos o closure ainda carrega o state antigo, e reverter pra ele
  // desfaria também a ação anterior, que talvez tenha dado certo.
  const stateRef = useRef<ReturnType<typeof appStateReducer> | null>(null);
  // Quem está logado AGORA. Um pull em voo precisa comparar contra isto antes
  // de hidratar: entre o início e a resposta, o usuário pode ter saído ou
  // trocado de conta.
  const userIdRef = useRef<string | null | undefined>(undefined);
  // Fila de uma via pras ações confirmadas. Sem isso, dois toques próximos
  // são absorvidos por UM push só (o efeito coalesce pelo state final) e as
  // duas chamadas ficam esperando a MESMA promessa — se falhar, as duas
  // tentam reverter, cada uma pra um ponto diferente, e o resultado depende
  // de quem chega primeiro. Serializar troca um pouco de resposta por
  // previsibilidade, que é o ponto de uma escrita confirmada.
  const confirmedQueueRef = useRef<Promise<unknown>>(Promise.resolve());
  const realtimeRefreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Every action handler pulls fresh state right after its own write, AND the
  // realtime subscription independently schedules its own pull once it sees
  // that same write land — two uncoordinated full-state fetches in flight at
  // once, racing to dispatch HYDRATE. Whichever happens to resolve second
  // wins even if it started first, so the UI could flip to a stale snapshot
  // right after showing the fresh one — read as "tô dentro" flickering on
  // self check-in, or the round briefly bouncing back to the confirmation
  // screen right after "Começar Pelada". Coalescing every call through here
  // means only one pull is ever in flight; a call that arrives while one is
  // already running just queues a single follow-up pull instead of firing a
  // second one to race against it.
  const pullInFlightRef = useRef<Promise<void> | null>(null);
  const pullQueuedRef = useRef(false);
  // Tracks the in-flight upload of the active pelada's own snapshot. A realtime
  // pull triggered by that very write must wait for it to finish — otherwise the
  // pull can land mid-upload (e.g. event row updated but its participants not yet)
  // and hydrate the UI with a stale value, which then flips back once the next
  // realtime event fires. That round-trip is what read as "check-in piscando".
  const pendingPushRef = useRef<Promise<string | null> | null>(null);
  // A remote hydrate must update the cache/UI, never be written straight back
  // as a new snapshot. Re-pushing it created a race where an older device could
  // overwrite a freshly paid/confirmed participant.
  // Guarda O ESTADO que não deve gerar push, não um "pule o próximo".
  //
  // Como booleano, quem consumia era "o próximo efeito que rodar" — e não
  // necessariamente o do hydrate que ligou a flag. Com o batching do React, um
  // pull resolvendo no mesmo tick de um toque do usuário vira UM render só: o
  // efeito pulava, e a mudança do usuário nunca era enviada, ficando a trava de
  // hydrate de pé até um retry de reconexão. Comparando por identidade, só o
  // estado hidratado é pulado.
  const skipPushForStateRef = useRef<ReturnType<typeof appStateReducer> | null>(null);
  // Reference-identity baseline of "what the server already has", refreshed after
  // every successful pull/push. The reducer's map/filter helpers only allocate a
  // new object for the member/event an action actually touches — everyone else in
  // the array keeps their exact prior reference — so comparing by `!==` against
  // this baseline cheaply tells us which rows THIS device actually changed, without
  // instrumenting every action. Only those get pushed; untouched rows are never
  // re-uploaded, so a device that's simply behind on pulling someone else's edit
  // can no longer stomp it by pushing its whole (stale) snapshot back out. Real bug
  // this fixed: a member's tier flipping back, or another device's fresh
  // confirmations disappearing, whenever any unrelated local change fired a push.
  const syncedMembersRef = useRef<Map<string, Member>>(new Map());
  const syncedEventsRef = useRef<Map<string, PeladaEvent>>(new Map());
  // Same idea, one level deeper: an event's OWN fields (local/hora/capacidade...)
  // changing gives the event object a new reference too, which would otherwise
  // make syncedEventsRef treat its participants as dirty by association even
  // though nobody touched them here — pushState would then "reconcile" (upsert +
  // prune) participants from this device's possibly-stale copy. Tracked
  // separately so only an event whose `.participants` array itself changed gets
  // that treatment.
  const syncedEventParticipantsRef = useRef<Map<string, Participant[]>>(new Map());
  // Same idea for the pelada row itself (settings, name, valores...) — a stale
  // device pushing after an unrelated local change used to always re-upsert the
  // whole pelada, so two organizers editing different settings on different
  // devices could have one silently overwrite the other's fresher edit.
  const syncedPeladasRef = useRef<Map<string, Pelada>>(new Map());
  // Resumo do último pull APLICADO (`sync_mudancas()`), com o dono dele. É a
  // referência do pull incremental: o próximo pull compara o resumo novo com
  // este e decide entre não buscar nada, buscar só a tabela que mudou, ou
  // reler tudo. Só avança quando a hidratação de fato aconteceu — um pull
  // descartado como stale NÃO avança, senão a mudança descartada viraria
  // "nada mudou" pra sempre. Guardar o userId junto impede que o resumo de
  // uma conta sirva de referência pra outra depois de trocar de login.
  const resumoAplicadoRef = useRef<{ userId: string; resumo: Resumo } | null>(null);
  useEffect(() => {
    activePeladaIdRef.current = state.activePeladaId;
  }, [state.activePeladaId]);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);
  useEffect(() => {
    userIdRef.current = userId;
  }, [userId]);

  /** Reconciles with remote while keeping the current pelada selected (remote pull carries no active-selection of its own). */
  async function pullRemoteRaw(preferredActiveId: string | null) {
    const pullStartedAt = Date.now();
    // De quem é este pull. Sem isso, sair da conta (ou trocar de conta) com um
    // pull em voo fazia o resultado ANTIGO ser hidratado por cima do estado já
    // limpo — e o efeito que persiste o estado gravava os dados da conta
    // anterior sob a chave da conta NOVA.
    const pullUserId = userId;
    // auto_open_peladas/auto_close_peladas eram chamadas daqui a cada pull, como
    // substituto oportunista de um pg_cron que este projeto não tinha. Duas
    // coisas mudaram desde então: o pg_cron passou a rodar as duas de minuto em
    // minuto no servidor (job auto-open-close-checks), e o endurecimento de
    // 21/08 (20260821010000_security_hardening_pre_launch) revogou o `execute`
    // delas para contas logadas — elas são `security definer`, varrem a
    // plataforma inteira e não checam quem chamou, então pelo cliente davam pra
    // encerrar rodada de pelada alheia.
    //
    // O que sobrou até 26/08 foram duas chamadas condenadas a 403 em TODO pull,
    // ainda por cima aguardadas antes de seguir. E o try/catch em volta nunca
    // pegou nada: o supabase-js devolve `{ error }` em vez de lançar, então o
    // reportError jamais disparou e o 403 só aparecia no console do navegador.
    //
    // Mesmo motivo pelo qual check_encerramento_warning/check_mercado_results/
    // check_payment_reminders/check_birthdays já tinham saído daqui antes.
    // Let our own pending snapshot upload land first — a call site that
    // dispatches a local optimistic action (OPEN_PELADA, CANCEL_OPEN_PELADA...)
    // and immediately calls refreshFromRemote() right after (e.g. OpenPeladaModal's
    // onOpen) used to race this read against that action's own debounced
    // pushState effect. Whichever the server saw last won — if the read landed
    // first, it hydrated the UI back to the pre-dispatch snapshot for a moment
    // until the next pull corrected it, which read as the screen flickering
    // right after "Marcar pelada" ("indo e voltando"). Checked here (not at
    // the top of this function) because the effect that populates
    // pendingPushRef only runs after React re-renders from the dispatch —
    // the auto_open/auto_close round-trip above already gives it time to do
    // that, so by now it's reliably set if a push is coming. Same fix the
    // realtime-triggered pull (scheduleRemotePull, above) already relies on.
    if (pendingPushRef.current) await pendingPushRef.current;
    // Independent reads — run together instead of one after the other so
    // dono/diretoria role resolution (which gates every management button)
    // doesn't add its own extra round-trip on top of the main data pull.
    //
    // O resumo vem ANTES dos dados de propósito: uma escrita que aterrissar
    // entre o resumo e a leitura entra nos dados de agora E ainda aparece como
    // "mudou" no próximo resumo — o erro é sempre pro lado de reler a mais,
    // nunca a menos.
    const resumoAnterior =
      resumoAplicadoRef.current && resumoAplicadoRef.current.userId === pullUserId
        ? resumoAplicadoRef.current.resumo
        : null;
    const [resumoAtual, organizerIds] = await Promise.all([
      pullResumo(),
      userId
        ? pullMyOrganizerPeladaIds(userId).catch(() => null) // null = keep last known-good set below
        : Promise.resolve(null),
    ]);
    // Nada mudou → nada a buscar. Mudou só tabela quente → busca parcial.
    // Mudou histórico/votação/assinatura, resumo indisponível, primeiro pull,
    // ou a parcial desistiu (null) → releitura completa, a rede de sempre.
    const decisao = decidirPull(resumoAnterior, resumoAtual);
    let remote: Awaited<ReturnType<typeof pullLatest>> = null;
    if (decisao.tipo === 'parcial' && stateRef.current) {
      remote = await pullParcial(stateRef.current, decisao.tabelas, resumoAnterior!.agora);
    }
    if (decisao.tipo === 'completo' || (decisao.tipo === 'parcial' && !remote)) {
      remote = await pullLatest();
    }
    // A local action (OPEN_PELADA, CANCEL_OPEN_PELADA, self check-in, ...)
    // dispatched its own optimistic update AFTER this pull's request went
    // out — this snapshot was captured before that change, so applying it
    // now would flip the UI back to the old value. Drop it: the write that
    // caused the local dispatch will land server-side and trigger its own
    // fresh pull (explicit or via the realtime echo) shortly after.
    // ...or a local change that hasn't been pushed yet at all: its push is
    // created by a useEffect (post-paint), so a pull started in that window
    // reads server data that legitimately predates the change and would
    // revert it. Waiting for the push (below, and at pendingPushRef above)
    // only helps once that push object exists; this covers the gap before it.
    const isStale = lastLocalMutationAtRef.current > pullStartedAt || hasUnpushedLocalChangeRef.current;
    // Descartar é certo (aplicar reverteria a ação local), mas até 2026-08-22
    // NADA reagendava: o pull morria aqui e a tela só se corrigia no próximo
    // evento realtime ou num restart do app. Quando o evento descartado era o
    // ÚLTIMO da rajada, não vinha próximo — foi assim que um check-in sumiu da
    // lista do organizador no UAT e só voltou reabrindo o PWA. Quem reagenda é
    // o `pullRemote`, que lê esta marca.
    if (isStale) stalePullRef.current = true;
    // Trocou de conta (ou saiu) enquanto este pull estava em voo: o resultado
    // pertence a OUTRO usuário. Aplicar aqui misturaria as contas e ainda
    // gravaria os dados antigos sob a chave da conta nova.
    if (userIdRef.current !== pullUserId) return;
    if (remote && !isStale) {
      const activePeladaId = remote.peladas.some((p) => p.id === preferredActiveId)
        ? preferredActiveId
        : remote.peladas[0]?.id ?? null;
      for (const p of remote.peladas) syncedPeladasRef.current.set(p.id, p);
      for (const m of remote.members) syncedMembersRef.current.set(m.id, m);
      for (const e of remote.events) {
        syncedEventsRef.current.set(e.id, e);
        syncedEventParticipantsRef.current.set(e.id, e.participants);
      }
      // pullLatest() only returns the newest HISTORY_PAGE_SIZE rounds — a plain
      // overwrite here would silently drop any older page the user already
      // pulled in via "Carregar mais rodadas" (loadOlderHistory) every time this
      // runs, which is constantly (after every write, and on every realtime
      // event from any device in the pelada). Keep remote's fresh copy of what
      // it did return, and re-append whatever older history/aggregates are only
      // in the current snapshot so paginated-in rounds don't disappear mid-use.
      const keepOlder = <T extends { historyId: string }>(remoteList: T[], currentList: T[]) => {
        const inRemote = new Set(remoteList.map((item) => item.historyId));
        return [...remoteList, ...currentList.filter((item) => !inRemote.has(item.historyId))];
      };
      const remoteHistoryIds = new Set(remote.history.map((h) => h.id));
      const hidratado = {
        ...remote,
        activePeladaId,
        history: [...remote.history, ...state.history.filter((h) => !remoteHistoryIds.has(h.id))],
        voteAverages: keepOlder(remote.voteAverages, state.voteAverages),
        vetoCounts: keepOlder(remote.vetoCounts, state.vetoCounts),
        voteProgress: keepOlder(remote.voteProgress, state.voteProgress),
        voteCompletions: keepOlder(remote.voteCompletions, state.voteCompletions),
      };
      skipPushForStateRef.current = hidratado;
      dispatch({ type: 'HYDRATE', state: hidratado });
    }
    // A referência do incremental só avança quando o estado local ficou de
    // fato igual ao servidor: hidratou agora, ou o resumo disse "nada mudou"
    // desde a última hidratação. Pull descartado (stale) ou falho não avança —
    // a diferença continua aparecendo no próximo resumo até ser aplicada.
    if (!isStale && resumoAtual && pullUserId && (remote || decisao.tipo === 'nada')) {
      resumoAplicadoRef.current = { userId: pullUserId, resumo: resumoAtual };
    }
    if (organizerIds) {
      setOrganizerPeladaIds(new Set(organizerIds));
      if (userId) void saveOrganizerPeladaIds(userId, organizerIds);
    }
  }

  /** Every caller in this file should use this instead of pullRemoteRaw
   *  directly — see pullInFlightRef's comment above for why. */
  async function pullRemote(preferredActiveId: string | null) {
    if (pullInFlightRef.current) {
      pullQueuedRef.current = true;
      return pullInFlightRef.current;
    }
    const run = (async () => {
      // Teto baixo de propósito: se o push local continuar falhando, a trava
      // de hydrate segue de pé e toda tentativa seria descartada de novo —
      // insistir viraria laço. Três tentativas cobrem a janela real (o push
      // nasce num efeito pós-paint e costuma resolver em menos de um segundo).
      let tentativasStale = 0;
      do {
        pullQueuedRef.current = false;
        stalePullRef.current = false;
        await pullRemoteRaw(preferredActiveId);
        if (stalePullRef.current && tentativasStale < 3) {
          tentativasStale += 1;
          // Esperar o push que causou o descarte: enquanto ele não confirma, a
          // trava continua de pé e a próxima tentativa cairia no mesmo lugar.
          if (pendingPushRef.current) await pendingPushRef.current.catch(() => {});
          await new Promise((resolve) => setTimeout(resolve, 600 * tentativasStale));
          pullQueuedRef.current = true;
        }
      } while (pullQueuedRef.current);
    })().finally(() => {
      pullInFlightRef.current = null;
    });
    pullInFlightRef.current = run;
    return run;
  }

  useEffect(() => {
    if (!authLoaded) return;

    if (!userId) {
      // Logged out — nothing to show, and nothing of the previous session should linger.
      dispatch({ type: 'HYDRATE', state: initialAppState });
      setOrganizerPeladaIds(new Set());
      setLoaded(true);
      return;
    }

    setLoaded(false);
    (async () => {
      const [persisted, persistedOrganizerIds] = await Promise.all([
        loadState(userId),
        loadOrganizerPeladaIds(userId),
      ]);
      const hasCachedState = !!persisted;
      if (persisted) {
        // Seed the dirty-tracking baseline from the cache too, not just from a
        // network pull — otherwise `loaded` flips true with this (possibly
        // stale, from a previous session) snapshot before pullRemote below
        // resolves, and every cached member/event reads as "dirty" against an
        // empty baseline, pushing the whole stale cache out ahead of the
        // corrective pull.
        for (const p of persisted.peladas) syncedPeladasRef.current.set(p.id, p);
        for (const m of persisted.members) syncedMembersRef.current.set(m.id, m);
        for (const e of persisted.events) {
          syncedEventsRef.current.set(e.id, e);
          syncedEventParticipantsRef.current.set(e.id, e.participants);
        }
        dispatch({ type: 'HYDRATE', state: persisted });
      } else dispatch({ type: 'HYDRATE', state: initialAppState });
      // Renders dono/diretoria-gated buttons from last-known-good immediately;
      // pullRemote below reconciles with the network shortly after.
      setOrganizerPeladaIds(new Set(persistedOrganizerIds));

      // A returning player should enter with the last known-good local state
      // immediately. Waiting for the complete Supabase snapshot here blocks
      // the first route behind every pelada, event and history query, making
      // the app feel heavy even when nothing changed. The reconciliation below
      // still runs before long and remains authoritative; a first-time/offline
      // user, who has no cache to display, keeps the normal loading state.
      if (hasCachedState) setLoaded(true);

      // List (don't auto-join) pending email invites for this account — a
      // convidado precisa aceitar de propósito, não vira membro só por ter
      // sido digitado por alguém (achado 2026-08-20). Best-effort.
      try {
        await refreshPendingInvites();
      } catch (error) {
        void reportError(error, { source: 'AppStateContext.refreshPendingInvites' });
        // offline or transient — next login retries; not fatal to app load
      }

      // Local cache is per-user already, but still reconcile with remote (RLS
      // scopes results to this user's own + co-owned peladas) so a second
      // device or a newly-added "diretoria" pelada shows up on login. Keep whatever
      // pelada was last selected locally instead of dropping back to the list.
      try {
        await pullRemote(persisted?.activePeladaId ?? null);
      } finally {
        // `setLoaded` PRECISA acontecer mesmo se o pull lançar. Sem o
        // `finally`, uma falha transitória no primeiro login de um aparelho
        // novo (sem cache) deixava `loaded` em false para sempre: o app
        // ficava no spinner, sem erro e sem saída além de matar o processo.
        if (!hasCachedState) setLoaded(true);
      }
    })();
  }, [authLoaded, userId]);

  // Free tier caps concurrent Realtime connections platform-wide (not per
  // pelada) — an app left open in the background (screen locked, user
  // switched apps) held its channel open indefinitely before this, spending
  // a connection slot for zero benefit. Tying the channel's lifetime to
  // foreground/background frees the slot the moment the app isn't actually
  // being looked at, without changing behavior while it's in use.
  const [isForeground, setIsForeground] = useState(RNAppState.currentState === 'active');
  useEffect(() => {
    const sub = RNAppState.addEventListener('change', (next) => setIsForeground(next === 'active'));
    return () => sub.remove();
  }, []);

  // Realtime only needs to be connected while both are true: app in
  // foreground AND on a screen where a live update from a teammate actually
  // matters right now (see LIVE_SYNC_ROUTES above).
  const pathname = usePathname();
  const shouldSync = isForeground && LIVE_SYNC_ROUTES.has(pathname);

  // The channel is closed the rest of the time (background, or any other
  // screen) — nothing it would have caught got missed silently, catch up
  // with one pull the moment either condition becomes true again.
  const wasSyncingRef = useRef(shouldSync);
  useEffect(() => {
    if (shouldSync && !wasSyncingRef.current && userId) void pullRemote(activePeladaIdRef.current);
    wasSyncingRef.current = shouldSync;
  }, [shouldSync, userId]);

  // Scope Realtime to what this user can actually see. Supabase's
  // `postgres_changes` filter is a single Postgres `= ANY`/`IN` check, capped
  // at 100 values — plenty for one user's own peladas/events/history. Without
  // a filter, a write to ANY pelada on the whole platform reschedules a full
  // pull on EVERY connected client, not just members of that pelada — fine at
  // friend-group scale, but the fan-out (online users × platform-wide writes)
  // is the first thing to saturate the free tier's realtime/query budget as
  // more independent peladas come online at once. `.slice(-100)` keeps the
  // most recently created ids (sync.ts fetches in ascending created_at order)
  // when a user has more than 100 events/history rows — live sync on very old
  // archived rounds isn't needed anyway.
  const peladaIdsKey = useMemo(
    () => [...new Set(state.peladas.map((p) => p.id))].slice(-100).sort().join(','),
    [state.peladas]
  );
  const eventIdsKey = useMemo(
    () => [...new Set(state.events.map((e) => e.id))].slice(-100).sort().join(','),
    [state.events]
  );
  const historyIdsKey = useMemo(
    () => [...new Set(state.history.map((h) => h.id))].slice(-100).sort().join(','),
    [state.history]
  );

  // Keep every signed-in device in sync. A database change only schedules one
  // consolidated pull, so a batch of writes (event + participants) never
  // causes a flurry of full reloads.
  useEffect(() => {
    if (!userId || !shouldSync) return;
    const peladaIds = peladaIdsKey ? peladaIdsKey.split(',') : [];
    if (peladaIds.length === 0) return; // nothing loaded yet — re-runs once the first pull hydrates peladas

    const scheduleRemotePull = () => {
      if (realtimeRefreshTimerRef.current) clearTimeout(realtimeRefreshTimerRef.current);
      realtimeRefreshTimerRef.current = setTimeout(() => {
        realtimeRefreshTimerRef.current = null;
        void (async () => {
          // Let our own pending upload land first so the pull never hydrates
          // over it with a half-written snapshot.
          if (pendingPushRef.current) await pendingPushRef.current;
          await pullRemote(activePeladaIdRef.current);
        })();
      }, 350);
    };

    const eventIds = eventIdsKey ? eventIdsKey.split(',') : [];
    const historyIds = historyIdsKey ? historyIdsKey.split(',') : [];
    const peladaFilter = `id=in.(${peladaIds.join(',')})`;
    const peladaScopedFilter = `pelada_id=in.(${peladaIds.join(',')})`;

    // `canalUnico` e nao `supabase.channel(nome)`: o cliente do Supabase
    // guarda canal por NOME, e este effect re-roda toda vez que a lista de
    // peladas/eventos/historico muda. O `removeChannel` do cleanup e
    // assincrono, entao o effect novo pedia o mesmo nome e recebia de volta o
    // objeto ANTIGO, ja com `subscribe()` chamado — e o `.on()` seguinte
    // estourava ("cannot add postgres_changes callbacks after subscribe").
    // Resultado: o sync ao vivo morria calado, e a chegada de um jogador so
    // aparecia no outro aparelho depois de recarregar. Ver src/lib/realtime.ts.
    let builder = canalUnico(`pelada-sync-${userId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'peladas', filter: peladaFilter }, scheduleRemotePull)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'members', filter: peladaScopedFilter }, scheduleRemotePull)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'events', filter: peladaScopedFilter }, scheduleRemotePull)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'pelada_history', filter: peladaScopedFilter }, scheduleRemotePull);
    if (eventIds.length > 0) {
      builder = builder.on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'event_participants', filter: `event_id=in.(${eventIds.join(',')})` },
        scheduleRemotePull
      );
    }
    if (historyIds.length > 0) {
      const historyFilter = `history_id=in.(${historyIds.join(',')})`;
      builder = builder.on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'pelada_history_participants', filter: historyFilter },
        scheduleRemotePull
      );
      // Votação do Tribunal: sem estas duas, a tela de votação só mostrava
      // gente nova votando depois de recarregar a página inteira — logo a
      // tela que o pessoal fica olhando enquanto a votação corre. Mesmo
      // filtro por history_id das demais, então nada de tráfego de rodada
      // que não seja desta conta.
      builder = builder.on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'pelada_votes', filter: historyFilter },
        scheduleRemotePull
      );
      builder = builder.on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'pelada_vote_completions', filter: historyFilter },
        scheduleRemotePull
      );
    }
    const channel = builder.subscribe();

    return () => {
      if (realtimeRefreshTimerRef.current) clearTimeout(realtimeRefreshTimerRef.current);
      void supabase.removeChannel(channel);
    };
  }, [userId, peladaIdsKey, eventIdsKey, historyIdsKey, shouldSync]);

  // Reenvia sozinho o que ficou sem subir quando a conexão volta. `pushState`
  // engole erro de rede de propósito, e até aqui a única coisa que provocava
  // uma nova tentativa era o usuário fazer outra ação — quem editou uma coisa
  // só, viu falhar e guardou o celular ficava com a mudança presa no aparelho.
  // Só dispara quando há de fato algo pendente; sem isso, todo retorno de
  // foreground viraria um push redundante.
  useEffect(() => {
    if (!loaded || !userId) return;
    const retryIfPending = () => {
      if (!hasUnpushedLocalChangeRef.current) return;
      // Já tem push em voo carregando isso: deixa terminar, não cria outro.
      const startedAt = pushStartedAtRef.current;
      if (startedAt > 0 && Date.now() - startedAt < PUSH_STALL_MS) return;
      setPushRetryTick((tick) => tick + 1);
    };

    if (Platform.OS === 'web') {
      window.addEventListener('online', retryIfPending);
      window.addEventListener('focus', retryIfPending);
      return () => {
        window.removeEventListener('online', retryIfPending);
        window.removeEventListener('focus', retryIfPending);
      };
    }
    // No nativo não há evento de rede sem NetInfo, então o gatilho é o app
    // voltar pro primeiro plano — que é justamente quando o usuário volta a
    // ter chance de estar com sinal de novo.
    const sub = RNAppState.addEventListener('change', (appStatus) => {
      if (appStatus === 'active') retryIfPending();
    });
    return () => sub.remove();
  }, [loaded, userId]);

  useEffect(() => {
    if (!loaded || !userId) return;
    saveState(userId, state);
    // Só pula se ESTE render é exatamente o estado hidratado. Se um toque do
    // usuário entrou no mesmo lote, o estado já é outro e o push acontece.
    if (skipPushForStateRef.current === state) {
      skipPushForStateRef.current = null;
      return;
    }
    skipPushForStateRef.current = null;
    // Only the active pelada is ever mutated by the UI, so pushing every pelada on
    // each change would re-upload unchanged data. Push just the active one; the rest
    // are already current from the last pull.
    const pelada = state.peladas.find((p) => p.id === state.activePeladaId);
    if (!pelada) {
      // Nothing will ever push this state, so holding the hydrate block would
      // strand the app on local data forever (see hasUnpushedLocalChangeRef).
      // O aviso da UI acompanha: sem push possível, ficaria aceso pra sempre.
      hasUnpushedLocalChangeRef.current = false;
      setHasUnsavedChanges(false);
      return;
    }
    // Membro comum NÃO sobe snapshot. Ele não tem permissão de escrever
    // `peladas`/`members`/`events` — as ações dele passam por RPC
    // (`set_my_status`, `set_my_presence`), que já gravaram antes de chegar
    // aqui. Sem esta guarda, o dispatch local otimista do próprio check-in
    // disparava um push que o RLS recusava: o check-in funcionava (RPC) mas a
    // tela acusava "algo não foi salvo" pra sempre, com a mensagem crua do
    // Postgres. Relatado no UAT de 2026-08-22.
    const podeEscrever = pelada.ownerId === userId || organizerPeladaIds.has(pelada.id);
    if (!podeEscrever) {
      hasUnpushedLocalChangeRef.current = false;
      setHasUnsavedChanges(false);
      return;
    }
    const members = state.members.filter((m) => m.peladaId === pelada.id);
    const events = state.events.filter((e) => e.peladaId === pelada.id);
    // Only rows this device actually touched — see syncedMembersRef/syncedEventsRef.
    const dirtyMembers = members.filter((m) => syncedMembersRef.current.get(m.id) !== m);
    const dirtyEvents = events.filter((e) => syncedEventsRef.current.get(e.id) !== e);
    const dirtyParticipantEventIds = new Set(
      dirtyEvents.filter((e) => syncedEventParticipantsRef.current.get(e.id) !== e.participants).map((e) => e.id)
    );
    const peladaDirty = syncedPeladasRef.current.get(pelada.id) !== pelada;
    // Send the pelada's REAL owner (from state), never the current user — otherwise
    // a co-owner ("diretoria") syncing would overwrite owner_id with their own id and
    // hijack ownership. Fall back to userId only for a brand-new locally-created pelada.
    // What each dirty event's participant list looked like at our last
    // successful sync — pushState prunes only rows that were in here and are
    // gone now, never rows it has never seen (created server-side by RPC or
    // by another device since our last pull).
    const knownParticipantIdsByEvent = new Map(
      dirtyEvents.map((e) => [
        e.id,
        new Set((syncedEventParticipantsRef.current.get(e.id) ?? []).map((p) => p.memberId)),
      ])
    );
    // QUAIS participantes mudaram, não só quais eventos. O reducer devolve
    // participante novo a cada alteração, então a lista acima (identidade de
    // array) dizia "mexeu" sem dizer "em quem" — e o push reescrevia os 26. Em
    // 29/08 isso foi medido: um check-in custava 53 escritas, das quais 26 eram
    // gente que não tinha mudado nada.
    const dirtyMemberIdsByEvent = new Map(
      dirtyEvents
        .filter((e) => dirtyParticipantEventIds.has(e.id))
        .map((e) => {
          const base = new Map(
            (syncedEventParticipantsRef.current.get(e.id) ?? []).map((p) => [p.memberId, p])
          );
          return [
            e.id,
            new Set(
              e.participants
                .filter((p) => participanteMudou(e.id, base.get(p.memberId), p))
                .map((p) => p.memberId)
            ),
          ] as const;
        })
    );
    // Congelados ANTES do await: é contra estes números que a resposta se
    // compara — a edição que este push carrega, e a identidade dele.
    const seqAtPushStart = localMutationSeqRef.current;
    const myGeneration = ++pushGenerationRef.current;
    pushStartedAtRef.current = Date.now();
    pendingPushRef.current = pushState(
      pelada.ownerId ?? userId,
      pelada,
      dirtyMembers,
      dirtyEvents,
      dirtyParticipantEventIds,
      knownParticipantIdsByEvent,
      dirtyMemberIdsByEvent,
      peladaDirty
    ).then((writeError) => {
      const isLatestPush = pushGenerationRef.current === myGeneration;
      if (isLatestPush) pushStartedAtRef.current = 0;
      if (!writeError) {
        if (peladaDirty) syncedPeladasRef.current.set(pelada.id, pelada);
        for (const m of dirtyMembers) syncedMembersRef.current.set(m.id, m);
        for (const e of dirtyEvents) {
          syncedEventsRef.current.set(e.id, e);
          if (dirtyParticipantEventIds.has(e.id)) syncedEventParticipantsRef.current.set(e.id, e.participants);
        }
        // Local truth is on the server now, so a pull may safely overwrite
        // local state again. Only cleared on success: a failed push must keep
        // blocking hydrates, or the unsaved change gets silently reverted by
        // the next pull instead of being retried by the next push.
        // Duas condições, e as duas importam: nenhuma edição nova entrou depois
        // deste push nascer (senão destravava por cima dela), E este é o push
        // mais recente (senão um push antigo que respondeu tarde destrava
        // enquanto o atual, da MESMA edição, ainda pode falhar).
        if (localMutationSeqRef.current === seqAtPushStart && isLatestPush) {
          hasUnpushedLocalChangeRef.current = false;
          setHasUnsavedChanges(false);
        }
      } else if (hasUnpushedLocalChangeRef.current) {
        // Falhou (rede caiu, RLS negou, etc). O efeito de reconexão acima tenta
        // de novo sozinho quando a internet volta; até lá o usuário precisa ver
        // que não subiu.
        // A condição é a trava, não `isLatestPush`, de propósito: o aviso
        // responde a "sobrou coisa não salva?", que é o que o usuário precisa
        // saber, e não a "quem respondeu por último?". Assim ele não depende de
        // eu ter enumerado certo toda ordem possível de resposta entre pushes
        // concorrentes — se a trava caiu, o dado subiu e o aviso não acende;
        // se continua de pé, acende. Um push antigo falhando depois do atual ter
        // resolvido encontra a trava já limpa e não acende nada.
        setHasUnsavedChanges(true);

        // Erro que RETENTAR nunca resolve (RLS negou, linha inválida, coluna
        // que não existe) não pode segurar a trava pra sempre.
        //
        // A trava bloqueia TODO hydrate — realtime, outros aparelhos, tudo. Com
        // um erro permanente o push nunca ia dar certo, então o app congelava
        // no dado local pelo resto da sessão, em silêncio. Falha de rede
        // continua segurando (aí retentar resolve mesmo); as outras liberam e
        // deixam o servidor mandar de novo.
        const pareceRede =
          /network|fetch|timeout|connection|Falha de conexão/i.test(writeError ?? '');
        if (!pareceRede && isLatestPush) {
          hasUnpushedLocalChangeRef.current = false;
          // Recusa do bastão (pelada free, outro diretor no comando): tem
          // caminho de saída que os outros erros não têm — Assumir. A oferta
          // do Pro entra AQUI e em mais nenhum banner, porque este é o único
          // momento em que a limitação dói (spec bastao-do-comando).
          if (ehRecusaDoBastao(writeError)) {
            oferecerAssumirComando(writeError!);
          } else {
            // A mensagem do Postgres ("new row violates row-level security
            // policy for table ...") não diz nada pra quem está na quadra. Erro
            // de permissão vira frase de gente; o resto segue cru, porque aí a
            // mensagem técnica é a única pista que existe.
            const semPermissao = /row-level security|permission denied|violates row/i.test(writeError ?? '');
            confirmAction(
              'Não foi possível salvar',
              semPermissao
                ? 'Você não tem permissão para alterar esta pelada — só o dono e a diretoria podem.\n\nA alteração foi desfeita e os dados do servidor voltam a valer.'
                : `${writeError}\n\nA alteração foi desfeita e os dados do servidor voltam a valer.`,
              'OK',
              () => {}
            );
          }
          void pullRemote(activePeladaIdRef.current);
        }
      }
      return writeError;
    });
    // `pushRetryTick` não é lido aqui — está na lista só pra reexecutar este
    // efeito quando a conexão volta com algo pendente (ver efeito acima).
  }, [state, loaded, userId, pushRetryTick, organizerPeladaIds]);

  const activePelada = state.peladas.find((p) => p.id === state.activePeladaId) ?? null;
  const activeEvent = getActiveEvent(state) ?? null;
  const canManageActivePelada =
    !!activePelada && !!userId && (activePelada.ownerId === userId || organizerPeladaIds.has(activePelada.id));
  // Usado pelo sorteio (effectiveSorteioOptions). Mesma regra do isPeladaPro
  // exposto no contexto, só que resolvido pra pelada ativa aqui dentro.
  const activePeladaIsPro =
    !!activePelada &&
    (state.subscriptions ?? []).some(
      (s) => s.scope === 'pelada' && s.scopeId === activePelada.id && isSubscriptionLive(s)
    );

  /** Ação do caminho crítico da pelada (sorteio, relógio, marcação,
   *  resultado): só pode ficar na tela se o servidor confirmou.
   *
   *  Guarda o estado, despacha (a tela responde na hora, não trava), espera o
   *  envio e, se falhar, **restaura o que estava antes** e devolve o erro pro
   *  chamador mostrar.
   *
   *  Por que reverter em vez de deixar pendente pra subir depois: sem
   *  conexão, o gol registrado só neste aparelho leva o usuário a pedir pra
   *  outra pessoa marcar o mesmo gol no celular dela — e quando a rede voltar
   *  viram dois gols pro mesmo jogador, sem ninguém perceber. Falha visível é
   *  melhor que placar errado em silêncio; ele remarca, ou pede pro outro
   *  marcar agora, e fica um só. (Decisão do dono, spec `sync-conflitos`.)
   *
   *  Generaliza o que `togglePresente` já fazia à mão com a ação inversa —
   *  aqui é por retrato, então serve pra qualquer ação sem precisar de uma
   *  inversa pra cada uma. */
  /** Recusa do bastão: diálogo único pros dois caminhos de erro (push do
   *  efeito e commitConfirmed), senão viravam textos diferentes pro mesmo
   *  caso — o risco que a spec apontou. Assumir não desfaz nada do que o
   *  outro escreveu; a ação recusada o usuário refaz depois de assumir. */
  function oferecerAssumirComando(writeError: string) {
    const eventId = getActiveEvent(stateRef.current ?? state)?.id ?? null;
    confirmAction(
      'Comando da rodada',
      `${fraseDaRecusa(writeError)}\n\nSua alteração foi desfeita. Assuma o comando para voltar a gerenciar — ou, no Pro, vocês dois gerenciam juntos (Comando em dupla).`,
      'Assumir',
      () => {
        void (async () => {
          if (!eventId) return;
          const { error } = await supabase.rpc('assumir_comando', { p_event_id: eventId });
          if (error) {
            confirmAction('Não deu para assumir', error.message, 'OK', () => {});
            return;
          }
          await pullRemote(activePeladaIdRef.current);
        })();
      },
      false,
      'Agora não'
    );
  }

  function commitConfirmed(
    action: Parameters<typeof rawDispatch>[0],
    failureMessage: string,
    // `silent` pra quem já devolve o erro pro chamador mostrar (transições de
    // rodada) — sem isso o usuário levaria dois avisos do mesmo problema.
    options?: { silent?: boolean }
  ): Promise<string | null> {
    const run = async (): Promise<string | null> => {
      const snapshot = stateRef.current ?? state;
      // Geração ANTES do dispatch: é ela que distingue "o push desta ação" do
      // push anterior. Sem isso, um `setTimeout(0)` que caísse antes do efeito
      // rodar faria esperar a promessa ANTIGA — já resolvida com sucesso —,
      // concluir "deu certo" e nunca reverter, mesmo com o push desta ação
      // falhando depois. (Bug real, pego pelo teste `commitConfirmed.test`.)
      const generationBefore = pushGenerationRef.current;
      dispatch(action);
      // A ação pode não mudar nada: vários casos do reducer devolvem o MESMO
      // estado quando a pré-condição não bate (`SET_TEAM_SIZE` sem rodada
      // ativa, `UNDO_DRAW` sem time, etc). Aí nenhum push vai nascer, e esperar
      // por um seria confundir "não havia o que fazer" com "falhou".
      //
      // A pergunta é feita ao próprio reducer, que é função pura: rodá-lo sobre
      // o retrato diz de imediato se a ação muda algo. Comparar `stateRef`
      // depois do dispatch NÃO serve — ele só é atualizado num efeito, que
      // ainda não rodou neste ponto, e daria "não mudou" pra toda ação.
      if (appStateReducer(snapshot, action) === snapshot) return null;

      // O efeito de push roda pós-paint; espera ele nascer de fato.
      let writeError: string | null = null;
      let nasceuPush = false;
      for (let tick = 0; tick < 50; tick++) {
        if (pushGenerationRef.current > generationBefore) {
          nasceuPush = true;
          writeError = pendingPushRef.current ? await pendingPushRef.current : null;
          break;
        }
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
      }
      // O estado MUDOU mas nenhum push apareceu na janela: thread ocupada,
      // aparelho lento, ou o push foi engolido por outro caminho. Tratar isso
      // como sucesso era o pior desfecho possível — a alteração ficava só no
      // aparelho, sem aviso, e `hasUnpushedLocalChangeRef` ficava de pé pra
      // sempre, bloqueando todo hydrate futuro. Trata como falha e desfaz.
      if (!nasceuPush) writeError = 'a alteração não chegou a ser enviada.';
      if (!writeError) return null;
      // Reverter é seguro aqui porque `hasUnpushedLocalChangeRef` bloqueia
      // hydrate enquanto há push pendente: nenhum pull pode ter entrado entre
      // o dispatch e esta linha, então o retrato guardado ainda é o estado
      // imediatamente anterior à ação.
      skipPushForStateRef.current = snapshot;
      rawDispatch({ type: 'HYDRATE', state: snapshot });
      // Desfeita a ação, não há mais nada por enviar. Sem isso a trava ficaria
      // de pé pra sempre (o push que a limparia nunca vai existir) e nenhum
      // hydrate futuro seria aplicado.
      hasUnpushedLocalChangeRef.current = false;
      setHasUnsavedChanges(false);
      // Avisa daqui em vez de exigir que cada chamador trate o retorno: são
      // ~20 ações espalhadas por dezenas de pontos de tela, e uma delas
      // esquecida viraria de novo a falha silenciosa que esta spec existe pra
      // matar. Quem quiser tratar também recebe o texto de volta.
      if (!options?.silent) {
        if (ehRecusaDoBastao(writeError)) oferecerAssumirComando(writeError);
        else confirmAction('Não foi salvo', `${failureMessage} ${writeError}`, 'OK', () => {});
      }
      return `${failureMessage} ${writeError}`;
    };
    // Serializa de verdade. Sem isso, dois toques próximos (gol, depois
    // resultado) são absorvidos por UM push só, as duas chamadas aguardam a
    // MESMA promessa e, se ela falhar, as duas revertem: a primeira restaura o
    // retrato anterior a ela — destruindo junto a segunda ação —, e a segunda
    // restaura um retrato que já contém a primeira. O resultado final passa a
    // depender de quem resolve primeiro.
    const execucao = confirmedQueueRef.current.then(run, run);
    confirmedQueueRef.current = execucao.catch(() => undefined);
    return execucao;
  }

  /** Transição de rodada (abrir, cancelar, iniciar/desfazer dia de jogo).
   *  Mesma garantia do `commitConfirmed` — reverte se o servidor não aceitar —
   *  e ainda ressincroniza depois de dar certo, porque essas ações mudam a
   *  rodada inteira (participantes, fila, capacidade), não um campo só.
   *
   *  Antes esta função esperava o push e devolvia o erro, mas **não desfazia**:
   *  a rodada ficava "aberta" na tela sem existir no servidor, e o hydrate
   *  seguinte ficava bloqueado pela trava de push pendente, então nem o pull
   *  corrigia. */
  async function commitRoundTransition(action: Parameters<typeof rawDispatch>[0]): Promise<string | null> {
    const writeError = await commitConfirmed(action, 'Não foi possível sincronizar a rodada:', { silent: true });
    if (writeError) return writeError;
    await pullRemote(activePeladaIdRef.current);
    return null;
  }

  /** Pede ao servidor o bilhete que deixa a rodada andar PRA TRÁS.
   *
   *  Desde `20260827100000` um gatilho recusa regressão do ciclo de vida da
   *  rodada (status, `roster_closed`, `match_day_started_at`, `matches_played`)
   *  — porque o push manda a rodada INTEIRA mesmo quando o que mudou não é ela,
   *  e um aparelho com estado velho desfazia o dia de jogo sem ninguém pedir.
   *
   *  Desfazer início e cancelar abertura são regressões legítimas, então elas
   *  passam por aqui primeiro. O bilhete vale dois minutos, é de uso único, e a
   *  função confere no SERVIDOR que quem pediu é dono ou diretoria — checagem
   *  que até então só existia aqui no cliente. */
  async function autorizarRegressaoDaRodada(eventId: string | undefined): Promise<string | null> {
    if (!eventId) return 'Não foi possível identificar a rodada atual.';
    const { error } = await supabase.rpc('autorizar_regressao_da_rodada', { p_event_id: eventId });
    return error ? error.message : null;
  }

  /** Returns whether there's more to load — null means the fetch itself
   *  failed (network/offline), which callers should treat as "try again",
   *  not "nothing left" (those used to be indistinguishable, silently
   *  hiding "Carregar mais rodadas" for good on a transient failure). */
  async function loadOlderHistory(): Promise<boolean | null> {
    // Scoped to the active pelada only — passing every pelada the account
    // organizes here mixed unrelated groups' rounds into the same page and
    // offset count, so "load more" on one pelada could show/consume rounds
    // that belong to another one entirely.
    if (!state.activePeladaId) return false;
    const peladaHistoryCount = state.history.filter((h) => h.peladaId === state.activePeladaId).length;
    const page = await pullHistoryPage([state.activePeladaId], peladaHistoryCount);
    if (!page) return null;
    if (page.history.length === 0) return false;
    // Depois do await o `state` deste render pode estar atrás de um pull que
    // chegou no meio; hidratar a partir dele reverteria check-ins novos e
    // deixaria `state.events` velho com refs de sync novas — o próximo push
    // reescreveria o servidor com valor antigo. Base = o mais fresco.
    const base = stateRef.current ?? state;

    const mergeByHistoryId = <T extends { historyId: string }>(current: T[], additional: T[]) => {
      const seen = new Set(current.map((item) => item.historyId));
      return [...current, ...additional.filter((item) => !seen.has(item.historyId))];
    };
    const knownHistoryIds = new Set(base.history.map((history) => history.id));
    // This is a read-only extension of the remote snapshot. Persist it locally,
    // but never send an unrelated active-pelada upsert merely because history
    // was appended to the client cache.
    const comHistoricoAntigo = {
      ...base,
      history: [...base.history, ...page.history.filter((history) => !knownHistoryIds.has(history.id))],
      voteAverages: mergeByHistoryId(base.voteAverages, page.voteAverages),
      vetoCounts: mergeByHistoryId(base.vetoCounts, page.vetoCounts),
      voteProgress: mergeByHistoryId(base.voteProgress, page.voteProgress),
      voteCompletions: mergeByHistoryId(base.voteCompletions, page.voteCompletions),
    };
    skipPushForStateRef.current = comHistoricoAntigo;
    rawDispatch({ type: 'HYDRATE', state: comHistoricoAntigo });
    return page.hasMore;
  }

  /** Mensalistas who checked in by the cutoff time — only computed for the
   *  first draw of the day, only when the pelada's `sorteioMensalistaPrioridade`
   *  toggle is on. A mensalista who checks in AFTER the cutoff is left out on
   *  purpose (see priorityOrder's doc comment): they fall back to the plain
   *  chegouEm queue, same as everyone else.
   *
   *  Cutoff is `sorteioMensalistaCutoffHora` when the organizer set one
   *  (aba Sorteio — e.g. "10 minutos antes" typed as an actual HH:MM), else
   *  falls back to the round's own scheduled start (`hora`), same as before
   *  this setting existed. */
  function mensalistaBoostMemberIds(isFirstDraw: boolean): Set<string> | undefined {
    const sorteio = effectiveSorteioOptions(activePelada, activePeladaIsPro);
    if (!isFirstDraw || !sorteio.mensalistaPrioridade || !activeEvent) return undefined;
    const cutoffHora = sorteio.mensalistaCutoffHora || activeEvent.hora;
    if (!activeEvent.date || !cutoffHora) return undefined;
    const [dd, mm, yyyy] = activeEvent.date.split('/').map(Number);
    const [hh, min] = cutoffHora.split(':').map(Number);
    if (!dd || !mm || !yyyy || Number.isNaN(hh) || Number.isNaN(min)) return undefined;
    const startAt = new Date(yyyy, mm - 1, dd, hh, min).getTime();
    const boosted = new Set<string>();
    for (const p of activeEvent.participants) {
      const member = state.members.find((m) => m.id === p.memberId);
      if (member?.tier !== 'mensalista' || !p.chegouEm) continue;
      const chegouAt = Date.parse(p.chegouEm);
      if (Number.isFinite(chegouAt) && chegouAt <= startAt) boosted.add(p.memberId);
    }
    return boosted;
  }

  const value: AppStateContextValue = {
    state,
    activePelada,
    activeEvent,
    loaded,
    hasUnsavedChanges,
    createPelada: async (peladaName, date, hora, local, lat, lon) => {
      // AuthContext is reactive, but this server-verified user is the only safe
      // source for owner_id: RLS rejects a stale identity with 403.
      const { data, error } = await supabase.auth.getUser();
      const owner = data.user;
      if (error || !owner) return 'Sua sessão expirou. Entre novamente para criar a pelada.';
      const peladaId = clientId();
      const eventId = clientId();
      const memberId = clientId();
      // A new pelada must start with the same public name shown everywhere
      // else. Falling back to the email prefix here used to leak it again for
      // every owner who created another pelada.
      const { data: ownerProfile } = await supabase
        .from('profiles')
        .select('apelido')
        .eq('id', owner.id)
        .maybeSingle();
      const memberName = ownerProfile?.apelido?.trim() || 'Novo jogador';

      // Creation is deliberately synchronous with the server. The old
      // fire-and-forget snapshot sync made a rejected insert look successful
      // in the UI, leaving a ghost pelada that could not invite anyone.
      const { error: peladaError } = await supabase
        .from('peladas')
        .insert({ id: peladaId, name: peladaName, owner_id: owner.id });
      if (peladaError) return `Não foi possível criar a pelada: ${peladaError.message}`;

      const { error: memberError } = await supabase.from('members').insert({
        id: memberId,
        pelada_id: peladaId,
        user_id: owner.id,
        name: memberName,
      });
      if (memberError) {
        await supabase.from('peladas').delete().eq('id', peladaId);
        return `Não foi possível incluir você como membro: ${memberError.message}`;
      }

      const { error: eventError } = await supabase.from('events').insert({
        id: eventId,
        pelada_id: peladaId,
        date,
        hora: hora || null,
        local,
        lat: lat ?? null,
        lon: lon ?? null,
        roster_closed: false,
        status: 'rascunho',
      });
      if (eventError) {
        await supabase.from('peladas').delete().eq('id', peladaId);
        return `Não foi possível criar a rodada inicial: ${eventError.message}`;
      }

      dispatch({
        type: 'CREATE_PELADA',
        ownerId: owner.id,
        ownerMemberName: memberName,
        peladaId,
        eventId,
        ownerMemberId: memberId,
        peladaName,
        date,
        hora,
        local,
        lat,
        lon,
      });
      // Só a PRIMEIRA pelada é momento de "consegui" — da segunda em diante o
      // usuário já sabe fazer, e a pergunta não descobriria nada.
      if (state.peladas.length === 0) void markFeedbackTrigger(owner.id, 'primeira_pelada');
      return null;
    },
    openPelada: (date, hora, local, capacidade, cortePagamento, lat, lon, horaFim, capacidadeGoleiros) =>
      commitRoundTransition({ type: 'OPEN_PELADA', date, hora, local, capacidade, capacidadeGoleiros, cortePagamento, lat, lon, horaFim }),
    updatePeladaDefaults: async (defaults) => {
      if (!activePelada) return 'Nenhuma pelada selecionada.';
      // Mensalista/diarista pool sizing feeds live confirmation math for a
      // round that's already marked (orderConfirmedWithTiers, in roster.tsx,
      // reads these straight off the pelada) — changing them mid-round would
      // flip who's "dentro" vs waitlisted for someone already confirmed.
      // Silently keep the current values instead of rejecting the whole save:
      // everything else here (hora/local/capacidade defaults, goleiro,
      // convite limit, automação, mercado, sorteio) only affects the NEXT
      // round or a not-yet-happened action, so there's no reason to force
      // "cancele a rodada" just to save those too.
      const roundIsMarked = !!activeEvent && activeEvent.status !== 'rascunho';
      const mensalistaMode = roundIsMarked ? activePelada.mensalistaMode : defaults.mensalistaMode;
      const mensalistaLimit = roundIsMarked ? activePelada.mensalistaLimit : defaults.mensalistaLimit;
      const diaristaLimit = roundIsMarked ? activePelada.diaristaLimit : defaults.diaristaLimit;
      const mensalistaLimitEnabled = roundIsMarked
        ? activePelada.mensalistaLimitEnabled
        : defaults.mensalistaLimitEnabled;
      const { error } = await supabase
        .from('peladas')
        .update({
          default_hora: defaults.defaultHora ?? null,
          default_hora_fim: defaults.defaultHoraFim ?? null,
          default_local: defaults.defaultLocal ?? null,
          default_capacidade: defaults.defaultCapacidade ?? null,
          mensalista_mode: mensalistaMode ?? false,
          mensalista_limit: mensalistaLimit ?? null,
          diarista_limit: diaristaLimit ?? null,
          // `false` means a single shared capacity and is a real setting.
          // Preserve the current setting for partial saves instead of silently
          // restoring the database default (`true`).
          mensalista_limit_enabled: mensalistaLimitEnabled ?? activePelada.mensalistaLimitEnabled ?? true,
          modo_times: defaults.modoTimes ?? activePelada.modoTimes ?? 'sorteio',
          goleiro_mode: defaults.goleiroMode ?? false,
          goleiro_limit: defaults.goleiroLimit ?? null,
          goleiro_fixo: defaults.goleiroFixo ?? true,
          convite_limit_por_membro: defaults.conviteLimitPorMembro ?? 0,
          auto_abertura_enabled: defaults.autoAberturaEnabled ?? false,
          auto_abertura_dia_semana: defaults.autoAberturaDiaSemana ?? null,
          auto_abertura_hora: defaults.autoAberturaHora ?? null,
          auto_encerramento_enabled: defaults.autoEncerramentoEnabled ?? false,
          mercado_voting_window_hours: defaults.mercadoVotingWindowHours ?? 5,
          sorteio_mensalista_prioridade: defaults.sorteioMensalistaPrioridade ?? false,
          sorteio_mensalista_cutoff_hora: defaults.sorteioMensalistaCutoffHora ?? null,
          default_team_size: defaults.defaultTeamSize ?? null,
          sorteio_ordem_chegada_enabled: defaults.sorteioOrdemChegadaEnabled ?? true,
          sorteio_retardatario_enabled: defaults.sorteioRetardatarioEnabled ?? true,
          sorteio_retardatario_minutos: defaults.sorteioRetardatarioMinutos ?? 5,
          sorteio_classificacao_enabled: defaults.sorteioClassificacaoEnabled ?? true,
          estrelas_visiveis_para_todos: defaults.estrelasVisiveisParaTodos ?? true,
          financeiro_transparente: defaults.financeiroTransparente ?? false,
          contestar_stats_enabled: defaults.contestarStatsEnabled ?? true,
        })
        .eq('id', activePelada.id);
      if (error) return `Não foi possível salvar as configurações: ${error.message}`;
      dispatch({
        type: 'UPDATE_PELADA_DEFAULTS',
        ...defaults,
        mensalistaMode,
        mensalistaLimit,
        diaristaLimit,
        mensalistaLimitEnabled,
      });
      // events.capacidade is frozen at marking time, so editing "Capacidade
      // (vagas)" here used to leave the round already on screen showing the
      // old number — looked like the save silently failed. Carry it over to
      // the open round too. Only the slot count changes: participants,
      // confirmations and payments are untouched (dentro/espera is derived at
      // render time, never stored), so nothing about the marked round is lost.
      if (
        roundIsMarked &&
        defaults.defaultCapacidade != null &&
        defaults.defaultCapacidade !== activeEvent?.capacidade
      ) {
        dispatch({ type: 'SET_EVENT_CAPACIDADE', capacidade: defaults.defaultCapacidade });
      }
      return null;
    },
    postponeEvent: async (eventId, newDate, newHora) => {
      const { error } = await supabase.rpc('postpone_event', {
        p_event_id: eventId,
        p_new_date: newDate,
        p_new_hora: newHora ?? null,
      });
      if (error) return error.message ?? 'Não foi possível adiar agora.';
      await pullRemote(activePeladaIdRef.current);
      return null;
    },
    cancelOpenPelada: async () => {
      // Guests only exist for the round they were brought to (add_guest) —
      // archive_pelada_history purges them on a normal finish, but cancelling
      // a round never went through any RPC, so a guest whose only round got
      // cancelled was never deleted anywhere: not the round (participants
      // wiped by the CANCEL_OPEN_PELADA dispatch below), not the persistent
      // member list either (filtered out there on purpose). Orphaned in
      // `members` forever until cleaned up manually. Delete them here,
      // before the dispatch, so the round's participants list (read below)
      // still reflects who was actually in it.
      if (activeEvent) {
        const guestIds = activeEvent.participants
          .map((p) => p.memberId)
          .filter((memberId) => state.members.find((m) => m.id === memberId)?.isGuest);
        if (guestIds.length > 0) {
          // Errors here used to be swallowed silently (RLS hiccup, network
          // blip) — the round still got cancelled either way, leaving the
          // guest orphaned in `members` forever with nothing pointing at
          // the failure. Logged now so it's at least visible; a real retry
          // isn't worth the complexity for something this rare, and a
          // client-side defensive filter (classificacao.tsx) keeps an
          // orphan like this from resurfacing anywhere even if it happens.
          const { error } = await supabase.from('members').delete().in('id', guestIds);
          if (error) console.error('cancelOpenPelada: failed to purge guest members', error);
        }
      }
      const authError = await autorizarRegressaoDaRodada(activeEvent?.id);
      if (authError) return authError;
      return commitRoundTransition({ type: 'CANCEL_OPEN_PELADA' });
    },
    roleFor: (peladaId) => {
      if (!userId) return null;
      const pelada = state.peladas.find((p) => p.id === peladaId);
      if (!pelada) return null;
      if (pelada.ownerId === userId) return 'dono';
      if (organizerPeladaIds.has(peladaId)) return 'diretoria';
      const isMember = state.members.some((m) => m.peladaId === peladaId && m.userId === userId);
      return isMember ? 'membro' : null;
    },
    // ?? [] guards against a cached session from before `subscriptions` existed
    // in the persisted schema — that local storage has no such field at all, so
    // HYDRATE-ing straight from it left state.subscriptions undefined and broke
    // every screen that gates on Pro status (peladas.tsx included, since it's the
    // first screen after login — a stale PWA session couldn't open the app at all).
    isPeladaPro: (peladaId) =>
      (state.subscriptions ?? []).some(
        (s) => s.scope === 'pelada' && s.scopeId === peladaId && isSubscriptionLive(s)
      ),
    isMemberPro: () =>
      (state.subscriptions ?? []).some(
        (s) => s.scope === 'member' && s.scopeId === userId && isSubscriptionLive(s)
      ),
    startCheckout: async (scope, scopeId) => {
      // AD-021 (2026-09-02): SÓ o build submetido à Play Store vende Pro via
      // Google Play Billing — o app não está na loja ainda (distribuição hoje
      // é web + APK direto/EAS preview), e Play Billing simplesmente não
      // completa uma compra fora de instalação pela Play Store. Trocar o
      // fluxo pra TODO Android quebraria a Asaas, que é o único caminho que
      // funciona antes da publicação. A flag liga só na build de loja
      // (EAS profile dedicado, ver `.specs/features/playstore-billing/`).
      if (Platform.OS === 'android' && process.env.EXPO_PUBLIC_STORE_BUILD === '1') {
        const erro = await comprarProGooglePlay(scope, scopeId);
        if (!erro && userId) await pullRemote(activePeladaIdRef.current);
        return erro;
      }
      // A Asaas SÓ aceita http(s) nos callbacks do checkout. O deep link
      // `peladascaffold://` foi escrito na época do Stripe e nunca chegou a ser
      // exercido depois da migração: no app instalado o cliente mandava
      // `successUrl: undefined`, a edge function caía no deep link e a Asaas
      // devolvia "campo successUrl é inválido" — assinar pelo APK NUNCA
      // funcionou (achado em 2026-08-28, testando no celular). Agora as duas
      // plataformas mandam https; no app o retorno abre no navegador e o
      // `checkout-success` da web devolve a pessoa pro app.
      const isWeb = Platform.OS === 'web' && typeof window !== 'undefined';
      const origem = isWeb ? window.location.origin : SITE_URL;
      // scope na URL de volta é o que deixa a tela de sucesso saber o que
      // desbloqueou (Jogador Pro vs Pelada Pro) sem precisar adivinhar ou
      // sempre cair na mesma tela fixa — era /financeiro sempre, sem
      // sentido pra quem assinou Jogador Pro.
      // `app=1` diz à tela de sucesso que ela está sendo aberta dentro do
      // navegador do app, e é ela que faz o caminho de volta.
      const successUrl = `${origem}/checkout-success?scope=${scope}${isWeb ? '' : '&app=1'}`;
      const cancelUrl = `${origem}/checkout-cancel${isWeb ? '' : '?app=1'}`;
      const { data, error } = await supabase.functions.invoke('asaas-checkout', {
        body: { scope, scopeId, successUrl, cancelUrl },
      });
      if (error) return `Não foi possível abrir o checkout: ${await functionErrorMessage(error)}`;
      if (!data?.url) return data?.error ?? 'Não foi possível abrir o checkout.';
      if (isWeb) window.location.href = data.url;
      else {
        // `showInRecents` porque preencher cartão exige SAIR do app: quase
        // ninguém sabe o número de cor, vai ao app do banco e volta. Sem esta
        // opção o Android trata a aba do checkout como parte da tarefa do app,
        // mata ela ao trocar de aplicativo, e a pessoa volta pra um formulário
        // em branco — foi o que aconteceu na primeira tentativa real
        // (2026-08-28). Com ela a aba vira entrada própria no multitarefa e
        // sobrevive à ida ao banco, com o que já foi digitado.
        await WebBrowser.openBrowserAsync(data.url, { showInRecents: true });
        // Fechou o navegador: o webhook pode já ter gravado a assinatura, e sem
        // isto o app só descobriria no próximo pull — a pessoa volta e ainda vê
        // o paywall que acabou de pagar.
        if (userId) await pullRemote(activePeladaIdRef.current);
      }
      return null;
    },
    // Self-service — a Asaas não tem Billing Portal hospedado,
    // então cancelar é uma chamada direta, sem sair do app.
    // Só funciona pra assinatura provider='asaas'; a UI decide qual chamar
    // olhando `state.subscriptions`.
    cancelSubscription: async (scope, scopeId) => {
      const { data, error } = await supabase.functions.invoke('asaas-cancel-subscription', {
        body: { scope, scopeId },
      });
      if (error) return `Não foi possível cancelar: ${await functionErrorMessage(error)}`;
      if (!data?.canceled) return data?.error ?? 'Não foi possível cancelar agora.';
      await pullRemote(activePeladaIdRef.current);
      // Estorno de arrependimento (art. 49 do CDC) feito pelo servidor: tem
      // que ser DITO, senão a pessoa vê o dinheiro voltar dias depois sem
      // saber por quê — ou, pior, abre reclamação achando que não voltou.
      if (data.reembolso) {
        confirmAction(
          'Cancelado, e o valor volta',
          `Você cancelou dentro de ${ARREPENDIMENTO_DIAS} dias da primeira cobrança, então ela foi estornada: R$ ${Number(data.reembolso.valor).toFixed(2).replace('.', ',')} voltam pro seu cartão (a operadora costuma levar de 2 a 10 dias). O acesso Pro encerra agora, já que o pagamento foi devolvido.`,
          'Entendi',
          () => {}
        );
      }
      return null;
    },
    // Botão de recuperação — existe pro caso (já aconteceu de verdade,
    // 2026-08-18) do webhook estar desativado/fora do ar no momento do
    // checkout: a assinatura existe na Asaas, pagamento pendente e tudo,
    // mas nunca chega registro nenhum aqui porque o evento nunca foi
    // entregue. Reativar o webhook não reenvia o que já passou — isso busca
    // o estado real na Asaas e grava manualmente.
    resyncSubscription: async (scope, scopeId) => {
      const { data, error } = await supabase.functions.invoke('asaas-resync-subscription', {
        body: { scope, scopeId },
      });
      if (error) return `Não foi possível sincronizar: ${await functionErrorMessage(error)}`;
      if (!data?.synced) return data?.error ?? 'Não foi possível sincronizar agora.';
      await pullRemote(activePeladaIdRef.current);
      return null;
    },
    selectPelada: (peladaId) => dispatch({ type: 'SELECT_PELADA', peladaId }),
    deletePelada: async (peladaId) => {
      const { error } = await supabase.from('peladas').delete().eq('id', peladaId);
      if (error) return `Não foi possível excluir: ${error.message}`;
      dispatch({ type: 'DELETE_PELADA', peladaId });
      return null;
    },
    pendingInvites,
    acceptInvite: async (inviteId) => {
      const { error } = await supabase.rpc('accept_pelada_invite', { p_invite_id: inviteId });
      if (error) return 'Não foi possível aceitar o convite.';
      // O aceite JÁ valeu no servidor. Se a releitura da lista ou o pull
      // falharem (timeout), tira o convite da lista localmente e segue —
      // antes a rejeição virava unhandled e o modal ficava preso em
      // "Entrando..." sem saída.
      await refreshPendingInvitesOuRemove(inviteId);
      try {
        await pullRemote(activePeladaIdRef.current);
      } catch {
        // pull tem o próprio retry; o convite já foi aceito.
      }
      return null;
    },
    declineInvite: async (inviteId) => {
      const { error } = await supabase.rpc('decline_pelada_invite', { p_invite_id: inviteId });
      if (error) return 'Não foi possível recusar o convite.';
      await refreshPendingInvitesOuRemove(inviteId);
      return null;
    },
    addParticipants: (names) => dispatch({ type: 'ADD_PARTICIPANTS', names }),
    addMemberToEvent: (memberId) => dispatch({ type: 'ADD_MEMBER_TO_EVENT', memberId }),
    setParticipantStatus: async (memberId, status, motivo) => {
      if (!activeEvent) return 'Nenhuma pelada marcada para alterar.';
      const { error: rpcError } = await supabase.rpc('set_participant_status', {
        p_event_id: activeEvent.id,
        p_member_id: memberId,
        p_status: status,
        p_motivo: status === 'desistiu' ? motivo ?? null : null,
      });
      // The RPC is the atomic primary path. The direct organizer upsert keeps
      // the control usable while PostgREST refreshes a newly deployed RPC's
      // schema cache, and is protected by the same organizer RLS policy.
      if (rpcError) {
        const now = new Date().toISOString();
        const { error: writeError } = await supabase.from('event_participants').upsert(
          {
            event_id: activeEvent.id,
            member_id: memberId,
            status,
            confirmou_em: status === 'desistiu' ? null : now,
            // pagou_em intentionally not set — confirming presence isn't a
            // payment record anymore (see set_participant_status RPC).
            saida_motivo: status === 'desistiu' ? motivo ?? null : null,
          },
          { onConflict: 'event_id,member_id' }
        );
        if (writeError) return `Não foi possível salvar: ${writeError.message}`;
      }
      await pullRemote(activePeladaIdRef.current);
      return null;
    },
    setDiariaPaga: async (memberId, paga) => {
      if (!activeEvent) return 'Nenhuma pelada marcada para alterar.';
      if (!activePelada) return 'Nenhuma pelada selecionada.';
      if (paga) {
        // Nao reescrever uma baixa que ja existe: o upsert atualizaria `pago_em`
        // e `baixa_por`, apagando quem recebeu e quando. Ja pago = nada a fazer.
        const { data: existente } = await supabase
          .from('diarista_pagamentos')
          .select('pago_em')
          .eq('event_id', activeEvent.id)
          .eq('member_id', memberId)
          .maybeSingle();
        if (existente?.pago_em) return null;
      }
      // Mesma tabela e mesma forma do Financeiro (`toggleDiaristaPayment`), de
      // proposito: a baixa dada aqui tem que ser a MESMA coisa que a de la',
      // senao o estorno do Financeiro nao acha o que desfazer.
      const { error } = paga
        ? await supabase.from('diarista_pagamentos').upsert(
            {
              pelada_id: activePelada.id,
              event_id: activeEvent.id,
              member_id: memberId,
              valor: activePelada.diaristaValor ?? null,
              pago_em: new Date().toISOString(),
              baixa_por: session?.user.id ?? null,
            },
            { onConflict: 'event_id,member_id' }
          )
        : await supabase
            .from('diarista_pagamentos')
            .delete()
            .eq('event_id', activeEvent.id)
            .eq('member_id', memberId);
      if (error) return `Não foi possível salvar: ${error.message}`;
      await pullRemote(activePeladaIdRef.current);
      return null;
    },
    setParticipantGolDispensado: async (memberId, dispensado) => {
      if (!activeEvent) return 'Nenhuma pelada marcada para alterar.';
      const { error: rpcError } = await supabase.rpc('set_participant_gol_dispensado', {
        p_event_id: activeEvent.id,
        p_member_id: memberId,
        p_dispensado: dispensado,
      });
      // Mesmo par RPC + escrita direta de `setParticipantStatus`: a RPC é o
      // caminho principal, e o update direto mantém o controle usável enquanto
      // o PostgREST atualiza o cache de schema de uma RPC recém-publicada.
      if (rpcError) {
        const { error: writeError } = await supabase
          .from('event_participants')
          .update({ gol_dispensado: dispensado })
          .eq('event_id', activeEvent.id)
          .eq('member_id', memberId);
        if (writeError) return `Não foi possível salvar: ${writeError.message}`;
      }
      await pullRemote(activePeladaIdRef.current);
      return null;
    },
    setMemberTier: async (memberId, tier) => {
      if (!activePelada) return 'Nenhuma pelada selecionada.';
      const { error: rpcError } = await supabase.rpc('set_member_tier', {
        p_pelada_id: activePelada.id,
        p_member_id: memberId,
        p_tier: tier,
      });
      if (rpcError) {
        const { error: writeError } = await supabase
          .from('members')
          .update({ tier })
          .eq('id', memberId)
          .eq('pelada_id', activePelada.id);
        if (writeError) return `Não foi possível salvar: ${writeError.message}`;
      }
      await pullRemote(activePeladaIdRef.current);
      return null;
    },
    setMemberBlocked: async (memberId, blocked) => {
      if (!activePelada) return 'Nenhuma pelada selecionada.';
      const { error } = await supabase.rpc('set_member_blocked', {
        p_pelada_id: activePelada.id,
        p_member_id: memberId,
        p_blocked: blocked,
      });
      if (error) return `Não foi possível atualizar o bloqueio: ${error.message}`;
      await pullRemote(activePeladaIdRef.current);
      return null;
    },
    renameMember: (memberId, name) => dispatch({ type: 'RENAME_MEMBER', memberId, name }),
    removeParticipant: (memberId) => dispatch({ type: 'REMOVE_PARTICIPANT', memberId }),
    deleteMember: async (memberId) => {
      // Antes: despachava local e disparava o remoto sem aguardar, engolindo
      // qualquer erro. Se a exclusão falhasse, o pull seguinte ressuscitava o
      // membro — só que o push já tinha podado as participações dele, então
      // ele voltava com rodadas e pagamentos zerados. Agora o servidor manda:
      // só some da tela se sumiu de verdade.
      const erro = await deleteMemberRemote(memberId);
      if (erro) {
        confirmAction('Não foi possível excluir', erro, 'OK', () => {});
        return erro;
      }
      dispatch({ type: 'DELETE_MEMBER', memberId });
      return null;
    },
    renamePelada: (name) => dispatch({ type: 'RENAME_PELADA', name }),
    updateEvent: (date, hora, local, lat, lon) =>
      dispatch({ type: 'UPDATE_EVENT', date, hora, local, lat, lon }),
    startMatchDay: () =>
      canManageActivePelada ? commitRoundTransition({ type: 'START_MATCH_DAY' }) : Promise.resolve('Sem permissão para iniciar.'),
    undoStartMatchDay: async () => {
      if (!canManageActivePelada) return 'Sem permissão para desfazer.';
      const authError = await autorizarRegressaoDaRodada(activeEvent?.id);
      if (authError) return authError;
      return commitRoundTransition({ type: 'UNDO_START_MATCH_DAY' });
    },
    extendHoraFim: (minutes) => {
      if (canManageActivePelada) void commitConfirmed({ type: 'EXTEND_HORA_FIM', minutes }, 'Não foi possível estender o horário.');
    },
    togglePresente: async (memberId) => {
      if (!activeEvent || !activePelada || !userId) return 'Não foi possível identificar a pelada atual.';
      const participant = activeEvent.participants.find((p) => p.memberId === memberId);
      if (!participant) return 'Jogador não encontrado nesta rodada.';
      const isOwnParticipant = state.members.some(
        (member) => member.id === memberId && member.peladaId === activePelada.id && member.userId === userId
      );
      if (!canManageActivePelada && !isOwnParticipant) return 'Você só pode fazer o seu próprio check-in.';
      // Optimistic local flip first — the row updates instantly instead of
      // waiting on the write + a full pullRemoteRaw (auto_open/auto_close RPCs
      // + entire pelada resync), which is what made check-in feel slow. The
      // write below is still the source of truth; on failure we flip back.
      // A8 — a regra do retardatário vive na pelada, e o reducer só enxerga a
      // rodada. Vai junto na action, nas duas chamadas: o rollback abaixo é a
      // MESMA action, e mandá-la sem a regra faria o desfazer avaliar por outro
      // critério que o desfeito.
      //
      // O rollback NÃO é um desfazer perfeito, e isso é anterior a A8:
      // `TOGGLE_PRESENTE` carimba `queuePosition` ao entrar e não a limpa ao
      // sair (de propósito — quem já jogou não perde o lugar por se desmarcar).
      // Numa escrita que falha, o ausente fica segurando um lugar no fim da
      // fila. O `pullRemote` seguinte corrige, porque o servidor nunca gravou.
      const retardatario = {
        enabled: activePelada.sorteioRetardatarioEnabled ?? true,
        graceSeconds: (activePelada.sorteioRetardatarioMinutos ?? 5) * 60,
      };
      dispatch({ type: 'TOGGLE_PRESENTE', memberId, retardatario });
      const newPresente = !participant?.presente;
      const { error } = canManageActivePelada
        ? await supabase
            .from('event_participants')
            .update({ presente: newPresente, chegou_em: newPresente ? new Date().toISOString() : null })
            .eq('event_id', activeEvent.id)
            .eq('member_id', memberId)
        : await supabase.rpc('set_my_presence', { p_event_id: activeEvent.id, p_presente: newPresente });
      if (error) {
        dispatch({ type: 'TOGGLE_PRESENTE', memberId, retardatario });
        return error.message ?? 'Não foi possível atualizar o check-in.';
      }
      // Full resync still happens, just not blocking the caller — realtime/next
      // refresh reconciles queuePosition and anything else the optimistic
      // flip above didn't compute (e.g. other people's concurrent check-ins).
      void pullRemote(activePeladaIdRef.current);
      return null;
    },
    toggleForaDaRotacao: (memberId) => {
      if (canManageActivePelada) void commitConfirmed({ type: 'TOGGLE_FORA_DA_ROTACAO', memberId }, 'Não foi possível atualizar a rotação.');
    },
    reorderChegada: (orderedMemberIds) => {
      if (canManageActivePelada) void commitConfirmed({ type: 'REORDER_CHEGADA', orderedMemberIds }, 'Não foi possível reordenar a chegada.');
    },
    setProximosTimes: (teams) => {
      if (canManageActivePelada) {
        void commitConfirmed(
          { type: 'SET_PROXIMOS_TIMES', teams },
          'Não foi possível salvar o próximo time.'
        );
      }
    },
    alternarTrancaProximoTime: (membros) => {
      if (canManageActivePelada) {
        void commitConfirmed(
          { type: 'ALTERNAR_TRANCA_PROXIMO_TIME', membros },
          'Não foi possível trancar o time.'
        );
      }
    },
    setTeamSize: (teamSize) => {
      if (canManageActivePelada) void commitConfirmed({ type: 'SET_TEAM_SIZE', teamSize }, 'Não foi possível salvar o tamanho do time.');
    },
    drawTeams: (goalkeeperMemberIds, skillRatings, eligibility = 'presente') => {
      if (!activeEvent || !canManageActivePelada) return;
      const eligible = activeEvent.participants.filter(
        (p) =>
          (eligibility === 'confirmado' ? p.status === 'confirmado' : p.presente) &&
          p.teamId == null &&
          !p.foraDaRotacao
      );
      // "Primeiro sorteio do dia" = nobody has a teamId yet at all — once any
      // slot has ever been filled, later draws (challenger after a loss) go
      // back to plain fewest-games/chegou-primeiro, no mensalista boost.
      const isFirstDraw = !activeEvent.participants.some((p) => p.teamId != null);
      const boostedMemberIds = mensalistaBoostMemberIds(isFirstDraw);
      // Mesmo predicado, outro motivo: ninguém em quadra = os DOIS times vão ser
      // montados agora, e só nesse caso equilibrar por classificação é
      // equilibrar. Sortear um desafiante com `balanceOrder` ligado escala a
      // metade de nota conveniente em vez de quem esperou mais — ver
      // `orderForDraw` e `.specs/features/sorteio-espera-preservada/spec.md`
      // (SEP-01). Cobre também o redesenho pós-empate, quando `RECORD_TIE` já
      // devolveu os dois times pra fila.
      const balanceable = isFirstDraw;
      const sorteio = effectiveSorteioOptions(activePelada, activePeladaIsPro);
      const useChegada = sorteio.ordemChegada;
      const ratingsForBalance = sorteio.classificacao ? skillRatings ?? new Map() : new Map();
      // GSF-01 — uma fila só. Antes daqui saíam DOIS sorteios: um pool de
      // goleiros cortado por `goleiroLimit` e um pool de linha pedindo
      // `teamSize - 1` vagas, com a vaga restante reservada pro goleiro que a
      // outra fila fosse entregar. Com `goleiroLimit = 0` essa fila entregava
      // ninguém, a vaga reservada nunca fechava e os dois times ficavam
      // eternamente incompletos — o "Iniciar partida" não habilitava e a tela
      // não dizia por quê. Ser goleiro agora decide só o LADO, no reducer.
      void commitConfirmed(
        {
          type: 'DRAW_TEAMS',
          orderedMemberIds: orderForDraw(eligible, {
            ratings: ratingsForBalance,
            slotsPerTeam: activeEvent.teamSize ?? 0,
            balanceable,
            boostedMemberIds,
            useChegada,
          }),
          goalkeeperMemberIds:
            activePelada?.goleiroMode && goalkeeperMemberIds ? [...goalkeeperMemberIds] : undefined,
        },
        'Não foi possível sortear os times.'
      );
    },
    setGoleiroModeLive: async (enabled) => {
      if (!activePelada || !canManageActivePelada) return 'Nenhuma pelada selecionada.';
      const { error } = await supabase.from('peladas').update({ goleiro_mode: enabled }).eq('id', activePelada.id);
      if (error) return `Não foi possível salvar: ${error.message}`;
      dispatch({ type: 'SET_GOLEIRO_MODE_LIVE', enabled });
      return null;
    },
    startMatch: (durationSeconds) => {
      if (canManageActivePelada) void commitConfirmed({ type: 'START_MATCH', durationSeconds }, 'Não foi possível iniciar a partida.');
    },
    pauseMatch: () => {
      if (canManageActivePelada) void commitConfirmed({ type: 'PAUSE_MATCH' }, 'Não foi possível pausar a partida.');
    },
    resumeMatch: () => {
      if (canManageActivePelada) void commitConfirmed({ type: 'RESUME_MATCH' }, 'Não foi possível retomar a partida.');
    },
    endMatchTime: () => {
      if (canManageActivePelada) void commitConfirmed({ type: 'END_MATCH_TIME' }, 'Não foi possível encerrar o tempo.');
    },
    addMatchTime: (seconds) => {
      if (canManageActivePelada) void commitConfirmed({ type: 'ADD_MATCH_TIME', seconds }, 'Não foi possível acrescentar tempo.');
    },
    logMatchEvent: (memberId, eventType) => {
      if (canManageActivePelada) void commitConfirmed({ type: 'LOG_MATCH_EVENT', memberId, eventType }, 'Não foi possível registrar a marcação.');
    },
    // Regra única (decisão do dono, 2026-08-15): quem vence CONTINUA em quadra
    // com o time inteiro, goleiro incluído. Só sai de campo quem perdeu — e é
    // o goleiro DESSE time que volta pro pool e entra no rodízio do próximo
    // time a entrar. Não existe mais a opção "goleiro fixo": com um goleiro
    // só, ele simplesmente volta sempre; com vários, roda por ordem de
    // chegada. Trocar goleiro fora disso é ação manual (substituição/troca).
    recordResult: (winnerTeamId, goalkeeperMemberIds) => {
      // `goalkeeperMemberIds` vai junto por causa do PTE-04: se a diretoria
      // montou a fila, o time que entra agora é escalado aqui dentro, e
      // precisa saber quem começa no gol.
      if (canManageActivePelada)
        void commitConfirmed(
          {
            type: 'RECORD_RESULT',
            winnerTeamId,
            goalkeeperMemberIds: goalkeeperMemberIds ? [...goalkeeperMemberIds] : undefined,
          },
          'Não foi possível registrar o resultado.'
        );
    },
    recordTie: () => {
      if (canManageActivePelada) void commitConfirmed({ type: 'RECORD_TIE' }, 'Não foi possível registrar o empate.');
    },
    undoDraw: (teamId) => {
      if (canManageActivePelada) void commitConfirmed({ type: 'UNDO_DRAW', teamId }, 'Não foi possível desfazer.');
    },
    substituteParticipant: (outMemberId, inMemberId, markForaDaRotacao) => {
      if (canManageActivePelada) void commitConfirmed({ type: 'SUBSTITUTE_PARTICIPANT', outMemberId, inMemberId, markForaDaRotacao }, 'Não foi possível fazer a substituição.');
    },
    assignParticipantToTeam: (memberId, teamId) => {
      if (canManageActivePelada) void commitConfirmed({ type: 'ASSIGN_PARTICIPANT_TO_TEAM', memberId, teamId }, 'Não foi possível escalar o jogador.');
    },
    moveParticipantToTeam: (memberId, teamId, asGoalkeeper) => {
      if (canManageActivePelada) {
        void commitConfirmed(
          { type: 'MOVE_PARTICIPANT_TO_TEAM', memberId, teamId, asGoalkeeper },
          'Não foi possível mover o jogador.'
        );
      }
    },
    assignTeamManual: async (teamId, memberIds, eligibility, goalkeeperMemberId) => {
      if (!canManageActivePelada) return null;
      // Devolve o resultado: quem escala precisa saber se entrou de verdade
      // antes de mexer na fila que vem depois.
      return commitConfirmed(
        { type: 'ASSIGN_TEAM_MANUAL', teamId, memberIds, eligibility, goalkeeperMemberId },
        'Não foi possível montar o time.'
      );
    },
    setParticipantGroup: (memberId, groupLabel) => {
      if (canManageActivePelada) void commitConfirmed({ type: 'SET_PARTICIPANT_GROUP', memberId, groupLabel }, 'Não foi possível mudar o jogador de time.');
    },
    setPreOrganizedTeamCount: (count) => {
      if (canManageActivePelada) void commitConfirmed({ type: 'SET_PRE_ORGANIZED_TEAM_COUNT', count }, 'Não foi possível salvar a quantidade de times.');
    },
    applyGroupToTeam: (groupLabel, teamId, goalkeeperMemberIds, borrowedMemberIds) => {
      if (canManageActivePelada) {
        void commitConfirmed(
          {
            type: 'APPLY_GROUP_TO_TEAM',
            groupLabel,
            teamId,
            goalkeeperMemberIds: goalkeeperMemberIds ? [...goalkeeperMemberIds] : undefined,
            // Puxados de outro grupo pra completar (TF-04). Ao entrar, passam a
            // pertencer a este time — o empréstimo é definitivo.
            borrowedMemberIds: borrowedMemberIds?.length ? [...borrowedMemberIds] : undefined,
          },
          'Não foi possível escalar o time.'
        );
      }
    },
    reorderTeamQueue: (orderedGroupLabels) => {
      if (canManageActivePelada) void commitConfirmed({ type: 'REORDER_TEAM_QUEUE', orderedGroupLabels }, 'Não foi possível reordenar a fila de times.');
    },
    swapParticipants: (memberIdA, memberIdB) => {
      if (canManageActivePelada) void commitConfirmed({ type: 'SWAP_PARTICIPANTS', memberIdA, memberIdB }, 'Não foi possível trocar os jogadores.');
    },
    resetGamesPlayed: () => {
      if (canManageActivePelada) void commitConfirmed({ type: 'RESET_GAMES_PLAYED' }, 'Não foi possível zerar as partidas.');
    },
    finishPelada: async () => {
      if (!canManageActivePelada) return 'Somente a diretoria pode finalizar a pelada.';
      if (!activeEvent) return 'Nenhuma rodada ativa para finalizar.';
      // Server-side archive is the source of truth for history/voting — if it
      // fails, the round stays live locally instead of silently going stale.
      const { error } = await supabase.rpc('archive_pelada_history', {
        p_event_id: activeEvent.id,
        p_voting_window_hours: activePelada?.mercadoVotingWindowHours ?? 5,
      });
      if (error) return `Não foi possível finalizar: ${error.message}`;
      dispatch({ type: 'FINISH_PELADA' });
      // Marca o gatilho de feedback; ele é consumido na PRÓXIMA abertura do
      // app, não agora — perguntar no calor do pós-jogo disputa atenção e a
      // resposta sai pior. Best-effort e fora do caminho crítico: perder um
      // gatilho não pode impedir a rodada de fechar.
      if (userId) void markFeedbackTrigger(userId, 'rodada_encerrada');
      if (userId) await pullRemote(activePeladaIdRef.current);
      return null;
    },
    refreshFromRemote: async () => {
      if (userId) await pullRemote(activePeladaIdRef.current);
    },
    loadOlderHistory,
    addGuest: async (name) => {
      if (!activeEvent) return { memberId: null, error: 'Nenhuma rodada ativa para convidar.' };
      const { data, error } = await supabase.rpc('add_guest', {
        p_event_id: activeEvent.id,
        p_name: name,
      });
      if (error) return { memberId: null, error: error.message ?? 'Não foi possível convidar agora.' };
      await pullRemote(activePeladaIdRef.current);
      return { memberId: data, error: null };
    },
  };

  return <AppStateContext.Provider value={value}>{children}</AppStateContext.Provider>;
}

export function useAppState(): AppStateContextValue {
  const ctx = useContext(AppStateContext);
  if (!ctx) throw new Error('useAppState must be used within AppStateProvider');
  return ctx;
}
