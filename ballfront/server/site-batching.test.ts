import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import test from 'node:test'
import { nation, regions } from '../src/atlas'
import { mergeSite, unpack } from '../src/site-protocol'

// Import the site handler after selecting a simulated remote store in this
// isolated test process. Use barriers rather than relying on wall-clock races.
test('staggered orders share the room read, retain fog and recover from a failed write', async (t) => {
  const old = [process.env.UPSTASH_REDIS_REST_URL, process.env.UPSTASH_REDIS_REST_TOKEN]
  process.env.UPSTASH_REDIS_REST_URL = 'https://storage.invalid/'
  process.env.UPSTASH_REDIS_REST_TOKEN = 'test-only'
  t.after(() => {
    const vars = ['UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN']
    vars.forEach((key, i) => {
      if (old[i] === undefined) delete process.env[key]
      else process.env[key] = old[i]
    })
  })
  const { siteRequest } = await import('./site')
  const now = Date.now()
  t.mock.method(Date, 'now', () => now)
  let signalRead!: () => void, releaseRead!: () => void
  const entered = new Promise<void>((resolve) => (signalRead = resolve))
  const release = new Promise<void>((resolve) => (releaseRead = resolve))
  let blocked = false,
    fail = false,
    writes = 0,
    reads = 0
  let version: string | null = null,
    state: string | null = null
  t.mock.method(globalThis, 'fetch', async (_url: URL, init: RequestInit) => {
    const cmd = JSON.parse(String(init.body))
    if (cmd[0] === 'HMGET') {
      reads++
      if (blocked) {
        signalRead()
        await release
      }
      return Response.json({ result: [version, state] })
    }
    assert.equal(cmd[0], 'EVAL')
    assert.equal(cmd[4], version ?? '')
    if (fail) {
      fail = false
      throw Error('Store unavailable')
    }
    writes++
    version = cmd[5]
    state = cmd[6]
    return Response.json({ result: 1 })
  })
  const id = (size = 12) => randomBytes(size).toString('hex')
  const host = id(32),
    guest = id(32)
  const leases = { [host]: id(), [guest]: id() }
  let code: string | undefined
  const send = (
    token: string,
    op: string,
    data?: unknown,
    revision = 'new',
    lease = leases[token],
    rid = id(),
  ) => siteRequest({ name: 'Player', atlas: regions.length, token, op, data, code, lease, revision, rid })
  const hostBoard = await send(host, 'join', {
    country: 'turkey',
    create: { name: 'Batch', private: true, difficulty: 'normal' },
  })
  code = hostBoard.room!.code
  const guestBoard = await send(guest, 'join', { country: 'bulgaria', code })
  const train = (country: string) => ({
    type: 'produce',
    region: nation[country].capital,
    kind: 'infantry',
    qty: 1,
  })
  const unitCount = (country: string, g: ReturnType<typeof unpack>) =>
    g.units.filter((u) => u.owner === country).length
  const initial = unpack(hostBoard.game!)
  const troops = unitCount('turkey', initial)
  reads = writes = 0
  blocked = true
  // While a previous sync is in flight, all newer requests must wait for a
  // fresh snapshot. Their three replies can share a single subsequent read.
  const prior = send(id(32), 'sync')
  await entered
  const first = send(host, 'cmd', train('turkey'), hostBoard.revision)
  const second = send(guest, 'cmd', train('bulgaria'), guestBoard.revision)
  const stale = send(host, 'sync', undefined, 'new', id())
  releaseRead()
  const [a, b, unauthorized] = await Promise.all([first, second, stale])
  assert.deepEqual(await prior, { expired: true })
  assert.equal(reads, 2)
  assert.equal(writes, 1)
  assert.deepEqual(unauthorized, { expired: true })
  assert.equal(a.ok, 'produce')
  assert.equal(b.ok, 'produce')
  const view = mergeSite(initial, a.patch!)
  const other = mergeSite(unpack(guestBoard.game!), b.patch!)
  assert.equal(unitCount('turkey', view), troops + 1)
  assert.equal(view.countries.bulgaria.money, 0)
  assert.equal(other.countries.turkey.money, 0)
  assert.equal(unitCount('bulgaria', other), unitCount('bulgaria', unpack(guestBoard.game!)) + 1)

  const [bad, accepted] = await Promise.all([
    send(host, 'cmd', train('bulgaria')),
    send(guest, 'cmd', train('bulgaria')),
  ])
  assert.ok(bad.notice)
  assert.equal(accepted.ok, 'produce')
  assert.equal(unitCount('bulgaria', unpack(accepted.game!)), unitCount('bulgaria', other) + 1)

  fail = true
  await assert.rejects(send(host, 'cmd', train('turkey')), /Oda deposuna/)
  const current = await send(host, 'sync', undefined, a.revision)
  assert.ok(current.patch)
  assert.equal(unitCount('turkey', mergeSite(view, current.patch)), troops + 1)

  // A country switch cannot be overtaken by a batched old-tab command.
  const fresh = id()
  const [changed, oldTab, resumed] = await Promise.all([
    send(host, 'switch', 'italy', 'new', leases[host], fresh),
    send(host, 'cmd', train('turkey')),
    send(host, 'resume', undefined, 'new', fresh),
  ])
  assert.equal(changed.country, 'italy')
  assert.deepEqual(oldTab, { expired: true })
  assert.equal(resumed.country, 'italy')
  assert.equal(resumed.game?.countries.turkey.money, 0)
  assert.ok(resumed.game!.countries.italy.money > 0)
})
