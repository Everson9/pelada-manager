import { Redirect } from 'expo-router';
import { lazy, Suspense } from 'react';
import { View, ActivityIndicator, Platform, StyleSheet } from 'react-native';

import { colors } from '@/src/theme/colors';
import { useAuth } from '@/src/state/AuthContext';
import { useAppState } from '@/src/state/AppStateContext';

// A landing só existe no navegador e só para quem ainda não entrou. Carregada
// sob demanda para não pesar o pacote de quem já tem sessão — que é todo mundo
// depois da primeira visita.
const LandingScreenContent = lazy(() =>
  import('@/src/components/LandingScreenContent').then((m) => ({ default: m.LandingScreenContent }))
);

export default function IndexGate() {
  const { session, loaded: authLoaded } = useAuth();
  const { state, activeEvent, loaded } = useAppState();

  if (!authLoaded || !loaded) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  // Sem sessão: no navegador, a porta da rua é a landing — quem chega pelo nome
  // do app precisa saber o que ele faz antes de ver um formulário pedindo email.
  // No aparelho, não: quem abriu o APK já baixou, já foi convencido, e mostrar
  // propaganda para ele é fazê-lo tocar duas vezes para chegar no login.
  if (!session) {
    if (Platform.OS !== 'web') return <Redirect href="/login" />;
    return (
      <Suspense fallback={<View style={styles.loading}><ActivityIndicator color={colors.primary} /></View>}>
        <LandingScreenContent />
      </Suspense>
    );
  }

  // No pelada yet (or none selected) → Home (peladas.tsx), where the user picks
  // a pelada, joins one (invite/code), creates a new one, or edits their profile
  // — never straight into "create a pelada" (that used to strand a
  // first-time/invited user who has no pelada of their own yet).
  if (state.peladas.length === 0 || !state.activePeladaId || !activeEvent) {
    return <Redirect href="/peladas" />;
  }

  return <Redirect href={activeEvent.started ? '/matchday' : '/roster'} />;
}

const styles = StyleSheet.create({
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg },
});
