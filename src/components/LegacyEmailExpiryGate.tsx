import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, AppState, KeyboardAvoidingView, Linking, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { useAuth } from '@/src/state/AuthContext';
import { colors, radii, spacing } from '@/src/theme/colors';
import { TECLADO_EM_MODAL } from '@/src/lib/tecladoEmModal';
import { fontSizes, typography } from '@/src/theme/typography';
import { AnimatedButton } from '@/src/components/AnimatedButton';
import { supabase } from '@/src/lib/supabase';
import { SUPPORT_EMAIL } from '@/src/lib/support';
import { deveTrancar, type MigracaoEmailLegado as LegacyMigration } from '@/src/lib/emailLegado';

export function LegacyEmailExpiryGate() {
  const { session, loaded, requestLegacyEmailMigration, signOut } = useAuth();
  const [migration, setMigration] = useState<LegacyMigration | null>(null);
  const [newEmail, setNewEmail] = useState('');
  const [saving, setSaving] = useState(false);
  // Success and failure used to share one state and one red style, so "we sent
  // the link" looked like a rejection on a screen the user cannot leave.
  const [notice, setNotice] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
  const currentUserId = session?.user.id;

  const releituraDoEstado = useCallback(async () => {
    if (!currentUserId) return;
    const { data } = await supabase
      .from('legacy_email_migrations')
      .select('status,grace_ends_at')
      .eq('user_id', currentUserId)
      .maybeSingle();
    // Limpar quando `completed` é o ponto: a versão anterior só SETAVA, então
    // um estado já resolvido no servidor nunca desfazia o modal aqui.
    setMigration(data && data.status !== 'completed' ? (data as LegacyMigration) : null);
  }, [currentUserId]);

  useEffect(() => {
    if (!currentUserId) {
      setMigration(null);
      return;
    }
    void releituraDoEstado();
  }, [currentUserId, releituraDoEstado]);

  const deadlinePassed = deveTrancar(migration, Date.now());

  /** A saída deste modal acontece FORA dele.
   *
   *  A confirmação é um link que a Edge Function abre no navegador — muitas
   *  vezes o do celular, com o app aberto do lado, ou o do celular enquanto o
   *  app está aberto no computador. Quando ela conclui, o servidor grava
   *  `completed`, mas este componente lia o estado uma vez só, na montagem:
   *  quem fazia tudo certo continuava preso até matar e reabrir o app.
   *
   *  Enquanto o modal estiver de pé, então, ele relê: ao voltar para o
   *  primeiro plano (que cobre "confirmei no navegador e voltei") e a cada 10
   *  segundos (que cobre "confirmei no outro aparelho"). Só roda para quem já
   *  está trancado, o que é um conjunto pequeno e temporário, e para no
   *  instante em que a conta é liberada. */
  useEffect(() => {
    if (!deadlinePassed) return;
    const relogio = setInterval(() => { void releituraDoEstado(); }, 10_000);
    const inscricao = AppState.addEventListener('change', (estado) => {
      if (estado === 'active') void releituraDoEstado();
    });
    return () => {
      clearInterval(relogio);
      inscricao.remove();
    };
  }, [deadlinePassed, releituraDoEstado]);

  if (!loaded || !session || !deadlinePassed) return null;

  async function handleSubmit() {
    if (saving) return;
    setSaving(true);
    setNotice(null);
    const requestError = await requestLegacyEmailMigration(newEmail);
    setSaving(false);
    if (requestError) return setNotice({ kind: 'error', text: requestError });
    // "no novo email" was wrong for the common case: most of these accounts are
    // confirming the address they already have, not moving to another one.
    setNotice({ kind: 'success', text: 'Enviamos a confirmação. Abra o link no email que você digitou para liberar o acesso. O link vale por 1 hora — se expirar, é só pedir outro aqui. Esta tela sai sozinha assim que a confirmação chegar.' });
  }

  return (
    <Modal visible transparent animationType="fade" onRequestClose={() => {}}>
      {/* The card grew past one screen on small phones once it explained the
          same-address case and offered support, and the keyboard covers the
          input on top of that. This is the one modal a user cannot dismiss to
          escape either problem, so it scrolls and lifts like the finance
          sheets already do. */}
      <KeyboardAvoidingView style={styles.scrim} behavior={TECLADO_EM_MODAL}>
        <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        <View style={styles.card}>
          <Text style={styles.eyebrow}>SEGURANÇA DA CONTA</Text>
          <Text accessibilityRole="header" style={styles.title}>Confirme seu email para continuar</Text>
          {/* The old copy ("Atualize seu email" / "contato@exemplo.com") read as a demand
              for a different address, so anyone who already had a real one saw no way
              out. Typing the same address is a supported path — the Edge Function only
              rejects an address that belongs to another account. */}
          <Text style={styles.subtitle}>O prazo para validar o email desta conta terminou. Digite seu email e abra o link que enviarmos para liberar o acesso.</Text>
          <Text style={styles.hint}>Já usa um email de verdade nesta conta? Digite ele mesmo e confirme — não precisa trocar de endereço.</Text>
          <TextInput style={styles.input} value={newEmail} onChangeText={setNewEmail} placeholder="contato@exemplo.com" placeholderTextColor={colors.textMuted} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} textContentType="emailAddress" />
          {notice && <Text style={notice.kind === 'success' ? styles.success : styles.error}>{notice.text}</Text>}
          <AnimatedButton label="Enviar confirmação" loading={saving} disabled={saving} onPress={handleSubmit} style={{ marginTop: spacing.sm }} />
          <Pressable accessibilityRole="button" disabled={saving} onPress={() => void signOut()} style={styles.signOut}>
            {saving ? <ActivityIndicator color={colors.textMuted} /> : <Text style={styles.signOutText}>Sair da conta</Text>}
          </Pressable>
          <Text style={styles.helper}>Depois de confirmar, o acesso é liberado sozinho — pode confirmar em outro aparelho.</Text>
          {/* Last resort. Every other exit from this modal depends on a link
              arriving; when it does not — mail rejected, address owned by another
              account of theirs — the only remaining action was signing out, which
              locks them away from their own pelada. */}
          <Pressable accessibilityRole="button" onPress={() => void Linking.openURL(`mailto:${SUPPORT_EMAIL}`)} style={styles.support}>
            <Text style={styles.supportText}>Travou? Escreva para {SUPPORT_EMAIL}</Text>
          </Pressable>
        </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: 'rgba(0, 10, 23, 0.94)' },
  scrollContent: { flexGrow: 1, justifyContent: 'center', padding: 22 },
  card: { maxWidth: 470, width: '100%', alignSelf: 'center', backgroundColor: colors.surface, borderColor: colors.borderStrong, borderWidth: 1, borderRadius: radii.lg, padding: spacing.lg },
  eyebrow: { color: colors.primary, fontWeight: '900', fontSize: 12, letterSpacing: 1 },
  title: { color: colors.textPrimary, fontFamily: typography.displayBold, fontSize: 29, marginTop: spacing.sm },
  subtitle: { color: colors.textSecondary, lineHeight: 20, marginTop: spacing.sm },
  hint: { color: colors.textMuted, fontSize: fontSizes.label, lineHeight: 18, marginTop: spacing.sm, marginBottom: spacing.md },
  input: { color: colors.textPrimary, backgroundColor: colors.bg, borderColor: colors.borderStrong, borderWidth: 1, borderRadius: radii.md, paddingHorizontal: spacing.md, paddingVertical: 13, marginTop: spacing.sm },
  error: { color: colors.primary, lineHeight: 19, marginTop: spacing.md },
  success: { color: colors.textSecondary, lineHeight: 19, marginTop: spacing.md },
  signOut: { alignItems: 'center', paddingTop: spacing.md },
  signOutText: { color: colors.textMuted, fontWeight: '800' },
  helper: { color: colors.textMuted, fontSize: fontSizes.caption, lineHeight: 15, textAlign: 'center', marginTop: spacing.sm },
  support: { alignItems: 'center', paddingTop: spacing.md },
  supportText: { color: colors.textMuted, fontSize: 12, lineHeight: 17, textAlign: 'center', textDecorationLine: 'underline' },
});
