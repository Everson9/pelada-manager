import { lazy, Suspense } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { colors } from '@/src/theme/colors';

// Matchday is one of the heaviest screens in the app (check-in, sorteio,
// live match clock/events). Splitting it into its own chunk means visitors
// who never reach match day (still on login/roster) don't pay for its
// weight in the main bundle — same pattern as minha-carta.
const MatchdayScreenContent = lazy(() => import('@/src/components/MatchdayScreenContent'));

export default function MatchDayScreen() {
  return (
    <Suspense
      fallback={
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg }}>
          <ActivityIndicator color={colors.primary} />
        </View>
      }
    >
      <MatchdayScreenContent />
    </Suspense>
  );
}
