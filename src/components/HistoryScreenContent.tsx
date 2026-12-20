import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Redirect, router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';

import { useAuth } from '@/src/state/AuthContext';
import { useAppState } from '@/src/state/AppStateContext';
import { confirmAction } from '@/src/lib/confirm';
import { IconButton } from '@/src/components/IconButton';
import { Avatar } from '@/src/components/Avatar';
import { computeStatTitles, computeTitles } from '@/src/lib/history';
import { colors, radii, spacing } from '@/src/theme/colors';
import type { HistoryEntry, VoteAverage, VetoCount } from '@/src/state/types';
import { usePullRefresh } from '@/src/components/usePullRefresh';
import { fontSizes } from '@/src/theme/typography';

function formatDuration(startedAt: string | null, finishedAt: string): string {
  if (!startedAt) return '—';
  const ms = new Date(finishedAt).getTime() - new Date(startedAt).getTime();
  if (!Number.isFinite(ms) || ms <= 0) return '—';
  const minutes = Math.round(ms / 60000);
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return hours > 0 ? `${hours}h${rest.toString().padStart(2, '0')}` : `${minutes}min`;
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('pt-BR');
}

/** Small avatar+badge preview of the round's standout players — the "map of
 *  icons/photos of the day's best players" the round card teases before you
 *  tap in for the round's full Resumo (Tribunal da Pelada score list). */
function RoundDestaques({
  entry,
  averages,
  vetoCounts,
  photoByMemberId,
}: {
  entry: HistoryEntry;
  averages: VoteAverage[];
  vetoCounts: VetoCount[];
  photoByMemberId: Map<string, string>;
}) {
  // Os dois lados da rodada, com o rótulo dizendo de qual deles cada um veio:
  // "Votação" é a nota da galera, "Pontos" é o que foi marcado em campo. Antes
  // o primeiro selo dizia só "Nota" ao lado de Artilheiro e Garçom, e a linha
  // inteira parecia sair da mesma conta (07/09/2026).
  const { melhorVotado } = computeTitles(entry.participants, averages, vetoCounts);
  const stats = computeStatTitles(entry.participants);

  const items: { member: { memberId: string; name: string }; icon: keyof typeof Ionicons.glyphMap; color: string; label: string }[] = [];
  if (melhorVotado) items.push({ member: melhorVotado, icon: 'star', color: colors.gold, label: 'Votação' });
  if (stats.campeao) items.push({ member: stats.campeao.participant, icon: 'trophy', color: colors.gold, label: 'Pontos' });
  if (stats.artilheiro) items.push({ member: stats.artilheiro.participant, icon: 'football', color: colors.primary, label: 'Artilheiro' });
  if (stats.garcom) items.push({ member: stats.garcom.participant, icon: 'locate', color: colors.primary, label: 'Garçom' });

  if (items.length === 0) return null;

  return (
    <View style={styles.destaquesRow}>
      {items.map((item, i) => (
        <View key={item.label + i} style={styles.destaqueItem}>
          <View style={styles.destaqueAvatarWrap}>
            <Avatar name={item.member.name} size={36} uri={photoByMemberId.get(item.member.memberId)} />
            <View style={[styles.destaqueBadge, { backgroundColor: item.color }]}>
              <Ionicons name={item.icon} size={10} color={colors.bg} />
            </View>
          </View>
          <Text style={styles.destaqueName} numberOfLines={1}>{item.member.name}</Text>
          <Text style={styles.destaqueLabel}>{item.label}</Text>
        </View>
      ))}
    </View>
  );
}

function RoundCard({
  entry,
  featured,
  averages,
  vetoCounts,
  photoByMemberId,
  onPress,
}: {
  entry: HistoryEntry;
  featured: boolean;
  averages: VoteAverage[];
  vetoCounts: VetoCount[];
  photoByMemberId: Map<string, string>;
  onPress: () => void;
}) {
  return (
    <Pressable accessibilityRole="button" style={({ pressed }) => [styles.card, featured && styles.featuredCard, pressed && styles.cardPressed]} onPress={onPress}>
      <View style={styles.cardHeaderRow}>
        <View style={styles.dateBlock}>
          <View style={[styles.roundIcon, featured && styles.roundIconFeatured]}>
            <Ionicons name={featured ? 'football' : 'time-outline'} size={18} color={featured ? colors.bg : colors.primary} />
          </View>
          <View>
            {featured && <Text style={styles.latestLabel}>ÚLTIMA RODADA</Text>}
            <Text style={styles.cardDate}>{formatDate(entry.finishedAt)}</Text>
          </View>
        </View>
        <View style={styles.openPill}><Text style={styles.openPillText}>VER</Text><Ionicons name="chevron-forward" size={13} color={colors.primary} /></View>
      </View>
      <View style={styles.metricsRow}>
        <View style={styles.metric}><Ionicons name="football-outline" size={13} color={colors.primary} /><Text style={styles.metricValue}>{entry.matchesCount}</Text><Text style={styles.metricLabel}>PARTIDAS</Text></View>
        <View style={styles.metricDivider} />
        <View style={styles.metric}><Ionicons name="time-outline" size={13} color={colors.textSecondary} /><Text style={styles.metricValue}>{formatDuration(entry.startedAt, entry.finishedAt)}</Text><Text style={styles.metricLabel}>DURAÇÃO</Text></View>
        <View style={styles.metricDivider} />
        <View style={styles.metric}><Ionicons name="people-outline" size={13} color={colors.teamA} /><Text style={styles.metricValue}>{entry.participants.length}</Text><Text style={styles.metricLabel}>JOGADORES</Text></View>
      </View>
      <RoundDestaques entry={entry} averages={averages} vetoCounts={vetoCounts} photoByMemberId={photoByMemberId} />
    </Pressable>
  );
}

export default function HistoryScreenContent() {
  const pullRefresh = usePullRefresh();
  const { session, loaded: authLoaded } = useAuth();
  const { state, activePelada, loaded: stateLoaded, loadOlderHistory } = useAppState();
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  // Guarda de QUAL pelada o cálculo é. Um booleano travava na primeira e nunca
  // mais recalculava: trocando de pelada sem sair da tela, "carregar mais"
  // aparecia numa pelada de 3 rodadas e sumia numa de 60.
  const initializedPageRef = useRef<string | null>(null);

  const peladaHistoryCount = activePelada ? state.history.filter((h) => h.peladaId === activePelada.id).length : 0;

  useEffect(() => {
    if (!stateLoaded || !activePelada) return;
    if (initializedPageRef.current === activePelada.id) return;
    // The initial pull has exactly one page. A full page may have another one;
    // a shorter page is complete without an extra request.
    setHasMore(peladaHistoryCount >= 20);
    initializedPageRef.current = activePelada.id;
  }, [stateLoaded, peladaHistoryCount, activePelada]);

  if (authLoaded && !session) return <Redirect href="/login" />;
  // A hard reload/direct link starts with empty state — without waiting for
  // it, activePelada reads as "missing" for a moment and this bounced
  // straight to /peladas even when the pelada was actually there.
  if (!stateLoaded) return null;
  if (!activePelada) return <Redirect href="/peladas" />;

  const entries = state.history
    .filter((h) => h.peladaId === activePelada.id)
    .sort((a, b) => new Date(b.finishedAt).getTime() - new Date(a.finishedAt).getTime());
  // History participants don't carry a photo of their own (pelada_history_participants
  // only snapshots name/stats) — look it up from whoever's still an actual
  // member of the pelada, same account-level photo Member already gets.
  const photoByMemberId = new Map(
    state.members
      .filter((m) => m.peladaId === activePelada.id && m.fotoUrl)
      .map((m) => [m.id, m.fotoUrl!])
  );

  async function handleLoadMore() {
    if (loadingMore) return;
    setLoadingMore(true);
    const result = await loadOlderHistory();
    if (result === null) {
      // Fetch failed (offline/network) — keep the button so the user can
      // just tap it again, instead of it silently vanishing for good.
      confirmAction('Não deu', 'Não foi possível carregar mais rodadas. Tenta de novo.', 'OK', () => {});
    } else {
      setHasMore(result);
    }
    setLoadingMore(false);
  }

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text accessibilityRole="header" style={styles.title}>Histórico</Text>
          <Text style={styles.subtitle} numberOfLines={1}>
            {activePelada.name}
          </Text>
        </View>
        <IconButton name="arrow-back-outline" onPress={() => (router.canGoBack() ? router.back() : router.push('/roster'))} />
      </View>

      <ScrollView refreshControl={pullRefresh} contentContainerStyle={styles.scroll}>
        {entries.length === 0 ? (
          <View style={styles.emptyWrap}>
            <Ionicons name="time-outline" size={40} color={colors.textMuted} />
            <Text style={styles.emptyText}>
              Nenhuma pelada finalizada ainda. Quando a diretoria finalizar um dia de jogo, ele
              aparece aqui.
            </Text>
            {hasMore && (
              <Pressable accessibilityRole="button" style={styles.loadMoreButton} onPress={handleLoadMore} disabled={loadingMore}>
                {loadingMore ? <ActivityIndicator color={colors.bg} /> : <Text style={styles.loadMoreText}>CARREGAR RODADAS ANTERIORES</Text>}
              </Pressable>
            )}
          </View>
        ) : (
          <>
            <View style={styles.hero}>
              <View style={styles.heroIcon}><Image source={require('../../assets/round-nav/history-hero.webp')} contentFit="contain" style={styles.heroImage} /></View>
              <View style={{ flex: 1 }}>
                <Text style={styles.heroKicker}>SEUS DIAS DE JOGO</Text>
                {/* `entries` é só a página carregada (20 por vez). Anunciar
                    "N rodadas registradas" com o botão "Carregar mais" logo
                    abaixo dizia um número falso — uma pelada de 60 rodadas
                    exibia "20 registradas". Enquanto há mais, o texto diz
                    "carregadas". */}
                <Text style={styles.heroTitle}>
                  {entries.length} rodada{entries.length === 1 ? '' : 's'}{' '}
                  {hasMore
                    ? `carregada${entries.length === 1 ? '' : 's'}`
                    : `registrada${entries.length === 1 ? '' : 's'}`}
                </Text>
                <Text style={styles.heroText}>Abra uma rodada para ver placares, destaques, votação e notas.</Text>
              </View>
            </View>
            <Text style={styles.sectionLabel}>RODADAS FINALIZADAS</Text>
            {entries.map((entry, i) => (
              <RoundCard
                key={entry.id}
                entry={entry}
                featured={i === 0}
                averages={state.voteAverages.filter((v) => v.historyId === entry.id)}
                vetoCounts={state.vetoCounts.filter((v) => v.historyId === entry.id)}
                photoByMemberId={photoByMemberId}
                onPress={() => router.replace(`/mercado/resumo?historyId=${entry.id}` as never)}
              />
            ))}
            {hasMore && (
              <Pressable accessibilityRole="button" style={styles.loadMoreButton} onPress={handleLoadMore} disabled={loadingMore}>
                {loadingMore ? <ActivityIndicator color={colors.bg} /> : <Text style={styles.loadMoreText}>CARREGAR MAIS RODADAS</Text>}
              </Pressable>
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: spacing.lg },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 4,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
  },
  title: { fontSize: fontSizes.title, fontWeight: '900', color: colors.textPrimary },
  subtitle: { fontSize: fontSizes.label, color: colors.textSecondary },
  scroll: { paddingBottom: spacing.xl, gap: spacing.md },
  hero: { flexDirection: 'row', gap: spacing.md, padding: spacing.md, borderRadius: radii.lg, backgroundColor: colors.surfaceRaised, borderWidth: 1, borderColor: colors.border },
  heroIcon: { width: 58, height: 58, alignItems: 'center', justifyContent: 'center' },
  heroImage: { width: 58, height: 58 },
  heroKicker: { color: colors.primary, fontWeight: '900', fontSize: fontSizes.caption, letterSpacing: 1 },
  heroTitle: { color: colors.textPrimary, fontSize: 17, fontWeight: '900', marginTop: 2 },
  heroText: { color: colors.textSecondary, fontSize: 12, lineHeight: 17, marginTop: 3 },
  sectionLabel: { color: colors.textMuted, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 1, marginTop: spacing.xs },
  emptyWrap: { alignItems: 'center', gap: spacing.sm, paddingTop: spacing.xl * 2 },
  emptyText: {
    color: colors.textSecondary,
    fontSize: 14,
    textAlign: 'center',
    paddingHorizontal: spacing.lg,
  },
  loadMoreButton: { alignItems: 'center', justifyContent: 'center', minHeight: 44, borderRadius: radii.md, backgroundColor: colors.primary, paddingHorizontal: spacing.md },
  loadMoreText: { color: colors.bg, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 0.7 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    marginBottom: 0,
  },
  featuredCard: { borderColor: colors.primary, borderWidth: 1.5, backgroundColor: colors.surfaceRaised },
  cardPressed: { opacity: 0.82, transform: [{ scale: 0.99 }] },
  cardHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  dateBlock: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  roundIcon: { width: 38, height: 38, borderRadius: 19, backgroundColor: colors.primaryMuted, alignItems: 'center', justifyContent: 'center' },
  roundIconFeatured: { backgroundColor: colors.primary },
  latestLabel: { fontSize: fontSizes.caption, fontWeight: '900', color: colors.primary, letterSpacing: 1 },
  cardDate: { fontSize: 17, fontWeight: '900', color: colors.textPrimary, marginTop: 1 },
  openPill: { flexDirection: 'row', alignItems: 'center', gap: 1, borderRadius: radii.pill, paddingHorizontal: 8, paddingVertical: 5, backgroundColor: colors.primaryMuted },
  openPillText: { color: colors.primary, fontSize: fontSizes.caption, fontWeight: '900' },
  metricsRow: { flexDirection: 'row', alignItems: 'center', marginTop: spacing.md, paddingVertical: 10, backgroundColor: colors.bg, borderRadius: radii.md },
  metric: { flex: 1, alignItems: 'center', gap: 2 },
  metricDivider: { height: 28, width: 1, backgroundColor: colors.border },
  metricValue: { color: colors.textPrimary, fontSize: fontSizes.label, fontWeight: '900' },
  metricLabel: { color: colors.textMuted, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 0.45 },
  destaquesRow: { flexDirection: 'row', gap: spacing.md, marginTop: spacing.md },
  destaqueItem: { alignItems: 'center', width: 60 },
  destaqueAvatarWrap: { position: 'relative' },
  destaqueBadge: {
    position: 'absolute',
    bottom: -2,
    right: -2,
    width: 16,
    height: 16,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: colors.surface,
  },
  destaqueName: { color: colors.textPrimary, fontSize: fontSizes.caption, fontWeight: '700', marginTop: 4, textAlign: 'center' },
  destaqueLabel: { color: colors.textMuted, fontSize: fontSizes.overline, fontWeight: '700', textTransform: 'uppercase' },
});
