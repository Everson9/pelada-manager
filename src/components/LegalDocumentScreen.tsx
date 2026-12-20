import { WebAnalyticsBeacon } from '@/src/components/WebAnalyticsBeacon';
import { Pressable, SafeAreaView, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';

import { colors, radii, spacing } from '@/src/theme/colors';
import { fontSizes, typography } from '@/src/theme/typography';
import { useAuth } from '@/src/state/AuthContext';

type Section = { title: string; body: string };

/** `updatedAt` é obrigatório de propósito. A data ficou dois meses escrita à
 *  mão aqui dentro e envelheceu sem ninguém perceber — num documento legal, a
 *  data de vigência é conteúdo, não enfeite: é por ela que alguém sabe qual
 *  versão aceitou. Quem editar o texto é obrigado a olhar pra ela. */
/** Para onde o botão de voltar leva.
 *
 *  Estas duas telas são públicas (o Google exige que a política de privacidade
 *  seja alcançável sem login) mas também são abertas por DENTRO do app, a
 *  partir de Segurança da conta. O destino fixo em `/login` mandava quem já
 *  estava logado para a tela de entrada — saía da conta na prática, sem pedir.
 *  Agora o botão devolve a pessoa de onde ela veio, e só oferece o login para
 *  quem realmente não tem sessão. */
function useVoltar(): { rotulo: string; voltar: () => void } {
  const { session } = useAuth();
  if (!session) {
    return { rotulo: 'Voltar ao login', voltar: () => router.replace('/login' as never) };
  }
  return {
    rotulo: 'Voltar',
    voltar: () => (router.canGoBack() ? router.back() : router.replace('/' as never)),
  };
}

export function LegalDocumentScreen({ title, intro, updatedAt, sections }: { title: string; intro: string; updatedAt: string; sections: Section[] }) {
  const { rotulo, voltar } = useVoltar();

  return (
    <SafeAreaView style={styles.screen}>
      {/* Página pública: a política declara medição aqui, na inicial e nos termos. */}
      <WebAnalyticsBeacon />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Pressable onPress={voltar} style={styles.back} hitSlop={10} accessibilityRole="button" accessibilityLabel={rotulo}>
          <Ionicons name="arrow-back" size={18} color={colors.primary} />
          <Text style={styles.backText}>{rotulo}</Text>
        </Pressable>
        <View style={styles.card}>
          <Text style={styles.eyebrow}>PELADA MANAGER</Text>
          <Text accessibilityRole="header" style={styles.title}>{title}</Text>
          <Text style={styles.updated}>Última atualização: {updatedAt}</Text>
          <Text style={styles.intro}>{intro}</Text>
          {sections.map((section) => (
            <View key={section.title} style={styles.section}>
              <Text accessibilityRole="header" style={styles.sectionTitle}>{section.title}</Text>
              <Text style={styles.body}>{section.body}</Text>
            </View>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { width: '100%', maxWidth: 760, alignSelf: 'center', padding: spacing.xl, gap: spacing.lg },
  back: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: spacing.sm, paddingVertical: spacing.sm },
  backText: { color: colors.primary, fontSize: 14, fontWeight: '800' },
  card: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.borderStrong, borderRadius: radii.lg, padding: spacing.xl },
  eyebrow: { color: colors.primary, fontFamily: typography.displayBold, fontSize: fontSizes.label, letterSpacing: 1.2 },
  title: { color: colors.textPrimary, fontFamily: typography.display, fontSize: fontSizes.display, lineHeight: 38, marginTop: spacing.sm },
  updated: { color: colors.textMuted, fontSize: 12, marginTop: spacing.sm },
  intro: { color: colors.textSecondary, fontSize: fontSizes.body, lineHeight: 22, marginTop: spacing.xl },
  section: { marginTop: spacing.xl, gap: spacing.sm },
  sectionTitle: { color: colors.textPrimary, fontFamily: typography.displayBold, fontSize: 22 },
  body: { color: colors.textSecondary, fontSize: 14, lineHeight: 21 },
});
