import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { inflateRawSync } from 'node:zlib'

const keys = ['UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN', 'KV_REST_API_URL', 'KV_REST_API_TOKEN']
async function storage(t: TestContext, mode: string): Promise<typeof import('./site-storage')> {
  const old = keys.map((k) => process.env[k])
  t.after(() =>
    keys.forEach((k, i) => {
      if (old[i] === undefined) delete process.env[k]
      else process.env[k] = old[i]
    }),
  )
  for (const k of keys) delete process.env[k]
  if (mode !== 'local') {
    const offset = mode === 'kv' ? 2 : 0
    process.env[keys[offset]] = 'https://storage.invalid/'
    process.env[keys[offset + 1]] = 'private-test-value'
  }
  return import('./site-storage.ts?' + mode)
}

type State = { troops: number[] }
test('local reads cannot commit mutations or postpone expiry', async (t) => {
  const { transact, sharedStorage } = await storage(t, 'local')
  assert.equal(sharedStorage, false)
  let time = Date.now()
  t.mock.method(Date, 'now', () => time)
  const read = () => transact<State, State | null>('room:local', 20, (current) => ({ result: current }))
  const obj = { troops: [1, 2] }
  await transact('room:local', 1, () => ({ next: obj, result: null }))
  obj.troops.push(3)
  ;(await read())!.troops.push(4)
  await transact<State, null>('room:local', 3, (current) => {
    current!.troops.pop()
    return { result: null }
  })
  assert.deepEqual(await read(), { troops: [1, 2] })
  time += 1000
  assert.equal(await read(), null)
})

test('remote conflicts retry from new snapshot and compress payload, version and TTL are atomic', async (t) => {
  const { transact, sharedStorage } = await storage(t, 'kv')
  assert.equal(sharedStorage, true)
  let version: string | null = null,
    payload: string | null = null,
    retries = 0
  t.mock.method(globalThis, 'fetch', async (_url: URL, init: RequestInit) => {
    const cmd = JSON.parse(String(init.body))
    const respond = (result: unknown) => Response.json({ result })
    if (cmd[0] === 'HMGET') {
      assert.deepEqual(cmd, ['HMGET', 'xarmy:ballfront:v1:room:alpha', 'rev', 'state'])
      return respond([version, payload])
    }
    assert.equal(cmd[0], 'EVAL')
    assert.equal(cmd[2], 1)
    assert.equal(cmd[3], 'xarmy:ballfront:v1:room:alpha')
    assert.equal(cmd[7], 180)
    if (cmd[4] !== (version ?? '')) {
      retries++
      return respond(0)
    }
    version = cmd[5]
    payload = cmd[6]
    return respond(1)
  })
  const add = (n: number) =>
    transact<State, number>('room:alpha', 180, (current) => {
      const next = current ?? { troops: [] }
      next.troops.push(n)
      return { next, result: next.troops.length }
    })
  const done = await Promise.all([add(1), add(2), add(3)])
  assert.deepEqual(done.sort(), [1, 2, 3])
  assert.ok(retries >= 1)
  const json = inflateRawSync(Buffer.from(payload!, 'base64')).toString()
  assert.deepEqual(JSON.parse(json).troops.sort(), [1, 2, 3])
  payload = 'malformed'
  await assert.rejects(add(4), /Oda verisi/)
})
test('network failure does not expose data or create a second room in memory', async (t) => {
  const { transact, sharedStorage } = await storage(t, 'upstash')
  assert.equal(sharedStorage, true)
  t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('private-test-value')
  })
  await assert.rejects(
    transact('test', 180, () => ({ result: true })),
    /^Error: Oda deposuna ulaşılamadı/,
  )
})
