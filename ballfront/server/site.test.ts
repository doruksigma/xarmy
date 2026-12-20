import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import test from 'node:test'
import { nation } from '../src/atlas'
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
      siteRequest({ token, op, data, name: 'Oyuncu', rid, code })
    const own = (r: Reply) => stacks(unpack(r.game!), 'turkey')
    const first = await send(host, 'join', {
      country: 'turkey',
      create: { name: 'Ankara', difficulty: 'normal', private: true },
      password: 'abc',
    })
    code = first.room!.code
    assert.equal(own(first).length, 10)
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
    assert.deepEqual(
      own(await send(host, 'resume')).map((s) => s.length),
      [5, 5],
    )
    await send(guest, 'say', { text: 'Merhaba', channel: 'all' })
    assert.equal((await send(host, 'sync')).chat?.at(-1)?.text, 'Merhaba')
    assert.ok((await send(guest, 'leave')).left)
    assert.equal((await send(guest, 'sync')).expired, true)
    assert.ok((await send(host, 'leave')).left)
  },
)
