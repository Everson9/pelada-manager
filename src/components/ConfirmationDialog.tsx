import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { registerConfirmationPresenter, type ConfirmationRequest } from '@/src/lib/confirm';
import { colors, radii, spacing } from '@/src/theme/colors';
import { fontSizes } from '@/src/theme/typography';

/** Shared, lightweight replacement for browser/native alert confirmation dialogs. */
export function ConfirmationDialog() {
  const [request, setRequest] = useState<ConfirmationRequest | null>(null);

  useEffect(() => registerConfirmationPresenter(setRequest), []);

  function dismiss() {
    setRequest(null);
  }

  function confirm() {
    const action = request?.onConfirm;
    dismiss();
    action?.();
  }

  if (!request) return null;
  const isNotice = request.confirmLabel === 'OK';

  return (
    <Modal visible transparent animationType="fade" onRequestClose={dismiss}>
      <Pressable accessibilityRole="button" style={styles.backdrop} onPress={dismiss}>
        <Pressable accessibilityRole="button" style={styles.card} onPress={(event) => event.stopPropagation()}>
          <View style={[styles.accent, request.destructive && styles.accentDanger]} />
          <Text accessibilityRole="header" style={styles.title}>{request.title}</Text>
          <Text style={styles.message}>{request.message}</Text>
          <View style={styles.actions}>
            {!isNotice && (
              <Pressable accessibilityRole="button" style={styles.cancelButton} onPress={dismiss}>
                <Text style={styles.cancelText}>{request.cancelLabel ?? 'Cancelar'}</Text>
              </Pressable>
            )}
            <Pressable accessibilityRole="button"
              style={[styles.confirmButton, request.destructive && styles.confirmDanger, isNotice && styles.noticeButton]}
              onPress={confirm}
            >
              <Text style={[styles.confirmText, request.destructive && styles.confirmDangerText]}>{request.confirmLabel}</Text>
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: colors.overlay, alignItems: 'center', justifyContent: 'center', padding: spacing.xl },
  card: { width: '100%', maxWidth: 380, backgroundColor: colors.surface, borderRadius: radii.lg, padding: spacing.lg, borderWidth: 1, borderColor: colors.borderStrong, overflow: 'hidden' },
  accent: { position: 'absolute', left: 0, top: 0, right: 0, height: 4, backgroundColor: colors.primary },
  accentDanger: { backgroundColor: colors.danger },
  title: { color: colors.textPrimary, fontSize: fontSizes.heading, fontWeight: '800', marginTop: 4 },
  message: { color: colors.textSecondary, fontSize: 14, lineHeight: 20, marginTop: spacing.sm },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm, marginTop: spacing.lg },
  cancelButton: { paddingVertical: 12, paddingHorizontal: 16 },
  cancelText: { color: colors.textSecondary, fontWeight: '700' },
  confirmButton: { backgroundColor: colors.primary, borderRadius: radii.md, paddingVertical: 12, paddingHorizontal: 18 },
  noticeButton: { minWidth: 84, alignItems: 'center' },
  confirmDanger: { backgroundColor: colors.dangerBg, borderWidth: 1, borderColor: colors.danger },
  confirmText: { color: colors.bg, fontWeight: '800' },
  confirmDangerText: { color: colors.danger },
});
