import 'react-native-url-polyfill/auto';
import { useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import * as AppleAuthentication from 'expo-apple-authentication';
import * as Browser from 'expo-web-browser';
import { makeRedirectUri } from 'expo-auth-session';
import { CryptoDigestAlgorithm, digestStringAsync, randomUUID } from 'expo-crypto';
import { createClient, isAuthRetryableFetchError, type User } from '@supabase/supabase-js';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const validKey = key?.startsWith('sb_publishable_');
export const cloud = url?.startsWith('https://') && validKey ? createClient(url, key!, { auth: {
  storage: { getItem: SecureStore.getItemAsync, setItem: SecureStore.setItemAsync, removeItem: SecureStore.deleteItemAsync },
  autoRefreshToken: true, persistSession: true, detectSessionInUrl: false, flowType: 'pkce',
} }) : null;

export function useUser() {
  type Identity = Pick<User, 'id' | 'email'>;
  const lastAccount = 'gym.last-account';
  const [user, setUser] = useState<Identity | null>();
  useEffect(() => {
    if (!cloud) { setUser(null); return; }
    const client = cloud;
    let mounted = true;
    let version = 0;
    function apply(value: Identity | null) {
      if (!mounted) return;
      setUser(value);
      if (value) void SecureStore.setItemAsync(lastAccount, JSON.stringify({ id: value.id, email: value.email })).catch(() => {});
      else void SecureStore.deleteItemAsync(lastAccount).catch(() => {});
    }
    const { data } = client.auth.onAuthStateChange((event, session) => {
      if (event === 'INITIAL_SESSION') return;
      version++;
      apply(session?.user ?? null);
    });
    const start = version;
    void client.auth.getSession().then(async ({ data: session, error }) => {
      if (!mounted || start !== version) return;
      if (!session.session && isAuthRetryableFetchError(error)) {
        const cached = await SecureStore.getItemAsync(lastAccount);
        const identity = cached ? JSON.parse(cached) as Identity : null;
        if (mounted && start === version) setUser(identity?.id ? identity : null);
      } else apply(session.session?.user ?? null);
    }).catch(() => { if (mounted && start === version) setUser(null); });
    const state = AppState.addEventListener('change', current => { if (current === 'active') void client.auth.startAutoRefresh(); else void client.auth.stopAutoRefresh(); });
    return () => { mounted = false; data.subscription.unsubscribe(); state.remove(); };
  }, []);
  return user;
}

export async function emailCode(email: string) {
  const result = await cloud!.auth.signInWithOtp({ email });
  if (result.error) throw result.error;
}

export async function confirmCode(email: string, token: string) {
  const result = await cloud!.auth.verifyOtp({ email, token, type: 'email' });
  if (result.error) throw result.error;
}

export async function googleLogin() {
  const redirectTo = makeRedirectUri({ scheme: 'gymjournal', path: 'auth/return' });
  const { data, error } = await cloud!.auth.signInWithOAuth({ provider: 'google', options: { redirectTo, skipBrowserRedirect: true } });
  if (error || !data.url) throw error ?? new Error('No authorization URL');
  const result = await Browser.openAuthSessionAsync(data.url, redirectTo);
  if (result.type !== 'success') return;
  const code = new URL(result.url).searchParams.get('code');
  if (!code) throw new Error('No authorization code');
  const exchange = await cloud!.auth.exchangeCodeForSession(code);
  if (exchange.error) throw exchange.error;
}

export async function appleLogin() {
  if (Platform.OS !== 'ios' || !(await AppleAuthentication.isAvailableAsync())) throw new Error('Apple sign-in unavailable');
  const nonce = randomUUID();
  const proof = await AppleAuthentication.signInAsync({ nonce: await digestStringAsync(CryptoDigestAlgorithm.SHA256, nonce), requestedScopes: [AppleAuthentication.AppleAuthenticationScope.EMAIL] });
  if (!proof.identityToken) throw new Error('No identity token');
  const result = await cloud!.auth.signInWithIdToken({ provider: 'apple', token: proof.identityToken, nonce });
  if (result.error) throw result.error;
}
