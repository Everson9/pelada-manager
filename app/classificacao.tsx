import { lazy, Suspense } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { colors } from '@/src/theme/colors';

// Classificacao (skill ratings) is a diretoria-only, PRO-gated screen most
// visitors never open. Splitting it into its own chunk means it doesn't add
// to the main bundle weight — same pattern as matchday/roster.
const ClassificacaoScreenContent = lazy(() => import('@/src/components/ClassificacaoScreenContent'));

export default function ClassificacaoScreen() {
  return (
    <Suspense
      fallback={
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg }}>
          <ActivityIndicator color={colors.primary} />
        </View>
      }
    >
      <ClassificacaoScreenContent />
    </Suspense>
  );
}
