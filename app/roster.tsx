import { lazy, Suspense } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { colors } from '@/src/theme/colors';

// Roster is 44.4kB, one of the heaviest screens after matchday — splitting
// it means visitors who never leave peladas.tsx don't pay for its weight
// in the main bundle. Same pattern as matchday/minha-carta.
const RosterScreenContent = lazy(() => import('@/src/components/RosterScreenContent'));

export default function RosterScreen() {
  return (
    <Suspense
      fallback={
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg }}>
          <ActivityIndicator color={colors.primary} />
        </View>
      }
    >
      <RosterScreenContent />
    </Suspense>
  );
}
