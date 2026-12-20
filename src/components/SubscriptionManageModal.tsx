import { useState } from 'react';
import { ActivityIndicator, Linking, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';

import { useAppState } from '@/src/state/AppStateContext';
import { useSubscriptionPayments } from '@/src/state/subscriptionPayments';
import { confirmAction } from '@/src/lib/confirm';
import { isSubscriptionLive } from '@/src/state/proEntitlement';
import { subscriptionStatusLabel } from '@/src/lib/subscriptionManage';
import { colors, radii, spacing } from '@/src/theme/colors';
import { insetBarraInferior } from '@/src/theme/insets';
import { fontSizes } from '@/src/theme/typography';
import { ARREPENDIMENTO_DIAS } from './pro/proCatalog';

const STATUS_LABEL: Record<string, string> = {
  PENDING: 'Aguardando pagamento',
  CONFIRMED: 'Confirmado',
  RECEIVED: 'Pago',
  OVERDUE: 'Vencido',
  REFUNDED: 'Reembolsado',
  DELETED: 'Cancelado',
};

function formatBRL(value: number): string {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function formatDate(iso: string | null): string {
  if (!iso) return '—';
  return new Date(`${iso}T00:00:00`).toLocaleDateString('pt-BR');
}

/** Extrato + cancelamento self-service — só existe pra assinatura
 *  `provider='asaas'` (a Stripe usa `openBillingPortal`, página hospedada
 *  própria). Pedido do dono (2026-08-18): cancelar tem que ser tão fácil
 *  quanto assinar, e o usuário precisa conseguir ver o histórico de cobrança
 *  sem sair do app. */
export function SubscriptionManageModal({
  visible,
  onClose,
  scope,
  scopeId,
  planLabel,
}: {
  visible: boolean;
  onClose: () => void;
  scope: 'pelada' | 'member';
  scopeId: string;
  planLabel: string;
}) {
  const { state, cancelSubscription } = useAppState();
  const { payments, loading } = useSubscriptionPayments(scope, scopeId);
  const [canceling, setCanceling] = useState(false);

  const subscription = state.subscriptions.find((s) => s.scope === scope && s.scopeId === scopeId);

  function handleCancel() {
    confirmAction(
      'Cancelar assinatura?',
      `Isso encerra ${planLabel}. Cobranças pendentes ou vencidas dessa assinatura são removidas — o que já foi pago continua no seu extrato. Se você ainda está no teste grátis, não há cobrança nenhuma para devolver. Se você já foi cobrado e a primeira cobrança tem menos de ${ARREPENDIMENTO_DIAS} dias, o valor é estornado automaticamente.`,
      'Cancelar assinatura',
      async () => {
        setCanceling(true);
        const error = await cancelSubscription(scope, scopeId);
        setCanceling(false);
        if (error) {
          confirmAction('Não deu', error, 'OK', () => {});
          return;
        }
        onClose();
      },
      true
    );
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable accessibilityRole="button" style={styles.backdrop} onPress={onClose}>
        <Pressable accessibilityRole="button" style={styles.sheet} onPress={(e) => e.stopPropagation()}>
          <View style={styles.header}>
            <Text accessibilityRole="header" style={styles.title}>{planLabel}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Fechar" onPress={onClose} hitSlop={10}>
              <Ionicons name="close" size={22} color={colors.textPrimary} />
            </Pressable>
          </View>

          {subscription && (
            <View style={styles.statusRow}>
              <Ionicons
                name={isSubscriptionLive(subscription) ? 'checkmark-circle' : 'alert-circle'}
                size={16}
                color={isSubscriptionLive(subscription) ? colors.primary : colors.danger}
              />
              <Text style={styles.statusText}>{subscriptionStatusLabel(subscription.status, subscription.currentPeriodEnd)}</Text>
            </View>
          )}

          <Text style={styles.sectionLabel}>EXTRATO</Text>
          <ScrollView style={styles.list}>
            {loading ? (
              <ActivityIndicator size="small" color={colors.primary} style={{ marginTop: spacing.md }} />
            ) : payments.length === 0 ? (
              <Text style={styles.emptyText}>Nenhuma cobrança gerada ainda.</Text>
            ) : (
              payments.map((p) => (
                <View key={p.id} style={styles.paymentRow}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.paymentDate}>{formatDate(p.dueDate)}</Text>
                    <Text style={styles.paymentStatus}>{STATUS_LABEL[p.status] ?? p.status}</Text>
                  </View>
                  <Text style={styles.paymentValue}>{formatBRL(p.value)}</Text>
                  {p.invoiceUrl && (
                    <Pressable accessibilityRole="button" accessibilityLabel="Ver fatura" onPress={() => Linking.openURL(p.invoiceUrl!)} hitSlop={8} style={styles.invoiceButton}>
                      <Ionicons name="receipt-outline" size={16} color={colors.primary} />
                    </Pressable>
                  )}
                </View>
              ))
            )}
          </ScrollView>

          {subscription?.provider === 'asaas' && subscription.status !== 'canceled' && (
            <Pressable accessibilityRole="button" style={styles.cancelButton} onPress={handleCancel} disabled={canceling}>
              {canceling ? (
                <ActivityIndicator size="small" color={colors.danger} />
              ) : (
                <Text style={styles.cancelButtonText}>Cancelar assinatura</Text>
              )}
            </Pressable>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radii.lg,
    borderTopRightRadius: radii.lg,
    borderTopWidth: 1,
    borderColor: colors.border,
    maxHeight: '80%',
    padding: spacing.lg,
    paddingBottom: spacing.lg + insetBarraInferior,
    gap: spacing.sm,
  },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { color: colors.textPrimary, fontSize: fontSizes.heading, fontWeight: '900' },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.surfaceRaised,
    borderRadius: radii.md,
    padding: spacing.sm,
  },
  statusText: { color: colors.textPrimary, fontSize: fontSizes.label, fontWeight: '700' },
  sectionLabel: { color: colors.textMuted, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 1.2, marginTop: spacing.xs },
  list: { maxHeight: 260 },
  emptyText: { color: colors.textSecondary, fontSize: fontSizes.label, textAlign: 'center', paddingVertical: spacing.lg },
  paymentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  paymentDate: { color: colors.textPrimary, fontSize: fontSizes.label, fontWeight: '700' },
  paymentStatus: { color: colors.textMuted, fontSize: fontSizes.caption, marginTop: 1 },
  paymentValue: { color: colors.textPrimary, fontSize: fontSizes.label, fontWeight: '800' },
  invoiceButton: { padding: 4 },
  cancelButton: { alignItems: 'center', paddingVertical: spacing.md, marginTop: spacing.xs },
  cancelButtonText: { color: colors.danger, fontSize: fontSizes.label, fontWeight: '800' },
});
