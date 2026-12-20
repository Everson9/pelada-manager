import { lazy, Suspense } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { colors } from '@/src/theme/colors';

// Notas-recebidas is a Jogador Pro-only Tribunal sub-screen reached only
// after a round finishes — splitting it into its own chunk means visitors
// who never get there don't pay for its weight in the main bundle — same
// pattern as matchday/roster.
const MercadoNotasRecebidasScreenContent = lazy(() => import('@/src/components/MercadoNotasRecebidasScreenContent'));

export default function NotasRecebidasScreen() {
  return (
    <Suspense
      fallback={
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg }}>
          <ActivityIndicator color={colors.primary} />
        </View>
      }
    >
      <MercadoNotasRecebidasScreenContent />
    </Suspense>
  );
}
