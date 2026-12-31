import type { OperationCode } from './operation-list'
import { world, regions } from './atlas'
import { LocalSaves, slots, type Slot } from './local-saves'
export type { SaveCard, Slot } from './local-saves'
import { mergeSite, unpack, type Reply } from './site-protocol'
import type { Difficulty } from './contract'
import type { Campaign } from './protocol'
type Auth = { name: string; token: string }
interface Join {
  solo?: boolean
  scenario?: 'barbarossa'
  mission?: 'THRACE' | OperationCode
  soloDifficulty?: Difficulty
  country: string
  create?: { training?: boolean; difficulty?: string; scenario?: 'barbarossa' }
}
const seatKey = world ? 'ballfront:1936:world:lease' : 'ballfront:1936:lease'
const nonce = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(12)), (n) => n.toString(16).padStart(2, '0')).join('')

// The same UI runs on the standalone Socket.IO server and the Next site.
// Online commands are serialized and carry retry IDs. A local match never
// sends game state, resources, scores or identities to the room service.
export class SiteClient {
  private events = new EventTarget()
  private worker?: Worker
  private saves = new LocalSaves()
  private writes = Promise.resolve()
  private loading?: Promise<void>
  private ready = false
  private leaving = false
  private room?: string
  private lease?: string
  private baseline?: { revision: string; game: Campaign['game'] }
  private lastChat = 0
  private timer = 0
  private poll?: { controller: AbortController; interruption?: number }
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
  async refreshSaves() {
    if (this.worker) return
    this.loading ??= this.saves
      .refresh()
      .then((cards) => {
        this.publish('slots', cards)
        this.publish('temporary', this.saves.temporary)
      })
      .catch(() => {
        this.publish('slots', [])
        this.publish('temporary', true)
      })
      .finally(() => {
        this.loading = undefined
      })
    await this.loading
  }
  sceneReady() {
    if (!this.worker || this.ready) return
    this.ready = true
    this.worker.postMessage({ op: 'ready' })
  }
  private reset() {
    this.ready = false
    this.leaving = false
    this.room = undefined
    this.baseline = undefined
    this.lease = undefined
    try {
      sessionStorage.removeItem(seatKey)
    } catch {}
    this.lastChat = 0
    clearTimeout(this.timer)
    this.poll?.controller.abort()
    this.worker?.terminate()
    this.worker = undefined
  }
  private save(worker: Worker, data: { code: Slot; raw: string; exit: boolean }) {
    this.publish('saving', true)
    // Queue snapshots in worker order. A leave is acknowledged only by the
    // final snapshot, never by an older autosave already in flight.
    const job = this.writes
      .then(async () => {
        if (worker !== this.worker) return
        const updated = await this.saves.write(data.code, data.raw)
        if (worker !== this.worker) return
        this.publish('temporary', this.saves.temporary)
        this.publish('saved', updated)
        if (data.exit) {
          this.reset()
          this.publish('left')
        }
      })
      .catch(() => {
        if (worker !== this.worker) return
        if (data.exit) this.leaving = false
        this.publish('temporary', true)
        this.publish('saveError', true)
      })
      .finally(() => {
        if (this.writes === job && worker === this.worker && !this.leaving) this.publish('saving', false)
      })
    this.writes = job
  }
  private async local(start?: Join, code?: Slot) {
    if (this.loading) await this.loading
    if (this.worker || this.closed) return
    this.reset()
    const worker = new Worker(new URL('./local-match.worker.ts', import.meta.url), { type: 'module' })
    this.worker = worker
    worker.onmessage = ({ data: { event, data } }) => {
      if (worker !== this.worker) return
      if (event === 'save') return this.save(worker, data)
      if (event === 'saveError') {
        this.leaving = false
        this.publish('saving', false)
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
        mission: start.mission,
        scenario: start.scenario,
        difficulty: start.solo ? (start.soloDifficulty ?? 'easy') : start.create?.difficulty,
      })
    else if (code) worker.postMessage({ op: 'resume', code, data: this.saves.read(code) })
  }
  emit(event: string, data?: unknown) {
    if (this.closed) return
    if (event === 'join' && ((data as Join)?.solo || (data as Join)?.create?.training)) {
      this.local(data as Join)
      return
    }
    if (event === 'resume' && slots.includes(data as Slot)) {
      this.local(undefined, data as Slot)
      return
    }
    if (this.worker) {
      if (this.leaving) return
      if (event === 'discard' || (event === 'leave' && !this.ready)) {
        // A failed scene never started. Otherwise this is an explicit
        // opt-out after a failed write, not a successful save.
        this.reset()
        this.publish('left')
        return
      }
      if (event === 'replay') this.ready = false
      if (event === 'leave') {
        this.leaving = true
        this.publish('saving', true)
      }
      this.worker.postMessage({ op: event, data })
      return
    }
    const resync = event === 'resync'
    if (resync) event = 'sync'
    if (event === 'resume') {
      this.room = String(data)
      try {
        this.lease = sessionStorage.getItem(seatKey) || undefined
      } catch {}
    }
    if (event === 'rooms' && this.room) return
    // Don't strand a player's orders behind a 12 s hung read. Give a normal
    // poll time to finish first so we keep its delta. A cancelled read cannot
    // cut in front of a write or cause the command to be retried.
    const poll = this.poll
    if (poll && poll.interruption === undefined && event !== 'sync') {
      poll.interruption = window.setTimeout(() => poll.controller.abort(), 180)
    }
    const id = nonce()
    this.pending = this.pending
      .then(() => this.request(event, data, id, resync))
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
  private async request(op: string, data: unknown, rid: string, resync: boolean) {
    if (this.closed || this.worker) return
    if (!this.room && ['leave', 'sync', 'switch', 'coop', 'cmd', 'say', 'report'].includes(op)) return
    if (this.room) clearTimeout(this.timer)
    const start = performance.now()
    const lease = op === 'join' ? rid : this.lease
    // sendView validates revisions against the seat and nation. Use it for
    // orders too: otherwise each click downloads and rebuilds the whole map.
    const changesSeat =
      op === 'join' ||
      op === 'switch' ||
      (op === 'coop' && (data as { action: string })?.action === 'accept')
    const projection = ['sync', 'cmd', 'join', 'resume', 'switch', 'coop', 'say', 'report'].includes(op)
    const baseline = projection && !resync && !changesSeat && op !== 'resume' ? this.baseline : undefined
    const body = JSON.stringify({
      revision: projection ? (baseline?.revision ?? 'new') : undefined,
      ...this.auth,
      atlas: regions.length,
      code: this.room,
      op,
      data,
      rid,
      lease,
      after: this.lastChat,
    })
    const poll =
      op === 'sync' && !resync && typeof AbortSignal.any === 'function' ? new AbortController() : undefined
    if (poll) this.poll = { controller: poll }
    const query = () =>
      fetch(world ? '/api/ballfront?theatre=world' : '/api/ballfront', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body,
        signal: poll ? AbortSignal.any([poll.signal, AbortSignal.timeout(12000)]) : AbortSignal.timeout(12000),
      })
    let response: Response, reply: Reply
    try {
      response = await query().catch((e) =>
        op === 'cmd' || op === 'switch' || op === 'coop' ? query() : Promise.reject(e),
      )
      reply = await response.json()
    } catch (error) {
      if (poll?.signal.aborted) return
      throw error
    } finally {
      if (poll) {
        clearTimeout(this.poll?.interruption)
        this.poll = undefined
      }
    }
    if (this.closed || this.worker || poll?.signal.aborted) return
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
    // If an edit cannot be applied, force a fresh full frame next time.
    // Never advance the baseline until the complete projection is accepted.
    if (reply.patch) this.baseline = undefined
    if (reply.patch && !baseline) throw new Error('Oda yeniden eşitlenmeli.')
    const game = reply.game
      ? unpack(reply.game, baseline?.game.provinces)
      : reply.patch && baseline
        ? mergeSite(baseline.game, reply.patch)
        : undefined
    if (game && reply.country && reply.room) {
      this.baseline = reply.revision ? { revision: reply.revision, game } : undefined
      this.room = reply.room.code
      if (changesSeat) {
        this.lastChat = 0
        this.lease = lease ? rid : undefined
        if (this.lease)
          try {
            sessionStorage.setItem(seatKey, this.lease)
          } catch {}
      }
      const s: Campaign = {
        game,
        room: reply.room,
        country: reply.country,
        seq: 1,
        coop: reply.coop,
      }
      this.publish(changesSeat || op === 'resume' ? 'world' : 'frame', s)
      for (const msg of reply.chat ?? []) {
        this.lastChat = Math.max(this.lastChat, msg.id)
        this.publish('chat', msg)
      }
    }
    for (const key of ['rooms', 'rank', 'profile', 'notice', 'ok'] as const)
      if (reply[key] !== undefined) this.publish(key, reply[key])
    if (this.room && !game?.winners) this.schedule(Math.max(130, 500 - this.duration))
  }
}
