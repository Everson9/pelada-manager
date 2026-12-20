import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions, type NativeSyntheticEvent, type NativeScrollEvent } from 'react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Redirect, router, useFocusEffect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';

import { useAuth } from '@/src/state/AuthContext';
import { useAppState } from '@/src/state/AppStateContext';
import { IconButton } from '@/src/components/IconButton';
import { PaywallCard } from '@/src/components/PaywallCard';
import { unlocksFor } from '@/src/components/pro/proCatalog';
import { Avatar } from '@/src/components/Avatar';
import { MemberProfileModal } from '@/src/components/MemberProfileModal';
import { RankingPodium } from '@/src/components/ranking/RankingPodium';
import { BottomSheetModal } from '@/src/components/BottomSheetModal';
import { SeasonRetrospective } from '@/src/components/season/SeasonRetrospective';
import { fetchRanking, todayISO, useSeasons, type RankedPlayer } from '@/src/state/seasons';
import {
  PERIOD_OPTIONS,
  currentSeason,
  formatPeriod,
  futureSeasons,
  isoToBR,
  pastSeasons,
  periodCutRange,
  plural,
  type PeriodCut,
  type Season,
} from '@/src/lib/seasonCalendar';
import { colors, gradients, radii, spacing } from '@/src/theme/colors';
import { usePullRefresh } from '@/src/components/usePullRefresh';
import { fontSizes } from '@/src/theme/typography';

const STAT_LEGEND: { key: keyof RankedPlayer; singular: string; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { key: 'gols', singular: 'gol', label: 'gols', icon: 'football-outline' },
  { key: 'assistencias', singular: 'assistência', label: 'assistências', icon: 'send-outline' },
  { key: 'desarmes', singular: 'desarme', label: 'desarmes', icon: 'shield-outline' },
  { key: 'defesasDificeis', singular: 'defesa difícil', label: 'defesas difíceis', icon: 'hand-left-outline' },
  { key: 'defesas', singular: 'defesa', label: 'defesas', icon: 'hand-right-outline' },
  { key: 'dribles', singular: 'drible', label: 'dribles', icon: 'flash-outline' },
  { key: 'faltas', singular: 'falta', label: 'faltas', icon: 'warning-outline' },
];

// Faltas fica fora de propósito — é estatística ruim, não faz sentido
// destacar "líder em faltas". O resto (vitórias, jogos) fica pra depois, se
// ele achar que vale a pena.
const LEADER_SPECS: { key: keyof RankedPlayer; eyebrow: string; icon: keyof typeof Ionicons.glyphMap; singular: string; pluralWord: string }[] = [
  { key: 'gols', eyebrow: 'LÍDER EM GOLS', icon: 'trophy', singular: 'gol', pluralWord: 'gols' },
  { key: 'assistencias', eyebrow: 'LÍDER EM ASSISTÊNCIAS', icon: 'send', singular: 'assistência', pluralWord: 'assistências' },
  { key: 'desarmes', eyebrow: 'LÍDER EM DESARMES', icon: 'shield', singular: 'desarme', pluralWord: 'desarmes' },
  { key: 'dribles', eyebrow: 'LÍDER EM DRIBLES', icon: 'flash', singular: 'drible', pluralWord: 'dribles' },
];

interface LeaderCard {
  key: string;
  eyebrow: string;
  icon: keyof typeof Ionicons.glyphMap;
  player: RankedPlayer;
  value: number;
  singular: string;
  pluralWord: string;
}

/** Um card por estatística, só pra quem de fato lidera nela (>0). O RPC já
 *  garante que todo jogador na lista tem ao menos um desses quatro números
 *  positivo, então sempre sobra pelo menos 1 card.
 *
 *  "Líder em defesas" não é mais só defesa difícil — soma defesa normal +
 *  difícil (sem peso, diferente do Paredão do resumo pós-rodada, que dá
 *  2x pra difícil) e quem tiver mais no total lidera. Pedido do dono
 *  (2026-08-17): no Ranking/temporada o número é bruto, o apelido e o peso
 *  ficam só na tela de resumo da rodada. */
function buildLeaderCards(players: RankedPlayer[]): LeaderCard[] {
  const cards: LeaderCard[] = [];
  const topDefesas = [...players].sort(
    (a, b) => b.defesas + b.defesasDificeis - (a.defesas + a.defesasDificeis)
  )[0];
  const defesasTotal = topDefesas ? topDefesas.defesas + topDefesas.defesasDificeis : 0;
  if (topDefesas && defesasTotal > 0) {
    cards.push({
      key: 'defesas',
      eyebrow: 'LÍDER EM DEFESAS',
      icon: 'hand-left',
      player: topDefesas,
      value: defesasTotal,
      singular: 'defesa',
      pluralWord: 'defesas',
    });
  }
  for (const spec of LEADER_SPECS) {
    const top = [...players].sort((a, b) => (b[spec.key] as number) - (a[spec.key] as number))[0];
    const value = top ? (top[spec.key] as number) : 0;
    if (!top || value <= 0) continue;
    cards.push({ key: spec.key, eyebrow: spec.eyebrow, icon: spec.icon, player: top, value, singular: spec.singular, pluralWord: spec.pluralWord });
  }
  return cards;
}

// Fatia do próximo card espiando na borda + setas: sem isso ninguém adivinha
// que dá pra arrastar, principalmente na web (sem o hábito de swipe do
// celular). `onMomentumScrollEnd` sozinho também não é confiável na web — às
// vezes nem dispara — então o ponto ativo segue o `onScroll` contínuo.
const CAROUSEL_PEEK = 28;
const CAROUSEL_GAP = spacing.sm;

function LeaderCarousel({ cards }: { cards: LeaderCard[] }) {
  const { width } = useWindowDimensions();
  const hasMultiple = cards.length > 1;
  const cardWidth = width - spacing.lg * 2 - (hasMultiple ? CAROUSEL_PEEK : 0);
  const snapInterval = cardWidth + CAROUSEL_GAP;
  const [index, setIndex] = useState(0);
  const scrollRef = useRef<ScrollView>(null);

  function onScroll(e: NativeSyntheticEvent<NativeScrollEvent>) {
    const raw = Math.round(e.nativeEvent.contentOffset.x / snapInterval);
    const clamped = Math.max(0, Math.min(cards.length - 1, raw));
    setIndex((current) => (current === clamped ? current : clamped));
  }

  function goTo(i: number) {
    const clamped = Math.max(0, Math.min(cards.length - 1, i));
    scrollRef.current?.scrollTo({ x: clamped * snapInterval, animated: true });
    setIndex(clamped);
  }

  if (cards.length === 0) return null;

  return (
    <View>
      <View style={styles.carouselWrap}>
        <ScrollView
          ref={scrollRef}
          horizontal
          showsHorizontalScrollIndicator={false}
          snapToInterval={hasMultiple ? snapInterval : undefined}
          decelerationRate="fast"
          onScroll={onScroll}
          scrollEventThrottle={16}
          scrollEnabled={hasMultiple}
          contentContainerStyle={hasMultiple ? { gap: CAROUSEL_GAP, paddingRight: CAROUSEL_PEEK } : undefined}
        >
          {cards.map((card) => (
            <LinearGradient key={card.key} colors={gradients.hero} style={[styles.hero, { width: cardWidth }]}>
              <View style={styles.heroTopline}>
                <View style={styles.heroIcon}>
                  <Ionicons name={card.icon} size={22} color={colors.gold} />
                </View>
                <Text style={styles.heroLabel}>{card.eyebrow}</Text>
              </View>
              <Text style={styles.heroName} numberOfLines={1}>
                {card.player.name}
              </Text>
              <Text style={styles.heroStat}>
                {card.value}
                <Text style={styles.heroStatLabel}>
                  {' '}
                  {card.value === 1 ? card.singular : card.pluralWord} em {plural(card.player.rodadas, 'rodada', 'rodadas')}
                </Text>
              </Text>
            </LinearGradient>
          ))}
        </ScrollView>
        {hasMultiple && (
          <>
            <Pressable accessibilityRole="button" accessibilityLabel="Destaque anterior"
              style={[styles.carouselArrow, styles.carouselArrowLeft, index === 0 && styles.carouselArrowHidden]}
              onPress={() => goTo(index - 1)}
              disabled={index === 0}
              pointerEvents={index === 0 ? 'none' : 'auto'}
              hitSlop={8}
            >
              <Ionicons name="chevron-back" size={18} color={colors.textPrimary} />
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Próximo destaque"
              style={[styles.carouselArrow, styles.carouselArrowRight, index === cards.length - 1 && styles.carouselArrowHidden]}
              onPress={() => goTo(index + 1)}
              disabled={index === cards.length - 1}
              pointerEvents={index === cards.length - 1 ? 'none' : 'auto'}
              hitSlop={8}
            >
              <Ionicons name="chevron-forward" size={18} color={colors.textPrimary} />
            </Pressable>
          </>
        )}
      </View>
      {hasMultiple && (
        <View style={styles.dotsRow}>
          {cards.map((card, i) => (
            <Pressable accessibilityRole="button" key={card.key} onPress={() => goTo(i)} hitSlop={8}>
              <View style={[styles.dot, i === index && styles.dotActive]} />
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
}

export default function RankingScreenContent() {
  const pullRefresh = usePullRefresh();
  const { session, loaded: authLoaded } = useAuth();
  const { state, activePelada, roleFor, isPeladaPro, loaded: stateLoaded } = useAppState();
  const activePeladaId = activePelada?.id ?? null;
  const { seasons, loading: seasonsLoading, refresh: refreshSeasons } = useSeasons(activePeladaId);

  const today = todayISO();
  const current = useMemo(() => currentSeason(seasons, today), [seasons, today]);
  const past = useMemo(() => pastSeasons(seasons, today), [seasons, today]);
  const future = useMemo(() => futureSeasons(seasons, today), [seasons, today]);

  const [selectedSeasonId, setSelectedSeasonId] = useState<string | null>(null);
  const [periodCut, setPeriodCut] = useState<PeriodCut>('all');
  const [seasonSheetOpen, setSeasonSheetOpen] = useState(false);
  const [periodSheetOpen, setPeriodSheetOpen] = useState(false);
  const [players, setPlayers] = useState<RankedPlayer[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [profileMemberId, setProfileMemberId] = useState<string | null>(null);

  // Ao carregar o calendário (ou trocar de pelada), a temporada corrente vira
  // a seleção — só uma vez, pra não empurrar o usuário de volta pra ela toda
  // vez que o calendário é revalidado em segundo plano.
  useEffect(() => {
    if (seasonsLoading) return;
    setSelectedSeasonId((prev) => (prev && seasons.some((s) => s.id === prev) ? prev : current?.id ?? null));
  }, [seasonsLoading, current?.id, seasons]);

  const selectedSeason: Season | null = seasons.find((s) => s.id === selectedSeasonId) ?? null;

  function selectSeason(season: Season) {
    setSelectedSeasonId(season.id);
    setPeriodCut('all');
    setSeasonSheetOpen(false);
  }

  const load = useCallback(async () => {
    if (!activePeladaId || !selectedSeason) return;
    setLoading(true);
    const range = periodCutRange(selectedSeason, periodCut, today);
    const result = await fetchRanking(activePeladaId, { seasonId: selectedSeason.id, ...range });
    setPlayers(result.players);
    setError(result.error);
    setLoading(false);
  }, [activePeladaId, selectedSeason, periodCut, today]);

  useEffect(() => {
    void load();
  }, [load]);

  // A rodada pode ter sido finalizada em outro dispositivo enquanto esta tela
  // ficou em segundo plano; o ranking vem do servidor, então basta reconsultar.
  useFocusEffect(
    useCallback(() => {
      void refreshSeasons();
    }, [refreshSeasons])
  );

  if (authLoaded && !session) return <Redirect href="/login" />;
  if (!stateLoaded) return null;
  if (!activePelada) return <Redirect href="/peladas" />;

  const isPro = isPeladaPro(activePelada.id);
  const peladaMembers = state.members.filter((member) => member.peladaId === activePelada.id);
  const fotoById = new Map(peladaMembers.map((member) => [member.id, member.fotoUrl]));
  const profileMember = peladaMembers.find((member) => member.id === profileMemberId) ?? null;
  const leaderCards = buildLeaderCards(players);
  const periodLabel = PERIOD_OPTIONS.find((option) => option.key === periodCut)?.label ?? 'Temporada inteira';

  function scopeSubtitle(): string {
    if (!selectedSeason) return activePelada!.name;
    const base = selectedSeason.id === current?.id ? `Temporada corrente · ${selectedSeason.name}` : selectedSeason.name;
    return periodCut === 'all' ? base : `${base} · ${periodLabel}`;
  }

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.headerRow}>
        <View style={styles.headerCopy}>
          <Text style={styles.kicker}>PLACAR DA TEMPORADA</Text>
          <Text accessibilityRole="header" style={styles.title}>Ranking</Text>
          <Text style={styles.subtitle} numberOfLines={1}>
            {scopeSubtitle()}
          </Text>
        </View>
        <IconButton name="arrow-back-outline" onPress={() => (router.canGoBack() ? router.back() : router.push('/roster'))} />
      </View>

      {!isPro ? (
        <PaywallCard scope="pelada" scopeId={activePelada.id} canPurchase={roleFor(activePelada.id) === 'dono'} unlocks={unlocksFor(['ranking'])} />
      ) : (
        <>
          <View style={styles.pickerRow}>
            <Pressable accessibilityRole="button" style={styles.pickerPill} onPress={() => setSeasonSheetOpen(true)}>
              <Ionicons name="calendar-outline" size={14} color={colors.primary} />
              <Text style={styles.pickerPillText} numberOfLines={1}>
                {selectedSeason ? selectedSeason.name : 'Escolher temporada'}
              </Text>
              <Ionicons name="chevron-down" size={14} color={colors.textMuted} />
            </Pressable>
            <Pressable accessibilityRole="button"
              style={[styles.pickerPill, !selectedSeason && styles.pickerPillDisabled]}
              onPress={() => selectedSeason && setPeriodSheetOpen(true)}
              disabled={!selectedSeason}
            >
              <Ionicons name="time-outline" size={14} color={selectedSeason ? colors.primary : colors.textMuted} />
              <Text style={[styles.pickerPillText, !selectedSeason && styles.pickerPillTextDisabled]} numberOfLines={1}>
                {periodLabel}
              </Text>
              <Ionicons name="chevron-down" size={14} color={colors.textMuted} />
            </Pressable>
          </View>

          <ScrollView refreshControl={pullRefresh} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
            {!selectedSeason ? (
              <View style={styles.noticeCard}>
                <Ionicons name="calendar-outline" size={32} color={colors.textMuted} />
                <Text style={styles.noticeTitle}>
                  {seasons.length === 0 ? 'Nenhuma temporada configurada' : 'Nenhuma temporada em andamento'}
                </Text>
                <Text style={styles.noticeText}>
                  {seasons.length === 0
                    ? 'Dono e diretoria montam o calendário em Configurações da pelada → Temporada.'
                    : future[0]
                      ? `A próxima, "${future[0].name}", começa em ${isoToBR(future[0].startsOn)}. Até lá, escolha uma temporada acima para ver o ranking dela.`
                      : past[0]
                        ? `"${past[0].name}" foi a última encerrada. Escolha uma temporada acima para ver o ranking dela.`
                        : 'Escolha uma temporada acima para ver o ranking dela.'}
                </Text>
                {seasons.length > 0 && (
                  <Pressable accessibilityRole="button" style={styles.noticeButton} onPress={() => setSeasonSheetOpen(true)}>
                    <Ionicons name="calendar-outline" size={16} color={colors.primary} />
                    <Text style={styles.noticeButtonText}>Escolher temporada</Text>
                  </Pressable>
                )}
              </View>
            ) : (
              <>
                {periodCut === 'all' && selectedSeason.status === 'finished' && <SeasonRetrospective season={selectedSeason} />}

                {loading ? (
                  <View style={styles.centered}>
                    <ActivityIndicator size="large" color={colors.primary} />
                  </View>
                ) : error ? (
                  <View style={styles.noticeCard}>
                    <Ionicons name="cloud-offline-outline" size={32} color={colors.danger} />
                    <Text style={styles.noticeTitle}>Não deu pra carregar o ranking</Text>
                    <Text style={styles.noticeText}>{error}</Text>
                    <Pressable accessibilityRole="button" style={styles.noticeButton} onPress={() => void load()}>
                      <Ionicons name="refresh-outline" size={16} color={colors.primary} />
                      <Text style={styles.noticeButtonText}>Tentar de novo</Text>
                    </Pressable>
                  </View>
                ) : players.length === 0 ? (
                  <View style={styles.centered}>
                    <Ionicons name="trophy-outline" size={40} color={colors.textMuted} />
                    <Text style={styles.noticeText}>Ainda sem estatística registrada neste recorte.</Text>
                  </View>
                ) : (
                  <>
                    <LeaderCarousel cards={leaderCards} />

                    <RankingPodium players={players} fotoById={fotoById} onPlayerPress={setProfileMemberId} />

                    {players.length > 0 && (
                      <View style={styles.card}>
                        <View style={styles.listTitleRow}>
                          <Text style={styles.listTitle}>Classificação completa</Text>
                          <Text style={styles.listCount}>{players.length} jogadores</Text>
                        </View>
                        {players.map((player, index) => (
                          <View key={player.memberId} style={styles.rankRow}>
                            <Text style={styles.rankPosition}>{index + 1}</Text>
                            <Avatar name={player.name} size={42} uri={fotoById.get(player.memberId)} />
                            <View style={styles.playerInfo}>
                              <Text style={styles.playerName} numberOfLines={1}>
                                {player.name}
                              </Text>
                              <Text style={styles.playerHighlight}>
                                {plural(player.gols, 'gol', 'gols')} em {plural(player.rodadas, 'rodada', 'rodadas')}
                              </Text>
                            </View>
                            <View style={styles.playerMetrics}>
                              {STAT_LEGEND.map((stat) => (
                                <View key={stat.key} style={styles.playerMetric}>
                                  <Ionicons name={stat.icon} size={12} color={colors.textSecondary} />
                                  <Text style={styles.playerMetricText}>
                                    {plural(player[stat.key] as number, stat.singular, stat.label)}
                                  </Text>
                                </View>
                              ))}
                            </View>
                          </View>
                        ))}
                      </View>
                    )}
                  </>
                )}
              </>
            )}
          </ScrollView>

          <BottomSheetModal visible={seasonSheetOpen} title="Temporada" onClose={() => setSeasonSheetOpen(false)}>
            {current && (
              <SeasonSheetRow
                label="CORRENTE"
                season={current}
                selected={current.id === selectedSeasonId}
                onPress={() => selectSeason(current)}
              />
            )}
            {future.length > 0 && (
              <>
                <Text style={styles.sheetGroupLabel}>PRÓXIMAS</Text>
                {future.map((season) => (
                  <SeasonSheetRow key={season.id} season={season} selected={season.id === selectedSeasonId} onPress={() => selectSeason(season)} />
                ))}
              </>
            )}
            {past.length > 0 && (
              <>
                <Text style={styles.sheetGroupLabel}>ANTERIORES</Text>
                {past.map((season) => (
                  <SeasonSheetRow key={season.id} season={season} selected={season.id === selectedSeasonId} onPress={() => selectSeason(season)} />
                ))}
              </>
            )}
            {!current && past.length === 0 && future.length === 0 && (
              <Text style={styles.sheetEmptyText}>Nenhuma temporada cadastrada ainda.</Text>
            )}
          </BottomSheetModal>

          <BottomSheetModal visible={periodSheetOpen} title="Período" onClose={() => setPeriodSheetOpen(false)}>
            {PERIOD_OPTIONS.map((option) => (
              <Pressable accessibilityRole="button"
                key={option.key}
                style={styles.sheetRow}
                onPress={() => {
                  setPeriodCut(option.key);
                  setPeriodSheetOpen(false);
                }}
              >
                <Text style={styles.sheetRowText}>{option.label}</Text>
                {option.key === periodCut && <Ionicons name="checkmark" size={18} color={colors.primary} />}
              </Pressable>
            ))}
          </BottomSheetModal>
          <MemberProfileModal visible={!!profileMember} member={profileMember} role={null} onClose={() => setProfileMemberId(null)} />
        </>
      )}
    </SafeAreaView>
  );
}

function SeasonSheetRow({
  season,
  label,
  selected,
  onPress,
}: {
  season: Season;
  label?: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable accessibilityRole="button" style={styles.sheetRow} onPress={onPress}>
      <View style={{ flex: 1, minWidth: 0 }}>
        {!!label && <Text style={styles.sheetGroupLabel}>{label}</Text>}
        <Text style={styles.sheetRowText} numberOfLines={1}>
          {season.name}
        </Text>
        <Text style={styles.sheetRowSubtext}>{formatPeriod(season.startsOn, season.endsOn)}</Text>
      </View>
      {selected && <Ionicons name="checkmark" size={18} color={colors.primary} />}
    </Pressable>
  );
}


const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: spacing.lg },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingTop: spacing.md, paddingBottom: spacing.sm },
  headerCopy: { flex: 1, gap: 1, minWidth: 0 },
  kicker: { color: colors.primary, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 1.4 },
  title: { fontSize: 30, fontWeight: '900', color: colors.textPrimary, letterSpacing: -0.5 },
  subtitle: { fontSize: fontSizes.label, color: colors.textSecondary },
  pickerRow: { flexDirection: 'row', gap: spacing.sm, paddingBottom: spacing.sm },
  pickerPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.pill,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  pickerPillDisabled: { opacity: 0.5 },
  pickerPillText: { flex: 1, minWidth: 0, color: colors.textPrimary, fontSize: 12, fontWeight: '800' },
  pickerPillTextDisabled: { color: colors.textMuted },
  content: { paddingBottom: spacing.xl, gap: spacing.md },
  hero: {
    borderRadius: radii.lg,
    padding: spacing.lg,
    minHeight: 146,
    justifyContent: 'space-between',
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  heroTopline: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  heroIcon: {
    width: 38,
    height: 38,
    borderRadius: radii.pill,
    backgroundColor: colors.goldMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroLabel: { color: colors.gold, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 1.1 },
  heroName: { color: colors.textPrimary, fontSize: 23, fontWeight: '900', marginTop: spacing.sm },
  heroStat: { color: colors.primary, fontSize: fontSizes.display, fontWeight: '900', lineHeight: 38 },
  heroStatLabel: { color: colors.textSecondary, fontSize: fontSizes.label, fontWeight: '700' },
  carouselWrap: { position: 'relative' },
  carouselArrow: {
    position: 'absolute',
    top: '50%',
    marginTop: -18,
    width: 36,
    height: 36,
    borderRadius: radii.pill,
    backgroundColor: colors.overlay,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  carouselArrowLeft: { left: 6 },
  carouselArrowRight: { right: 6 + CAROUSEL_PEEK },
  carouselArrowHidden: { opacity: 0 },
  dotsRow: { flexDirection: 'row', justifyContent: 'center', gap: 6, marginTop: spacing.sm },
  dot: { width: 6, height: 6, borderRadius: radii.pill, backgroundColor: colors.border },
  dotActive: { backgroundColor: colors.primary, width: 18 },
  centered: { alignItems: 'center', gap: spacing.sm, paddingTop: spacing.xl * 2 },
  noticeCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    alignItems: 'center',
    gap: spacing.sm,
  },
  noticeTitle: { color: colors.textPrimary, fontSize: 16, fontWeight: '900', textAlign: 'center' },
  noticeText: { color: colors.textSecondary, fontSize: fontSizes.label, lineHeight: 19, textAlign: 'center' },
  noticeButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginTop: spacing.xs,
    backgroundColor: colors.primaryMuted,
    borderWidth: 1,
    borderColor: colors.primary,
    borderRadius: radii.pill,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  noticeButtonText: { color: colors.primary, fontSize: fontSizes.label, fontWeight: '800' },
  card: { backgroundColor: colors.surface, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.md },
  listTitleRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.md },
  listTitle: { color: colors.textPrimary, fontSize: 16, fontWeight: '900' },
  listCount: {
    color: colors.primary,
    fontSize: fontSizes.caption,
    fontWeight: '800',
    backgroundColor: colors.primaryMuted,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radii.pill,
  },
  rankRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    paddingVertical: spacing.md,
    gap: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  rankPosition: { width: 26, fontSize: fontSizes.heading, fontWeight: '900', color: colors.primary },
  playerInfo: { flex: 1, minWidth: 120 },
  playerName: { color: colors.textPrimary, fontSize: 16, fontWeight: '900' },
  playerHighlight: { color: colors.gold, fontSize: 12, fontWeight: '800', marginTop: 2 },
  playerMetrics: { width: '100%', flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingLeft: 34 },
  playerMetric: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.surfaceRaised,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: radii.pill,
  },
  playerMetricText: { color: colors.textSecondary, fontSize: fontSizes.caption, fontWeight: '700' },
  sheetGroupLabel: { color: colors.textMuted, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 1.2, marginTop: spacing.sm },
  sheetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  sheetRowText: { color: colors.textPrimary, fontSize: 14, fontWeight: '800' },
  sheetRowSubtext: { color: colors.textSecondary, fontSize: 12, marginTop: 2 },
  sheetEmptyText: { color: colors.textSecondary, fontSize: fontSizes.label, paddingVertical: spacing.lg, textAlign: 'center' },
});
