import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL!;
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY!;

// Static web export pre-renders routes in a Node process that still polyfills a
// minimal `navigator`, so that check alone isn't reliable — only `window` reliably
// distinguishes "real browser" from "Metro's Node SSR worker" here. (Native RN
// builds don't hit this file's web AsyncStorage backend in the first place.)
const isWebBrowser = Platform.OS === 'web' && typeof window !== 'undefined';
const authStorage = isWebBrowser ? window.localStorage : Platform.OS === 'web' ? null : AsyncStorage;

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: authStorage
    ? {
        storage: authStorage,
        persistSession: true,
        autoRefreshToken: true,
        // Browser OAuth and recovery callbacks arrive with their tokens in the
        // URL fragment. Let supabase-js consume them during its own startup;
        // it persists the session and removes the fragment afterwards. Native
        // callbacks are handled explicitly in AuthContext below.
        detectSessionInUrl: isWebBrowser,
      }
    : { persistSession: false, autoRefreshToken: false },
});
