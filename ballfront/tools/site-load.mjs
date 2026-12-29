import { randomBytes } from 'node:crypto'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import europe from '../src/atlas.json' with { type: 'json' }
import earth from '../src/world-atlas.json' with { type: 'json' }
const atlas = process.env.BF_WORLD === '1' ? earth : europe

// This is a transport stress test for a local Next process, not a WebGL or
// Socket.IO benchmark. Run it without Redis credentials so the store is local.
const url = new URL(
  atlas === earth ? '/api/ballfront?theatre=world' : '/api/ballfront',
  process.env.BF_SITE || 'http://127.0.0.1:3000',
)
assert(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
const seats = []
const id = () => randomBytes(12).toString('hex')
let code,
  full = 0,
  deltas = 0,
  bytes = 0
const dur = []
async function call(s, op, data) {
  const started = performance.now()
  const r = await fetch(url, {
    method: 'POST',
    redirect: 'error',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      atlas: atlas.regions.length + atlas.rings.length,
      ...s,
      op,
      data,
      code,
      rid: op === 'join' ? s.lease : id(),
    }),
  })
  const text = await r.text()
  const j = JSON.parse(text)
  assert.ok(r.ok && !j.expired && !j.notice, j.notice || String(r.status))
  if (op !== 'leave') {
    assert.ok(j.revision)
    assert.ok(j.game || j.patch)
    s.revision = j.revision
  }
  if (op === 'sync') {
    dur.push(performance.now() - started)
    if (j.patch) deltas++
    else full++
    bytes += Buffer.byteLength(text)
    assert.equal(j.room.count, 30)
  }
  return j
}
try {
  for (let i = 0; i < 30; i++) {
    const s = { token: randomBytes(32).toString('hex'), name: 'Tester ' + i, lease: id(), revision: 'new' }
    const j = await call(s, 'join', {
      country: atlas.nations[i].id,
      ...(code ? { code } : { create: { name: 'Stress', difficulty: 'normal', private: true } }),
    })
    code = j.room.code
    seats.push(s)
  }
  const start = performance.now()
  for (let i = 0; i < 12; i++) {
    await delay(Math.max(0, start + 500 * i - performance.now()))
    const replies = await Promise.all(seats.map((s) => call(s, 'sync')))
    replies.forEach((reply, i) => assert.equal(reply.country, atlas.nations[i].id))
  }
  dur.sort((a, b) => a - b)
  const num = dur.length
  assert.equal(num, 360)
  assert.ok(deltas > 0)
  console.log({
    players: seats.length,
    num,
    deltas,
    full,
    meanBytes: Math.round(bytes / num),
    p50Ms: Math.round(dur[Math.floor(num * 0.5)]),
    p95Ms: Math.round(dur[Math.floor(num * 0.95)]),
    worstMs: Math.round(dur.at(-1)),
  })
} finally {
  for (const s of seats) await call(s, 'leave')
}
