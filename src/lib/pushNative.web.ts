import type * as Notifications from 'expo-notifications';

/**
 * Web nunca tem push nativo, e mesmo assim o `pushNative.ts` era carregado no
 * navegador só para todas as suas funções responderem "não suportado".
 *
 * Isso custava duas coisas visíveis:
 *
 * 1. `expo-notifications` registra um listener de token no próprio import
 *    (`DevicePushTokenAutoRegistration.fx`), e o stub web desse listener
 *    imprime `Listening to push token changes is not yet fully supported on
 *    web` — um aviso em toda rota, por um recurso que ninguém pediu.
 * 2. A tela de Notificações é carregada com `lazy()`, e no `output: "static"`
 *    o React precisa terminar esse Suspense durante a renderização estática.
 *    Um módulo nativo puxado nesse caminho é justamente o tipo de import que
 *    falha fora do navegador e deixa o limite inacabado (React #419).
 *
 * Metro resolve `.web.ts` antes de `.ts`, então no web o módulo nativo deixa
 * de existir no grafo. As assinaturas são as mesmas de propósito: quem importa
 * não precisa saber em qual plataforma está.
 */

export function isNativePushSupported(): boolean {
  return false;
}

export async function getNativePushPermissionStatus(): Promise<Notifications.PermissionStatus | null> {
  return null;
}

export async function subscribeToNativePush(_userId: string): Promise<string | null> {
  return 'Notificações nativas não são suportadas neste dispositivo.';
}

export function listenForNativePushTokenChanges(): () => void {
  return () => {};
}

export async function unsubscribeFromNativePush(_userId: string): Promise<void> {}
