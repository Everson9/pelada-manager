import { DarkTheme, DefaultTheme, ThemeProvider } from 'expo-router/react-navigation';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { Platform } from 'react-native';
import { BarlowCondensed_700Bold } from '@expo-google-fonts/barlow-condensed/700Bold';
import { BarlowCondensed_800ExtraBold } from '@expo-google-fonts/barlow-condensed/800ExtraBold';
import { Rajdhani_700Bold } from '@expo-google-fonts/rajdhani/700Bold';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import 'react-native-reanimated';

import { useColorScheme } from '@/hooks/use-color-scheme';
import { AuthProvider } from '@/src/state/AuthContext';
import { ProfileProvider } from '@/src/state/ProfileContext';
import { AppStateProvider } from '@/src/state/AppStateContext';
import { FeedbackProvider } from '@/src/state/FeedbackContext';
import { PushPromptProvider } from '@/src/state/PushPromptContext';
import { InstallPrompt } from '@/src/components/InstallPrompt';
import { ConfirmationDialog } from '@/src/components/ConfirmationDialog';
import { QuickNavFab } from '@/src/components/QuickNavFab';
import { PushAutoRefresh } from '@/src/components/PushAutoRefresh';
import { AquisicaoTracker } from '@/src/components/AquisicaoTracker';
import { LegacyEmailExpiryGate } from '@/src/components/LegacyEmailExpiryGate';
import { PendingInviteGate } from '@/src/components/PendingInviteGate';
import { ConviteLinkGate } from '@/src/components/ConviteLinkGate';
import { AppUpdateGate } from '@/src/components/AppUpdateGate';
import { OfflineBanner } from '@/src/components/OfflineBanner';
import { AppErrorBoundary, UnhandledRejectionReporter } from '@/src/components/AppErrorBoundary';
import { WebViewport } from '@/src/components/WebViewport';
import { EscolhaDePapelGate } from '@/src/components/EscolhaDePapelGate';
import { GuiaDeUso } from '@/src/components/GuiaDeUso';

function AppShell() {
  const colorScheme = useColorScheme();

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <AppErrorBoundary>
      <AuthProvider>
        <ProfileProvider>
        <AppStateProvider>
          <FeedbackProvider>
          <PushPromptProvider>
          <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
            {/* No navegador tudo que é do app vive dentro de uma coluna: as
                telas foram desenhadas para a mão e esticar não é adaptar.
                Os overlays entram junto de propósito — o FAB ancorado no canto
                do monitor, longe da coluna, é o mesmo defeito com outro nome. */}
            <WebViewport>
            <Stack screenOptions={{ headerShown: false }}>
              <Stack.Screen name="index" />
              <Stack.Screen name="login" />
              <Stack.Screen name="reset-password" />
              <Stack.Screen name="privacy" />
              <Stack.Screen name="terms" />
              <Stack.Screen name="create-event" />
              <Stack.Screen name="roster" />
              <Stack.Screen name="matchday" />
              <Stack.Screen name="peladas" />
              <Stack.Screen name="admin" />
            </Stack>
            <InstallPrompt />
            <ConfirmationDialog />
            <QuickNavFab />
            <PushAutoRefresh />
            <AquisicaoTracker />
            <AppUpdateGate />
            <OfflineBanner />
            <LegacyEmailExpiryGate />
            <PendingInviteGate />
            <ConviteLinkGate />
            {/* Primeiro uso: a pergunta vem antes do guia de propósito — é ela
                que decide por qual fila de dicas a pessoa começa. */}
            <EscolhaDePapelGate />
            <GuiaDeUso />
            <UnhandledRejectionReporter />
            </WebViewport>
            <StatusBar style="auto" />
          </ThemeProvider>
          </PushPromptProvider>
          </FeedbackProvider>
        </AppStateProvider>
        </ProfileProvider>
      </AuthProvider>
      </AppErrorBoundary>
    </GestureHandlerRootView>
  );
}

/** Teto da espera pela fonte antes de mostrar o app assim mesmo. 2s é mais que
 *  o dobro do que a fonte local leva; quem estoura isso é falha, não lentidão. */
const TETO_ESPERA_FONTE_MS = 2000;

// Fora do componente de propósito: precisa valer antes do primeiro render, e
// dentro do corpo rodaria tarde demais. Falha (splash já escondida) é benigna.
if (Platform.OS !== 'web') {
  SplashScreen.preventAutoHideAsync().catch(() => {});
}

export default function RootLayout() {
  // Expo's font loader is cross-platform. Render the shell immediately so a
  // slow font request never blocks authentication or leaves a blank screen;
  // React Native Web swaps to the intended fonts as soon as they are ready.
  // Só as três de fato referenciadas: BarlowCondensed nas duas entradas de
  // `typography.ts` e Rajdhani_700Bold na PlayerCard. As variantes 500Medium
  // e 600SemiBold eram baixadas na abertura (≈274KB) sem nenhum componente
  // pedir por elas.
  const [fontesProntas] = useFonts({
    BarlowCondensed_700Bold,
    BarlowCondensed_800ExtraBold,
    Rajdhani_700Bold,
  });

  // No NATIVO a splash fica de pé até a fonte chegar; na web, nada muda.
  //
  // O comentário acima continua valendo — a fonte não pode bloquear a
  // autenticação nem pintar tela branca. Mas no app instalado o preço dessa
  // escolha aparecia na primeira tela que a pessoa vê: o primeiro render usava
  // a fonte do sistema e trocava pela Barlow Condensed, que é bem mais
  // estreita, então o login nascia desalinhado e "se ajeitava" sozinho (o dono
  // relatou em 14/09 achando que era o Turnstile — o captcha só demora o mesmo
  // tanto). Segurar a splash resolve sem desfazer a decisão: quem espera é uma
  // tela de marca, não uma tela quebrada.
  //
  // O teto de tempo não é enfeite: sem ele, uma fonte que nunca carrega deixa
  // o app preso na splash para sempre.
  useEffect(() => {
    if (Platform.OS === 'web') return;
    if (fontesProntas) {
      SplashScreen.hideAsync().catch(() => {});
      return;
    }
    const teto = setTimeout(() => SplashScreen.hideAsync().catch(() => {}), TETO_ESPERA_FONTE_MS);
    return () => clearTimeout(teto);
  }, [fontesProntas]);

  return <AppShell />;
}
