import { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInRight } from 'react-native-reanimated';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';

import { useAuth } from '@/src/state/AuthContext';
import { useAppState } from '@/src/state/AppStateContext';
import { supabase } from '@/src/lib/supabase';
import { confirmAction } from '@/src/lib/confirm';
import { ParticipantRow } from '@/src/components/ParticipantRow';
import { MemberActionsModal, STATUS_CHANGE_HANDLED } from '@/src/components/MemberActionsModal';
import { MembersOverviewCard } from '@/src/components/MembersOverviewCard';
import { AllMembersModal } from '@/src/components/AllMembersModal';
import { PeladaSettingsModal } from '@/src/components/PeladaSettingsModal';
import { OpenPeladaModal } from '@/src/components/OpenPeladaModal';
import { Avatar } from '@/src/components/Avatar';
import { AnimatedButton } from '@/src/components/AnimatedButton';
import { IconButton } from '@/src/components/IconButton';
import { NotificationBellButton } from '@/src/components/NotificationBellButton';
import { NavMenuDrawer } from '@/src/components/NavMenuDrawer';
import { SelfStatusFab } from '@/src/components/SelfStatusFab';
import { SelfStatusModal } from '@/src/components/SelfStatusModal';
import { usePushPrompt } from '@/src/state/PushPromptContext';
import { LeaveReasonModal } from '@/src/components/LeaveReasonModal';
import { AddGuestModal } from '@/src/components/AddGuestModal';
import { MatchMomentOverlay } from '@/src/components/MatchMomentOverlay';
import { PeladaHero } from '@/src/components/PeladaHero';
import { formatEventDate } from '@/src/lib/weather';
import { useScrollFadeHeader } from '@/src/components/useScrollFadeHeader';
import { LocationTab } from '@/src/components/LocationTab';
import { capacityLabel, capacityLabelComGol, orderConfirmed, orderConfirmedPriority, orderConfirmedWithTiers, reserveGoalkeeperSlots, sectionCount, type WaitlistReason } from '@/src/lib/confirmation';
import { isPastDate, nextDateForWeekday } from '@/src/lib/validators';
import { statusVocabulary } from '@/src/lib/statusVocabulary';
import { useGoalkeeperMemberIds } from '@/src/state/useGoalkeeperMemberIds';
import { PreOrganizeTeamsTab } from '@/src/components/PreOrganizeTeamsTab';
import { colors, radii, spacing } from '@/src/theme/colors';
import type { Participant, PeladaEvent } from '@/src/state/types';
import { fontSizes } from '@/src/theme/typography';

type Tab = 'lista' | 'local' | 'times';

const BASE_TABS: { key: Tab; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { key: 'lista', label: 'Lista', icon: 'people-outline' },
  { key: 'local', label: 'Local', icon: 'location-outline' },
  { key: 'times', label: 'Times', icon: 'shirt-outline' },
];

export default function RosterScreenContent() {
  const { session, loaded: authLoaded } = useAuth();
  const {
    state,
    activePelada,
    activeEvent,
    loaded,
    setParticipantStatus,
    setParticipantGolDispensado,
    setDiariaPaga,
    setMemberTier,
    deleteMember,
    deletePelada,
    renamePelada,
    updatePeladaDefaults,
    openPelada,
    cancelOpenPelada,
    startMatchDay,
    roleFor,
    refreshFromRemote,
    addGuest,
    postponeEvent,
    isPeladaPro,
    undoDraw,
    setParticipantGroup,
    setPreOrganizedTeamCount,
    setTeamSize,
  } = useAppState();
  const [activeMemberId, setActiveMemberId] = useState<string | null>(null);
  const [navMenuOpen, setNavMenuOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  // Vindo do guia de primeiro uso: `?abrir=configuracoes` abre direto a caixa de
  // Configurações da pelada. O botão da dica promete "abrir as configurações", e
  // largar a pessoa na tela para ela procurar o menu sozinha é meia promessa.
  // O papel é conferido aqui de novo porque este efeito roda antes das guardas de
  // permissão da tela — quem não administra a pelada não abre a caixa por URL.
  const paramsDaRota = useLocalSearchParams<{ abrir?: string }>();
  useEffect(() => {
    if (paramsDaRota.abrir !== 'configuracoes') return;
    const papel = activePelada ? roleFor(activePelada.id) : null;
    if (papel !== 'dono' && papel !== 'diretoria') return;
    setSettingsOpen(true);
    // Some com o parâmetro: sem isso, voltar para esta tela pelo histórico
    // reabriria a caixa sozinho, sem ninguém ter pedido.
    router.setParams({ abrir: undefined });
  }, [paramsDaRota.abrir, activePelada, roleFor]);
  const [allMembersOpen, setAllMembersOpen] = useState(false);
  const [openPeladaModalOpen, setOpenPeladaModalOpen] = useState(false);
  // openPelada (Marcar pelada, from the needsOpening branch below) now takes
  // a real round-trip to resolve (dispatch + wait for push + pull, see
  // commitRoundTransition in AppStateContext). The optimistic dispatch flips
  // `event.status` to 'aberta' immediately, way before that promise
  // resolves — needsOpening flips to false mid-save, React swaps from this
  // branch's <OpenPeladaModal> to the other branch's (further down, "Salvar
  // alterações" / isReopen), which mounts FRESH with openPeladaModalOpen
  // still true (the first modal's own onClose() hasn't fired yet, it's
  // still awaiting onOpen). Reads as a second "Marcar pelada" modal popping
  // up out of nowhere right after saving the first one. Keeping this
  // branch's modal mounted for the whole save (ignoring needsOpening while
  // still saving) avoids the swap entirely.
  const [marcandoPelada, setMarcandoPelada] = useState(false);
  const [tab, setTab] = useState<Tab>('lista');
  const [selfBusy, setSelfBusy] = useState(false);
  const [cancelingPelada, setCancelingPelada] = useState(false);
  const [selfStatusModalOpen, setSelfStatusModalOpen] = useState(false);
  const [leaveReasonOpen, setLeaveReasonOpen] = useState(false);
  const [addGuestOpen, setAddGuestOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [showKickoff, setShowKickoff] = useState(false);
  const [roundTransitionLabel, setRoundTransitionLabel] = useState<string | null>(null);
  const { scrollHandler, headerAnimatedStyle } = useScrollFadeHeader();
  const { offerAfterCheckIn } = usePushPrompt();
  const [goalkeeperMemberIds, refetchGoalkeeperMemberIds] = useGoalkeeperMemberIds(activePelada, state.members);
  // Contestação pendente da última rodada segura a próxima pelada — a guarda
  // logo abaixo depende disso, então a contagem precisa vir antes de qualquer
  // `return` condicional (regra dos hooks).
  const [contestacoesPendentes, setContestacoesPendentes] = useState(0);
  const peladaId = activePelada?.id;
  useEffect(() => {
    if (!peladaId) return;
    let cancelado = false;
    supabase
      .from('pelada_pending_contestations')
      .select('pending_count')
      .eq('pelada_id', peladaId)
      .then(({ data: linhas }) => {
        if (cancelado) return;
        setContestacoesPendentes(
          (linhas ?? []).reduce((soma, linha) => soma + Number(linha.pending_count ?? 0), 0)
        );
      });
    return () => {
      cancelado = true;
    };
  }, [peladaId]);

  if (authLoaded && !session) {
    return <Redirect href="/login" />;
  }

  if (loaded && !activePelada) {
    return <Redirect href="/peladas" />;
  }

  const pelada = activePelada;
  if (!pelada) return null;

  const event = activeEvent;

  if (event?.started) {
    return <Redirect href="/matchday" />;
  }

  // Between a round finishing and the next one being marked, this screen
  // ("Marcar pelada") is deliberately locked while the just-finished round's
  // Tribunal hasn't FINALIZED — pushes people to actually vote instead of
  // skipping straight to next week. Mirrors the same check in peladas.tsx's
  // handleSelect, but enforced here too so a direct/deep link into /roster
  // can't bypass it.
  //
  // "Finalizado" deixou de ser só o relógio (spec `tribunal-fechamento`):
  // contestação pendente segura a rodada também, senão o pedido de correção
  // morre junto com o prazo e o número errado fica no Ranking. Quem destrava é
  // a diretoria, e o Tribunal diz isso na tela pra todo mundo.
  if (!event) {
    const latestHistory = state.history
      .filter((h) => h.peladaId === pelada.id)
      .reduce<(typeof state.history)[number] | null>(
        (acc, entry) => (!acc || entry.finishedAt > acc.finishedAt ? entry : acc),
        null
      );
    const votacaoAberta = !!latestHistory && new Date() < new Date(latestHistory.votingClosesAt);
    const contestacaoPendente = !!latestHistory && contestacoesPendentes > 0;
    if (votacaoAberta || contestacaoPendente) {
      return <Redirect href="/mercado" />;
    }
  }

  const role = roleFor(pelada.id);
  const canManage = role === 'dono' || role === 'diretoria';
  // No round scheduled yet (never opened, or opened but not yet flagged 'aberta').
  // Stays true while marcandoPelada, even after the optimistic dispatch
  // flips event.status — see marcandoPelada's comment above.
  const needsOpening = (!event || event.status === 'rascunho') || marcandoPelada;

  // "Marcar pelada" after a finalizada round starts from a brand-new event with
  // no fields at all. Date changes every round, so it falls back to the most
  // recent prior event's literal date; hora/local/capacidade fall back to
  // the pelada's persistent defaults (set in PeladaSettingsModal) instead.
  const priorEvents = state.events.filter((e) => e.peladaId === pelada.id && e.id !== event?.id);
  const lastConfigured = priorEvents[priorEvents.length - 1];
  // A rascunho left over from "Cancelar abertura" (or a past round's date)
  // can carry a date that's already gone by — never prefill with that, roll
  // to the configured weekday instead (or leave blank if none is set).
  const eventDateUsable = event?.date && !isPastDate(event.date) ? event.date : undefined;
  const lastConfiguredDateUsable =
    lastConfigured?.date && !isPastDate(lastConfigured.date) ? lastConfigured.date : undefined;
  const defaultDate =
    eventDateUsable ||
    (pelada.autoAberturaDiaSemana != null ? nextDateForWeekday(pelada.autoAberturaDiaSemana) : lastConfiguredDateUsable);
  const defaultHora = event?.hora || pelada.defaultHora;
  const defaultHoraFim = event?.horaFim || pelada.defaultHoraFim;
  const defaultLocal = event?.local || pelada.defaultLocal;
  const defaultCapacidade = event?.capacidade ?? pelada.defaultCapacidade;
  // Onde não há valor configurado, ninguém deve nada — e o app não pode falar
  // de pagamento. Mesma condição que o A2 usa no rótulo de capacidade.
  const peladaCobra = (pelada.mensalistaValor ?? 0) > 0 || (pelada.diaristaValor ?? 0) > 0;
  const vocab = statusVocabulary(peladaCobra);

  const members = state.members.filter((m) => m.peladaId === pelada.id);
  // "Membros da pelada" is meant to be the lasting roster — guests are
  // temporary (just this round, purged on finalize), so they show up in the
  // round's fila/confirmados via evt.participants like anyone else, but not
  // in this persistent-looking member list/count.
  const rosterMembers = members.filter((m) => !m.isGuest);
  const nameById = new Map(members.map((m) => [m.id, m.name]));
  const memberById = new Map(members.map((m) => [m.id, m]));
  const fotoById = new Map(members.map((m) => [m.id, m.fotoUrl]));
  const activeMember = activeMemberId ? members.find((m) => m.id === activeMemberId) : null;
  const myMember = members.find((m) => m.userId === session?.user.id);
  const myParticipant = myMember
    ? event?.participants.find((p) => p.memberId === myMember.id)
    : undefined;
  const conviteLimit = pelada.conviteLimitPorMembro ?? 0;
  // Scoped to guests actually IN this round (event.participants), not every
  // is_guest row ever created by this member across the pelada's whole
  // history — "nesta rodada" in the copy below is the actual intent (the
  // limit is per-round), and counting all-time also meant a guest orphaned
  // by a since-fixed bug (cancel didn't used to purge them) permanently ate
  // into the limit even with no live round to show for it.
  const guestsBroughtByMe = myMember && event
    ? event.participants.filter((p) => memberById.get(p.memberId)?.isGuest && memberById.get(p.memberId)?.convidadoPorMemberId === myMember.id).length
    : 0;
  const guestsRemaining = Math.max(0, conviteLimit - guestsBroughtByMe);
  const tierByMemberId = new Map(members.map((m) => [m.id, m.tier ?? 'diarista']));
  const priorityByMember = new Map<string, number | null>();
  const waitlistReasonByMember = new Map<string, WaitlistReason>();
  // The server (set_my_status/mensalista_try_promote) never counts a blocked
  // member toward capacity/spillover math, so the displayed order has to
  // exclude them too — otherwise a member blocked after confirming would
  // still occupy a computed position here that the RPC doesn't reserve.
  const allUnblocked =
    event?.participants.filter((p) => !memberById.get(p.memberId)?.bloqueado) ?? [];
  // Modo goleiro: keepers have their own cap (goleiroLimit) and their own
  // section on screen, so they must NOT also eat a slot from capacidade —
  // that made "25 vagas" silently mean "22 de linha + 3 goleiros" and pushed
  // real line players onto the waitlist. Split the queues so each cap means
  // what its own section header says.
  //
  // A cota de gol agora e' explicita (`capacidadeGoleiros`), com fallback pro
  // `goleiroLimit` pra que nenhuma pelada que ja' usa modo goleiro mude de
  // comportamento antes de o dono configurar o numero novo.
  const capacidadeGoleiros = pelada.goleiroMode
    ? event?.capacidadeGoleiros ?? pelada.goleiroLimit ?? 0
    : 0;
  // Goleiro ALEM da cota volta pro bolo e disputa vaga de linha (CAP-02,
  // decisao do dono em 2026-08-23) — antes ele ficava esperando uma vaga de gol
  // que nao ia abrir, enquanto sobrava vaga de linha do lado.
  const { goleiros: keeperPriorities, restante: unblockedParticipants } = event
    ? reserveGoalkeeperSlots(allUnblocked, goalkeeperMemberIds, capacidadeGoleiros, event.cortePagamento)
    : { goleiros: [], restante: allUnblocked };
  for (const { participant, position, reason } of keeperPriorities) {
    priorityByMember.set(participant.memberId, position);
    waitlistReasonByMember.set(participant.memberId, reason);
  }
  // Quem REALMENTE ficou com vaga de gol. A seção "Dentro - Goleiros" listava
  // todo mundo marcado como goleiro, então o excedente que CAP-02 devolveu pra
  // linha continuava aparecendo ali e o cabeçalho saía "4/3" (UAT 24/08, B3-01).
  const reservedKeeperIds = new Set(keeperPriorities.map((entry) => entry.participant.memberId));

  /**
   * "Quantas vagas ainda tem" — contado por cota, nao pelo total (CAP-03).
   *
   * O rotulo antigo somava goleiro dentro das vagas de linha, entao "25 vagas"
   * queria dizer "22 de linha + 3 goleiros" sem avisar ninguem. Era o numero que
   * o dono usava pra decidir, e ele estava errado.
   */
  function textoDeCapacidade(evento: PeladaEvent): string | undefined {
    if (evento.capacidade == null) return undefined;
    const confirmado = (p: Participant) => p.status === 'confirmou' || p.status === 'confirmado';
    const confirmados = evento.participants.filter(confirmado);
    // O rótulo NÃO divide pago/a pagar (decisão do dono, 24/08). Ele aparece no
    // card do próprio membro e no modal "Minha participação", então era a
    // pelada inteira vendo quantos devem — e quem precisa desse número é a
    // diretoria, que tem o Financeiro pra isso. A honestidade que o A2 buscava
    // continua na tela, mas na superfície certa: a seção de espera já separa
    // quem falta confirmar de quem está dentro.
    if (capacidadeGoleiros <= 0) return capacityLabel(confirmados.length, evento.capacidade);
    // So' os goleiros DENTRO da cota saem da conta de linha. O excedente foi
    // devolvido ao bolo por `reserveGoalkeeperSlots` e ocupa vaga de linha de
    // verdade — descontar todos escondia justamente quem ficou na espera, que
    // e' o numero que CAP-03 existe pra mostrar.
    // Quem foi dispensado da cota nesta rodada (GD-01) nao disputa vaga de gol,
    // entao nao pode entrar nesta conta: contá-lo inflava a ocupacao do gol e
    // escondia uma vaga de linha que existe de verdade.
    const golPresentes = confirmados.filter(
      (p) => goalkeeperMemberIds.has(p.memberId) && !p.golDispensado
    ).length;
    const golReservados = Math.min(golPresentes, capacidadeGoleiros);
    return capacityLabelComGol(
      confirmados.length - golReservados,
      evento.capacidade,
      golReservados,
      capacidadeGoleiros
    );
  }
  if (event && pelada.mensalistaMode) {
    const { mensalistas, diaristas } =
      pelada.mensalistaLimitEnabled === false
        ? orderConfirmedPriority(unblockedParticipants, tierByMemberId, event.capacidade, event.cortePagamento)
        : orderConfirmedWithTiers(
            unblockedParticipants,
            tierByMemberId,
            pelada.mensalistaLimit,
            pelada.diaristaLimit,
            event.cortePagamento
          );
    // Mensalistas and diaristas are separate queues, each numbered 1..N by
    // the lib. That's kept as-is here (it's what decides who's in) — the
    // number the user actually SEES is renumbered per rendered section
    // further down (see ParticipantSection's `renumber`), since the screen
    // groups confirmados by goleiro/linha, not by tier.
    for (const { participant, position, reason } of [...mensalistas, ...diaristas]) {
      priorityByMember.set(participant.memberId, position);
      waitlistReasonByMember.set(participant.memberId, reason);
    }
  } else if (event) {
    for (const { participant, position, reason } of orderConfirmed(
      unblockedParticipants,
      event.capacidade,
      event.cortePagamento
    )) {
      priorityByMember.set(participant.memberId, position);
      waitlistReasonByMember.set(participant.memberId, reason);
    }
  }

  async function handleSelfStatus(status: 'confirmou' | 'desistiu', motivo?: string) {
    if (!event || selfBusy) return;
    setSelfBusy(true);
    const { error } = await supabase.rpc('set_my_status', {
      p_event_id: event.id,
      p_status: status,
      p_motivo: status === 'desistiu' ? motivo ?? null : null,
    });
    if (error) {
      setSelfBusy(false);
      confirmAction('Não deu', error.message ?? 'Não foi possível confirmar agora.', 'OK', () => {});
      return;
    }
    // Keep the loading state (and the modal open) until the pull that brings
    // the new status back actually lands — closing right after the write
    // resolves, before the pull catches up, is what read as "demora pra
    // atualizar"/stuck on the old value for a beat.
    await refreshFromRemote();
    setSelfBusy(false);
    setSelfStatusModalOpen(false);
    // Acabou de dizer que vai jogar: é o único instante em que "te aviso se
    // mudar" explica a si mesmo. O convite decide sozinho se aparece (teto de
    // dois por aparelho, silêncio de 30 dias, nunca depois de um "não" do
    // sistema) — ver src/lib/pushPrompt.ts.
    if (status === 'confirmou') offerAfterCheckIn();
  }

  /**
   * Confirmar presença sem criar gente "dentro sem vaga".
   *
   * A seção "Dentro" mostra só quem está `confirmado`, enquanto a capacidade é
   * contada sobre quem declarou também. Por isso "Dentro" conseguia estourar
   * sozinho: a tela dizia que a pessoa estava dentro e, no rótulo, que faltava
   * vaga pra ela (UAT 24/08).
   *
   * Esta é a ÚNICA porta para esse estado: quem se autoconfirma entra na fila, e
   * o mensalista que sobe sozinho é limitado por `mensalista_effective_limit`.
   * Então basta guardar aqui.
   *
   * A decisão volta pro dono, que é quem sabe se cabe mais um na quadra: ou ele
   * aumenta a capacidade, ou a pessoa continua na fila. Nada de decidir por ele.
   */
  async function confirmarRespeitandoAsVagas(
    status: Participant['status'],
    motivo?: string
  ): Promise<string | null> {
    if (!activeMember) return 'Jogador não encontrado.';
    const participante = event?.participants.find((p) => p.memberId === activeMember.id);
    const jaEstaDentro = participante?.status === 'confirmado';

    if (status === 'confirmado' && !jaEstaDentro && event?.capacidade != null) {
      // As vagas NÃO são intercambiáveis: sobrar lugar no gol não abre lugar na
      // linha. Somar as duas cotas num total deixava passar um jogador de linha
      // enquanto a linha já estava cheia, só porque um goleiro dispensado tinha
      // deixado a cota de gol pela metade.
      const dentro = event.participants.filter((p) => p.status === 'confirmado');
      const golOcupado = Math.min(
        dentro.filter((p) => goalkeeperMemberIds.has(p.memberId) && !p.golDispensado).length,
        capacidadeGoleiros
      );
      // Vai pro gol só quem é goleiro, não está dispensado da cota nesta rodada,
      // e encontra vaga de gol livre. Fora disso, disputa a linha (CAP-02).
      const vaiPraGol =
        capacidadeGoleiros > 0 &&
        goalkeeperMemberIds.has(activeMember.id) &&
        !participante?.golDispensado &&
        golOcupado < capacidadeGoleiros;
      const ocupados = vaiPraGol ? golOcupado : dentro.length - golOcupado;
      const vagas = vaiPraGol ? capacidadeGoleiros : event.capacidade;

      if (ocupados >= vagas) {
        const onde = vaiPraGol ? 'no gol' : capacidadeGoleiros > 0 ? 'na linha' : 'na quadra';
        setActiveMemberId(null);
        confirmAction(
          'Acabou o limite de vagas',
          `Já tem ${ocupados} de ${vagas} ${onde}. Pra colocar ${activeMember.name} também, aumente a capacidade — ou deixe ele na fila, que ele entra assim que alguém desistir.`,
          'Aumentar capacidade',
          () => setOpenPeladaModalOpen(true),
          false,
          'Deixar na fila'
        );
        return STATUS_CHANGE_HANDLED;
      }
    }
    return setParticipantStatus(activeMember.id, status, motivo);
  }

  const navMenuItems = [
    { key: 'my-card', icon: 'sparkles-outline' as const, label: 'Minha carta', onPress: () => { setNavMenuOpen(false); router.push('/minha-carta' as never); } },
    { key: 'ranking', icon: 'trophy-outline' as const, label: 'Ranking/Temporada', badge: 'PRO', onPress: () => { setNavMenuOpen(false); router.push('/ranking'); } },
    { key: 'birthdays', icon: 'gift-outline' as const, label: 'Aniversariantes', onPress: () => { setNavMenuOpen(false); router.push('/birthdays'); } },
    ...(canManage
      ? [
          { key: 'invite', icon: 'person-add-outline' as const, label: 'Convidar jogadores', onPress: () => { setNavMenuOpen(false); router.push('/invite'); } },
          { key: 'manage', icon: 'shield-outline' as const, label: 'Gerenciar', onPress: () => { setNavMenuOpen(false); router.push('/manage'); } },
          { key: 'classificacao', icon: 'star-outline' as const, label: 'Classificação técnica', badge: 'PRO', onPress: () => { setNavMenuOpen(false); router.push('/classificacao' as never); } },
          { key: 'settings', icon: 'settings-outline' as const, label: 'Configurações da pelada', onPress: () => { setNavMenuOpen(false); setSettingsOpen(true); } },
        ]
      : []),
    { key: 'financeiro', icon: 'cash-outline' as const, label: 'Financeiro', badge: 'PRO', onPress: () => { setNavMenuOpen(false); router.push('/financeiro' as never); } },
    { key: 'history', icon: 'time-outline' as const, label: 'Histórico', onPress: () => { setNavMenuOpen(false); router.push('/history'); } },
    { key: 'mural', icon: 'megaphone-outline' as const, label: 'Mural', badge: 'PRO', onPress: () => { setNavMenuOpen(false); router.push('/mural' as never); } },
    { key: 'mercado', icon: 'pricetags-outline' as const, label: 'Tribunal da Pelada', onPress: () => { setNavMenuOpen(false); router.push('/mercado' as never); } },
  ];

  async function handleRefresh() {
    if (refreshing) return;
    setRefreshing(true);
    await refreshFromRemote();
    refetchGoalkeeperMemberIds();
    setRefreshing(false);
  }

  if (needsOpening) {
    return (
      <SafeAreaView style={styles.container}>
        <PeladaHero eyebrow="SUA PELADA" title={pelada.name} crestUrl={pelada.crestUrl}>
          <IconButton name="arrow-back-outline" onPress={() => router.push('/peladas')} />
          <NotificationBellButton peladaId={pelada.id} />
          <IconButton name="menu-outline" onPress={() => setNavMenuOpen(true)} />
        </PeladaHero>
        <ScrollView
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor={colors.primary} />}
        >
          <MembersOverviewCard members={rosterMembers} onOpenAll={() => setAllMembersOpen(true)} />
          {event && (event.date || event.hora || event.local) && (
            <View style={styles.draftDetails}>
              <View style={styles.sectionTitleRow}>
                <Ionicons name="options-outline" size={14} color={colors.textSecondary} />
                <Text accessibilityRole="header" style={styles.sectionTitle}>Configuração padrão</Text>
              </View>
              <Text style={styles.draftDetailsText}>
                {[event.date, event.hora, event.local].filter(Boolean).join(' · ')}
              </Text>
            </View>
          )}
          <View style={styles.emptyRoundWrap}>
            <View style={styles.emptyRoundIcon}>
              <Ionicons name="calendar-outline" size={34} color={colors.primary} />
            </View>
            {canManage ? (
              <>
                <Text style={styles.emptyRoundText}>
                  Nenhuma pelada marcada ainda. Defina o dia pra abrir a confirmação.
                </Text>
                <Pressable accessibilityRole="button" style={styles.markRoundButton} onPress={() => setOpenPeladaModalOpen(true)}>
                  <Ionicons name="add-circle-outline" size={21} color={colors.bg} />
                  <Text style={styles.markRoundButtonText}>Marcar próxima pelada</Text>
                  <Ionicons name="arrow-forward" size={18} color={colors.bg} />
                </Pressable>
              </>
            ) : (
              <Text style={styles.emptyRoundText}>
                Aguardando a diretoria marcar a próxima pelada.
              </Text>
            )}
          </View>
        </ScrollView>
        <AllMembersModal
          visible={allMembersOpen}
          members={rosterMembers}
          peladaId={pelada.id}
          ownerId={pelada.ownerId}
          onClose={() => setAllMembersOpen(false)}
          onRemoveMember={canManage ? (member) => confirmAction('Remover membro?', `${member.name} perderá o acesso a esta pelada. As estatísticas de rodadas passadas ficam preservadas, mas pagamentos, avaliações e posts no Mural feitos por ele são apagados de vez.`, 'Remover', () => deleteMember(member.id), true) : undefined}
          onManageMember={
            canManage && pelada.mensalistaMode
              ? (memberId) => {
                  setAllMembersOpen(false);
                  setActiveMemberId(memberId);
                }
              : undefined
          }
        />
        <MemberActionsModal
          visible={activeMember != null}
          memberName={activeMember?.name ?? ''}
          currentStatus={null}
          currentTier={activeMember?.tier ?? 'diarista'}
          onClose={() => setActiveMemberId(null)}
          onSetTier={(tier) =>
            activeMember ? setMemberTier(activeMember.id, tier) : Promise.resolve('Jogador não encontrado.')
          }
          onRemoveGuest={activeMember?.isGuest ? () => deleteMember(activeMember.id) : undefined}
        />
        <PeladaSettingsModal
          visible={settingsOpen}
          locked={event?.status === 'aberta' || event?.status === 'em_jogo'}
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
            modoTimes: pelada.modoTimes,
            goleiroMode: pelada.goleiroMode,
            goleiroLimit: pelada.goleiroLimit,
            goleiroFixo: pelada.goleiroFixo,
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
        <OpenPeladaModal
          visible={openPeladaModalOpen}
          isReopen={!!event}
          initialDate={defaultDate}
          initialHora={defaultHora}
          initialHoraFim={defaultHoraFim}
          initialLocal={defaultLocal}
          initialCapacidade={defaultCapacidade}
          initialCapacidadeGoleiros={event?.capacidadeGoleiros ?? pelada.defaultCapacidadeGoleiros ?? pelada.goleiroLimit}
          goleiroMode={pelada.goleiroMode}
          onClose={() => setOpenPeladaModalOpen(false)}
          onOpen={async (date, hora, local, capacidade, cortePagamento, lat, lon, horaFim, capacidadeGol) => {
            setMarcandoPelada(true);
            const error = await openPelada(date, hora, local, capacidade, cortePagamento, lat, lon, horaFim, capacidadeGol);
            setMarcandoPelada(false);
            return error;
          }}
        />
        <NavMenuDrawer visible={navMenuOpen} items={navMenuItems} onClose={() => setNavMenuOpen(false)} />
      </SafeAreaView>
    );
  }

  // needsOpening handled the undefined/rascunho cases above and returned early,
  // so event is guaranteed to be a real, opened round from here on.
  const evt = event!;

  const TABS = BASE_TABS;

  function handleStartMatchDay() {
    const confirmadoCount = evt.participants.filter((p) => p.status === 'confirmado').length;
    const needed = evt.teamSize ? evt.teamSize * 2 : null;
    const lowPlayersWarning =
      needed != null && confirmadoCount < needed
        ? ` Atenção: só ${confirmadoCount} jogador(es) pago(s) confirmado(s) — pode não dar pra sortear os times ainda.`
        : confirmadoCount < 2
          ? ' Atenção: poucos jogadores pagos confirmados até agora — pode não dar pra sortear times.'
          : '';
    confirmAction(
      'Começar Pelada',
      `A lista trava e o app vai direto pro dia de jogo (check-in/sorteio). Você pode desfazer depois se precisar.${lowPlayersWarning} Continuar?`,
      'Começar',
      () => setShowKickoff(true)
    );
  }

  function byPriority(a: Participant, b: Participant) {
    // Mensalistas and diaristas are numbered 1..N in their OWN queues, so
    // comparing raw positions alone ties mensalista #5 with diarista #5 and
    // leaves their relative order to whatever the array happened to hold —
    // the list visibly reshuffled between renders/devices. Order is: who has
    // a reserved place first, then mensalistas ahead of diaristas (that's the
    // priority the pools encode), then position, then confirmation time.
    const posA = priorityByMember.get(a.memberId);
    const posB = priorityByMember.get(b.memberId);
    const placedA = posA != null ? 0 : 1;
    const placedB = posB != null ? 0 : 1;
    if (placedA !== placedB) return placedA - placedB;
    const tierRank = (p: Participant) => (tierByMemberId.get(p.memberId) === 'mensalista' ? 0 : 1);
    const tierDiff = tierRank(a) - tierRank(b);
    if (tierDiff !== 0) return tierDiff;
    const posDiff = (posA ?? Number.MAX_SAFE_INTEGER) - (posB ?? Number.MAX_SAFE_INTEGER);
    if (posDiff !== 0) return posDiff;
    const when = (p: Participant) => {
      const parsed = p.confirmouEm ? Date.parse(p.confirmouEm) : Number.NaN;
      return Number.isFinite(parsed) ? parsed : Number.MAX_SAFE_INTEGER;
    };
    return when(a) - when(b);
  }

  function rowSubtitle(p: Participant): string | undefined {
    const member = memberById.get(p.memberId);
    if (member?.isGuest) {
      const host = member.convidadoPorMemberId ? nameById.get(member.convidadoPorMemberId) : undefined;
      return host ? `Convidado por ${host}` : 'Convidado';
    }
    if (p.status === 'desistiu') return p.saidaMotivo ? `Motivo: ${p.saidaMotivo}` : undefined;
    if (p.status === 'confirmado') {
      // Already in — the waitlist reason no longer applies (that only
      // explains why someone HASN'T gotten a place yet). Show when they
      // were confirmed instead, like the fila/status rows do.
      const when = p.pagouEm ?? p.confirmouEm;
      return when ? `Confirmado em ${new Date(when).toLocaleDateString('pt-BR')}` : undefined;
    }
    // status === 'confirmou' (still in the queue) without a reserved place —
    // explain why (diarista quota vs event capacity).
    if (!priorityByMember.get(p.memberId)) {
      const reason = waitlistReasonByMember.get(p.memberId);
      if (reason === 'diarista') return 'Motivo: é diarista';
      if (reason === 'capacidade') return 'Motivo: vagas preenchidas';
    }
    return undefined;
  }

  function renderParticipantRow(p: Participant, displayPosition?: number | null) {
    const subtitle = rowSubtitle(p);
    const position = displayPosition !== undefined ? displayPosition : priorityByMember.get(p.memberId);
    return canManage ? (
      <ParticipantRow
        key={p.memberId}
        memberId={p.memberId}
        name={nameById.get(p.memberId) ?? '(sem nome)'}
        fotoUrl={fotoById.get(p.memberId)}
        position={position}
        subtitle={subtitle}
        onOpenActions={setActiveMemberId}
      />
    ) : (
      <View key={p.memberId} style={styles.readOnlyRow}>
        <Avatar name={nameById.get(p.memberId) ?? '?'} size={28} uri={fotoById.get(p.memberId)} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.readOnlyName} numberOfLines={1}>
            {nameById.get(p.memberId) ?? '(sem nome)'}
          </Text>
          {subtitle && (
            <Text style={styles.waitlistReasonText} numberOfLines={1}>
              {subtitle}
            </Text>
          )}
        </View>
        {position != null && <Text style={styles.priorityBadge}>#{position}</Text>}
      </View>
    );
  }

  function ParticipantSection({
    title,
    icon,
    rows,
    renumber = false,
  }: {
    title: string;
    icon: keyof typeof Ionicons.glyphMap;
    rows: Participant[];
    /** Numbers this section's own rows 1..N instead of showing the position
     *  from the global confirmation queue. The screen splits confirmados into
     *  separate sections (Goleiros / Jogadores), each with its OWN limit in
     *  the header — showing global numbers there meant gaps, numbers larger
     *  than the section's own limit, and the same number appearing in two
     *  sections. Only the label changes: who's in vs waitlisted still comes
     *  from priorityByMember. */
    renumber?: boolean;
  }) {
    let placeCounter = 0;
    return (
      <View style={styles.section}>
        <View style={styles.sectionTitleRow}>
          <Ionicons name={icon} size={14} color={colors.textSecondary} />
          <Text accessibilityRole="header" style={styles.sectionTitle}>{title}</Text>
        </View>
        {rows.length === 0 ? (
          <Text style={styles.empty}>Ninguém aqui ainda.</Text>
        ) : (
          rows.map((p) => {
            if (!renumber) return renderParticipantRow(p);
            const hasPlace = priorityByMember.get(p.memberId) != null;
            return renderParticipantRow(p, hasPlace ? ++placeCounter : null);
          })
        )}
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <Animated.View style={headerAnimatedStyle}>
        <PeladaHero
          eyebrow="PRÓXIMA RODADA"
          title={pelada.name}
          subtitle={`${formatEventDate(evt.date) ?? 'Data da rodada ainda não definida'}${evt.hora ? ` · ${evt.hora}` : ''}${evt.local ? ` · ${evt.local}` : ''}`}
          crestUrl={pelada.crestUrl}
        >
          <IconButton name="arrow-back-outline" onPress={() => router.push('/peladas')} />
          <NotificationBellButton peladaId={pelada.id} />
          <IconButton name="menu-outline" onPress={() => setNavMenuOpen(true)} />
        </PeladaHero>
      </Animated.View>

      <View style={styles.tabBar}>
        {TABS.map((t) => (
          <Pressable accessibilityRole="button"
            key={t.key}
            style={[styles.tabButton, tab === t.key && styles.tabButtonActive]}
            onPress={() => setTab(t.key)}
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

      {tab === 'local' ? (
        <Animated.ScrollView
          key={tab}
          entering={FadeInRight.duration(180)}
          style={styles.scroll}
          contentContainerStyle={{ paddingBottom: 8 }}
          onScroll={scrollHandler}
          scrollEventThrottle={16}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor={colors.primary} />}
        >
          <LocationTab
            local={evt.local}
            date={evt.date}
            hora={evt.hora}
            lat={evt.lat}
            lon={evt.lon}
            isDiretoria={canManage}
            onEditLocal={() => setSettingsOpen(true)}
          />
        </Animated.ScrollView>
      ) : tab === 'times' ? (
        <Animated.ScrollView
          key={tab}
          entering={FadeInRight.duration(180)}
          style={styles.scroll}
          contentContainerStyle={{ paddingBottom: 8 }}
          onScroll={scrollHandler}
          scrollEventThrottle={16}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor={colors.primary} />}
        >
          <PreOrganizeTeamsTab
            pelada={pelada}
            event={evt}
            members={state.members}
            canManage={canManage}
            goalkeeperMemberIds={goalkeeperMemberIds}
            undoDraw={undoDraw}
            setParticipantGroup={setParticipantGroup}
            setPreOrganizedTeamCount={setPreOrganizedTeamCount}
            setTeamSize={setTeamSize}
          />
        </Animated.ScrollView>
      ) : (
        <Animated.ScrollView
        key={tab}
        entering={FadeInRight.duration(180)}
        style={styles.scroll}
        contentContainerStyle={{ paddingBottom: 8 }}
        onScroll={scrollHandler}
        scrollEventThrottle={16}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor={colors.primary} />}
      >
        {myMember && (
          <View style={styles.selfCard}>
            <View style={styles.selfCardHeader}>
              <Avatar name={myMember.name} size={32} uri={myMember.fotoUrl} />
              <View style={{ flex: 1 }}>
                <Text style={styles.selfCardTitle}>Minha participação</Text>
                <Text style={styles.selfCardStatus}>
                  {myParticipant?.status === 'confirmado'
                    ? vocab.confirmado
                    : myParticipant?.status === 'confirmou'
                      ? vocab.aguardandoDetalhe
                      : myParticipant?.status === 'desistiu'
                        ? 'Você marcou que não vai'
                        : 'Você ainda não confirmou'}
                </Text>
              </View>
            </View>
            {evt.capacidade != null && (
              <Text style={styles.selfCardCapacity}>{textoDeCapacidade(evt)}</Text>
            )}
            {myParticipant && (
              <Text style={styles.selfCardCapacity}>
                {priorityByMember.get(myParticipant.memberId)
                  ? `Sua vaga: #${priorityByMember.get(myParticipant.memberId)}`
                  : evt.cortePagamento && new Date().getTime() >= new Date(evt.cortePagamento).getTime()
                    ? 'Sem vaga reservada: pagamento ainda não confirmado.'
                    : 'Você está na lista de espera.'}
              </Text>
            )}
          </View>
        )}

        <MembersOverviewCard members={rosterMembers} onOpenAll={() => setAllMembersOpen(true)} />

        <ParticipantSection
          title={`${vocab.aguardando} (${evt.participants.filter((p) => p.status === 'confirmou').length})`}
          icon="hand-right-outline"
          rows={evt.participants.filter((p) => p.status === 'confirmou').sort(byPriority)}
        />

        {(() => {
          const confirmadoRows = evt.participants.filter((p) => p.status === 'confirmado').sort(byPriority);
          // Com cota > 0 a seção mostra só quem ficou COM vaga de gol; o
          // excedente cai em Jogadores, que é onde a reserva já o colocou. Cota
          // zero é "sem separação": ninguém foi reservado, então o critério
          // volta a ser a marcação do membro, como sempre foi.
          const goleiroRows = pelada.goleiroMode
            ? confirmadoRows.filter((p) =>
                capacidadeGoleiros > 0 ? reservedKeeperIds.has(p.memberId) : goalkeeperMemberIds.has(p.memberId)
              )
            : [];
          const goleiroRowIds = new Set(goleiroRows.map((p) => p.memberId));
          const jogadorRows = pelada.goleiroMode
            ? confirmadoRows.filter((p) => !goleiroRowIds.has(p.memberId))
            : confirmadoRows;
          const jogadorLabel = pelada.goleiroMode ? 'Dentro - Jogadores' : 'Dentro';
          // Mensalista mode with pools split doesn't use evt.capacidade at all
          // (mensalistaLimit + diaristaLimit decide who gets in) — showing
          // "/capacidade" there is stale and misleading. Priority mode (toggle
          // off) genuinely does use capacidade as the real total, so keep it.
          const totalSlots =
            pelada.mensalistaMode && pelada.mensalistaLimitEnabled !== false
              ? pelada.mensalistaLimit != null && pelada.diaristaLimit != null
                ? pelada.mensalistaLimit + pelada.diaristaLimit
                : undefined
              : evt.capacidade ?? undefined;
          return (
            <>
              {pelada.goleiroMode && (
                <ParticipantSection
                  // A cota que vale e' a da RODADA (`capacidadeGoleiros`), nao
                  // o `goleiroLimit` da pelada — eles podem divergir desde que
                  // a cota virou editavel por rodada, e o cabecalho mostrava o
                  // numero que a reserva nao usa ("4/3").
                  title={`Dentro - Goleiros ${capacidadeGoleiros > 0 ? sectionCount(goleiroRows.length, capacidadeGoleiros) : goleiroRows.length}`}
                  icon="hand-left-outline"
                  rows={goleiroRows}
                  renumber
                />
              )}
              <ParticipantSection
                // Capado, e com o excedente ao lado. Cru, o numerador imprimia
                // "26/25" — um número que não pode existir — enquanto o rótulo
                // logo acima dizia "25/25 · 1 sem vaga" pelo mesmo estado, e a
                // tela se contradizia (UAT 24/08, achado do dono ao confirmar
                // alguém com a quadra cheia).
                title={`${jogadorLabel} ${sectionCount(jogadorRows.length, totalSlots)}`}
                icon="checkmark-circle"
                rows={jogadorRows}
                renumber
              />
            </>
          );
        })()}

        <ParticipantSection
          title={`Tô fora (${evt.participants.filter((p) => p.status === 'desistiu').length})`}
          icon="close-circle-outline"
          rows={evt.participants.filter((p) => p.status === 'desistiu').sort(byPriority)}
        />

      </Animated.ScrollView>
      )}

      {canManage && (
        <View style={styles.roundActions}>
          <AnimatedButton
            label="✓ Pelada marcada"
            variant="secondary"
            statusPulse
            onPress={() => setOpenPeladaModalOpen(true)}
            style={{ flex: 1 }}
          />
          <AnimatedButton
            label="Começar Pelada"
            onPress={handleStartMatchDay}
            disabled={evt.participants.length === 0 || showKickoff || roundTransitionLabel != null}
            style={{ flex: 1 }}
          />
        </View>
      )}

      {myMember && tab === 'lista' && (
        <SelfStatusFab
          status={myParticipant?.status ?? null}
          onPress={() => setSelfStatusModalOpen(true)}
          raised={canManage}
        />
      )}

      <SelfStatusModal
        visible={selfStatusModalOpen}
        status={myParticipant?.status ?? null}
        busy={selfBusy}
        capacityText={textoDeCapacidade(evt)}
        priorityText={
          myParticipant
            ? priorityByMember.get(myParticipant.memberId)
              ? `Sua vaga: #${priorityByMember.get(myParticipant.memberId)}`
              : evt.cortePagamento && new Date().getTime() >= new Date(evt.cortePagamento).getTime()
                ? 'Sem vaga reservada: pagamento ainda não confirmado.'
                : 'Você está na lista de espera.'
            : undefined
        }
        guestsRemaining={conviteLimit > 0 ? guestsRemaining : undefined}
        peladaCobra={peladaCobra}
        onClose={() => setSelfStatusModalOpen(false)}
        onConfirm={() => handleSelfStatus('confirmou')}
        onDesist={() => setLeaveReasonOpen(true)}
        onInviteGuest={
          conviteLimit > 0
            ? () => {
                setSelfStatusModalOpen(false);
                setAddGuestOpen(true);
              }
            : undefined
        }
      />

      <AddGuestModal
        visible={addGuestOpen}
        remaining={guestsRemaining}
        canManage={canManage}
        onClose={() => setAddGuestOpen(false)}
        onConfirm={(name) => addGuest(name)}
        // Classificação técnica é Pelada Pro, e este era o único caminho de
        // escrita em member_skill_ratings sem paywall — sem a prop, o modal
        // não mostra o controle de estrelas (mesmo padrão de onInviteGuest).
        // Sem isso, o organizador de pelada free daria a nota e levaria um
        // erro cru de RLS depois do gate do servidor.
        onSetStars={!pelada || !isPeladaPro(pelada.id) ? undefined : async (memberId, stars) => {
          if (!pelada) return 'Nenhuma pelada ativa.';
          const { error } = await supabase
            .from('member_skill_ratings')
            .upsert({ pelada_id: pelada.id, member_id: memberId, stars, updated_by: session!.user.id }, { onConflict: 'pelada_id,member_id' });
          return error?.message ?? null;
        }}
        onSetPosicao={async (memberId, posicao) => {
          const { error } = await supabase.rpc('set_member_posicao_override', { p_member_id: memberId, p_posicao: posicao });
          return error?.message ?? null;
        }}
      />


      <LeaveReasonModal
        visible={leaveReasonOpen}
        playerName={myMember?.name ?? 'Você'}
        onClose={() => setLeaveReasonOpen(false)}
        onConfirm={(motivo) => {
          setLeaveReasonOpen(false);
          handleSelfStatus('desistiu', motivo);
        }}
      />

      <AllMembersModal
        visible={allMembersOpen}
        members={rosterMembers}
        peladaId={pelada.id}
        ownerId={pelada.ownerId}
        onClose={() => setAllMembersOpen(false)}
        onRemoveMember={canManage ? (member) => confirmAction('Remover membro?', `${member.name} perderá o acesso a esta pelada. As estatísticas de rodadas passadas ficam preservadas, mas pagamentos, avaliações e posts no Mural feitos por ele são apagados de vez.`, 'Remover', () => deleteMember(member.id), true) : undefined}
        onManageMember={
          canManage
            ? (memberId) => {
                setAllMembersOpen(false);
                setActiveMemberId(memberId);
              }
            : undefined
        }
      />

      <MemberActionsModal
        visible={activeMember != null}
        memberName={activeMember?.name ?? ''}
        currentStatus={
          activeMember
            ? evt.participants.find((p) => p.memberId === activeMember.id)?.status ?? null
            : null
        }
        currentTier={pelada.mensalistaMode ? activeMember?.tier ?? 'diarista' : undefined}
        onClose={() => setActiveMemberId(null)}
        onSetStatus={(status, motivo) => confirmarRespeitandoAsVagas(status, motivo)}
        onSetTier={
          pelada.mensalistaMode
            ? (tier) =>
                activeMember ? setMemberTier(activeMember.id, tier) : Promise.resolve('Jogador não encontrado.')
            : undefined
        }
        golDispensado={
          activeMember
            ? evt.participants.find((p) => p.memberId === activeMember.id)?.golDispensado
            : undefined
        }
        onSetGolDispensado={
          // GD-05: a escolha só existe onde há disputa por vaga de gol — pelada
          // com modo goleiro, membro goleiro, e cota maior que zero.
          pelada.goleiroMode && capacidadeGoleiros > 0 && activeMember && goalkeeperMemberIds.has(activeMember.id)
            ? (dispensado) => setParticipantGolDispensado(activeMember.id, dispensado)
            : undefined
        }
        diariaAPagar={
          // Só onde confirmar pode virar dinheiro: pelada que cobra diária e
          // membro diarista. Mensalista paga por mês, não por rodada.
          activeMember && activeMember.tier !== 'mensalista' && (pelada.diaristaValor ?? 0) > 0
            ? {
                valorLabel: `R$ ${(pelada.diaristaValor ?? 0).toFixed(2).replace('.', ',')}`,
                onBaixa: () => setDiariaPaga(activeMember.id, true),
              }
            : undefined
        }
        aguardandoLabel={vocab.aguardando}
        onRemoveGuest={activeMember?.isGuest ? () => deleteMember(activeMember.id) : undefined}
      />

      <PeladaSettingsModal
        visible={settingsOpen}
        locked={event?.status === 'aberta' || event?.status === 'em_jogo'}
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
          modoTimes: pelada.modoTimes,
          goleiroMode: pelada.goleiroMode,
          goleiroLimit: pelada.goleiroLimit,
          goleiroFixo: pelada.goleiroFixo,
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

      <OpenPeladaModal
        visible={openPeladaModalOpen}
        isReopen
        initialDate={evt.date}
        initialHora={evt.hora}
        initialHoraFim={evt.horaFim}
        initialLocal={evt.local}
        initialCapacidade={evt.capacidade}
        initialCapacidadeGoleiros={evt.capacidadeGoleiros ?? pelada.defaultCapacidadeGoleiros ?? pelada.goleiroLimit}
        goleiroMode={pelada.goleiroMode}
        onClose={() => setOpenPeladaModalOpen(false)}
        onCancel={() =>
          confirmAction(
            'Cancelar pelada marcada',
            'As confirmações desta rodada serão removidas. A pelada e o histórico continuam intactos.',
            'Cancelar pelada',
            async () => {
              setCancelingPelada(true);
              // O retorno era descartado, e `commitRoundTransition` usa
              // `silent: true` justamente porque quem avisa é o chamador: uma
              // recusa do servidor sumia — o spinner ia embora, o modal
              // fechava e a rodada continuava marcada, sem explicação.
              const erroAoCancelar = await cancelOpenPelada();
              // Wait for a fresh pull to confirm the cancel landed before
              // closing — same reasoning as handleSelfStatus below.
              await refreshFromRemote();
              setCancelingPelada(false);
              if (erroAoCancelar) {
                confirmAction('Não deu', erroAoCancelar, 'Entendi', () => {});
                return;
              }
              setOpenPeladaModalOpen(false);
            },
            true
          )
        }
        onOpen={(date, hora, local, capacidade, cortePagamento, lat, lon, horaFim, capacidadeGol) =>
          openPelada(date, hora, local, capacidade, cortePagamento, lat, lon, horaFim, capacidadeGol)
        }
        onPostpone={(date, hora) => postponeEvent(evt.id, date, hora)}
      />
      <NavMenuDrawer visible={navMenuOpen} items={navMenuItems} onClose={() => setNavMenuOpen(false)} />
      <MatchMomentOverlay
        visible={showKickoff}
        moment="kickoff"
        onComplete={() => {
          void (async () => {
            setRoundTransitionLabel('Iniciando pelada...');
            const error = await startMatchDay();
            setRoundTransitionLabel(null);
            setShowKickoff(false);
            if (error) confirmAction('Não foi possível iniciar', error, 'OK', () => {});
          })();
        }}
      />

      <Modal visible={roundTransitionLabel != null} transparent animationType="fade">
        <View style={styles.busyBackdrop}>
          <View style={styles.busyCard}>
            <ActivityIndicator size="large" color={colors.primary} />
            <Text style={styles.busyText}>{roundTransitionLabel}</Text>
          </View>
        </View>
      </Modal>

      <Modal visible={cancelingPelada} transparent animationType="fade">
        <View style={styles.busyBackdrop}>
          <View style={styles.busyCard}>
            <ActivityIndicator size="large" color={colors.primary} />
            <Text style={styles.busyText}>Cancelando pelada...</Text>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: 20, paddingTop: 12 },
  busyBackdrop: { flex: 1, backgroundColor: colors.overlay, alignItems: 'center', justifyContent: 'center' },
  busyCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.xl,
    alignItems: 'center',
    gap: spacing.md,
  },
  busyText: { color: colors.textPrimary, fontSize: fontSizes.body, fontWeight: '700' },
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
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 11,
    borderRadius: radii.pill,
  },
  tabButtonActive: { backgroundColor: colors.primary },
  tabButtonText: { color: colors.textSecondary, fontSize: fontSizes.label, fontWeight: '700' },
  tabButtonTextActive: { color: colors.bg },
  scroll: { flex: 1 },
  roundActions: { flexDirection: 'row', gap: spacing.sm, marginVertical: spacing.md },
  section: { marginBottom: 18, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radii.lg, padding: spacing.md },
  sectionTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: spacing.sm },
  sectionTitle: {
    color: colors.textSecondary,
    fontSize: fontSizes.label,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  empty: { color: colors.textMuted, fontSize: fontSizes.label, paddingVertical: spacing.sm },
  draftDetails: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    padding: spacing.md,
    marginBottom: spacing.lg,
  },
  draftDetailsText: { color: colors.textPrimary, fontSize: 14, lineHeight: 20 },
  priorityBadge: { color: colors.primary, fontSize: fontSizes.label, fontWeight: '800' },
  emptyRoundWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.xl,
    marginTop: spacing.lg,
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  emptyRoundIcon: { width: 64, height: 64, borderRadius: radii.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primaryMuted, borderWidth: 1, borderColor: colors.primary },
  emptyRoundText: { color: colors.textSecondary, fontSize: 14, textAlign: 'center', lineHeight: 20 },
  markRoundButton: { width: '100%', maxWidth: 340, marginTop: spacing.md, backgroundColor: colors.primary, borderRadius: radii.md, minHeight: 54, paddingHorizontal: spacing.md, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  markRoundButtonText: { color: colors.bg, fontSize: fontSizes.body, fontWeight: '900' },
  selfCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    padding: spacing.lg,
    marginBottom: 18,
    gap: spacing.sm,
  },
  selfCardHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  selfCardTitle: { color: colors.textPrimary, fontSize: fontSizes.body, fontWeight: '800' },
  selfCardStatus: { color: colors.textSecondary, fontSize: fontSizes.label, marginTop: 2 },
  selfCardCapacity: { color: colors.textMuted, fontSize: 12 },
  readOnlyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  readOnlyName: { color: colors.textPrimary, fontSize: fontSizes.body },
  waitlistReasonText: { color: colors.textMuted, fontSize: fontSizes.caption, marginTop: 1 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  cardTitle: { color: colors.textPrimary, fontSize: fontSizes.heading, fontWeight: '800' },
  cardSubtle: { color: colors.textSecondary, fontSize: fontSizes.label, lineHeight: 18 },
  label: { color: colors.textSecondary, fontSize: fontSizes.label, marginTop: 4 },
  input: {
    backgroundColor: colors.bg,
    borderRadius: radii.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: fontSizes.body,
    color: colors.textPrimary,
    borderWidth: 1,
    borderColor: colors.border,
  },
  errorText: { color: colors.danger, fontSize: fontSizes.label },
});
