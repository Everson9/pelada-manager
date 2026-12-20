import { lazy, Suspense } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { colors } from '@/src/theme/colors';

// Tela de diretoria, alcançada só depois que uma rodada fecha — mesmo motivo
// das outras do Tribunal pra carregar em chunk próprio.
const MercadoAprovarContestacoesScreenContent = lazy(
  () => import('@/src/components/MercadoAprovarContestacoesScreenContent')
);

export default function AprovarContestacoesScreen() {
  return (
    <Suspense
      fallback={
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg }}>
          <ActivityIndicator color={colors.primary} />
        </View>
      }
    >
      <MercadoAprovarContestacoesScreenContent />
    </Suspense>
  );
}
