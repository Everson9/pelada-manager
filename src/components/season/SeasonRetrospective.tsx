import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';

import { fetchSeasonSummary } from '@/src/state/seasons';
import { formatPeriod, type Season, type SeasonSummary } from '@/src/lib/seasonCalendar';
import { colors, radii, spacing } from '@/src/theme/colors';
import { fontSizes } from '@/src/theme/typography';

const MEDAL_COLOR = [colors.gold, colors.textSecondary, colors.bronze] as const;

/** Retrospectiva de uma temporada passada.
 *
 *  O resumo pode já estar materializado (temporada encerrada na mão grava
 *  `summary`) ou não existir ainda — a temporada que simplesmente venceu pela
 *  data nunca passou por `finish_pelada_season`. A RPC cobre os dois casos
 *  calculando na hora quando falta, então esta tela não precisa saber a
 *  diferença. */
export function SeasonRetrospective({ season }: { season: Season }) {
  const [summary, setSummary] = useState<SeasonSummary | null>(season.summary);
  const [loading, setLoading] = useState(season.summary === null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (season.summary) {
      setSummary(season.summary);
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    void fetchSeasonSummary(season.id).then((result) => {
      if (!active) return;
      setSummary(result.summary);
      setError(result.error);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [season.id, season.summary]);

  if (loading) {
    return (
      <View style={styles.card}>
        <ActivityIndicator size="small" color={colors.primary} />
      </View>
    );
  }

  if (error) {
    return (
      <View style={styles.card}>
        <Text style={styles.errorText}>{error}</Text>
      </View>
    );
  }

  const leaders = summary?.leaders ?? [];

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <View style={styles.trophy}>
          <Ionicons name="trophy" size={18} color={colors.gold} />
        </View>
        <View style={styles.headerCopy}>
          <Text style={styles.name} numberOfLines={1}>
            {season.name}
          </Text>
          <Text style={styles.period}>{formatPeriod(season.startsOn, season.endsOn)}</Text>
        </View>
      </View>

      {!summary || summary.rounds === 0 ? (
        <Text style={styles.emptyText}>
          Essa temporada terminou sem nenhuma rodada finalizada — não há o que resumir.
        </Text>
      ) : (
        <>
          <View style={styles.numbers}>
            <Metric label="rodadas" value={summary.rounds} />
            <Metric label="partidas" value={summary.matches} />
            <Metric label="jogadores" value={summary.players} />
            <Metric label="gols" value={summary.goals} />
          </View>

          {leaders.length > 0 && (
            <View style={styles.leaders}>
              {leaders.map((leader, index) => (
                <View key={leader.memberId} style={styles.leaderRow}>
                  <View style={[styles.medal, { borderColor: MEDAL_COLOR[index] ?? colors.border }]}>
                    <Text style={[styles.medalText, { color: MEDAL_COLOR[index] ?? colors.textSecondary }]}>
                      {index + 1}º
                    </Text>
                  </View>
                  <Text style={styles.leaderName} numberOfLines={1}>
                    {leader.name}
                  </Text>
                  <Text style={styles.leaderStat}>
                    {leader.gols} {leader.gols === 1 ? 'gol' : 'gols'}
                  </Text>
                </View>
              ))}
            </View>
          )}
        </>
      )}
    </View>
  );
}

function Metric({ label, value }: { label: string; value: number }) {
  return (
    <View style={styles.metric}>
      <Text style={styles.metricValue}>{value}</Text>
      <Text style={styles.metricLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    padding: spacing.md,
    gap: spacing.md,
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  trophy: {
    width: 38,
    height: 38,
    borderRadius: radii.pill,
    backgroundColor: colors.goldMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerCopy: { flex: 1, minWidth: 0 },
  name: { color: colors.textPrimary, fontSize: 16, fontWeight: '900' },
  period: { color: colors.textSecondary, fontSize: 12, marginTop: 1 },
  numbers: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  metric: {
    flexGrow: 1,
    flexBasis: 70,
    backgroundColor: colors.surfaceRaised,
    borderRadius: radii.md,
    paddingVertical: spacing.sm,
    alignItems: 'center',
  },
  metricValue: { color: colors.textPrimary, fontSize: 19, fontWeight: '900' },
  metricLabel: { color: colors.textMuted, fontSize: fontSizes.overline, fontWeight: '700', textTransform: 'uppercase' },
  leaders: { gap: spacing.xs },
  leaderRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  medal: {
    minWidth: 32,
    paddingVertical: 3,
    borderRadius: radii.pill,
    borderWidth: 1,
    alignItems: 'center',
  },
  medalText: { fontSize: fontSizes.caption, fontWeight: '900' },
  leaderName: { flex: 1, minWidth: 0, color: colors.textPrimary, fontSize: 14, fontWeight: '700' },
  leaderStat: { color: colors.gold, fontSize: 12, fontWeight: '800' },
  emptyText: { color: colors.textSecondary, fontSize: fontSizes.label, lineHeight: 19 },
  errorText: { color: colors.danger, fontSize: fontSizes.label },
});
