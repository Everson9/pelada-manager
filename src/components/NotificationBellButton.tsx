import { StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { IconButton } from './IconButton';
import { useNotifications } from '@/src/state/notifications';
import { colors } from '@/src/theme/colors';
import { fontSizes } from '@/src/theme/typography';

interface NotificationBellButtonProps {
  /** Scopes the badge count + destination feed to one pelada. Omit for the
   *  global (all-peladas) bell — see home screen (peladas.tsx). */
  peladaId?: string;
}

/** Bell icon + unread-count badge, routes to /notifications. Shared between
 *  roster.tsx and matchday.tsx headers (scoped) and peladas.tsx (global) —
 *  see m2.6b-notifications design.md. */
export function NotificationBellButton({ peladaId }: NotificationBellButtonProps) {
  const { unreadCount } = useNotifications(peladaId);

  return (
    <View style={styles.wrap}>
      <IconButton
        name="notifications-outline"
        onPress={() =>
          router.push(
            peladaId ? { pathname: '/notifications', params: { peladaId } } : '/notifications'
          )
        }
      />
      {unreadCount > 0 && (
        // `pointerEvents="none"`: a bolha fica POR CIMA do canto do botão, e
        // sem isso ela engolia o toque que caísse ali — o dedo acertava o
        // número e nada acontecia. Ela é informação, nunca alvo.
        <View style={styles.badge} pointerEvents="none">
          <Text style={styles.badgeText}>{unreadCount > 9 ? '9+' : unreadCount}</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'relative' },
  badge: {
    position: 'absolute',
    top: 2,
    right: 2,
    // 18 e não 16: o número subiu para 11px (piso de legibilidade) e a bolha
    // precisa acompanhar, senão o dígito encosta na borda.
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: colors.danger,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  badgeText: { color: colors.white, fontSize: fontSizes.caption, fontWeight: '800' },
});
