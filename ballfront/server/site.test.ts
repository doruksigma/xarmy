import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import test from 'node:test'
import { nation, regions } from '../src/atlas'
import { schedule, stepChronicle } from '../src/chronicle'
import { stacks } from '../src/balls-view'
import { stats } from '../src/balance'
import { unpack, type Reply } from '../src/site-protocol'
import { siteRequest } from './site'
import { archive, restore, type Stored } from '../src/campaign-storage'
import type { Game } from '../src/contract'
import { earn } from '../src/squad-progress'
import { sharedStorage, transact } from './site-storage'

const nonce = (bytes = 12) => randomBytes(bytes).toString('hex')

test(
  'site room enforces ownership, persists stack splits once and reconnects to the same board',
  { skip: sharedStorage },
  async (t) => {
    let now = Date.now()
    t.mock.method(Date, 'now', () => now)
    const host = nonce(32),
      guest = nonce(32)
    let code: string | undefined
    const send = (token: string, op: string, data?: unknown, rid = nonce()) =>
      siteRequest({ atlas: regions.length, token, op, data, name: 'Oyuncu', rid, code })
    const own = (r: Reply) => stacks(unpack(r.game!), 'turkey')
    const first = await send(host, 'join', {
      country: 'turkey',
      create: { name: 'Ankara', difficulty: 'normal', private: true },
      password: 'abc',
    })
    code = first.room!.code
    assert.deepEqual(
      own(first).map((s) => s.length),
      [10],
    )
    assert.equal(first.game!.countries.greece.money, 0)
    assert.equal(
      (await send(guest, 'rooms')).rooms!.some((r) => r.code === code),
      false,
    )
    const entry = { country: 'greece', code, password: 'abc' }
    assert.equal((await send(guest, 'join', { ...entry, password: 'wrong' })).notice, 'Şifre hatalı')
    assert.equal((await send(guest, 'join', { ...entry, country: 'turkey' })).notice, 'Ülke dolu')
    assert.equal((await send(guest, 'join', entry)).room!.count, 2)
    const ids = own(first)
      .flat()
      .map((u) => u.id)
    const squad = own(first)[0][0].squad!
    assert.ok(squad && own(first)[0].every((u) => u.squad === squad && u.squadName === '1. Ordu'))
    const rename = { type: 'squad', ids, name: 'Başkent', rename: squad }
    assert.ok((await send(guest, 'cmd', rename)).notice)
    assert.ok((await send(host, 'cmd', { ...rename, ids: ids.slice(1) })).notice)
    const renamed = await send(host, 'cmd', rename)
    assert.equal(renamed.ok, 'squad')
    assert.equal(renamed.game!.countries.turkey.money, first.game!.countries.turkey.money)
    const move = { type: 'balls', ids, order: 'move', region: nation.turkey.capital }
    assert.ok((await send(guest, 'cmd', move)).notice)
    assert.ok((await send(host, 'cmd', { ...move, money: 10000 })).notice)
    assert.equal((await send(host, 'cmd', move)).ok, 'balls')
    now += 2500
    assert.equal(own(await send(host, 'sync')).length, 1)
    const rid = nonce()
    const split = { type: 'split', id: ids[0], percent: 50 }
    assert.ok((await send(host, 'cmd', { ...split, percent: 51 })).notice)
    assert.equal((await send(host, 'cmd', split, rid)).ok, 'split')
    await send(host, 'cmd', split, rid)
    const resumed = own(await send(host, 'resume'))
    assert.ok(resumed.flat().every((u) => u.squad === squad && u.squadName === 'Başkent'))
    assert.deepEqual(
      resumed.map((s) => s.length),
      [5, 5],
    )
    assert.equal((await send(host, 'cmd', { type: 'disband', id: squad })).ok, 'disband')
    assert.ok(
      own(await send(host, 'sync'))
        .flat()
        .every((u) => !u.squad),
    )
    await send(guest, 'say', { text: 'Merhaba', channel: 'all' })
    assert.equal((await send(host, 'sync')).chat?.at(-1)?.text, 'Merhaba')
    assert.ok((await send(guest, 'leave')).left)
    assert.equal((await send(guest, 'sync')).expired, true)
    assert.ok((await send(host, 'leave')).left)
  },
)

test(
  'changing country atomically releases the previous seat to AI even in a password protected room',
  { skip: sharedStorage },
  async (t) => {
    // Compare private balances at the same simulation instant. On slower
    // hosts the French AI can otherwise spend its treasury before the switch.
    const now = Date.now()
    t.mock.method(Date, 'now', () => now)
    let code: string | undefined
    const token = nonce(32),
      lease = nonce()
    const host = (op: string, data?: unknown, session = lease, rid = nonce()) =>
      siteRequest({ atlas: regions.length, token, name: 'Host', op, rid, lease: session, code, data })
    const first = await host('join', {
      country: 'turkey',
      create: { name: 'Oda', difficulty: 'normal', private: true },
      password: 'sifre',
    })
    code = first.room!.code
    const joining = { code, country: 'germany', password: 'sifre' }
    const guest = {
      atlas: regions.length,
      name: 'Guest',
      token: nonce(32),
      code,
      op: 'join',
      rid: nonce(),
      data: joining,
    }
    assert.equal((await siteRequest(guest)).room?.count, 2)
    assert.equal((await host('switch', 'germany')).notice, 'Ülke dolu')
    assert.equal((await host('switch', 'constructor')).notice, 'Geçersiz ülke')
    assert.equal(
      (await host('join', { ...joining, country: 'italy', password: 'bad' })).notice,
      'Şifre hatalı',
    )
    assert.equal((await host('resume')).country, 'turkey')
    await host('say', { text: 'Eski ittifak', channel: 'ally' })
    const newId = nonce()
    const moved = await host('switch', 'france', lease, newId)
    assert.equal(moved.country, 'france')
    assert.equal(moved.room?.count, 2)
    assert.equal(moved.room?.code, code)
    assert.ok(moved.room?.free.includes('turkey'))
    assert.equal(moved.game!.players.turkey, undefined)
    assert.equal(moved.game!.players.france, 'Host')
    assert.equal(moved.game!.countries.turkey.money, 0)
    assert.ok(moved.game!.countries.france.money > 0)
    assert.deepEqual(moved.chat, [])
    assert.equal(
      (await host('switch', 'france', lease, newId)).country,
      'france',
      'a retried request is safe',
    )
    assert.equal((await host('leave')).expired, true)
    assert.equal((await host('switch', 'spain')).expired, true)
    assert.equal((await host('resume', undefined, newId)).country, 'france')
    const browserId = nonce()
    const browser = await host('join', { ...joining, country: 'spain' }, browserId)
    assert.equal(browser.country, 'spain')
    assert.equal(browser.room?.count, 2)
    assert.equal(browser.game!.players.france, undefined)
    assert.equal((await host('sync', undefined, newId)).expired, true)
    assert.equal((await host('resume', undefined, browserId)).country, 'spain')
    const reclaim = await siteRequest({
      ...guest,
      token: nonce(32),
      rid: nonce(),
      data: { ...joining, country: 'turkey' },
    })
    assert.equal(reclaim.country, 'turkey')
    assert.equal(reclaim.room!.count, 3)
  },
)

test('a stale client cannot enter or issue commands on a new map', { skip: sharedStorage }, async () => {
  const reply = await siteRequest({
    atlas: 2807,
    token: nonce(32),
    name: 'Oyuncu',
    op: 'join',
    rid: nonce(),
    data: { country: 'turkey' },
  })
  assert.equal(reply.expired, true)
  assert.match(reply.notice!, /Harita/)
  assert.equal(reply.game, undefined)
})

test(
  'site room protects private squad XP and rejects duplicate or competing skill upgrades across resume',
  { skip: sharedStorage },
  async (t) => {
    const now = Date.now()
    t.mock.method(Date, 'now', () => now)
    const host = nonce(32),
      guest = nonce(32)
    const leases = { [host]: nonce(), [guest]: nonce() }
    let code: string | undefined
    const send = (token: string, op: string, data?: unknown, rid = nonce()) =>
      siteRequest({ atlas: regions.length, token, name: 'Player', op, code, lease: leases[token], rid, data })
    const first = await send(host, 'join', {
      country: 'turkey',
      create: { name: 'Army', difficulty: 'normal', private: true },
    })
    code = first.room!.code
    const soldier = stacks(unpack(first.game!), 'turkey')[0][0]
    const id = soldier.squad!
    type Fixture = { game: Game }
    // The client cannot submit XP. Award it on the room stored by the real handler.
    const battle = () =>
      transact<Stored<Fixture>, void>('room:' + code, 180, (stored) => {
        assert.ok(stored)
        const room = restore<Fixture>(stored)
        earn(
          room.game,
          room.game.units.find((u) => u.id === soldier.id)!,
          undefined,
          100,
        )
        return { next: archive(room), result: undefined }
      })
    const progress = (reply: Reply) => unpack(reply.game!).countries.turkey.squadProgress![id]
    await battle()
    const other = await send(guest, 'join', { country: 'bulgaria', code })
    assert.equal(other.game!.countries.turkey.squadProgress, undefined)
    const spend = { type: 'squadSkill', id, skill: 'defense', spent: 0 }
    assert.ok((await send(guest, 'cmd', spend)).notice)
    assert.ok((await send(host, 'cmd', { ...spend, skill: 'invalid' })).notice)
    const before = progress(await send(host, 'sync'))
    assert.equal(before.xp, 100)
    assert.equal(before.points, 1)
    const rid = nonce()
    const replies = await Promise.all([send(host, 'cmd', spend, rid), send(host, 'cmd', spend)])
    assert.equal(replies.filter((r) => r.ok === 'squadSkill').length, 1)
    assert.equal(replies.filter((r) => r.notice).length, 1)
    const after = progress(await send(host, 'resume'))
    assert.deepEqual(after, { ...before, points: 0, skills: { ...before.skills, defense: 1 } })
    assert.equal((await send(guest, 'sync')).game!.countries.turkey.squadProgress, undefined)

    // A delayed retry must not use a point earned after the first approval.
    await battle()
    await send(host, 'cmd', spend, rid)
    assert.ok((await send(host, 'cmd', spend)).notice)
    const newer = progress(await send(host, 'resume'))
    assert.deepEqual(newer, { ...after, xp: 200, points: 1, level: 3 })
    const next = progress(await send(host, 'cmd', { ...spend, skill: 'speed', spent: 1 }))
    assert.deepEqual(next, { ...newer, points: 0, skills: { ...newer.skills, speed: 1 } })
  },
)

test(
  'Next site co-op uses one shared treasury, two private leases and only the intended recipient',
  { skip: sharedStorage },
  async (t) => {
    let now = Date.now()
    t.mock.method(Date, 'now', () => now)
    const host = nonce(32),
      guest = nonce(32),
      other = nonce(32)
    const leases = { [host]: nonce(), [guest]: nonce(), [other]: nonce() }
    const names = { [host]: 'Ada', [guest]: 'Ali', [other]: 'Cem' }
    let code: string | undefined
    const send = (token: string, op: string, data?: unknown, rid = nonce(), lease = leases[token]) =>
      siteRequest({ atlas: regions.length, token, op, code, name: names[token], rid, lease, data })
    const first = await send(host, 'join', {
      country: 'turkey',
      create: { name: 'Oda', difficulty: 'normal', private: true },
    })
    code = first.room!.code
    const second = await send(guest, 'join', { country: 'france', code })
    const third = await send(other, 'join', { country: 'italy', code })
    const a = first.coop!.self,
      b = second.coop!.self,
      c = third.coop!.self
    const invite = { action: 'invite', id: b },
      accept = { action: 'accept', id: a }
    assert.ok((await send(guest, 'coop', accept)).notice)
    assert.ok((await send(host, 'coop', { ...invite, country: 'italy' })).notice)
    assert.equal((await send(host, 'coop', invite)).coop?.outgoing, b)
    assert.equal((await send(guest, 'sync')).coop?.incoming, a)
    const observer = await send(other, 'sync')
    assert.equal(observer.coop?.incoming, undefined)
    assert.equal(observer.coop?.outgoing, undefined)
    for (const secret of [host, leases[host], guest, leases[guest]])
      assert.ok(!JSON.stringify(observer).includes(secret))
    assert.ok((await send(other, 'coop', accept)).notice)
    assert.equal((await send(guest, 'coop', { action: 'decline', id: a })).coop?.incoming, undefined)
    assert.ok((await send(guest, 'coop', accept)).notice)
    await send(host, 'coop', invite)
    await send(host, 'coop', { action: 'cancel', id: b })
    assert.ok((await send(guest, 'coop', accept)).notice)
    await send(guest, 'say', { channel: 'ally', text: 'private' })
    await send(host, 'coop', invite)
    const rid = nonce(),
      old = leases[guest]
    const joined = await send(guest, 'coop', accept, rid)
    assert.equal(joined.room?.count, 3)
    assert.equal(joined.country, 'turkey')
    assert.deepEqual(joined.chat, [])
    assert.equal(joined.game!.players.france, undefined)
    assert.ok(joined.room?.free.includes('france'))
    assert.ok(!joined.room?.free.includes('turkey'))
    assert.equal((await send(guest, 'coop', accept, rid)).country, 'turkey')
    leases[guest] = rid
    const train = { type: 'produce', kind: 'tank', qty: 2, region: nation.turkey.capital }
    assert.ok((await send(guest, 'cmd', train, nonce(), old)).expired)
    const order = nonce()
    const delivered = await send(guest, 'cmd', train, order)
    assert.equal(delivered.ok, 'produce')
    assert.equal(delivered.game!.elapsed, joined.game!.elapsed)
    const original = new Set(joined.game!.units.map((u) => u.id))
    const recruits = (reply: Reply) =>
      reply.game!.units.filter((u) => u.owner === 'turkey' && !original.has(u.id))
    const tanks = recruits(delivered)
    assert.equal(tanks.length, train.qty)
    assert.ok(tanks.every((u) => u.kind === 'tank' && u.region === train.region && u.squad))
    assert.deepEqual(recruits(await send(guest, 'cmd', train, order)), tanks)
    const together = await send(host, 'sync')
    assert.deepEqual(
      together.coop!.players.filter((p) => p.country === 'turkey').map((p) => p.name),
      ['Ada', 'Ali'],
    )
    assert.deepEqual(recruits(together), tanks)
    const before = joined.game!.countries.turkey
    const paid = together.game!.countries.turkey
    assert.equal(paid.queue.length, 0)
    assert.equal(paid.stats.produced, before.stats.produced + train.qty)
    assert.equal(paid.money, before.money - stats.tank.cost * train.qty)
    assert.equal(paid.people, before.people - stats.tank.people * train.qty)
    assert.equal(paid.oil, before.oil - stats.tank.oil * train.qty)
    // Aircraft orders still take time and are shared only by the two co-commanders.
    assert.equal((await send(guest, 'cmd', { ...train, kind: 'fighter', qty: 1 })).ok, 'produce')
    assert.equal((await send(host, 'sync')).game!.countries.turkey.queue[0].kind, 'fighter')
    assert.equal((await send(other, 'sync')).game!.countries.turkey.queue.length, 0)
    assert.ok((await send(host, 'coop', { action: 'invite', id: c })).notice)
    now += 16000
    const back = await send(guest, 'resume')
    assert.equal(back.game!.players.turkey, 'Ali')
    assert.equal(back.country, 'turkey')
    assert.equal((await send(host, 'resume')).country, 'turkey')
    assert.ok((await send(host, 'leave')).left)
    assert.equal((await send(other, 'switch', 'turkey')).notice, 'Ülke dolu')
    assert.equal((await send(guest, 'sync')).game!.players.turkey, 'Ali')
    assert.ok((await send(guest, 'leave')).left)
    assert.equal((await send(other, 'switch', 'turkey')).country, 'turkey')
  },
)

test(
  'Next site preserves the 1941 scenario in storage, room listings, coded joins and resume',
  { skip: sharedStorage },
  async (t) => {
    const now = Date.now()
    t.mock.method(Date, 'now', () => now)
    const host = nonce(32),
      guest = nonce(32),
      third = nonce(32)
    let code: string | undefined
    const send = (token: string, op: string, data?: unknown) =>
      siteRequest({ atlas: regions.length, name: 'Oyuncu', token, op, data, rid: nonce(), code })
    const create = { name: 'Barbarossa', private: false, difficulty: 'normal', scenario: 'barbarossa' }
    assert.equal((await send(host, 'join', { country: 'austria', create })).notice, 'Ülke teslim oldu')
    const first = await send(host, 'join', { country: 'germany', create })
    assert.equal(first.game?.scenario, 'barbarossa')
    code = first.room!.code
    const listing = (await send(guest, 'rooms')).rooms!.find((r) => r.code === code)!
    assert.equal(listing.scenario, 'barbarossa')
    for (const lost of ['austria', 'france', 'belgium', 'netherlands', 'luxembourg'])
      assert.ok(!listing.free.includes(lost))
    for (const id of ['vichy', 'croatia', 'slovakia']) assert.ok(listing.free.includes(id))
    assert.equal((await send(guest, 'join', { country: 'austria', code })).notice, 'Ülke teslim oldu')
    const joined = await send(guest, 'join', { country: 'ussr', code })
    assert.equal(joined.room?.scenario, 'barbarossa')
    assert.equal(stacks(unpack(joined.game!), 'ussr').flat().length, 70)
    const resumed = await send(host, 'resume')
    assert.equal(resumed.game?.scenario, 'barbarossa')
    assert.equal(stacks(unpack(resumed.game!), 'germany').flat().length, 80)
    const western = await send(nonce(32), 'join', { country: 'vichy', code })
    assert.equal(western.country, 'vichy')
    for (const view of [first, joined, resumed, western]) {
      const g = unpack(view.game!)
      assert.equal(g.provinces[nation.france.capital].owner, 'germany')
      assert.equal(g.provinces[nation.vichy.capital].owner, 'vichy')
    }
    const quick = await send(third, 'join', { country: 'turkey' })
    assert.notEqual(quick.room?.code, code)
    assert.equal(quick.room?.scenario, undefined)
    assert.ok(!quick.room?.free.includes('vichy'))
    assert.equal(
      (await send(nonce(32), 'join', { country: 'vichy', code: quick.room!.code })).notice,
      'Geçersiz ülke',
    )
  },
)

test(
  'site archive preserves private decisions, authoritative voting and the shared outcome across a resume',
  { skip: sharedStorage },
  async (t) => {
    const now = Date.now()
    t.mock.method(Date, 'now', () => now)
    const host = nonce(32), guest = nonce(32)
    let code: string | undefined
    const send = (token: string, op: string, data?: unknown) =>
      siteRequest({ atlas: regions.length, token, name: 'Player', op, code, rid: nonce(), data })
    const first = await send(host, 'join', {
      country: 'germany',
      create: { name: 'Rhein', difficulty: 'normal', private: true },
    })
    code = first.room!.code
    await send(guest, 'join', { country: 'france', code })
    type Fixture = { game: Game }
    await transact<Stored<Fixture>, void>('room:' + code, 180, (stored) => {
      assert.ok(stored)
      const room = restore<Fixture>(stored)
      room.game.elapsed = schedule[0].at
      stepChronicle(room.game)
      return { next: archive(room), result: undefined }
    })
    const diary = async (token: string, op: string) => unpack((await send(token, op)).game!).chronicle!
    const waiting = await diary(host, 'resume')
    assert.equal(waiting.pending[0].event, 'rhineland')
    assert.equal(waiting.seed, undefined)
    assert.deepEqual((await diary(guest, 'sync')).pending, [])
    const command = { type: 'history', id: waiting.pending[0].id, accept: true }
    assert.ok((await send(guest, 'cmd', command)).notice)
    assert.equal((await send(host, 'cmd', command)).notice, undefined)
    assert.ok((await send(host, 'cmd', { ...command, accept: false })).notice)
    const after = await diary(host, 'resume')
    assert.equal(after.outcomes.rhineland.result, 'accepted')
    assert.deepEqual(after.pending, [])
    assert.deepEqual((await diary(guest, 'sync')).outcomes, after.outcomes)
  },
)

test(
  'site repeat training validates the seat, survives resume and never charges twice for one request',
  { skip: sharedStorage },
  async () => {
    const host = nonce(32),
      guest = nonce(32)
    let code: string | undefined
    const send = (token: string, op: string, data?: unknown, rid = nonce()) =>
      siteRequest({ atlas: regions.length, token, name: 'Test', op, data, rid, code })
    const room = await send(host, 'join', {
      country: 'turkey',
      create: { name: 'Auto', difficulty: 'normal', private: true },
    })
    code = room.room!.code
    await send(guest, 'join', { code, country: 'greece' })
    const order = { type: 'autoRecruit', region: nation.turkey.capital, kind: 'infantry', qty: 1 }
    assert.ok((await send(guest, 'cmd', order)).notice)
    assert.ok((await send(host, 'cmd', { ...order, qty: 11 })).notice)
    assert.ok((await send(host, 'cmd', { ...order, price: 0 })).notice)
    const rid = nonce()
    assert.equal((await send(host, 'cmd', order, rid)).ok, 'autoRecruit')
    await send(host, 'cmd', order, rid)
    const restored = (await send(host, 'resume')).game!.countries.turkey
    assert.equal(restored.stats.produced, 1)
    assert.equal(restored.autoRecruit?.infantry?.qty, 1)
    assert.equal((await send(guest, 'sync')).game!.countries.turkey.autoRecruit, undefined)
    await send(host, 'leave')
    await send(guest, 'leave')
  },
)
