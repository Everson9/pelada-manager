import type { Posicao } from './ProfileContext';

// 'confirmou' = disse que vai (intenção verbal); 'confirmado' = pagou (confirmação real); 'desistiu' = saiu.
export type PlayerStatus = 'confirmou' | 'confirmado' | 'desistiu';

export interface MemberStats {
  gols: number;
  assistencias: number;
  faltas: number;
  desarmes: number;
  defesasDificeis: number;
  defesas?: number;
  dribles?: number;
}

// Only meaningful while the pelada's mensalistaMode is on; default 'diarista'.
export type MemberTier = 'mensalista' | 'diarista';

// Members belong to the pelada permanently (across events). Cumulative career
// stats live here (not on Participant) so they survive "Finalizar Pelada" resets.
export interface Member {
  id: string;
  peladaId: string;
  name: string;
  // The account this member belongs to (Fase 2). Set when the person joined via
  // an email invite or an invite code. Undefined only for legacy/name-only rows.
  userId?: string;
  stats?: MemberStats;
  tier?: MemberTier;
  /** ISO date of the diarista→mensalista transition — null for anyone who
   *  was already mensalista before this field started being tracked (never
   *  gate their billing on it, only gate members promoted from now on). */
  mensalistaDesde?: string | null;
  mensalistaSuspenso?: boolean;
  /** Definido automaticamente quando a mensalidade venceu sem baixa da diretoria. */
  inadimplenteBloqueado?: boolean;
  /** Bloqueio administrativo limitado a esta pelada. Impede auto-confirmação
   * no servidor, sem apagar vínculo, histórico ou pagamentos. */
  bloqueado?: boolean;
  /** From profiles.foto_url (account-level) — merged in by sync.ts's pullLatest, not stored on the members row itself. */
  fotoUrl?: string;
  /** From profiles.foto_carta_url (account-level) — same merge as fotoUrl, but this one is only ever read by PlayerCard, never the small avatar icon. */
  fotoCartaUrl?: string;
  /** From profiles.carta_cosmetico (account-level) — Jogador Pro cosmetic ring preset on PlayerCard. */
  cartaCosmetico?: string;
  cartaVisualLevel?: number;
  cartaBrasaoPeladaId?: string;
  /** Fase 2: brought by another member for a single round, no login, no
   *  lasting profile — purged when the round they played is archived. */
  isGuest?: boolean;
  /** Set only when isGuest — the member who invited them ("Convidado por ..."). */
  convidadoPorMemberId?: string;
  /** Per-pelada position override — the account-level profile tag
   *  (posicao/posicao2) can't reach a guest (no account), so this lets the
   *  organizer set one directly. Works for any member, but only meaningful
   *  for guests in practice. Only 'goleiro' affects sorteio logic; the rest
   *  is cosmetic, same as posicao/posicao2 for account members. */
  posicaoOverride?: Posicao;
}

// A participant is a Member's status within one specific event. Members not yet
// added to the current event simply don't have a Participant entry — they stay
// visible only in the "Membros" pool.
export interface Participant {
  memberId: string;
  status: PlayerStatus;
  presente?: boolean;
  // Set when presente flips true (check-in at the field), cleared when it
  // flips back false. Drives sorteio's tiebreak — first to check in gets
  // priority over someone with the same gamesPlayed who arrived later.
  chegouEm?: string;
  // true = this participant is the goalkeeper of their current team (teamId must be set).
  pinned?: boolean;
  teamId?: 'A' | 'B' | null;
  queuePosition?: number | null;
  // Pre-organized "times fixos" (organizar times antecipadamente): tags which
  // whole group (1, 2, 3...) this player was placed into ahead of match day.
  // Null for everyone in a pelada that doesn't use this — no effect on the
  // normal live sorteio/queue at all.
  //
  // ATENÇÃO, mudou em 2026-08-21: este campo era descrito aqui como inerte
  // depois que teamId é setado ("nothing reads groupLabel once teamId is set").
  // Deixou de ser verdade. No modo `fechados` ele É a identidade do time, e
  // APPLY_GROUP_TO_TEAM o REESCREVE para quem é puxado de outro grupo — é o que
  // faz o buraco girar pela fila. Ver `.specs/features/times-fechados/`.
  groupLabel?: number | null;
  gamesPlayed?: number;
  // Fase 2 confirmation flow (M2.6a): set when the member confirms/is marked paid.
  // Drives first-come-first-served ordering and the pre/post-cutoff priority flip.
  confirmouEm?: string;
  pagouEm?: string;
  // Set when status is 'desistiu' — why they left ("Trabalho", "Viagem",
  // free text, etc). Cleared whenever status moves away from 'desistiu'.
  saidaMotivo?: string;
  // true = este goleiro não ocupa vaga de gol NESTA rodada e disputa vaga de
  // linha como qualquer outro. Vale só aqui: o cadastro do membro
  // (`posicao_override`) continua dizendo que ele é goleiro.
  // Ver `.specs/features/goleiro-dispensado-por-rodada/spec.md`.
  golDispensado?: boolean;
  // M2.5: today's tallies only (reset per event, unlike Member.stats' cumulative
  // totals). Accumulated live in RECORD_RESULT since the per-match event log is
  // discarded every match — there's no way to reconstruct these after the fact.
  golsDia?: number;
  assistenciasDia?: number;
  faltasDia?: number;
  desarmesDia?: number;
  defesasDificeisDia?: number;
  /** Defesa rotineira — separada de `defesasDificeisDia` porque a difícil
   *  vale mais ponto pro título "Paredão" no resumo pós-rodada. */
  defesasDia?: number;
  /** Alimenta o título "Bruxo" no resumo pós-rodada. */
  driblesDia?: number;
  // Per-round win/draw/loss — credited to every participant on the
  // winning/losing/tied team at RECORD_RESULT/RECORD_TIE, regardless of
  // whether they personally logged any match event. Feeds the Tribunal da
  // Pelada score (vitória=3, empate=1, derrota=0).
  vitoriasDia?: number;
  empatesDia?: number;
  derrotasDia?: number;
  // Injury/rest flag: excludes from future sorteios only. Independent of
  // status/presente/desistiu — a player stays confirmado/presente, just skips
  // the draw pool until toggled back off. Preserves gamesPlayed either way.
  foraDaRotacao?: boolean;
  // Manual override for arrival order (drag-to-reorder in the check-in list),
  // independent index space from chegouEm's timestamp — set by dono/diretoria
  // to correct a wrong auto-order. Takes priority over chegouEm when present.
  chegadaOrdem?: number;
}

// rascunho: created, nothing scheduled yet. aberta: diretoria set date/capacidade,
// members can confirm. em_jogo: matchday running (mirrors `started`). finalizada:
// archived — a new week's round is a NEW event (see OPEN_PELADA in reducer.ts).
export type EventStatus = 'rascunho' | 'aberta' | 'em_jogo' | 'finalizada';

export interface MatchResult {
  id: string;
  // null = empate — both teams went back to the queue for a full redraw
  // instead of one side rotating out as the "loser".
  winnerTeamId: 'A' | 'B' | null;
  timestamp: string;
  /** Dados fechados ao registrar o vencedor; entradas antigas podem não ter. */
  durationSeconds?: number;
  playedSeconds?: number;
  goalsA?: number;
  goalsB?: number;
  events?: MatchEvent[];
  /** memberIds on each side at the moment this result was recorded (sorted,
   *  for stable equality checks) — lets the UI detect when "Time A" is
   *  actually the SAME roster across consecutive matches (winner stays) vs.
   *  a freshly drawn challenger, so it can group by team FORMATION ("Time
   *  1", "Time 2"...) instead of just the A/B side label. Absent on matches
   *  recorded before this field existed. */
  teamARoster?: string[];
  teamBRoster?: string[];
}

export type MatchEventType = 'gol' | 'assistencia' | 'falta' | 'desarme' | 'defesa_dificil' | 'defesa' | 'drible' | 'substituicao';

export interface MatchEvent {
  memberId: string;
  type: MatchEventType;
  /** Segundo corrido da partida no momento do lance. */
  elapsedSeconds?: number;
  /** type: 'substituicao' only — the incoming player's memberId. */
  relatedMemberId?: string;
  /** Time do jogador NO MOMENTO do lance.
   *
   *  O placar era calculado pelo time ATUAL de quem marcou. Bastava substituir
   *  o cara (que zera o `teamId`) pra o gol dele sumir do placar — e, se ele
   *  entrasse depois no outro time, o gol trocava de lado. Como
   *  `RECORD_RESULT`/`RECORD_TIE` usavam a mesma conta, o placar gravado no
   *  histórico saía errado de forma irrecuperável.
   *
   *  Opcional porque lances de partidas anteriores a esta mudança não têm o
   *  campo; nesses casos o cálculo cai de volta pro time atual, que é o melhor
   *  possível pra dado já gravado. */
  teamId?: 'A' | 'B' | null;
}

export interface Match {
  status: 'running' | 'paused' | 'ended';
  durationSeconds: number;
  // epoch ms — recomputed on resume (shifted forward by however long the
  // pause lasted) so the running countdown math (durationSeconds - (now -
  // startedAt)) keeps working unchanged; meaningless while paused.
  startedAt: number;
  // Frozen remaining time, set only while status === 'paused'.
  pausedRemainingSeconds?: number;
  /** Tempo que sobrava quando a partida foi encerrada. Zero quando o
   *  cronômetro zerou sozinho; maior que zero quando a diretoria usou
   *  "Encerrar agora" antes da hora. Serve pra acrescentar tempo depois do
   *  fim sem inventar quanto já tinha rolado. */
  endedRemainingSeconds?: number;
  events: MatchEvent[];
}

export interface PeladaEvent {
  id: string;
  peladaId: string;
  date: string;
  hora?: string;
  /** Encerramento automático (peladas.autoEncerramentoEnabled): horário em que a
   *  rodada se finaliza sozinha, se ainda estiver "em_jogo". */
  horaFim?: string;
  local: string;
  lat?: number;
  lon?: number;
  // true once the organizer hits "Começar Pelada" (matchday): roster edits lock,
  // app routes straight to the check-in/sorteio/rotation screen. Reversible — does
  // NOT delete anyone. The pelada and its members keep existing regardless.
  // Kept alongside `status` (started === status==='em_jogo') for backward compat
  // with the existing matchday/roster routing guards.
  started: boolean;
  status?: EventStatus;
  // Set by diretoria when opening the week's round (M2.6a).
  capacidade?: number;
  /** Vagas reservadas pra goleiro. 0/ausente = sem separação, e aí
   *  `capacidade` segue sendo o total, como sempre foi (CAP-04). */
  capacidadeGoleiros?: number;
  abertaEm?: string;
  cortePagamento?: string;
  participants: Participant[];
  teamSize?: number;
  /** Quantos times a organização prévia está montando (aba "Times"). Config
   *  de planejamento, não artefato do dia de jogo — sobrevive a "Desfazer
   *  início" e é a mesma em qualquer aparelho. */
  preOrganizedTeamCount?: number;
  match?: Match | null;
  matchHistory?: MatchResult[];
  // M2.5: stamped once by the first "Começar Pelada" of the round; feeds the
  // archived history entry's duration. matchesPlayed counts RECORD_RESULT calls.
  matchDayStartedAt?: string;
  matchesPlayed?: number;
  /** PTE-04 — a fila de próximos times montada à mão pela diretoria, uma
   *  entrada por time na ordem em que entram, cada uma com os `memberId`
   *  daquele time.
   *
   *  É um override PARCIAL, não um retrato: a leitura reconcilia contra quem
   *  está de fato livre agora e completa as vagas restantes com a sugestão do
   *  motor. Guardar o arranjo fechado faria a fila envelhecer sozinha — quem
   *  saiu da pelada continuaria escalado, e quem chegou nunca apareceria.
   *
   *  Ausente/null = nenhuma edição, a fila é inteirinha o que o sorteio
   *  sugere (PTE-05). Vive na RODADA, não em estado local, porque uma fila
   *  montada durante a partida que sumisse no primeiro resync faria o
   *  organizador refazer o trabalho no intervalo — exatamente o minuto que
   *  esta feature existe para libertar. */
  proximosTimes?: string[][] | null;
  /** Times da fila que o organizador TRANCOU (PTE-07): guardados pelo elenco,
   *  não pelo índice, porque a fila reordena sozinha a cada apito. Enquanto a
   *  tranca existe, ninguém entra nem sai daquele bloco — nem um lote, nem o
   *  "voltar pra sugestão do sorteio". A guarda mora no reducer, não só na
   *  tela: trava de cliente vaza por cada diálogo novo. */
  proximosTimesTrancados?: string[][] | null;
  /** Quantas vezes o bastão do comando trocou de mão nesta rodada. Só cresce
   *  em pelada free — no Pro não existe bastão, então o contador fica em 0.
   *  A primeira posse não conta como troca. Alimenta a oferta nº 2 do
   *  "Comando em dupla" no resumo de fim de rodada (spec `bastao-do-comando`);
   *  é o único gerente_* que o cliente lê, porque a guarda inteira mora no
   *  banco e a tela só precisa do número. */
  gerenteTrocas?: number;
}

export interface Pelada {
  id: string;
  name: string;
  ownerId?: string;
  crestUrl?: string;
  /** Persistent round defaults, editable in PeladaSettingsModal — prefill source
   *  for "Marcar pelada" so hora/local/capacidade aren't retyped weekly. */
  defaultHora?: string;
  defaultHoraFim?: string;
  defaultLocal?: string;
  defaultCapacidade?: number;
  /** Padrao de vagas de goleiro, herdado ao marcar a rodada (CAP-01). */
  defaultCapacidadeGoleiros?: number;
  /** M2.7 P1: two independent capped pools instead of one shared `capacidade`.
   *  Off by default — mode-off peladas keep today's single-pool behavior. */
  mensalistaMode?: boolean;
  mensalistaLimit?: number;
  diaristaLimit?: number;
  /** Default true. Off: no capped pools — mensalista always gets priority
   *  within the event's capacidade, diarista gets the leftover. */
  mensalistaLimitEnabled?: boolean;
  mensalistaVencimentoDia?: number;
  mensalistaCobrancaDia?: number;
  mensalistaValor?: number;
  diaristaValor?: number;
  /** Default false. Off: Resumo do Financeiro (aba "Resumo") só mostra
   *  números reais pra dono/diretoria — membro comum vê aviso pra pedir
   *  ativação. On: get_pelada_cash_summary (RPC) libera o agregado
   *  (saldo/entradas/saídas do mês) pra qualquer membro também, sem dar
   *  acesso de escrita nem ao detalhe linha-a-linha do Caixa. */
  financeiroTransparente?: boolean;
  /** Independent of mensalistaMode. Caps how many goleiro-tagged (profile
   *  posicao) members are drawn as fixed goalkeepers per sorteio — the rest
   *  fall back into the regular linha pool. */
  /** Como os times rodam nesta pelada. `sorteio` (padrão) monta time a cada
   *  rodada; `fechados` gira uma fila de times já montados. Ver
   *  `.specs/features/times-fechados/spec.md`. */
  modoTimes?: 'sorteio' | 'fechados';
  goleiroMode?: boolean;
  goleiroLimit?: number;
  /** true (default) = goalkeeper stays with a team for as long as it keeps
   *  winning, same as outfield players. false = redrawn from the goleiro
   *  pool after every match, win or lose. */
  goleiroFixo?: boolean;
  /** Fase 2: how many guests each regular member may bring per round. 0 (default) = disabled. */
  conviteLimitPorMembro?: number;
  /** Abertura automática: opens next round's rascunho when this weekday+hora
   *  passes, checked opportunistically (auto_open_peladas RPC, called from
   *  pullRemote like check_payment_reminders — no pg_cron in this project). */
  autoAberturaEnabled?: boolean;
  /** 0=domingo .. 6=sábado (matches Postgres extract(dow)). */
  autoAberturaDiaSemana?: number;
  /** "HH:MM". */
  autoAberturaHora?: string;
  /** Encerramento automático: se a rodada ainda estiver "em_jogo" quando o
   *  horário de término (PeladaEvent.horaFim) do dia passar, ela se finaliza
   *  sozinha (auto_close_peladas RPC, checado oportunisticamente como
   *  auto_open_peladas/check_payment_reminders — sem pg_cron neste projeto).
   *  Default false — é uma ação automática destrutiva o suficiente (arquiva
   *  histórico, fecha votação) pra não vir ligada sem o usuário escolher. */
  autoEncerramentoEnabled?: boolean;
  /** Tribunal da Pelada: horas que a votação fica aberta depois de finalizar
   *  a pelada (peladas.mercado_voting_window_hours, 1-10). Default 5. */
  mercadoVotingWindowHours?: number;
  /** "Contestar meus dados" toggle (peladas.contestar_stats_enabled).
   *  Default true. */
  contestarStatsEnabled?: boolean;
  /** Sorteio: mensalista que chegou até o horário de início (PeladaEvent.hora)
   *  entra na frente de diarista/convidado na escalação inicial (times
   *  vazios) — só na primeira escalação do dia, nunca ao sortear desafiante.
   *  Mensalista atrasado perde a prioridade e volta pra fila normal (fewest
   *  games + ordem de chegada). Default false. */
  sorteioMensalistaPrioridade?: boolean;
  /** Explicit cutoff time (HH:MM) for that priority — undefined falls back
   *  to the round's own `hora`, same as before this existed. Lets the
   *  organizer boost mensalistas who check in a few minutes before kickoff
   *  too, instead of only exactly by the scheduled start. */
  sorteioMensalistaCutoffHora?: string;
  /** Pre-fills matchday.tsx's team-size field for a new round (still
   *  editable per round, this is just a starting value). */
  defaultTeamSize?: number;
  /** Sorteio: a regra do retardatário. Quem faz check-in com a rodada já
   *  engrenada entra pelo FIM da fila em vez de manter a prioridade de "nunca
   *  entrou em quadra". Desligada, quem chega tarde não perde nada.
   *  Default true — é o comportamento que toda pelada tinha antes do ajuste
   *  existir (A8). */
  sorteioRetardatarioEnabled?: boolean;
  /** Minutos de partida em curso que ainda contam como "chegou junto". Zero
   *  significa perder a prioridade assim que a bola rola. Default 5. */
  sorteioRetardatarioMinutos?: number;
  /** Sorteio: quando desligado, empate em partidas jogadas é resolvido por
   *  ordem aleatória (sorteio de verdade) em vez de quem chegou primeiro.
   *  Default true (comportamento de sempre). */
  sorteioOrdemChegadaEnabled?: boolean;
  /** Sorteio: quando desligado, o app para de rebalancear os 2 times por
   *  estrelas da Classificação — os times saem só na ordem de prioridade
   *  (partidas + chegada/aleatório), sem tentar deixar os lados parecidos.
   *  Default true (comportamento de sempre). */
  sorteioClassificacaoEnabled?: boolean;
  /**
   * Se o grupo inteiro vê as estrelas da classificação, ou só a diretoria.
   *
   * Política de divulgação da PELADA, não preferência de quem olha: o que se
   * controla é se os OUTROS veem a nota de alguém. A RLS de
   * `member_skill_ratings` respeita esta coluna, então desligar aqui fecha a
   * leitura no banco, não só na tela.
   */
  estrelasVisiveisParaTodos?: boolean;
}

// M2.5: an immutable snapshot of a finalized pelada, written server-side by the
// archive_pelada_history RPC — never edited locally, only pulled by sync.
export interface HistoryParticipant {
  memberId: string;
  name: string;
  golsDia: number;
  assistenciasDia: number;
  faltasDia: number;
  desarmesDia: number;
  defesasDificeisDia: number;
  vitoriasDia: number;
  empatesDia: number;
  derrotasDia: number;
  /** Partidas efetivamente jogadas naquela rodada. */
  gamesPlayed?: number;
  /** Opcional pra não quebrar histórico gravado antes destes dois campos
   *  existirem — ausente lá, sempre presente daqui em diante. */
  defesasDia?: number;
  driblesDia?: number;
}

export interface HistoryEntry {
  id: string;
  peladaId: string;
  seasonId?: string;
  /** The events row this round was archived from — still around (events are
   *  never deleted), so its match_history (winner/timestamp per partida) can
   *  be read for the "Partidas" tab. Team rosters per match were never
   *  captured anywhere, so that level of detail isn't reconstructable. */
  eventId?: string;
  startedAt: string | null;
  finishedAt: string;
  matchesCount: number;
  votingClosesAt: string;
  /** Quando o último votante concluiu e a hora de revisão começou (TR-01).
   *  Null enquanto ainda falta alguém votar. */
  reviewStartedAt?: string | null;
  participants: HistoryParticipant[];
}

// M2.5: aggregate-only read surface over pelada_votes — the anonymity boundary
// (see design.md). Never carries a voter identity, by construction.
export interface VoteAverage {
  historyId: string;
  rateeMemberId: string;
  avgStars: number;
  voteCount: number;
}

// Fase 4: same anonymity boundary as VoteAverage, but for the "Vetar um
// jogador" ballot (one veto per voter per round) — feeds the "Pereba" title.
export interface VetoCount {
  historyId: string;
  rateeMemberId: string;
  vetoCount: number;
}

// Fase 4: count-only voting progress ("N já votaram") — no ratee/stars, so it
// can't leak who rated whom, only that a voter has participated at all.
export interface VoteProgress {
  historyId: string;
  voterCount: number;
}

// Who has tapped "terminei de votar" — identity is fine to expose (unlike
// VoteAverage/VetoCount), it doesn't reveal any rating, just completion.
export interface VoteCompletion {
  historyId: string;
  memberId: string;
  name: string;
  completed: boolean;
}

// M2.6b: notification feed entries. Deliberately NOT part of AppState — see
// src/state/notifications.ts's useNotifications() hook, which owns fetching
// and Realtime for this per-user data separately from the pelada snapshot.
export type NotificationType = 'confirmation' | 'round_opened' | 'round_cancelled' | 'payment_reminder' | 'monthly_payment_open' | 'monthly_due_reminder' | 'monthly_payment_overdue' | 'round_finished' | 'round_postponed' | 'round_local_changed' | 'confirmation_deadline_reminder' | 'arrival' | 'payment_confirmed' | 'round_started' | 'mural_post' | 'birthday' | 'mercado_results' | 'mercado_results_votacao' | 'mercado_results_estatisticas' | 'stat_contestation';

export interface NotificationEntry {
  id: string;
  peladaId: string;
  eventId?: string;
  type: NotificationType;
  title: string;
  body: string;
  createdAt: string;
  readAt?: string;
}

// Stripe subscription — 2 produtos independentes: 'pelada' (assinatura é
// DA PELADA, scopeId = peladaId, destrava Financeiro/Mural/Cobranças/etc
// só pra essa pelada — qualquer organizador dela, dono ou diretoria, pode
// comprar) e 'member' (assinatura é DA CONTA, scopeId = userId, destrava
// perks pessoais do jogador — métricas exclusivas, carta cosmética,
// features futuras). RLS já filtra pro que essa conta pode ver (própria
// linha 'member', ou linha 'pelada' de qualquer pelada que administra).
export interface Subscription {
  scope: 'pelada' | 'member';
  scopeId: string;
  status: 'trialing' | 'active' | 'past_due' | 'canceled' | 'incomplete';
  trialEnd?: string;
  currentPeriodEnd?: string;
  /** 'stripe' pra quem assinou antes de 2026-08-18; 'asaas' no site e no APK
   *  direto; 'google_play' na build de loja (AD-021). Decide onde o usuário
   *  gerencia e cancela: modal próprio (asaas), a conta da Play Store
   *  (google_play) ou nada a gerenciar (cortesia). */
  provider: 'stripe' | 'asaas' | 'google_play';
  /** Liberação manual (cortesia/teste do dono), não um cliente pagando de
   *  verdade — nunca aponta pra um customer/portal real, então a UI não
   *  deve tentar abrir Billing Portal nem cancelamento pra essas linhas. */
  isComp: boolean;
}

/** Convite por email pendente pra ESTE usuário (email bate com o que o
 *  dono/diretoria digitou). Precisa de aceite explícito — ver
 *  `list_my_pending_invites`/`accept_pelada_invite`/`decline_pelada_invite`
 *  (migration 20260820020000). */
export interface PendingInvite {
  id: string;
  peladaId: string;
  peladaName: string;
  invitedAt: string;
}

export interface AppState {
  peladas: Pelada[];
  activePeladaId: string | null;
  members: Member[];
  events: PeladaEvent[];
  history: HistoryEntry[];
  voteAverages: VoteAverage[];
  vetoCounts: VetoCount[];
  voteProgress: VoteProgress[];
  voteCompletions: VoteCompletion[];
  subscriptions: Subscription[];
  /** Funções cujo teste grátis esta CONTA já gastou (`pro_trials`). O teste
   *  é uma vez por conta e por função — antes era por pelada, e criar uma
   *  pelada nova rendia outro período grátis para sempre. O paywall lê daqui
   *  para prometer só o que o servidor vai honrar. A duração está em
   *  `TRIAL_DIAS` (`src/components/pro/proCatalog.ts`). */
  trialsUsados: ('pelada' | 'member')[];
}
