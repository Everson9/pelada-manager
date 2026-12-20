import { StyleSheet, Text, View } from 'react-native';

import { buildPlayerProgress } from '@/src/lib/playerProgress';
import type { HistoryEntry, Member, VoteAverage } from '@/src/state/types';
import { colors, radii, spacing } from '@/src/theme/colors';
import { fontSizes } from '@/src/theme/typography';

/** Jogador Pro exclusive metrics: rating trend across a member's own rounds,
 *  plus a percentile comparison against everyone else in the same pelada.
 *  Both derive from data the app already tracks (history + voteAverages) —
 *  no new columns or backend work needed for this half of the feature. */
export function JogadorProMetrics({
  member,
  peladaMembers,
  history,
  voteAverages,
}: {
  member: Member;
  peladaMembers: Member[];
  history: HistoryEntry[];
  voteAverages: VoteAverage[];
}) {
  const entries = history
    .filter((entry) => entry.peladaId === member.peladaId && entry.participants.some((p) => p.memberId === member.id))
    .slice()
    .sort((a, b) => new Date(a.finishedAt).getTime() - new Date(b.finishedAt).getTime());

  const trend = entries
    .map((entry) => voteAverages.find((v) => v.historyId === entry.id && v.rateeMemberId === member.id)?.avgStars ?? null)
    .filter((v): v is number => v !== null)
    .slice(-8);
  const trendDelta = trend.length >= 2 ? trend[trend.length - 1] - trend[0] : null;

  const peers = peladaMembers.filter((m) => !m.isGuest && m.id !== member.id).map((m) => buildPlayerProgress(m, history, voteAverages));
  const mine = buildPlayerProgress(member, history, voteAverages);
  const hasPeers = peers.length >= 1;

  return (
    <View style={styles.card}>
      <Text accessibilityRole="header" style={styles.title}>Métricas exclusivas</Text>

      <View style={styles.section}>
        <Text accessibilityRole="header" style={styles.sectionTitle}>Evolução de nota</Text>
        {trend.length >= 2 ? (
          <>
            <View style={styles.sparkline}>
              {trend.map((v, i) => (
                <View key={i} style={styles.barTrack}>
                  <View
                    style={[
                      styles.bar,
                      { height: `${Math.max(10, (v / 5) * 100)}%`, backgroundColor: i === trend.length - 1 ? colors.primary : colors.borderStrong },
                    ]}
                  />
                </View>
              ))}
            </View>
            <Text style={styles.sectionHint}>
              {trendDelta === null
                ? ''
                : trendDelta === 0
                  ? 'Nota estável nas últimas rodadas avaliadas.'
                  : `${trendDelta > 0 ? '+' : ''}${trendDelta.toFixed(1)} desde a rodada mais antiga avaliada aqui.`}
            </Text>
          </>
        ) : (
          <Text style={styles.sectionHint}>Precisa de pelo menos 2 rodadas avaliadas pra montar a evolução.</Text>
        )}
      </View>

      <View style={styles.section}>
        <Text accessibilityRole="header" style={styles.sectionTitle}>Comparação com a pelada</Text>
        {hasPeers ? (
          <>
            {mine.averageRating !== null && (
              <ComparisonRow label="Nota média" percentile={percentile(mine.averageRating, peers.map((p) => p.averageRating).filter((v): v is number => v !== null))} />
            )}
            <ComparisonRow label="Nível geral" percentile={percentile(mine.overall, peers.map((p) => p.overall))} />
            <ComparisonRow label="Gols" percentile={percentile(mine.goals, peers.map((p) => p.goals))} />
          </>
        ) : (
          <Text style={styles.sectionHint}>Só você tem carta nesta pelada por enquanto.</Text>
        )}
      </View>
    </View>
  );
}

/** Share of peers this value beats or ties, as a percentage. 100% with no
 *  peers is misleading ("melhor que todo mundo" when there's ninguém pra
 *  comparar), so callers must guard on hasPeers before rendering a row. */
function percentile(value: number, peerValues: number[]): number {
  // Sem ninguém avaliado para comparar não existe percentil. Antes, quem nunca
  // recebeu nota entrava na conta como zero: um único avaliado na pelada lia
  // "Acima de 100%" sem comparação nenhuma por trás.
  if (peerValues.length === 0) return 0;
  const beaten = peerValues.filter((v) => v <= value).length;
  return Math.round((beaten / peerValues.length) * 100);
}

function ComparisonRow({ label, percentile }: { label: string; percentile: number }) {
  return (
    <View style={styles.compareRow}>
      <View style={styles.compareHead}>
        <Text style={styles.compareLabel}>{label}</Text>
        <Text style={styles.comparePercent}>Acima de {percentile}%</Text>
      </View>
      <View style={styles.compareTrack}>
        <View style={[styles.compareFill, { width: `${Math.max(4, percentile)}%` }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.borderStrong, padding: spacing.lg, gap: spacing.md },
  title: { color: colors.textPrimary, fontSize: 16, fontWeight: '900' },
  section: { gap: 6 },
  sectionTitle: { color: colors.textPrimary, fontSize: fontSizes.label, fontWeight: '800' },
  sectionHint: { color: colors.textSecondary, fontSize: 12, lineHeight: 16 },
  sparkline: { flexDirection: 'row', alignItems: 'flex-end', height: 56, gap: 6 },
  barTrack: { flex: 1, height: '100%', justifyContent: 'flex-end' },
  bar: { width: '100%', borderRadius: 4, minHeight: 4 },
  compareRow: { gap: 4 },
  compareHead: { flexDirection: 'row', justifyContent: 'space-between' },
  compareLabel: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  comparePercent: { color: colors.primary, fontSize: 12, fontWeight: '800' },
  compareTrack: { height: 6, borderRadius: 99, backgroundColor: colors.surfaceRaised, overflow: 'hidden' },
  compareFill: { height: '100%', borderRadius: 99, backgroundColor: colors.primary },
});
