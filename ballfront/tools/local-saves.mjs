// Real browser IndexedDB + the actual local game worker, with no online room.
// Run in its own ephemeral browser profile and a private loopback Vite instance.
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const vite = await createServer({
  root,
  configFile: false,
  server: { host: '127.0.0.1', port: 0, hmr: false },
  optimizeDeps: { noDiscovery: true },
})
await vite.listen()
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/chromium' })
try {
  const page = await browser.newPage()
  page.on('pageerror', (e) => console.error(e))
  page.on('console', (msg) => console.log(msg.text()))
  await page.route('**/fixture', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }),
  )
  await page.route('**/api/ballfront', (route) => route.fulfill({ json: {} }))
  await page.goto(new URL('/fixture', vite.resolvedUrls.local[0]).href)
  await page.evaluate(async () => {
    const { SiteClient } = await import('/src/site-client.ts')
    const { LocalSaves } = await import('/src/local-saves.ts')
    const check = (ok, title) => {
      if (!ok) throw Error(title)
    }
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
    const client = new SiteClient({ name: 'Test', token: 'local' })
    const events = []
    const state = {}
    for (const key of [
      'slots',
      'paused',
      'temporary',
      'saveError',
      'saved',
      'left',
      'world',
      'delta',
      'expired',
      'ok',
      'notice',
    ]) {
      client.on(key, (value) => {
        events.push(key)
        state[key] = value
        if (key === 'ok' && value === 'produce') state.deployment = state.delta
      })
    }
    const run = async (event, fn, timeout = 10000) => {
      const start = events.length
      fn()
      const end = performance.now() + timeout
      while (!events.includes(event, start)) {
        if (performance.now() > end)
          throw Error('Expected ' + event + ', saw ' + events.slice(start) + ' ' + state.notice)
        await wait(20)
      }
    }
    const row = (code, edit) =>
      new Promise((resolve, reject) => {
        const req = indexedDB.open('ballfront:1936:campaigns')
        req.onerror = () => reject(req.error)
        req.onsuccess = () => {
          const db = req.result
          const tx = db.transaction('slots', edit ? 'readwrite' : 'readonly')
          const table = tx.objectStore('slots')
          const read = table.get(code)
          read.onsuccess = () => {
            if (edit) {
              if (edit(read.result) === false) table.delete(code)
              else table.put(read.result)
            }
          }
          tx.oncomplete = () => resolve(read.result)
          tx.onabort = () => reject(tx.error)
          db.close()
        }
      })
    const start = async (training = false) => {
      await run('world', () =>
        client.emit('join', { country: 'turkey', solo: !training, create: { training } }),
      )
    }
    client.connect()
    await client.refreshSaves()
    await start()
    await run('paused', () => client.emit('pause', true))
    await wait(350)
    check(!events.includes('saved') && !events.includes('delta') && !(await row('SOLO')), 'unready writes')
    await run('paused', () => client.emit('pause', false))
    await run('saved', () => client.sceneReady())
    const unit = state.world.game.units.find((u) => u.owner === 'turkey' && u.stack)
    await run('ok', () =>
      client.emit('cmd', { type: 'balls', order: 'guard', border: 'bulgaria', ids: [unit.id] }),
    )
    await run('ok', () =>
      client.emit('cmd', { type: 'produce', kind: 'infantry', region: unit.region, qty: 1 }),
    )
    check(
      state.deployment.state.countries?.turkey?.stats.produced === 1,
      'instant deployment delta before acknowledgement',
    )
    check(state.deployment.state.countries.turkey.queue.length === 0, 'infantry bypasses the queue')
    check(
      state.deployment.units.some(
        (u) =>
          u.owner === 'turkey' &&
          u.kind === 'infantry' &&
          u.squad &&
          !state.world.game.units.some((old) => old.id === u.id),
      ),
      'recruit and squad in the same delta',
    )
    await run('saved', () => {}, 45000)
    check(JSON.parse((await row('SOLO')).current.raw).game.elapsed >= 15, '15s autosave')
    await run('saved', () => client.emit('pause', true))
    const paused = await row('SOLO')
    check(JSON.parse(paused.current.raw).paused, 'pause flush')
    await run('left', () => client.emit('leave'))
    const solo = await row('SOLO')
    check(solo.current.raw === paused.current.raw && solo.revision === paused.revision + 1, 'exit flush')
    console.log('Worker startup barrier, orders, production, 15 s autosave, pause and save-and-leave passed')
    await start(true)
    await run('saved', () => client.sceneReady())
    await run('left', () => client.emit('leave'))
    await row('SOLO', (s) => {
      s.current.raw = '{broken'
    })
    await client.refreshSaves()
    check(
      state.slots.length === 2 && state.slots.find((s) => s.code === 'SOLO')?.recovered,
      'backup recovery',
    )
    await run('world', () => client.emit('resume', 'SOLO'))
    client.sceneReady()
    check(state.world.game.elapsed === JSON.parse(paused.current.raw).game.elapsed, 'recovered time')
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (...args) {
      const req = put.apply(this, args)
      req.onsuccess = () => this.transaction.abort()
      return req
    }
    const before = events.length
    await run('saveError', () => client.emit('leave'))
    check(
      state.paused && !events.slice(before).some((e) => ['saved', 'left'].includes(e)),
      'false write success',
    )
    IDBObjectStore.prototype.put = put
    await run('left', () => client.emit('leave'))
    check((await row('SOLO')).backup.raw === solo.backup.raw, 'valid backup after retry')
    console.log('Independent slots, corrupt current, aborted transaction, worker retention and retry passed')
    const key = 'ballfront:1936:local:3'
    const training = await row('TRAIN', () => false)
    sessionStorage.setItem(key, training.current.raw)
    await client.refreshSaves()
    check(!sessionStorage.getItem(key) && state.slots.length === 2, 'legacy migration')
    const legacySolo = JSON.parse(solo.current.raw)
    legacySolo.game.elapsed = 0
    sessionStorage.setItem(key, JSON.stringify(legacySolo))
    await client.refreshSaves()
    check(
      !sessionStorage.getItem(key) && (await row('SOLO')).current.raw === solo.current.raw,
      'legacy stale overwrite',
    )
    const a = new LocalSaves(),
      b = new LocalSaves()
    await Promise.all([a.refresh(), b.refresh()])
    const final = JSON.parse(solo.current.raw)
    final.game.winners = ['turkey']
    await a.write('SOLO', JSON.stringify(final))
    check(
      await b.write('SOLO', solo.current.raw).then(
        () => false,
        () => true,
      ),
      'stale write',
    )
    await client.refreshSaves()
    check(state.slots.length === 1 && state.slots[0].code === 'TRAIN', 'finished resume')
    console.log('Legacy migration, stale write protection and finished campaign filtering passed')
    const open = IDBFactory.prototype.open
    IDBFactory.prototype.open = () => {
      throw new DOMException('Blocked', 'SecurityError')
    }
    await client.refreshSaves()
    check(state.temporary, 'blocked storage warning')
    await start()
    await run('saveError', () => client.sceneReady())
    await run('saveError', () => client.emit('leave'))
    await run('left', () => client.emit('discard'))
    await client.refreshSaves()
    check(
      state.slots.some((s) => s.code === 'SOLO'),
      'temporary slot missing',
    )
    await run('world', () => client.emit('resume', 'SOLO'))
    client.sceneReady()
    IDBFactory.prototype.open = open
    await run('left', () => client.emit('leave'))
    check(!state.temporary, 'retry failed')
    console.log('Disabled IndexedDB, same-tab temporary recovery and later commit passed')

    // Seed only XP in the private archive. The real worker must authorize the
    // spend, send the changed ledger, persist it and reproduce it on resume.
    let squad, foreign
    await row('SOLO', (record) => {
      const saved = JSON.parse(record.current.raw)
      const { units, countries } = saved.game
      squad = units.find((u) => u.owner === 'turkey' && u.squad).squad
      foreign = units.find((u) => u.owner === 'bulgaria' && u.squad).squad
      Object.assign(countries.turkey.squadProgress[squad], { xp: 100, level: 2, points: 1 })
      Object.assign(countries.bulgaria.squadProgress[foreign], { xp: 100, level: 2, points: 1 })
      record.current.raw = JSON.stringify(saved)
    })
    await client.refreshSaves()
    await run('world', () => client.emit('resume', 'SOLO'))
    check(state.world.game.countries.turkey.squadProgress[squad].points === 1, 'missing point in full view')
    check(!state.world.game.countries.bulgaria.squadProgress, 'foreign ledger exposed')
    client.sceneReady()
    await run('paused', () => client.emit('pause', false))
    const spend = (id) => client.emit('cmd', { type: 'squadSkill', id, skill: 'defense', spent: 0 })
    await run('notice', () => spend(foreign))
    let seen
    client.on('delta', ({ state }) => {
      const p = state.countries?.turkey.squadProgress[squad]
      if (p?.skills.defense) seen = p
    })
    const previous = events.length
    await run('notice', () => {
      spend(squad)
      spend(squad)
    })
    check(
      events.slice(previous).filter((k) => k === 'ok').length === 1 && state.ok === 'squadSkill',
      'duplicate skill request',
    )
    if (!seen) await run('delta', () => {})
    const spent = (p) => p?.level === 2 && p.xp === 100 && p.skills.defense === 1 && !p.points
    check(spent(seen), 'missing skill delta')
    await run('left', () => client.emit('leave'))
    const after = JSON.parse((await row('SOLO')).current.raw).game.countries
    check(spent(after.turkey.squadProgress[squad]), 'skill not archived')
    check(after.bulgaria.squadProgress[foreign].points === 1, 'spent foreign point')
    await client.refreshSaves()
    await run('world', () => client.emit('resume', 'SOLO'))
    check(spent(state.world.game.countries.turkey.squadProgress[squad]), 'missing skill on resume')
    client.disconnect()
    console.log('Full and delta skill views, ownership, duplicate rejection and XP restore passed')
  })
} finally {
  await browser.close()
  await vite.close()
}
