import { useEffect, useMemo, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { Redirect, router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import Ionicons from '@expo/vector-icons/Ionicons';
import Animated, { FadeInDown, FadeInUp } from 'react-native-reanimated';

import { useAuth } from '@/src/state/AuthContext';
import { lerNascimento, mascaraNascimento } from '@/src/lib/idade';
import { AnimatedButton } from '@/src/components/AnimatedButton';
import { TurnstileWidget, type TurnstileWidgetHandle } from '@/src/components/TurnstileWidget';
import { colors, radii, spacing } from '@/src/theme/colors';
import { fontSizes, typography } from '@/src/theme/typography';

const TURNSTILE_SITE_KEY = process.env.EXPO_PUBLIC_TURNSTILE_SITE_KEY;

// Client-side backstop against someone sitting there mashing "Entrar" —
// Supabase's own auth endpoint already rate-limits by IP server-side, this
// just stops the button from firing a fresh request on every single tap.
// Doubles each lockout (30s, 60s, 120s...) instead of a flat cooldown, so
// a real attacker slows to a crawl while one or two genuine typos barely
// notice it.
const LOCKOUT_AFTER_ATTEMPTS = 4;
const BASE_LOCKOUT_SECONDS = 30;

export default function LoginScreen() {
  const { session, loaded, signIn, signUp, signInWithGoogle } = useAuth();
  const [googleBusy, setGoogleBusy] = useState(false);
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [nascimento, setNascimento] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [awaitingConfirmation, setAwaitingConfirmation] = useState(false);
  const { width } = useWindowDimensions();
  const failedAttemptsRef = useRef(0);
  const [lockedUntil, setLockedUntil] = useState<number | null>(null);
  const [lockedSecondsLeft, setLockedSecondsLeft] = useState(0);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const turnstileRef = useRef<TurnstileWidgetHandle>(null);

  useEffect(() => {
    if (!lockedUntil) return;
    const tick = () => {
      const secondsLeft = Math.ceil((lockedUntil - Date.now()) / 1000);
      if (secondsLeft <= 0) {
        setLockedUntil(null);
        setLockedSecondsLeft(0);
      } else {
        setLockedSecondsLeft(secondsLeft);
      }
    };
    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [lockedUntil]);

  const isSignup = mode === 'signup';

  // Aviso da autorização do responsável (16 a 18) enquanto a data é digitada.
  // Menor de 16 vira erro no envio, com o texto dos próprios termos.
  const avisoIdade = useMemo(() => {
    if (!isSignup) return null;
    const leitura = lerNascimento(nascimento);
    return leitura.ok ? leitura.aviso : null;
  }, [isSignup, nascimento]);
  const stadiumImage = width >= 720
    ? require('@/assets/login-stadium-desktop.webp')
    : require('@/assets/login-stadium.webp');

  if (loaded && session) {
    return <Redirect href="/" />;
  }

  function toggleMode() {
    setMode((m) => (m === 'signin' ? 'signup' : 'signin'));
    setError(null);
    setAwaitingConfirmation(false);
    setCaptchaToken(null);
    turnstileRef.current?.reset();
  }

  async function handleGoogle() {
    if (googleBusy) return;
    setGoogleBusy(true);
    setError(null);
    const err = await signInWithGoogle();
    setGoogleBusy(false);
    if (err) setError(err);
  }

  async function handleSubmit() {
    if (lockedUntil) return;
    if (!email.trim() || !password) {
      setError('Preencha email e senha.');
      return;
    }
    if (TURNSTILE_SITE_KEY && !captchaToken) {
      setError('Confirme que você é humano no campo abaixo antes de entrar.');
      return;
    }
    // A data é conferida ANTES de queimar o token. Zerando primeiro, um
    // simples erro de digitação na data custava duas rodadas de captcha: o
    // widget recarregava e o próximo envio batia em "Confirme que você é
    // humano" enquanto isso acontecia.
    let nascimentoIso: string | undefined;
    if (isSignup) {
      const leitura = lerNascimento(nascimento);
      if (!leitura.ok) {
        setError(leitura.erro);
        return;
      }
      nascimentoIso = leitura.iso;
    }
    const tokenForThisAttempt = captchaToken ?? undefined;
    // Tokens são de uso único — o próximo envio precisa de um novo, senão a
    // Cloudflare rejeita o segundo submit com o mesmo token.
    setCaptchaToken(null);
    turnstileRef.current?.reset();
    setSubmitting(true);
    setError(null);
    if (isSignup) {
      const { error: err, needsConfirmation } = await signUp(email, password, tokenForThisAttempt, nascimentoIso!);
      setSubmitting(false);
      if (err) {
        setError(err);
        return;
      }
      failedAttemptsRef.current = 0;
      if (needsConfirmation) setAwaitingConfirmation(true);
      return;
    }
    const err = await signIn(email, password, tokenForThisAttempt);
    setSubmitting(false);
    if (err) {
      setError(err);
      failedAttemptsRef.current += 1;
      if (failedAttemptsRef.current >= LOCKOUT_AFTER_ATTEMPTS) {
        const lockoutLevel = failedAttemptsRef.current - LOCKOUT_AFTER_ATTEMPTS;
        const seconds = BASE_LOCKOUT_SECONDS * 2 ** lockoutLevel;
        setLockedUntil(Date.now() + seconds * 1000);
      }
    } else {
      failedAttemptsRef.current = 0;
    }
  }

  return (
    <View style={styles.screen}>
      <Image source={stadiumImage} resizeMode="cover" style={styles.backgroundImage} />
      <LinearGradient
        pointerEvents="none"
        colors={['rgba(6,17,31,0.20)', 'rgba(6,17,31,0.48)', 'rgba(6,17,31,0.72)']}
        style={styles.backdrop}
      />
      <SafeAreaView style={styles.container}>
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <ScrollView
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.content}>
              <Animated.View entering={FadeInDown.duration(520)} style={styles.brandRow}>
                <View style={styles.badge}>
                  <Ionicons name="football" size={29} color={colors.bg} />
                </View>
                <View>
                  <Text style={styles.eyebrow}>SEU JOGO, ORGANIZADO</Text>
                  <Text accessibilityRole="header" style={styles.title}>PELADA MANAGER</Text>
                </View>
              </Animated.View>

              <Animated.View entering={FadeInUp.delay(110).duration(520)} style={styles.card}>
              <View style={styles.cardAccent} />
              {awaitingConfirmation ? (
                <>
                  <Ionicons name="mail-unread-outline" size={40} color={colors.primary} style={{ alignSelf: 'center', marginBottom: spacing.md }} />
                  <Text style={styles.formTitle}>Confira seu email</Text>
                  <Text style={styles.formSubtitle}>
                    Mandamos um link de confirmação pra {email.trim()}. Clica nele pra ativar sua conta e poder entrar.
                  </Text>
                  <Pressable accessibilityRole="button" onPress={() => setAwaitingConfirmation(false)} style={styles.toggle} hitSlop={8}>
                    <Text style={styles.toggleText}>Voltar</Text>
                  </Pressable>
                </>
              ) : (
              <>
              <View style={styles.modeSwitch}>
                <Pressable accessibilityRole="button" style={[styles.modeOption, !isSignup && styles.modeOptionActive]} onPress={() => isSignup && toggleMode()}>
                  <Text style={[styles.modeText, !isSignup && styles.modeTextActive]}>Entrar</Text>
                </Pressable>
                <Pressable accessibilityRole="button" style={[styles.modeOption, isSignup && styles.modeOptionActive]} onPress={() => !isSignup && toggleMode()}>
                  <Text style={[styles.modeText, isSignup && styles.modeTextActive]}>Criar conta</Text>
                </Pressable>
              </View>
              <Text style={styles.formTitle}>{isSignup ? 'Monte seu time' : 'A bola vai rolar'}</Text>
              <Text style={styles.formSubtitle}>{isSignup ? 'Crie seu acesso e entre na pelada.' : 'Entre para acompanhar a próxima rodada.'}</Text>
              <Text style={styles.label}>Email</Text>
              <TextInput
                style={styles.input}
                value={email}
                onChangeText={setEmail}
                placeholder="ex: contato@exemplo.com"
                placeholderTextColor={colors.textMuted}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
              />

              <Text style={styles.label}>Senha</Text>
              <View style={styles.passwordRow}>
                <TextInput
                  style={styles.passwordInput}
                  value={password}
                  onChangeText={setPassword}
                  placeholder={isSignup ? '8+ carac., A-z, 0-9 e símbolo' : 'senha'}
                  placeholderTextColor={colors.textMuted}
                  secureTextEntry={!showPassword}
                  autoCapitalize="none"
                  autoCorrect={false}
                  textContentType="password"
                  onSubmitEditing={handleSubmit}
                />
                <Pressable accessibilityRole="button" accessibilityLabel={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                  onPress={() => setShowPassword((v) => !v)}
                  hitSlop={8}
                  style={styles.eyeButton}
                >
                  <Ionicons
                    name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                    size={20}
                    color={colors.textMuted}
                  />
                </Pressable>
              </View>

              {/* A régua dos termos ("Quem pode usar") só existia no texto: o
                  perfil pedia nascimento como campo opcional, então bastava não
                  responder. Perguntar aqui é o que transforma a regra em regra —
                  e o servidor confere de novo (20260828190000). */}
              {isSignup && (
                <>
                  <Text style={styles.label}>Data de nascimento</Text>
                  <TextInput
                    style={styles.input}
                    value={nascimento}
                    onChangeText={(t) => setNascimento(mascaraNascimento(t))}
                    placeholder="DD/MM/AAAA"
                    placeholderTextColor={colors.textMuted}
                    keyboardType="numeric"
                    maxLength={10}
                  />
                  {avisoIdade && <Text style={styles.avisoIdade}>{avisoIdade}</Text>}
                </>
              )}

              {error && !lockedUntil && (
                <View style={styles.errorRow}>
                  <Ionicons name="alert-circle" size={16} color={colors.danger} />
                  <Text style={styles.error}>{error}</Text>
                </View>
              )}
              {lockedUntil && (
                <View style={styles.errorRow}>
                  <Ionicons name="time-outline" size={16} color={colors.danger} />
                  <Text style={styles.error}>Muitas tentativas — espera {lockedSecondsLeft}s pra tentar de novo.</Text>
                </View>
              )}

              {TURNSTILE_SITE_KEY && (
                <TurnstileWidget
                  key={mode}
                  ref={turnstileRef}
                  siteKey={TURNSTILE_SITE_KEY}
                  action={mode}
                  onToken={setCaptchaToken}
                  onExpire={() => setCaptchaToken(null)}
                />
              )}

              {/* O aceite existia só como link no rodapé: nada dizia que criar a
                  conta significava concordar. O ônus de provar o aceite é do
                  controlador, então ele precisa estar na frente de quem aceita,
                  no momento em que aceita. */}
              {isSignup && (
                <Text style={styles.consent}>
                  Ao criar a conta, você concorda com os{' '}
                  <Text style={styles.consentLink} onPress={() => router.push('/terms' as never)}>Termos de Uso</Text>
                  {' '}e com a{' '}
                  <Text style={styles.consentLink} onPress={() => router.push('/privacy' as never)}>Política de Privacidade</Text>.
                </Text>
              )}

              <AnimatedButton
                label={
                  lockedUntil
                    ? `Aguarde ${lockedSecondsLeft}s`
                    : submitting
                      ? isSignup
                        ? 'Criando...'
                        : 'Entrando...'
                      : isSignup
                        ? 'Criar conta'
                        : 'Entrar'
                }
                onPress={handleSubmit}
                disabled={submitting || !!lockedUntil}
                style={{ marginTop: spacing.lg }}
              />

              <View style={styles.dividerRow}>
                <View style={styles.dividerLine} />
                <Text style={styles.dividerText}>ou</Text>
                <View style={styles.dividerLine} />
              </View>

              <Pressable accessibilityRole="button" style={styles.googleButton} onPress={handleGoogle} disabled={googleBusy}>
                <Ionicons name="logo-google" size={18} color={colors.textPrimary} />
                <Text style={styles.googleButtonText}>
                  {googleBusy ? 'Abrindo...' : isSignup ? 'Criar conta com Google' : 'Entrar com Google'}
                </Text>
              </Pressable>

              {!isSignup && (
                <Pressable accessibilityRole="button" onPress={() => router.push('/reset-password' as never)} style={styles.forgotPassword} hitSlop={8}>
                  <Text style={styles.forgotPasswordText}>Esqueci minha senha</Text>
                </Pressable>
              )}

              <Pressable accessibilityRole="button" onPress={toggleMode} style={styles.toggle} hitSlop={8}>
                <Text style={styles.toggleText}>
                  {isSignup ? 'Já tenho conta. Entrar' : 'Não tem conta? Criar conta'}
                </Text>
              </Pressable>
              </>
              )}
              </Animated.View>
              <View style={styles.legalLinks}>
                <Pressable accessibilityRole="button" onPress={() => router.push('/privacy' as never)} hitSlop={8}>
                  <Text style={styles.legalLink}>Política de Privacidade</Text>
                </Pressable>
                <Text style={styles.legalSeparator}>·</Text>
                <Pressable accessibilityRole="button" onPress={() => router.push('/terms' as never)} hitSlop={8}>
                  <Text style={styles.legalLink}>Termos de Uso</Text>
                </Pressable>
              </View>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, width: '100%', minWidth: '100%', backgroundColor: colors.bg },
  backgroundImage: { ...StyleSheet.absoluteFill, width: '100%', height: '100%' },
  backdrop: { ...StyleSheet.absoluteFill },
  container: { flex: 1, width: '100%' },
  flex: { flex: 1 },
  scrollContent: { flexGrow: 1, padding: spacing.xl, justifyContent: 'center' },
  content: { width: '100%', maxWidth: 460, alignSelf: 'center', gap: 34 },
  avisoIdade: { color: colors.warning, fontSize: 12, lineHeight: 17, marginTop: 6 },
  consent: { color: colors.textSecondary, fontSize: 12, lineHeight: 17, textAlign: 'center', marginTop: spacing.lg },
  consentLink: { color: colors.primary, fontWeight: '700', textDecorationLine: 'underline' },
  legalLinks: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: spacing.sm, paddingBottom: spacing.md },
  legalLink: { color: colors.textSecondary, fontSize: 12, textDecorationLine: 'underline' },
  legalSeparator: { color: colors.textMuted, fontSize: 12 },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginTop: 22 },
  badge: {
    width: 58,
    height: 58,
    borderRadius: radii.md,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    transform: [{ rotate: '-7deg' }],
  },
  eyebrow: { color: colors.primary, fontFamily: typography.displayBold, fontSize: fontSizes.label, letterSpacing: 1.35 },
  title: { color: colors.textPrimary, fontFamily: typography.display, fontSize: 32, lineHeight: 32, letterSpacing: 0.2 },
  card: {
    backgroundColor: 'rgba(8, 24, 42, 0.92)',
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    padding: spacing.xl,
    overflow: 'hidden',
    shadowColor: colors.shadow,
    shadowOpacity: 0.35,
    shadowRadius: 22,
    shadowOffset: { width: 0, height: 12 },
  },
  cardAccent: { position: 'absolute', height: 4, backgroundColor: colors.primary, left: 0, right: 0, top: 0 },
  modeSwitch: { flexDirection: 'row', padding: 4, gap: 4, backgroundColor: colors.bg, borderRadius: radii.pill, borderWidth: 1, borderColor: colors.border },
  modeOption: { flex: 1, alignItems: 'center', paddingVertical: 9, borderRadius: radii.pill },
  modeOptionActive: { backgroundColor: colors.primary },
  modeText: { color: colors.textSecondary, fontFamily: typography.displayBold, fontSize: 16, letterSpacing: 0.3 },
  modeTextActive: { color: colors.bg },
  formTitle: { color: colors.textPrimary, fontFamily: typography.display, fontSize: 29, letterSpacing: 0.1, marginTop: spacing.xl },
  formSubtitle: {
    fontSize: fontSizes.label,
    color: colors.textSecondary,
    marginTop: 1,
    marginBottom: spacing.sm,
  },
  label: { fontFamily: typography.displayBold, fontSize: fontSizes.body, letterSpacing: 0.3, color: colors.textSecondary, marginTop: spacing.md, marginBottom: 6 },
  input: {
    backgroundColor: colors.bg,
    borderRadius: radii.md,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 16,
    color: colors.textPrimary,
    borderWidth: 1,
    borderColor: colors.border,
  },
  passwordRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.bg,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.sm,
  },
  passwordInput: {
    flex: 1,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 16,
    color: colors.textPrimary,
  },
  eyeButton: { paddingHorizontal: 14 },
  errorRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: spacing.md },
  error: { color: colors.danger, fontSize: fontSizes.label },
  dividerRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: spacing.lg },
  dividerLine: { flex: 1, height: 1, backgroundColor: colors.border },
  dividerText: { color: colors.textMuted, fontSize: 12, fontWeight: '700' },
  googleButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    marginTop: spacing.md,
    paddingVertical: 13,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bg,
  },
  googleButtonText: { color: colors.textPrimary, fontSize: fontSizes.body, fontWeight: '700' },
  forgotPassword: { marginTop: spacing.lg, alignItems: 'center' },
  forgotPasswordText: { color: colors.textSecondary, fontSize: 14, fontWeight: '700' },
  toggle: { marginTop: spacing.lg, alignItems: 'center' },
  toggleText: { color: colors.primary, fontFamily: typography.displayBold, fontSize: 16, letterSpacing: 0.25 },
});
