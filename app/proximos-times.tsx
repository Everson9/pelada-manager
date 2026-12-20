import { lazy, Suspense } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { colors } from '@/src/theme/colors';

// Mesmo padrão de matchday/roster/goleiros: a fila de próximos times é uma
// tela visitada no meio do jogo, não na abertura do app, então ela não precisa
// pesar no bundle de quem nunca chega lá.
const ProximosTimesScreenContent = lazy(() => import('@/src/components/ProximosTimesScreenContent'));

export default function ProximosTimesScreen() {
  return (
    <Suspense
      fallback={
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg }}>
          <ActivityIndicator color={colors.primary} />
        </View>
      }
    >
      <ProximosTimesScreenContent />
    </Suspense>
  );
}
