import { useEffect } from 'react';
import { Platform } from 'react-native';

import { useAuth } from '@/src/state/AuthContext';
import { isPushSupported, subscribeToPush } from '@/src/lib/push';
import { getNativePushPermissionStatus } from '@/src/lib/pushNative';

/** Silently re-registers push on every app load if notification permission
 *  was already granted before — subscribeToPush's requestPermission() is a
 *  no-op returning 'granted' instantly when it's already granted, so this
 *  never shows a prompt or bothers the user. Without this, a subscription
 *  the browser quietly invalidated (rotated endpoint, long inactivity —
 *  happens sometimes, browsers don't guarantee a push subscription lasts
 *  forever) just stayed dead: nothing re-registered it until the user
 *  thought to revisit the rarely-opened Notifications screen and press
 *  "Ativar notificações" again. Renders nothing — pure side effect. */
export function PushAutoRefresh() {
  const { session } = useAuth();

  useEffect(() => {
    if (!session || !isPushSupported()) return;
    (async () => {
      const granted =
        Platform.OS === 'web'
          ? typeof Notification !== 'undefined' && Notification.permission === 'granted'
          : (await getNativePushPermissionStatus()) === 'granted';
      if (granted) subscribeToPush(session.user.id);
    })();
  }, [session]);

  return null;
}
