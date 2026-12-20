import { Component, type ErrorInfo, type ReactNode, useEffect } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';

import { reportError } from '@/src/lib/errorReporting';
import { ehPedacoVelho } from '@/src/lib/pedacoVelho';
import { colors, spacing } from '@/src/theme/colors';
import { fontSizes } from '@/src/theme/typography';

type Props = { children: ReactNode };
type State = { failed: boolean };

/** Web-only bridge for promise rejections that do not reach React's boundary. */
export function UnhandledRejectionReporter() {
  useEffect(() => {
    if (
      Platform.OS !== 'web' ||
      typeof window === 'undefined' ||
      typeof window.addEventListener !== 'function'
    ) {
      return;
    }
    const handleRejection = (event: PromiseRejectionEvent) => {
      void reportError(event.reason, { source: 'window.unhandledrejection' });
    };
    // Throw fora do React (e erro de carregamento de script) sai como evento
    // `error` do window — sem este ouvinte ele não chegava ao app_errors, e o
    // dogfood de 28/08 viu páginas acumulando pageerrors invisíveis pra
    // telemetria. Quando o navegador não entrega mensagem, o arquivo/linha é o
    // único rastro — vai no contexto.
    const handleWindowError = (event: ErrorEvent) => {
      const erro = event.error ?? (event.message || 'Erro sem mensagem (window.error)');
      void reportError(erro, {
        source: 'window.error',
        context: {
          filename: event.filename || null,
          lineno: event.lineno || null,
          colno: event.colno || null,
        },
      });
    };
    window.addEventListener('unhandledrejection', handleRejection);
    window.addEventListener('error', handleWindowError);
    return () => {
      window.removeEventListener('unhandledrejection', handleRejection);
      window.removeEventListener('error', handleWindowError);
    };
  }, []);

  return null;
}

const CHAVE_RECARGA = 'pelada:recarga-por-chunk';
const ESPERA_ENTRE_RECARGAS_MS = 60_000;

/** Recarrega uma vez só. Se o pedaço continuar faltando depois da recarga, o
 *  problema não é a versão em cache, e um laço de recarga esconderia o erro de
 *  verdade em vez de mostrá-lo. */
function recarregaUmaVez(): boolean {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return false;
  try {
    const anterior = Number(window.sessionStorage?.getItem(CHAVE_RECARGA) ?? 0);
    if (anterior && Date.now() - anterior < ESPERA_ENTRE_RECARGAS_MS) return false;
    window.sessionStorage?.setItem(CHAVE_RECARGA, String(Date.now()));
  } catch {
    // Navegador com armazenamento bloqueado: sem memória do que já tentamos,
    // recarregar poderia virar laço. Melhor mostrar a tela de erro.
    return false;
  }
  window.location.reload();
  return true;
}

export class AppErrorBoundary extends Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    void reportError(error, {
      source: 'react-error-boundary',
      context: { componentStack: info.componentStack ?? null },
    });
    if (ehPedacoVelho(error)) recarregaUmaVez();
  }

  render() {
    if (this.state.failed) {
      return (
        <View style={styles.container}>
          <Text accessibilityRole="header" style={styles.title}>Algo saiu do jogo</Text>
          <Text style={styles.text}>Feche e abra o app novamente. O ocorrido foi registrado para análise.</Text>
        </View>
      );
    }
    return this.props.children;
  }
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl, backgroundColor: colors.bg },
  title: { color: colors.textPrimary, fontSize: 22, fontWeight: '800', marginBottom: spacing.sm },
  text: { color: colors.textSecondary, fontSize: fontSizes.body, lineHeight: 22, textAlign: 'center' },
});
