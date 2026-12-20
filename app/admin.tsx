import { lazy, Suspense } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { colors } from '@/src/theme/colors';

// Admin is the owner-only operations dashboard — only one user ever visits
// it. Splitting it into its own chunk means every other visitor doesn't pay
// for its weight in the main bundle — same pattern as matchday/roster.
const AdminScreenContent = lazy(() => import('@/src/components/AdminScreenContent'));

export default function AdminScreen() {
  return (
    <Suspense
      fallback={
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg }}>
          <ActivityIndicator color={colors.primary} />
        </View>
      }
    >
      <AdminScreenContent />
    </Suspense>
  );
}
