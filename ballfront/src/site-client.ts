import { regions } from './atlas'
import { unpack, type Reply } from './site-protocol'
import type { Difficulty } from './contract'
import type { Campaign } from './protocol'
type Auth = { name: string; token: string }
interface Join {
  solo?: boolean
  soloDifficulty?: Difficulty
  country: string
  create?: { training?: boolean; difficulty?: string }
}
const key = 'ballfront:1936:local:3'
const seatKey = 'ballfront:1936:lease'
const nonce = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(12)), (n) => n.toString(16).padStart(2, '0')).join('')

// The same UI runs on the standalone Socket.IO server and the Next site.
// Online commands are serialized and carry retry IDs. A local match never
// sends game state, resources, scores or identities to the room service.
export class SiteClient {
  private events = new EventTarget()
  private worker?: Worker
  private room?: string
  private lease?: string
  private lastChat = 0
  private timer = 0
  private pending: Promise<void> = Promise.resolve()
  private closed = true
  private failures = 0
  private duration = 0
  connected = false
  constructor(public auth: Auth) {}
  on<T>(name: string, fn: (arg: T) => void) {
    this.events.addEventListener(name, (e) => fn((e as CustomEvent<T>).detail))
  }
  private publish(name: string, data?: unknown) {
    this.events.dispatchEvent(new CustomEvent(name, { detail: data }))
  }
  connect() {
    this.connected = true
    this.closed = false
    this.publish('connect')
    this.emit('profile')
  }
  disconnect() {
    this.closed = true
    this.connected = false
    this.reset()
  }
  private reset() {
    this.room = undefined
    this.lease = undefined
    try {
      sessionStorage.removeItem(seatKey)
    } catch {}
    this.lastChat = 0
    clearTimeout(this.timer)
    this.worker?.terminate()
    this.worker = undefined
  }
  private local(start?: Join) {
    this.reset()
    const worker = new Worker(new URL('./local-match.worker.ts', import.meta.url), { type: 'module' })
    this.worker = worker
    worker.onmessage = ({ data: { event, data } }) => {
      if (worker !== this.worker) return
      if (event === 'save') {
        try {
          sessionStorage.setItem(key, data)
        } catch {
          /* tab storage may be disabled */
        }
        return
      }
      if (event === 'expired') this.reset()
      this.publish(event, data)
    }
    worker.onerror = () => {
      if (worker !== this.worker) return
      this.reset()
      this.publish('expired')
    }
    if (start)
      worker.postMessage({
        op: 'start',
        name: this.auth.name,
        country: start.country,
        training: start.create?.training,
        difficulty: start.solo ? (start.soloDifficulty ?? 'easy') : start.create?.difficulty,
      })
    else {
      let data
      try {
        data = sessionStorage.getItem(key)
      } catch {}
      worker.postMessage({ op: 'resume', data })
    }
  }
  emit(event: string, data?: unknown) {
    if (this.closed) return
    if (event === 'join' && ((data as Join)?.solo || (data as Join)?.create?.training)) {
      this.local(data as Join)
      return
    }
    if (event === 'resume' && (data === 'TRAIN' || data === 'SOLO')) {
      this.local()
      return
    }
    if (this.worker) {
      if (event === 'leave') {
        this.reset()
        try {
          sessionStorage.removeItem(key)
        } catch {}
        this.publish('left')
        return
      }
      this.worker.postMessage({ op: event, data })
      return
    }
    if (event === 'resync') event = 'sync'
    if (event === 'resume') {
      this.room = String(data)
      try {
        this.lease = sessionStorage.getItem(seatKey) || undefined
      } catch {}
    }
    if (event === 'rooms' && this.room) return
    const id = nonce()
    this.pending = this.pending
      .then(() => this.request(event, data, id))
      .catch(() => {
        if (this.closed || this.worker) return
        if (event === 'leave') {
          this.reset()
          this.publish('left')
          return
        }
        if (event !== 'rooms' && !(event === 'profile' && !data))
          this.publish('notice', 'Oda bağlantısı kurulamadı. Lütfen tekrar dene.')
        if (this.room) this.schedule(Math.min(5000, 650 * Math.pow(2, this.failures++)))
      })
  }
  private schedule(delay: number) {
    clearTimeout(this.timer)
    this.timer = window.setTimeout(() => {
      if (this.room) this.emit('sync')
    }, delay)
  }
  private async request(op: string, data: unknown, rid: string) {
    if (this.closed || this.worker) return
    if (!this.room && ['leave', 'sync', 'switch', 'cmd', 'say', 'report'].includes(op)) return
    if (this.room) clearTimeout(this.timer)
    const start = performance.now()
    const lease = op === 'join' ? rid : this.lease
    const body = JSON.stringify({ ...this.auth, atlas: regions.length, code: this.room, op, data, rid, lease, after: this.lastChat })
    const query = () =>
      fetch('/api/ballfront', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body,
        signal: AbortSignal.timeout(12000),
      })
    const response = await query().catch((e) =>
      op === 'cmd' || op === 'switch' ? query() : Promise.reject(e),
    )
    const reply: Reply = await response.json()
    if (this.closed || this.worker) return
    this.duration = Math.round(performance.now() - start)
    this.publish('ping', this.duration)
    if (!response.ok && op === 'sync') throw new Error()
    this.failures = 0
    if (reply.expired || reply.left) {
      this.reset()
      this.publish(reply.expired ? 'expired' : 'left')
      if (reply.notice) this.publish('notice', reply.notice)
      return
    }
    if (reply.game && reply.country && reply.room) {
      this.room = reply.room.code
      if (op === 'join' || op === 'switch') {
        this.lastChat = 0
        this.lease = lease ? rid : undefined
        if (this.lease)
          try {
            sessionStorage.setItem(seatKey, this.lease)
          } catch {}
      }
      const s: Campaign = { game: unpack(reply.game), room: reply.room, country: reply.country, seq: 1 }
      this.publish(op === 'join' || op === 'resume' || op === 'switch' ? 'world' : 'frame', s)
      for (const msg of reply.chat ?? []) {
        this.lastChat = Math.max(this.lastChat, msg.id)
        this.publish('chat', msg)
      }
    }
    for (const key of ['rooms', 'rank', 'profile', 'notice', 'ok'] as const)
      if (reply[key] !== undefined) this.publish(key, reply[key])
    if (this.room && !reply.game?.winners) this.schedule(Math.max(130, 500 - this.duration))
  }
}
