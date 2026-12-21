// Local benchmark. Only fixture setup writes to the world. Every command, view
// and incremental update below passes through the production Socket.IO service.
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { monitorEventLoopDelay } from 'node:perf_hooks'
import { setTimeout as sleep } from 'node:timers/promises'
import { io, type Socket } from 'socket.io-client'
import { service } from '../server/rooms'
import { readWorld, type WireCampaign } from '../src/site-protocol'
import { nations, regions } from '../src/atlas'
import { land, type Command } from '../src/contract'
import { birth } from '../src/economy'
import { merge, type Campaign, type Patch } from '../src/protocol'

// Isolate simulation, networking and replication from disk and real accounts.
const http = createServer()
const svc = service(http, {
  async user(_id: string, name: string) {
    return { name, games: 0, wins: 0, regions: 0 }
  },
  async rank() {
    return []
  },
  async finish() {},
  async report() {},
  async close() {},
})
const sockets: Socket[] = []
const errors: string[] = []
const lag = monitorEventLoopDelay({ resolution: 10 })
const round = (n: number) => Math.round(n * 100) / 100
const count = 30
const play = nations
  .filter((n) => regions[n.capital].neighbors.some((j) => regions[j].home === n.id))
  .slice(0, count)
const connections = new Map<string, Campaign>()
const samples = play.map(() => ({
  at: 0,
  bytes: 0,
  commands: 0,
  received: 0,
  frames: 0,
  intervals: [] as number[],
}))
let measuring = false

function join(url: string, index: number, country: string, code?: string) {
  const s = io(url, {
    transports: ['websocket'],
    forceNew: true,
    reconnection: false,
    auth: { atlas: regions.length, token: randomBytes(32).toString('hex'), name: 'Tester ' + index },
  })
  sockets.push(s)
  return new Promise<Campaign>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Join timeout ' + country)), 10_000)
    const fail = (message: string) => {
      clearTimeout(timeout)
      if (connections.has(country)) errors.push(country + ' ' + message)
      else reject(new Error(message))
    }
    s.on('notice', fail)
    s.on('connect_error', (e) => fail(e.message))
    s.on('disconnect', () => {
      if (measuring) errors.push('Lost client ' + index)
    })
    s.on('ok', () => samples[index].received++)
    s.once('world', (wire: WireCampaign) => {
      const world = readWorld(wire)
      clearTimeout(timeout)
      connections.set(country, world)
      resolve(world)
    })
    s.on('delta', (patch: Patch) => {
      const view = connections.get(country)!
      if (++view.seq !== patch.seq) errors.push('Skipped update ' + country)
      view.game = merge(view.game, patch)
      if (!measuring) return
      const record = samples[index],
        now = performance.now()
      if (record.at) record.intervals.push(now - record.at)
      record.at = now
      record.frames++
      record.bytes += Buffer.byteLength(JSON.stringify(patch))
    })
    s.emit(
      'join',
      code
        ? { country, code }
        : { country, create: { name: 'Load test', private: true, difficulty: 'normal' } },
    )
  })
}

try {
  await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve))
  const address = http.address()
  assert(address && typeof address === 'object')
  const url = 'http://127.0.0.1:' + address.port
  assert.equal(play.length, count)
  const {
    room: { code },
  } = await join(url, 0, play[0].id)
  const room = svc.rooms.get(code)!,
    game = room.game
  room.paused = true
  await Promise.all(play.slice(1).map((n, index) => join(url, index + 1, n.id, code)))
  const extra = nations.find((n) => !connections.has(n.id))!
  await assert.rejects(join(url, count, extra.id, code), /Ülke dolu/)
  sockets[count].disconnect()
  assert.equal(room.seats.size, count)
  assert.equal(connections.size, count)
  const starts = new Map<number, { x: number; y: number }>()
  const commands: Command[][] = play.map(({ id }) => {
    const startsHere = regions.filter((r) => r.home === id && r.neighbors.some((j) => regions[j].home === id))
    return Array.from({ length: 10 }, (_, i) => {
      const r = startsHere[Math.floor((i * startsHere.length) / 10)]
      const ids = Array.from({ length: 10 }, (_, j) => {
        const unit = birth(game, id, r.id, land[j % land.length])
        starts.set(unit.id, { x: unit.x, y: unit.y })
        return unit.id
      })
      const region = r.neighbors.find((j) => regions[j].home === id)!
      return { type: 'balls', ids, order: 'move', region }
    })
  })
  assert(game.units.length >= 3000)
  const start = performance.now(),
    elapsed = game.elapsed
  lag.enable()
  measuring = true
  room.paused = false
  for (let i = 0; i < count; i++)
    for (const cmd of commands[i]) {
      sockets[i].emit('cmd', cmd)
      samples[i].commands++
    }
  await sleep(15_000)
  measuring = false
  lag.disable()
  const duration = (performance.now() - start) / 1000
  const intervals = samples.flatMap((r) => r.intervals).sort((a, b) => a - b)
  const moving = Array.from(connections.values()).flatMap(({ game, country }) =>
    game.units.filter(
      (c) =>
        c.owner === country &&
        starts.has(c.id) &&
        Math.hypot(c.x - starts.get(c.id)!.x, c.y - starts.get(c.id)!.y) > 0.01,
    ),
  )
  const frames = samples.map((r) => r.frames)
  const bytes = samples.reduce((total, r) => total + r.bytes, 0)
  console.log(
    JSON.stringify(
      {
        players: room.seats.size,
        blocked31: true,
        units: game.units.length,
        seconds: round(duration),
        simulatedSeconds: round(game.elapsed - elapsed),
        acknowledged: samples.reduce((sum, r) => sum + r.received, 0),
        movedSoldiers: moving.length,
        updatesPerPlayer: [Math.min(...frames), Math.max(...frames)],
        meanHz: round(frames.reduce((n, f) => n + f, 0) / count / duration),
        intervalMs: {
          p95: round(intervals[Math.floor(0.95 * intervals.length)]),
          max: round(intervals.at(-1)!),
        },
        loopP95ms: round(lag.percentile(95) / 1e6),
        patchKiBPerPlayerPerSec: round(bytes / count / duration / 1024),
        errors: errors.length,
      },
      null,
      2,
    ),
  )
  assert.deepEqual(errors, [])
  assert(samples.every((r) => r.received === r.commands && r.frames > 1))
  assert.equal(moving.length, starts.size)
} finally {
  measuring = false
  lag.disable()
  for (const s of sockets) s.disconnect()
  await svc.close()
}
