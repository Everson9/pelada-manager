import { lazy, Suspense } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { colors } from '@/src/theme/colors';

// Notifications is a rarely-visited-on-cold-start screen (push setup +
// notification feed). Splitting it into its own chunk means visitors who
// never open it don't pay for its weight in the main bundle — same pattern
// as matchday/roster.
const NotificationsScreenContent = lazy(() => import('@/src/components/NotificationsScreenContent'));

export default function NotificationsScreen() {
  return (
    <Suspense
      fallback={
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg }}>
          <ActivityIndicator color={colors.primary} />
        </View>
      }
    >
      <NotificationsScreenContent />
    </Suspense>
  );
}
