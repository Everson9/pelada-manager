import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, Text, View } from 'react-native';
import * as Updates from 'expo-updates';

import { colors, radii, spacing } from '@/src/theme/colors';
import { typography } from '@/src/theme/typography';

const CHECK_TIMEOUT_MS = 5_000;
const DOWNLOAD_TIMEOUT_MS = 15_000;

function withTimeout<T>(promise: Promise<T>, milliseconds: number): Promise<T | null> {
  return Promise.race([
    promise,
    new Promise<null>((resolve) => setTimeout(() => resolve(null), milliseconds)),
  ]);
}

/**
 * Checks in the background on every native launch. If a compatible OTA update
 * exists, the user only sees this short transition while it downloads and the
 * app reloads directly into the new version. No manual close/reopen needed.
 */
export function AppUpdateGate() {
  const [installing, setInstalling] = useState(false);

  useEffect(() => {
    if (Platform.OS === 'web' || !Updates.isEnabled) return;
    let active = true;

    void (async () => {
      try {
        const check = await withTimeout(Updates.checkForUpdateAsync(), CHECK_TIMEOUT_MS);
        if (!active || !check?.isAvailable) return;

        setInstalling(true);
        const fetched = await withTimeout(Updates.fetchUpdateAsync(), DOWNLOAD_TIMEOUT_MS);
        if (active && fetched) await Updates.reloadAsync();
      } catch {
        // Updates are an enhancement. Never prevent the app from opening if
        // the network or update service is temporarily unavailable.
      } finally {
        if (active) setInstalling(false);
      }
    })();

    return () => { active = false; };
  }, []);

  if (!installing) return null;

  return (
    <View style={styles.scrim} pointerEvents="auto">
      <View style={styles.card}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text accessibilityRole="header" style={styles.title}>Atualizando o Pelada Manager</Text>
        <Text style={styles.subtitle}>Só um instante, estamos preparando a versão mais recente.</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  scrim: { ...StyleSheet.absoluteFill, zIndex: 1000, elevation: 1000, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: colors.bg },
  card: { width: '100%', maxWidth: 390, alignItems: 'center', gap: spacing.sm, padding: spacing.xl, backgroundColor: colors.surface, borderColor: colors.borderStrong, borderWidth: 1, borderRadius: radii.lg },
  title: { color: colors.textPrimary, fontFamily: typography.displayBold, fontSize: 26, textAlign: 'center', marginTop: spacing.sm },
  subtitle: { color: colors.textSecondary, lineHeight: 20, textAlign: 'center' },
});
