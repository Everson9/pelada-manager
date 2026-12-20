import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';

import { IconButton } from '@/src/components/IconButton';
import { NotificationBellButton } from '@/src/components/NotificationBellButton';
import { NavMenuDrawer } from '@/src/components/NavMenuDrawer';
import { RoundQuickNavSheet } from '@/src/components/RoundQuickNavSheet';
import { buildTribunalNavMenuItems, buildTribunalRoundNavItems } from '@/src/state/useTribunalRound';
import type { PeladaEvent } from '@/src/state/types';
import { colors, spacing } from '@/src/theme/colors';
import { typography } from '@/src/theme/typography';

interface TribunalScreenHeaderProps {
  title: string;
  subtitle?: string;
  peladaId: string;
  canManage: boolean;
  activeEvent: PeladaEvent | null;
  /** Present when viewing a PAST round from Histórico — swaps back-target
   *  and the hamburger's contents to that round's own quick nav (Resumo/
   *  Votação/Partidas/Vencedores/Notas recebidas) instead of the full app menu. */
  historyId?: string;
  /** Which of this history round's own screens is currently showing —
   *  'resumo' | 'votacao' | 'partidas' | 'vencedores' | 'notas-recebidas'.
   *  Only meaningful alongside historyId: highlights the active item in the
   *  round quick-nav sheet, and — since Resumo IS that round's landing page —
   *  sends the back button to /history instead of back to itself (pushing to
   *  its own route was a no-op that looked like a stuck button). */
  roundNavKey?: string;
  /** Whether THIS round's (the current one, not a history one) voting window
   *  has closed — only meaningful when historyId is absent. Drives whether
   *  the hamburger's "Marcar pelada" item explains itself instead of
   *  silently bouncing back here (see roster.tsx's matching redirect guard). */
  votingClosed?: boolean;
}

/** Shared header for every /mercado/* screen — back goes to the Tribunal menu
 *  (not straight to /peladas, unlike the menu screen's own header), same
 *  bell every other screen has. The ☰ button opens two DIFFERENT things on
 *  purpose: the full app menu (side drawer) for the current round, or a
 *  bottom sheet scoped to just that past round's own tabs when browsing
 *  History — visually distinct so the two don't get confused for each other. */
export function TribunalScreenHeader({ title, subtitle, peladaId, canManage, activeEvent, historyId, roundNavKey, votingClosed }: TribunalScreenHeaderProps) {
  const [navMenuOpen, setNavMenuOpen] = useState(false);
  const rosterLocked = !activeEvent && votingClosed === false;
  const backHref = historyId
    ? roundNavKey === 'resumo'
      ? '/history'
      : `/mercado/resumo?historyId=${historyId}`
    : '/mercado';
  return (
    <>
      <View style={styles.headerRow}>
        <IconButton name="arrow-back-outline" onPress={() => router.replace(backHref as never)} />
        <View style={{ flex: 1 }}>
          <Text accessibilityRole="header" style={styles.title} numberOfLines={1}>{title}</Text>
          {!!subtitle && (
            <Text style={styles.subtitle} numberOfLines={1}>
              {subtitle}
            </Text>
          )}
        </View>
        <NotificationBellButton peladaId={peladaId} />
        <IconButton name={historyId ? 'apps-outline' : 'menu-outline'} onPress={() => setNavMenuOpen(true)} />
      </View>
      {historyId ? (
        <RoundQuickNavSheet
          visible={navMenuOpen}
          activeKey={roundNavKey}
          items={buildTribunalRoundNavItems(historyId, () => setNavMenuOpen(false))}
          onClose={() => setNavMenuOpen(false)}
        />
      ) : (
        <NavMenuDrawer
          visible={navMenuOpen}
          items={buildTribunalNavMenuItems(canManage, activeEvent, () => setNavMenuOpen(false), rosterLocked)}
          onClose={() => setNavMenuOpen(false)}
        />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
  },
  title: { fontSize: 19, fontWeight: '800', color: colors.textPrimary, fontFamily: typography.displayBold, letterSpacing: 0 },
  subtitle: { fontSize: 12, color: colors.textSecondary, marginTop: 1 },
});
