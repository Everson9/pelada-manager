import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { dispararRpc } from '@/src/lib/dispararRpc';

import { supabase } from './supabase';

const ANDROID_PUSH_CHANNEL_ID = 'pelada_updates';

if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
}

export function isNativePushSupported(): boolean {
  return Platform.OS !== 'web' && Device.isDevice;
}

export async function getNativePushPermissionStatus(): Promise<Notifications.PermissionStatus | null> {
  if (!isNativePushSupported()) return null;
  const { status } = await Notifications.getPermissionsAsync();
  return status;
}

export async function subscribeToNativePush(userId: string): Promise<string | null> {
  if (!isNativePushSupported()) return 'Notificações nativas não são suportadas neste dispositivo.';

  try {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync(ANDROID_PUSH_CHANNEL_ID, {
        name: 'Avisos da Pelada',
        description: 'Confirmações, alterações e avisos da sua pelada.',
        importance: Notifications.AndroidImportance.HIGH,
        enableVibrate: true,
        vibrationPattern: [0, 180, 80, 180],
        sound: null,
      });
    }

    const { status: existing } = await Notifications.getPermissionsAsync();
    let status = existing;
    if (existing !== 'granted') {
      const requested = await Notifications.requestPermissionsAsync();
      status = requested.status;
    }
    if (status !== 'granted') return 'Permissão de notificação negada.';

    const projectId = Constants.expoConfig?.extra?.eas?.projectId;
    if (!projectId) return 'Push não configurado (projectId ausente).';

    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });

    // A physical device can be used by more than one account, but its Expo
    // token must belong to only the account currently signed in. The RPC
    // atomically transfers a leftover token from a previous account.
    const { error } = await supabase.rpc('claim_expo_push_token', {
      p_token: token,
      p_channel_id: Platform.OS === 'android' ? ANDROID_PUSH_CHANNEL_ID : null,
    });
    if (error) return `Não foi possível salvar a inscrição: ${error.message}`;
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : 'Falha ao ativar notificações push.';
  }
}

/** Keeps the backend token current if Android/iOS rotates it while the app is open. */
export function listenForNativePushTokenChanges(): () => void {
  // Older APKs can receive an OTA whose JS is newer than the bundled native
  // expo-notifications module. In that case this optional listener does not
  // exist yet; registration on app launch still works, so skip it safely.
  if (!isNativePushSupported() || typeof Notifications.addPushTokenListener !== 'function') return () => {};
  const subscription = Notifications.addPushTokenListener(({ data: token }) => {
    dispararRpc('claim_expo_push_token', {
      p_token: token,
      p_channel_id: Platform.OS === 'android' ? ANDROID_PUSH_CHANNEL_ID : null,
    });
  });
  return () => subscription.remove();
}

/** Removes this device, but not a user's other devices, from native push. */
export async function unsubscribeFromNativePush(userId: string): Promise<void> {
  if (!isNativePushSupported()) return;

  try {
    const projectId = Constants.expoConfig?.extra?.eas?.projectId;
    if (!projectId) return;
    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
    await supabase.from('expo_push_tokens').delete().eq('user_id', userId).eq('token', token);
  } catch {
    // Logging out must still work if the OS is temporarily unable to return a token.
  }
}
