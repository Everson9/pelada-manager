import { lazy, Suspense } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { colors } from '@/src/theme/colors';

// Peladas is a heavy screen (account security modals, subscription hub,
// join flow). Splitting it into its own chunk means visitors who never
// reach it don't pay for its weight in the main bundle — same pattern as
// matchday/roster.
const PeladasScreenContent = lazy(() => import('@/src/components/PeladasScreenContent'));

export default function PeladasScreen() {
  return (
    <Suspense
      fallback={
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg }}>
          <ActivityIndicator color={colors.primary} />
        </View>
      }
    >
      <PeladasScreenContent />
    </Suspense>
  );
}
