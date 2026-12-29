import { world } from '../src/atlas'
import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { deflateRawSync, inflateRawSync } from 'node:zlib'

type Change<T, R> = { next?: T; result: R }
type LocalEntry = { expires: number; json: string }

const pairs = [
  [process.env.UPSTASH_REDIS_REST_URL, process.env.UPSTASH_REDIS_REST_TOKEN],
  [process.env.KV_REST_API_URL, process.env.KV_REST_API_TOKEN],
]
const credentials = pairs.find(([url, token]) => url && token)
export const sharedStorage = !!credentials
const missingCredentials = !credentials && pairs.some((pair) => pair.some(Boolean))
const maxBytes = 16 * 1024 * 1024
const unavailable = 'Oda deposuna ulaşılamadı. Lütfen tekrar dene.'
const invalid = 'Oda verisi okunamadı.'
const scope = globalThis as typeof globalThis & { ballfrontRooms?: Map<string, LocalEntry> }
const local = (scope.ballfrontRooms ??= new Map<string, LocalEntry>())
let sweepAt = 0

async function redis(command: (string | number)[]) {
  try {
    const [url, token] = credentials!
    const endpoint = new URL(url!)
    if (
      endpoint.protocol !== 'https:' ||
      endpoint.username ||
      endpoint.password ||
      endpoint.search ||
      endpoint.hash
    )
      throw new Error()
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(command),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    })
    if (!response.ok) throw new Error()
    const body: unknown = await response.json()
    if (!body || typeof body !== 'object' || 'error' in body || !('result' in body)) throw new Error()
    return body.result
  } catch {
    // Do not expose credentials, error bodies, or a private game snapshot.
    throw new Error(unavailable)
  }
}

// Each write gets a fresh token, including when an expired room code is reused.
// Only compare this short token. Never send the old snapshot back with the new one.
const commit = `
local version = redis.call('HGET', KEYS[1], 'rev')
if (version or '') ~= ARGV[1] then return 0 end
redis.call('HSET', KEYS[1], 'rev', ARGV[2], 'state', ARGV[3])
redis.call('EXPIRE', KEYS[1], ARGV[4])
return 1
`

function encode<T>(data: T): string {
  const json = JSON.stringify(data)
  if (Buffer.byteLength(json) > maxBytes) throw new Error('Oda veri sınırı aşıldı.')
  return json
}

function decode<T>(data: string): T {
  try {
    const json = inflateRawSync(Buffer.from(data, 'base64'), { maxOutputLength: maxBytes })
    return JSON.parse(json.toString()) as T
  } catch {
    throw new Error(invalid)
  }
}

/** The callback must be synchronous, JSON-safe, and may retry on contention.
 * Returning just result never saves a mutation or extends the expiration. */
export async function transact<T, R>(
  key: string,
  ttlSeconds: number,
  work: (current: T | null) => Change<T, R>,
): Promise<R> {
  if (
    !key ||
    key.length > 512 ||
    !Number.isSafeInteger(ttlSeconds) ||
    ttlSeconds < 1 ||
    ttlSeconds > 2147483647
  )
    throw new Error('Geçersiz kayıt.')
  // Saved province IDs refer to an exact atlas. Isolate games, keep player records.
  const version = key.startsWith('room:') || key === 'lobby' ? (world ? 'world1' : 'v2') : 'v1'
  const id = 'xarmy:ballfront:' + version + ':' + key
  // A partially configured or unavailable shared store must never create a
  // divergent local copy of a multiplayer match.
  if (missingCredentials) throw new Error(unavailable)
  if (!sharedStorage) {
    const now = Date.now()
    if (now >= sweepAt) {
      sweepAt = now + 30000
      for (const [k, entry] of local) if (entry.expires <= now) local.delete(k)
    }
    const entry = local.get(id)
    const change = work(entry && entry.expires > now ? JSON.parse(entry.json) : null)
    if (change.next !== undefined)
      local.set(id, { expires: now + ttlSeconds * 1000, json: encode(change.next) })
    return change.result
  }

  for (let attempt = 0; attempt < 16; attempt++) {
    const pair = await redis(['HMGET', id, 'rev', 'state'])
    if (!Array.isArray(pair) || pair.length !== 2) throw new Error(invalid)
    const [version, payload] = pair
    if (
      !(version === null && payload === null) &&
      !(typeof version === 'string' && version && typeof payload === 'string')
    )
      throw new Error(invalid)
    const change = work(payload === null ? null : decode<T>(payload))
    if (change.next === undefined) return change.result
    const data = deflateRawSync(encode(change.next), { level: 1 }).toString('base64')
    if (data.length > 8 * 1024 * 1024) throw new Error('Oda veri sınırı aşıldı.')
    const saved = await redis(['EVAL', commit, 1, id, version ?? '', randomUUID(), data, ttlSeconds])
    if (saved === 1) return change.result
    if (saved !== 0) throw new Error(unavailable)
    await delay(1 + Math.random() * Math.min(60, 3 * (attempt + 1)))
  }
  throw new Error('Oda meşgul. Lütfen tekrar dene.')
}
