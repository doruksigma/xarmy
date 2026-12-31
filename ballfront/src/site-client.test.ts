import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { sendView } from '../server/site-frames'
import { nation } from './atlas'
import { createGame } from './engine'
import type { Campaign } from './protocol'
import { SiteClient } from './site-client'
import { pack, unpack, type Reply } from './site-protocol'
import { visionFor } from './vision'

type Request = { op: string; rid: string; lease?: string; revision?: string; data?: unknown }

function seat(t: TestContext, respond: (body: Request, signal: AbortSignal) => Reply | Promise<Reply>) {
  const client = new SiteClient({ name: 'Test', token: 'a'.repeat(64) })
  const calls: Request[] = []
  const notices: string[] = []
  const frames: Campaign[] = []
  Object.defineProperty(globalThis, 'window', { value: globalThis, configurable: true })
  t.after(() => {
    client.disconnect()
    Reflect.deleteProperty(globalThis, 'window')
  })
  t.mock.method(globalThis, 'fetch', async (_: string, options: RequestInit) => {
    const req = JSON.parse(String(options.body)) as Request
    if (req.op === 'profile') return Response.json({})
    calls.push(req)
    return Response.json(await respond(req, options.signal!))
  })
  client.on<string>('notice', (msg) => notices.push(msg))
  for (const event of ['world', 'frame']) client.on<Campaign>(event, (s) => frames.push(s))
  client.connect()
  client.emit('join', { country: 'turkey' })
  return { client, calls, notices, frames, drain: () => client['pending'] }
}

const room: Campaign['room'] = {
  code: '012DEF',
  count: 1,
  difficulty: 'easy',
  name: 'Test',
  training: false,
  locked: false,
  private: true,
  free: [],
  elapsed: 0,
}

test('actions reuse seat deltas in order while a new lease or explicit resync requests a full map', async (t) => {
  const game = createGame()
  let country = 'turkey'
  const full: boolean[] = []
  const { client, drain, calls, notices, frames } = seat(t, (req) => {
    if (req.op === 'switch') country = String(req.data)
    if (req.op === 'coop') country = 'france'
    game.elapsed++
    const reply: Reply = { room, country }
    sendView(reply, visionFor(game, country), 'test-seat-' + country, req.revision)
    full.push(!!reply.game)
    return reply
  })
  client.emit('cmd', { type: 'produce' })
  client.emit('say', { text: 'test' })
  client.emit('switch', 'germany')
  client.emit('sync')
  client.emit('coop', { action: 'accept' })
  client.emit('resync')
  await drain()
  assert.deepEqual(notices, [])
  assert.deepEqual(full, [true, false, false, true, false, true, true])
  assert.deepEqual(frames.map((f) => f.game.elapsed), [1, 2, 3, 4, 5, 6, 7])
  assert.equal(calls[4].lease, calls[3].rid)
  assert.equal(calls[6].lease, calls[5].rid)
  assert.equal(frames.at(-1)!.game.countries.turkey.money, 0)
})

test('a hung passive poll yields to ordered commands, preserving retry identity and last committed revision', async (t) => {
  const board = pack(visionFor(createGame(), 'turkey'))
  let stopped = false
  let attempts = 0
  let started!: () => void
  const ready = new Promise<void>((resolve) => { started = resolve })
  const { client, drain, calls, notices, frames } = seat(t, (req, signal) => {
    if (req.op === 'sync') {
      started()
      return new Promise((_, reject) => {
        signal.addEventListener('abort', () => {
          stopped = true
          reject(signal.reason)
        })
      })
    }
    if (req.op === 'cmd' && ++attempts === 1) throw new Error('lost response')
    return { room, country: 'turkey', revision: req.rid, game: board }
  })
  client.emit('sync')
  await ready
  client.emit('cmd', { type: 'move' })
  client.emit('cmd', { type: 'guard' })
  await drain()
  assert.ok(stopped)
  assert.deepEqual(notices, [])
  assert.deepEqual(calls.map((req) => req.op), ['join', 'sync', 'cmd', 'cmd', 'cmd'])
  assert.equal(calls[2].rid, calls[3].rid)
  assert.equal(calls[2].revision, calls[0].rid)
  assert.equal(calls[4].revision, calls[3].rid)
  assert.equal(frames.length, 3)
  assert.equal(frames[2].game.provinces, frames[0].game.provinces)
})

test('cold full frames reuse the map only when fog, estimates, control and buildings are unchanged', () => {
  const g = visionFor(createGame(), 'turkey')
  const capital = nation.turkey.capital
  const load = () => JSON.parse(JSON.stringify(pack(g)))
  const prior = unpack(load()).provinces
  assert.equal(unpack(load(), prior).provinces, prior)
  const original = g.provinces[capital]
  for (const changes of [
    { owner: 'germany' },
    { visible: false },
    { supplied: false },
    { attacker: 'greece', capture: 0.1 },
    { estimated: 5, observed: 3.5 },
    { build: {} },
    { build: { ...original.build, port: 4 } },
  ]) {
    g.provinces[capital] = { ...original, ...changes }
    const next = unpack(load(), prior)
    assert.notEqual(next.provinces, prior)
    assert.deepEqual(next.provinces, unpack(load()).provinces)
  }
})
