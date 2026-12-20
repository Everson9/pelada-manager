import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';

import { useAppState } from '@/src/state/AppStateContext';
import { AnimatedButton } from '@/src/components/AnimatedButton';
import { PRO_FEATURES, PRO_SCOPE_LABEL, TRIAL_DIAS, type ProScope } from '@/src/components/pro/proCatalog';
import { colors, radii, spacing } from '@/src/theme/colors';
import { fontSizes } from '@/src/theme/typography';

// A Asaas redireciona pra cá depois do checkout — o webhook que grava a
// assinatura de verdade chega assíncrono (geralmente em segundos, sem
// garantia de vencer essa tela), então isso só espera um pouco, atualiza
// uma vez, e segue de qualquer jeito em vez de ficar tentando pra sempre.
//
// scope vem na própria URL de retorno (asaas-checkout monta successUrl com
// ?scope=...) — sem isso essa tela sempre mandava pra /financeiro fixo,
// o que não fazia sentido nenhum pra quem assinou Jogador Pro.
export default function CheckoutSuccessScreen() {
  const { scope: scopeParam, app } = useLocalSearchParams<{ scope?: string; app?: string }>();
  const scope: ProScope = scopeParam === 'pelada' ? 'pelada' : 'member';
  const { state, refreshFromRemote } = useAppState();
  const [done, setDone] = useState(false);

  // `app=1`: quem assinou está no APK e esta página abriu no navegador de
  // dentro do app — a Asaas só aceita http(s) no retorno, então a volta pro
  // app tem que ser dada aqui. Sem isto a pessoa paga e fica presa numa aba.
  //
  // Duas formas, e as duas precisam existir. O Chrome BLOQUEIA navegação para
  // esquema externo disparada por JavaScript sem toque do usuário — e, ao
  // bloquear, trata o endereço como busca: foi assim que "acompanhar meu
  // pedido" caiu no Google em vez de voltar pro app (2026-08-28). Então a
  // tentativa automática fica (funciona em parte dos navegadores) e existe um
  // BOTÃO, cuja navegação carrega o gesto do usuário e não é bloqueada.
  const voltarParaOApp = useCallback(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    // `intent://` é o formato que o Android entende com o pacote declarado:
    // se o app não estiver instalado ele não vira busca, vai pra Play Store.
    const intent = `intent://checkout-success?scope=${scope}#Intent;scheme=peladascaffold;package=com.peladamanager.app;end`;
    window.location.href = /android/i.test(navigator.userAgent)
      ? intent
      : `peladascaffold://checkout-success?scope=${scope}`;
  }, [scope]);

  useEffect(() => {
    if (app !== '1') return;
    const timer = setTimeout(voltarParaOApp, 1500);
    return () => clearTimeout(timer);
  }, [app, voltarParaOApp]);

  useEffect(() => {
    const timer = setTimeout(async () => {
      await refreshFromRemote();
      setDone(true);
    }, 2500);
    return () => clearTimeout(timer);
  }, [refreshFromRemote]);

  // "grátis, nada foi cobrado" só vale quando REALMENTE houve trial. O teste
  // é uma vez por escopo: quem já assinou antes (mesmo tendo
  // cancelado) é cobrado na conclusão do checkout, e prometer o contrário faz
  // a pessoa achar que não pagou o que acabou de pagar.
  const emTrial = (state.subscriptions ?? []).some((s) => s.scope === scope && s.status === 'trialing');
  // No fluxo do APK esta página abre no navegador do sistema, onde geralmente
  // NÃO há sessão web: o refresh não traz `subscriptions`, `emTrial` fica
  // falso por falta de dado e a tela afirmava "Pagamento confirmado, a cobrança
  // se repete todo mês" para quem acabou de começar o teste grátis. Sem dado
  // nenhum, a tela não afirma nada sobre cobrança.
  const semDadosDaAssinatura = (state.subscriptions ?? []).every((s) => s.scope !== scope);

  const unlocked = Object.values(PRO_FEATURES).filter((f) => f.escopo === scope);

  return (
    <SafeAreaView style={styles.page}>
      <ScrollView contentContainerStyle={styles.content}>
        {done ? (
          <>
            <Ionicons name="checkmark-circle" size={56} color={colors.primary} />
            <Text accessibilityRole="header" style={styles.title}>Virou {PRO_SCOPE_LABEL[scope]}!</Text>
            <Text style={styles.hint}>
              {emTrial
                ? `${TRIAL_DIAS} dias grátis pra testar — nada foi cobrado ainda.`
                : semDadosDaAssinatura
                  ? 'Assinatura registrada. Os detalhes de cobrança aparecem no app.'
                  : 'Pagamento confirmado. A cobrança se repete todo mês até você cancelar.'}
            </Text>
            <View style={styles.list}>
              {unlocked.map((f) => (
                <View key={f.titulo} style={styles.listRow}>
                  <Ionicons name="checkmark" size={16} color={colors.primary} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.listTitle}>{f.titulo}</Text>
                    <Text style={styles.listBody}>{f.oQueFaz}</Text>
                  </View>
                </View>
              ))}
            </View>
            <AnimatedButton
              label={app === '1' ? 'Voltar para o app' : 'Continuar'}
              onPress={app === '1' ? voltarParaOApp : () => router.replace('/peladas')}
              style={{ marginTop: spacing.lg, alignSelf: 'stretch' }}
            />
          </>
        ) : (
          <>
            <ActivityIndicator size="large" color={colors.primary} />
            <Text accessibilityRole="header" style={styles.title}>Confirmando sua assinatura...</Text>
            <Text style={styles.hint}>Pode levar alguns segundos.</Text>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.bg },
  content: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, paddingHorizontal: spacing.xl, paddingVertical: spacing.xl },
  title: { color: colors.textPrimary, fontSize: 20, fontWeight: '900', textAlign: 'center' },
  hint: { color: colors.textSecondary, fontSize: fontSizes.label, textAlign: 'center' },
  list: { alignSelf: 'stretch', gap: spacing.sm, marginTop: spacing.md },
  listRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    padding: spacing.sm,
  },
  listTitle: { color: colors.textPrimary, fontSize: fontSizes.label, fontWeight: '800' },
  listBody: { color: colors.textSecondary, fontSize: 12, marginTop: 2, lineHeight: 16 },
});
