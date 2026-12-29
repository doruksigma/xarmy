import { createServer } from 'node:http'
import express from 'express'
import { resolve } from 'node:path'
import { readdirSync } from 'node:fs'
import { repository } from './db'
import { service as worldService } from '../.world-runtime/server/rooms'
import { service } from './rooms'
const app = express()
const http = createServer(app)
app.disable('x-powered-by')
app.get('/healthz', (_, res) => res.json({ ok: true }))
const db = await repository()
const server = service(http, db)
const worldwide = worldService(http, db)
if (process.argv.includes('--dev')) {
  app.use('/world', express.static(resolve('dist/world')))
  const { createServer } = await import('vite')
  const dev = await createServer({ server: { middlewareMode: true, hmr: { server: http } }, appType: 'spa' })
  app.use(dev.middlewares)
} else {
  // Select only prebuilt artifacts. Never compress the map on the simulation thread.
  const assets = new Set(readdirSync(resolve('dist/assets')))
  app.use('/assets', (req, res, next) => {
    if (!req.path.endsWith('.js')) return next()
    res.vary('Accept-Encoding')
    const gzip = req.path.slice(1) + '.gz'
    if (!req.acceptsEncodings('gzip') || !assets.has(gzip)) return next()
    res.type('application/javascript').set('Content-Encoding', 'gzip')
    res.sendFile(gzip, { root: resolve('dist/assets'), immutable: true, maxAge: '1y' })
  })
  app.use('/assets', express.static(resolve('dist/assets'), { immutable: true, maxAge: '1y' }))
  app.use(express.static(resolve('dist')))
  app.get('/{*splat}', (_, res) => res.sendFile(resolve('dist/index.html')))
}
const port = Number(process.env.PORT || 4173)
http.listen(port, process.env.HOST || '0.0.0.0', () =>
  console.log('BALLFRONT 1936 • http://localhost:' + port),
)
for (const signal of ['SIGINT', 'SIGTERM'])
  process.once(signal, async () => {
    await Promise.all([server.close(), worldwide.close()])
    process.exit(0)
  })
