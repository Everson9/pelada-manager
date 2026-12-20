import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';

import { supabase } from '@/src/lib/supabase';
import { colors, spacing } from '@/src/theme/colors';

// Opened only from the native app (see minha-carta.tsx's "editar no site"
// button) — background removal for the card photo only runs in a browser
// (WASM), so native hands off to the web version instead of reimplementing
// it. access_token/refresh_token come from the native session so the person
// doesn't have to log in again here. Tokens riding in the URL is a known
// wrinkle (referrer/history), acceptable for this app's threat model since
// it's a same-account deep link the user triggered themselves, not a
// shareable link — never log or persist the raw query string past this call.
export default function AuthHandoffScreen() {
  const { access_token, refresh_token, next } = useLocalSearchParams<{
    access_token?: string;
    refresh_token?: string;
    next?: string;
  }>();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      if (!access_token || !refresh_token) {
        setError('Link inválido — abra "Editar foto no site" de novo pelo app.');
        return;
      }
      const { error: sessionError } = await supabase.auth.setSession({
        access_token,
        refresh_token,
      });
      if (sessionError) {
        setError('Não foi possível entrar automaticamente. Faça login normalmente.');
        return;
      }
      // `//site.externo` começa com '/' e NÃO é caminho interno: é URL
      // protocol-relative, exatamente o redirecionamento aberto que esta
      // guarda existe para barrar.
      const destinoInterno = next && next.startsWith('/') && !next.startsWith('//');
      router.replace((destinoInterno ? next : '/minha-carta') as never);
    })();
  }, [access_token, refresh_token, next]);

  return (
    <SafeAreaView style={styles.page}>
      <View style={styles.content}>
        {error ? (
          <>
            <Ionicons name="alert-circle-outline" size={48} color={colors.danger} />
            <Text accessibilityRole="header" style={styles.title}>{error}</Text>
          </>
        ) : (
          <>
            <ActivityIndicator size="large" color={colors.primary} />
            <Text accessibilityRole="header" style={styles.title}>Entrando...</Text>
          </>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.bg },
  content: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, padding: spacing.xl },
  title: { color: colors.textPrimary, fontSize: 16, fontWeight: '700', textAlign: 'center' },
});
