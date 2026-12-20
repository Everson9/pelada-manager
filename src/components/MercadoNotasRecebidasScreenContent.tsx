import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';

import { supabase } from '@/src/lib/supabase';
import { Avatar } from '@/src/components/Avatar';
import { PaywallCard } from '@/src/components/PaywallCard';
import { unlocksFor } from '@/src/components/pro/proCatalog';
import { TribunalScreenHeader } from '@/src/components/TribunalScreenHeader';
import { useTribunalRound } from '@/src/state/useTribunalRound';
import { colors, radii, spacing } from '@/src/theme/colors';
import { usePullRefresh } from '@/src/components/usePullRefresh';
import { fontSizes } from '@/src/theme/typography';

interface ReceivedVote {
  voter_member_id: string;
  voter_name: string;
  stars: number;
  /** Voto de quem VOCÊ vetou nesta rodada: aparece, mas não conta em lugar
   *  nenhum (07/09/2026). Vem `undefined` de cliente antigo, e aí vale false. */
  anulado?: boolean;
}

/** Jogador Pro only — who voted you how many stars, live while the Tribunal's
 *  voting window is still open or after it closes. Only ever the caller's OWN
 *  received votes (see get_received_votes RPC) — same anonymity-break-only-
 *  toward-yourself boundary as everywhere else votes show up. */
export default function MercadoNotasRecebidasScreenContent() {
  const pullRefresh = usePullRefresh();
  const { historyId } = useLocalSearchParams<{ historyId?: string }>();
  const { redirect, data } = useTribunalRound(historyId);
  const [votes, setVotes] = useState<ReceivedVote[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const entryId = data?.entry.id;
  const isPro = data?.isMemberPro() ?? false;

  useEffect(() => {
    if (!entryId || !isPro) return;
    let cancelled = false;
    setVotes(null);
    setError(null);
    supabase.rpc('get_received_votes', { p_history_id: entryId }).then(({ data: rows, error: rpcError }) => {
      if (cancelled) return;
      if (rpcError) {
        setError(rpcError.message ?? 'Não foi possível carregar agora.');
        setVotes([]);
        return;
      }
      setVotes((rows as ReceivedVote[] | null) ?? []);
    });
    return () => {
      cancelled = true;
    };
  }, [entryId, isPro]);

  if (redirect) return redirect;
  if (!data) return null;
  const { activePelada, activeEvent, canManage, session } = data;

  // A média mostrada aqui tem que ser a MESMA que o Tribunal usa, senão o
  // jogador soma na mão e acha que o app errou: voto anulado por veto fica
  // fora da conta e fora da contagem.
  const valendo = (votes ?? []).filter((v) => !v.anulado);
  const anulados = (votes ?? []).length - valendo.length;
  const average = valendo.length > 0 ? valendo.reduce((sum, v) => sum + v.stars, 0) / valendo.length : null;

  return (
    <SafeAreaView style={styles.container}>
      <TribunalScreenHeader title="Notas recebidas" peladaId={activePelada.id} canManage={canManage} activeEvent={activeEvent} historyId={historyId} roundNavKey="notas-recebidas" votingClosed={data.closed} />
      <ScrollView refreshControl={pullRefresh} contentContainerStyle={styles.scroll}>
        {!isPro ? (
          session && (
            <PaywallCard
              scope="member"
              scopeId={session.user.id}
              unlocks={unlocksFor(['notasRecebidas', 'vetar'])}
            />
          )
        ) : votes === null ? (
          <ActivityIndicator color={colors.primary} style={{ marginTop: spacing.lg }} />
        ) : error ? (
          <Text style={styles.hint}>{error}</Text>
        ) : votes.length === 0 ? (
          <View style={styles.emptyCard}>
            <View style={styles.emptyIcon}><Ionicons name="star-outline" size={25} color={colors.gold} /></View>
            <Text style={styles.emptyTitle}>Suas notas aparecem aqui</Text>
            <Text style={styles.emptyText}>Ainda ninguém te avaliou nesta rodada. Quando chegarem votos, você verá cada avaliação neste painel.</Text>
          </View>
        ) : (
          <>
            <View style={styles.summaryCard}>
              <View style={styles.summaryTop}>
                <View style={styles.summaryIcon}><Ionicons name="sparkles" size={21} color={colors.gold} /></View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.summaryLabel}>SEU DESEMPENHO NA RODADA</Text>
                  <Text style={styles.summaryTitle}>Notas que você recebeu</Text>
                </View>
                <View style={styles.summaryCount}><Text style={styles.summaryCountValue}>{valendo.length}</Text><Text style={styles.summaryCountLabel}>VOTOS</Text></View>
              </View>
              <View style={styles.averageLine}>
                <Text style={styles.summaryValue}>{average != null ? average.toFixed(1) : '—'}</Text>
                <View>
                  <View style={styles.summaryStars}>
                    {Array.from({ length: 5 }, (_, i) => <Ionicons key={i} name={average != null && i < Math.round(average) ? 'star' : 'star-outline'} size={15} color={colors.gold} />)}
                  </View>
                  {/* Era "média de 5 estrelas" — quem lia entendia que a média
                      FOI 5, contradizendo as 4 estrelas desenhadas ao lado.
                      A frase falava da escala, não do resultado. */}
                  <Text style={styles.averageCaption}>numa escala de 1 a 5</Text>
                  {anulados > 0 && (
                    <Text style={styles.averageCaption}>
                      {anulados === 1
                        ? '1 voto não entrou na conta: você vetou quem deu.'
                        : `${anulados} votos não entraram na conta: você vetou quem deu.`}
                    </Text>
                  )}
                </View>
              </View>
            </View>
            <Text style={styles.sectionLabel}>AVALIAÇÕES RECEBIDAS</Text>
            <View style={styles.list}>
              {votes.map((v) => (
                <View key={v.voter_member_id} style={[styles.row, v.anulado && styles.rowAnulada]}>
                  <Avatar name={v.voter_name} size={38} uri={data?.fotoOf(v.voter_member_id)} />
                  <View style={styles.rowCopy}>
                    <Text style={styles.rowName} numberOfLines={1}>{v.voter_name}</Text>
                    <Text style={styles.rowHint}>{v.anulado ? 'anulado — você vetou essa pessoa' : 'avaliou seu jogo'}</Text>
                  </View>
                  <View style={styles.ratingBlock}>
                    <View style={styles.starsRow}>
                      {Array.from({ length: 5 }, (_, i) => <Ionicons key={i} name={i < v.stars ? 'star' : 'star-outline'} size={13} color={v.anulado ? colors.textMuted : i < v.stars ? colors.gold : colors.textMuted} />)}
                    </View>
                    <Text style={styles.ratingText}>{v.stars}/5</Text>
                  </View>
                </View>
              ))}
            </View>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: spacing.lg },
  scroll: { paddingBottom: spacing.xl, gap: spacing.sm },
  hint: { color: colors.textSecondary, fontSize: fontSizes.label, lineHeight: 19, textAlign: 'center', backgroundColor: colors.surface, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, padding: spacing.md },
  emptyCard: { alignItems: 'center', gap: spacing.sm, backgroundColor: colors.surfaceRaised, borderRadius: radii.lg, padding: spacing.xl, borderWidth: 1, borderColor: colors.border, marginTop: spacing.sm },
  emptyIcon: { width: 54, height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.goldMuted },
  emptyTitle: { color: colors.textPrimary, fontSize: 17, fontWeight: '900', marginTop: spacing.xs },
  emptyText: { color: colors.textSecondary, fontSize: fontSizes.label, lineHeight: 19, textAlign: 'center' },
  summaryCard: {
    backgroundColor: colors.surfaceRaised,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: `${colors.gold}55`,
    padding: spacing.md,
    gap: spacing.md,
  },
  summaryTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  summaryIcon: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.goldMuted },
  summaryLabel: { color: colors.textMuted, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 0.8 },
  summaryTitle: { color: colors.textPrimary, fontSize: fontSizes.body, fontWeight: '900', marginTop: 1 },
  summaryCount: { minWidth: 40, alignItems: 'center', backgroundColor: colors.bg, borderRadius: radii.sm, paddingVertical: 5, paddingHorizontal: 4 },
  summaryCountValue: { color: colors.textPrimary, fontSize: 14, fontWeight: '900' },
  summaryCountLabel: { color: colors.textMuted, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 0.4 },
  averageLine: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingTop: spacing.sm, borderTopWidth: 1, borderColor: `${colors.gold}2B` },
  summaryValue: { color: colors.gold, fontSize: fontSizes.display, lineHeight: 38, fontWeight: '900' },
  summaryStars: { flexDirection: 'row', gap: 2 },
  averageCaption: { color: colors.textSecondary, fontSize: fontSizes.caption, marginTop: 3 },
  sectionLabel: { color: colors.textMuted, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 1, marginTop: spacing.sm },
  list: { gap: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.surfaceRaised, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, padding: spacing.sm },
  rowAnulada: { opacity: 0.45 },
  rowCopy: { flex: 1, minWidth: 0 },
  rowName: { fontSize: 14, fontWeight: '800', color: colors.textPrimary },
  rowHint: { color: colors.textMuted, fontSize: fontSizes.caption, marginTop: 1 },
  ratingBlock: { alignItems: 'flex-end', gap: 2 },
  starsRow: { flexDirection: 'row', gap: 2 },
  ratingText: { color: colors.gold, fontSize: fontSizes.caption, fontWeight: '900' },
});
