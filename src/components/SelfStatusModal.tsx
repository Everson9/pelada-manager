import { ActivityIndicator, Modal, Pressable, StyleSheet, Text } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { colors, radii, spacing } from '@/src/theme/colors';
import { insetBarraInferior } from '@/src/theme/insets';
import type { PlayerStatus } from '@/src/state/types';
import { statusVocabulary, type StatusVocabulary } from '@/src/lib/statusVocabulary';
import { fontSizes } from '@/src/theme/typography';

interface SelfStatusModalProps {
  visible: boolean;
  status: PlayerStatus | null;
  busy: boolean;
  /** Falso numa pelada sem valor configurado: lá não há pagamento a aguardar. */
  peladaCobra?: boolean;
  capacityText?: string;
  priorityText?: string;
  /** Fase 2: only shown when the pelada has convites habilitados. */
  guestsRemaining?: number;
  onClose: () => void;
  onConfirm: () => void;
  onDesist: () => void;
  onInviteGuest?: () => void;
}

function statusLabel(status: PlayerStatus | null, vocab: StatusVocabulary): string {
  if (status === 'confirmado') return vocab.confirmado;
  if (status === 'confirmou') return vocab.aguardandoDetalhe;
  if (status === 'desistiu') return 'Você marcou que não vai';
  return 'Você ainda não confirmou';
}

export function SelfStatusModal({
  visible,
  status,
  busy,
  peladaCobra = true,
  capacityText,
  priorityText,
  guestsRemaining,
  onClose,
  onConfirm,
  onDesist,
  onInviteGuest,
}: SelfStatusModalProps) {
  const isIn = status === 'confirmou' || status === 'confirmado';
  const isOut = status === 'desistiu';

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable accessibilityRole="button" style={styles.backdrop} onPress={onClose}>
        <Pressable accessibilityRole="button" style={styles.card} onPress={(e) => e.stopPropagation()}>
          <Text accessibilityRole="header" style={styles.title}>Minha participação</Text>
          <Text style={styles.status}>{statusLabel(status, statusVocabulary(peladaCobra))}</Text>
          {capacityText && <Text style={styles.hint}>{capacityText}</Text>}
          {priorityText && <Text style={styles.hint}>{priorityText}</Text>}

          <Pressable accessibilityRole="button"
            style={[styles.option, styles.optionIn, isIn && styles.optionActive]}
            disabled={busy || isIn}
            onPress={onConfirm}
          >
            {busy ? (
              <ActivityIndicator size="small" color={colors.primary} />
            ) : (
              <Ionicons name="checkmark-circle-outline" size={22} color={isIn ? colors.bg : colors.primary} />
            )}
            <Text style={[styles.optionText, isIn && styles.optionTextActive]}>Tô dentro</Text>
          </Pressable>

          <Pressable accessibilityRole="button"
            style={[styles.option, styles.optionOut, isOut && styles.optionActiveOut]}
            disabled={busy || isOut}
            onPress={onDesist}
          >
            <Ionicons name="close-circle-outline" size={22} color={isOut ? colors.bg : colors.danger} />
            <Text style={[styles.optionText, styles.optionTextOut, isOut && styles.optionTextActive]}>
              Tô fora
            </Text>
          </Pressable>

          {onInviteGuest && guestsRemaining != null && (
            <Pressable accessibilityRole="button"
              style={[styles.inviteRow, guestsRemaining <= 0 && styles.inviteRowDisabled]}
              onPress={onInviteGuest}
              disabled={guestsRemaining <= 0}
            >
              <Ionicons name="person-add-outline" size={20} color={guestsRemaining <= 0 ? colors.textMuted : colors.primary} />
              <Text style={[styles.inviteText, guestsRemaining <= 0 && { color: colors.textMuted }]}>
                Convidar alguém {guestsRemaining > 0 ? `(${guestsRemaining} ${guestsRemaining === 1 ? 'disponível' : 'disponíveis'})` : '(limite atingido)'}
              </Text>
            </Pressable>
          )}

          <Pressable accessibilityRole="button" style={styles.cancelButton} onPress={onClose}>
            <Text style={styles.cancelButtonText}>Fechar</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: colors.overlay,
    justifyContent: 'flex-end',
  },
  card: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: spacing.xl,
    paddingBottom: spacing.xl + insetBarraInferior,
    gap: 10,
    borderWidth: 1,
    borderColor: colors.border,
  },
  title: { color: colors.textPrimary, fontSize: fontSizes.heading, fontWeight: '800' },
  status: { color: colors.textSecondary, fontSize: 14, marginBottom: 4 },
  hint: { color: colors.textMuted, fontSize: 12 },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: radii.md,
    borderWidth: 1,
    paddingVertical: 14,
    paddingHorizontal: spacing.md,
    marginTop: spacing.sm,
  },
  optionIn: { borderColor: colors.primary, backgroundColor: colors.primaryMuted },
  optionOut: { borderColor: colors.danger, backgroundColor: colors.dangerMuted },
  optionActive: { backgroundColor: colors.primary },
  optionActiveOut: { backgroundColor: colors.danger },
  optionText: { color: colors.primary, fontSize: fontSizes.body, fontWeight: '700' },
  optionTextOut: { color: colors.danger },
  optionTextActive: { color: colors.bg },
  inviteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 12,
    paddingHorizontal: spacing.md,
    marginTop: spacing.sm,
  },
  inviteRowDisabled: { opacity: 0.6 },
  inviteText: { color: colors.primary, fontSize: 14, fontWeight: '700' },
  cancelButton: { alignItems: 'center', paddingVertical: spacing.md },
  cancelButtonText: { color: colors.textMuted, fontSize: 14 },
});
