/**
 * 404 do produto.
 *
 * Sem este arquivo o Expo Router serve a tela de DESENVOLVIMENTO ("Unmatched
 * Route", em inglês, com link pro sitemap de rotas) — foi o que o dogfood de
 * 28/08 encontrou em produção (ISSUE-002/003). Existindo a rota `+not-found`,
 * o app responde com a própria cara e um caminho de volta.
 */
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';

import { colors, radii, spacing } from '@/src/theme/colors';
import { fontSizes } from '@/src/theme/typography';

export default function NotFoundScreen() {
  return (
    <SafeAreaView style={styles.page}>
      <View style={styles.content}>
        <Ionicons name="football-outline" size={56} color={colors.textMuted} />
        <Text accessibilityRole="header" style={styles.title}>Essa página não existe</Text>
        <Text style={styles.hint}>A bola saiu de campo — o endereço que você abriu não leva a lugar nenhum.</Text>
        <Pressable
          accessibilityRole="button"
          style={styles.button}
          onPress={() => router.replace('/peladas' as never)}
        >
          <Text style={styles.buttonText}>Voltar pras minhas peladas</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.bg },
  content: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, paddingHorizontal: spacing.xl },
  title: { color: colors.textPrimary, fontSize: fontSizes.heading, fontWeight: '800', textAlign: 'center' },
  hint: { color: colors.textSecondary, fontSize: fontSizes.label, textAlign: 'center' },
  button: { marginTop: spacing.md, backgroundColor: colors.primary, borderRadius: radii.md, paddingVertical: spacing.sm, paddingHorizontal: spacing.xl },
  buttonText: { color: colors.bg, fontSize: 14, fontWeight: '800' },
});
