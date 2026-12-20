import { lazy, Suspense } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { colors } from '@/src/theme/colors';

// Vetar is a Tribunal sub-screen only reached after a round finishes —
// splitting it into its own chunk means visitors who never get there don't
// pay for its weight in the main bundle — same pattern as matchday/roster.
const MercadoVetarScreenContent = lazy(() => import('@/src/components/MercadoVetarScreenContent'));

export default function VetarScreen() {
  return (
    <Suspense
      fallback={
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg }}>
          <ActivityIndicator color={colors.primary} />
        </View>
      }
    >
      <MercadoVetarScreenContent />
    </Suspense>
  );
}
