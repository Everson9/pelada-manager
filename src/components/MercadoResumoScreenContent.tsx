import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';

import { supabase } from '@/src/lib/supabase';
import { useAppState } from '@/src/state/AppStateContext';
import { Avatar } from '@/src/components/Avatar';
import { TribunalScreenHeader } from '@/src/components/TribunalScreenHeader';
import { useTribunalRound } from '@/src/state/useTribunalRound';
import { MIN_VOTES_FOR_TITLE } from '@/src/lib/history';
import type { Posicao } from '@/src/state/ProfileContext';
import { colors, radii, spacing } from '@/src/theme/colors';
import { fontSizes, typography } from '@/src/theme/typography';
import { usePullRefresh } from '@/src/components/usePullRefresh';

const POSICAO_LABEL: Record<Posicao, string> = {
  goleiro: 'Goleiro',
  zagueiro: 'Zagueiro',
  lateral: 'Lateral',
  meia: 'Meia',
  atacante: 'Atacante',
  gandula: 'Gandula',
  outro: '',
};

/** Votes are 1-5 stars; the Resumo ranks by "nota" on a 0-10 scale (avgStars
 *  × 2) — that's the whole scoring model here, distinct from the Tribunal
 *  score (vitória/empate/gols) that Vencedores do Dia owns instead. */
function toNota(avgStars: number): number {
  return avgStars * 2;
}

/** Landing screen for a round clicked from Histórico — replaces the old
 *  filterable modal. Ranked by nota (0-10, star-vote average × 2) — the
 *  win/draw/loss points system lives in Vencedores do Dia instead, a
 *  separate signal (score standings vs. how well-rated someone was).
 *  Quick nav (via TribunalScreenHeader's hamburger, historyId set) reaches
 *  Votação/Partidas/Vencedores/Notas recebidas for this same round. */
export default function MercadoResumoScreenContent() {
  const pullRefresh = usePullRefresh();
  const { historyId } = useLocalSearchParams<{ historyId?: string }>();
  const { redirect, data } = useTribunalRound(historyId);
  const { state } = useAppState();
  const [posicaoByMemberId, setPosicaoByMemberId] = useState<Record<string, Posicao | null>>({});

  const entryId = data?.entry.id;

  useEffect(() => {
    if (!data) return;
    const memberIds = data.entry.participants.map((p) => p.memberId).filter(Boolean);
    const userIdByMemberId = new Map(
      state.members.filter((m) => memberIds.includes(m.id) && m.userId).map((m) => [m.id, m.userId!])
    );
    if (userIdByMemberId.size === 0) return;
    let cancelled = false;
    supabase
      .from('profiles')
      .select('id, posicao')
      .in('id', [...userIdByMemberId.values()])
      .then(({ data: rows }) => {
        if (cancelled) return;
        const posicaoByUserId = new Map((rows ?? []).map((r) => [r.id, r.posicao as Posicao | null]));
        const byMember: Record<string, Posicao | null> = {};
        for (const [memberId, userId] of userIdByMemberId) {
          byMember[memberId] = posicaoByUserId.get(userId) ?? null;
        }
        setPosicaoByMemberId(byMember);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entryId]);

  if (redirect) return redirect;
  if (!data) return null;
  const { entry, activePelada, activeEvent, canManage, averages, titles } = data;

  const photoByMemberId = new Map(
    state.members.filter((m) => m.peladaId === activePelada.id && m.fotoUrl).map((m) => [m.id, m.fotoUrl!])
  );
  const avgByMember = new Map(averages.map((a) => [a.rateeMemberId, a]));

  const ranked = [...entry.participants].sort((a, b) => {
    const avgA = avgByMember.get(a.memberId)?.avgStars ?? -1;
    const avgB = avgByMember.get(b.memberId)?.avgStars ?? -1;
    if (avgB !== avgA) return avgB - avgA;
    return a.name.localeCompare(b.name);
  });

  return (
    <SafeAreaView style={styles.container}>
      <TribunalScreenHeader
        title="Resumo da pelada"
        subtitle={activePelada.name}
        peladaId={activePelada.id}
        canManage={canManage}
        activeEvent={activeEvent}
        historyId={historyId}
        roundNavKey="resumo"
      />
      <ScrollView refreshControl={pullRefresh} contentContainerStyle={styles.scroll}>
        <View style={styles.hero}>
          <View style={styles.heroIcon}><Image source={require('../../assets/round-nav/resumo.webp')} contentFit="contain" style={styles.heroImage} /></View>
          <View style={{ flex: 1 }}>
            <Text style={styles.heroKicker}>NOTAS DA RODADA</Text>
            <Text style={styles.heroTitle}>Como a galera foi avaliada</Text>
            <Text style={styles.heroText}>
              {data.closed
                ? 'A nota vai de 0 a 10 e só aparece com votos suficientes.'
                : 'As notas saem quando a votação fechar — até lá ninguém vê parcial de ninguém.'}
            </Text>
          </View>
        </View>
        <View style={styles.listHeader}>
          <Text style={styles.sectionLabel}>RANKING DE AVALIAÇÕES</Text>
          <Text style={styles.sectionCount}>{ranked.length} jogadores</Text>
        </View>
        <View style={styles.list}>
          {ranked.map((p, index) => {
            const posicao = posicaoByMemberId[p.memberId];
            const avg = avgByMember.get(p.memberId);
            const hasNota = !!avg && avg.voteCount >= MIN_VOTES_FOR_TITLE;
            const isMelhorVotado = titles.melhorVotado?.memberId === p.memberId;
            // memberId can be '' for a removed member — the stat row survives
            // via SET NULL on delete, but loses its member link. Two removed
            // members in the same round would otherwise collide on key="".
            return (
              <View key={p.memberId || `${p.name}-${index}`} style={[styles.row, isMelhorVotado && styles.rowHighlight]}>
                <View style={[styles.rank, index === 0 && styles.rankFirst]}><Text style={[styles.rankText, index === 0 && styles.rankTextFirst]}>{index + 1}</Text></View>
                <Avatar name={p.name} size={40} uri={photoByMemberId.get(p.memberId)} />
                <View style={styles.rowCopy}>
                  <View style={styles.rowNameLine}>
                    <Text style={styles.rowName} numberOfLines={1}>
                      {p.name}
                    </Text>
                    {isMelhorVotado && <Ionicons name="star" size={13} color={colors.gold} />}
                  </View>
                  {posicao && POSICAO_LABEL[posicao] ? (
                    <Text style={styles.rowPosicao}>{POSICAO_LABEL[posicao]}</Text>
                  ) : null}
                </View>
                <View style={styles.notaBlock}>
                  <Text style={styles.notaLabel}>NOTA</Text>
                  <Text style={styles.notaValue}>{hasNota ? toNota(avg!.avgStars).toFixed(2).replace('.', ',') : '—'}</Text>
                  {hasNota && <Text style={styles.voteCount}>{avg!.voteCount} votos</Text>}
                </View>
              </View>
            );
          })}
          {ranked.length === 0 && <Text style={styles.hint}>Ninguém jogou essa rodada.</Text>}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: spacing.lg },
  scroll: { paddingBottom: spacing.xl, gap: spacing.sm },
  hint: { color: colors.textSecondary, fontSize: fontSizes.label, textAlign: 'center', padding: spacing.md },
  hero: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: colors.surfaceRaised, borderRadius: radii.lg, borderWidth: 1, borderColor: `${colors.gold}65`, padding: spacing.md },
  heroIcon: { width: 56, height: 56, alignItems: 'center', justifyContent: 'center' },
  heroImage: { width: 56, height: 56 },
  heroKicker: { color: colors.gold, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 1 },
  heroTitle: { color: colors.textPrimary, fontSize: 17, fontWeight: '900', marginTop: 2 },
  heroText: { color: colors.textSecondary, fontSize: 12, lineHeight: 17, marginTop: 2 },
  listHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.sm,
  },
  sectionLabel: { color: colors.textMuted, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 0.8 },
  sectionCount: { color: colors.textSecondary, fontSize: fontSizes.caption, fontWeight: '700' },
  list: { gap: 8 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    backgroundColor: colors.surfaceRaised,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  rowHighlight: { borderColor: colors.gold, backgroundColor: `${colors.gold}14` },
  rank: { width: 22, height: 22, borderRadius: 11, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' },
  rankFirst: { backgroundColor: colors.gold },
  rankText: { color: colors.textMuted, fontSize: fontSizes.caption, fontWeight: '900' },
  rankTextFirst: { color: colors.bg },
  rowCopy: { flex: 1, minWidth: 0, gap: 1 },
  rowNameLine: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  rowName: { fontSize: fontSizes.body, fontWeight: '700', color: colors.textPrimary },
  rowPosicao: { fontSize: 12, color: colors.primary, fontWeight: '700' },
  notaBlock: { alignItems: 'flex-end', minWidth: 42 },
  notaLabel: { color: colors.textMuted, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 0.5 },
  notaValue: { fontSize: 21, lineHeight: 23, fontWeight: '900', color: colors.gold, fontFamily: typography.displayBold },
  voteCount: { color: colors.textMuted, fontSize: fontSizes.caption, fontWeight: '700' },
});
