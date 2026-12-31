import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { once } from 'node:events'
import test, { type TestContext } from 'node:test'
import { io, type Socket } from 'socket.io-client'
import { nation, nations, regions } from '../src/atlas'
import { config, stats } from '../src/balance'
import { stacks } from '../src/balls-view'
import { timeline } from '../src/calendar'
import { stepHistory } from '../src/history'
import { schedule, stepChronicle } from '../src/chronicle'
import { earn } from '../src/squad-progress'
import { merge, type Campaign, type Chat, type Patch, type RoomInfo } from '../src/protocol'
import { service } from './rooms'
import { readWorld, type WireCampaign } from '../src/site-protocol'

const identity = () => randomBytes(32).toString('hex')
const create = { name: 'Akdeniz', private: false, difficulty: 'normal' }
const seat = (country: string, code?: string) => ({ country, code })

function next<T>(socket: Socket, event: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const done = (value: T) => {
      clearTimeout(timer)
      resolve(event === 'world' ? (readWorld(value as WireCampaign) as T) : value)
    }
    const timer = setTimeout(() => {
      socket.off(event, done)
      reject(new Error('Timed out waiting for ' + event))
    }, 8000)
    socket.once(event, done)
  })
}

function request<T>(s: Socket, event: string, body?: unknown, expect = event) {
  const result = next<T>(s, expect)
  s.emit(event, body)
  return result
}
const join = (socket: Socket, data: object) => request<Campaign>(socket, 'join', data, 'world')
const refuse = (socket: Socket, data: unknown, event = 'cmd') =>
  request<string>(socket, event, data, 'notice')
const accepted = (socket: Socket, data: unknown) => request<string>(socket, 'cmd', data, 'ok')

async function harness(t: TestContext) {
  const http = createServer()
  const reports: string[][] = []
  const server = service(http, {
    async user(_id: string, name: string) {
      return { name, games: 0, wins: 0, regions: 0 }
    },
    async rank() {
      return []
    },
    async report(...args: string[]) {
      reports.push(args)
    },
    async finish() {},
    async close() {},
  })
  const clients: Socket[] = []
  t.after(async () => {
    for (const client of clients) client.disconnect()
    await server.close()
  })
  http.listen(0, '127.0.0.1')
  await once(http, 'listening')
  const addr = http.address()
  assert.ok(addr && typeof addr !== 'string')
  const connect = async (name: string, token = identity()) => {
    const socket = io('http://127.0.0.1:' + addr.port, {
      transports: ['websocket'],
      forceNew: true,
      reconnection: false,
      auth: { name, token, atlas: regions.length },
    })
    clients.push(socket)
    await next(socket, 'connect')
    return socket
  }
  return { server, connect, reports }
}

test('admission refuses invalid claims and occupied countries, preserves private codes and player reservations', async (t) => {
  const { server, connect } = await harness(t)
  const token = identity(),
    a = await connect('A', token),
    b = await connect('B')
  assert.equal(await refuse(a, { country: 'invalid', create }, 'join'), 'Geçersiz istek')
  assert.equal(await refuse(a, { country: 'turkey', create, money: 5000 }, 'join'), 'Geçersiz istek')
  const privateGame = await join(a, { create, country: 'turkey', password: 'pass.1936' })
  const { code, locked } = privateGame.room
  assert.ok(locked)
  const group = stacks(privateGame.game, 'turkey')
  assert.deepEqual(
    group.map((b) => b.length),
    [10],
  )
  const initial = group[0][0].squad
  assert.ok(initial && group[0].every((u) => u.squad === initial && u.squadName === '1. Ordu'))
  assert.equal(await accepted(a, { type: 'split', id: group[0][0].id, percent: 50 }), 'split')
  assert.equal(privateGame.country, 'turkey')
  assert.deepEqual(await request(b, 'rooms'), [])
  assert.equal(await refuse(b, { ...seat('germany', code), password: 'x' }, 'join'), 'Şifre hatalı')
  const duplicate = await connect('Copy', token)
  assert.equal(await refuse(a, 'not-a-country', 'switch'), 'Geçersiz ülke')
  const c = await connect('C')
  const guest = await join(c, { ...seat('germany', code), password: 'pass.1936' })
  assert.equal(guest.room.count, 2)
  const room = server.rooms.get(code)!
  // A previously queued delta may arrive before the server has handled the disconnect.
  const released = once(room.seats.get('turkey')!.socket!, 'disconnect', {
    signal: AbortSignal.timeout(8000),
  })
  a.disconnect()
  await released
  await next(c, 'delta')
  assert.equal(room.game.players.turkey, undefined, 'AI takes over the unoccupied player seat')
  assert.ok(room.seats.has('turkey'))
  const d = await connect('D')
  assert.equal(await refuse(d, { ...seat('turkey', code), password: 'pass.1936' }, 'join'), 'Ülke dolu')
  await request(d, 'resume', code, 'expired')
  const restored = await request<Campaign>(duplicate, 'resume', code, 'world')
  assert.equal(restored.country, 'turkey')
  assert.deepEqual(
    stacks(restored.game, 'turkey').map((b) => b.length),
    [5, 5],
  )
  assert.ok(
    stacks(restored.game, 'turkey')
      .flat()
      .every((u) => u.squad === initial),
  )
  assert.equal(restored.game.players.turkey, 'Copy')
  assert.ok(restored.game.elapsed >= guest.game.elapsed)
  assert.ok(restored.game.commanders.some((a) => a.id === privateGame.game.commanders[0].id))
  await request(duplicate, 'leave', undefined, 'left')
  assert.ok(!room.seats.has('turkey'))
})

test('server rejects spoofed orders, resources, prices, unit ownership and invalid movement, then applies a legal order on both clients', async (t) => {
  const { server, connect } = await harness(t)
  const a = await connect('T'),
    b = await connect('B')
  const host = await join(a, { create, country: 'turkey' })
  const { code } = host.room
  const guest = await join(b, seat('bulgaria', code))
  const game = server.rooms.get(code)!.game
  const c = host.game.commanders.find((c) => c.owner === 'turkey')!
  const other = guest.game.commanders.find((c) => c.owner === 'bulgaria')!
  const capital = nation.turkey.capital
  assert.equal(guest.game.countries.turkey.money, 0, 'foreign treasuries remain private')
  assert.ok(!guest.game.commanders.some((c) => c.owner === 'turkey'))
  for (const body of [
    null,
    { type: 'money', amount: 999999 },
    { type: 'order', order: 'defend', id: c.id, country: 'bulgaria' },
    { type: 'produce', region: capital, kind: 'tank', qty: 1, cost: 0 },
    { type: 'produce', region: capital, kind: 'tank', qty: 11 },
    { type: 'produce', region: capital, kind: 'tank', qty: -5 },
    { type: 'order', order: 'move', id: c.id, region: -1 },
    { type: 'order', order: 'defend', id: other.id },
    { type: 'skill', id: c.id, skill: 'attack' },
    { type: 'order', order: 'move', id: c.id, region: nation.bulgaria.capital },
    { type: 'order', order: 'attack', id: c.id, border: 'bulgaria' },
    { type: 'diplomacy', target: 'bulgaria', action: 'money', amount: 1000000 },
    { type: 'fleet', ids: Array.from({ length: 251 }, (_, i) => i + 1) },
  ])
    assert.ok(await refuse(a, body), JSON.stringify(body))
  assert.equal(game.countries.turkey.queue.length, 0)
  assert.equal(game.countries.turkey.money, host.game.countries.turkey.money)
  const ids = host.game.units.filter((u) => u.owner === 'turkey' && u.base === undefined).map((u) => u.id)
  const enemy = guest.game.units.find((u) => u.owner === 'bulgaria')!
  for (const body of [
    { type: 'assign', id: c.id, unit: ids[0] },
    { type: 'balls', order: 'move', ids: [ids[0], enemy.id], region: capital },
    { type: 'balls', order: 'guard', ids: [ids[0], ids[0]] },
    { type: 'balls', order: 'move', ids, region: nation.bulgaria.capital },
    { type: 'balls', order: 'attack', ids, border: 'bulgaria' },
    { type: 'split', id: ids[0], percent: 40 },
    { type: 'embark', id: enemy.id, region: capital },
  ])
    assert.ok(await refuse(a, body), JSON.stringify(body))
  assert.equal(await accepted(a, { type: 'diplomacy', action: 'alliance', target: 'bulgaria' }), 'diplomacy')
  const offer = game.offers.find((o) => o.from === 'turkey' && o.to === 'bulgaria')!
  assert.equal(await accepted(b, { type: 'respond', id: offer.id, accept: true }), 'respond')
  assert.equal(await accepted(a, { type: 'balls', ids, order: 'guard', border: 'bulgaria' }), 'balls')
  const leaderID = game.units.find((u) => u.id === ids[0])!.commander
  const snapA = await request<Campaign>(a, 'resync', undefined, 'world')
  const snapB = await request<Campaign>(b, 'resync', undefined, 'world')
  const leader = snapA.game.commanders.find((u) => u.id === leaderID)!
  assert.equal(leader.order, 'guard')
  assert.ok(leader.path.length > 0)
  assert.ok(leader.path.every((id) => regions[id].terrain !== 'sea'))
  const fromB = snapB.game.commanders.find((u) => u.id === leaderID)!
  assert.equal(fromB.order, leader.order)
  assert.equal(fromB.target, leader.target)
  const patch = await next<Patch>(b, 'delta')
  const view = merge(snapB.game, patch)
  assert.ok(view.elapsed > snapB.game.elapsed)
  assert.equal(view.units.filter((u) => u.commander === leaderID).length, config.capacity)
  assert.notEqual(view.commanders.find((u) => u.id === leaderID)!.x, fromB.x)
})

test('global chat is filtered, alliance messages have restricted audience and only recipients can report once', async (t) => {
  const { server, connect, reports } = await harness(t)
  const a = await connect('A'),
    b = await connect('B'),
    outsider = await connect('C')
  const world = await join(a, { create, country: 'turkey' }),
    code = world.room.code
  await join(b, seat('germany', code))
  await join(outsider, seat('france', code))
  const inbox: Chat[] = []
  outsider.on('chat', (m) => inbox.push(m))
  const publicDelivery = next<Chat>(outsider, 'chat')
  a.emit('say', { channel: 'all', text: 'Hi https://example.org/' })
  assert.equal((await publicDelivery).text, 'Hi •••')
  server.rooms.get(code)!.game.alliances.push(['turkey', 'germany'])
  const privateDelivery = next<Chat>(a, 'chat')
  b.emit('say', { channel: 'ally', text: 'private' })
  const privateMsg = await privateDelivery
  assert.equal(privateMsg.channel, 'ally')
  outsider.emit('report', privateMsg.id)
  assert.equal(await request(a, 'report', privateMsg.id, 'notice'), 'Bildirildi')
  a.emit('report', privateMsg.id)
  await request<RoomInfo[]>(a, 'rooms')
  await request<RoomInfo[]>(outsider, 'rooms')
  assert.equal(reports.length, 1)
  assert.equal(reports[0][2], 'private')
  assert.equal(inbox.length, 1)
})

test('30 clients may share one campaign, the next cannot take an unused country', async (t) => {
  const { connect } = await harness(t)
  const first = await connect('P0')
  const world = await join(first, { create, country: nations[0].id })
  const { code } = world.room
  const clients = await Promise.all(nations.slice(1, config.players).map((_, i) => connect('P' + (i + 1))))
  const [peer] = await Promise.all(clients.map((s, i) => join(s, seat(nations[i + 1].id, code))))
  first.emit('coop', { action: 'invite', id: peer.coop!.self })
  await request(first, 'rooms')
  const paired = await request<Campaign>(
    clients[0],
    'coop',
    { action: 'accept', id: world.coop!.self },
    'world',
  )
  assert.equal(paired.country, world.country)
  const last = await connect('Extra')
  const summary = await request<RoomInfo[]>(last, 'rooms')
  assert.equal(summary[0].count, 30)
  assert.equal(summary[0].free.length, 0)
  assert.equal(await refuse(last, seat(nations[30].id, code), 'join'), 'Ülke dolu')
  const switched = await request<Campaign>(first, 'switch', nations[30].id, 'world')
  assert.equal(switched.country, nations[30].id)
  assert.equal(switched.room.count, 30)
  assert.equal(switched.game.players[nations[0].id], 'P1', 'the partner retains the original country')
})

test('private training pauses the simulation and its aircraft production timer together', async (t) => {
  const { server, connect } = await harness(t)
  const a = await connect('Officer')
  const { room } = await join(a, { create: { ...create, training: true }, country: 'turkey' })
  const g = server.rooms.get(room.code)!.game
  await accepted(a, { type: 'produce', kind: 'fighter', qty: 1, region: nation.turkey.capital })
  assert.equal(await request(a, 'pause', undefined, 'paused'), true)
  const now = g.elapsed,
    remaining = g.countries.turkey.queue[0].remaining
  await new Promise((resolve) => setTimeout(resolve, 320))
  assert.equal(g.elapsed, now)
  assert.equal(g.countries.turkey.queue[0].remaining, remaining)
  assert.equal(await request(a, 'pause', undefined, 'paused'), false)
  await next(a, 'delta')
  assert.ok(g.elapsed > now)
  assert.ok(g.countries.turkey.queue[0].remaining < remaining)
})

test('a country change keeps the same campaign, rejects occupied seats and invalidates the old socket', async (t) => {
  const { connect, server } = await harness(t)
  const token = identity()
  const first = await connect('Host', token),
    guest = await connect('Guest')
  const start = await join(first, { create, country: 'turkey', password: 'pass.1936' })
  const code = start.room.code
  await join(guest, { ...seat('germany', code), password: 'pass.1936' })
  const room = server.rooms.get(code)!
  assert.equal(await refuse(first, 'germany', 'switch'), 'Ülke dolu')
  assert.equal(room.game.players.turkey, 'Host')
  room.game.countries.italy.fallen = true
  assert.equal(await refuse(first, 'italy', 'switch'), 'Ülke teslim oldu')
  const switched = await request<Campaign>(first, 'switch', 'france', 'world')
  assert.equal(switched.country, 'france')
  assert.equal(switched.room.code, code)
  assert.equal(switched.room.count, 2)
  assert.ok(switched.room.free.includes('turkey'))
  assert.equal(switched.game.countries.turkey.money, 0)
  assert.ok(switched.game.countries.france.money > 0)
  assert.ok(!room.seats.has('turkey'))
  const copy = await connect('New tab', token)
  const revoked = next(first, 'expired')
  const latest = await join(copy, { ...seat('spain', code), password: 'pass.1936' })
  await revoked
  assert.equal(latest.country, 'spain')
  assert.equal(latest.room.count, 2)
  assert.equal(room.game.players.france, undefined)
  assert.ok(!room.seats.has('france'))
  assert.equal(room.game.players.spain, 'New tab')
  assert.equal(await refuse(first, 'greece', 'switch'), 'Geçersiz istek')
  await request(first, 'leave', undefined, 'left')
  assert.ok(room.seats.has('spain'))
})

test('Socket.IO shares earned squad points only with their seat and resumes the spent delta', async (t) => {
  const { server, connect } = await harness(t)
  const token = identity()
  const host = await connect('Host', token)
  const guest = await connect('Guest')
  const {
    room: { code },
  } = await join(host, { create, country: 'turkey' })
  const room = server.rooms.get(code)!
  const soldier = room.game.units.find((u) => u.owner === 'turkey' && u.squad)!
  const id = soldier.squad!
  // Seed only on the authority, through the combat award path.
  earn(room.game, soldier, undefined, 100)
  const spend = { type: 'squadSkill', id, skill: 'defense', spent: 0 }
  const other = await join(guest, seat('bulgaria', code))
  assert.equal(other.game.countries.turkey.squadProgress, undefined)
  assert.equal(other.game.countries.turkey.stats.best, undefined)
  const guestPatches: Patch[] = []
  guest.on('delta', (patch) => guestPatches.push(patch))
  // Force a countries delta for the other seat as well.
  const rival = room.game.units.find((u) => u.owner === 'bulgaria' && u.squad)!
  earn(room.game, rival, undefined, 100)
  assert.ok(await refuse(guest, spend))
  assert.ok(await refuse(host, { ...spend, skill: 'invalid' }))
  assert.ok(await refuse(host, { ...spend, points: 9 }))

  // Socket.IO can deliver world and the next delta in the same batch.
  // Listen synchronously at the snapshot boundary, before the await resumes.
  const patches: Patch[] = []
  host.once('world', () => host.on('delta', (p) => patches.push(p)))
  const full = await request<Campaign>(host, 'resync', undefined, 'world')
  const before = full.game.countries.turkey.squadProgress![id]
  assert.equal(before.level, 2)
  assert.equal(before.points, 1)
  // Both commands travel before the first acknowledgement.
  const [ok, error] = await Promise.all([accepted(host, spend), refuse(host, { ...spend, skill: 'speed' })])
  assert.equal(ok, 'squadSkill')
  assert.ok(error)
  await next(host, 'delta')
  let view = full.game
  let seq = full.seq
  for (const patch of patches) {
    assert.equal(patch.seq, ++seq)
    view = merge(view, patch)
  }
  const after = view.countries.turkey.squadProgress![id]
  assert.deepEqual(after, { ...before, points: 0, skills: { ...before.skills, defense: 1 } })
  await next(guest, 'delta')
  const hidden = guestPatches.reduce(merge, other.game)
  assert.equal(hidden.countries.bulgaria.squadProgress![rival.squad!].points, 1)
  assert.equal(hidden.countries.turkey.squadProgress, undefined)
  assert.equal(hidden.countries.turkey.stats.best, undefined)

  const closed = once(room.seats.get('turkey')!.socket!, 'disconnect', { signal: AbortSignal.timeout(8000) })
  host.disconnect()
  await closed
  const again = await connect('Host', token)
  const restored = await request<Campaign>(again, 'resume', code, 'world')
  assert.equal(restored.country, 'turkey')
  assert.deepEqual(restored.game.countries.turkey.squadProgress![id], after)
  assert.ok(await refuse(again, spend))
})

test('Socket co-op sends private invites and shares an army without resetting it on disconnect', async (t) => {
  const { connect, server } = await harness(t)
  const one = identity(),
    two = identity()
  const host = await connect('Ada', one)
  const guest = await connect('Ali', two)
  const other = await connect('Cem')
  const first = await join(host, { create, country: 'turkey' })
  const code = first.room.code
  const second = await join(guest, seat('france', code))
  const third = await join(other, seat('italy', code))
  const a = first.coop!.self
  const b = second.coop!.self
  const c = third.coop!.self
  const room = server.rooms.get(code)!
  assert.ok(!JSON.stringify(third.coop).includes(one))
  const unit = stacks(first.game, 'turkey')[0][0].id
  assert.ok(await refuse(guest, { action: 'accept', id: a }, 'coop'))
  assert.equal(await accepted(host, { type: 'split', id: unit, percent: 50 }), 'split')
  const incoming = (async () => {
    for (let i = 0; i < 10; i++) {
      const patch = await next<Patch>(guest, 'delta')
      if (patch.coop?.incoming) return patch.coop
    }
  })()
  host.emit('coop', { action: 'invite', id: b })
  assert.equal((await incoming)?.incoming, a)
  assert.ok(await refuse(other, { action: 'accept', id: a }, 'coop'))
  const shared = await request<Campaign>(guest, 'coop', { action: 'accept', id: a }, 'world')
  assert.equal(shared.country, 'turkey')
  assert.equal(shared.room.count, 3)
  assert.ok(shared.room.free.includes('france'))
  assert.equal(shared.game.players.france, undefined)
  assert.deepEqual(
    stacks(shared.game, 'turkey').map((g) => g.length),
    [5, 5],
  )
  assert.equal(shared.game.countries.france.money, 0)
  assert.deepEqual(
    shared.coop!.players.filter((p) => p.country === 'turkey').map((p) => p.name),
    ['Ada', 'Ali'],
  )
  assert.equal(await refuse(host, { action: 'invite', id: c }, 'coop'), 'Ülke dolu')
  const before = shared.game.countries.turkey
  const existing = new Set(shared.game.units.map((u) => u.id))
  const qty = 3
  assert.equal(
    await accepted(guest, { type: 'produce', kind: 'infantry', qty, region: nation.turkey.capital }),
    'produce',
  )
  const view = await request<Campaign>(host, 'resync', undefined, 'world')
  const troops = view.game.units.filter((u) => u.owner === 'turkey' && !existing.has(u.id))
  assert.equal(troops.length, qty)
  assert.ok(troops.every((u) => u.kind === 'infantry' && u.region === nation.turkey.capital && u.squad))
  assert.equal(view.game.countries.turkey.queue.length, 0)
  assert.equal(view.game.countries.turkey.stats.produced, before.stats.produced + qty)
  assert.equal(view.game.countries.turkey.money, before.money - qty * stats.infantry.cost)
  assert.equal(view.coop!.outgoing, undefined)
  const chat = next<Chat>(host, 'chat')
  guest.emit('say', { channel: 'ally', text: 'Selam' })
  assert.equal((await chat).name, 'Ali')
  const closed = once(room.seats.get('turkey')!.socket!, 'disconnect', { signal: AbortSignal.timeout(8000) })
  host.disconnect()
  await closed
  assert.equal(room.game.players.turkey, 'Ali')
  assert.equal(await refuse(other, 'turkey', 'switch'), 'Ülke dolu')
  const restored = await connect('Ada', one)
  const back = await request<Campaign>(restored, 'resume', code, 'world')
  assert.equal(back.country, 'turkey')
  assert.equal(back.coop!.self, a)
  assert.equal(back.room.count, 3)
  await request(restored, 'leave', undefined, 'left')
  assert.equal(room.game.players.turkey, 'Ali')
  assert.equal(await refuse(other, 'turkey', 'switch'), 'Ülke dolu')
  const switched = await request<Campaign>(guest, 'switch', 'france', 'world')
  assert.equal(switched.game.players.turkey, undefined)
  assert.ok(switched.room.free.includes('turkey'))
})

test('Socket.IO publishes Barbarossa via room code, but normal quick join stays in 1936', async (t) => {
  const { connect } = await harness(t)
  const host = await connect('Host')
  const guest = await connect('Guest')
  const third = await connect('Quick')
  const setup = { ...create, scenario: 'barbarossa' }
  assert.equal(await refuse(host, { country: 'austria', create: setup }, 'join'), 'Ülke teslim oldu')
  assert.deepEqual(await request(host, 'rooms'), [])
  const { room, game } = await join(host, { country: 'germany', create: setup })
  assert.equal(room.scenario, 'barbarossa')
  assert.equal(game.scenario, 'barbarossa')
  assert.ok(game.wars.some((pair) => pair.includes('germany') && pair.includes('ussr')))
  assert.equal(stacks(game, 'germany').flat().length, 80)
  for (const lost of ['austria', 'france', 'belgium', 'netherlands', 'luxembourg'])
    assert.ok(!room.free.includes(lost))
  for (const id of ['vichy', 'croatia', 'slovakia']) assert.ok(room.free.includes(id))
  assert.equal(await refuse(host, 'austria', 'switch'), 'Ülke teslim oldu')
  assert.equal(await refuse(guest, seat('austria', room.code), 'join'), 'Ülke teslim oldu')
  const joined = await join(guest, seat('ussr', room.code))
  assert.equal(joined.room.scenario, 'barbarossa')
  assert.equal(stacks(joined.game, 'ussr').flat().length, 70)
  const quick = await join(third, seat('turkey'))
  assert.notEqual(quick.room.code, room.code)
  assert.equal(quick.room.scenario, undefined)
})

test('only the first co-op response to a historical decision counts, then the target chooses', async (t) => {
  const { server, connect } = await harness(t)
  const host = await connect('Host')
  const guest = await connect('Partner')
  const target = await connect('Target')
  const first = await join(host, { create, country: 'germany' })
  const code = first.room.code
  const second = await join(guest, seat('turkey', code))
  await join(target, seat('austria', code))
  host.emit('coop', { action: 'invite', id: second.coop!.self })
  await request(host, 'rooms')
  await request<Campaign>(guest, 'coop', { action: 'accept', id: first.coop!.self }, 'world')
  const g = server.rooms.get(code)!.game
  // Legacy active room upgraded across releases.
  delete g.chronicle
  g.elapsed = timeline[0].at
  stepHistory(g)
  const sync = (socket: Socket) => request<Campaign>(socket, 'resync', undefined, 'world')
  const a = (await sync(host)).game
  const b = (await sync(guest)).game
  const c = (await sync(target)).game
  assert.equal(a.history!.pending!.country, 'germany')
  assert.deepEqual(a.history!.pending, b.history!.pending)
  assert.equal(c.history!.pending, undefined)
  assert.equal(a.consentRoll, undefined)
  const answer = { type: 'history', id: a.history!.pending!.id, accept: true }
  assert.ok(await refuse(target, answer))
  assert.equal(await accepted(guest, answer), 'history')
  assert.ok(await refuse(host, { ...answer, accept: false }))
  assert.equal(g.history!.pending!.country, 'austria')
  const reply = { ...answer, id: g.history!.pending!.id }
  assert.ok(await refuse(guest, reply))
  assert.equal(await accepted(target, reply), 'history')
  assert.deepEqual(g.history!.results, ['accepted'])
  assert.equal(g.countries.austria.fallen, true)
})

test('Socket.IO keeps a pending decision private and republishes the same resolution to both seats', async (t) => {
  const { server, connect } = await harness(t)
  const host = await connect('Berlin')
  const guest = await connect('Paris')
  const { room } = await join(host, { create, country: 'germany' })
  await join(guest, seat('france', room.code))
  const g = server.rooms.get(room.code)!.game
  g.elapsed = schedule[0].at
  stepChronicle(g)
  const view = async (s: Socket) =>
    (await request<Campaign>(s, 'resync', undefined, 'world')).game.chronicle!
  const first = await view(host)
  assert.equal(first.seed, undefined)
  assert.equal(first.pending[0].event, 'rhineland')
  assert.deepEqual((await view(guest)).pending, [])
  const command = { type: 'history', id: first.pending[0].id, accept: false }
  assert.ok(await refuse(guest, command))
  async function result(s: Socket) {
    for (let i = 0; i < 10; i++) {
      const patch = await next<Patch>(s, 'delta')
      if (patch.state.chronicle?.outcomes.rhineland) return patch.state.chronicle
    }
    throw new Error('Missing decision in delta')
  }
  const changes = Promise.all([result(host), result(guest)])
  assert.equal(await accepted(host, command), 'history')
  assert.ok(await refuse(host, { ...command, accept: true }))
  const [own, other] = await changes
  assert.equal(own.outcomes.rhineland.result, 'declined')
  assert.deepEqual(own.outcomes, other.outcomes)
})

test('Socket.IO automatic training updates the host and hides standing orders from other countries', async (t) => {
  const { connect } = await harness(t)
  const host = await connect('Host'),
    guest = await connect('Guest')
  const first = await join(host, { create, country: 'turkey' })
  await join(guest, seat('greece', first.room.code))
  const order = { type: 'autoRecruit', kind: 'infantry', qty: 1, region: nation.turkey.capital }
  assert.ok(await refuse(host, { ...order, kind: 'fighter' }))
  assert.ok(await refuse(guest, order))
  const patches: Patch[] = []
  host.on('delta', (p) => patches.push(p))
  assert.equal(await accepted(host, order), 'autoRecruit')
  for (let i = 0; i < 5 && !patches.some((p) => p.state.countries?.turkey.autoRecruit); i++)
    await next(host, 'delta')
  assert.ok(patches.some((p) => p.state.countries?.turkey.autoRecruit?.infantry?.qty === 1))
  const sync = (s: Socket) => request<Campaign>(s, 'resync', undefined, 'world')
  assert.equal((await sync(host)).game.countries.turkey.autoRecruit?.infantry?.qty, 1)
  assert.equal((await sync(guest)).game.countries.turkey.autoRecruit, undefined)
})
