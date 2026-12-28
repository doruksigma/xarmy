import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { checkpoint, restorePlanning } from '../src/army'
import { regions } from '../src/atlas'
import { archive, restore } from '../src/campaign-storage'
import { createGame, step } from '../src/engine'
import { mergeSite } from '../src/site-protocol'
import { sendView } from './site-frames'
import type { Reply } from '../src/site-protocol'
import { unpack } from '../src/site-protocol'
import { siteRequest } from './site'
import { sharedStorage } from './site-storage'

test(
  'site polling reuses only the committed projection for this seat and recovers lost responses',
  {
    skip: sharedStorage,
  },
  async (t) => {
    let now = Date.now()
    t.mock.method(Date, 'now', () => now)
    const player = () => randomBytes(32).toString('hex')
    const host = player(),
      guest = player()
    let code: string | undefined
    const request = (token: string, op: string, revision?: string, data?: unknown) =>
      siteRequest({
        atlas: regions.length,
        token,
        op,
        name: 'Pilot',
        rid: randomBytes(12).toString('hex'),
        code,
        revision,
        data,
      })
    const start = await request(host, 'join', undefined, {
      country: 'turkey',
      create: { name: 'Test', difficulty: 'normal', private: true },
    })
    code = start.room!.code
    await request(guest, 'join', undefined, { country: 'bulgaria', code })
    now += 500
    const full = await request(host, 'sync', 'new')
    assert.ok(full.game && full.revision && !full.patch)
    now += 500
    const delta = await request(host, 'sync', full.revision)
    assert.ok(delta.patch && delta.revision && !delta.game)
    assert.ok(JSON.stringify(delta).length < JSON.stringify(full).length / 2)
    const projection = mergeSite(unpack(full.game), JSON.parse(JSON.stringify(delta.patch)))
    const other = await request(guest, 'sync', delta.revision)
    assert.ok(other.game && !other.patch)
    assert.equal(other.game.countries.turkey.money, 0)
    const stale = await request(host, 'sync', full.revision)
    assert.ok(stale.game && !stale.patch)
    assert.deepEqual(JSON.parse(JSON.stringify(projection)), JSON.parse(JSON.stringify(unpack(stale.game))))
    assert.ok((await request(host, 'sync')).game)
    assert.ok((await request(host, 'sync', 'new')).game)
  },
)

test('a planning checkpoint preserves the review clock, routes and pending border and port changes', () => {
  const g = createGame()
  step(g, 10)
  const cell = g.provinces.findIndex((p) => p.owner === 'turkey' && !p.build.port)
  g.provinces[cell].owner = 'bulgaria'
  g.provinces[cell].build.port = 1
  const plan = checkpoint(g)!
  assert.ok(plan.dirty.some(([i, owner, port]) => i === cell && owner === 'turkey' && !port))
  const copy = restore<{ game: typeof g }>(structuredClone(archive({ game: g }))).game
  restorePlanning(copy, JSON.parse(JSON.stringify(plan)))
  assert.deepEqual(checkpoint(copy), plan)
  for (let i = 0; i < 12; i++) {
    step(g, 0.1)
    step(copy, 0.1)
  }
  assert.deepEqual(checkpoint(copy), checkpoint(g))
  assert.deepEqual(copy.units, g.units)
  assert.deepEqual(copy.commanders, g.commanders)
})

test('a moving unit reuses its route, and removing private fields or losing sight replaces it', () => {
  const g = createGame()
  g.units[0].path = [4, 6, 8]
  g.units[0].target = 8
  const first = structuredClone(g)
  const reply: Reply = {}
  sendView(reply, first, 'motion', 'new')
  const move: Reply = {}
  g.units[0].x += 0.25
  sendView(move, structuredClone(g), 'motion', reply.revision)
  assert.deepEqual(move.patch?.edits, [{ id: g.units[0].id, x: g.units[0].x }])
  const next = mergeSite(first, move.patch!)
  assert.deepEqual(next.units, g.units)
  delete g.units[0].target
  g.units.splice(1, 1)
  const lost: Reply = {}
  sendView(lost, structuredClone(g), 'motion', move.revision)
  assert.deepEqual(mergeSite(next, lost.patch!).units, g.units)
})

test(
  'simultaneous polls share one tick but not the player lease, fog, orders or treasury',
  { skip: sharedStorage },
  async (t) => {
    let now = Date.now()
    t.mock.method(Date, 'now', () => now)
    const token = () => randomBytes(32).toString('hex')
    const host = token(),
      guest = token()
    let code: string | undefined
    const send = (person: string, country?: string) =>
      siteRequest({
        name: 'Crew',
        atlas: regions.length,
        token: person,
        code,
        op: country ? 'join' : 'sync',
        rid: randomBytes(12).toString('hex'),
        revision: 'new',
        data: country
          ? code
            ? { country, code }
            : { country, create: { name: 'Side by side', private: true, difficulty: 'normal' } }
          : undefined,
      })
    code = (await send(host, 'turkey')).room!.code
    await send(guest, 'bulgaria')
    now += 500
    const [out, a, b] = await Promise.all([send(token()), send(host), send(guest)])
    assert.deepEqual(out, { expired: true })
    assert.ok(a.game && b.game)
    assert.equal(a.game.elapsed, 0.5)
    assert.equal(a.game.elapsed, b.game.elapsed)
    assert.equal(a.game.countries.bulgaria.money, 0)
    assert.equal(b.game.countries.turkey.money, 0)
    assert.ok(a.game.countries.turkey.money > 0 && b.game.countries.bulgaria.money > 0)
    assert.notEqual(a.revision, b.revision)
  },
)
