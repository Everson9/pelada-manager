import { useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';

import { colors, radii, spacing } from '@/src/theme/colors';
import { fontSizes } from '@/src/theme/typography';

// The Chrome/Android "app is installable" event (not in the standard TS DOM lib).
interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const DISMISS_KEY = 'pwa-install-dismissed';

function isStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const mql = window.matchMedia?.('(display-mode: standalone)').matches;
  // iOS Safari exposes navigator.standalone instead of the display-mode query.
  const iosStandalone = (window.navigator as unknown as { standalone?: boolean }).standalone;
  return Boolean(mql || iosStandalone);
}

function isIOS(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  const iDevice = /iphone|ipad|ipod/i.test(ua);
  // iPadOS 13+ reports as Mac; detect via touch points.
  const iPadOS = /macintosh/i.test(ua) && (navigator.maxTouchPoints ?? 0) > 1;
  return iDevice || iPadOS;
}

/**
 * Web-only banner nudging the user to install the PWA — because on mobile the
 * browser's own "install" affordance is buried in a menu. Renders nothing on
 * native, when already installed, or once the user has dismissed it.
 *
 * - Android/Chromium: captures `beforeinstallprompt` and installs in one tap.
 * - iOS Safari: no such event exists (Apple restriction), so we show the manual
 *   "Compartilhar → Adicionar à Tela de Início" instructions instead.
 */
export function InstallPrompt() {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [showIOSHelp, setShowIOSHelp] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  // O banner é absoluto no rodapé e OPACO: enquanto vive, esconde e intercepta
  // o que estiver embaixo (cobriu o "Entrar com código" no dogfood de 28/08).
  // Convite que não foi aceito em alguns segundos não precisa morar na tela —
  // ele se recolhe sozinho e volta no próximo carregamento.
  const [expirou, setExpirou] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setExpirou(true), 12000);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    if (isStandalone()) return;
    if (window.localStorage?.getItem(DISMISS_KEY)) {
      setDismissed(true);
      return;
    }

    function onBeforeInstall(e: Event) {
      e.preventDefault(); // stop Chrome's mini-infobar; we drive our own UI
      setDeferred(e as BeforeInstallPromptEvent);
    }
    window.addEventListener('beforeinstallprompt', onBeforeInstall);

    // iOS never fires beforeinstallprompt — offer manual instructions instead.
    if (isIOS()) setShowIOSHelp(true);

    // If the app gets installed (either via our button or the browser UI), hide.
    function onInstalled() {
      setDeferred(null);
      setShowIOSHelp(false);
    }
    window.addEventListener('appinstalled', onInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  async function handleInstall() {
    if (!deferred) return;
    await deferred.prompt();
    await deferred.userChoice;
    setDeferred(null);
  }

  function handleDismiss() {
    setDismissed(true);
    if (typeof window !== 'undefined') window.localStorage?.setItem(DISMISS_KEY, '1');
  }

  if (Platform.OS !== 'web' || dismissed || expirou) return null;
  const androidReady = deferred !== null;
  if (!androidReady && !showIOSHelp) return null;

  return (
    <View style={styles.wrap} pointerEvents="box-none">
      <View style={styles.card}>
        <View style={styles.iconBadge}>
          <Ionicons name="download-outline" size={22} color={colors.primary} />
        </View>

        <View style={styles.body}>
          <Text accessibilityRole="header" style={styles.title}>Instalar o app</Text>
          {androidReady ? (
            <Text style={styles.subtitle} numberOfLines={2}>
              Adicione à tela inicial para abrir como um app.
            </Text>
          ) : (
            <Text style={styles.subtitle} numberOfLines={3}>
              Toque em <Text style={styles.strong}>Compartilhar</Text> e depois em{' '}
              <Text style={styles.strong}>Adicionar à Tela de Início</Text>.
            </Text>
          )}
        </View>

        {androidReady && (
          <Pressable accessibilityRole="button" style={styles.installBtn} onPress={handleInstall} hitSlop={6}>
            <Text style={styles.installBtnText}>Instalar</Text>
          </Pressable>
        )}

        <Pressable accessibilityRole="button" accessibilityLabel="Dispensar aviso de instalação" style={styles.closeBtn} onPress={handleDismiss} hitSlop={10}>
          <Ionicons name="close" size={20} color={colors.textMuted} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    padding: spacing.md,
    zIndex: 1000,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.lg,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
    // Soft lift off the content behind it (web-only component, so shadow is fine).
    shadowColor: colors.shadow,
    shadowOpacity: 0.35,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    maxWidth: 520,
    alignSelf: 'center',
    width: '100%',
  },
  iconBadge: {
    width: 40,
    height: 40,
    borderRadius: radii.pill,
    backgroundColor: colors.primaryMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: { flex: 1 },
  title: { color: colors.textPrimary, fontSize: fontSizes.body, fontWeight: '800' },
  subtitle: { color: colors.textSecondary, fontSize: fontSizes.label, marginTop: 2 },
  strong: { color: colors.textPrimary, fontWeight: '700' },
  installBtn: {
    backgroundColor: colors.primary,
    borderRadius: radii.md,
    paddingVertical: 10,
    paddingHorizontal: 16,
  },
  installBtnText: { color: colors.bg, fontWeight: '800', fontSize: 14 },
  closeBtn: { padding: 2 },
});
