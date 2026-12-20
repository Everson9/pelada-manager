import { lazy, Suspense } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { colors } from '@/src/theme/colors';

// Create-event is only opened by a small subset of visitors (creating a new
// pelada). Splitting it into its own chunk means everyone else doesn't pay
// for its weight in the main bundle — same pattern as matchday/roster.
const CreateEventScreenContent = lazy(() => import('@/src/components/CreateEventScreenContent'));

export default function CreateEventScreen() {
  return (
    <Suspense
      fallback={
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg }}>
          <ActivityIndicator color={colors.primary} />
        </View>
      }
    >
      <CreateEventScreenContent />
    </Suspense>
  );
}
