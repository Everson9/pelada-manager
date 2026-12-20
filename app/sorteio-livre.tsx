import { lazy, Suspense } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { colors } from '@/src/theme/colors';

// Mesmo padrão das outras telas secundárias: quem nunca abre o sorteio na hora
// não paga o peso dele no bundle inicial.
const SorteioLivreScreenContent = lazy(() => import('@/src/components/SorteioLivreScreenContent'));

export default function SorteioLivreScreen() {
  return (
    <Suspense
      fallback={
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg }}>
          <ActivityIndicator color={colors.primary} />
        </View>
      }
    >
      <SorteioLivreScreenContent />
    </Suspense>
  );
}
