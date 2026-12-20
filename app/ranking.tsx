import { lazy, Suspense } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { colors } from '@/src/theme/colors';

// Ranking is a heavy, PRO-only screen (season calendar, podium, carousel).
// Splitting it into its own chunk means visitors who never open it don't
// pay for its weight in the main bundle — same pattern as minha-carta.
const RankingScreenContent = lazy(() => import('@/src/components/RankingScreenContent'));

export default function RankingScreen() {
  return (
    <Suspense
      fallback={
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg }}>
          <ActivityIndicator color={colors.primary} />
        </View>
      }
    >
      <RankingScreenContent />
    </Suspense>
  );
}
