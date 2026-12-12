import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { diaryDirectory } from '../web-paths';
import { parseRecords, type ApplyResult, type Patch } from './model';
import type { CloudApi } from './sync';

type Config = {origin: string; key: string};

function cloudConfig(): Config | null {
  const address = import.meta.env.VITE_GYM_SUPABASE_URL?.trim();
  const key = import.meta.env.VITE_GYM_SUPABASE_PUBLISHABLE_KEY?.trim();
  if (!address || !key || !/^sb_publishable_[a-zA-Z0-9_-]+$/.test(key)) return null;
  try {
    const url = new URL(address);
    const local = url.protocol === 'http:' && ['localhost','127.0.0.1'].includes(url.hostname);
    if ((!local && url.protocol !== 'https:') || url.username || url.password ||
        url.pathname !== '/' || url.search || url.hash) return null;
    return {origin: url.origin, key};
  } catch {
    return null;
  }
}

const config = cloudConfig();
export const cloudAuth = config ? createClient(config.origin, config.key, {
  auth: {
    flowType: 'pkce',
    detectSessionInUrl: false,
    storageKey: 'gym-google-session-v1',
  },
}) : null;

export async function finishSignIn(client: SupabaseClient) {
  const current = new URL(location.href);
  const code = current.searchParams.get('code');
  const failed = current.searchParams.has('error') || current.searchParams.has('error_code');
  if (code || failed) {
    for (const key of ['code','error','error_code','error_description']) current.searchParams.delete(key);
    history.replaceState(history.state,'',current);
    if (failed || !code) throw new Error('Вход через Google не завершён.');
    const {data,error} = await client.auth.exchangeCodeForSession(code);
    if (error || !data.session) throw new Error('Вход через Google не завершён.');
    return data.session;
  }
  const {data,error} = await client.auth.getSession();
  if (error) throw new Error('Не удалось восстановить вход.');
  return data.session;
}

export async function enterWithGoogle(client: SupabaseClient) {
  const page = new URL(location.pathname,location.origin);
  const callback = page.pathname.endsWith('/next.html') ? page : diaryDirectory(page.href);
  const {error} = await client.auth.signInWithOAuth({
    provider: 'google',
    options: {redirectTo: callback.href,queryParams:{prompt:'select_account'}},
  });
  if (error) throw new Error('Не удалось открыть вход через Google.');
}

export function accountApi(client: SupabaseClient, account: string): CloudApi {
  if (!config) throw new Error('Облачный дневник не настроен.');
  const endpoint = config;
  async function request(route: string, body: object, signal?: AbortSignal) {
    const {data,error} = await client.auth.getSession();
    if (error || data.session?.user.id !== account) throw new Error('Сессия аккаунта завершена.');
    const controller = new AbortController();
    const cancel = () => controller.abort();
    if (signal?.aborted) cancel();
    else signal?.addEventListener('abort',cancel,{once:true});
    const timeout = setTimeout(cancel,10000);
    try {
      const response = await fetch(new URL('/rest/v1/rpc/'+route,endpoint.origin),{
        method:'POST',
        cache:'no-store',
        headers:{
          apikey:endpoint.key,
          Authorization:'Bearer '+data.session.access_token,
          'Content-Type':'application/json',
        },
        body:JSON.stringify(body),
        signal:controller.signal,
      });
      if (!response.ok) throw new Error('Облачный дневник недоступен.');
      return await response.json();
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener('abort',cancel);
    }
  }
  return {
    async read(signal) {return parseRecords(await request('gym_read_account',{},signal));},
    async apply(patch: Patch, signal): Promise<ApplyResult> {
      const result = await request('gym_apply_account_patch',{p_mutation_id:patch.id,p_records:patch.records},signal);
      if (result?.status === 'applied') return {status:'applied'};
      if (result?.status === 'conflict' && Array.isArray(result.keys)) return {status:'conflict',keys:result.keys};
      throw new Error('Некорректный ответ базы данных.');
    },
  };
}
