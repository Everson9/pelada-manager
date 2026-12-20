import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';

import { supabase } from '@/src/lib/supabase';
import { confirmAction } from '@/src/lib/confirm';
import { Avatar } from '@/src/components/Avatar';
import { PaywallCard } from '@/src/components/PaywallCard';
import { unlocksFor } from '@/src/components/pro/proCatalog';
import { TribunalScreenHeader } from '@/src/components/TribunalScreenHeader';
import { useTribunalRound } from '@/src/state/useTribunalRound';
import { colors, radii, spacing } from '@/src/theme/colors';
import { usePullRefresh } from '@/src/components/usePullRefresh';
import { fontSizes } from '@/src/theme/typography';

export default function MercadoVetarScreenContent() {
  const pullRefresh = usePullRefresh();
  const { historyId } = useLocalSearchParams<{ historyId?: string }>();
  const { redirect, data } = useTribunalRound(historyId);
  const [vetoBusy, setVetoBusy] = useState(false);

  if (redirect) return redirect;
  if (!data) return null;
  const { entry, activePelada, activeEvent, canManage, ratees, iPlayed, closed, vetoedId, setVetoedId, isMemberPro, session, fotoOf } = data;

  async function veto(rateeMemberId: string) {
    if (closed || vetoBusy) return;
    setVetoBusy(true);
    const { error } = await supabase.rpc('submit_veto', {
      p_history_id: entry.id,
      p_ratee_member_id: rateeMemberId,
    });
    setVetoBusy(false);
    if (error) {
      confirmAction('Não deu', error.message ?? 'Não foi possível vetar agora.', 'OK', () => {});
      return;
    }
    setVetoedId(rateeMemberId);
  }

  return (
    <SafeAreaView style={styles.container}>
      <TribunalScreenHeader title="Vetar um jogador" peladaId={activePelada.id} canManage={canManage} activeEvent={activeEvent} historyId={historyId} votingClosed={closed} />
      <ScrollView refreshControl={pullRefresh} contentContainerStyle={styles.scroll}>
        {!iPlayed ? (
          <Text style={styles.hint}>Só quem jogou esta rodada pode vetar.</Text>
        ) : isMemberPro() ? (
          <View style={styles.card}>
            <Text style={[styles.sectionKicker, { color: colors.danger }]}>DESTAQUE NEGATIVO</Text>
            <Text style={styles.cardHint}>
              Escolha o pior da rodada, na sua opinião — anônimo, um veto só, pode trocar antes de fechar.
            </Text>
            {closed ? (
              <Text style={styles.closedText}>A janela de votação já encerrou.</Text>
            ) : (
              ratees.map((r, index) => {
                const active = vetoedId === r.memberId;
                return (
                  <Pressable accessibilityRole="button"
                    key={r.memberId || `${r.name}-${index}`}
                    style={[styles.row, active && styles.rowVetoed]}
                    onPress={() =>
                      confirmAction(
                        active ? 'Manter esse veto?' : `Vetar ${r.name}?`,
                        active
                          ? `${r.name} continua como seu veto anônimo desta rodada.`
                          : `Seu veto para ${r.name} é anônimo. Você pode trocá-lo enquanto a votação estiver aberta.`,
                        active ? 'Manter veto' : 'Confirmar veto',
                        () => veto(r.memberId)
                      )
                    }
                    disabled={vetoBusy}
                  >
                    <Avatar name={r.name} size={34} uri={fotoOf(r.memberId)} />
                    <Text style={styles.rowName} numberOfLines={1}>
                      {r.name}
                    </Text>
                    {vetoBusy && vetoedId !== r.memberId ? null : active ? (
                      <Ionicons name="thumbs-down" size={18} color={colors.danger} />
                    ) : (
                      <Ionicons name="thumbs-down-outline" size={18} color={colors.textMuted} />
                    )}
                  </Pressable>
                );
              })
            )}
          </View>
        ) : (
          <>
            <View style={[styles.card, styles.vetoPreviewCard]} pointerEvents="none">
              <Text style={[styles.sectionKicker, { color: colors.danger }]}>DESTAQUE NEGATIVO</Text>
              <Text style={styles.cardHint}>
                Escolha o pior da rodada, na sua opinião — anônimo, um veto só, pode trocar antes de fechar.
              </Text>
              {ratees.map((r, index) => (
                <View key={r.memberId || `${r.name}-${index}`} style={styles.row}>
                  <Avatar name={r.name} size={34} uri={fotoOf(r.memberId)} />
                  <Text style={styles.rowName} numberOfLines={1}>
                    {r.name}
                  </Text>
                  <Ionicons name="thumbs-down-outline" size={18} color={colors.textMuted} />
                </View>
              ))}
            </View>
            {session && (
              <PaywallCard
                scope="member"
                scopeId={session.user.id}
                unlocks={unlocksFor(['vetar', 'cartaEstudio'])}
              />
            )}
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
  vetoPreviewCard: { opacity: 0.45, marginBottom: spacing.sm },
  card: {
    backgroundColor: colors.surfaceRaised,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  sectionKicker: { color: colors.primary, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 1.1 },
  cardHint: { fontSize: fontSizes.label, lineHeight: 18, color: colors.textSecondary, marginBottom: spacing.xs },
  closedText: { fontSize: 14, color: colors.textSecondary, backgroundColor: colors.bg, borderRadius: radii.md, padding: spacing.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.bg, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, padding: spacing.sm },
  rowVetoed: { backgroundColor: colors.dangerMuted, borderColor: colors.danger },
  rowName: { flex: 1, fontSize: fontSizes.body, fontWeight: '700', color: colors.textPrimary },
});
