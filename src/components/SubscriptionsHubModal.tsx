import { useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import * as Linking from 'expo-linking';
import Ionicons from '@expo/vector-icons/Ionicons';

import { useAuth } from '@/src/state/AuthContext';
import { useAppState } from '@/src/state/AppStateContext';
import { SubscriptionManageModal } from './SubscriptionManageModal';
import { confirmAction } from '@/src/lib/confirm';
import { playStoreSubscriptionUrl, resolveManageAction, subscriptionStatusLabel } from '@/src/lib/subscriptionManage';
import { colors, radii, spacing } from '@/src/theme/colors';
import { insetBarraInferior } from '@/src/theme/insets';
import type { Pelada, Subscription } from '@/src/state/types';
import { fontSizes } from '@/src/theme/typography';
import { ARREPENDIMENTO_DIAS } from './pro/proCatalog';

function formatDate(iso: string | undefined): string | null {
  if (!iso) return null;
  return new Date(iso).toLocaleDateString('pt-BR');
}

function periodText(subscription: Subscription): string | null {
  if (subscription.status === 'trialing') {
    const until = formatDate(subscription.trialEnd);
    return until ? `Em teste até ${until}` : 'Em teste';
  }
  const until = formatDate(subscription.currentPeriodEnd);
  return until ? `Renova em ${until}` : null;
}

/** One place to manage every assinatura the account touches. Two levels:
 *  this top sheet is just "Jogador Pro" + one aggregate "Peladas Pro (N)"
 *  row — listing every owned pelada flat here got unreadable/felt like it'd
 *  break past a handful of peladas (dono's own complaint, 2026-08-18).
 *  Tapping the aggregate opens PeladasProList below with one row per
 *  pelada (name, status, renewal date, gerenciar). */
export function SubscriptionsHubModal({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { session } = useAuth();
  const { state, roleFor, cancelSubscription, resyncSubscription } = useAppState();
  const [managing, setManaging] = useState(false);
  const [manageTarget, setManageTarget] = useState<{ scope: 'pelada' | 'member'; scopeId: string; planLabel: string } | null>(null);
  const [peladasListOpen, setPeladasListOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const memberSub = session
    ? state.subscriptions.find((s) => s.scope === 'member' && s.scopeId === session.user.id)
    : undefined;
  const ownedPeladaSubs = state.peladas
    .filter((p) => roleFor(p.id) === 'dono')
    .map((p) => ({ pelada: p, subscription: state.subscriptions.find((s) => s.scope === 'pelada' && s.scopeId === p.id) }))
    .filter((row): row is { pelada: Pelada; subscription: Subscription } => row.subscription != null);

  function handleManage(scope: 'pelada' | 'member', scopeId: string, planLabel: string, subscription: Subscription | undefined) {
    const acao = resolveManageAction(subscription);
    if (acao === 'open-modal') {
      setManageTarget({ scope, scopeId, planLabel });
      return;
    }
    if (acao === 'play-store') {
      confirmAction(
        `${planLabel} pela Play Store`,
        'Quem cobra essa assinatura é o Google. O extrato e o cancelamento ficam na sua conta da Play Store.',
        'Abrir Play Store',
        () => void Linking.openURL(playStoreSubscriptionUrl(scope)),
      );
      return;
    }
    confirmAction(`${planLabel} liberado`, 'Esse acesso foi liberado manualmente, não é uma assinatura paga — não tem portal de cobrança pra gerenciar.', 'OK', () => {});
  }

  // Botão de cancelar direto na linha do plano, sem passar pelo modal de
  // extrato — pedido do dono (2026-08-20): com 2+ planos ativos, um botão
  // genérico escondido dentro de um modal compartilhado confundia sobre
  // qual assinatura ia ser cancelada. Cada linha cancela só a si mesma.
  function handleCancelRow(scope: 'pelada' | 'member', scopeId: string, planLabel: string, subscription: Subscription) {
    if (resolveManageAction(subscription) === 'play-store') {
      confirmAction(
        'Cancelar pela Play Store',
        'Essa assinatura é cobrada pelo Google. O cancelamento é feito na sua conta da Play Store — o acesso segue até o fim do período já pago.',
        'Abrir Play Store',
        () => void Linking.openURL(playStoreSubscriptionUrl(scope)),
      );
      return;
    }
    if (resolveManageAction(subscription) === 'comp-notice') {
      confirmAction(`${planLabel} liberado`, 'Esse acesso foi liberado manualmente, não é uma assinatura paga — não tem o que cancelar.', 'OK', () => {});
      return;
    }
    confirmAction(
      'Cancelar assinatura?',
      `Isso encerra ${planLabel}. Cobranças pendentes ou vencidas são removidas, e o acesso segue liberado até o fim do período já pago. Se a primeira cobrança tiver menos de ${ARREPENDIMENTO_DIAS} dias, ela é estornada automaticamente e o acesso encerra na hora.`,
      'Cancelar assinatura',
      async () => {
        setManaging(true);
        const error = await cancelSubscription(scope, scopeId);
        setManaging(false);
        if (error) confirmAction('Não deu', error, 'OK', () => {});
      },
      true
    );
  }

  async function handleSync(scope: 'pelada' | 'member', scopeId: string) {
    if (syncing) return;
    setSyncing(true);
    const error = await resyncSubscription(scope, scopeId);
    setSyncing(false);
    confirmAction(
      error ? 'Não deu' : 'Sincronizado',
      error ?? 'Encontramos e atualizamos sua assinatura.',
      'OK',
      () => {}
    );
  }

  const hasAnything = memberSub != null || ownedPeladaSubs.length > 0;

  return (
    <>
      <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
        <Pressable accessibilityRole="button" style={styles.backdrop} onPress={onClose}>
          <Pressable accessibilityRole="button" style={styles.sheet} onPress={(e) => e.stopPropagation()}>
            <View style={styles.header}>
              <Text accessibilityRole="header" style={styles.title}>Gerenciar assinaturas</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Fechar" onPress={onClose} hitSlop={10}>
                <Ionicons name="close" size={22} color={colors.textPrimary} />
              </Pressable>
            </View>
            {hasAnything ? (
              <View style={styles.list}>
                {memberSub && (
                  <View style={styles.row}>
                    <Pressable accessibilityRole="button"
                      style={styles.rowMainArea}
                      disabled={managing}
                      onPress={() => handleManage('member', session!.user.id, 'Jogador Pro', memberSub)}
                    >
                      <View style={styles.rowIcon}>
                        <Ionicons name="star" size={16} color={colors.primary} />
                      </View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={styles.rowTitle}>Jogador Pro</Text>
                        <Text style={styles.rowMeta}>{subscriptionStatusLabel(memberSub.status, memberSub.currentPeriodEnd)}</Text>
                      </View>
                    </Pressable>
                    {memberSub.status !== 'canceled' && (
                      <Pressable accessibilityRole="button" disabled={managing} onPress={() => handleCancelRow('member', session!.user.id, 'Jogador Pro', memberSub)} hitSlop={8}>
                        <Text style={styles.cancelLink}>Cancelar</Text>
                      </Pressable>
                    )}
                  </View>
                )}
                {ownedPeladaSubs.length > 0 && (
                  <Pressable accessibilityRole="button" style={styles.row} onPress={() => setPeladasListOpen(true)}>
                    <View style={styles.rowIcon}>
                      <Ionicons name="shield" size={16} color={colors.primary} />
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.rowTitle}>Peladas Pro</Text>
                      <Text style={styles.rowMeta}>
                        {ownedPeladaSubs.length} pelada{ownedPeladaSubs.length === 1 ? '' : 's'} com Pro
                      </Text>
                    </View>
                    <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
                  </Pressable>
                )}
              </View>
            ) : (
              <Text style={styles.empty}>Nenhuma assinatura pra gerenciar ainda.</Text>
            )}
            {managing && <ActivityIndicator color={colors.primary} style={{ marginTop: spacing.sm }} />}
            {session && (
              <Pressable accessibilityRole="button" style={styles.syncRow} disabled={syncing} onPress={() => handleSync('member', session.user.id)}>
                {syncing ? (
                  <ActivityIndicator size="small" color={colors.textMuted} />
                ) : (
                  <Ionicons name="refresh-outline" size={14} color={colors.textMuted} />
                )}
                <Text style={styles.syncText}>Já assinou o Jogador Pro e não apareceu aqui? Toque pra sincronizar</Text>
              </Pressable>
            )}
          </Pressable>
        </Pressable>
      </Modal>

      <Modal visible={peladasListOpen} transparent animationType="slide" onRequestClose={() => setPeladasListOpen(false)}>
        <Pressable accessibilityRole="button" style={styles.backdrop} onPress={() => setPeladasListOpen(false)}>
          <Pressable accessibilityRole="button" style={styles.sheet} onPress={(e) => e.stopPropagation()}>
            <View style={styles.header}>
              <Pressable accessibilityRole="button" onPress={() => setPeladasListOpen(false)} hitSlop={10} style={styles.backRow}>
                <Ionicons name="chevron-back" size={20} color={colors.textPrimary} />
                <Text accessibilityRole="header" style={styles.title}>Peladas Pro</Text>
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel="Fechar" onPress={() => setPeladasListOpen(false)} hitSlop={10}>
                <Ionicons name="close" size={22} color={colors.textPrimary} />
              </Pressable>
            </View>
            <ScrollView style={styles.peladasList}>
              {ownedPeladaSubs.map(({ pelada, subscription }) => (
                <View key={pelada.id} style={styles.peladaRow}>
                  <Pressable accessibilityRole="button"
                    style={styles.rowMainArea}
                    disabled={managing}
                    onPress={() => handleManage('pelada', pelada.id, `Pelada Pro · ${pelada.name}`, subscription)}
                  >
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.rowTitle} numberOfLines={1}>{pelada.name}</Text>
                      <Text style={styles.rowMeta}>
                        {subscriptionStatusLabel(subscription.status, subscription.currentPeriodEnd)}
                        {subscription.status !== 'canceled' && periodText(subscription) ? ` · ${periodText(subscription)}` : ''}
                      </Text>
                    </View>
                    <Text style={styles.manageLink}>Extrato</Text>
                  </Pressable>
                  {subscription.status !== 'canceled' && (
                    <Pressable accessibilityRole="button" disabled={managing} onPress={() => handleCancelRow('pelada', pelada.id, `Pelada Pro · ${pelada.name}`, subscription)} hitSlop={8}>
                      <Text style={styles.cancelLink}>Cancelar</Text>
                    </Pressable>
                  )}
                </View>
              ))}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      {manageTarget && (
        <SubscriptionManageModal
          visible
          onClose={() => setManageTarget(null)}
          scope={manageTarget.scope}
          scopeId={manageTarget.scopeId}
          planLabel={manageTarget.planLabel}
        />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end', alignItems: 'center' },
  sheet: {
    width: '100%',
    maxWidth: 480,
    backgroundColor: colors.surface,
    borderTopLeftRadius: radii.lg,
    borderTopRightRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    borderBottomWidth: 0,
    maxHeight: '80%',
    padding: spacing.lg,
    paddingBottom: spacing.lg + insetBarraInferior,
    gap: spacing.md,
  },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  backRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  title: { color: colors.textPrimary, fontSize: fontSizes.heading, fontWeight: '900' },
  list: { gap: spacing.sm },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    padding: spacing.sm,
  },
  rowMainArea: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minWidth: 0 },
  cancelLink: { color: colors.danger, fontSize: 12, fontWeight: '800', paddingHorizontal: 4 },
  rowIcon: {
    width: 34,
    height: 34,
    borderRadius: radii.md,
    backgroundColor: colors.primaryMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowTitle: { color: colors.textPrimary, fontSize: 14, fontWeight: '700' },
  rowMeta: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
  empty: { color: colors.textSecondary, fontSize: fontSizes.label, textAlign: 'center', paddingVertical: spacing.lg },
  peladasList: { maxHeight: 380 },
  peladaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  manageLink: { color: colors.primary, fontSize: 12, fontWeight: '800' },
  syncRow: { flexDirection: 'row', alignItems: 'center', gap: 6, justifyContent: 'center', paddingVertical: spacing.xs },
  syncText: { color: colors.textMuted, fontSize: fontSizes.caption, textAlign: 'center' },
});
