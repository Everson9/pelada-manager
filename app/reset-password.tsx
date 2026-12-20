import { useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';

import { AnimatedButton } from '@/src/components/AnimatedButton';
import { TurnstileWidget, type TurnstileWidgetHandle } from '@/src/components/TurnstileWidget';
import { passwordValidationError } from '@/src/lib/password';
import { useAuth } from '@/src/state/AuthContext';
import { colors, radii, spacing } from '@/src/theme/colors';
import { fontSizes, typography } from '@/src/theme/typography';

const TURNSTILE_SITE_KEY = process.env.EXPO_PUBLIC_TURNSTILE_SITE_KEY;

export default function ResetPasswordScreen() {
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  const { session, loaded, emRecuperacaoDeSenha, requestPasswordReset, signOut, updatePassword } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passwordConfirmation, setPasswordConfirmation] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const turnstileRef = useRef<TurnstileWidgetHandle>(null);

  // Duas provas de que a pessoa chegou por um link de RECUPERAÇÃO: o nosso
  // `?mode=update` e o sinal do próprio Supabase (evento `PASSWORD_RECOVERY`
  // no web, `type=recovery` no deep link nativo) — este último cobre o redirect
  // que perde a query, que era o motivo do fallback antigo.
  //
  // O fallback antigo era `!!session`: QUALQUER sessão viva virava o
  // formulário de nova senha, e `updatePassword` não pede a senha atual. Num
  // aparelho destravado e emprestado por um minuto, abrir /reset-password
  // trocava a senha da conta. Sessão comum agora não basta.
  const isUpdate = mode === 'update' || emRecuperacaoDeSenha;

  async function handleRequest() {
    if (!email.trim()) {
      setError('Informe seu email.');
      return;
    }
    if (TURNSTILE_SITE_KEY && !captchaToken) {
      setError('Aguarde a verificação de segurança terminar de carregar.');
      return;
    }
    const tokenForThisAttempt = captchaToken ?? undefined;
    setCaptchaToken(null);
    turnstileRef.current?.reset();
    setSaving(true);
    setError(null);
    await requestPasswordReset(email, tokenForThisAttempt);
    setSaving(false);
    setSubmitted(true);
  }

  async function handleUpdate() {
    const passwordError = passwordValidationError(password);
    if (passwordError) {
      setError(passwordError);
      return;
    }
    if (password !== passwordConfirmation) {
      setError('As senhas não conferem.');
      return;
    }
    setSaving(true);
    setError(null);
    const updateError = await updatePassword(password);
    setSaving(false);
    if (updateError) {
      setError(updateError);
      return;
    }
    await signOut();
    router.replace('/login');
  }

  return (
    <SafeAreaView style={styles.page}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <View style={styles.content}>
          <Pressable accessibilityRole="button" onPress={() => router.replace('/login')} hitSlop={10} style={styles.back}>
            <Ionicons name="arrow-back" size={20} color={colors.textSecondary} />
            <Text style={styles.backText}>Voltar ao login</Text>
          </Pressable>
          <View style={styles.card}>
            {isUpdate ? (
              <>
                <Ionicons name="key-outline" size={38} color={colors.primary} />
                <Text accessibilityRole="header" style={styles.title}>Crie uma nova senha</Text>
                <Text style={styles.subtitle}>Use 8+ caracteres, com maiúscula, minúscula, número e símbolo.</Text>
                <TextInput style={styles.input} value={password} onChangeText={setPassword} placeholder="Nova senha" placeholderTextColor={colors.textMuted} secureTextEntry autoCapitalize="none" textContentType="newPassword" />
                <TextInput style={styles.input} value={passwordConfirmation} onChangeText={setPasswordConfirmation} placeholder="Repita a nova senha" placeholderTextColor={colors.textMuted} secureTextEntry autoCapitalize="none" textContentType="newPassword" onSubmitEditing={handleUpdate} />
                {error && <Text style={styles.error}>{error}</Text>}
                {loaded && !session && <Text style={styles.error}>Esse link de recuperação expirou ou é inválido. Peça outro link.</Text>}
                <AnimatedButton label={saving ? 'Salvando...' : 'Salvar nova senha'} onPress={handleUpdate} disabled={saving || !loaded || !session} style={styles.button} />
              </>
            ) : submitted ? (
              <>
                <Ionicons name="mail-unread-outline" size={42} color={colors.primary} />
                <Text accessibilityRole="header" style={styles.title}>Confira seu email</Text>
                <Text style={styles.subtitle}>Se existir uma conta para este email, enviamos um link para redefinir a senha.</Text>
              </>
            ) : (
              <>
                <Ionicons name="lock-closed-outline" size={38} color={colors.primary} />
                <Text accessibilityRole="header" style={styles.title}>Recuperar acesso</Text>
                <Text style={styles.subtitle}>Informe seu email e enviaremos um link seguro para criar uma nova senha.</Text>
                <TextInput style={styles.input} value={email} onChangeText={setEmail} placeholder="contato@exemplo.com" placeholderTextColor={colors.textMuted} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} textContentType="emailAddress" onSubmitEditing={handleRequest} />
                {error && <Text style={styles.error}>{error}</Text>}
                {TURNSTILE_SITE_KEY && (
                  <TurnstileWidget
                    ref={turnstileRef}
                    siteKey={TURNSTILE_SITE_KEY}
                    action="reset-password"
                    onToken={setCaptchaToken}
                    onExpire={() => setCaptchaToken(null)}
                  />
                )}
                <AnimatedButton label={saving ? 'Enviando...' : 'Enviar link'} onPress={handleRequest} disabled={saving} style={styles.button} />
              </>
            )}
          </View>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  content: { flex: 1, width: '100%', maxWidth: 460, alignSelf: 'center', justifyContent: 'center', padding: spacing.xl },
  back: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start', marginBottom: spacing.lg },
  backText: { color: colors.textSecondary, fontSize: 14, fontWeight: '700' },
  card: { backgroundColor: colors.surface, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.borderStrong, padding: spacing.xl, gap: spacing.md },
  title: { color: colors.textPrimary, fontFamily: typography.display, fontSize: 30, marginTop: spacing.sm },
  subtitle: { color: colors.textSecondary, fontSize: 14, lineHeight: 20, marginBottom: spacing.sm },
  input: { backgroundColor: colors.bg, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, color: colors.textPrimary, fontSize: 16, paddingHorizontal: 16, paddingVertical: 14 },
  error: { color: colors.danger, fontSize: fontSizes.label, fontWeight: '600' },
  button: { marginTop: spacing.sm },
});
