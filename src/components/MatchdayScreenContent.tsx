import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Platform, Pressable, RefreshControl, StyleSheet, Text, TextInput, useWindowDimensions, Vibration, View } from 'react-native';
import Animated, { FadeInRight } from 'react-native-reanimated';
import { Redirect, router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';

import { useAuth } from '@/src/state/AuthContext';
import { useAppState } from '@/src/state/AppStateContext';
import { supabase } from '@/src/lib/supabase';
import { assinarFotosDasLinhas } from '@/src/lib/fotoAssinada';
import { confirmAction } from '@/src/lib/confirm';
import { lateArrivalTarget, lendersFor } from '@/src/lib/teamQueue';
import { priorityOrder } from '@/src/lib/drawOrder';
import { buildNextTeams, completeNextTeam } from '@/src/lib/nextTeams';
import { TeamQueueCard } from '@/src/components/matchday/TeamQueueCard';
import { SubsetDrawModal } from '@/src/components/matchday/SubsetDrawModal';
import { TeamsRoster, type RosterPlayer } from '@/src/components/TeamsRoster';
import { TeamBalanceBar } from '@/src/components/TeamBalanceBar';
import { MatchEventModal } from '@/src/components/MatchEventModal';
import { SubstituteModal, type LocalDoCandidato } from '@/src/components/SubstituteModal';
import { SwapModal } from '@/src/components/SwapModal';
import { AnimatedButton } from '@/src/components/AnimatedButton';
import { IconButton } from '@/src/components/IconButton';
import { NotificationBellButton } from '@/src/components/NotificationBellButton';
import { NavMenuDrawer } from '@/src/components/NavMenuDrawer';
import { PeladaSettingsModal } from '@/src/components/PeladaSettingsModal';
import { Avatar } from '@/src/components/Avatar';
import { useScrollFadeHeader } from '@/src/components/useScrollFadeHeader';
import { useGoalkeeperMemberIds } from '@/src/state/useGoalkeeperMemberIds';
import { effectiveSorteioOptions } from '@/src/state/proEntitlement';
import { teamOfMatchEvent } from '@/src/state/reducer';
import { MatchMomentOverlay } from '@/src/components/MatchMomentOverlay';
import { PeladaHero } from '@/src/components/PeladaHero';
import { colors, radii, spacing } from '@/src/theme/colors';
import { fontSizes, typography } from '@/src/theme/typography';
import { statusVocabulary } from '@/src/lib/statusVocabulary';
import type { Participant } from '@/src/state/types';
import DraggableFlatList, { ScaleDecorator, ShadowDecorator } from 'react-native-draggable-flatlist';

function formatClock(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function timelineAppearance(type: 'gol' | 'falta' | 'desarme' | 'defesa_dificil' | 'defesa' | 'drible' | 'substituicao') {
  if (type === 'gol') return { icon: 'football' as const, label: 'Gol', color: colors.primary };
  if (type === 'desarme') return { icon: 'shield-outline' as const, label: 'Desarme', color: colors.primary };
  if (type === 'defesa_dificil') return { icon: 'hand-left-outline' as const, label: 'Defesa difícil', color: colors.primary };
  if (type === 'defesa') return { icon: 'hand-right-outline' as const, label: 'Defesa', color: colors.primary };
  if (type === 'drible') return { icon: 'flash-outline' as const, label: 'Drible', color: colors.primary };
  if (type === 'substituicao') return { icon: 'swap-horizontal-outline' as const, label: 'Substituição', color: colors.textSecondary };
  return { icon: 'square' as const, label: 'Falta', color: colors.warning };
}

function formatChegouEm(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

function CheckinRow({
  p,
  rank,
  drag,
  isActive,
  reordering,
  canManage,
  myMemberId,
  checkingInMemberId,
  isGoleiro,
  nameOf,
  fotoOf,
  onPress,
  onToggleForaDaRotacao,
}: {
  p: Participant;
  /** 1-based arrival position — only set for rows in the "Chegaram" list,
   *  shown as a #N badge so the drag-reorder visibly maps to sorteio priority. */
  rank?: number;
  drag?: () => void;
  isActive?: boolean;
  /** Modo reordenar ligado: a linha INTEIRA vira alça e deixa de fazer
   *  check-in. Ver o comentário na lista de "Chegaram". */
  reordering?: boolean;
  canManage: boolean;
  myMemberId: string | null | undefined;
  checkingInMemberId: string | null;
  isGoleiro?: boolean;
  nameOf: (p: Participant) => string;
  fotoOf: (p: Participant) => string | undefined;
  onPress: (p: Participant) => void;
  onToggleForaDaRotacao: (p: Participant) => void;
}) {
  // Membro comum só mexe no próprio check-in; a diretoria mexe no de todo
  // mundo. A trava já existia no `disabled` e no `handleCheckIn`, mas a linha
  // seguia anunciando "Tocar para confirmar" pra todas — o membro tocava,
  // nada acontecia, e a tela não dizia por quê.
  const podeTocar = canManage || p.memberId === myMemberId;
  return (
    <Pressable accessibilityRole="button"
      style={[
        styles.checkinRow,
        p.presente && styles.checkinRowActive,
        p.foraDaRotacao && styles.checkinRowMuted,
        isActive && styles.checkinRowDragging,
      ]}
      // No modo reordenar a linha inteira é a alça: segurar em qualquer ponto
      // dela engata o arrasto, com uma vibração curta marcando o momento. Fora
      // do modo, a linha só faz check-in. Os dois gestos nunca coexistem — que
      // é justamente o ponto (ver o comentário na lista de "Chegaram").
      disabled={reordering ? false : checkingInMemberId === p.memberId || !podeTocar}
      onPress={reordering ? undefined : () => onPress(p)}
      onPressIn={reordering && Platform.OS === 'web' ? drag : undefined}
      onLongPress={
        reordering && Platform.OS !== 'web' && drag
          ? () => {
              Vibration.vibrate(15);
              drag();
            }
          : undefined
      }
      delayLongPress={220}
    >
      <View style={styles.checkinNameRow}>
        {rank != null && (
          <View style={styles.rankBadge}>
            <Text style={styles.rankBadgeText}>#{rank}</Text>
          </View>
        )}
        {reordering && (
          // A alça dedicada morreu aqui. Ela era um alvo minúsculo, e a
          // correção anterior (segurar na alça pra engatar) tratava o sintoma
          // errado: quem roubava o scroll não era a alça, era a lista
          // arrastável inteira disputando o gesto vertical com o ScrollView da
          // página. Agora o ícone é só sinalização — quem engata é a linha.
          <View style={styles.dragHandle}>
            <Ionicons name="reorder-three-outline" size={18} color={colors.textMuted} />
          </View>
        )}
        <Avatar name={nameOf(p)} size={34} uri={fotoOf(p)} />
        <View style={styles.checkinPlayerInfo}>
          <View style={styles.checkinNameLine}>
            <Text style={styles.checkinName} numberOfLines={1}>
              {nameOf(p)}
            </Text>
            {/* Sem isto não dava pra saber quem é goleiro na hora do check-in
                — e é o dado que decide se dá pra sortear time completo. */}
            {isGoleiro && (
              <View style={styles.goleiroTag}>
                <Ionicons name="hand-left-outline" size={11} color={colors.gold} />
                <Text style={styles.goleiroTagText}>GOLEIRO</Text>
              </View>
            )}
          </View>
          {/* Nada aqui para quem simplesmente chegou (02/09): o selo "CHEGOU
              17:02" ao lado já diz isso, e a frase repetida era justamente o
              que espremia a coluna do nome — em 390px "Presença confirmada"
              quebrava no meio da palavra, e depois passou a truncar em
              "Presença co…". Duas vezes a mesma informação custava a linha
              inteira. As outras frases ficam: elas dizem algo que o lado
              direito não diz. */}
          {(p.foraDaRotacao || !p.presente) && (
            <Text numberOfLines={1} style={styles.checkinPlayerMeta}>
              {p.foraDaRotacao
                ? p.presente
                  ? 'Fora da rotação · não entra nos sorteios'
                  : 'Avisou que não vem hoje'
                : 'Aguardando chegada'}
            </Text>
          )}
        </View>
      </View>
      <View style={styles.checkinStatusRow}>
        {checkingInMemberId === p.memberId && <ActivityIndicator size="small" color={colors.primary} />}
        {!p.foraDaRotacao && p.presente && (
          <View style={styles.arrivalStatus}>
            <View style={styles.arrivalStatusTop}>
              <Ionicons name="checkmark-circle" size={16} color={colors.primary} />
              <Text style={styles.arrivalStatusLabel}>CHEGOU</Text>
            </View>
            {p.chegouEm && <Text style={styles.arrivalStatusTime}>{formatChegouEm(p.chegouEm)}</Text>}
          </View>
        )}
        {!p.foraDaRotacao && !p.presente && (
          <Text style={styles.checkinWaitingAction}>
            {podeTocar ? 'Tocar para confirmar' : 'Ainda não chegou'}
          </Text>
        )}
        {/* O mesmo botão diz coisas diferentes conforme a pessoa chegou ou não.
            Para quem está aqui, ele congela para os sorteios. Para quem não
            chegou, congelar não quer dizer nada — o que serve ali é anotar
            "avisou que não vem", pra diretoria parar de contar com ele e a
            linha sair do meio de quem ainda pode aparecer. Nos dois casos o
            estado é o mesmo no banco; o que muda é o que ele significa. */}
        {canManage && (
          // Era um icone de maleta medica de 16px, cinza, sem rotulo nenhum. O
          // dono nao achou sozinho — e a maleta ainda dizia "lesao", quando o
          // caso mais comum e' o cara simplesmente ter ido embora. Agora e' um
          // chip com palavra, e a palavra diz o que o toque FAZ.
          <Pressable accessibilityRole="button"
            hitSlop={8}
            style={[styles.foraChip, p.foraDaRotacao && styles.foraChipAtivo]}
            onPress={(e) => {
              e.stopPropagation();
              onToggleForaDaRotacao(p);
            }}
          >
            <Ionicons
              name={p.foraDaRotacao ? 'refresh-outline' : p.presente ? 'exit-outline' : 'close-outline'}
              size={13}
              color={p.foraDaRotacao ? colors.warning : colors.textMuted}
            />
            <Text style={[styles.foraChipTexto, p.foraDaRotacao && styles.foraChipTextoAtivo]}>
              {p.foraDaRotacao ? 'VOLTA' : p.presente ? 'FORA' : 'NÃO VEM'}
            </Text>
          </Pressable>
        )}
      </View>
    </Pressable>
  );
}

type Tab = 'checkin' | 'times' | 'partida';

const TABS: { key: Tab; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { key: 'checkin', label: 'Check-in', icon: 'checkmark-done-outline' },
  { key: 'times', label: 'Times', icon: 'people-outline' },
  { key: 'partida', label: 'Partida', icon: 'football-outline' },
];

export default function MatchdayScreenContent() {
  const { session, loaded: authLoaded } = useAuth();
  const {
    state,
    activePelada,
    activeEvent,
    loaded,
    undoStartMatchDay,
    togglePresente,
    toggleForaDaRotacao,
    reorderChegada,
    setTeamSize,
    drawTeams,
    setGoleiroModeLive,
    startMatch,
    pauseMatch,
    resumeMatch,
    endMatchTime,
    addMatchTime,
    logMatchEvent,
    recordResult,
    recordTie,
    undoDraw,
    substituteParticipant,
    assignTeamManual,
    applyGroupToTeam,
    reorderTeamQueue,
    setParticipantGroup,
    swapParticipants,
    moveParticipantToTeam,
    resetGamesPlayed,
    finishPelada,
    refreshFromRemote,
    renamePelada,
    updatePeladaDefaults,
    deletePelada,
    extendHoraFim,
    roleFor,
    isPeladaPro,
  } = useAppState();
  const [tab, setTab] = useState<Tab>('checkin');
  // TF-12 — empate em times fechados manda os DOIS times pra fila. Quando o
  // grupo prefere bater pênalti, o dono registra só o vencedor e a partida cai
  // no fluxo normal de resultado. A escolha é na hora, não config da pelada;
  // o app não guarda o placar da disputa, só quem ganhou.
  const [penaltyPick, setPenaltyPick] = useState(false);
  // Sub-aba da aba "Times". Sorteio ao vivo e times organizados são dois
  // jeitos de encher a quadra que se contradizem (um puxa indivíduos, o
  // outro põe um time inteiro pronto) — misturados na mesma tela, tocar no
  // sorteio por reflexo desmanchava o que tinha sido organizado. Só aparece
  // quando existe time organizado esperando; sem isso, é a tela de sempre.
  const [teamsMode, setTeamsMode] = useState<'organizados' | 'sorteio'>('organizados');
  const [navMenuOpen, setNavMenuOpen] = useState(false);
  const [teamDraw, setTeamDraw] = useState<{
    groupLabel: number;
    teamId: 'A' | 'B';
    missing: number;
    lenders: { fromGroupLabel: number; candidateIds: string[] };
  } | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // O campo carrega o valor SALVO, não um placeholder cinza. Antes o valor em
  // vigor era desenhado como placeholder e dividia a cor com o exemplo
  // ("ex: 6"), então o mesmo cinza queria dizer duas coisas opostas e o dono
  // não sabia se o número na tela já valia ou era só sugestão. Agora cinza é
  // sempre exemplo, e texto normal é sempre o que está gravado.
  const [teamSizeInput, setTeamSizeInput] = useState(() => {
    const saved = activeEvent?.teamSize ?? 0;
    return saved > 0 ? String(saved) : '';
  });
  const [goleiroLiveBusy, setGoleiroLiveBusy] = useState(false);
  const [goleiroLiveError, setGoleiroLiveError] = useState<string | null>(null);
  const [durationInput, setDurationInput] = useState('10');
  // Acréscimo de tempo ("mais 2 minutinhos") — atalhos + campo livre.
  const [extraMinutesInput, setExtraMinutesInput] = useState('');
  const [swapTargetId, setSwapTargetId] = useState<string | null>(null);
  const [matchEventTargetId, setMatchEventTargetId] = useState<string | null>(null);
  const [substituteTargetId, setSubstituteTargetId] = useState<string | null>(null);
  /** Time cuja VAGA DO GOL está sendo preenchida (aberta desde 29/08, quando o
   *  sorteio parou de fantasiar goleiro). */
  const [vagaDeGolAlvo, setVagaDeGolAlvo] = useState<'A' | 'B' | null>(null);
  // Hand-edited "próximo time (prévia)" — null means "use the algorithm's
  // suggestion as-is". Set once the dono swaps a name in the preview card;
  // cleared again after confirming (or discarding back to the suggestion).
  const [previewOverrideIds, setPreviewOverrideIds] = useState<string[] | null>(null);
  const [previewSwapTargetId, setPreviewSwapTargetId] = useState<string | null>(null);
  const [nowTick, setNowTick] = useState(Date.now());
  const [goalkeeperMemberIds, refetchGoalkeeperMemberIds] = useGoalkeeperMemberIds(activePelada, state.members);
  const [finishing, setFinishing] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  // Mesma régua do roster: pelada sem valor nenhum não fala de dinheiro — o
  // check-in dizia "0 de 0 pagos chegaram" numa pelada 100% grátis (UAT 28/08).
  const peladaCobra = (activePelada?.mensalistaValor ?? 0) > 0 || (activePelada?.diaristaValor ?? 0) > 0;
  const vocab = statusVocabulary(peladaCobra);

  // Pre-fills team size from the pelada's default the first time a round
  // has none set yet — still just a starting value, `handleSetTeamSize`
  // can always override it same as before. Placed above every early
  // return (hooks can't be conditional), guards live inside instead.
  // As funções do contexto trocam de identidade a cada render, então elas
  // ficam numa ref em vez de nas deps: com `setTeamSize` nas deps, o efeito
  // rodava em TODO render e, quando o push era recusado (offline, bastão
  // negado), o rollback devolvia teamSize=0 e o efeito semeava de novo —
  // laço infinito de diálogos "Não foi salvo". Semeia uma vez por rodada.
  const setTeamSizeRef = useRef(setTeamSize);
  setTeamSizeRef.current = setTeamSize;
  const teamSizeSemeadoParaRef = useRef<string | null>(null);
  useEffect(() => {
    if (!activeEvent || !activePelada) return;
    if ((activeEvent.teamSize ?? 0) > 0) return;
    if (!activePelada.defaultTeamSize) return;
    if (teamSizeSemeadoParaRef.current === activeEvent.id) return;
    teamSizeSemeadoParaRef.current = activeEvent.id;
    setTeamSizeRef.current(activePelada.defaultTeamSize);
  }, [activeEvent?.id, activeEvent?.teamSize, activePelada?.id, activePelada?.defaultTeamSize, activeEvent, activePelada]);
  // Reflete no campo o que está gravado — inclusive o valor que o efeito acima
  // acabou de semear a partir do padrão da pelada, que de outro modo ficaria
  // salvo sem aparecer. Sobrescreve o que estiver digitado se outro aparelho
  // salvar no meio, e é o que se quer: o campo mostra a verdade do servidor.
  useEffect(() => {
    const saved = activeEvent?.teamSize ?? 0;
    setTeamSizeInput(saved > 0 ? String(saved) : '');
  }, [activeEvent?.id, activeEvent?.teamSize]);
  const [showDrawMoment, setShowDrawMoment] = useState(false);
  // Tracks only the row currently mid-write (not a global lock) — the optimistic
  // dispatch in togglePresente already flips the row instantly, this just guards
  // against a double-tap on that same row before the write resolves.
  const [checkingInMemberId, setCheckingInMemberId] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [profileNames, setProfileNames] = useState<Record<string, { fullName: string | null; apelido: string | null; fotoUrl: string | null }>>({});
  const [skillRatings, setSkillRatings] = useState<Map<string, number>>(new Map());
  const [encerramentoTick, setEncerramentoTick] = useState(Date.now());
  const [encerramentoSnoozedUntil, setEncerramentoSnoozedUntil] = useState<number | null>(null);
  const { scrollHandler, headerAnimatedStyle } = useScrollFadeHeader();
  const { height: windowHeight } = useWindowDimensions();

  const match = activeEvent?.match;

  // Ticks independently of the match clock (which only runs during an active
  // partida) so the "chegou o horário de término" prompt below still shows up
  // even between partidas or before the first one starts.
  useEffect(() => {
    if (activeEvent?.status !== 'em_jogo') return;
    const interval = setInterval(() => setEncerramentoTick(Date.now()), 30000);
    return () => clearInterval(interval);
  }, [activeEvent?.status]);

  useEffect(() => {
    if (match?.status !== 'running') return;
    // nowTick holds whatever it was from before the match started (could be
    // minutes stale — nothing refreshed it while the organizer was still on
    // check-in/sorteio) — without this, remainingSeconds is computed against
    // that stale value for the first second, showing MORE time left than the
    // configured duration until the interval's first tick corrects it.
    setNowTick(Date.now());
    const interval = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [match?.status]);

  // Mesma razão da ref acima: `endMatchTime` muda a cada render. E o fim de
  // tempo dispara UMA vez por partida (chave = startedAt): se o push for
  // recusado, o rollback deixa `running` com tempo esgotado e, sem a trava,
  // cada tique do relógio abriria outro diálogo.
  const endMatchTimeRef = useRef(endMatchTime);
  endMatchTimeRef.current = endMatchTime;
  const fimDisparadoParaRef = useRef<number | null>(null);
  useEffect(() => {
    if (match?.status !== 'running') return;
    const remaining = match.durationSeconds - Math.floor((nowTick - match.startedAt) / 1000);
    if (remaining <= 0 && fimDisparadoParaRef.current !== match.startedAt) {
      fimDisparadoParaRef.current = match.startedAt;
      endMatchTimeRef.current();
      try {
        Vibration.vibrate(500);
      } catch {
        // vibration unsupported on this platform/browser — silent no-op
      }
    }
  }, [nowTick, match]);

  // `state.members` gets a new array reference on every HYDRATE (i.e. every
  // pull — app open, tab focus, every write, every realtime event), so
  // depending on it directly re-ran this profiles fetch far more often than
  // membership actually changed. Depending on this joined-ids string instead
  // means the effect below only refires when the actual set of relevant
  // userIds changes.
  const relevantUserIdsKey = useMemo(
    () =>
      state.members
        .filter((member) => member.peladaId === activePelada?.id && member.userId)
        .map((member) => member.userId!)
        .sort()
        .join(','),
    [state.members, activePelada?.id]
  );

  useEffect(() => {
    const membersWithAccounts = state.members.filter((member) => member.peladaId === activePelada?.id && member.userId);
    const userIds = membersWithAccounts.map((member) => member.userId!);
    if (userIds.length === 0) {
      setProfileNames({});
      return;
    }
    let cancelled = false;
    supabase
      .from('profiles')
      .select('id, full_name, apelido, foto_url')
      .in('id', userIds)
      // Bucket privado: assina antes de montar o mapa que a tela consome.
      .then(({ data }) => assinarFotosDasLinhas((data ?? []) as Record<string, unknown>[], ['foto_url']))
      .then((linhas) => {
        if (cancelled) return;
        const byUserId = Object.fromEntries(
          (linhas as { id: string; full_name: string | null; apelido: string | null; foto_url: string | null }[]).map((profile) => [
            profile.id,
            { fullName: profile.full_name, apelido: profile.apelido, fotoUrl: profile.foto_url },
          ])
        );
        const byMemberId = Object.fromEntries(
          membersWithAccounts.map((member) => [
            member.id,
            byUserId[member.userId!] ?? { fullName: null, apelido: null, fotoUrl: null },
          ])
        );
        setProfileNames(byMemberId);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [relevantUserIdsKey]);

  useEffect(() => {
    if (!activePelada) return;
    supabase.from('member_skill_ratings').select('member_id,stars').eq('pelada_id', activePelada.id)
      .then(({ data }) => setSkillRatings(new Map((data ?? []).map((row) => [row.member_id, row.stars]))));
  }, [activePelada?.id]);

  // Nome por membro, memoizado aqui em cima porque a lista de "Aguardando"
  // ordena por ele e este bloco precisa ficar acima de qualquer early return
  // (hooks não podem rodar condicionalmente).
  const nomePorMembro = useMemo(
    () => new Map(state.members.filter((m) => m.peladaId === activePelada?.id).map((m) => [m.id, m.name])),
    [state.members, activePelada?.id]
  );

  // Arrived, ordered top-to-bottom by who got there first — chegadaOrdem (drag
  // override) wins over the chegouEm timestamp when both are set. Waiting
  // players are listed alphabetically (see the comment inside).
  // Memoized on activeEvent's participants specifically (not recomputed on
  // every render) — this screen re-renders every second while a match is
  // running (nowTick) and every 30s regardless (encerramentoTick); without
  // this, a fresh array identity landed on DraggableFlatList's `data` prop on
  // each of those ticks and reset the gesture mid-drag ("fica subindo de
  // novo"). Must stay above every early return below — hooks can't run
  // conditionally.
  // Reordenar é modo, não gesto ambiente. A lista arrastável e o ScrollView da
  // página disputam o mesmo gesto vertical, e com `scrollEnabled={false}` na
  // lista quem perde é o scroll: o dono relatava "só consigo rolar
  // randomicamente" — e rolava liso justamente quando NINGUÉM tinha chegado,
  // porque aí a lista arrastável nem era montada. Nenhum ajuste de ativação
  // resolve uma disputa que não deveria existir: fora do modo, a lista é a
  // simples e o scroll é perfeito; dentro dele, arrastar é o único gesto da
  // tela. Reordenar vira ato pedido, não acidente.
  const [reordenandoChegada, setReordenandoChegada] = useState(false);

  const { arrived, waiting } = useMemo(() => {
    const arrivalRank = (p: Participant) => {
      if (p.chegadaOrdem != null) return p.chegadaOrdem;
      const t = p.chegouEm ? Date.parse(p.chegouEm) : NaN;
      return Number.isFinite(t) ? t : Number.MAX_SAFE_INTEGER;
    };
    const eligibleNow = (activeEvent?.participants ?? []).filter((p) => p.status === 'confirmado');
    return {
      arrived: eligibleNow.filter((p) => p.presente).sort((a, b) => arrivalRank(a) - arrivalRank(b)),
      // Por nome: quem ainda não chegou não tem ordem nenhuma pra respeitar, e
      // sem ordenar a lista saía embaralhada (a ordem em que o banco devolveu),
      // mudando de posição a cada sync — procurar alguém pra marcar virava
      // caça. A ordem daqui é só visual: fila e prioridade saem de
      // `chegouEm`/`chegadaOrdem`/`queuePosition`, nunca da posição na lista.
      // A lista "Chegaram" acima é o oposto e não pode ser ordenada assim: lá a
      // ordem É o dado (é o que o arrasto corrige).
      // Quem avisou que não vem cai pro fim da lista, ainda visível (pode
      // aparecer assim mesmo) mas fora do meio de quem a diretoria ainda
      // espera — que é justamente o serviço que a marcação presta.
      waiting: eligibleNow
        .filter((p) => !p.presente)
        .sort(
          (a, b) =>
            Number(!!a.foraDaRotacao) - Number(!!b.foraDaRotacao) ||
            (nomePorMembro.get(a.memberId) ?? '').localeCompare(nomePorMembro.get(b.memberId) ?? '', 'pt-BR')
        ),
    };
  }, [activeEvent?.participants, nomePorMembro]);

  if (authLoaded && !session) {
    return <Redirect href="/login" />;
  }

  if (loaded && !activePelada) {
    return <Redirect href="/create-event" />;
  }
  // Pelada exists but no active event — e.g. right after "Finalizar Pelada"
  // clears activeEvent before the explicit router.replace('/mercado') lands.
  // /create-event is for starting a brand-new pelada from scratch, not the
  // right landing spot when one already exists; /roster knows how to render
  // whatever state the pelada is actually in (needs marking, etc).
  if (loaded && !activeEvent) {
    return <Redirect href="/roster" />;
  }

  const pelada = activePelada;
  const event = activeEvent;
  if (!pelada || !event) return null;

  if (!event.started) {
    return <Redirect href="/roster" />;
  }

  const role = roleFor(pelada.id);
  const canManage = role === 'dono' || role === 'diretoria';

  // Server-side auto_close_peladas only archives 20min past hora_fim (grace
  // period) so this prompt gets first shot at it — finalize now or push the
  // deadline back, instead of the round just vanishing with no warning.
  const encerramentoTarget = (() => {
    if (!pelada.autoEncerramentoEnabled || !event.horaFim || event.status !== 'em_jogo') return null;
    const [dd, mm, yyyy] = event.date.split('/').map(Number);
    const [hh, min] = event.horaFim.split(':').map(Number);
    if (!dd || !mm || !yyyy || Number.isNaN(hh) || Number.isNaN(min)) return null;
    return new Date(yyyy, mm - 1, dd, hh, min).getTime();
  })();
  const showEncerramentoPrompt =
    canManage &&
    encerramentoTarget != null &&
    encerramentoTick >= encerramentoTarget &&
    (encerramentoSnoozedUntil == null || encerramentoTick >= encerramentoSnoozedUntil);

  async function handleFinishPelada() {
    setFinishing(true);
    const error = await finishPelada();
    if (error) {
      setFinishing(false);
      confirmAction('Não deu', error, 'OK', () => {});
      return;
    }
    router.replace('/mercado' as never);
  }
  const myMemberId = state.members.find((member) => member.peladaId === pelada.id && member.userId === session?.user.id)?.id;
  const navMenuItems = [
    { key: 'ranking', icon: 'trophy-outline' as const, label: 'Ranking/Temporada', badge: 'PRO', onPress: () => { setNavMenuOpen(false); router.push('/ranking'); } },
    { key: 'birthdays', icon: 'gift-outline' as const, label: 'Aniversariantes', onPress: () => { setNavMenuOpen(false); router.push('/birthdays'); } },
    ...(canManage
      ? [
          { key: 'invite', icon: 'person-add-outline' as const, label: 'Convidar jogadores', onPress: () => { setNavMenuOpen(false); router.push('/invite'); } },
          { key: 'manage', icon: 'shield-outline' as const, label: 'Gerenciar', onPress: () => { setNavMenuOpen(false); router.push('/manage'); } },
          { key: 'settings', icon: 'settings-outline' as const, label: 'Configurações da pelada', onPress: () => { setNavMenuOpen(false); setSettingsOpen(true); } },
        ]
      : []),
    { key: 'financeiro', icon: 'cash-outline' as const, label: 'Financeiro', badge: 'PRO', onPress: () => { setNavMenuOpen(false); router.push('/financeiro' as never); } },
    { key: 'history', icon: 'time-outline' as const, label: 'Histórico', onPress: () => { setNavMenuOpen(false); router.push('/history'); } },
    { key: 'mural', icon: 'megaphone-outline' as const, label: 'Mural', badge: 'PRO', onPress: () => { setNavMenuOpen(false); router.push('/mural' as never); } },
    { key: 'mercado', icon: 'pricetags-outline' as const, label: 'Tribunal da Pelada', onPress: () => { setNavMenuOpen(false); router.push('/mercado' as never); } },
  ];

  const nameById = new Map(
    state.members.filter((m) => m.peladaId === pelada.id).map((m) => [m.id, m.name])
  );

  // Only players who actually paid (confirmado) are eligible to check in at the field.
  const eligible = event.participants.filter((p) => p.status === 'confirmado');
  const presenteCount = eligible.filter((p) => p.presente).length;
  // A linha do próprio usuário — sai de `eligible`, não de `participants`, para
  // que o botão "Cheguei" só apareça pra quem a RPC `set_my_presence` de fato
  // aceita (ela exige status 'confirmado'). Quem só declarou presença e ainda
  // não teve baixa continua sem botão, em vez de levar erro ao tocar.
  const myParticipant = myMemberId ? eligible.find((p) => p.memberId === myMemberId) : undefined;
  const teamSize = event.teamSize ?? 0;
  /**
   * Quantos jogadores de LINHA o time fechado tem.
   *
   * `teamSize` inclui a vaga do goleiro quando `goleiroMode` está ligado, mas
   * grupo organizado é só gente de linha — o goleiro entra pela fila própria
   * (TF-11). Misturar os dois fazia todo time completo aparecer como "faltam
   * 1" na fila e mandava puxar do próximo time pra tapar buraco inexistente.
   */
  const lineTeamSize = Math.max(1, teamSize - (activePelada?.goleiroMode ? 1 : 0));

  // Estado do botão do tamanho do time. `dirty` é o que faz o toque valer
  // alguma coisa — antes o botão aceitava toque com o campo vazio e desistia
  // calado (`parseInt('')` é NaN), o que lia como "salvei e não aconteceu
  // nada". `saved` troca o rótulo pra "Salvo" e é a única confirmação visível
  // de que o número em vigor é o que está no campo.
  const teamSizeTyped = teamSizeInput.trim();
  const teamSizeSaved = teamSize > 0 && teamSizeTyped === String(teamSize);
  const teamSizeDirty =
    teamSizeTyped.length > 0 && !teamSizeSaved && parseInt(teamSizeTyped, 10) > 0;

  const teamA = event.participants.filter((p) => p.teamId === 'A');
  const teamB = event.participants.filter((p) => p.teamId === 'B');
  const queue = event.participants
    .filter((p) => p.teamId == null && p.queuePosition != null)
    .sort((a, b) => (a.queuePosition ?? 0) - (b.queuePosition ?? 0));
  // Quem está presente e ainda não entrou em quadra nenhuma vez. Espera desde
  // o começo sem jogar, então entra ANTES de toda a fila (SRT-02) — mas até
  // 2026-08-21 aparecia só como "Disponível", fora do card, como se não
  // estivesse esperando nada.
  const aguardandoPrimeiraEntrada = event.participants
    .filter((p) => p.teamId == null && p.queuePosition == null && p.presente && !p.foraDaRotacao)
    .sort((a, b) => {
      const chegada = (x: Participant) =>
        x.chegadaOrdem ?? (x.chegouEm ? Date.parse(x.chegouEm) : Number.MAX_SAFE_INTEGER);
      return chegada(a) - chegada(b);
    });
  // Só quem CHEGOU. O card se chama "Jogadores da rodada" e promete no
  // subtítulo que quem jogou menos entra antes — mas listava os participantes
  // todos, então numa pelada de 30 confirmados com 8 presentes ele mostrava 22
  // linhas de gente que nem apareceu. Quem ainda não veio é assunto do
  // check-in; aqui é a superfície de mexer em quem já está na pelada.
  const rosterPlayers = event.participants
    .filter((p) => p.presente)
    .sort((a, b) => {
      // Congelado vai pro fim: ele não entra na próxima, então não tem o que
      // fazer no meio de quem está esperando a vez.
      const locationRank = (p: Participant) =>
        p.foraDaRotacao ? 4 : p.teamId === 'A' ? 0 : p.teamId === 'B' ? 1 : p.queuePosition != null ? 2 : 3;
      return (
        locationRank(a) - locationRank(b) ||
        (a.gamesPlayed ?? 0) - (b.gamesPlayed ?? 0) ||
        nameOf(a).localeCompare(nameOf(b))
      );
    });

  // Times fechados: a fila e' de TIMES, nao de jogadores. Ver
  // `.specs/features/times-fechados/`.
  const modoTimesFechados = activePelada?.modoTimes === 'fechados';

  const emptySlots = (teamA.length === 0 ? 1 : 0) + (teamB.length === 0 ? 1 : 0);
  // Remaining capacity per team — NOT the same as "empty": a team can be
  // partially filled by a manual pick (ASSIGN_PARTICIPANT_TO_TEAM) before
  // "Sortear" runs for whatever's left. Everything that decides how many
  // more players are actually needed has to use this, not emptySlots, or a
  // manual pick makes the count go wrong ("3/3" that's really still short).
  const capacityA = teamSize > 0 ? Math.max(0, teamSize - teamA.length) : 0;
  const capacityB = teamSize > 0 ? Math.max(0, teamSize - teamB.length) : 0;
  const totalCapacity = capacityA + capacityB;
  const eligiblePoolCount = event.participants.filter(
    (p) => p.presente && p.teamId == null && !p.foraDaRotacao
  ).length;
  const canDraw = teamSize > 0 && totalCapacity > 0 && eligiblePoolCount >= totalCapacity;
  const drawLabel = emptySlots === 2 ? 'Sortear Times' : 'Sortear Desafiante';
  const missingPlayersToDraw = Math.max(0, totalCapacity - eligiblePoolCount);
  // Read-only preview of who'd make up the NEXT team if drawn right now —
  // only makes sense when there's a single clear "next" slot: one team still
  // playing/already won (emptySlots=0, previews who replaces whoever loses)
  // or one team already empty waiting for a challenger (emptySlots=1). When
  // BOTH teams are empty (emptySlots=2) — the very first sorteio of the day,
  // or right after a RECORD_TIE sent both teams back to redraw from scratch —
  // there's no "current" team to be "next" to, so no preview.
  //
  // Split into "locked" (whole gamesPlayed groups that fit entirely within
  // the needed slots — no ambiguity, they're in regardless of tiebreak) and
  // "pool" (the one boundary group that's larger than the slots left over,
  // where the real draw's tiebreak decides who of them actually gets in).
  // If "Ordem de chegada" is off for this pelada, that tiebreak is a real
  // random shuffle at draw time — showing a fixed order for the pool would
  // misrepresent the draw, so pool players are shown unordered/unranked with
  // a note instead of pretending we know who wins the tiebreak.
  // totalCapacity>0 means at least one team is short some real players right
  // now (including a manual pick having partially filled it) — preview
  // exactly that many. totalCapacity===0 means both teams are currently full
  // (match running) — preview a full team's worth, forecasting who replaces
  // whoever loses once the match ends.
  const needed = totalCapacity > 0 ? totalCapacity : teamSize;
  // Mesmo valor efetivo que o sorteio usa — em pelada free os ajustes de
  // sorteio não valem, então o previsor não pode prometer um critério que o
  // sorteio não vai aplicar.
  const sorteioOptions = effectiveSorteioOptions(activePelada, isPeladaPro(activePelada?.id ?? ''));
  const useChegadaTiebreak = sorteioOptions.ordemChegada;
  // Mesma porta que o sorteio usa: sem classificação ligada não existe nota
  // nenhuma pra mostrar. Em cima disso, a pelada escolhe se o grupo inteiro vê
  // ou só a diretoria (EQV-04) — a diretoria vê sempre, e a RLS de
  // `member_skill_ratings` faz valer a mesma regra no banco.
  const podeVerEstrelas =
    sorteioOptions.classificacao &&
    (canManage || (activePelada?.estrelasVisiveisParaTodos ?? true));
  // Goleiros livres agora — usado tanto pra reservar a vaga do gol na previsão
  // quanto pelos cards abaixo.
  const freeCheckedInKeeperCount = event.participants.filter(
    (p) => goalkeeperMemberIds.has(p.memberId) && p.teamId == null && p.presente && !p.foraDaRotacao
  ).length;
  const { lockedPreview, poolPreview, previewNeeded } = (() => {
    if (teamSize === 0 || emptySlots === 2) {
      return { lockedPreview: [] as Participant[], poolPreview: [] as Participant[], previewNeeded: needed };
    }
    const eligibleWaiting = event.participants.filter((p) => p.presente && p.teamId == null && !p.foraDaRotacao);
    // GSF-01 — o previsor lê a MESMA fila única que o sorteio passou a usar.
    // Até 2026-08-26 ele reservava a vaga do gol e tirava os goleiros do
    // páreo, espelhando o motor de então. O motor mudou; se este bloco não
    // mudasse junto, a tela prometeria um time e o sorteio entregaria outro —
    // o defeito que `sorteio-espera-preservada` já documentou uma vez.
    const vagasDeLinha = needed;
    const linhaEsperando = eligibleWaiting;

    // A ordem é a do MOTOR (`priorityOrder`), não mais "quem jogou menos".
    // Desde 788214e quem manda é tempo de espera: quem nunca entrou primeiro,
    // depois a fila por `queuePosition`. O previsor tinha ficado no critério
    // aposentado e mostrava uma ordem que o sorteio não ia seguir — quem tinha
    // acabado de sair aparecia na frente de quem estava esperando há mais
    // tempo, que é exatamente o problema que a reescrita resolveu.
    const nuncaEntraram = linhaEsperando.filter((p) => p.queuePosition == null);
    if (!useChegadaTiebreak && nuncaEntraram.length > vagasDeLinha) {
      // Sem ordem de chegada, o desempate entre quem nunca entrou é sorteio de
      // verdade na hora — mostrar uma ordem fixa seria inventar o resultado.
      return { lockedPreview: [], poolPreview: nuncaEntraram, previewNeeded: vagasDeLinha };
    }
    const ordenados = priorityOrder(linhaEsperando, undefined, useChegadaTiebreak)
      .map((id) => linhaEsperando.find((p) => p.memberId === id))
      .filter((p): p is Participant => p != null);

    // GSF-03 (restaurado em cf61698) — a vaga do gol é DO GOLEIRO, e o motor
    // a resolve ANTES de escolher o resto. O comentário acima descreve o motor
    // de uma versão anterior do MESMO dia, que tinha abolido a reserva; ela
    // voltou no primeiro sorteio real e este previsor ficou para trás. Sem
    // isto, com dois de linha na frente de um goleiro na fila, a tela promete
    // um time sem goleiro e o sorteio entrega outras pessoas.
    const alvo: 'A' | 'B' | null = capacityA > 0 ? 'A' : capacityB > 0 ? 'B' : null;
    // Alvo nulo = previsão de meio de partida: o time que vier substituir o
    // perdedor nasce vazio, então precisa de gol.
    const precisaDeGoleiro =
      alvo == null || !event.participants.some((p) => p.teamId === alvo && p.pinned);
    const goleiroReservado = precisaDeGoleiro
      ? ordenados.find((p) => goalkeeperMemberIds.has(p.memberId))
      : undefined;
    // As vagas de linha preferem jogador de linha: goleiro só ocupa uma delas
    // quando não sobrou mais ninguém. Segurar o goleiro aqui é o que mantém um
    // deles livre para o gol do time seguinte.
    const restantes = ordenados.filter((p) => p.memberId !== goleiroReservado?.memberId);
    const linha = restantes.filter((p) => !goalkeeperMemberIds.has(p.memberId));
    const goleirosSobrando = restantes.filter((p) => goalkeeperMemberIds.has(p.memberId));
    const vagasSobrando = vagasDeLinha - (goleiroReservado ? 1 : 0);
    const escolhidos = [
      ...(goleiroReservado ? [goleiroReservado] : []),
      ...[...linha, ...goleirosSobrando].slice(0, Math.max(0, vagasSobrando)),
    ];
    return {
      lockedPreview: escolhidos,
      poolPreview: [],
      previewNeeded: vagasDeLinha,
    };
  })();
  const poolSlotsLeft = previewNeeded - lockedPreview.length;

  // Only committable when there's an actual open slot right now (totalCapacity
  // > 0) — the mid-match forecast (both teams full) is read-only, nothing to
  // assign into yet. When committable, it's always exactly one team (preview
  // itself is gated to emptySlots<=1, so both teams needing players at once
  // never reaches this point).
  const previewTargetTeamId: 'A' | 'B' | null = capacityA > 0 ? 'A' : capacityB > 0 ? 'B' : null;
  // Times fixos organizados antecipadamente (roster's "Times" tab, groupLabel
  // 3+ never got applied to A/B there) — waiting their turn same as any
  // challenger, just as a whole pre-made group instead of individuals. Purely
  // additive: a pelada that never used group pre-organizing has no
  // groupLabel set on anyone, so this stays null and nothing here renders.
  const pendingGroupLabels = [
    ...new Set(
      event.participants
        .filter((p) => p.teamId == null && p.groupLabel != null)
        .map((p) => p.groupLabel!)
    ),
  ].sort((a, b) => a - b);
  const pendingGroupPlayersByLabel = new Map(
    pendingGroupLabels.map((label) => [
      label,
      event.participants.filter((p) => p.teamId == null && p.groupLabel === label),
    ])
  );
  // Um time fixo entra e sai inteiro, então o retrospecto dele é o de
  // qualquer integrante — mas uma substituição pode deixar alguém com
  // contagem menor, por isso o máximo do grupo (o que o TIME jogou), não a
  // média nem o primeiro.
  const groupStatsByLabel = new Map(
    pendingGroupLabels.map((label) => {
      const players = pendingGroupPlayersByLabel.get(label) ?? [];
      const maxOf = (pick: (p: Participant) => number | undefined) =>
        players.reduce((max, p) => Math.max(max, pick(p) ?? 0), 0);
      return [
        label,
        {
          jogos: maxOf((p) => p.gamesPlayed),
          vitorias: maxOf((p) => p.vitoriasDia),
          empates: maxOf((p) => p.empatesDia),
          derrotas: maxOf((p) => p.derrotasDia),
        },
      ];
    })
  );
  // Quem jogou menos aparece primeiro — é a ordem que o organizador quer
  // seguir pra revezar com justiça; empate de jogos mantém a ordem numérica.
  const pendingGroupLabelsByFairness = [...pendingGroupLabels].sort(
    (a, b) => (groupStatsByLabel.get(a)?.jogos ?? 0) - (groupStatsByLabel.get(b)?.jogos ?? 0) || a - b
  );
  // Sub-abas só existem quando há time organizado esperando. Sem isso a aba
  // "Times" segue exatamente como sempre foi (só o sorteio ao vivo).
  const hasFixedGroups = pendingGroupLabels.length > 0;
  const showOrganizadosMode = !hasFixedGroups || teamsMode === 'organizados';
  const showSorteioMode = !hasFixedGroups || teamsMode === 'sorteio';
  // PTE-01 — a fila de próximos times. Mesma ordem de prioridade do sorteio,
  // fatiada em blocos de `teamSize`, reconciliada contra o que a diretoria
  // montou à mão (`event.proximosTimes`). Fica visível e editável ENQUANTO a
  // partida corre, que é o ponto: hoje o organizador só consegue mexer no time
  // seguinte depois do apito, com a pelada inteira esperando por ele.
  const esperandoNaFila = event.participants.filter(
    (p) => p.presente && p.teamId == null && !p.foraDaRotacao
  );
  const nextTeams = buildNextTeams({
    waiting: esperandoNaFila,
    teamSize,
    override: event.proximosTimes ?? null,
    useChegada: useChegadaTiebreak,
    goalkeeperMemberIds,
  });

  // GSF-01 — não existe mais "o goleiro desta vaga". Ele entra pela fila comum
  // e já aparece no corpo da previsão como qualquer outro, então não há mais um
  // nome de goleiro a enxertar na hora de confirmar.
  //
  // A fila montada MANDA aqui. Ela e este previsor respondiam à mesma pergunta
  // por caminhos diferentes: o organizador arrumava o próximo time na tela da
  // fila e, no apito, este card oferecia outro. Havendo fila, o card confirma o
  // primeiro time dela; sem fila, segue a previsão de sempre.
  const filaBloco = nextTeams[0] ?? [];
  // A vaga do gol que a fila deixou aberta se fecha AQUI, com quem está livre
  // no momento de pôr em quadra. Sem isto o time entrava incompleto: a fila
  // guardou o lugar do goleiro que estava jogando, ele saiu no apito, e o card
  // confirmava só quem já tinha nome — foi o que o campo mostrou, com o time
  // entrando de um jogador só e o goleiro livre parado na fila.
  const disponiveisAgora = event.participants.filter(
    (p) => p.presente && p.teamId == null && !p.foraDaRotacao && !filaBloco.includes(p.memberId)
  );
  const filaPrimeiroTime =
    filaBloco.some((id) => id != null)
      ? completeNextTeam(
          filaBloco,
          priorityOrder(disponiveisAgora, undefined, useChegadaTiebreak),
          goalkeeperMemberIds
        )
      : [];
  const defaultPreviewIds =
    filaPrimeiroTime.length > 0
      ? filaPrimeiroTime
      : [...lockedPreview, ...poolPreview.slice(0, poolSlotsLeft)].map((p) => p.memberId);
  // Quem assume o gol quando este time entrar. Sem dizer, o reducer cai no
  // fallback "o último da lista" — que com a vaga do gol reservada aponta
  // justamente para um jogador de LINHA, já que o goleiro vem primeiro.
  const previewGoalkeeperId = defaultPreviewIds.length > 0 || previewOverrideIds != null
    ? (previewOverrideIds ?? defaultPreviewIds).find((id) => goalkeeperMemberIds.has(id))
    : undefined;
  const activePreviewIds = previewOverrideIds ?? defaultPreviewIds;
  const activePreviewPlayers = activePreviewIds
    .map((id) => event.participants.find((p) => p.memberId === id))
    .filter((p): p is Participant => p != null);
  // Who could swap IN to replace a name in the preview — anyone eligible and
  // waiting who isn't already in the preview itself.
  const previewSwapCandidates = event.participants
    .filter((p) => p.presente && p.teamId == null && !p.foraDaRotacao && !activePreviewIds.includes(p.memberId))
    .map((p) => ({ memberId: p.memberId, name: nameOf(p), location: 'Fila' }));

  // A pelada TEM goleiro quando alguém está marcado como tal. É o mesmo gatilho
  // que o motor da fila e o sorteio usam para decidir se existe vaga de gol.
  const peladaTemGoleiro = goalkeeperMemberIds.size > 0;
  /** Um time com a vaga do GOL aberta — buraco deliberado, não time incompleto.
   *
   *  Desde 29/08 o sorteio não fantasia mais um jogador de linha de goleiro:
   *  sem goleiro disponível a vaga fica aberta. Sem esta distinção aqui, a
   *  regra nova trancaria o "Iniciar Partida" e a tela não diria por quê — que
   *  foi exatamente o defeito GSF-01, com a vaga reservada que nunca fechava. */
  const soFaltaOGol = (time: Participant[]) =>
    peladaTemGoleiro && time.length === teamSize - 1 && !time.some((p) => p.pinned);
  const timePodeEntrar = (time: Participant[]) => time.length === teamSize || soFaltaOGol(time);
  const canStartMatch = teamSize > 0 && timePodeEntrar(teamA) && timePodeEntrar(teamB);
  /** Vai começar com alguém faltando no gol — a tela avisa, e deixa começar. */
  const comecaSemGoleiro = canStartMatch && (soFaltaOGol(teamA) || soFaltaOGol(teamB));

  const canSwap = !match; // roster locked in once a match has started
  // Tappable to swap pre-match (no match yet), to log events while the clock
  // runs, to substitute while paused — e também com a partida encerrada: na
  // quadra o gol sai no apito e só depois alguém registra, então bloquear a
  // marcação ali fazia perder lance real.
  const isPitchTappable =
    canManage &&
    (canSwap || match?.status === 'running' || match?.status === 'paused' || match?.status === 'ended');

  function nameOf(p: Participant) {
    return nameById.get(p.memberId) ?? '(sem nome)';
  }

  function fotoOf(p: Participant): string | undefined {
    return profileNames[p.memberId]?.fotoUrl ?? undefined;
  }

  function toRosterPlayers(team: Participant[]): RosterPlayer[] {
    return team.map((p) => ({
      memberId: p.memberId,
      name: nameOf(p),
      isGoalkeeper: !!p.pinned,
      fotoUrl: fotoOf(p),
      // `undefined` quando não pode ver ou quando não tem nota — o componente
      // trata os dois casos igual: não mostra estrela nenhuma (EQV-05).
      stars: podeVerEstrelas ? skillRatings.get(p.memberId) : undefined,
    }));
  }

  // "· FIXO" only means something when goleiroMode is actually on and the
  // pelada is configured to keep the same goalkeeper across matches — outside
  // that, the pin is just the naive "last of the draw chunk" fallback used
  // for the roster layout, and it can land on anyone every single sorteio.
  // Calling that "FIXO" was misleading (this pelada, no goalkeeper config,
  // still had it on Rato/tio purely from that fallback).
  const goalkeeperBadgeLabel =
    'GOLEIRO';

  function handleAddTime(minutes: number) {
    if (!Number.isFinite(minutes) || minutes <= 0) return;
    void guardedAction(() => addMatchTime(Math.round(minutes * 60)));
    setExtraMinutesInput('');
  }

  /** Acréscimo de tempo, disponível com a partida correndo, pausada ou já
   *  encerrada. No caso encerrado o cronômetro REABRE marcando só o
   *  acréscimo — era o pedido: "deixa mais 1 ou 2 minutos" sem ter que
   *  escolher vencedor às pressas. */
  function renderAddTimeControls() {
    if (!canManage) return null;
    return (
      <View style={styles.addTimeWrap}>
        <Text style={styles.cardSubtle}>
          {match?.status === 'ended' ? 'Faltou tempo? Volte a partida:' : 'Acrescentar tempo:'}
        </Text>
        <View style={styles.teamSizeInputRow}>
          <AnimatedButton
            label="+1 min"
            variant="secondary"
            disabled={actionBusy}
            onPress={() => handleAddTime(1)}
            style={{ flex: 1 }}
          />
          <AnimatedButton
            label="+2 min"
            variant="secondary"
            disabled={actionBusy}
            onPress={() => handleAddTime(2)}
            style={{ flex: 1 }}
          />
          <AnimatedButton
            label="+5 min"
            variant="secondary"
            disabled={actionBusy}
            onPress={() => handleAddTime(5)}
            style={{ flex: 1 }}
          />
        </View>
        <View style={styles.teamSizeInputRow}>
          <TextInput
            style={[styles.input, { flex: 1 }]}
            value={extraMinutesInput}
            onChangeText={setExtraMinutesInput}
            placeholder="outro"
            placeholderTextColor={colors.textMuted}
            keyboardType="numeric"
          />
          <Text style={styles.cardSubtle}>minutos</Text>
          <AnimatedButton
            label="Acrescentar"
            variant="secondary"
            disabled={actionBusy || !extraMinutesInput.trim()}
            onPress={() => handleAddTime(parseFloat(extraMinutesInput.replace(',', '.')))}
            style={{ flex: 1 }}
          />
        </View>
      </View>
    );
  }

  function handleSelect(memberId: string) {
    if (match?.status === 'running' || match?.status === 'ended') {
      setMatchEventTargetId(memberId);
      return;
    }
    // Paused — clock's stopped, so logging gol/falta/etc doesn't make sense,
    // but the player might still need to leave (injury is often exactly why
    // someone paused). Straight to substitution, skip the gol-modal entirely.
    if (match?.status === 'paused') {
      setSubstituteTargetId(memberId);
      return;
    }
    if (!canSwap) return;
    setSwapTargetId(memberId);
  }

  function handleCheckIn(participant: Participant) {
    if (!canManage && participant.memberId !== myMemberId) return;
    const displayName = nameOf(participant);
    const profile = profileNames[participant.memberId];
    const arrived = !participant.presente;
    confirmAction(
      arrived ? 'Confirmar chegada' : 'Desfazer chegada',
      arrived
        ? `Apelido: ${profile?.apelido ?? displayName}\nNome completo: ${profile?.fullName ?? 'não informado'}\n\nConfirmar que esta pessoa chegou?`
        : `Apelido: ${profile?.apelido ?? displayName}\n\nRemover a presença desta pessoa?`,
      arrived ? 'Confirmar chegada' : 'Remover presença',
      async () => {
        // Per-row lock, not a full-screen block — togglePresente flips the
        // row optimistically before the write even lands, this just stops a
        // double-tap on that same row while the confirming write is in flight.
        setCheckingInMemberId(participant.memberId);
        try {
          const error = await togglePresente(participant.memberId);
          if (error) confirmAction('Não deu', error, 'OK', () => {});
        } finally {
          setCheckingInMemberId(null);
        }
      },
      !arrived
    );
  }

  /** Entre partidas: tira do time E congela, num toque. Com a bola rolando
   *  quem faz isso é o modal de substituição, porque ali é preciso decidir
   *  quem entra no lugar; parada, não há vaga a preencher agora. */
  function handleSairDoTime(participant: Participant) {
    const displayName = nameOf(participant);
    confirmAction(
      'Acabou por hoje?',
      `${displayName} sai do time e para de entrar nos sorteios — machucou ou foi embora. Continua presente e continua na votação do Tribunal.`,
      'Tirar',
      () => guardedAction(() => substituteParticipant(participant.memberId, undefined, true))
    );
  }

  function handleToggleForaDaRotacao(participant: Participant) {
    const displayName = nameOf(participant);
    const goingOut = !participant.foraDaRotacao;
    const chegou = participant.presente;
    confirmAction(
      goingOut ? (chegou ? 'Tirar da rotação' : 'Não vem hoje?') : 'Voltar à lista',
      goingOut
        ? chegou
          ? `${displayName} para de entrar nos sorteios — machucou, cansou ou já foi embora. Presença, pagamento, jogos disputados e a votação do Tribunal continuam valendo. Dá pra reverter quando quiser.`
          : `${displayName} fica anotado como quem avisou que não vem. Some do meio de quem você ainda espera. Se ele aparecer, é só fazer o check-in normalmente.`
        : `${displayName} volta para a lista de sempre.`,
      goingOut ? (chegou ? 'Marcar fora' : 'Não vem') : 'Voltar',
      () => toggleForaDaRotacao(participant.memberId)
    );
  }

  // These are all synchronous local-reducer dispatches (debounced pushState underneath),
  // not awaited RPCs — the risk isn't a slow server round-trip, it's a rapid double-tap
  // firing the dispatch twice before React re-renders and the surrounding UI condition
  // (match status, showDrawMoment, etc) changes to hide/disable the button on its own.
  async function guardedAction(fn: () => void | Promise<unknown>) {
    if (actionBusy) return;
    setActionBusy(true);
    try {
      await fn();
    } finally {
      setActionBusy(false);
    }
  }

  function handleSetTeamSize() {
    const n = parseInt(teamSizeInput, 10);
    if (!Number.isNaN(n) && n > 0) {
      setTeamSize(n);
      // Não limpa o campo: limpar devolvia a tela ao estado anterior ao toque
      // (campo vazio, valor de volta ao cinza), e salvar ficava sem sinal
      // nenhum. Mantido preenchido, o botão passa a "Salvo" e desabilita —
      // essa é a confirmação.
    }
  }

  async function handleToggleGoleiroLive() {
    if (goleiroLiveBusy) return;
    setGoleiroLiveBusy(true);
    setGoleiroLiveError(null);
    const err = await setGoleiroModeLive(!activePelada?.goleiroMode);
    setGoleiroLiveBusy(false);
    if (err) setGoleiroLiveError(err);
  }

  function handleStartMatch() {
    if (!canStartMatch || actionBusy) return;
    // Partida nova não herda a escolha de pênalti da anterior.
    setPenaltyPick(false);
    const minutes = parseFloat(durationInput.replace(',', '.'));
    if (!Number.isNaN(minutes) && minutes > 0) {
      confirmAction(
        'Iniciar partida',
        `Começar uma partida de ${minutes} minuto${minutes === 1 ? '' : 's'} agora?`,
        'Iniciar',
        () => guardedAction(() => startMatch(Math.round(minutes * 60)))
      );
    }
  }

  async function handleRefresh() {
    if (refreshing) return;
    setRefreshing(true);
    await refreshFromRemote();
    refetchGoalkeeperMemberIds();
    setRefreshing(false);
  }

  const remainingSeconds =
    match?.status === 'running'
      ? Math.max(0, match.durationSeconds - Math.floor((nowTick - match.startedAt) / 1000))
      : match?.status === 'paused'
        ? (match.pausedRemainingSeconds ?? 0)
        : 0;

  // Quanto da partida em andamento já correu, de 0 a 1 — TF-10 usa isso como
  // teto pra não enfiar retardatário no time que está prestes a entrar. Sem
  // partida rolando não há relógio a consultar, e o teto não se aplica.
  const matchElapsedRatio =
    match && (match.status === 'running' || match.status === 'paused') && match.durationSeconds > 0
      ? 1 - remainingSeconds / match.durationSeconds
      : null;

  const matchTally = new Map<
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
  for (const e of match?.events ?? []) {
    const entry =
      matchTally.get(e.memberId) ?? {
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
    matchTally.set(e.memberId, entry);
  }

  // Live "Ações" feed — most recent first. A goal's assist (logged as its
  // own 'assistencia' event, immediately after) gets folded into the same
  // row instead of showing as a separate line.
  const timelineEntries = (() => {
    const events = match?.events ?? [];
    const entries: {
      key: string;
      memberId: string;
      type: 'gol' | 'falta' | 'desarme' | 'defesa_dificil' | 'defesa' | 'drible' | 'substituicao';
      elapsedSeconds?: number;
      relatedName?: string;
    }[] = [];
    for (let i = 0; i < events.length; i++) {
      const e = events[i];
      if (e.type === 'assistencia') continue;
      if (e.type === 'gol') {
        const assist = events[i + 1]?.type === 'assistencia' ? events[i + 1] : undefined;
        entries.push({
          key: `${i}`,
          memberId: e.memberId,
          type: 'gol',
          elapsedSeconds: e.elapsedSeconds,
          relatedName: assist ? nameById.get(assist.memberId) : undefined,
        });
        continue;
      }
      if (e.type === 'substituicao') {
        entries.push({
          key: `${i}`,
          memberId: e.memberId,
          type: 'substituicao',
          elapsedSeconds: e.elapsedSeconds,
          relatedName: e.relatedMemberId ? nameById.get(e.relatedMemberId) : undefined,
        });
        continue;
      }
      entries.push({ key: `${i}`, memberId: e.memberId, type: e.type, elapsedSeconds: e.elapsedSeconds });
    }
    return entries.reverse();
  })();

  const swapTarget = swapTargetId ? event.participants.find((p) => p.memberId === swapTargetId) : null;
  const swapTargets = (() => {
    if (!swapTarget) return [];
    // Só quem está DISPONÍVEL. Antes a lista era `participants` inteiro menos
    // a própria pessoa: numa pelada de 30 cadastrados com 8 presentes, o dono
    // via 29 nomes e podia escalar quem nem estava no ginásio. Quem está em
    // quadra continua listado — trocar alguém de um time pro outro é caso de
    // uso legítimo, e é por isso que os times viram seções em vez de sumirem.
    const elegiveis = event.participants.filter(
      (p) => p.memberId !== swapTarget.memberId && p.presente && !p.foraDaRotacao
    );
    // A fila sai na ordem REAL de entrada (a mesma do motor), não na ordem
    // interna dos participantes — que é arbitrária e era o que obrigava a
    // caçar nome na lista.
    const naFila = elegiveis.filter((p) => p.teamId == null);
    const ordemDaFila = priorityOrder(naFila, undefined, useChegadaTiebreak);
    const posicao = new Map(ordemDaFila.map((id, i) => [id, i]));
    const rotulo = (p: Participant) => {
      if (p.teamId != null) return undefined;
      const i = posicao.get(p.memberId);
      const nunca = p.queuePosition == null;
      return `${i === 0 ? 'próximo' : `${(i ?? 0) + 1}º da fila`}${nunca ? ' · nunca entrou' : ''}`;
    };
    const ordenado = [
      ...ordemDaFila
        .map((id) => naFila.find((p) => p.memberId === id))
        .filter((p): p is Participant => p != null),
      ...elegiveis.filter((p) => p.teamId === 'A'),
      ...elegiveis.filter((p) => p.teamId === 'B'),
    ];
    return ordenado.map((p) => ({
      memberId: p.memberId,
      name: nameOf(p),
      location: p.teamId === 'A' ? 'Time A' : p.teamId === 'B' ? 'Time B' : 'Fila',
      fotoUrl: fotoOf(p),
      note: rotulo(p),
      isGoalkeeper: goalkeeperMemberIds.has(p.memberId),
    }));
  })();

  const matchEventPlayer = matchEventTargetId
    ? event.participants.find((p) => p.memberId === matchEventTargetId)
    : null;
  const assistCandidates = matchEventPlayer
    ? event.participants
        .filter((p) => p.teamId === matchEventPlayer.teamId && p.memberId !== matchEventPlayer.memberId)
        .map((p) => ({ memberId: p.memberId, name: nameOf(p) }))
    : [];

  const substitutePlayer = substituteTargetId
    ? event.participants.find((p) => p.memberId === substituteTargetId)
    : null;
  // Onde cada um está agora. Até 29/08 a lista de substitutos era só a fila
  // (`teamId == null`), e o dono relatou o efeito: metade do elenco que ele
  // tinha marcado no check-in simplesmente não aparecia, sem explicação na
  // tela. Agora aparece todo mundo que está presente, dito por grupo — e
  // escolher quem já está em quadra vira TROCA DE LUGAR, não time com 7.
  const timeDaFilaPorMembro = new Map<string, number>();
  nextTeams.forEach((time, i) => {
    for (const id of time) if (id) timeDaFilaPorMembro.set(id, i + 1);
  });
  function localDoCandidato(p: Participant): { local: LocalDoCandidato; onde?: string } {
    if (p.teamId) return { local: 'quadra', onde: p.teamId === 'A' ? 'Time A' : 'Time B' };
    const posicao = timeDaFilaPorMembro.get(p.memberId);
    if (posicao) return { local: 'proximo', onde: `Time ${posicao} da fila` };
    return { local: 'fila' };
  }

  const substituteCandidates = [...event.participants]
    .filter(
      (p) =>
        p.presente &&
        !p.foraDaRotacao &&
        p.memberId !== substituteTargetId &&
        // Preenchendo a vaga do gol, quem já está NAQUELE time não é candidato.
        (vagaDeGolAlvo == null || p.teamId !== vagaDeGolAlvo)
    )
    .sort((a, b) => {
      const games = (a.gamesPlayed ?? 0) - (b.gamesPlayed ?? 0);
      if (games !== 0) return games;
      const rank = (p: Participant) => {
        if (p.chegadaOrdem != null) return p.chegadaOrdem;
        const t = p.chegouEm ? Date.parse(p.chegouEm) : NaN;
        return Number.isFinite(t) ? t : Number.MAX_SAFE_INTEGER;
      };
      return rank(a) - rank(b);
    })
    .map((p) => ({ memberId: p.memberId, name: nameOf(p), fotoUrl: fotoOf(p), ...localDoCandidato(p) }));

  /**
   * Botões de desfazer time.
   *
   * Ficavam só no ramo "times completos", então um time montado PELA METADE
   * (confirmar desafiante com gente faltando, sorteio parcial) não tinha como
   * ser desfeito — a única saída visível era "Resetar jogos", que é outra
   * coisa. Achado em campo no UAT de 2026-08-22.
   */
  function renderDesfazerTimes() {
    if (!canSwap || (teamA.length === 0 && teamB.length === 0)) return null;
    return (
      <View style={styles.inlineButtonRow}>
        {teamA.length > 0 && teamB.length > 0 && (
          <AnimatedButton
            label="Desfazer os dois times"
            variant="secondary"
            style={styles.inlineButton}
            onPress={() =>
              confirmAction(
                'Desfazer sorteio dos dois times?',
                'Todo mundo volta pra fila de espera — útil pra mudar o tamanho do time e sortear de novo do zero.',
                'Desfazer tudo',
                () =>
                  guardedAction(() => {
                    undoDraw('A');
                    undoDraw('B');
                  })
              )
            }
          />
        )}
        {teamA.length > 0 && (
          <AnimatedButton
            label="Desfazer Time A"
            variant="secondary"
            style={styles.inlineButton}
            onPress={() =>
              confirmAction(
                'Desfazer Time A?',
                'Os jogadores do Time A voltam pra fila de espera e você pode montar de novo.',
                'Desfazer',
                () => guardedAction(() => undoDraw('A'))
              )
            }
          />
        )}
        {teamB.length > 0 && (
          <AnimatedButton
            label="Desfazer Time B"
            variant="secondary"
            style={styles.inlineButton}
            onPress={() =>
              confirmAction(
                'Desfazer Time B?',
                'Os jogadores do Time B voltam pra fila de espera e você pode montar de novo.',
                'Desfazer',
                () => guardedAction(() => undoDraw('B'))
              )
            }
          />
        )}
      </View>
    );
  }

  function renderPitches() {
    // Conta pelo time GRAVADO em cada gol, não pelo time atual de quem marcou.
    // Somando por `teamA`/`teamB` (os jogadores em quadra agora), substituir
    // alguém fazia o gol dele sumir do placar na hora — justamente na tela em
    // que o dono escolhe o vencedor.
    const golsPorTime = (activeEvent?.match?.events ?? []).reduce(
      (total, lance) => {
        if (lance.type !== 'gol') return total;
        const time = teamOfMatchEvent(lance, activeEvent?.participants ?? []);
        if (time === 'A') total.a += 1;
        if (time === 'B') total.b += 1;
        return total;
      },
      { a: 0, b: 0 }
    );
    const goalsA = golsPorTime.a;
    const goalsB = golsPorTime.b;
    return (
      <>
        <View style={styles.hintRow}>
          <Ionicons name="information-circle-outline" size={14} color={colors.textMuted} />
          <Text style={styles.hint}>
            {match?.status === 'running'
              ? 'Toca em um jogador pra marcar gol, assistência, desarme, defesa difícil ou falta.'
              : match?.status === 'paused'
                ? 'Partida pausada — toca em um jogador pra substituir.'
                : canSwap
                  ? 'Toca em um jogador pra trocar de lugar/time.'
                  : 'Times travados durante a partida.'}
          </Text>
        </View>
        <View style={styles.matchupHeader}>
          <Text style={[styles.matchupTeam, { color: colors.teamA }]}>
            TIME A · {teamA.length} jogador{teamA.length === 1 ? '' : 'es'}
          </Text>
          <Text style={[styles.matchupTeam, { color: colors.teamB }]}>
            TIME B · {teamB.length} jogador{teamB.length === 1 ? '' : 'es'}
          </Text>
        </View>
        {podeVerEstrelas && (
          <TeamBalanceBar
            teamAMemberIds={teamA.map((p) => p.memberId)}
            teamBMemberIds={teamB.map((p) => p.memberId)}
            ratings={skillRatings}
          />
        )}
        <TeamsRoster
          teamA={toRosterPlayers(teamA)}
          teamB={toRosterPlayers(teamB)}
          colorA={colors.teamA}
          colorB={colors.teamB}
          onSelectPlayer={isPitchTappable ? handleSelect : undefined}
          goalkeeperLabel={goalkeeperBadgeLabel}
          vagaDeGolA={soFaltaOGol(teamA)}
          vagaDeGolB={soFaltaOGol(teamB)}
          onPressVaga={canManage ? (time) => setVagaDeGolAlvo(time) : undefined}
        />
        <View style={styles.scoreboard}>
          <Text style={[styles.scoreboardTeam, { color: colors.teamA }]}>A</Text>
          <Text style={styles.scoreboardScore}>
            {/* Real score stays up once the clock stops (paused/ended) too —
                that's exactly when you're picking the winner and need it most.
                Only falls back to dashes when there's no match at all yet. */}
            {match ? `${goalsA} × ${goalsB}` : '— × —'}
          </Text>
          <Text style={[styles.scoreboardTeam, { color: colors.teamB }]}>B</Text>
        </View>
      </>
    );
  }

  // Times fixos organizados com antecedência (aba "Times" do roster). Every
  // group still waiting is listed so the organizer picks WHICH one goes in —
  // not forced in numeric order. Shown alongside (not instead of) the
  // individual challenger preview below; nothing here changes that card.
  function renderFixedGroupsCard() {
    if (pendingGroupLabels.length === 0 || !previewTargetTeamId || !canManage) return null;
    const checkedInKeepers = freeCheckedInKeeperCount;
    const targetColor = previewTargetTeamId === 'A' ? colors.teamA : colors.teamB;
    return (
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Times organizados</Text>
        <View style={styles.fixedGroupsTargetRow}>
          <Text style={styles.cardSubtle}>Toque num time pra escalar como</Text>
          <View style={[styles.targetPill, { backgroundColor: `${targetColor}26`, borderColor: targetColor }]}>
            <Text style={[styles.targetPillText, { color: targetColor }]}>TIME {previewTargetTeamId}</Text>
          </View>
        </View>
        {activePelada?.goleiroMode && (
          <Text style={styles.cardSubtle}>
            {checkedInKeepers > 0
              ? 'O goleiro entra junto, por ordem de chegada.'
              : 'Nenhum goleiro fez check-in ainda — o time entra só com a linha.'}
          </Text>
        )}
        {pendingGroupLabelsByFairness.map((label, orderIndex) => {
          const groupPlayers = pendingGroupPlayersByLabel.get(label) ?? [];
          const stats = groupStatsByLabel.get(label) ?? { jogos: 0, vitorias: 0, empates: 0, derrotas: 0 };
          // Só destaca "descansou mais" quando há diferença real de jogos
          // entre os times esperando — com todos empatados, não há sugestão
          // a dar e o selo viraria enfeite.
          const fewestGames = groupStatsByLabel.get(pendingGroupLabelsByFairness[0])?.jogos ?? 0;
          const mostGames = groupStatsByLabel.get(pendingGroupLabelsByFairness[pendingGroupLabelsByFairness.length - 1])?.jogos ?? 0;
          const isNextByFairness = orderIndex === 0 && mostGames > fewestGames;
          // Presence per player, straight from the check-in tab — the whole
          // point of this card is picking which team can actually go on now,
          // and that's decided by who showed up, not by team number.
          const arrived = groupPlayers.filter((p) => p.presente).length;
          const allArrived = groupPlayers.length > 0 && arrived === groupPlayers.length;
          // Whole row is the target — a small "Entrar" button next to a list
          // of names never said WHERE it was entering, and read as a stray
          // control. The row itself carries the destination team's colour.
          return (
            <Pressable accessibilityRole="button"
              key={label}
              disabled={actionBusy}
              style={({ pressed }) => [
                styles.fixedGroupRow,
                { borderColor: allArrived ? targetColor : colors.border },
                pressed && { backgroundColor: `${targetColor}1a` },
                actionBusy && { opacity: 0.5 },
              ]}
              onPress={() => {
                // O reducer devolve o estado intacto quando não há `teamSize`
                // ou quando não sobra vaga (`APPLY_GROUP_TO_TEAM`, reducer.ts).
                // Sendo função pura, ele não tem como avisar — e o resultado
                // era o botão não fazer nada, sem uma palavra. Explicar aqui,
                // ANTES de despachar, é o que fecha o silêncio.
                const vagasLivres = previewTargetTeamId === 'A' ? capacityA : capacityB;
                if (!event?.teamSize) {
                  confirmAction(
                    'Defina o tamanho do time',
                    'A rodada ainda não tem quantos jogadores cada time leva, então não dá pra escalar um time inteiro de uma vez. Configure o tamanho do time e tente de novo.',
                    'OK',
                    () => {}
                  );
                  return;
                }
                if (vagasLivres <= 0) {
                  confirmAction(
                    'Sem vaga em quadra',
                    `O Time ${previewTargetTeamId} já está completo. Tire alguém da quadra antes de colocar o Time ${label}.`,
                    'OK',
                    () => {}
                  );
                  return;
                }
                const entramAgora = Math.min(groupPlayers.length, vagasLivres);
                confirmAction(
                  `Colocar Time ${label} na quadra?`,
                  `Esse time entra inteiro como Time ${previewTargetTeamId}.` +
                    (entramAgora < groupPlayers.length
                      ? ` Atenção: só cabem ${entramAgora} dos ${groupPlayers.length} — o resto continua marcado no Time ${label}, esperando vaga.`
                      : '') +
                    (allArrived
                      ? ''
                      : ` Atenção: só ${arrived} de ${groupPlayers.length} fizeram check-in — quem não chegou entra escalado mesmo assim.`) +
                    (activePelada?.goleiroMode && checkedInKeepers > 0
                      ? ' O primeiro goleiro que chegou e ainda está livre entra junto.'
                      : ''),
                  'Colocar',
                  () => guardedAction(() => applyGroupToTeam(label, previewTargetTeamId, goalkeeperMemberIds))
                );
              }}
            >
              <View style={{ flex: 1, minWidth: 0 }}>
                <View style={styles.fixedGroupHeaderRow}>
                  <Text style={styles.fixedGroupTitle}>Time {label}</Text>
                  <View
                    style={[
                      styles.arrivedPill,
                      allArrived
                        ? { backgroundColor: `${colors.primary}26`, borderColor: colors.primary }
                        : { backgroundColor: `${colors.warning}1f`, borderColor: colors.warning },
                    ]}
                  >
                    <Ionicons
                      name={allArrived ? 'checkmark-circle' : 'time-outline'}
                      size={12}
                      color={allArrived ? colors.primary : colors.warning}
                    />
                    <Text style={[styles.arrivedPillText, { color: allArrived ? colors.primary : colors.warning }]}>
                      {arrived}/{groupPlayers.length} chegaram
                    </Text>
                  </View>
                  {isNextByFairness && (
                    <View style={[styles.arrivedPill, { backgroundColor: `${colors.gold}1f`, borderColor: colors.gold }]}>
                      <Ionicons name="hourglass-outline" size={12} color={colors.gold} />
                      <Text style={[styles.arrivedPillText, { color: colors.gold }]}>DESCANSOU MAIS</Text>
                    </View>
                  )}
                </View>
                <View style={styles.groupStatsRow}>
                  <Text style={styles.groupStatsText}>
                    {stats.jogos === 0
                      ? 'Ainda não jogou'
                      : `${stats.jogos} jogo${stats.jogos === 1 ? '' : 's'}`}
                  </Text>
                  {stats.jogos > 0 && (
                    <>
                      <Text style={styles.groupStatsSep}>·</Text>
                      <Text style={[styles.groupStatsText, { color: colors.primary }]}>{stats.vitorias}V</Text>
                      <Text style={[styles.groupStatsText, { color: colors.textSecondary }]}>{stats.empates}E</Text>
                      <Text style={[styles.groupStatsText, { color: colors.danger }]}>{stats.derrotas}D</Text>
                    </>
                  )}
                </View>
                <View style={styles.fixedGroupNameWrap}>
                  {groupPlayers.map((p) => (
                    <View key={p.memberId} style={styles.namePill}>
                      <Ionicons
                        name={p.presente ? 'checkmark-circle' : 'ellipse-outline'}
                        size={11}
                        color={p.presente ? colors.primary : colors.textMuted}
                      />
                      <Text style={[styles.namePillText, !p.presente && styles.namePillTextAbsent]} numberOfLines={1}>
                        {nameOf(p)}
                      </Text>
                    </View>
                  ))}
                </View>
              </View>
              <View style={styles.fixedGroupGo}>
                <Text style={[styles.fixedGroupGoText, { color: targetColor }]}>
                  Escalar no {previewTargetTeamId}
                </Text>
                <Ionicons name="arrow-forward-circle" size={22} color={targetColor} />
              </View>
            </Pressable>
          );
        })}
      </View>
    );
  }

  // Own card, shown independently of tab/match state — this is the whole
  // point: it stays visible and up to date WHILE the current match is still
  // running (not just after "Sortear"/after the match ends), so the next
  // team is already correct by the time it's needed.
  function renderChallengerPreviewCard() {
    if (activePreviewPlayers.length === 0) return null;
    // This card builds the next team from INDIVIDUALS (fewest games, then
    // arrival) — the opposite of the times fixos model. With pre-organized
    // groups still waiting, it proposed a mix of players from different
    // fixed teams, i.e. exactly the thing the organizer set up to avoid.
    // The "Times organizados" card above owns this decision in that case.
    if (pendingGroupLabels.length > 0) return null;
    const editable = canManage && previewTargetTeamId != null;
    const isOverridden = previewOverrideIds != null;
    return (
      <View style={[styles.card, styles.previewCard]}>
        <View style={styles.previewHeader}>
          <Text style={styles.cardTitle}>Próximo time</Text>
          {editable && <Text style={styles.previewEditableBadge}>EDITÁVEL</Text>}
        </View>
        {/* Conta só as vagas de LINHA: a do goleiro é reservada e preenchida
            pela fila própria dele no sorteio. Contra o total do time, um time
            completo lia "5/6" e parecia faltar gente. */}
        <Text style={styles.cardSubtle}>
          {activePreviewPlayers.length}/{previewNeeded}
          
          {editable ? ' — edite quem quiser antes de confirmar' : ' — atualiza sozinho conforme o check-in chega'}
        </Text>
        {editable && (
          <View style={styles.previewInstruction}>
            <Ionicons name="swap-horizontal-outline" size={16} color={colors.primary} />
            <Text style={styles.previewInstructionText}>Toque em um jogador para trocar por alguém da fila.</Text>
          </View>
        )}
        {isOverridden ? (
          <View style={styles.checkinList}>
            {activePreviewPlayers.map((p) => (
              <Pressable accessibilityRole="button"
                key={p.memberId}
                style={[styles.challengerPreviewRow, editable && styles.challengerPreviewRowEditable]}
                disabled={!editable}
                onPress={() => editable && setPreviewSwapTargetId(p.memberId)}
              >
                <Avatar name={nameOf(p)} size={22} uri={fotoOf(p)} />
                <Text style={[styles.checkinName, { flex: 1 }]} numberOfLines={1}>
                  {nameOf(p)}
                </Text>
                {editable && (
                  <View style={styles.previewSwapButton}>
                    <Ionicons name="swap-horizontal-outline" size={16} color={colors.primary} />
                  </View>
                )}
              </Pressable>
            ))}
          </View>
        ) : (
          <>
            {lockedPreview.length > 0 && (
              <>
                  {/* Não é mais "jogaram menos": desde 788214e a ordem é tempo
                      de espera (quem nunca entrou, depois a fila). O rótulo
                      antigo prometia um critério que o sorteio abandonou. */}
                  <Text style={styles.checkinSectionLabel}>Entram primeiro — esperaram mais</Text>
                  <View style={styles.checkinList}>
                    {lockedPreview.map((p) => (
                    <Pressable accessibilityRole="button"
                      key={p.memberId}
                      style={[styles.challengerPreviewRow, editable && styles.challengerPreviewRowEditable]}
                      disabled={!editable}
                      onPress={() => editable && setPreviewSwapTargetId(p.memberId)}
                    >
                      <Avatar name={nameOf(p)} size={22} uri={fotoOf(p)} />
                      <Text style={[styles.checkinName, { flex: 1 }]} numberOfLines={1}>
                        {nameOf(p)}
                      </Text>
                      {editable && (
                        <View style={styles.previewSwapButton}>
                          <Ionicons name="swap-horizontal-outline" size={16} color={colors.primary} />
                        </View>
                      )}
                    </Pressable>
                  ))}
                </View>
              </>
            )}
            {poolPreview.slice(0, poolSlotsLeft).length > 0 && (
              <>
                <Text style={styles.checkinSectionLabel}>
                  {`Ninguém entrou em quadra ainda — o sorteio decide (${poolSlotsLeft} vaga${poolSlotsLeft === 1 ? '' : 's'})`}
                </Text>
                  <View style={styles.checkinList}>
                    {poolPreview.slice(0, poolSlotsLeft).map((p) => (
                    <Pressable accessibilityRole="button"
                      key={p.memberId}
                      style={[styles.challengerPreviewRow, editable && styles.challengerPreviewRowEditable]}
                      disabled={!editable}
                      onPress={() => editable && setPreviewSwapTargetId(p.memberId)}
                    >
                      <Avatar name={nameOf(p)} size={22} uri={fotoOf(p)} />
                      <Text style={[styles.checkinName, { flex: 1 }]} numberOfLines={1}>
                        {nameOf(p)}
                      </Text>
                      {editable && (
                        <View style={styles.previewSwapButton}>
                          <Ionicons name="swap-horizontal-outline" size={16} color={colors.primary} />
                        </View>
                      )}
                    </Pressable>
                  ))}
                </View>
              </>
            )}
          </>
        )}
        {/* O time previsto contra quem está na quadra. É aqui que a troca é
            mais barata — depois de confirmado, mexer já custa desfazer. O
            goleiro entra na conta porque entra no time.

            Não aparece no ramo de pool: ali o card diz "o sorteio decide"
            porque a pelada desligou a ordem de chegada e o desempate é sorteio
            de verdade na hora. Cravar média de estrelas de uma fatia arbitrária
            desse pool seria dar veredito sobre um time que ainda não existe —
            o mesmo pecado de prometer na tela o que o sorteio não cumpre. */}
        {podeVerEstrelas && previewTargetTeamId && (isOverridden || poolPreview.length === 0) && (
          <TeamBalanceBar
            teamAMemberIds={activePreviewIds}
            teamBMemberIds={(previewTargetTeamId === 'A' ? teamB : teamA).map((p) => p.memberId)}
            ratings={skillRatings}
            labelA="Quem entra"
            labelB="Quem está na quadra"
          />
        )}
        {editable && (
          <View style={styles.inlineButtonRow}>
            <AnimatedButton
              label="Confirmar como desafiante"
              style={{ flex: 1 }}
              disabled={actionBusy}
              onPress={() =>
                confirmAction(
                  'Confirmar esse time?',
                  `${activePreviewPlayers.map((p) => nameOf(p)).join(', ')} entram direto — sem passar pelo sorteio.`,
                  'Confirmar',
                  () => {
                    guardedAction(() =>
                      assignTeamManual(previewTargetTeamId!, activePreviewIds, undefined, previewGoalkeeperId)
                    );
                    setPreviewOverrideIds(null);
                  }
                )
              }
            />
            {isOverridden && (
              <AnimatedButton
                label="Desfazer edição"
                variant="secondary"
                style={styles.inlineButton}
                onPress={() => setPreviewOverrideIds(null)}
              />
            )}
          </View>
        )}
      </View>
    );
  }

  // Shared by Times AND Partida tabs — the ⇄ substitution shortcut only
  // needs to work while the match is running, and users shouldn't have to
  // leave Partida to reach it.
  function renderRosterCard() {
    return (
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Jogadores da rodada ({rosterPlayers.length})</Text>
        <Text style={styles.cardSubtle}>
          Quem jogou menos fica na frente para entrar na próxima partida.
        </Text>
        <View style={styles.playerList}>
          {rosterPlayers.map((p) => {
            const location = playerLocation(p);
            const games = p.gamesPlayed ?? 0;
            // A linha responde SEMPRE pra diretoria, e a ação segue o estado da
            // pessoa. Antes ela só respondia com a bola rolando, e por isso o
            // caso mais comum não tinha caminho nenhum: o cara terminou a
            // partida dele, vai embora, e o dono não tinha onde tocar.
            //
            //   em quadra + partida rolando -> substituição (quem entra no lugar)
            //   em quadra + partida parada  -> sai do time e congela
            //   na fila                     -> congela / descongela
            //
            // Nos três a pessoa continua `presente`: o Tribunal não é afetado.
            const emPartida = match?.status === 'running' || match?.status === 'paused';
            const acao: 'substituir' | 'sair' | 'congelar' | null = !canManage
              ? null
              : p.teamId != null
                ? emPartida
                  ? 'substituir'
                  : 'sair'
                : 'congelar';
            return (
              <Pressable accessibilityRole="button"
                key={p.memberId}
                style={styles.playerRow}
                disabled={acao == null}
                onPress={() => {
                  if (acao === 'substituir') setSubstituteTargetId(p.memberId);
                  else if (acao === 'sair') handleSairDoTime(p);
                  else if (acao === 'congelar') handleToggleForaDaRotacao(p);
                }}
              >
                <Avatar name={nameOf(p)} size={30} uri={fotoOf(p)} />
                <View style={styles.playerMain}>
                  <Text style={styles.playerName} numberOfLines={1}>{nameOf(p)}</Text>
                  <Text style={[styles.playerLocation, { color: location.color }]} numberOfLines={1}>
                    {location.label}
                  </Text>
                </View>
                <View style={styles.gamesBadge}>
                  <Text style={styles.gamesNumber}>{games}</Text>
                  <Text style={styles.gamesLabel}>partida{games === 1 ? '' : 's'}</Text>
                </View>
                {acao != null && (
                  <Ionicons
                    name={
                      acao === 'substituir'
                        ? 'swap-horizontal-outline'
                        : p.foraDaRotacao
                          ? 'play-outline'
                          : 'exit-outline'
                    }
                    size={16}
                    color={p.foraDaRotacao ? colors.warning : colors.textMuted}
                  />
                )}
              </Pressable>
            );
          })}
          {rosterPlayers.length === 0 && <Text style={styles.cardSubtle}>Ainda não há jogadores nesta rodada.</Text>}
        </View>
      </View>
    );
  }

  // Live play-by-play — only while there's an actual match clock going.
  // Ended/no-match rounds have nothing to show here (matchHistory + mercado's
  // "Partidas" tab is where past matches live).
  function renderTimelineCard() {
    if (!match || timelineEntries.length === 0) return null;
    return (
      <View style={[styles.card, styles.timelineCard]}>
        <View style={styles.timelineHeader}>
          <View>
            <Text style={styles.cardTitle}>Ações da partida</Text>
            <Text style={styles.timelineSubtitle}>
              {timelineEntries.length} lance{timelineEntries.length === 1 ? '' : 's'} registrado{timelineEntries.length === 1 ? '' : 's'}
            </Text>
          </View>
          <View style={styles.liveBadge}>
            <View style={styles.liveDot} />
            <Text style={styles.liveBadgeText}>AO VIVO</Text>
          </View>
        </View>
        <View style={styles.timelineList}>
          {timelineEntries.map((entry) => {
            const appearance = timelineAppearance(entry.type);
            return (
              <View key={entry.key} style={styles.timelineRow}>
                <View style={styles.timelineTimePill}>
                  <Text style={styles.timelineTime}>{formatClock(entry.elapsedSeconds ?? 0)}</Text>
                </View>
                <View style={[styles.timelineIcon, { backgroundColor: `${appearance.color}22` }]}> 
                  <Ionicons name={appearance.icon} size={14} color={appearance.color} />
                </View>
                <View style={styles.timelineCopy}>
                  <Text style={styles.timelineType}>{appearance.label}</Text>
                  <Text style={styles.timelinePlayer} numberOfLines={1}>
                    {nameById.get(entry.memberId) ?? '(sem nome)'}
                    {entry.relatedName
                      ? entry.type === 'gol'
                        ? ` · passe de ${entry.relatedName}`
                        : ` · entrou ${entry.relatedName}`
                      : ''}
                  </Text>
                </View>
              </View>
            );
          })}
        </View>
      </View>
    );
  }

  // Time da vez entra. Se estiver incompleto, abre o sorteador com os membros
  // do proximo time da fila ja' pre-marcados (TF-04/TF-06) — um toque resolve
  // o caso comum, mas da' pra marcar quem quiser.
  function handleTeamQueueEnter(groupLabel: number, missing: number) {
    const targetTeamId = capacityA >= capacityB ? 'A' : 'B';
    if (missing <= 0) {
      guardedAction(() => applyGroupToTeam(groupLabel, targetTeamId, goalkeeperMemberIds));
      return;
    }
    const lenders = event ? lendersFor(event.participants, groupLabel) : null;
    if (!lenders) {
      confirmAction('Sem de onde puxar', 'Não há outro time na fila para completar este.', 'OK', () => {});
      return;
    }
    setTeamDraw({ groupLabel, teamId: targetTeamId, missing, lenders });
  }

  // TF-10 — quem fez check-in depois dos times já montados não tem grupo. A
  // sugestão é sempre o primeiro time da fila que ainda não fechou; passada a
  // metade da partida em andamento, o time prestes a entrar fica de fora e
  // ele espera o seguinte.
  //
  // Goleiro fica de fora: ele não pertence a grupo nenhum, entra pela fila
  // própria de goleiros (TF-11).
  const lateTarget = modoTimesFechados
    ? lateArrivalTarget(event.participants, lineTeamSize, { matchElapsedRatio })
    : null;
  const latecomers = lateTarget
    ? event.participants
        .filter(
          (p) =>
            p.presente &&
            p.teamId == null &&
            p.groupLabel == null &&
            !p.foraDaRotacao &&
            !goalkeeperMemberIds.has(p.memberId)
        )
        .map((participant) => ({ participant, ...lateTarget }))
    : [];

  function playerLocation(p: Participant) {
    if (p.teamId === 'A') return { label: 'Time A', color: colors.teamA };
    if (p.teamId === 'B') return { label: 'Time B', color: colors.teamB };
    // Checked before "Disponível"/queue — marked injured/resting (via
    // substituição or the checkin list's medkit toggle) should never read as
    // available, even though they're still presente and off any team.
    if (p.foraDaRotacao) return { label: 'Machucado / fora', color: colors.warning };
    if (p.queuePosition != null) return { label: `Fila #${p.queuePosition + 1}`, color: colors.warning };
    if (p.presente) return { label: 'Disponível', color: colors.primary };
    if (p.status === 'confirmado') return { label: 'Sem check-in', color: colors.textSecondary };
    return { label: p.status === 'desistiu' ? 'Tô fora' : 'A confirmar', color: colors.textMuted };
  }

  return (
    <SafeAreaView style={styles.container}>
      <Animated.View style={headerAnimatedStyle}>
        {event.started ? (
          // Once the round's actually going, the full hero (crest, address,
          // date) is just clutter competing with the match itself — same nav
          // actions, a fraction of the height.
          <View style={styles.compactHeader}>
            <IconButton name="arrow-back-outline" onPress={() => router.push('/peladas')} />
            <Text style={styles.compactHeaderTitle} numberOfLines={1}>
              {pelada.name}
            </Text>
            <NotificationBellButton peladaId={pelada.id} />
            <IconButton name="menu-outline" onPress={() => setNavMenuOpen(true)} />
          </View>
        ) : (
          <PeladaHero
            eyebrow="DIA DE JOGO"
            title={pelada.name}
            subtitle={`${event.local} · ${event.date}${event.hora ? ` · ${event.hora}` : ''}`}
          >
            <IconButton name="arrow-back-outline" onPress={() => router.push('/peladas')} />
            <NotificationBellButton peladaId={pelada.id} />
            <IconButton name="menu-outline" onPress={() => setNavMenuOpen(true)} />
          </PeladaHero>
        )}
      </Animated.View>

      <View style={styles.tabBar}>
        {TABS.map((t) => (
          <Pressable accessibilityRole="button"
            key={t.key}
            style={[styles.tabButton, tab === t.key && styles.tabButtonActive]}
            onPress={() => {
              // O botão "Concluir" só existe na aba Check-in: saindo dela no
              // modo de reordenar, a página parava de rolar (o ScrollView é o
              // mesmo das três abas) e não havia como desligar o modo.
              setReordenandoChegada(false);
              setTab(t.key);
            }}
          >
            <Ionicons
              name={t.icon}
              size={15}
              color={tab === t.key ? colors.bg : colors.textSecondary}
            />
            <Text style={[styles.tabButtonText, tab === t.key && styles.tabButtonTextActive]}>
              {t.label}
            </Text>
          </Pressable>
        ))}
      </View>

      <Animated.ScrollView
        key={tab}
        entering={FadeInRight.duration(180)}
        style={styles.scroll}
        contentContainerStyle={{ paddingBottom: 16 }}
        onScroll={scrollHandler}
        scrollEventThrottle={16}
        // Enquanto o modo reordenar está ligado, quem rola é a lista, não a
        // página. Ter os dois roláveis ao mesmo tempo é o que criava a disputa:
        // o arrasto engolia o gesto vertical e não sobrava scroll pra ninguém —
        // "só consigo rolar randomicamente", e depois "dentro do reordenar não
        // consigo descer pra pegar alguém lá embaixo".
        scrollEnabled={!reordenandoChegada}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor={colors.primary} />}
      >
        {tab === 'checkin' && (
          <View style={[styles.card, styles.checkinCard]}>
            <View style={styles.checkinHero}>
              <View style={styles.checkinHeroCopy}>
                <Text style={styles.cardTitle}>Check-in</Text>
                <Text style={styles.cardSubtle}>
                  {presenteCount} de {eligible.length} {peladaCobra ? 'pagos' : 'confirmados'} chegaram
                </Text>
              </View>
              <View style={styles.checkinCountBadge}>
                <Ionicons name="people" size={16} color={colors.primary} />
                <Text style={styles.checkinCountText}>{presenteCount}/{eligible.length}</Text>
              </View>
            </View>
            <View style={styles.checkinProgressTrack}>
              <View
                style={[
                  styles.checkinProgressFill,
                  { width: `${eligible.length ? Math.min(100, (presenteCount / eligible.length) * 100) : 0}%` },
                ]}
              />
            </View>
            <Text style={styles.checkinHint}>A ordem de chegada ajuda a definir a prioridade no sorteio.</Text>
            {/* Membro comum marca a própria chegada por um botão, não tocando
                na própria linha no meio da lista — ninguém adivinha que a
                linha é tocável, e ela fica igual às dos outros (que ele não
                pode tocar). A diretoria segue pela lista, porque o trabalho
                dela é marcar quem NÃO usou o app. */}
            {!canManage && myParticipant && !myParticipant.foraDaRotacao && (
              <View style={styles.selfCheckinBlock}>
                {myParticipant.presente ? (
                  <>
                    <View style={styles.selfCheckinDone}>
                      <Ionicons name="checkmark-circle" size={18} color={colors.primary} />
                      <Text style={styles.selfCheckinDoneText}>
                        Sua chegada está confirmada
                        {myParticipant.chegouEm ? ` · ${formatChegouEm(myParticipant.chegouEm)}` : ''}
                      </Text>
                    </View>
                    <AnimatedButton
                      label="Desfazer minha chegada"
                      variant="secondary"
                      disabled={checkingInMemberId === myParticipant.memberId}
                      onPress={() => handleCheckIn(myParticipant)}
                    />
                  </>
                ) : (
                  <AnimatedButton
                    label={checkingInMemberId === myParticipant.memberId ? 'Confirmando...' : 'Cheguei!'}
                    disabled={checkingInMemberId === myParticipant.memberId}
                    onPress={() => handleCheckIn(myParticipant)}
                  />
                )}
              </View>
            )}
            {arrived.length > 0 && (
              <>
                <View style={styles.checkinSectionHeader}>
                  <Text style={styles.checkinSectionLabel}>Chegaram</Text>
                  {canManage && (
                    // Era um texto solto do lado do título: quase invisível, e
                    // sem dizer o que faz. Vira pilha com ícone, e acende
                    // quando ligado — o estado tem que se ver de longe, porque
                    // dentro dele tocar não faz mais check-in.
                    <Pressable accessibilityRole="button"
                      hitSlop={8}
                      onPress={() => setReordenandoChegada((v) => !v)}
                      style={[styles.checkinReorderToggle, reordenandoChegada && styles.checkinReorderToggleOn]}
                    >
                      <Ionicons
                        name={reordenandoChegada ? 'checkmark-outline' : 'swap-vertical-outline'}
                        size={13}
                        color={colors.primary}
                      />
                      <Text style={styles.checkinSectionAction}>
                        {reordenandoChegada ? 'Concluir' : 'Reordenar'}
                      </Text>
                    </Pressable>
                  )}
                </View>
                {canManage && reordenandoChegada && (
                  <Text style={styles.checkinReorderHint}>
                    Segure em qualquer ponto da linha até vibrar e arraste. Toque em
                    “Concluir” quando terminar.
                  </Text>
                )}
                {canManage && reordenandoChegada ? (
                  <DraggableFlatList
                    data={arrived}
                    keyExtractor={(p) => p.memberId}
                    // A lista rola sozinha aqui — e é ela quem faz a rolagem
                    // automática ao arrastar pra beirada, que é como se alcança
                    // alguém lá embaixo sem soltar. Precisa de altura limitada:
                    // sem teto ela cresce até o fim do conteúdo e não sobra o
                    // que rolar.
                    activationDistance={12}
                    autoscrollThreshold={72}
                    // A folga no fim é o que salva a última linha: os botões
                    // fixos do rodapé ("Desfazer início"/"Finalizar") cobrem o
                    // pé da lista, e com a página congelada não dá pra subir a
                    // tela pra alcançá-la. Rolando por dentro, esta folga traz
                    // a última linha pra parte visível.
                    contentContainerStyle={{ paddingBottom: 132 }}
                    containerStyle={[styles.checkinList, { maxHeight: Math.max(260, windowHeight * 0.5) }]}
                    onDragEnd={({ data }) => reorderChegada(data.map((p) => p.memberId))}
                    renderItem={({ item, getIndex, drag, isActive }) => (
                      // Sem retorno visual, "segure pra arrastar" é invisível: a
                      // pessoa solta antes das 220ms e conclui que travou. A
                      // vibração marca o instante; a linha crescendo e ganhando
                      // sombra mostra o que foi pego.
                      <ScaleDecorator activeScale={1.03}>
                        <ShadowDecorator>
                      <CheckinRow
                        p={item}
                        rank={(getIndex() ?? 0) + 1}
                        drag={drag}
                        isActive={isActive}
                        reordering
                        canManage={canManage}
                        myMemberId={myMemberId}
                        isGoleiro={goalkeeperMemberIds.has(item.memberId)}
                        checkingInMemberId={checkingInMemberId}
                        nameOf={nameOf}
                        fotoOf={fotoOf}
                        onPress={handleCheckIn}
                        onToggleForaDaRotacao={handleToggleForaDaRotacao}
                      />
                        </ShadowDecorator>
                      </ScaleDecorator>
                    )}
                  />
                ) : (
                  <View style={styles.checkinList}>
                    {arrived.map((p, i) => (
                      <CheckinRow
                        key={p.memberId}
                        p={p}
                        rank={i + 1}
                        canManage={canManage}
                        myMemberId={myMemberId}
                        isGoleiro={goalkeeperMemberIds.has(p.memberId)}
                        checkingInMemberId={checkingInMemberId}
                        nameOf={nameOf}
                        fotoOf={fotoOf}
                        onPress={handleCheckIn}
                        onToggleForaDaRotacao={handleToggleForaDaRotacao}
                      />
                    ))}
                  </View>
                )}
              </>
            )}
            {waiting.length > 0 && (
              <>
                {/* Mesmo header de "Chegaram": o label solto não tinha margem
                    nenhuma e colava no texto de cima. */}
                <View style={styles.checkinSectionHeader}>
                  <Text style={styles.checkinSectionLabel}>Aguardando</Text>
                </View>
                <View style={styles.checkinList}>
                  {waiting.map((p) => (
                    <CheckinRow
                      key={p.memberId}
                      p={p}
                      canManage={canManage}
                      myMemberId={myMemberId}
                      isGoleiro={goalkeeperMemberIds.has(p.memberId)}
                      checkingInMemberId={checkingInMemberId}
                      nameOf={nameOf}
                      fotoOf={fotoOf}
                      onPress={handleCheckIn}
                      onToggleForaDaRotacao={handleToggleForaDaRotacao}
                    />
                  ))}
                </View>
              </>
            )}
            <View style={styles.checkinList}>
              {eligible.length === 0 && (
                <Text style={styles.cardSubtle}>
                  Ninguém marcado como {vocab.confirmado} ainda.
                </Text>
              )}
            </View>
          </View>
        )}

        {tab === 'times' && (
          <>
            {hasFixedGroups && (
              <View style={styles.subTabBar}>
                {([
                  { key: 'organizados' as const, label: 'Times organizados', icon: 'shirt-outline' as const },
                  { key: 'sorteio' as const, label: 'Sorteio ao vivo', icon: 'shuffle-outline' as const },
                ]).map((m) => (
                  <Pressable accessibilityRole="button"
                    key={m.key}
                    style={[styles.subTabButton, teamsMode === m.key && styles.subTabButtonActive]}
                    onPress={() => setTeamsMode(m.key)}
                  >
                    <Ionicons
                      name={m.icon}
                      size={14}
                      color={teamsMode === m.key ? colors.bg : colors.textSecondary}
                    />
                    <Text style={[styles.subTabText, teamsMode === m.key && styles.subTabTextActive]}>
                      {m.label}
                    </Text>
                  </Pressable>
                ))}
              </View>
            )}

            {showSorteioMode && (
            <View style={[styles.card, styles.teamConfigCard]}>
              <View style={styles.teamConfigHeader}>
                <View style={styles.teamConfigTitleCopy}>
                  <Text style={styles.cardTitle}>Configurar Times</Text>
                  <Text style={styles.teamConfigSubtitle}>Tamanho e regras do sorteio</Text>
                </View>
              {teamSize > 0 ? (
                <View style={styles.teamSizeSavedBadge}>
                  <Ionicons name="checkmark-circle" size={15} color={colors.primary} />
                  <Text style={styles.teamSizeSavedText}>
                    {teamSize} por time
                  </Text>
                </View>
              ) : (
                <View style={styles.teamSizePendingBadge}><Text style={styles.teamSizePendingText}>A definir</Text></View>
              )}
              </View>
              <View style={styles.teamConfigAvailability}>
                <Ionicons name="people-outline" size={15} color={colors.textSecondary} />
                <Text style={styles.teamConfigAvailabilityText}>{eligiblePoolCount} disponíveis para sortear</Text>
              </View>
              {canManage && (
                <>
                  <View style={styles.teamSettingBlock}>
                    <Text style={styles.teamSettingLabel}>JOGADORES POR TIME{activePelada?.goleiroMode ? ' · inclui goleiro' : ''}</Text>
                    <View style={styles.teamSizeInputRow}>
                      <TextInput
                        style={styles.input}
                        value={teamSizeInput}
                        onChangeText={setTeamSizeInput}
                        placeholder="ex: 6"
                        placeholderTextColor={colors.textMuted}
                        keyboardType="numeric"
                      />
                      <AnimatedButton
                        label={teamSizeSaved ? '✓ Salvo' : 'Salvar'}
                        variant="secondary"
                        disabled={!teamSizeDirty}
                        onPress={handleSetTeamSize}
                        // Salvo não é só um botão apagado: apagado sozinho lê
                        // como "indisponível", não como "deu certo". Verde, com
                        // o ✓, ele confirma em vez de sumir.
                        style={[styles.inlineButton, teamSizeSaved && styles.inlineButtonSaved]}
                        textStyle={teamSizeSaved ? styles.inlineButtonSavedText : undefined}
                      />
                    </View>
                  </View>

                  <View style={styles.goleiroLiveRow}>
                    <View style={styles.goleiroLiveCopy}>
                      <Text style={styles.goleiroLiveTitle}>Goleiro no sorteio</Text>
                      <Text style={styles.goleiroLiveDescription}>{activePelada?.goleiroMode ? 'Contado no tamanho do time' : 'Não contado no tamanho do time'}</Text>
                    </View>
                    <AnimatedButton
                      label={goleiroLiveBusy ? '...' : activePelada?.goleiroMode ? 'Ligado' : 'Desligado'}
                      variant="secondary"
                      disabled={goleiroLiveBusy}
                      onPress={handleToggleGoleiroLive}
                      style={styles.inlineButton}
                    />
                  </View>
              {goleiroLiveError && <Text style={styles.errorText}>{goleiroLiveError}</Text>}

              {totalCapacity > 0 ? (
                <>
                  {/* Two ways of filling the pitch that contradict each other:
                      the live sorteio pulls INDIVIDUALS, the times fixos card
                      puts a whole pre-made team in. With groups still waiting,
                      the sorteio is demoted to a secondary action behind an
                      explicit warning — tapping it by reflex used to silently
                      dissolve the teams the organizer had planned. */}
                  {pendingGroupLabels.length > 0 && (
                    <Text style={styles.cardSubtle}>
                      Você tem {pendingGroupLabels.length} time{pendingGroupLabels.length === 1 ? '' : 's'} já
                      organizado{pendingGroupLabels.length === 1 ? '' : 's'} esperando — use o card
                      &quot;Times organizados&quot; acima pra escalar. O sorteio abaixo monta um time novo
                      juntando jogadores avulsos e desfaz essa organização.
                    </Text>
                  )}
                  <AnimatedButton
                    label={pendingGroupLabels.length > 0 ? `${drawLabel} (ignora os times organizados)` : drawLabel}
                    variant={pendingGroupLabels.length > 0 ? 'secondary' : 'primary'}
                    disabled={actionBusy || showDrawMoment || teamSize === 0}
                    onPress={() => {
                      if (actionBusy || showDrawMoment) return;
                      if (pendingGroupLabels.length > 0) {
                        confirmAction(
                          'Sortear e ignorar os times organizados?',
                          'O sorteio monta o time juntando jogadores avulsos por quem jogou menos, sem respeitar os times que você organizou antes. Quem for sorteado sai do time dele.',
                          'Sortear assim mesmo',
                          () => {
                            if (teamSize === 0 || !canDraw) return;
                            setShowDrawMoment(true);
                          },
                          true
                        );
                        return;
                      }
                      if (teamSize === 0) {
                        confirmAction(
                          'Falta configurar o time',
                          'Digite quantos jogadores entram em cada time no campo acima e toque em "Salvar" antes de sortear.',
                          'Entendi',
                          () => {}
                        );
                        return;
                      }
                      if (!canDraw) {
                        confirmAction(
                          'Faltam jogadores',
                          `Faltam ${missingPlayersToDraw} no check-in para formar ${emptySlots === 2 ? 'os dois times' : 'o desafiante'}.`,
                          'Entendi',
                          () => {}
                        );
                        return;
                      }
                      setShowDrawMoment(true);
                    }}
                  />
                  {!canDraw && (
                    <Text style={styles.cardSubtle}>
                      {teamSize === 0
                        ? 'Defina quantos jogadores entram em cada time.'
                        : `Faltam ${missingPlayersToDraw} no check-in para formar ${emptySlots === 2 ? 'os dois times' : 'o desafiante'}.`}
                    </Text>
                  )}
                  {renderDesfazerTimes()}
                </>
              ) : (
                <>
                  <Text style={styles.cardSubtle}>
                    Times completos. Jogue a partida pra liberar o próximo sorteio.
                  </Text>
                  {renderDesfazerTimes()}
                </>
              )}

                  <View style={styles.teamMaintenance}>
                    <Text style={styles.teamMaintenanceLabel}>MANUTENÇÃO</Text>
                    <AnimatedButton
                      label="Resetar jogos"
                      variant="secondary"
                      disabled={actionBusy}
                      onPress={() =>
                        confirmAction(
                          'Resetar Jogos',
                          'Isso zera a contagem de "partidas jogadas" de todo mundo neste evento (usada pra priorizar quem entra primeiro). Continuar?',
                          'Resetar',
                          () => guardedAction(resetGamesPlayed)
                        )
                      }
                    />
                  </View>
                </>
              )}
            </View>
            )}

            {(teamA.length > 0 || teamB.length > 0) && (
              <View style={styles.card}>{renderPitches()}</View>
            )}

            {showOrganizadosMode && renderFixedGroupsCard()}

            {/* Sem isto o modo "Times organizados" vira um beco: pra trocar
                um time que já está em quadra por outro é preciso tirar o
                atual, e os botões de desfazer só existiam no card de
                configuração do sorteio (que este modo não mostra). O time
                desfeito volta inteiro pro card acima, pronto pra reescalar. */}
            {hasFixedGroups && teamsMode === 'organizados' && canManage && canSwap && (teamA.length > 0 || teamB.length > 0) && (
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Tirar time da quadra</Text>
                <Text style={styles.cardSubtle}>
                  O time volta inteiro pra lista de times organizados, pronto pra entrar de novo.
                </Text>
                <View style={styles.inlineButtonRow}>
                  {teamA.length > 0 && (
                    <AnimatedButton
                      label="Tirar Time A"
                      variant="secondary"
                      style={styles.inlineButton}
                      disabled={actionBusy}
                      onPress={() =>
                        confirmAction(
                          'Tirar o Time A da quadra?',
                          'Ele volta inteiro pra lista de times organizados e a vaga fica livre pra outro time entrar.',
                          'Tirar',
                          () => guardedAction(() => undoDraw('A'))
                        )
                      }
                    />
                  )}
                  {teamB.length > 0 && (
                    <AnimatedButton
                      label="Tirar Time B"
                      variant="secondary"
                      style={styles.inlineButton}
                      disabled={actionBusy}
                      onPress={() =>
                        confirmAction(
                          'Tirar o Time B da quadra?',
                          'Ele volta inteiro pra lista de times organizados e a vaga fica livre pra outro time entrar.',
                          'Tirar',
                          () => guardedAction(() => undoDraw('B'))
                        )
                      }
                    />
                  )}
                  {teamA.length > 0 && teamB.length > 0 && (
                    <AnimatedButton
                      label="Tirar os dois"
                      variant="secondary"
                      style={styles.inlineButton}
                      disabled={actionBusy}
                      onPress={() =>
                        confirmAction(
                          'Tirar os dois times da quadra?',
                          'Os dois voltam inteiros pra lista de times organizados.',
                          'Tirar os dois',
                          () =>
                            guardedAction(() => {
                              undoDraw('A');
                              undoDraw('B');
                            })
                        )
                      }
                    />
                  )}
                </View>
              </View>
            )}

            {showSorteioMode && renderChallengerPreviewCard()}
        {/* PTE-01 — o atalho fica SEMPRE visível enquanto houver fila.
            A primeira versão só o mostrava com os dois times cheios, para não
            competir com o card "confirmar desafiante". Em campo deu o oposto
            do pretendido: com uma vaga aberta e cinco pessoas esperando — o
            momento em que a fila mais importa — o atalho sumia. Os dois cards
            convivem porque fazem coisas diferentes: o de cima escala AGORA,
            este planeja a sequência. */}
        {showSorteioMode && pendingGroupLabels.length === 0 && nextTeams.length > 0 && (
          <Pressable accessibilityRole="button" style={styles.card} onPress={() => router.push('/proximos-times' as never)}>
            <View style={styles.nextTeamsShortcut}>
              <View style={{ flex: 1 }}>
                <Text style={styles.cardTitle}>Próximos times</Text>
                <Text style={styles.cardSubtle}>
                  {nextTeams.length} time{nextTeams.length === 1 ? '' : 's'} na fila
                  {(event.proximosTimes?.length ?? 0) > 0 ? ' · montado à mão' : ''}
                  {canManage ? ' · toque para montar' : ''}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.textSecondary} />
            </View>
            <Text style={styles.cardSubtle} numberOfLines={1}>
              Entra agora:{' '}
              {nextTeams[0]
                .filter((id): id is string => id != null)
                .map((id) => nameById.get(id) ?? '?')
                .join(', ') || 'a definir'}
            </Text>
          </Pressable>
        )}

        {/* Sorteio na hora — mora aqui, ao lado do sorteio de verdade, e nao no
            menu: era la' que estava e o dono avisou que ninguem ia achar. Quem
            precisa "tirar no nome" precisa disso NO meio da partida, e nao
            navegando por um menu de configuracao. */}
        {canManage && (
          <Pressable accessibilityRole="button" style={styles.card} onPress={() => router.push('/sorteio-livre' as never)}>
            <View style={styles.nextTeamsShortcut}>
              <Ionicons name="shuffle-outline" size={20} color={colors.primary} />
              <View style={{ flex: 1 }}>
                <Text style={styles.cardTitle}>Sorteio na hora</Text>
                <Text style={styles.cardSubtle}>
                  Tirar no nome, sem fila nem prioridade · ja vem com quem esta na rodada
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.textSecondary} />
            </View>
          </Pressable>
        )}

            {renderRosterCard()}

            {modoTimesFechados ? (
              <TeamQueueCard
                participants={event.participants}
                teamSize={lineTeamSize}
                canManage={canManage}
                nameOf={nameOf}
                fotoOf={fotoOf}
                onEnter={handleTeamQueueEnter}
                onReorder={canManage ? (order) => guardedAction(() => reorderTeamQueue(order)) : undefined}
                latecomers={latecomers}
                onAddLatecomer={(memberId, groupLabel) =>
                  guardedAction(() => setParticipantGroup(memberId, groupLabel))
                }
              />
            ) : null}

            {!modoTimesFechados && (queue.length > 0 || aguardandoPrimeiraEntrada.length > 0) && (
              <View style={styles.card}>
                <Text style={styles.cardTitle}>
                  Próximos a entrar ({queue.length + aguardandoPrimeiraEntrada.length})
                </Text>
                <Text style={styles.queueHint}>
                  Quem ainda não jogou entra primeiro. Depois, a fila: quem saiu da quadra antes, volta antes.
                </Text>
                {aguardandoPrimeiraEntrada.map((p) => (
                  <Pressable accessibilityRole="button"
                    key={p.memberId}
                    style={styles.checkinRow}
                    disabled={!canManage}
                    onPress={() => handleSelect(p.memberId)}
                  >
                    <View style={styles.checkinNameRow}>
                      <Text style={styles.queueNumber}>•</Text>
                      <Avatar name={nameOf(p)} size={26} uri={fotoOf(p)} />
                      <Text style={styles.checkinName} numberOfLines={1}>
                        {nameOf(p)}
                      </Text>
                    </View>
                    <Text style={styles.checkinBadge}>ainda não jogou</Text>
                  </Pressable>
                ))}
                {queue.map((p, i) => (
                  <Pressable accessibilityRole="button"
                    key={p.memberId}
                    style={styles.checkinRow}
                    disabled={!canManage}
                    onPress={() => handleSelect(p.memberId)}
                  >
                    <View style={styles.checkinNameRow}>
                      <Text style={styles.queueNumber}>{i + 1}</Text>
                      <Avatar name={nameOf(p)} size={26} uri={fotoOf(p)} />
                      <Text style={styles.checkinName} numberOfLines={1}>
                        {nameOf(p)}
                      </Text>
                    </View>
                    <Text style={styles.checkinBadge}>
                      {p.gamesPlayed ?? 0} partida{(p.gamesPlayed ?? 0) === 1 ? '' : 's'} jogada
                      {(p.gamesPlayed ?? 0) === 1 ? '' : 's'}
                    </Text>
                  </Pressable>
                ))}
              </View>
            )}

            {renderTimelineCard()}
          </>
        )}

        {tab === 'partida' && (
          <>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Partida</Text>
              {!canStartMatch ? (
                <Text style={styles.cardSubtle}>
                  Defina o tamanho e sorteie dois times completos na aba &quot;Times&quot; antes de iniciar a partida.
                </Text>
              ) : (
                <>
                  {/* Começar com o gol vazio é escolha, não descuido: o app
                      parou de fantasiar goleiro (29/08), então quem está sem
                      precisa VER que está sem antes da bola rolar. */}
                  {comecaSemGoleiro && (
                    <Text style={styles.cardSubtle}>
                      Um dos times vai entrar com a vaga do gol aberta. Dá pra começar assim, ou tocar
                      na vaga para pôr alguém no gol.
                    </Text>
                  )}
                  {/* Última olhada antes da bola rolar: com os dois times
                      completos, é aqui que ainda dá pra trocar alguém sem
                      atrapalhar ninguém. */}
                  {podeVerEstrelas && (
                    <TeamBalanceBar
                      teamAMemberIds={teamA.map((p) => p.memberId)}
                      teamBMemberIds={teamB.map((p) => p.memberId)}
                      ratings={skillRatings}
                    />
                  )}
                  {!match && (
                    canManage ? <>
                      <View style={styles.teamSizeInputRow}>
                        <TextInput
                          style={styles.input}
                          value={durationInput}
                          onChangeText={setDurationInput}
                          placeholder="10"
                          placeholderTextColor={colors.textMuted}
                          keyboardType="numeric"
                        />
                        <Text style={styles.cardSubtle}>minutos</Text>
                      </View>
                      <AnimatedButton label="Iniciar Partida" disabled={actionBusy} onPress={handleStartMatch} />
                    </> : <Text style={styles.cardSubtle}>Aguardando a diretoria iniciar a partida.</Text>
                  )}
                  {match?.status === 'running' && (
                    <>
                      <Text style={styles.clock}>{formatClock(remainingSeconds)}</Text>
                      {canManage && (
                        <View style={styles.teamSizeInputRow}>
                          <AnimatedButton
                            label="Pausar"
                            variant="secondary"
                            disabled={actionBusy}
                            onPress={() => guardedAction(pauseMatch)}
                            style={{ flex: 1 }}
                          />
                          <AnimatedButton
                            label="Encerrar agora"
                            variant="secondary"
                            disabled={actionBusy}
                            // Sem confirmação de propósito (decisão do dono,
                            // 02/09): a pergunta somava um toque no meio do
                            // jogo, que é onde ninguém tem mão sobrando, e o
                            // passo seguinte já é escolher quem venceu.
                            // Encerrar por engano SE RECUPERA, mas não de
                            // graça: no estado `ended` as marcações continuam
                            // liberadas e "+1 / +2 / +5 min" faz a partida
                            // seguir — só que o tempo que faltava foi
                            // descartado e precisa ser reposto na mão.
                            onPress={() => guardedAction(endMatchTime)}
                            style={{ flex: 1 }}
                          />
                        </View>
                      )}
                      {renderAddTimeControls()}
                    </>
                  )}
                  {match?.status === 'paused' && (
                    <>
                      <Text style={styles.clock}>{formatClock(remainingSeconds)}</Text>
                      <Text style={styles.cardSubtle}>Partida pausada — o relógio está parado.</Text>
                      {canManage && (
                        <View style={styles.teamSizeInputRow}>
                          <AnimatedButton
                            label="Retomar"
                            disabled={actionBusy}
                            onPress={() => guardedAction(resumeMatch)}
                            style={{ flex: 1 }}
                          />
                          <AnimatedButton
                            label="Encerrar agora"
                            variant="secondary"
                            disabled={actionBusy}
                            // Sem confirmação de propósito (decisão do dono,
                            // 02/09): a pergunta somava um toque no meio do
                            // jogo, que é onde ninguém tem mão sobrando, e o
                            // passo seguinte já é escolher quem venceu.
                            // Encerrar por engano SE RECUPERA, mas não de
                            // graça: no estado `ended` as marcações continuam
                            // liberadas e "+1 / +2 / +5 min" faz a partida
                            // seguir — só que o tempo que faltava foi
                            // descartado e precisa ser reposto na mão.
                            onPress={() => guardedAction(endMatchTime)}
                            style={{ flex: 1 }}
                          />
                        </View>
                      )}
                      {renderAddTimeControls()}
                    </>
                  )}
                  {match?.status === 'ended' && (
                    <>
                      <Text style={styles.cardSubtle}>
                        Tempo esgotado! Marque quem venceu, ou {modoTimesFechados ? 'empate pra mandar os dois times pra fila' : 'empate pra sortear os dois times de novo'}. As
                        marcações continuam liberadas — toque num jogador pra registrar gol, falta e o resto.
                      </Text>
                      {renderAddTimeControls()}
                      {matchTally.size > 0 && (
                        <View style={{ gap: 2 }}>
                          {[...matchTally.entries()].map(([memberId, t]) => (
                            <View key={memberId} style={styles.tallyRow}>
                              <Text style={styles.tallyName}>
                                {nameById.get(memberId) ?? '(sem nome)'}
                              </Text>
                              <View style={styles.nameListStatsRow}>
                                <MiniStat icon="football" value={t.gols} />
                                <MiniStat icon="locate-outline" value={t.assistencias} />
                                <MiniStat icon="square" value={t.faltas} color={colors.warning} />
                              </View>
                            </View>
                          ))}
                        </View>
                      )}
                      {canManage && <>
                        <AnimatedButton
                          label="Time A venceu"
                          disabled={actionBusy}
                          onPress={() =>
                            confirmAction(
                              'Time A venceu?',
                              'Time B volta pra fila e um novo desafiante é sorteado. Confirmar resultado?',
                              'Confirmar',
                              () => guardedAction(() => recordResult('A', goalkeeperMemberIds))
                            )
                          }
                        />
                        <AnimatedButton
                          label="Time B venceu"
                          disabled={actionBusy}
                          onPress={() =>
                            confirmAction(
                              'Time B venceu?',
                              'Time A volta pra fila e um novo desafiante é sorteado. Confirmar resultado?',
                              'Confirmar',
                              () => guardedAction(() => recordResult('B', goalkeeperMemberIds))
                            )
                          }
                        />
                        <AnimatedButton
                          label={modoTimesFechados ? 'Empatou — os dois saem' : 'Empatou'}
                          variant="secondary"
                          disabled={actionBusy}
                          onPress={() =>
                            confirmAction(
                              'Empatou?',
                              modoTimesFechados
                                ? 'Os dois times voltam pra fila e entram os dois próximos. Confirmar empate?'
                                : 'Os dois times voltam pra fila e um sorteio novo é feito do zero pra ambos. Confirmar empate?',
                              'Confirmar empate',
                              () => guardedAction(recordTie)
                            )
                          }
                        />
                        {/* TF-12 — o outro caminho do empate: bate pênalti, o
                            vencedor fica em quadra e só o perdedor vai pra fila.
                            Sem placar de pênalti; o app registra o resultado. */}
                        {modoTimesFechados && !penaltyPick && (
                          <AnimatedButton
                            label="Decidiram no pênalti"
                            variant="secondary"
                            disabled={actionBusy}
                            onPress={() => setPenaltyPick(true)}
                          />
                        )}
                        {modoTimesFechados && penaltyPick && (
                          <>
                            <Text style={styles.cardSubtle}>
                              Quem ganhou nos pênaltis fica em quadra; o outro volta pra fila de times.
                            </Text>
                            <AnimatedButton
                              label="Pênalti: Time A venceu"
                              disabled={actionBusy}
                              onPress={() =>
                                guardedAction(() => {
                                  setPenaltyPick(false);
                                  recordResult('A', goalkeeperMemberIds);
                                })
                              }
                            />
                            <AnimatedButton
                              label="Pênalti: Time B venceu"
                              disabled={actionBusy}
                              onPress={() =>
                                guardedAction(() => {
                                  setPenaltyPick(false);
                                  recordResult('B', goalkeeperMemberIds);
                                })
                              }
                            />
                            <AnimatedButton
                              label="Cancelar"
                              variant="secondary"
                              disabled={actionBusy}
                              onPress={() => setPenaltyPick(false)}
                            />
                          </>
                        )}
                      </>}
                    </>
                  )}
                </>
              )}
            </View>

            {(teamA.length > 0 || teamB.length > 0) && (
              <View style={styles.card}>{renderPitches()}</View>
            )}

            {renderRosterCard()}
            {renderTimelineCard()}
          </>
        )}
      </Animated.ScrollView>

      <SwapModal
        visible={swapTarget != null}
        playerName={swapTarget ? nameOf(swapTarget) : ''}
        playerPhoto={swapTarget ? fotoOf(swapTarget) : undefined}
        targets={swapTargets}
        onLeaveForGood={
          swapTarget && swapTarget.teamId != null
            ? () =>
                // Sem substituto e congelado — a mesma ação que o modal de
                // substituição já oferecia com a bola rolando, agora também
                // disponível entre partidas.
                guardedAction(() => substituteParticipant(swapTarget.memberId, undefined, true))
            : undefined
        }
        onSwap={(targetId) => swapTarget && guardedAction(() => swapParticipants(swapTarget.memberId, targetId))}
        onClose={() => setSwapTargetId(null)}
      />

      <SwapModal
        visible={previewSwapTargetId != null}
        playerName={previewSwapTargetId ? (nameById.get(previewSwapTargetId) ?? '') : ''}
        playerPhoto={
          previewSwapTargetId ? profileNames[previewSwapTargetId]?.fotoUrl ?? undefined : undefined
        }
        targets={previewSwapCandidates}
        onSwap={(replacementId) => {
          if (!previewSwapTargetId) return;
          setPreviewOverrideIds(
            activePreviewIds.map((id) => (id === previewSwapTargetId ? replacementId : id))
          );
        }}
        onClose={() => setPreviewSwapTargetId(null)}
      />

      <MatchEventModal
        visible={matchEventPlayer != null}
        playerName={matchEventPlayer ? nameOf(matchEventPlayer) : ''}
        teammates={assistCandidates}
        onLogGoal={() => matchEventPlayer && guardedAction(() => logMatchEvent(matchEventPlayer.memberId, 'gol'))}
        onLogFalta={() => matchEventPlayer && guardedAction(() => logMatchEvent(matchEventPlayer.memberId, 'falta'))}
        onLogDesarme={() =>
          matchEventPlayer && guardedAction(() => logMatchEvent(matchEventPlayer.memberId, 'desarme'))
        }
        onLogDefesaDificil={() =>
          matchEventPlayer && guardedAction(() => logMatchEvent(matchEventPlayer.memberId, 'defesa_dificil'))
        }
        onLogDefesa={() => matchEventPlayer && guardedAction(() => logMatchEvent(matchEventPlayer.memberId, 'defesa'))}
        onLogDrible={() => matchEventPlayer && guardedAction(() => logMatchEvent(matchEventPlayer.memberId, 'drible'))}
        onLogAssist={(memberId) => guardedAction(() => logMatchEvent(memberId, 'assistencia'))}
        onRequestSubstitute={() => {
          if (!matchEventPlayer) return;
          setSubstituteTargetId(matchEventPlayer.memberId);
          setMatchEventTargetId(null);
        }}
        onClose={() => setMatchEventTargetId(null)}
      />

      <SubstituteModal
        visible={substitutePlayer != null || vagaDeGolAlvo != null}
        modo={vagaDeGolAlvo != null ? 'vaga' : 'substituir'}
        playerName={substitutePlayer ? nameOf(substitutePlayer) : ''}
        playerPhoto={substitutePlayer ? fotoOf(substitutePlayer) : undefined}
        substitutes={substituteCandidates}
        onSubstitute={(inMemberId, markForaDaRotacao) => {
          // Preenchendo a vaga do gol: ninguém sai, alguém entra — e entra
          // carimbado como goleiro, venha da fila ou do outro time.
          if (vagaDeGolAlvo != null) {
            if (inMemberId) {
              const time = vagaDeGolAlvo;
              guardedAction(() => moveParticipantToTeam(inMemberId, time, true));
            }
            return;
          }
          if (!substitutePlayer) return;
          const escolhido = inMemberId
            ? event.participants.find((p) => p.memberId === inMemberId)
            : null;
          // Quem já está jogando não "entra": os dois trocam de lugar. Mandar
          // isso pro SUBSTITUTE_PARTICIPANT moveria a pessoa e deixaria o time
          // dela com um a menos, que não é o que ninguém pediu.
          if (escolhido?.teamId) {
            guardedAction(() => swapParticipants(substitutePlayer.memberId, escolhido.memberId));
            return;
          }
          guardedAction(() =>
            substituteParticipant(substitutePlayer.memberId, inMemberId ?? undefined, markForaDaRotacao)
          );
        }}
        onClose={() => {
          setSubstituteTargetId(null);
          setVagaDeGolAlvo(null);
        }}
      />

      {canManage && <View style={styles.footerRow}>
        <AnimatedButton
          label="Desfazer início"
          variant="secondary"
          disabled={actionBusy}
          onPress={() =>
            confirmAction(
              'Desfazer início',
              'Isso é pra quando o dia de jogo foi começado sem querer — apaga check-in, times sorteados e estatísticas de hoje, e volta pra tela de confirmação. Continuar?',
              'Desfazer',
              () => guardedAction(undoStartMatchDay),
              true
            )
          }
          style={{ flex: 1 }}
        />
        <AnimatedButton
          label="Finalizar Pelada"
          variant="danger"
          style={{ flex: 1 }}
          loading={finishing}
          onPress={() =>
            confirmAction(
              'Finalizar Pelada',
              'Isso encerra e arquiva o dia de jogo (fica guardado como histórico). Pra próxima semana, a diretoria marca uma pelada nova. Continuar?',
              'Finalizar',
              handleFinishPelada,
              true
            )
          }
        />
      </View>}

      <Modal visible={showEncerramentoPrompt} transparent animationType="fade">
        <View style={styles.checkingInBackdrop}>
          <View style={styles.encerramentoCard}>
            <Ionicons name="time-outline" size={28} color={colors.warning} />
            <Text style={styles.encerramentoTitle}>Chegou o horário de término</Text>
            <Text style={styles.encerramentoBody}>
              A pelada tinha término marcado pra {event.horaFim}. Ainda rolando? Finaliza agora ou
              adiciona mais tempo — se ninguém mexer, ela se encerra sozinha em até 20min.
            </Text>
            <AnimatedButton
              label="Finalizar agora"
              variant="danger"
              loading={finishing}
              onPress={handleFinishPelada}
              style={{ width: '100%' }}
            />
            <AnimatedButton
              label="+15 min"
              variant="secondary"
              onPress={() => {
                extendHoraFim(15);
                setEncerramentoSnoozedUntil(null);
              }}
              style={{ width: '100%' }}
            />
            <Pressable accessibilityRole="button" onPress={() => setEncerramentoSnoozedUntil(Date.now() + 5 * 60 * 1000)}>
              <Text style={styles.encerramentoDismiss}>Lembrar em 5min</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      <MatchMomentOverlay
        visible={showDrawMoment}
        moment="draw"
        onComplete={() => {
          setShowDrawMoment(false);
          drawTeams(goalkeeperMemberIds, skillRatings);
        }}
      />

      <PeladaSettingsModal
        visible={settingsOpen}
        locked
        peladaId={pelada.id}
        peladaName={pelada.name}
        isPeladaPro={isPeladaPro(pelada.id)}
        crestUrl={pelada.crestUrl}
        onCrestChanged={refreshFromRemote}
        canManageSeasons={canManage}
        defaults={{
          defaultHora: pelada.defaultHora,
          defaultHoraFim: pelada.defaultHoraFim,
          defaultLocal: pelada.defaultLocal,
          defaultCapacidade: pelada.defaultCapacidade,
          mensalistaMode: pelada.mensalistaMode,
          mensalistaLimit: pelada.mensalistaLimit,
          diaristaLimit: pelada.diaristaLimit,
          mensalistaLimitEnabled: pelada.mensalistaLimitEnabled,
          goleiroMode: pelada.goleiroMode,
          goleiroLimit: pelada.goleiroLimit,
          conviteLimitPorMembro: pelada.conviteLimitPorMembro,
          autoAberturaEnabled: pelada.autoAberturaEnabled,
          autoAberturaDiaSemana: pelada.autoAberturaDiaSemana,
          autoAberturaHora: pelada.autoAberturaHora,
          autoEncerramentoEnabled: pelada.autoEncerramentoEnabled,
          mercadoVotingWindowHours: pelada.mercadoVotingWindowHours,
          sorteioMensalistaPrioridade: pelada.sorteioMensalistaPrioridade,
        sorteioMensalistaCutoffHora: pelada.sorteioMensalistaCutoffHora,
          defaultTeamSize: pelada.defaultTeamSize,
          sorteioOrdemChegadaEnabled: pelada.sorteioOrdemChegadaEnabled,
          sorteioRetardatarioEnabled: pelada.sorteioRetardatarioEnabled,
          sorteioRetardatarioMinutos: pelada.sorteioRetardatarioMinutos,
          sorteioClassificacaoEnabled: pelada.sorteioClassificacaoEnabled,
          estrelasVisiveisParaTodos: pelada.estrelasVisiveisParaTodos,
          financeiroTransparente: pelada.financeiroTransparente,
          contestarStatsEnabled: pelada.contestarStatsEnabled,
        }}
        onDelete={
          role === 'dono'
            ? async () => {
                const err = await deletePelada(pelada.id);
                if (!err) router.replace('/peladas');
                return err;
              }
            : undefined
        }
        onClose={() => setSettingsOpen(false)}
        onSave={async (name, defaults) => {
          const error = await updatePeladaDefaults(defaults);
          if (!error) renamePelada(name);
          return error;
        }}
      />
      <NavMenuDrawer visible={navMenuOpen} items={navMenuItems} onClose={() => setNavMenuOpen(false)} />
      {teamDraw && (
        <SubsetDrawModal
          visible
          title={`Completar o Time ${teamDraw.groupLabel}`}
          subtitle={`Faltam ${teamDraw.missing}. Por padrão sai do Time ${teamDraw.lenders.fromGroupLabel}, que é o próximo da fila — mas você pode escolher de onde quiser. Quem for escolhido passa a ser do Time ${teamDraw.groupLabel}.`}
          candidates={teamDraw.lenders.candidateIds
            .map((id) => event.participants.find((p) => p.memberId === id))
            .filter((p): p is Participant => !!p)
            .map((p) => ({ memberId: p.memberId, name: nameOf(p), fotoUrl: fotoOf(p), hint: `Time ${p.groupLabel ?? '—'}` }))}
          preselectedIds={teamDraw.lenders.candidateIds}
          count={teamDraw.missing}
          onClose={() => setTeamDraw(null)}
          onConfirm={(memberIds) => {
            const draw = teamDraw;
            setTeamDraw(null);
            void guardedAction(() =>
              applyGroupToTeam(draw.groupLabel, draw.teamId, goalkeeperMemberIds, memberIds)
            );
          }}
        />
      )}
    </SafeAreaView>
  );
}

function MiniStat({
  icon,
  value,
  color = colors.textSecondary,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  value: number;
  color?: string;
}) {
  return (
    <View style={styles.miniStat}>
      <Ionicons name={icon} size={11} color={color} />
      <Text style={[styles.miniStatText, { color }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, width: '100%', maxWidth: '100%', minWidth: 0, overflow: 'hidden', backgroundColor: colors.bg, paddingHorizontal: 20, paddingTop: 12 },
  compactHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 6,
    marginBottom: spacing.sm,
  },
  compactHeaderTitle: {
    flex: 1,
    color: colors.textPrimary,
    fontFamily: typography.displayBold,
    fontSize: 16,
    letterSpacing: 0.15,
  },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: colors.surfaceRaised,
    borderRadius: radii.pill,
    padding: 5,
    marginBottom: spacing.md,
    gap: 4,
    borderWidth: 1,
    borderColor: colors.border,
  },
  tabButton: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 11,
    borderRadius: radii.pill,
  },
  tabButtonActive: { backgroundColor: colors.primary },
  tabButtonText: { color: colors.textSecondary, fontSize: fontSizes.label, fontWeight: '700', flexShrink: 1 },
  tabButtonTextActive: { color: colors.bg },
  scroll: { flex: 1, minWidth: 0 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    marginBottom: spacing.md,
    gap: spacing.sm,
    minWidth: 0,
  },
  cardTitle: { color: colors.textPrimary, fontFamily: typography.displayBold, fontSize: 21, letterSpacing: 0.15 },
  cardSubtle: { color: colors.textSecondary, fontSize: fontSizes.label },
  subTabBar: {
    flexDirection: 'row',
    gap: spacing.xs,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.pill,
    padding: 4,
    marginBottom: spacing.md,
  },
  subTabButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 8,
    paddingHorizontal: 6,
    borderRadius: radii.pill,
  },
  subTabButtonActive: { backgroundColor: colors.primary },
  subTabText: { color: colors.textSecondary, fontSize: 11.5, fontWeight: '800' },
  subTabTextActive: { color: colors.bg },
  fixedGroupsTargetRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' },
  targetPill: { borderWidth: 1, borderRadius: radii.pill, paddingHorizontal: 10, paddingVertical: 3 },
  targetPillText: { fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 0.5 },
  fixedGroupRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bg,
  },
  fixedGroupTitle: { color: colors.textPrimary, fontSize: 14.5, fontWeight: '800' },
  fixedGroupHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' },
  arrivedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    borderWidth: 1,
    borderRadius: radii.pill,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  arrivedPillText: { fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 0.2 },
  groupStatsRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 4 },
  groupStatsText: { color: colors.textMuted, fontSize: fontSizes.caption, fontWeight: '800' },
  groupStatsSep: { color: colors.textMuted, fontSize: fontSizes.caption },
  fixedGroupNameWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 6 },
  namePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.pill,
    paddingHorizontal: 7,
    paddingVertical: 2,
    maxWidth: '100%',
  },
  namePillText: { color: colors.textPrimary, fontSize: 11.5, fontWeight: '600', flexShrink: 1 },
  namePillTextAbsent: { color: colors.textMuted, textDecorationLine: 'line-through' },
  fixedGroupGo: { alignItems: 'center', gap: 3, maxWidth: 96 },
  fixedGroupGoText: { fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 0.3, textAlign: 'center' },
  checkinCard: { gap: 0, padding: spacing.lg },
  checkinHero: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  checkinHeroCopy: { flex: 1, gap: 3 },
  checkinCountBadge: {
    flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, height: 34,
    backgroundColor: colors.surfaceRaised, borderRadius: radii.pill, borderWidth: 1, borderColor: colors.primary,
  },
  checkinCountText: { color: colors.textPrimary, fontSize: 12, fontWeight: '900' },
  checkinProgressTrack: {
    height: 6, borderRadius: radii.pill, overflow: 'hidden', backgroundColor: colors.surfaceRaised,
    marginTop: spacing.md,
  },
  checkinProgressFill: { height: '100%', borderRadius: radii.pill, backgroundColor: colors.primary },
  checkinHint: { color: colors.textMuted, fontSize: 12, lineHeight: 17, marginTop: spacing.sm },
  selfCheckinBlock: { gap: 8, marginTop: spacing.md },
  selfCheckinDone: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  selfCheckinDoneText: { color: colors.primary, fontSize: fontSizes.label, fontWeight: '700', flexShrink: 1 },
  checkinList: { gap: 8 },
  checkinRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: colors.bg,
    borderRadius: radii.md,
    paddingHorizontal: 11,
    paddingVertical: 11,
    borderWidth: 1,
    borderColor: colors.border,
    minHeight: 62,
  },
  checkinRowActive: { borderColor: colors.primary, backgroundColor: colors.surfaceRaised },
  checkinRowMuted: { opacity: 0.6 },
  // No scale here on purpose — scaling the row up made it visually overlap/clip
  // against its neighbors' borders in a tight 6px-gap list ("corta as bordas").
  // The border color + shadow alone is enough to read as "lifted".
  checkinRowDragging: {
    opacity: 0.92,
    borderColor: colors.primary,
    shadowColor: colors.shadow,
    shadowOpacity: 0.25,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 4,
  },
  dragHandle: { padding: 2, cursor: 'grab' as any },
  rankBadge: {
    minWidth: 28,
    height: 28,
    borderRadius: radii.pill,
    backgroundColor: colors.primary,
    borderWidth: 1,
    borderColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 5,
    flexShrink: 0,
  },
  rankBadgeText: { color: colors.bg, fontSize: fontSizes.caption, fontWeight: '900' },
  checkinSectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, marginTop: 18, marginBottom: 8 },
  checkinSectionLabel: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  checkinSectionAction: { color: colors.primary, fontSize: fontSizes.caption, fontWeight: '700', flexShrink: 1, textAlign: 'right' },
  checkinReorderToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bg,
  },
  checkinReorderToggleOn: { borderColor: colors.primary, backgroundColor: colors.primaryMuted },
  checkinReorderHint: { color: colors.textMuted, fontSize: fontSizes.caption, lineHeight: 15, marginBottom: 8 },
  checkinNameRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1, minWidth: 0 },
  checkinNameLine: { flexDirection: 'row', alignItems: 'center', gap: 6, minWidth: 0 },
  goleiroTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: colors.goldMuted,
    borderColor: colors.gold,
    borderWidth: 1,
    borderRadius: radii.pill,
    paddingHorizontal: 6,
    paddingVertical: 1,
    flexShrink: 0,
  },
  goleiroTagText: { color: colors.gold, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 0.3 },
  checkinPlayerInfo: { flex: 1, minWidth: 0, gap: 2 },
  queueNumber: { color: colors.textMuted, fontSize: 12, fontWeight: '700', width: 14 },
  queueHint: { color: colors.textMuted, fontSize: fontSizes.caption, lineHeight: 15, marginBottom: spacing.sm },
  // minWidth: 0 alongside flexShrink is required — without it a flex child
  // won't actually shrink below its content size, so on a tight row (now with
  // the rank badge + drag handle added) the name overflowed and got clipped
  // instead of truncating with "…" like numberOfLines expects.
  checkinName: { color: colors.textPrimary, fontSize: fontSizes.body, fontWeight: '700', flexShrink: 1, minWidth: 0, flex: 1 },
  checkinPlayerMeta: { color: colors.textMuted, fontSize: fontSizes.caption, fontWeight: '600' },
  checkinStatusRow: { flexDirection: 'row', alignItems: 'center', gap: 7, flexShrink: 0, marginLeft: 8 },
  // Empilhado, não lado a lado (02/09): com "CHEGOU 15:26" na horizontal mais
  // o chip "FORA", a coluna da esquerda ficava tão estreita que "Presença
  // confirmada" quebrava no MEIO da palavra, em três linhas, e o nome
  // truncava em "Gab…". Em pé, a mesma informação cabe em ~40px a menos.
  arrivalStatus: { alignItems: 'flex-end', gap: 1 },
  arrivalStatusTop: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  arrivalStatusLabel: { color: colors.primary, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 0.2 },
  arrivalStatusTime: { color: colors.primary, fontSize: fontSizes.caption, fontWeight: '700' },
  checkinWaitingAction: { color: colors.textMuted, fontSize: fontSizes.caption, fontWeight: '700', maxWidth: 60, textAlign: 'right' },
  checkinBadge: { color: colors.textSecondary, fontSize: fontSizes.caption },
  teamSizeInputRow: { flexDirection: 'row', gap: 8, alignItems: 'center', minWidth: 0 },
  teamConfigCard: { gap: 14 },
  teamConfigHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  teamConfigTitleCopy: { flex: 1, minWidth: 0 },
  teamConfigSubtitle: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
  teamConfigAvailability: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 8, borderRadius: radii.md, backgroundColor: colors.surfaceRaised },
  teamConfigAvailabilityText: { color: colors.textSecondary, fontSize: 12, fontWeight: '600' },
  teamSettingBlock: { gap: 6 },
  teamSettingLabel: { color: colors.textMuted, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 0.7 },
  teamSizeSavedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    backgroundColor: `${colors.primary}1a`,
    borderWidth: 1,
    borderColor: `${colors.primary}55`,
    borderRadius: radii.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  teamSizeSavedText: { color: colors.primary, fontSize: 12, fontWeight: '700' },
  teamSizePendingBadge: { alignSelf: 'flex-start', backgroundColor: colors.surfaceRaised, borderRadius: radii.pill, paddingHorizontal: 10, paddingVertical: 5 },
  teamSizePendingText: { color: colors.textMuted, fontSize: fontSizes.caption, fontWeight: '800' },
  input: {
    flex: 1,
    backgroundColor: colors.bg,
    borderRadius: radii.sm,
    paddingHorizontal: 14,
    paddingVertical: 10,
    color: colors.textPrimary,
    borderWidth: 1,
    borderColor: colors.border,
    minWidth: 0,
  },
  inlineButton: { paddingHorizontal: 16, paddingVertical: 0, minHeight: 42 },
  inlineButtonRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  previewCard: { gap: 10 },
  previewHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  previewEditableBadge: { color: colors.primary, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 0.75, backgroundColor: colors.primaryMuted, borderRadius: radii.pill, paddingHorizontal: 8, paddingVertical: 5 },
  previewInstruction: { flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 9, paddingVertical: 8, borderRadius: radii.md, backgroundColor: colors.surfaceRaised },
  previewInstructionText: { color: colors.textSecondary, fontSize: 12, flex: 1 },
  inlineButtonSaved: { backgroundColor: colors.primaryMuted, borderColor: colors.primary, borderWidth: 1, opacity: 1 },
  inlineButtonSavedText: { color: colors.primary },
  nextTeamsShortcut: { alignItems: 'center', flexDirection: 'row', gap: 8 },
  foraChip: { alignItems: 'center', backgroundColor: colors.surfaceRaised, borderColor: colors.border, borderRadius: radii.pill, borderWidth: 1, flexDirection: 'row', gap: 3, paddingHorizontal: 8, paddingVertical: 5 },
  foraChipAtivo: { backgroundColor: `${colors.warning}1C`, borderColor: colors.warning },
  foraChipTexto: { color: colors.textMuted, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: .5 },
  foraChipTextoAtivo: { color: colors.warning },
  challengerPreviewRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 7, paddingHorizontal: 8, borderRadius: radii.md },
  challengerPreviewRowEditable: { backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.border },
  previewSwapButton: { width: 29, height: 29, borderRadius: radii.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primaryMuted },
  timelineCard: { gap: 12 },
  timelineHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  timelineSubtitle: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
  liveBadge: { flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: radii.pill, paddingHorizontal: 8, paddingVertical: 5, backgroundColor: colors.primaryMuted, flexShrink: 0 },
  liveDot: { width: 6, height: 6, borderRadius: radii.pill, backgroundColor: colors.primary },
  liveBadgeText: { color: colors.primary, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 0.65 },
  timelineList: { gap: 7 },
  timelineRow: { flexDirection: 'row', alignItems: 'center', gap: 9, padding: 9, backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.border, borderRadius: radii.md },
  timelineTimePill: { minWidth: 39, paddingHorizontal: 5, paddingVertical: 5, borderRadius: radii.sm, backgroundColor: colors.surfaceRaised, alignItems: 'center' },
  timelineTime: { color: colors.textSecondary, fontSize: fontSizes.caption, fontWeight: '800' },
  timelineIcon: { width: 31, height: 31, borderRadius: radii.pill, alignItems: 'center', justifyContent: 'center' },
  timelineCopy: { flex: 1, minWidth: 0, gap: 2 },
  timelinePlayer: { color: colors.textSecondary, fontSize: 12, fontWeight: '600' },
  timelineType: { color: colors.textPrimary, fontSize: 14, fontWeight: '800' },
  goleiroLiveRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: 10, borderRadius: radii.md, backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.border },
  goleiroLiveCopy: { flex: 1, minWidth: 0, gap: 2 },
  goleiroLiveTitle: { color: colors.textPrimary, fontSize: fontSizes.label, fontWeight: '800' },
  goleiroLiveDescription: { color: colors.textMuted, fontSize: fontSizes.caption },
  teamMaintenance: { gap: 7, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 12, marginTop: 2 },
  teamMaintenanceLabel: { color: colors.textMuted, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 0.7 },
  errorText: { color: colors.danger, fontSize: 12, marginTop: 4 },
  addTimeWrap: { gap: 6, marginTop: spacing.sm },
  clock: {
    color: colors.textPrimary,
    fontSize: fontSizes.display,
    fontWeight: '800',
    textAlign: 'center',
    marginVertical: 4,
  },
  tallyRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  tallyName: { color: colors.textPrimary, fontSize: fontSizes.label },
  hintRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: spacing.sm },
  hint: { color: colors.textMuted, fontSize: 12 },
  matchupHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.sm, paddingHorizontal: spacing.sm },
  matchupTeam: { flex: 1, fontSize: 12, fontWeight: '900', letterSpacing: 0.7, textAlign: 'center' },
  scoreboard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
    marginTop: spacing.md,
    paddingVertical: 10,
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
  },
  scoreboardTeam: { fontSize: fontSizes.body, fontWeight: '900', letterSpacing: 0.5 },
  scoreboardScore: { color: colors.textPrimary, fontSize: 30, fontWeight: '900', letterSpacing: 1, fontVariant: ['tabular-nums'] },
  nameList: { gap: 4, marginBottom: 6 },
  nameListRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.surface,
    borderRadius: radii.sm,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: colors.border,
    borderLeftWidth: 3,
  },
  nameListRowActive: { borderColor: colors.primary },
  nameListText: { color: colors.textPrimary, fontSize: fontSizes.label, fontWeight: '600', flex: 1, minWidth: 0 },
  nameListStatsRow: { flexDirection: 'row', gap: 8, flexShrink: 0 },
  miniStat: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  miniStatText: { fontSize: fontSizes.caption, fontWeight: '700' },
  playerList: { gap: 6 },
  playerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.bg,
    borderRadius: radii.sm,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 10,
    paddingVertical: 8,
    minWidth: 0,
  },
  playerMain: { flex: 1, minWidth: 0, gap: 1 },
  playerName: { color: colors.textPrimary, fontSize: 14, fontWeight: '700' },
  playerLocation: { fontSize: 12, fontWeight: '700' },
  gamesBadge: { alignItems: 'flex-end', flexShrink: 0 },
  gamesNumber: { color: colors.primary, fontSize: 17, fontWeight: '800', lineHeight: 19 },
  gamesLabel: { color: colors.textMuted, fontSize: fontSizes.caption, fontWeight: '700' },
  footerRow: { flexDirection: 'row', gap: 8, marginVertical: spacing.md, minWidth: 0 },
  checkingInBackdrop: {
    flex: 1,
    backgroundColor: colors.overlay,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkingInCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.xl,
    alignItems: 'center',
    gap: spacing.md,
  },
  checkingInText: { color: colors.textPrimary, fontSize: fontSizes.body, fontWeight: '700' },
  encerramentoCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.xl,
    alignItems: 'center',
    gap: spacing.md,
    maxWidth: 360,
    width: '90%',
  },
  encerramentoTitle: { color: colors.textPrimary, fontSize: 17, fontWeight: '800', textAlign: 'center' },
  encerramentoBody: { color: colors.textSecondary, fontSize: fontSizes.label, textAlign: 'center', lineHeight: 19 },
  encerramentoDismiss: { color: colors.textMuted, fontSize: 12, fontWeight: '600', marginTop: 2 },
});
