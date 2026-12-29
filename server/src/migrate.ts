// Мигратор: применяет db/migrations/NNNN_*.sql по порядку, каждую в своей транзакции.
// Запускается администратором кластера (не ролью gymapi):  node src/migrate.ts [--status]
import pg from 'pg'
import {createHash} from 'node:crypto'
import {readdirSync, readFileSync} from 'node:fs'
import {dirname, join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {config} from './config.ts'

const dir = join(dirname(fileURLToPath(import.meta.url)), '../../db/migrations')

export async function migrate({statusOnly = false, log = console.log} = {}) {
  const client = new pg.Client({host: config.dbSocket, database: config.dbName, user: process.env.GYM_DB_ADMIN || undefined})
  await client.connect()
  try {
    await client.query('select pg_advisory_lock(727274)')
    await client.query(`create table if not exists public.schema_migrations (
      name text primary key, sha256 text not null, applied_at timestamptz not null default now())`)
    const done = new Map((await client.query('select name, sha256 from public.schema_migrations')).rows.map(r => [r.name, r.sha256]))
    const files = readdirSync(dir).filter(f => /^\d{4}_.+\.sql$/.test(f)).sort()
    const pending: string[] = []
    for (const file of files) {
      const sql = readFileSync(join(dir, file), 'utf8')
      const sha = createHash('sha256').update(sql.replace(/\r\n/g, '\n')).digest('hex')
      if (done.has(file)) {
        if (done.get(file) !== sha) throw new Error(`Миграция ${file} изменена после применения`)
        continue
      }
      if (file.startsWith('0001_')) {
        // База, развёрнутая до появления мигратора, уже содержит исходную схему.
        const {rows: [{exists}]} = await client.query("select to_regclass('auth.users') is not null as exists")
        if (exists) {
          if (!statusOnly) await client.query('insert into public.schema_migrations (name, sha256) values ($1, $2)', [file, sha])
          log(`${file}: уже в базе, отмечена`)
          continue
        }
      }
      pending.push(file)
      if (statusOnly) { log(`${file}: ожидает`); continue }
      await client.query('begin')
      try {
        await client.query(sql)
        await client.query('insert into public.schema_migrations (name, sha256) values ($1, $2)', [file, sha])
        await client.query('commit')
        log(`${file}: применена`)
      } catch (error) {
        await client.query('rollback')
        throw new Error(`${file}: ${(error as Error).message}`)
      }
    }
    if (!pending.length) log('Схема актуальна')
    return pending
  } finally {
    await client.end()
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  migrate({statusOnly: process.argv.includes('--status')}).catch(error => { console.error(error.message); process.exit(1) })
}
