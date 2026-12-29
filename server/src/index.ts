import {buildApp} from './app.ts'
import {config} from './config.ts'

if (config.testVerifier && process.env.NODE_ENV === 'production') {
  console.error('GYM_TEST_VERIFIER запрещён в production')
  process.exit(1)
}
const app = await buildApp(config)
await app.listen({host: '127.0.0.1', port: config.port})
console.log(`gym api ${config.version} на 127.0.0.1:${config.port}`)

let closing = false
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    if (closing) return
    closing = true
    // Доводим начатые запросы до конца; если что-то зависло — выходим принудительно.
    const force = setTimeout(() => process.exit(1), 10_000)
    force.unref()
    void app.close().then(() => process.exit(0))
  })
}
