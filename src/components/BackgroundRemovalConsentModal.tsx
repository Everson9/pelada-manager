import { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Ionicons from '@expo/vector-icons/Ionicons';
import { colors, radii, spacing } from '@/src/theme/colors';
import { fontSizes } from '@/src/theme/typography';

const CONSENT_KEY = 'pelada-manager:bg-removal-consent:v1';

/** Once accepted on this device/browser, skip the warning on future uses —
 *  the model stays cached by the browser regardless, this just avoids
 *  nagging every single time. */
export async function hasAcceptedBackgroundRemovalDownload(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(CONSENT_KEY)) === 'true';
  } catch {
    return false;
  }
}

async function markAccepted(): Promise<void> {
  try {
    await AsyncStorage.setItem(CONSENT_KEY, 'true');
  } catch {
    // best-effort — worst case the warning shows again next time
  }
}

interface BackgroundRemovalConsentModalProps {
  visible: boolean;
  onCancel: () => void;
  onAccept: () => void;
}

/** Shown once before the ~180MB rembg model ever downloads (see
 *  backgroundRemoval.ts) — the user explicitly opts into the download
 *  instead of it happening silently on a possibly-metered connection. */
export function BackgroundRemovalConsentModal({ visible, onCancel, onAccept }: BackgroundRemovalConsentModalProps) {
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    if (!visible) return;
    setChecking(true);
    hasAcceptedBackgroundRemovalDownload().then((accepted) => {
      if (accepted) {
        setChecking(false);
        onAccept();
      } else {
        setChecking(false);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  if (!visible || checking) return null;

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onCancel}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <Ionicons name="cloud-download-outline" size={32} color={colors.primary} />
          <Text accessibilityRole="header" style={styles.title}>Baixar removedor de fundo</Text>
          <Text style={styles.body}>
            Pra tirar o fundo da foto, o app precisa baixar cerca de 180MB só nessa primeira vez
            (fica salvo no aparelho depois — próximas trocas de foto são rápidas). Se estiver com
            internet limitada, prefira fazer isso com wi-fi.
          </Text>
          <View style={styles.actions}>
            <Pressable accessibilityRole="button" style={styles.cancelBtn} onPress={onCancel}>
              <Text style={styles.cancelBtnText}>Cancelar</Text>
            </Pressable>
            <Pressable accessibilityRole="button"
              style={styles.confirmBtn}
              onPress={() => {
                markAccepted();
                onAccept();
              }}
            >
              <Text style={styles.confirmBtnText}>Baixar e continuar</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

/** Blocking overlay shown while the model downloads/runs — first use only
 *  takes noticeably longer (network) than later ones (already cached, so the
 *  bar just jumps straight to ~100% with no perceptible wait). Blocks the
 *  whole screen on purpose: nothing else should be tappable mid-download —
 *  same "loading até confirmado" pattern used everywhere else in the app. */
export function BackgroundRemovalProgressOverlay({
  visible,
  label,
  percent,
}: {
  visible: boolean;
  label: string;
  /** 0-100, or undefined for an indeterminate spinner (e.g. before the first
   *  progress callback fires). */
  percent?: number;
}) {
  if (!visible) return null;
  return (
    <Modal visible transparent animationType="fade">
      <View style={styles.backdrop}>
        <View style={styles.card}>
          {percent == null ? (
            <ActivityIndicator size="large" color={colors.primary} />
          ) : (
            <View style={styles.progressTrack}>
              <View style={[styles.progressFill, { width: `${Math.min(100, Math.max(0, percent))}%` }]} />
            </View>
          )}
          <Text style={styles.body}>
            {label}
            {percent != null ? ` (${Math.round(percent)}%)` : ''}
          </Text>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  progressTrack: { width: '100%', height: 8, borderRadius: 99, backgroundColor: colors.surfaceRaised, overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: 99, backgroundColor: colors.primary },
  backdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'center', alignItems: 'center', padding: spacing.lg },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    gap: spacing.sm,
    maxWidth: 360,
    width: '100%',
  },
  title: { color: colors.textPrimary, fontSize: 17, fontWeight: '800' },
  body: { color: colors.textSecondary, fontSize: fontSizes.label, textAlign: 'center', lineHeight: 18 },
  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm, width: '100%' },
  cancelBtn: { flex: 1, paddingVertical: 12, alignItems: 'center', borderRadius: radii.md, backgroundColor: colors.surfaceRaised },
  cancelBtnText: { color: colors.textSecondary, fontWeight: '700' },
  confirmBtn: { flex: 1, paddingVertical: 12, alignItems: 'center', borderRadius: radii.md, backgroundColor: colors.primary },
  confirmBtnText: { color: colors.bg, fontWeight: '800' },
});
