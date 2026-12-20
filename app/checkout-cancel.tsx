import { useCallback, useEffect } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';

import { AnimatedButton } from '@/src/components/AnimatedButton';
import { colors, spacing } from '@/src/theme/colors';
import { fontSizes } from '@/src/theme/typography';

// Espelha o `checkout-success`, e por um motivo concreto: quem desiste do
// pagamento no APK também está numa aba do navegador aberta pelo app, e não
// numa tela do app. O `router.replace('/financeiro')` acontecia ali dentro,
// onde geralmente não há sessão web — a pessoa desistia da assinatura e caía
// na tela de login do site, sem botão nenhum de volta. E o `scope` vinha na
// URL desde sempre: quem cancelava Jogador Pro ia parar no Financeiro da
// pelada, que não tem nada a ver.
export default function CheckoutCancelScreen() {
  const { scope: scopeParam, app } = useLocalSearchParams<{ scope?: string; app?: string }>();
  const scope = scopeParam === 'pelada' ? 'pelada' : 'member';
  const noApp = app === '1';

  const voltarParaOApp = useCallback(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    // Mesmo par de formas do `checkout-success`: `intent://` no Android (não
    // vira busca quando o app não está instalado) e o esquema direto no resto.
    const intent = `intent://peladas#Intent;scheme=peladascaffold;package=com.peladamanager.app;end`;
    window.location.href = /android/i.test(navigator.userAgent) ? intent : 'peladascaffold://peladas';
  }, []);

  useEffect(() => {
    if (noApp) {
      // A tentativa automática funciona em parte dos navegadores; o botão
      // abaixo cobre o resto, porque carrega o gesto do usuário.
      const timer = setTimeout(voltarParaOApp, 1500);
      return () => clearTimeout(timer);
    }
    const timer = setTimeout(
      () => router.replace((scope === 'pelada' ? '/financeiro' : '/peladas') as never),
      1200
    );
    return () => clearTimeout(timer);
  }, [noApp, scope, voltarParaOApp]);

  return (
    <SafeAreaView style={styles.page}>
      <View style={styles.content}>
        <Ionicons name="close-circle-outline" size={56} color={colors.textMuted} />
        <Text accessibilityRole="header" style={styles.title}>Assinatura não concluída</Text>
        <Text style={styles.hint}>Nenhuma cobrança foi feita.</Text>
        {noApp && (
          <View style={styles.acao}>
            <AnimatedButton label="Voltar para o app" onPress={voltarParaOApp} />
          </View>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.bg },
  content: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, paddingHorizontal: spacing.xl },
  title: { color: colors.textPrimary, fontSize: fontSizes.heading, fontWeight: '800', textAlign: 'center' },
  hint: { color: colors.textSecondary, fontSize: fontSizes.label, textAlign: 'center' },
  acao: { alignSelf: 'stretch', marginTop: spacing.md },
});
