import { Platform } from 'react-native';

import { supabase } from './supabase';
import { isNativePushSupported, subscribeToNativePush, unsubscribeFromNativePush } from './pushNative';

const VAPID_PUBLIC_KEY = process.env.EXPO_PUBLIC_VAPID_PUBLIC_KEY;

function isStandalonePwa(): boolean {
  if (typeof window === 'undefined') return false;
  const iosStandalone = (window.navigator as { standalone?: boolean }).standalone === true;
  const displayModeStandalone = window.matchMedia?.('(display-mode: standalone)')?.matches;
  return iosStandalone || !!displayModeStandalone;
}

function isIos(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /iphone|ipad|ipod/i.test(navigator.userAgent);
}

/**
 * Web Push only fires for an installed PWA on iOS (16.4+); in-tab Safari never
 * delivers it. Android/desktop Chrome works in-tab, no install required.
 */
function isWebPushSupported(): boolean {
  if (typeof window === 'undefined') return false;
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    return false;
  }
  if (isIos() && !isStandalonePwa()) return false;
  return true;
}

/** True on web when the browser supports Web Push, or on a native standalone
 *  build (APK/IPA) — the two subscribe through entirely different APIs (see
 *  subscribeToPush), this just tells the UI whether to offer the button. */
export function isPushSupported(): boolean {
  return Platform.OS === 'web' ? isWebPushSupported() : isNativePushSupported();
}

function urlBase64ToUint8Array(base64: string): ArrayBuffer {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const base64Safe = (base64 + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64Safe);
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0))).buffer;
}

/** Dispatches to the Web Push flow on web, or the Expo/native push flow
 *  (expo-notifications + FCM/APNs) on a native standalone build — the two
 *  save into different tables (push_subscriptions vs expo_push_tokens),
 *  send-push (Edge Function) reads both and delivers through whichever
 *  applies per subscription. */
export async function subscribeToPush(userId: string): Promise<string | null> {
  if (Platform.OS !== 'web') return subscribeToNativePush(userId);

  if (!isWebPushSupported()) return 'Notificações push não são suportadas neste navegador.';
  if (!VAPID_PUBLIC_KEY) return 'Push não configurado (chave VAPID ausente).';

  try {
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') return 'Permissão de notificação negada.';

    const registration = await navigator.serviceWorker.register('/sw.js');
    await navigator.serviceWorker.ready;

    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
      });
    }

    const json = subscription.toJSON();
    const { error } = await supabase.rpc('claim_push_subscription', {
      p_endpoint: json.endpoint,
      p_p256dh: json.keys?.p256dh,
      p_auth_key: json.keys?.auth,
    });
    if (error) return `Não foi possível salvar a inscrição: ${error.message}`;
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : 'Falha ao ativar notificações push.';
  }
}

/** Removes only the current browser/device association when its account logs out. */
export async function unsubscribeFromPush(userId: string): Promise<void> {
  if (Platform.OS !== 'web') return unsubscribeFromNativePush(userId);
  if (!isWebPushSupported()) return;

  try {
    // navigator.serviceWorker.ready never settles if the SW registration is
    // stuck/broken — with no timeout that hangs signOut() forever (the
    // caller awaits this before clearing the session), so "Sair" would look
    // completely dead with no error anywhere. Push cleanup is best-effort;
    // it must never be able to block logout.
    const registration = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('serviceWorker.ready timeout')), 3000)),
    ]);
    const subscription = await registration.pushManager.getSubscription();
    if (!subscription) return;
    await supabase
      .from('push_subscriptions')
      .delete()
      .eq('user_id', userId)
      .eq('endpoint', subscription.endpoint);
  } catch {
    // A push cleanup failure must never prevent logout.
  }
}
