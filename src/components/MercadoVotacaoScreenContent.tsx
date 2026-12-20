import { useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';

import { Avatar } from '@/src/components/Avatar';
import { TribunalScreenHeader } from '@/src/components/TribunalScreenHeader';
import { useTribunalRound } from '@/src/state/useTribunalRound';
import { useAppState } from '@/src/state/AppStateContext';
import { colors, radii, spacing } from '@/src/theme/colors';
import { fontSizes } from '@/src/theme/typography';

export default function MercadoVotacaoScreenContent() {
  const { historyId } = useLocalSearchParams<{ historyId?: string }>();
  const { redirect, data } = useTribunalRound(historyId);
  // Sem isto a única forma de ver alguém novo votar era recarregar a página
  // inteira — esta tela é justamente a que o pessoal fica olhando enquanto a
  // votação corre.
  const { refreshFromRemote } = useAppState();
  const [refreshing, setRefreshing] = useState(false);
  async function handleRefresh() {
    if (refreshing) return;
    setRefreshing(true);
    await refreshFromRemote();
    setRefreshing(false);
  }
  if (redirect) return redirect;
  if (!data) return null;
  const { activePelada, activeEvent, canManage, closed, progress, eligibleVoters, completionStatuses, fotoOf } = data;
  const voted = completionStatuses.filter((person) => person.completed).sort((a, b) => a.name.localeCompare(b.name));
  const waiting = completionStatuses.filter((person) => !person.completed).sort((a, b) => a.name.localeCompare(b.name));

  return (
    <SafeAreaView style={styles.container}>
      <TribunalScreenHeader title="Votação" peladaId={activePelada.id} canManage={canManage} activeEvent={activeEvent} historyId={historyId} roundNavKey="votacao" votingClosed={closed} />
      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor={colors.primary} />}
      >
        <View style={styles.card}>
          <Text style={styles.sectionKicker}>{closed ? 'ENCERRADA' : 'ANDAMENTO'}</Text>
          <View style={styles.votesSummary}>
            <Text style={styles.votesSummaryValue}>{progress?.voterCount ?? 0}<Text style={styles.votesSummaryTotal}>/{eligibleVoters}</Text></Text>
            {/* Este número conta quem JÁ DEU NOTA (progress.voterCount), que
                não é a mesma coisa que ter tocado em "concluir votação"
                (completionStatuses, usado nas listas abaixo). Rotulá-lo como
                "concluíram" fazia a tela se contradizer: 29/29 no topo e 28
                pendentes logo abaixo. */}
            <Text style={styles.votesSummaryLabel}>jogadores já deram nota</Text>
          </View>
          <Text style={styles.cardHint}>
            {closed
              ? `Janela de votação encerrada — ${progress?.voterCount ?? 0} de ${eligibleVoters} deram nota.`
              : `${progress?.voterCount ?? 0} de ${eligibleVoters} já deram nota — sem revelar quem votou em quem.`}
          </Text>
          <View style={styles.progressTrack}>
            <View
              style={[
                styles.progressFill,
                { width: `${eligibleVoters > 0 ? Math.min(100, ((progress?.voterCount ?? 0) / eligibleVoters) * 100) : 0}%` },
              ]}
            />
          </View>
          {completionStatuses.length > 0 && (
            <View style={styles.statusGroups}>
              <View style={styles.statusGroup}>
                <View style={styles.statusGroupHeader}>
                  <Ionicons name="checkmark-circle" size={16} color={colors.primary} />
                  <Text style={styles.statusGroupTitle}>JÁ CONCLUÍRAM</Text>
                  <Text style={styles.statusGroupCount}>{voted.length}</Text>
                </View>
                {voted.length > 0 ? voted.map((person) => (
                  <View key={person.memberId} style={styles.completionRow}>
                    <Avatar name={person.name} size={32} uri={fotoOf(person.memberId)} />
                    <Text style={styles.completionName} numberOfLines={1}>{person.name}</Text>
                    <View style={styles.doneTag}>
                      <Ionicons name="checkmark" size={11} color={colors.bg} />
                      <Text style={styles.doneTagText}>Concluído</Text>
                    </View>
                  </View>
                )) : <Text style={styles.emptyGroup}>Ainda ninguém concluiu.</Text>}
              </View>

              {!closed && (
                <View style={styles.statusGroup}>
                  <View style={styles.statusGroupHeader}>
                    <Ionicons name="time-outline" size={16} color={colors.warning} />
                    <Text style={[styles.statusGroupTitle, { color: colors.warning }]}>FALTA VOTAR</Text>
                    <Text style={[styles.statusGroupCount, { color: colors.warning }]}>{waiting.length}</Text>
                  </View>
                  {waiting.length > 0 ? waiting.map((person) => (
                    <View key={person.memberId} style={[styles.completionRow, styles.waitingRow]}>
                      <Avatar name={person.name} size={32} uri={fotoOf(person.memberId)} />
                      <Text style={[styles.completionName, { color: colors.textSecondary }]} numberOfLines={1}>{person.name}</Text>
                      <Text style={styles.waitingState}>Pendente</Text>
                    </View>
                  )) : <Text style={styles.emptyGroup}>Todo mundo já concluiu.</Text>}
                </View>
              )}
            </View>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: spacing.lg },
  scroll: { paddingBottom: spacing.xl, gap: spacing.sm },
  card: {
    backgroundColor: colors.surfaceRaised,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  sectionKicker: { color: colors.primary, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 1.1 },
  votesSummary: { flexDirection: 'row', alignItems: 'baseline', gap: 7, marginTop: 2 },
  votesSummaryValue: { color: colors.textPrimary, fontSize: 32, fontWeight: '900' },
  votesSummaryTotal: { color: colors.textMuted, fontSize: fontSizes.heading },
  votesSummaryLabel: { color: colors.textSecondary, fontSize: 12, flex: 1 },
  cardHint: { fontSize: fontSizes.label, lineHeight: 18, color: colors.textSecondary, marginBottom: spacing.xs },
  progressTrack: {
    height: 12,
    borderRadius: radii.pill,
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
    marginTop: 4,
  },
  progressFill: { height: '100%', backgroundColor: colors.primary },
  statusGroups: { gap: spacing.md, marginTop: spacing.sm },
  statusGroup: { gap: 5 },
  statusGroupHeader: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  statusGroupTitle: { color: colors.primary, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 0.75, flex: 1 },
  statusGroupCount: { color: colors.primary, fontSize: 12, fontWeight: '900' },
  // Linha alta o bastante pra caber a foto (32px) com folga — antes era só
  // texto de 13px numa faixa de 8px de padding, "magrinha" demais pra lista
  // que o pessoal fica olhando enquanto a votação corre.
  completionRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.bg, borderColor: colors.border, borderWidth: 1, borderRadius: radii.md, paddingVertical: 10, paddingHorizontal: spacing.sm },
  waitingRow: { backgroundColor: colors.surface },
  completionName: { fontSize: 14, fontWeight: '700', color: colors.textPrimary, flex: 1, minWidth: 0 },
  doneTag: { alignItems: 'center', backgroundColor: colors.primary, borderRadius: radii.pill, flexDirection: 'row', gap: 3, paddingHorizontal: 8, paddingVertical: 3 },
  doneTagText: { color: colors.bg, fontSize: fontSizes.caption, fontWeight: '900' },
  waitingState: { color: colors.warning, fontSize: fontSizes.caption, fontWeight: '800' },
  emptyGroup: { color: colors.textMuted, fontSize: 12, paddingVertical: 5 },
});
