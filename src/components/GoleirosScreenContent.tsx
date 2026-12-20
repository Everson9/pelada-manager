import { StyleSheet, Text, View } from 'react-native';
import { Redirect, router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';

import { useAuth } from '@/src/state/AuthContext';
import { useAppState } from '@/src/state/AppStateContext';
import { useGoalkeeperMemberIds } from '@/src/state/useGoalkeeperMemberIds';
import { Avatar } from '@/src/components/Avatar';
import { IconButton } from '@/src/components/IconButton';
import { colors, radii, spacing } from '@/src/theme/colors';
import { fontSizes, typography } from '@/src/theme/typography';

/** Read-only, informational — who's tagged goleiro among this round's
 *  confirmados. Split out of the "Times" tab (PreOrganizeTeamsTab) into its
 *  own screen since it's useful on its own (checking who's available to
 *  play goal before organizing/sorting teams), not just as a footnote. */
export default function GoleirosScreenContent() {
  const { session, loaded: authLoaded } = useAuth();
  const { state, activePelada, activeEvent, loaded } = useAppState();
  const [goalkeeperMemberIds] = useGoalkeeperMemberIds(activePelada, state.members);

  if (authLoaded && !session) return <Redirect href="/login" />;
  if (!loaded) return null;
  if (!activePelada) return <Redirect href="/peladas" />;

  const nameById = new Map(state.members.filter((m) => m.peladaId === activePelada.id).map((m) => [m.id, m.name]));
  const fotoById = new Map(state.members.filter((m) => m.peladaId === activePelada.id).map((m) => [m.id, m.fotoUrl]));

  const confirmed = activeEvent?.participants.filter((p) => p.status === 'confirmado') ?? [];
  const goalkeepers = confirmed.filter((p) => goalkeeperMemberIds.has(p.memberId));

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text accessibilityRole="header" style={styles.title}>Goleiros</Text>
          <Text style={styles.subtitle} numberOfLines={1}>
            {activePelada.name}
          </Text>
        </View>
        <IconButton name="arrow-back-outline" onPress={() => (router.canGoBack() ? router.back() : router.push('/roster'))} />
      </View>

      {!activePelada.goleiroMode ? (
        <View style={styles.emptyWrap}>
          <Ionicons name="shield-outline" size={32} color={colors.textMuted} />
          <Text style={styles.emptyText}>Modo goleiro não está ativado para esta pelada.</Text>
        </View>
      ) : !activeEvent ? (
        <View style={styles.emptyWrap}>
          <Ionicons name="shield-outline" size={32} color={colors.textMuted} />
          <Text style={styles.emptyText}>Nenhuma rodada marcada ainda.</Text>
        </View>
      ) : goalkeepers.length === 0 ? (
        <View style={styles.emptyWrap}>
          <Ionicons name="shield-outline" size={32} color={colors.textMuted} />
          <Text style={styles.emptyText}>Nenhum goleiro confirmado ainda nesta rodada.</Text>
        </View>
      ) : (
        <View style={styles.list}>
          <Text style={styles.hint}>
            {goalkeepers.length} goleiro{goalkeepers.length === 1 ? '' : 's'} confirmado{goalkeepers.length === 1 ? '' : 's'} nesta rodada.
          </Text>
          {goalkeepers.map((p) => (
            <View key={p.memberId} style={styles.card}>
              <Avatar name={nameById.get(p.memberId) ?? '?'} size={40} uri={fotoById.get(p.memberId)} />
              <Text style={styles.name} numberOfLines={1}>
                {nameById.get(p.memberId) ?? '(sem nome)'}
              </Text>
              <View style={styles.badge}>
                <Ionicons name="shield-checkmark" size={13} color={colors.primary} />
                <Text style={styles.badgeText}>GOLEIRO</Text>
              </View>
            </View>
          ))}
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.lg },
  title: { color: colors.textPrimary, fontFamily: typography.display, fontSize: fontSizes.title },
  subtitle: { color: colors.textSecondary, fontSize: fontSizes.label, marginTop: 2 },
  list: { paddingHorizontal: spacing.lg, gap: spacing.sm },
  hint: { color: colors.textMuted, fontSize: 12, marginBottom: spacing.xs },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.lg,
    padding: spacing.md,
  },
  name: { flex: 1, color: colors.textPrimary, fontSize: fontSizes.body, fontWeight: '700' },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: `${colors.primary}1a`, borderRadius: radii.pill, paddingHorizontal: 8, paddingVertical: 4 },
  badgeText: { color: colors.primary, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 0.4 },
  emptyWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, paddingHorizontal: spacing.xl },
  emptyText: { color: colors.textMuted, fontSize: 14, textAlign: 'center' },
});
