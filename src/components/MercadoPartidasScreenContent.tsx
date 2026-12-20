import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';

import { useAppState } from '@/src/state/AppStateContext';
import { Avatar } from '@/src/components/Avatar';
import { TribunalScreenHeader } from '@/src/components/TribunalScreenHeader';
import { useTribunalRound } from '@/src/state/useTribunalRound';
import { colors, radii, spacing } from '@/src/theme/colors';
import { insetBarraInferior } from '@/src/theme/insets';
import { fontSizes, typography } from '@/src/theme/typography';
import { usePullRefresh } from '@/src/components/usePullRefresh';

function formatMatchDuration(seconds?: number): string {
  if (seconds == null) return 'Duração não registrada';
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return remainder > 0 ? `${minutes}min ${remainder}s` : `${minutes} min`;
}

function formatMoment(seconds?: number): string {
  if (seconds == null) return '—';
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${(seconds % 60).toString().padStart(2, '0')}`;
}

function momentAppearance(type: 'gol' | 'assistencia' | 'falta' | 'desarme' | 'defesa_dificil' | 'defesa' | 'drible' | 'substituicao') {
  if (type === 'gol') return { icon: 'football' as const, label: 'Gol', color: colors.primary };
  if (type === 'assistencia') return { icon: 'locate-outline' as const, label: 'Assistência', color: colors.primary };
  if (type === 'desarme') return { icon: 'shield-outline' as const, label: 'Desarme', color: colors.primary };
  if (type === 'defesa_dificil') return { icon: 'hand-left-outline' as const, label: 'Defesa difícil', color: colors.primary };
  if (type === 'defesa') return { icon: 'hand-right-outline' as const, label: 'Defesa', color: colors.primary };
  if (type === 'drible') return { icon: 'flash-outline' as const, label: 'Drible', color: colors.primary };
  if (type === 'substituicao') return { icon: 'swap-horizontal-outline' as const, label: 'Substituição', color: colors.textSecondary };
  return { icon: 'square' as const, label: 'Falta', color: colors.warning };
}

type MatchForStandings = {
  goalsA?: number;
  goalsB?: number;
  winnerTeamId: 'A' | 'B' | null;
  teamARoster?: string[];
  teamBRoster?: string[];
};

interface TeamFormation {
  label: string;
  memberIds: string[];
  wins: number;
  draws: number;
  losses: number;
  goalsFor: number;
  goalsAgainst: number;
  points: number;
}

/** Groups matches by the actual roster that played each side, not just the
 *  "A"/"B" slot label — a team that keeps winning stays the same "Time N"
 *  across several matches, while the challenger side becomes a new "Time N"
 *  every time it's a different set of players. Only works for matches
 *  recorded after teamARoster/teamBRoster started being saved — rosterless
 *  (older) matches return null so the caller can fall back to the simpler
 *  side-only view. */
function computeTeamFormations(matches: MatchForStandings[]): TeamFormation[] | null {
  if (matches.length === 0 || !matches[0].teamARoster) return null;
  const bySignature = new Map<string, TeamFormation>();
  let nextNumber = 1;

  const getOrCreate = (roster: string[] | undefined) => {
    if (!roster || roster.length === 0) return null;
    const signature = [...roster].sort().join(',');
    let formation = bySignature.get(signature);
    if (!formation) {
      formation = { label: `Time ${nextNumber++}`, memberIds: roster, wins: 0, draws: 0, losses: 0, goalsFor: 0, goalsAgainst: 0, points: 0 };
      bySignature.set(signature, formation);
    }
    return formation;
  };

  for (const m of matches) {
    const a = getOrCreate(m.teamARoster);
    const b = getOrCreate(m.teamBRoster);
    const goalsA = m.goalsA ?? 0;
    const goalsB = m.goalsB ?? 0;
    if (a) { a.goalsFor += goalsA; a.goalsAgainst += goalsB; }
    if (b) { b.goalsFor += goalsB; b.goalsAgainst += goalsA; }
    if (m.winnerTeamId === 'A') { if (a) a.wins++; if (b) b.losses++; }
    else if (m.winnerTeamId === 'B') { if (b) b.wins++; if (a) a.losses++; }
    else { if (a) a.draws++; if (b) b.draws++; }
  }
  for (const formation of bySignature.values()) {
    formation.points = formation.wins * 3 + formation.draws * 1;
  }
  return [...bySignature.values()].sort((x, y) => y.points - x.points);
}

export default function MercadoPartidasScreenContent() {
  const pullRefresh = usePullRefresh();
  const { historyId } = useLocalSearchParams<{ historyId?: string }>();
  const { redirect, data } = useTribunalRound(historyId);
  const { state } = useAppState();
  const [openFormation, setOpenFormation] = useState<TeamFormation | null>(null);

  if (redirect) return redirect;
  if (!data) return null;
  const { entry, event, activePelada, activeEvent, canManage } = data;
  const matches = event?.matchHistory ?? [];
  const formations = computeTeamFormations(matches);
  const nameByMemberId = new Map(entry.participants.map((p) => [p.memberId, p.name]));
  const photoByMemberId = new Map(
    state.members.filter((m) => m.peladaId === activePelada.id && m.fotoUrl).map((m) => [m.id, m.fotoUrl!])
  );

  return (
    <SafeAreaView style={styles.container}>
      <TribunalScreenHeader title="Partidas" peladaId={activePelada.id} canManage={canManage} activeEvent={activeEvent} historyId={historyId} roundNavKey="partidas" votingClosed={data.closed} />
      <ScrollView refreshControl={pullRefresh} contentContainerStyle={styles.scroll}>
        <View style={styles.heroCard}>
          <View style={styles.heroIcon}><Ionicons name="football-outline" size={25} color={colors.primary} /></View>
          <View style={styles.heroCopy}>
            <Text style={styles.sectionKicker}>RESULTADOS DA RODADA</Text>
            <Text style={styles.heroTitle}>{matches.length} partida{matches.length === 1 ? '' : 's'} registrada{matches.length === 1 ? '' : 's'}</Text>
          </View>
        </View>
        {formations && formations.length > 0 && (
          <View style={styles.card}>
            <Text style={styles.sectionKicker}>TIMES DO DIA</Text>
            <Text style={styles.cardHint}>Toque num time pra ver quem jogou nele.</Text>
            <View style={styles.standingsTable}>
              <View style={styles.standingsHeaderRow}>
                <Text style={styles.standingsHeaderCell} />
                <Text style={styles.standingsHeaderCell}>V</Text>
                <Text style={styles.standingsHeaderCell}>E</Text>
                <Text style={styles.standingsHeaderCell}>D</Text>
                <Text style={styles.standingsHeaderCell}>GP</Text>
                <Text style={styles.standingsHeaderCell}>GC</Text>
                <Text style={styles.standingsHeaderCell}>SG</Text>
                <Text style={styles.standingsHeaderCell}>PTS</Text>
              </View>
              {formations.map((f) => (
                <Pressable accessibilityRole="button" key={f.label} style={styles.standingsRow} onPress={() => setOpenFormation(f)}>
                  <View style={styles.standingsTeamLabelWrap}>
                    <Text style={styles.standingsTeamLabel} numberOfLines={1}>{f.label}</Text>
                    {/* As caras de quem formou o time: a tabela sozinha era uma
                        grade de números onde ninguém se reconhecia. */}
                    <View style={styles.standingsFaces}>
                      {f.memberIds.slice(0, 4).map((memberId, i) => (
                        <View key={memberId} style={[styles.standingsFace, i > 0 && styles.standingsFaceOverlap]}>
                          <Avatar name={nameByMemberId.get(memberId) ?? '?'} size={22} uri={photoByMemberId.get(memberId)} />
                        </View>
                      ))}
                      {f.memberIds.length > 4 && (
                        <Text style={styles.standingsFacesMore}>+{f.memberIds.length - 4}</Text>
                      )}
                    </View>
                    <Ionicons name="chevron-forward" size={13} color={colors.textMuted} />
                  </View>
                  <Text style={styles.standingsCell}>{f.wins}</Text>
                  <Text style={styles.standingsCell}>{f.draws}</Text>
                  <Text style={styles.standingsCell}>{f.losses}</Text>
                  <Text style={styles.standingsCell}>{f.goalsFor}</Text>
                  <Text style={styles.standingsCell}>{f.goalsAgainst}</Text>
                  <Text style={styles.standingsCell}>{f.goalsFor - f.goalsAgainst}</Text>
                  <Text style={[styles.standingsCell, styles.standingsPoints]}>{f.points}</Text>
                </Pressable>
              ))}
            </View>
          </View>
        )}
        {matches.length > 0 ? (
            matches.map((m, i) => {
              const moments = m.events ?? [];
              return (
                <View key={m.id} style={styles.matchRow}>
                  <View style={styles.matchHeader}>
                    <View style={styles.matchNumberBadge}>
                      <Text style={styles.matchNumberText}>PARTIDA {i + 1}</Text>
                    </View>
                    <Text style={styles.matchTime}>
                      {new Date(m.timestamp).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                    </Text>
                  </View>
                  {m.goalsA != null && m.goalsB != null ? (
                    <View style={styles.scoreRow}>
                      <Text style={[styles.scoreTeam, m.winnerTeamId === 'A' && styles.scoreTeamWinner]}>Time A</Text>
                      <Text style={styles.scoreValue}>{m.goalsA}</Text>
                      <Text style={styles.scoreSeparator}>×</Text>
                      <Text style={styles.scoreValue}>{m.goalsB}</Text>
                      <Text style={[styles.scoreTeam, m.winnerTeamId === 'B' && styles.scoreTeamWinner]}>Time B</Text>
                    </View>
                  ) : (
                    <Text style={styles.matchResult}>
                      {m.winnerTeamId ? `Time ${m.winnerTeamId} venceu` : 'Empate — times resorteados'}
                    </Text>
                  )}
                  <View style={styles.matchMetaRow}>
                    <View style={styles.matchMeta}>
                      <Ionicons name="time-outline" size={14} color={colors.primary} />
                      <Text style={styles.matchMetaText}>{formatMatchDuration(m.playedSeconds ?? m.durationSeconds)}</Text>
                    </View>
                    <View style={styles.matchMeta}>
                      <Ionicons name="football-outline" size={14} color={colors.primary} />
                      <Text style={styles.matchMetaText}>
                        {m.goalsA != null && m.goalsB != null ? `${m.goalsA + m.goalsB} gol${m.goalsA + m.goalsB === 1 ? '' : 's'}` : 'Placar não registrado'}
                      </Text>
                    </View>
                  </View>
                  {moments.length > 0 && (
                    <View style={styles.momentsWrap}>
                      <Text style={styles.momentsTitle}>LANCES DA PARTIDA</Text>
                      {moments.map((moment, momentIndex) => {
                        const appearance = momentAppearance(moment.type);
                        const playerName = entry.participants.find((player) => player.memberId === moment.memberId)?.name ?? 'Jogador';
                        const relatedName = moment.relatedMemberId
                          ? entry.participants.find((player) => player.memberId === moment.relatedMemberId)?.name
                          : undefined;
                        return (
                          <View key={`${moment.memberId}-${momentIndex}`} style={styles.momentRow}>
                            <Text style={styles.momentTime}>{formatMoment(moment.elapsedSeconds)}</Text>
                            <View style={[styles.momentIcon, { backgroundColor: `${appearance.color}22` }]}>
                              <Ionicons name={appearance.icon} size={14} color={appearance.color} />
                            </View>
                            <View style={{ flex: 1, minWidth: 0 }}>
                              <Text style={styles.momentPlayer} numberOfLines={1}>{playerName}</Text>
                              <Text style={styles.momentType}>
                                {appearance.label}
                                {relatedName ? ` — Entrou: ${relatedName}` : ''}
                              </Text>
                            </View>
                          </View>
                        );
                      })}
                    </View>
                  )}
                </View>
              );
            })
          ) : (
            <View style={styles.emptyCard}>
              <Ionicons name="football-outline" size={24} color={colors.textMuted} />
              <Text style={styles.cardHint}>Nenhuma partida registrada nesta rodada.</Text>
            </View>
          )}
      </ScrollView>
      <Modal visible={!!openFormation} transparent animationType="fade" onRequestClose={() => setOpenFormation(null)}>
        <Pressable accessibilityRole="button" style={styles.modalBackdrop} onPress={() => setOpenFormation(null)}>
          <Pressable accessibilityRole="button" style={styles.modalSheet} onPress={(e) => e.stopPropagation()}>
            {openFormation && (
              <>
                <View style={styles.modalHeader}>
                  <Text style={styles.modalTitle}>{openFormation.label}</Text>
                  <Pressable accessibilityRole="button" accessibilityLabel="Fechar" onPress={() => setOpenFormation(null)} hitSlop={10}>
                    <Ionicons name="close" size={20} color={colors.textSecondary} />
                  </Pressable>
                </View>
                <Text style={styles.modalHint}>
                  {openFormation.wins}V {openFormation.draws}E {openFormation.losses}D · {openFormation.goalsFor}-{openFormation.goalsAgainst} gols · {openFormation.points} pts
                </Text>
                <ScrollView style={styles.modalList} contentContainerStyle={{ gap: 8 }}>
                  {openFormation.memberIds.map((memberId) => (
                    <View key={memberId} style={styles.modalPlayerRow}>
                      <Avatar name={nameByMemberId.get(memberId) ?? 'Jogador'} size={32} uri={photoByMemberId.get(memberId)} />
                      <Text style={styles.modalPlayerName} numberOfLines={1}>{nameByMemberId.get(memberId) ?? 'Jogador'}</Text>
                    </View>
                  ))}
                </ScrollView>
              </>
            )}
          </Pressable>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: spacing.lg },
  scroll: { paddingBottom: spacing.xl, gap: spacing.sm },
  heroCard: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: colors.surface, borderRadius: radii.lg, borderWidth: 1, borderColor: `${colors.primary}65`, padding: spacing.lg },
  heroIcon: { width: 48, height: 48, borderRadius: radii.md, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primaryMuted },
  heroCopy: { flex: 1, minWidth: 0, gap: 2 },
  heroTitle: { color: colors.textPrimary, fontSize: 16, fontWeight: '800' },
  emptyCard: { alignItems: 'center', gap: spacing.sm, backgroundColor: colors.surface, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.xl },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  sectionKicker: { color: colors.primary, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 1.1 },
  cardHint: { fontSize: fontSizes.label, lineHeight: 18, color: colors.textSecondary, marginBottom: spacing.xs },
  standingsTable: { marginTop: 4 },
  standingsHeaderRow: { flexDirection: 'row', paddingBottom: 6, borderBottomWidth: 1, borderColor: colors.border },
  standingsHeaderCell: { flex: 1, textAlign: 'center', color: colors.textMuted, fontSize: fontSizes.caption, fontWeight: '900' },
  standingsRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, borderBottomWidth: 1, borderColor: colors.border },
  standingsTeamLabelWrap: { flex: 1.6, flexDirection: 'row', alignItems: 'center', gap: 5 },
  standingsTeamLabel: { flexShrink: 1, color: colors.textPrimary, fontSize: 12, fontWeight: '800' },
  standingsFaces: { flexDirection: 'row', alignItems: 'center' },
  standingsFace: { borderColor: colors.surfaceRaised, borderWidth: 2, borderRadius: 999 },
  standingsFaceOverlap: { marginLeft: -9 },
  standingsFacesMore: { color: colors.textMuted, fontSize: fontSizes.caption, fontWeight: '800', marginLeft: 3 },
  standingsCell: { flex: 1, textAlign: 'center', color: colors.textSecondary, fontSize: fontSizes.label, fontWeight: '700' },
  standingsPoints: { color: colors.primary, fontWeight: '900' },
  modalBackdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' },
  modalSheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radii.lg,
    borderTopRightRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    paddingBottom: spacing.lg + insetBarraInferior,
    maxHeight: '75%',
  },
  modalHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  modalTitle: { color: colors.textPrimary, fontSize: 19, fontWeight: '900', fontFamily: typography.displayBold },
  modalHint: { color: colors.textSecondary, fontSize: 12, fontWeight: '700', marginTop: 4, marginBottom: spacing.md },
  modalList: {},
  modalPlayerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.surfaceRaised, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, padding: spacing.sm },
  modalPlayerName: { flex: 1, minWidth: 0, color: colors.textPrimary, fontSize: 14, fontWeight: '700' },
  matchRow: {
    backgroundColor: colors.bg,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    gap: spacing.sm,
  },
  matchHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  matchNumberBadge: { backgroundColor: `${colors.primary}1F`, borderRadius: radii.pill, paddingHorizontal: 8, paddingVertical: 4 },
  matchNumberText: { color: colors.primary, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 0.6 },
  matchTime: { color: colors.textMuted, fontSize: 12, fontWeight: '700' },
  scoreRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 2 },
  scoreTeam: { flex: 1, color: colors.textSecondary, fontSize: fontSizes.label, fontWeight: '700', textAlign: 'center' },
  scoreTeamWinner: { color: colors.primary },
  scoreValue: { color: colors.textPrimary, fontSize: 25, fontWeight: '900', fontFamily: typography.displayBold },
  scoreSeparator: { color: colors.textMuted, fontSize: 20, fontWeight: '700' },
  matchResult: { fontSize: fontSizes.body, color: colors.textPrimary, fontWeight: '800', textAlign: 'center', paddingVertical: spacing.xs },
  matchMetaRow: { flexDirection: 'row', gap: spacing.xs },
  matchMeta: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, backgroundColor: colors.surface, borderRadius: radii.sm, paddingVertical: 7, paddingHorizontal: 6 },
  matchMetaText: { color: colors.textSecondary, fontSize: fontSizes.caption, fontWeight: '700' },
  momentsWrap: { marginTop: spacing.xs, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.sm, gap: 5 },
  momentsTitle: { color: colors.textMuted, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 0.8 },
  momentRow: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.surface, borderRadius: radii.sm, paddingHorizontal: spacing.sm, paddingVertical: 7 },
  momentTime: { width: 32, color: colors.textMuted, fontSize: fontSizes.caption, fontWeight: '800' },
  momentIcon: { width: 28, height: 28, borderRadius: radii.pill, alignItems: 'center', justifyContent: 'center' },
  momentPlayer: { color: colors.textPrimary, fontSize: fontSizes.label, fontWeight: '800' },
  momentType: { color: colors.textSecondary, fontSize: fontSizes.caption, marginTop: 1 },
});
