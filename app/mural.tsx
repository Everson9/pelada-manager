import { lazy, Suspense } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { colors } from '@/src/theme/colors';

// Mural is a PRO-gated, rarely-visited screen (composer + announcements
// feed). Splitting it into its own chunk means visitors who never open it
// don't pay for its weight in the main bundle — same pattern as matchday.
const MuralScreenContent = lazy(() => import('@/src/components/MuralScreenContent'));

export default function MuralScreen() {
  return (
    <Suspense
      fallback={
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg }}>
          <ActivityIndicator color={colors.primary} />
        </View>
      }
    >
      <MuralScreenContent />
    </Suspense>
  );
}
