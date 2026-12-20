import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { colors, radii, spacing } from '@/src/theme/colors';
import { fontSizes, typography } from '@/src/theme/typography';

const PRESET_REASONS = ['Trabalho', 'Viagem', 'Lesão/Saúde', 'Imprevisto'];

interface LeaveReasonModalProps {
  visible: boolean;
  playerName: string;
  onConfirm: (motivo: string | undefined) => void;
  onClose: () => void;
}

/** Confirms marking someone "Tô fora" and optionally captures why — a preset
 *  chip or free text via "Outro". Motivo is optional: closing without
 *  picking one still lets the confirm go through with no reason recorded. */
export function LeaveReasonModal({ visible, playerName, onConfirm, onClose }: LeaveReasonModalProps) {
  const [selected, setSelected] = useState<string | null>(null);
  const [customOpen, setCustomOpen] = useState(false);
  const [customText, setCustomText] = useState('');

  function reset() {
    setSelected(null);
    setCustomOpen(false);
    setCustomText('');
  }

  function handleClose() {
    reset();
    onClose();
  }

  function handleConfirm() {
    const motivo = customOpen ? customText.trim() || undefined : selected ?? undefined;
    reset();
    onConfirm(motivo);
  }

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={handleClose}>
      <Pressable accessibilityRole="button" style={styles.backdrop} onPress={handleClose}>
        <Pressable accessibilityRole="button" style={styles.card} onPress={(e) => e.stopPropagation()}>
          <Text accessibilityRole="header" style={styles.title}>Tô fora</Text>
          <Text style={styles.subtitle}>
            {playerName} vai sair da lista desta rodada. Quer dizer o motivo? (opcional)
          </Text>

          <View style={styles.chipsRow}>
            {PRESET_REASONS.map((reason) => {
              const active = !customOpen && selected === reason;
              return (
                <Pressable accessibilityRole="button"
                  key={reason}
                  style={[styles.chip, active && styles.chipActive]}
                  onPress={() => {
                    setCustomOpen(false);
                    setSelected(reason);
                  }}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>{reason}</Text>
                </Pressable>
              );
            })}
            <Pressable accessibilityRole="button"
              style={[styles.chip, customOpen && styles.chipActive]}
              onPress={() => {
                setSelected(null);
                setCustomOpen(true);
              }}
            >
              <Text style={[styles.chipText, customOpen && styles.chipTextActive]}>Outro</Text>
            </Pressable>
          </View>

          {customOpen && (
            <TextInput
              style={styles.input}
              value={customText}
              onChangeText={setCustomText}
              placeholder="Diga o motivo"
              placeholderTextColor={colors.textMuted}
              autoFocus
            />
          )}

          <Pressable accessibilityRole="button" style={styles.confirmButton} onPress={handleConfirm}>
            <Text style={styles.confirmButtonText}>Confirmar saída</Text>
          </Pressable>
          <Pressable accessibilityRole="button" style={styles.cancelButton} onPress={handleClose}>
            <Text style={styles.cancelButtonText}>Cancelar</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'center', padding: spacing.xl },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    padding: spacing.lg,
    gap: 10,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  title: { color: colors.textPrimary, fontFamily: typography.display, fontSize: fontSizes.title, letterSpacing: 0.15 },
  subtitle: { color: colors.textSecondary, fontSize: fontSizes.label, lineHeight: 18, marginBottom: 4 },
  chipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: {
    borderRadius: radii.pill,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bg,
  },
  chipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  chipTextActive: { color: colors.bg },
  input: {
    backgroundColor: colors.bg,
    borderRadius: radii.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: fontSizes.body,
    color: colors.textPrimary,
    borderWidth: 1,
    borderColor: colors.border,
  },
  confirmButton: {
    backgroundColor: colors.danger,
    borderRadius: radii.md,
    paddingVertical: 13,
    alignItems: 'center',
    marginTop: spacing.sm,
  },
  confirmButtonText: { color: colors.textPrimary, fontWeight: '800', fontSize: fontSizes.body },
  cancelButton: { paddingVertical: 10, alignItems: 'center' },
  cancelButtonText: { color: colors.textMuted, fontWeight: '700' },
});
