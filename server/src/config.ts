import {homedir} from 'node:os'
import {join} from 'node:path'

const env = process.env
const int = (value: string | undefined, fallback: number) => {
  const n = Number(value)
  return Number.isInteger(n) && n > 0 ? n : fallback
}

export const config = {
  port: int(env.GYM_API_PORT, 18443),
  dbSocket: env.GYM_DB_SOCKET || join(homedir(), 'gym-host/db'),
  dbName: env.GYM_DB_NAME || 'gym',
  dbUser: env.GYM_DB_USER || 'gymapi',
  mediaDir: env.GYM_MEDIA_DIR || join(homedir(), 'gym-host/media'),
  googleClientId: env.GOOGLE_CLIENT_ID || '',
  version: env.GYM_VERSION || 'dev',
  sessionDays: 30,
  mediaQuotaBytes: int(env.GYM_MEDIA_QUOTA_MB, 500) * 1024 * 1024,
  // Только для автотестов: подмена проверки Google-токена. В production переменная не задаётся,
  // а index.ts отказывается стартовать с ней при NODE_ENV=production.
  testVerifier: env.GYM_TEST_VERIFIER === '1',
  // Ключи Web Push (VAPID). Без них уведомления об окончании отдыха отключены. Файл ~/gym-host/api/push.env, права 600.
  vapidPublic: env.GYM_VAPID_PUBLIC || '',
  vapidPrivate: env.GYM_VAPID_PRIVATE || '',
  vapidSubject: env.GYM_VAPID_SUBJECT || 'https://gymforme.duckdns.org',
}
export type Config = typeof config
