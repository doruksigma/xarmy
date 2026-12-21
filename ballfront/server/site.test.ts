import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import test from 'node:test'
import { nation, regions } from '../src/atlas'
import { stacks } from '../src/balls-view'
import { unpack, type Reply } from '../src/site-protocol'
import { siteRequest } from './site'
import { sharedStorage } from './site-storage'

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
    assert.ok(own(await send(host, 'sync')).flat().every((u) => !u.squad))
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
  async () => {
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
    const guest = { atlas: regions.length, name: 'Guest', token: nonce(32), code, op: 'join', rid: nonce(), data: joining }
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
