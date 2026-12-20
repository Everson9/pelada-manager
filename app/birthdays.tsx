import { lazy, Suspense } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { colors } from '@/src/theme/colors';

// Birthdays is a rarely-visited-on-cold-start screen. Splitting it into its
// own chunk means visitors who never open it don't pay for its weight in
// the main bundle — same pattern as matchday/roster.
const BirthdaysScreenContent = lazy(() => import('@/src/components/BirthdaysScreenContent'));

export default function BirthdaysScreen() {
  return (
    <Suspense
      fallback={
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg }}>
          <ActivityIndicator color={colors.primary} />
        </View>
      }
    >
      <BirthdaysScreenContent />
    </Suspense>
  );
}
