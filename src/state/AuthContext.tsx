import React, { createContext, useContext, useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as WebBrowser from 'expo-web-browser';
import * as Linking from 'expo-linking';
import { isAuthApiError, type Session } from '@supabase/supabase-js';
import { supabase } from '@/src/lib/supabase';
import { passwordValidationError } from '@/src/lib/password';
import { unsubscribeFromPush } from '@/src/lib/push';
import { SUPPORT_EMAIL } from '@/src/lib/support';

interface AuthContextValue {
  session: Session | null;
  loaded: boolean;
  /** O app está sem conseguir falar com o servidor. A sessão local continua
   *  valendo — o usuário segue dentro, em modo limitado. */
  offline: boolean;
  /** The logged-in account's email (login identity). Display name arrives in M2.2. */
  email: string | null;
  signIn: (email: string, password: string, captchaToken?: string) => Promise<string | null>;
  /** needsConfirmation: true when Supabase's "Confirm email" setting is on
   *  and this signup didn't return a live session — the account exists but
   *  needs the emailed confirmation link clicked before it can sign in. */
  signUp: (email: string, password: string, captchaToken?: string, nascimentoISO?: string) => Promise<{ error: string | null; needsConfirmation: boolean }>;
  /** Requires the Google provider enabled in Supabase Auth (Client ID/Secret
   *  from Google Cloud Console) — configured outside this codebase. */
  signInWithGoogle: () => Promise<string | null>;
  requestPasswordReset: (email: string, captchaToken?: string) => Promise<void>;
  /** Esta sessão chegou por um link de RECUPERAÇÃO de senha, e não por um
   *  login comum. É o que autoriza a tela `/reset-password` a virar o
   *  formulário de nova senha: antes bastava existir sessão, então qualquer
   *  aparelho destravado e emprestado por um minuto permitia trocar a senha da
   *  conta (e `updatePassword` não pede a senha atual). */
  emRecuperacaoDeSenha: boolean;
  updateEmail: (email: string) => Promise<string | null>;
  requestLegacyEmailMigration: (email: string) => Promise<string | null>;
  updatePassword: (password: string) => Promise<string | null>;
  deleteAccount: () => Promise<string | null>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/** Maps a Supabase auth error message to a friendly PT-BR message. */
function toFriendlyError(raw: string | undefined, context: 'signin' | 'signup'): string {
  const msg = (raw ?? '').toLowerCase();
  if (msg.includes('already registered') || msg.includes('already been registered')) {
    return 'Esse email já tem conta. Faça login.';
  }
  if (msg.includes('invalid login') || msg.includes('invalid credentials')) {
    return 'Email ou senha inválidos.';
  }
  if (msg.includes('password') && msg.includes('at least')) {
    return 'Senha muito curta.';
  }
  if (msg.includes('weak password') || msg.includes('password should contain')) {
    return 'A senha não atende aos requisitos de segurança.';
  }
  if (msg.includes('invalid') && msg.includes('email')) {
    return 'Email inválido.';
  }
  return context === 'signup' ? 'Não foi possível criar a conta.' : 'Não foi possível entrar.';
}

function toFriendlyGoogleError(raw: string | undefined): string {
  const message = (raw ?? '').toLowerCase();
  if (message.includes('provider') && (message.includes('disabled') || message.includes('not enabled'))) {
    return 'O login com Google ainda não está disponível. Tente entrar com email e senha.';
  }
  if (message.includes('signup') && (message.includes('disabled') || message.includes('not allowed'))) {
    return 'A criação de contas com Google está indisponível no momento.';
  }
  if (message.includes('access denied') || message.includes('access_denied')) {
    return 'O acesso com esta conta Google não foi autorizado.';
  }
  return 'Não foi possível concluir com o Google. Tente novamente ou entre com email e senha.';
}

function parseAuthCallback(url: string): URLSearchParams {
  const hashIndex = url.indexOf('#');
  if (hashIndex >= 0) return new URLSearchParams(url.slice(hashIndex + 1));
  const queryIndex = url.indexOf('?');
  return new URLSearchParams(queryIndex >= 0 ? url.slice(queryIndex + 1) : '');
}

/** Preenchido pelo provider — o callback nativo é uma função de módulo e
 *  precisa avisar o estado sem virar componente. */
let aoEntrarPorRecuperacao: () => void = () => {};

/** O `PASSWORD_RECOVERY` do supabase-js pode disparar DURANTE a inicialização
 *  do cliente, antes de este provider montar e assinar o evento — e aí o sinal
 *  se perderia. Ler a URL de entrada fecha essa corrida: o link de recuperação
 *  chega com `type=recovery` (no fragmento, que é onde o Supabase põe, ou na
 *  query). Só vale na primeira leitura, antes de o supabase-js limpar o
 *  endereço. */
function chegouPorLinkDeRecuperacao(): boolean {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return false;
  try {
    const fragmento = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const query = new URLSearchParams(window.location.search);
    return fragmento.get('type') === 'recovery' || query.get('type') === 'recovery';
  } catch {
    return false;
  }
}

async function restoreSessionFromAuthCallback(url: string): Promise<void> {
  const params = parseAuthCallback(url);
  // The legacy e-mail flow changes the address through the server after the
  // user proves ownership of the new inbox. Refresh the existing session when
  // Android opens this callback so `session.user.email` is not left stale.
  if (params.get('email_migrated') === '1') {
    await supabase.auth.refreshSession();
    return;
  }

  // Link de recuperação no nativo: o supabase-js não dispara
  // `PASSWORD_RECOVERY` aqui (a sessão nasce de `setSession`/
  // `exchangeCodeForSession`, que chegam como SIGNED_IN), então quem avisa é
  // o próprio parâmetro do link.
  if (params.get('type') === 'recovery') aoEntrarPorRecuperacao();

  // In a browser supabase-js owns the OAuth/recovery callback. It parses the
  // fragment during initialization, persists the session and strips tokens
  // from the address bar. Running setSession a second time here races that
  // initialization and can leave the post-Google screen blank.
  if (Platform.OS === 'web') return;

  const access_token = params.get('access_token');
  const refresh_token = params.get('refresh_token');
  if (access_token && refresh_token) {
    await supabase.auth.setSession({ access_token, refresh_token });
    return;
  }

  const code = params.get('code');
  if (code) await supabase.auth.exchangeCodeForSession(code);
}

function authRedirectTo(path: '/login' | '/reset-password'): string {
  // The reset screen uses this flag to distinguish a recovery callback from a
  // fresh "forgot password" request. Native already appends it below, but the
  // web URL needs it too; otherwise a valid recovery link lands back on the
  // email-entry form.
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    return `${window.location.origin}${path}${path === '/reset-password' ? '?mode=update' : ''}`;
  }
  return Linking.createURL(path, path === '/reset-password' ? { queryParams: { mode: 'update' } } : undefined);
}

/** Sinal de rede que não custa dependência nova: no navegador o próprio
 *  `navigator.onLine` responde; no nativo não existe equivalente sem
 *  NetInfo, então tratamos "não sei" como possivelmente offline — a decisão
 *  que preserva a sessão em vez de expulsar o usuário. */
function maybeOffline(): boolean {
  if (Platform.OS === 'web' && typeof navigator !== 'undefined' && 'onLine' in navigator) {
    return !navigator.onLine;
  }
  return true;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [offline, setOffline] = useState(false);
  // Marca que o usuário pediu sair de verdade. Sem isso não há como
  // distinguir "servidor disse que a sessão morreu" de "não consegui falar
  // com o servidor" no evento de auth, que chega igual nos dois casos.
  const signingOutRef = React.useRef(false);
  // Ligado só pelo caminho de recuperação: o evento `PASSWORD_RECOVERY` no web
  // (o supabase-js o dispara ao consumir o token do fragmento) e o
  // `type=recovery` do deep link no nativo.
  const [emRecuperacaoDeSenha, setEmRecuperacaoDeSenha] = useState(chegouPorLinkDeRecuperacao);

  useEffect(() => {
    let active = true;
    // Numa quadra sem sinal o token expira e o refresh falha por REDE, não
    // por sessão inválida. Antes, esse caso caía em `setSession(null)` e o
    // app mandava todo mundo pra tela de login sem nenhuma forma de voltar —
    // exatamente quando o app mais é usado. Agora a sessão local é mantida e
    // o app entra em modo offline; só um sign-out explícito, ou uma resposta
    // do servidor dizendo que a sessão não vale mais, derruba de verdade.
    const restoreSession = async () => {
      // Logout em andamento (ou estourado por timeout): o que houver no
      // storage é a sessão que o usuário mandou encerrar — não ressuscitar.
      if (signingOutRef.current) return;
      const { data, error } = await supabase.auth.getSession();
      if (!active || signingOutRef.current) return;
      if (data.session) {
        setSession(data.session);
        setOffline(false);
      } else if (error && isAuthApiError(error)) {
        // O servidor RESPONDEU dizendo que a sessão não vale (token revogado,
        // conta apagada, refresh token já usado). Aqui derrubar é o certo —
        // e o fato de ter havido resposta prova que há conexão.
        setOffline(false);
        setSession(null);
      } else if (error || maybeOffline()) {
        setOffline(true);
        // Sessão anterior preservada de propósito.
      } else {
        setSession(null);
      }
      setLoaded(true);
    };

    void (async () => {
      const url = await Linking.getInitialURL();
      if (url) await restoreSessionFromAuthCallback(url);
      await restoreSession();
    })();
    const linkingSub = Linking.addEventListener('url', ({ url }) => {
      void (async () => {
        await restoreSessionFromAuthCallback(url);
        await restoreSession();
      })();
    });
    aoEntrarPorRecuperacao = () => setEmRecuperacaoDeSenha(true);
    const { data: sub } = supabase.auth.onAuthStateChange((event, next) => {
      if (!active) return;
      // Web: é este evento que distingue "cheguei por link de recuperação" de
      // "já estava logado".
      if (event === 'PASSWORD_RECOVERY') setEmRecuperacaoDeSenha(true);
      if (next) {
        // Entrou de novo depois de um logout que estourou o prazo: o flag de
        // "saindo" já não vale.
        signingOutRef.current = false;
        setSession(next);
        setOffline(false);
        return;
      }
      // `SIGNED_OUT` com sessão nula chega tanto no logout de verdade quanto
      // quando o supabase-js desiste de renovar o token. Só derruba se o
      // próprio usuário pediu; caso contrário mantém a sessão e sinaliza
      // offline, deixando o próximo `restoreSession` decidir.
      if (event === 'SIGNED_OUT' && signingOutRef.current) {
        signingOutRef.current = false;
        setEmRecuperacaoDeSenha(false);
        setSession(null);
        return;
      }
      if (event === 'SIGNED_OUT') setOffline(true);
    });

    if (Platform.OS === 'web') {
      const onVisible = () => {
        if (document.visibilityState === 'visible') void restoreSession();
      };
      const onOnline = () => {
        setOffline(false);
        void restoreSession();
      };
      const onOffline = () => setOffline(true);
      window.addEventListener('focus', onVisible);
      document.addEventListener('visibilitychange', onVisible);
      window.addEventListener('online', onOnline);
      window.addEventListener('offline', onOffline);
      return () => {
        active = false;
        sub.subscription.unsubscribe();
        linkingSub.remove();
        window.removeEventListener('focus', onVisible);
        document.removeEventListener('visibilitychange', onVisible);
        window.removeEventListener('online', onOnline);
        window.removeEventListener('offline', onOffline);
      };
    }

    const appStateSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void restoreSession();
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
      linkingSub.remove();
      appStateSub.remove();
    };
  }, []);

  async function signIn(email: string, password: string, captchaToken?: string): Promise<string | null> {
    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
      options: captchaToken ? { captchaToken } : undefined,
    });
    return error ? toFriendlyError(error.message, 'signin') : null;
  }

  async function signUp(email: string, password: string, captchaToken?: string, nascimentoISO?: string): Promise<{ error: string | null; needsConfirmation: boolean }> {
    const passwordError = passwordValidationError(password);
    if (passwordError) return { error: passwordError, needsConfirmation: false };
    // A data vai no metadata porque, com confirmação de e-mail ligada, não há
    // sessão logo depois do cadastro — não dá para gravar o perfil daqui. Quem
    // copia para `profiles` é o gatilho `handle_new_user` (20260828190000).
    const { data, error } = await supabase.auth.signUp({
      email: email.trim().toLowerCase(),
      password,
      options: {
        emailRedirectTo: authRedirectTo('/login'),
        captchaToken,
        ...(nascimentoISO ? { data: { nascimento: nascimentoISO } } : {}),
      },
    });
    if (error) return { error: toFriendlyError(error.message, 'signup'), needsConfirmation: false };
    // With "Confirm email" on, Supabase returns a user but no session until
    // the confirmation link is clicked — onAuthStateChange above never fires
    // for this signUp, so the caller has to show a "check your email" state
    // itself instead of assuming a live session landed.
    return { error: null, needsConfirmation: !data.session };
  }

  async function signInWithGoogle(): Promise<string | null> {
    if (Platform.OS === 'web') {
      // Full-page redirect — supabase-js parses the token out of the
      // callback URL itself on return, which fires onAuthStateChange above.
      // This call navigates away; there's nothing meaningful to return.
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: window.location.origin },
      });
      return error ? toFriendlyGoogleError(error.message) : null;
    }

    // Native: open the OAuth URL in an in-app browser, then pick the tokens
    // back up from the deep-link redirect (peladascaffold://) once it closes.
    const redirectTo = Linking.createURL('/');
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo, skipBrowserRedirect: true },
    });
    if (error || !data.url) return toFriendlyGoogleError(error?.message);

    const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
    if (result.type !== 'success' || !result.url) {
      return result.type === 'cancel' || result.type === 'dismiss' ? null : 'Login com Google cancelado.';
    }

    const params = new URLSearchParams(result.url.split('#')[1] ?? result.url.split('?')[1] ?? '');
    const oauthError = params.get('error_description') ?? params.get('error');
    if (oauthError) return toFriendlyGoogleError(oauthError);
    const access_token = params.get('access_token');
    const refresh_token = params.get('refresh_token');
    if (!access_token || !refresh_token) return 'Não foi possível concluir com o Google. Tente novamente ou entre com email e senha.';

    const { error: sessionError } = await supabase.auth.setSession({ access_token, refresh_token });
    return sessionError ? toFriendlyGoogleError(sessionError.message) : null;
  }

  async function signOut() {
    signingOutRef.current = true;
    // Sair offline não deve prender o usuário: se o servidor não respondeu, o
    // evento SIGNED_OUT pode nem chegar, então a sessão local cai de qualquer
    // jeito. Mas isso só funciona se nada aqui puder travar pra sempre — sem
    // timeout, um await pendurado (rede ruim, service worker preso) segura
    // esse setSession(null) indefinidamente e "Sair" fica morto sem erro
    // nenhum. Best-effort com prazo, nunca deixa o cleanup bloquear o logout.
    const withTimeout = (p: Promise<unknown>, ms: number) =>
      Promise.race([p, new Promise((resolve) => setTimeout(resolve, ms))]).catch(() => undefined);
    if (session) await withTimeout(unsubscribeFromPush(session.user.id), 3000);
    const TIMEOUT = 'timeout' as const;
    const resultado = await Promise.race([
      supabase.auth.signOut().then(() => 'ok' as const, () => 'erro' as const),
      new Promise<typeof TIMEOUT>((resolve) => setTimeout(() => resolve(TIMEOUT), 5000)),
    ]);
    setSession(null);
    if (resultado === TIMEOUT) {
      // O supabase-js só apaga a sessão local DEPOIS de o servidor responder.
      // Estourado o prazo, o token ainda está no storage: o próximo
      // `restoreSession` (foco, volta do background) o encontraria e a conta
      // voltaria sozinha num aparelho que o usuário acabou de entregar.
      // Apaga o token à mão e deixa `signingOutRef` de pé até o SIGNED_OUT
      // tardio chegar, pra `restoreSession` ignorar o que encontrar.
      await limparSessaoLocal();
      return;
    }
    signingOutRef.current = false;
  }

  async function limparSessaoLocal() {
    try {
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        for (const chave of Object.keys(window.localStorage)) {
          if (chave.startsWith('sb-') && chave.endsWith('-auth-token')) window.localStorage.removeItem(chave);
        }
        return;
      }
      const chaves = await AsyncStorage.getAllKeys();
      await AsyncStorage.multiRemove(chaves.filter((c) => c.startsWith('sb-') && c.endsWith('-auth-token')));
    } catch {
      // best-effort: sem storage acessível não há sessão persistida pra ressuscitar
    }
  }

  async function requestPasswordReset(email: string, captchaToken?: string): Promise<void> {
    // Deliberately do not surface the provider response: the UI must not reveal
    // whether this address has an account.
    await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
      redirectTo: authRedirectTo('/reset-password'),
      captchaToken,
    });
  }

  async function updateEmail(nextEmail: string): Promise<string | null> {
    const normalizedEmail = nextEmail.trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(normalizedEmail)) return 'Informe um email válido.';

    const { error } = await supabase.auth.updateUser(
      { email: normalizedEmail },
      { emailRedirectTo: authRedirectTo('/login') }
    );
    return error ? 'Não foi possível solicitar a troca de email.' : null;
  }

  async function requestLegacyEmailMigration(nextEmail: string): Promise<string | null> {
    const normalizedEmail = nextEmail.trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(normalizedEmail)) return 'Informe um email válido.';

    const result = await Promise.race([
      supabase.functions.invoke<{ ok?: boolean; error?: string }>('legacy-email-migration', {
        body: { email: normalizedEmail, redirectTo: authRedirectTo('/login') },
      }),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 15_000)),
    ]);
    if (!result) return 'O envio demorou demais. Tente novamente em instantes.';
    const { data, error } = result;
    const serverError = data?.ok === false ? data.error ?? '' : '';
    if (!error && !serverError) return null;

    let providerError = '';
    try {
      const response = error?.context;
      if (response instanceof Response) {
        const body = await response.clone().json() as { error?: string };
        providerError = body.error ?? '';
      }
    } catch {
      // The generic message below is intentional when a provider response is unavailable.
    }
    const status = error?.context?.status;
    const failure = serverError || providerError;
    if (failure === 'unauthorized') return 'Sua sessão expirou. Entre novamente e tente de novo.';
    if (failure === 'not_legacy' || failure === 'already_completed') return 'Esta conta já não precisa atualizar o email.';
    // Stating the collision alone leaves a blocked user with nowhere to go: after
    // the grace period this runs behind a modal whose only other exit is signing
    // out, and someone who owns both accounts has no second address to offer.
    if (failure === 'email_taken') return `Esse email já está em uso por outra conta. Se as duas contas são suas, escreva para ${SUPPORT_EMAIL} que a gente resolve — nada do seu histórico se perde.`;
    if (status === 429) return 'Aguarde um pouco antes de pedir outro e-mail.';
    if (failure === 'rate_limited' || failure === 'daily_limit') return 'Aguarde um pouco antes de pedir outro e-mail.';
    if (failure.startsWith('brevo_send_failed_')) return 'O serviço de e-mail recusou o envio. Avise a administração para revisar a chave da API do Brevo.';
    return 'Não foi possível enviar a confirmação agora. Tente novamente em instantes.';
  }

  async function updatePassword(password: string): Promise<string | null> {
    const passwordError = passwordValidationError(password);
    if (passwordError) return passwordError;
    const { error } = await supabase.auth.updateUser({ password });
    if (error) return 'Não foi possível atualizar a senha.';
    // A janela de recuperação vale UMA troca — e só fecha se a troca deu
    // certo, senão um erro de rede jogaria a pessoa de volta pro formulário de
    // "informe seu email" com a senha ainda antiga.
    setEmRecuperacaoDeSenha(false);
    return null;
  }

  async function deleteAccount(): Promise<string | null> {
    if (session) await unsubscribeFromPush(session.user.id);
    const { error } = await supabase.rpc('delete_my_account');
    // `P0001` é o código de um `raise exception` nosso, então a mensagem foi
    // escrita pra ser lida — é ela que diz "você é dono da pelada X, com N
    // pessoas dentro; passe a pelada ou exclua antes". Trocar isso pelo texto
    // genérico deixava a pessoa presa sem saber o que fazer. Qualquer outro
    // código é erro de banco cru e não serve pra ninguém.
    if (error) return error.code === 'P0001' ? error.message : 'Não foi possível excluir a conta.';
    signingOutRef.current = true;
    await supabase.auth.signOut();
    setSession(null);
    signingOutRef.current = false;
    return null;
  }

  const email = session?.user.email ?? null;

  return (
    <AuthContext.Provider value={{ session, loaded, offline, email, emRecuperacaoDeSenha, signIn, signUp, signInWithGoogle, requestPasswordReset, updateEmail, requestLegacyEmailMigration, signOut, updatePassword, deleteAccount }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
