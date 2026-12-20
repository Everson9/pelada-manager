import { lazy, Suspense } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { colors } from '@/src/theme/colors';

// Financeiro (Caixa) is a heavy, PRO-only screen. Splitting it into its own
// chunk means visitors who never open it don't pay for its weight in the
// main bundle — same pattern as minha-carta.
const FinanceiroScreenContent = lazy(() => import('@/src/components/FinanceiroScreenContent'));

export default function FinanceiroScreen() {
  return (
    <Suspense
      fallback={
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg }}>
          <ActivityIndicator color={colors.primary} />
        </View>
      }
    >
      <FinanceiroScreenContent />
    </Suspense>
  );
}
