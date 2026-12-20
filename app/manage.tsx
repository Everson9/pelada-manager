import { lazy, Suspense } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { colors } from '@/src/theme/colors';

// Manage (promote/demote diretoria) is a diretoria-only, rarely-visited
// screen. Splitting it into its own chunk means everyone else doesn't pay
// for its weight in the main bundle — same pattern as matchday/roster.
const ManageScreenContent = lazy(() => import('@/src/components/ManageScreenContent'));

export default function ManageScreen() {
  return (
    <Suspense
      fallback={
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg }}>
          <ActivityIndicator color={colors.primary} />
        </View>
      }
    >
      <ManageScreenContent />
    </Suspense>
  );
}
