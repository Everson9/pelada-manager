import { useEffect, useState } from 'react';
import { Redirect, router } from 'expo-router';
import type { ReactElement } from 'react';

import { useAuth } from '@/src/state/AuthContext';
import { useAppState } from '@/src/state/AppStateContext';
import { supabase } from '@/src/lib/supabase';
import { canalUnico } from '@/src/lib/realtime';
import { quemPodeReceberNota } from '@/src/lib/tribunalNotas';
import { confirmAction } from '@/src/lib/confirm';
import { computeTitles } from '@/src/lib/history';
import { tribunalStatus } from '@/src/lib/tribunalStatus';
import type { HistoryEntry, Member, PeladaEvent } from '@/src/state/types';

export interface TribunalRoundData {
  entry: HistoryEntry;
  event: PeladaEvent | undefined;
  activePelada: NonNullable<ReturnType<typeof useAppState>['activePelada']>;
  activeEvent: PeladaEvent | null;
  myMember: Member | undefined;
  ratees: HistoryEntry['participants'];
  iPlayed: boolean;
  closed: boolean;
  canManage: boolean;
  averages: ReturnType<typeof useAppState>['state']['voteAverages'];
  vetoCounts: ReturnType<typeof useAppState>['state']['vetoCounts'];
  progress: ReturnType<typeof useAppState>['state']['voteProgress'][number] | undefined;
  eligibleVoters: number;
  completionStatuses: ReturnType<typeof useAppState>['state']['voteCompletions'];
  iCompleted: boolean;
  titles: ReturnType<typeof computeTitles>;
  ratedStars: Record<string, number>;
  setRatedStars: (updater: (prev: Record<string, number>) => Record<string, number>) => void;
  vetoedId: string | null;
  setVetoedId: (id: string | null) => void;
  refreshFromRemote: () => Promise<void>;
  /**
   * Foto de perfil por `memberId`.
   *
   * O histórico arquivado guarda só id e nome — foto é dado vivo do membro, e
   * congelar a URL num snapshot deixaria a carinha velha pra sempre. Por isso
   * as telas do Tribunal precisam resolver contra `members`, e por isso quase
   * todas estavam mostrando só a inicial.
   */
  fotoOf: (memberId: string) => string | undefined;
  /** Contestações desta rodada ainda sem decisão da diretoria (só a contagem —
   *  o conteúdo é do autor e de quem decide). */
  pendingContestations: number;
  /** Votando / esperando a diretoria / finalizado (spec `tribunal-fechamento`). */
  status: ReturnType<typeof tribunalStatus>;
  isPeladaPro: (peladaId: string) => boolean;
  isMemberPro: () => boolean;
  session: ReturnType<typeof useAuth>['session'];
}

/** Same nav-menu contents every /mercado/* screen's hamburger needs — this
 *  hub had no way back to the rest of the app before it existed. Setter
 *  passed in so each screen closes its own drawer state.
 *  `rosterLocked` — true while there's no round marked yet AND the last
 *  finished round's Tribunal voting window is still open (see roster.tsx's
 *  matching redirect guard). The "Marcar pelada" item stays visible but
 *  explains itself instead of silently bouncing the user right back here. */
export function buildTribunalNavMenuItems(
  canManage: boolean,
  activeEvent: PeladaEvent | null,
  closeMenu: () => void,
  rosterLocked = false
) {
  return [
    {
      key: activeEvent ? 'roster' : 'mark-pelada',
      icon: activeEvent ? 'people-outline' as const : rosterLocked ? 'lock-closed-outline' as const : 'calendar-outline' as const,
      label: activeEvent ? 'Jogadores' : 'Marcar pelada',
      onPress: () => {
        if (!activeEvent && rosterLocked) {
          confirmAction(
            'Ainda não dá',
            'Marcar a próxima pelada libera depois que a votação do Tribunal desta rodada encerrar.',
            'Entendi',
            () => {}
          );
          return;
        }
        closeMenu();
        router.push('/roster');
      },
    },
    { key: 'ranking', icon: 'trophy-outline' as const, label: 'Ranking/Temporada', badge: 'PRO', onPress: () => { closeMenu(); router.push('/ranking'); } },
    { key: 'birthdays', icon: 'gift-outline' as const, label: 'Aniversariantes', onPress: () => { closeMenu(); router.push('/birthdays'); } },
    ...(canManage
      ? [
          { key: 'invite', icon: 'person-add-outline' as const, label: 'Convidar jogadores', onPress: () => { closeMenu(); router.push('/invite'); } },
          { key: 'manage', icon: 'shield-outline' as const, label: 'Gerenciar', onPress: () => { closeMenu(); router.push('/manage'); } },
          { key: 'classificacao', icon: 'star-outline' as const, label: 'Classificação técnica', badge: 'PRO', onPress: () => { closeMenu(); router.push('/classificacao' as never); } },
        ]
      : []),
    { key: 'financeiro', icon: 'cash-outline' as const, label: 'Financeiro', badge: 'PRO', onPress: () => { closeMenu(); router.push('/financeiro' as never); } },
    { key: 'history', icon: 'time-outline' as const, label: 'Histórico', onPress: () => { closeMenu(); router.push('/history'); } },
    { key: 'mural', icon: 'megaphone-outline' as const, label: 'Mural', badge: 'PRO', onPress: () => { closeMenu(); router.push('/mural' as never); } },
  ];
}

/** Quick nav between a past round's own screens (History browsing) — Resumo
 *  first, since that's the round's landing page, unlike buildTribunalNavMenuItems
 *  which is the whole app's menu and doesn't make sense while looking at an
 *  old round out of its current-pelada context. */
export function buildTribunalRoundNavItems(historyId: string, closeMenu: () => void) {
  const withId = (path: string) => `${path}?historyId=${historyId}`;
  // `replace`, not `push` — switching tabs within one past round shouldn't
  // grow the nav stack. Each tab is a lateral move, not a forward drill-down,
  // so the stack entry for "this round" just gets swapped in place. Pushing
  // here was what let repeated tab-switches pile up entries that later made
  // the header's back button (which computes an exact target, not a blind
  // history pop) land on stale screens instead.
  return [
    { key: 'resumo', icon: 'podium-outline' as const, label: 'Resumo', onPress: () => { closeMenu(); router.replace(withId('/mercado/resumo') as never); } },
    { key: 'votacao', icon: 'eye-outline' as const, label: 'Votação', onPress: () => { closeMenu(); router.replace(withId('/mercado/votacao') as never); } },
    { key: 'partidas', icon: 'list-outline' as const, label: 'Partidas', onPress: () => { closeMenu(); router.replace(withId('/mercado/partidas') as never); } },
    { key: 'vencedores', icon: 'trophy-outline' as const, label: 'Vencedores do dia', onPress: () => { closeMenu(); router.replace(withId('/mercado/vencedores') as never); } },
    { key: 'notas-recebidas', icon: 'sparkles-outline' as const, label: 'Notas recebidas', badge: 'PRO', onPress: () => { closeMenu(); router.replace(withId('/mercado/notas-recebidas') as never); } },
  ];
}

/** Everything every /mercado/* screen needs — either the current pelada's
 *  most recently finished round (default), or one specific past round when
 *  `historyId` is given (History browsing old rounds reuses these same
 *  screens instead of a separate duplicate set) — plus this voter's own
 *  picks rehydrated, and the redirect logic for "not ready"/"no round to
 *  show" states. Screens do:
 *  `const { redirect, data } = useTribunalRound(historyId); if (redirect) return redirect; if (!data) return null;`
 *  Extracted from the original single-file /mercado screen so each split-out
 *  route (dar-notas, vetar, votacao, partidas, vencedores, contestar,
 *  notas-recebidas, resumo) doesn't re-derive entry/ratees/averages/etc. */
export function useTribunalRound(historyId?: string): { redirect: ReactElement | null; data: TribunalRoundData | null } {
  const { session, loaded: authLoaded } = useAuth();
  const { state, activePelada, activeEvent, roleFor, refreshFromRemote, isPeladaPro, isMemberPro, loaded: stateLoaded } =
    useAppState();
  const [ratedStars, setRatedStars] = useState<Record<string, number>>({});
  const [vetoedId, setVetoedId] = useState<string | null>(null);
  const [pendingContestations, setPendingContestations] = useState(0);

  const peladaHistory = state.history.filter((h) => h.peladaId === activePelada?.id);
  const entry = historyId
    ? peladaHistory.find((h) => h.id === historyId)
    : [...peladaHistory].sort((a, b) => new Date(b.finishedAt).getTime() - new Date(a.finishedAt).getTime())[0];
  const myMember = state.members.find((m) => m.peladaId === activePelada?.id && m.userId === session?.user.id);

  useEffect(() => {
    if (!entry || !myMember) return;
    let cancelled = false;
    (async () => {
      const [{ data: myVotes }, { data: myVeto }] = await Promise.all([
        supabase.from('pelada_votes').select('ratee_member_id, stars').eq('history_id', entry.id).eq('voter_member_id', myMember.id),
        supabase.from('pelada_vetos').select('ratee_member_id').eq('history_id', entry.id).eq('voter_member_id', myMember.id).maybeSingle(),
      ]);
      if (cancelled) return;
      // Sem o `?? []`: quando a leitura falhava, `myVotes` vinha null e as
      // estrelas da rodada ANTERIOR ficavam na tela. Navegando entre rodadas
      // pelo Histórico, a pessoa via notas que não deu e achava que já tinha
      // votado.
      setRatedStars(Object.fromEntries((myVotes ?? []).map((v) => [v.ratee_member_id, v.stars])));
      setVetoedId(myVeto?.ratee_member_id ?? null);
    })();
    return () => {
      cancelled = true;
    };
  }, [entry?.id, myMember?.id]);

  // Relógio da tela: um tique por minuto basta para que o fim da votação
  // aconteça sozinho onde a pessoa está olhando. O hub do Tribunal já tinha o
  // seu (30s); as telas filhas ficavam paradas no instante em que abriram.
  const [agora, setAgora] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setAgora(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

  // Quantas contestações seguram o fechamento. Vem de uma view que devolve só
  // a contagem: todo membro precisa saber que a rodada está travada, mas o
  // conteúdo do pedido continua sendo do autor e da diretoria.
  useEffect(() => {
    if (!entry) return;
    let cancelled = false;
    const contar = async () => {
      const { data: linhas } = await supabase
        .from('pelada_pending_contestations')
        .select('pending_count')
        .eq('history_id', entry.id)
        .maybeSingle();
      if (!cancelled) setPendingContestations(Number(linhas?.pending_count ?? 0));
    };
    void contar();
    const canal = canalUnico(`pendencias-${entry.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'stat_contestations', filter: `history_id=eq.${entry.id}` }, () => void contar())
      .subscribe();
    return () => {
      cancelled = true;
      void supabase.removeChannel(canal);
    };
  }, [entry?.id]);

  if (authLoaded && !session) return { redirect: <Redirect href="/login" />, data: null };
  if (!stateLoaded) return { redirect: null, data: null };
  if (!activePelada) return { redirect: <Redirect href="/peladas" />, data: null };
  if (!entry) return { redirect: <Redirect href={historyId ? '/history' : '/peladas'} />, data: null };

  // `agora` vem de um relógio que anda (efeito acima): sem ele, quem estava
  // com a tela de notas aberta atravessava o fechamento sem perceber, tocava
  // "Terminei de votar" e levava a recusa crua do servidor — e quem esperava
  // os destaques não os via aparecer.
  const closed = agora > new Date(entry.votingClosesAt).getTime();
  const iPlayed = !!myMember && entry.participants.some((p) => p.memberId === myMember.id);
  // Quem fez check-in e não entrou em quadra continua VOTANDO — ele assistiu
  // aos jogos —, mas sai da lista de quem recebe nota (decisão do dono,
  // 2026-08-27). O `submit_vote` e o `submit_veto` recusam o mesmo no servidor;
  // isto aqui é para a lista não oferecer o que a gravação vai negar.
  const ratees = myMember
    ? quemPodeReceberNota(entry.participants).filter((p) => p.memberId && p.memberId !== myMember.id)
    : [];

  const averages = state.voteAverages.filter((v) => v.historyId === entry.id);
  const vetoCounts = state.vetoCounts.filter((v) => v.historyId === entry.id);
  const progress = state.voteProgress.find((v) => v.historyId === entry.id);
  const eligibleVoters = entry.participants.filter(
    (p) => state.members.find((m) => m.id === p.memberId)?.userId
  ).length;
  const completionStatuses = state.voteCompletions.filter((c) => c.historyId === entry.id);
  const myCompletion = myMember ? completionStatuses.find((c) => c.memberId === myMember.id) : undefined;
  const iCompleted = !!myCompletion?.completed;

  const event = entry.eventId ? state.events.find((e) => e.id === entry.eventId) : undefined;
  const titles = computeTitles(entry.participants, averages, vetoCounts);

  const role = roleFor(activePelada.id);
  const canManage = role === 'dono' || role === 'diretoria';
  const fotoPorMembro = new Map(
    state.members.filter((m) => m.peladaId === activePelada.id).map((m) => [m.id, m.fotoUrl ?? undefined])
  );
  const fotoOf = (memberId: string) => fotoPorMembro.get(memberId) ?? undefined;

  return {
    redirect: null,
    data: {
      entry,
      event,
      activePelada,
      activeEvent,
      myMember,
      ratees,
      iPlayed,
      closed,
      canManage,
      averages,
      vetoCounts,
      progress,
      eligibleVoters,
      completionStatuses,
      iCompleted,
      titles,
      ratedStars,
      setRatedStars,
      vetoedId,
      setVetoedId,
      refreshFromRemote,
      fotoOf,
      pendingContestations,
      status: tribunalStatus({
        fechaEm: entry.votingClosesAt,
        revisaoComecouEm: entry.reviewStartedAt,
        pendentes: pendingContestations,
      }),
      isPeladaPro,
      isMemberPro,
      session,
    },
  };
}
