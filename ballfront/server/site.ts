import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { z } from 'zod'
import { world, countriesFor, regions } from '../src/atlas'
import { archive, restore, type Stored } from '../src/campaign-storage'
import { checkpoint, restorePlanning, type PlanningCheckpoint } from '../src/army'
import { sendView } from './site-frames'
import { config } from '../src/balance'
import { upgradeDiary } from '../src/chronicle'
import { command, createGame, step } from '../src/engine'
import { politicalView, visionFor } from '../src/vision'
import { claimGarrison, type GarrisonHistory } from '../src/garrison'
import { assignSquads } from '../src/squads'
import type { Chat, Player, RoomInfo } from '../src/protocol'
import type { Reply } from '../src/site-protocol'
import { action, admission, message, name, filter } from './schema'
import { transact } from './site-storage'
import { cooperate, member, presence, roster, type Member } from './coop'

// Serverless transport for the Next site. A room advances to server time inside
// one versioned transaction, regardless of the number or speed of clients.
const envelope = z.strictObject({
  atlas: z.int().optional(),
  revision: z
    .string()
    .regex(/^(?:[0-9a-f]{24}|new)$/)
    .optional(),
  token: z.string().regex(/^[0-9a-f]{64}$/),
  name: z.string().max(28),
  op: z.enum([
    'join',
    'coop',
    'switch',
    'sync',
    'resume',
    'cmd',
    'say',
    'report',
    'profile',
    'rank',
    'leave',
    'rooms',
  ]),
  code: z
    .string()
    .regex(/^[0-9A-F]{6}$/)
    .optional(),
  rid: z.string().regex(/^[0-9a-f]{24}$/),
  lease: z
    .string()
    .regex(/^[0-9a-f]{24}$/)
    .optional(),
  after: z.int().min(0).optional(),
  data: z.unknown().optional(),
})
type Input = z.infer<typeof envelope>
type Seat = Member & {
  user: string
  seen: number
  sent: number
  requests: string[]
  lease?: string
  chatFrom: number
}
type Entry = Chat & { user: string; audience: string[] }
type Room = GarrisonHistory & {
  id: string
  code: string
  name: string
  private: boolean
  lock?: string
  planning?: PlanningCheckpoint
  seats: Record<string, Seat>
  clock: number
  listed: number
  chat: Entry[]
  msg: number
}
type Listing = { room: RoomInfo; at: number }
type Account = Player & { gamesSeen: string[] }
const hash = (s: string) => createHash('sha256').update(s).digest('hex')
const fresh = (n: number) => randomBytes(n).toString('hex')
const key = promisify(scrypt)
const lifetime = 180
const year = 365 * 86400
const fail = (notice: string): Reply => ({ notice })
const invalid = () => fail('Geçersiz istek')
const info = (r: Room): RoomInfo => {
  const seats = Object.values(r.seats)
  const taken = new Set(seats.map((s) => s.country))
  return {
    scenario: r.game.scenario,
    code: r.code,
    name: r.name,
    private: r.private,
    locked: !!r.lock,
    training: false,
    count: seats.filter((s) => !s.away).length,
    elapsed: r.game.elapsed,
    difficulty: r.game.difficulty,
    free:
      r.game.winners || seats.length >= config.players
        ? []
        : countriesFor(r.game)
            .map((n) => n.id)
            .filter((id) => !taken.has(id) && !r.game.countries[id].fallen),
  }
}
function list(room?: RoomInfo) {
  return transact<Record<string, Listing>, RoomInfo[]>('lobby', lifetime, (rooms = {}) => {
    const now = Date.now()
    const current = rooms || {}
    for (const [code, item] of Object.entries(current)) if (now - item.at > 120000) delete current[code]
    if (room) {
      if (!room.private && room.count) current[room.code] = { room, at: now }
      else delete current[room.code]
    }
    return {
      next: room ? current : undefined,
      result: Object.values(current)
        .sort((a, b) => b.at - a.at)
        .slice(0, 60)
        .map((i) => i.room),
    }
  })
}

async function profile(
  user: string,
  nick: string,
  finished?: { id: string; won: boolean; captured: number },
) {
  const p = await transact<Account, Player>('profile:' + user, year, (old) => {
    const account = old || { name: nick, games: 0, wins: 0, regions: 0, gamesSeen: [] }
    const write = !old || account.name !== nick || (!!finished && !account.gamesSeen.includes(finished.id))
    account.name = nick
    if (finished && !account.gamesSeen.includes(finished.id)) {
      account.gamesSeen = [...account.gamesSeen.slice(-79), finished.id]
      account.games++
      account.wins += Number(finished.won)
      account.regions += finished.captured
    }
    const { name, games, wins, regions } = account
    return { next: write ? account : undefined, result: { name, games, wins, regions } }
  })
  if (finished)
    await transact<Record<string, Player>, void>('ranking', year, (old) => {
      const rows = { ...old, [user]: p }
      const order = Object.entries(rows).sort(([, a], [, b]) => b.wins - a.wins || b.regions - a.regions)
      return { next: Object.fromEntries(order.slice(0, 50)), result: undefined }
    })
  return p
}

function advance(r: Room, now: number) {
  for (const [id, s] of Object.entries(r.seats)) {
    s.away = now - s.seen > 15000 || undefined
    if (now - s.seen > 120000) delete r.seats[id]
  }
  presence(r.game, Object.values(r.seats), now)
  if (!Object.keys(r.game.players).length || r.game.winners) {
    r.clock = now
    return
  }
  const ticks = Math.min(25, Math.floor((now - r.clock) / 100))
  if (ticks < 1) return
  if (now - r.clock > 3000) r.clock = now - ticks * 100
  for (let i = 0; i < ticks; i++) step(r.game, 0.1)
  r.clock += ticks * 100
}
type Change = {
  reply: Reply
  view?: { room: string; game: ReturnType<typeof visionFor> }
  write?: boolean
  listing?: RoomInfo
  result?: { id: string; won: boolean; captured: number }
  report?: Entry
}
function handle(r: Room, input: Input, user: string, nick: string, now: number, joining?: string): Change {
  const op = input.op
  const denied = (notice: string) => ({ reply: fail(notice) })
  let seat = Object.values(r.seats).find((s) => s.user === user)
  const g = r.game
  if (op === 'switch') {
    if (typeof input.data !== 'string' || !Object.hasOwn(g.countries, input.data))
      return denied('Geçersiz ülke')
    joining = input.data
  }
  // Rotate leases on a country change so an old tab or delayed command
  // can never control the new army. A retried acceptance is idempotent.
  const retry = seat?.lease === input.rid && (op === 'switch' || op === 'coop')
  if (op !== 'join' && (!seat || (seat.lease !== input.lease && !retry))) {
    return { reply: { expired: true } }
  }
  if (joining && !retry) {
    if (g.winners) return denied('Oyun sona erdi')
    if (!Object.hasOwn(g.countries, joining)) return denied('Geçersiz ülke')
    if (g.countries[joining].fallen) return denied('Ülke teslim oldu')
    const seats = Object.values(r.seats)
    const same = seat?.country === joining
    if ((!same && seats.some((s) => s.country === joining)) || (!seat && seats.length >= config.players))
      return denied('Ülke dolu')
    if (!same) claimGarrison(r, joining)
    if (seat) delete r.seats[seat.id]
    seat = {
      ...(same && seat ? seat : member(nick, joining)),
      user,
      name: nick,
      seen: now,
      sent: seat?.sent ?? 0,
      requests: [],
      chatFrom: same && seat ? seat.chatFrom : r.msg,
      lease: input.lease && op === 'switch' ? input.rid : input.lease,
    }
    r.seats[seat.id] = seat
  }
  if (!seat) return { reply: { expired: true } }
  const beat = now - seat.seen >= 4000
  if (beat || op !== 'sync') seat.seen = now
  delete seat.away
  if (op === 'leave') {
    delete r.seats[seat.id]
    presence(g, Object.values(r.seats), now)
    return { reply: { left: true }, write: true, listing: !r.private ? info(r) : undefined }
  }
  const members = Object.values(r.seats)
  presence(g, members, now)
  const replay = seat.requests.includes(input.rid)
  if (op === 'coop' && !replay) {
    const old = seat.country
    const error = cooperate(g, members, seat, input.data, now)
    if (error) return denied(error)
    if (seat.country !== old) {
      seat.chatFrom = r.msg
      if (seat.lease) seat.lease = input.rid
    }
  }
  const id = seat.country
  const chatFrom = seat.chatFrom
  const res: Change = { reply: {} }
  if (!replay && ['cmd', 'say', 'report', 'coop'].includes(op)) {
    if (op === 'cmd') {
      const parsed = action.safeParse(input.data)
      if (!parsed.success) return denied('Geçersiz emir')
      const error = command(g, id, parsed.data)
      if (error) return denied(error)
      res.reply.ok = parsed.data.type
    }
    if (op === 'say') {
      const msg = message.safeParse(input.data)
      if (!msg.success || now - seat.sent < 700) return denied('Biraz bekle')
      seat.sent = now
      const { text, channel } = msg.data
      const audience = members
        .filter(
          ({ country: c }) =>
            channel === 'all' ||
            c === id ||
            g.alliances.some((pair) => pair.includes(c) && pair.includes(id)),
        )
        .map((p) => p.user)
      r.chat.push({ id: ++r.msg, from: id, name: seat.name, channel, text: filter(text), user, audience })
      r.chat = r.chat.slice(-70)
    }
    if (op === 'report') {
      const m = r.chat.find(
        (m) => m.id === input.data && m.id > chatFrom && m.user !== user && m.audience.includes(user),
      )
      if (!m) return invalidChange()
      res.report = m
      res.reply.notice = 'Bildirildi'
    }
    seat.requests = [...seat.requests.slice(-19), input.rid]
  }
  if (!r.private && (joining || op === 'coop' || now - r.listed > 20000 || g.winners)) {
    res.listing = info(r)
    r.listed = now
  }
  if (g.winners)
    res.result = { id: r.id, won: g.winners.includes(id), captured: g.countries[id].stats.captured }
  res.reply.room = info(r)
  res.reply.country = id
  res.reply.coop = roster(members, seat)
  res.reply.chat = r.chat
    .filter((m) => m.id > Math.max(chatFrom, input.after ?? 0) && m.audience.includes(user))
    .map(({ id, from, channel, name, text }) => ({ id, from, channel, name, text }))
  res.write = op !== 'sync' || beat || !!res.listing
  return res
}
function invalidChange(): Change {
  return { reply: invalid() }
}

export async function siteRequest(raw: unknown): Promise<Reply> {
  const parsed = envelope.safeParse(raw)
  if (!parsed.success) return invalid()
  const input = parsed.data
  const user = hash(input.token)
  const nick = filter(name.safeParse(input.name).data || 'Oyuncu')
  if (input.op === 'rooms') return { rooms: await list() }
  if (input.op === 'profile') {
    const n = name.safeParse(input.data ?? nick)
    if (!n.success) return fail('Geçersiz ad')
    return { profile: await profile(user, filter(n.data)) }
  }
  if (input.op === 'rank')
    return {
      rank: await transact<Record<string, Player>, Player[]>('ranking', year, (v) => ({
        result: Object.values(v || {}),
      })),
    }
  // A page opened before deployment still sends the previous region IDs.
  // Refuse these requests before joining, advancing a room or spending money.
  if (input.atlas !== regions.length) return { expired: true, notice: 'Harita güncellendi. Sayfayı yenile.' }
  let code = input.code,
    joining: string | undefined,
    initial: Room | undefined,
    lock: Buffer | undefined
  if (input.op === 'join') {
    const parsed = admission.safeParse(input.data)
    if (!parsed.success) return invalid()
    const { create, country, password } = parsed.data
    if ((create && parsed.data.code) || create?.training || (world && create?.scenario)) return invalid()
    joining = country
    code = parsed.data.code
    if (!code && !create) code = (await list()).find((r) => !r.scenario && r.free.includes(country))?.code
    if (!code) {
      code = fresh(3).toUpperCase()
      const secure = password ? ((await key(password, code, 32)) as Buffer) : undefined
      initial = {
        id: fresh(16),
        code,
        name: filter(create?.name || (world ? 'World ' : 'Europa ') + code),
        private: !!create?.private || !!secure,
        lock: secure?.toString('hex'),
        game: createGame(create?.difficulty || 'normal', create?.scenario),
        clock: Date.now(),
        seats: {},
        listed: 0,
        chat: [],
        msg: 0,
      }
    } else if (password) lock = (await key(password, code, 32)) as Buffer
  }
  if (!code) return invalid()
  const query = { user, nick, input }
  const result = await roomRequest(code, query, joining, initial, lock)
  // Only a committed, fog-filtered projection may advance a client's baseline.
  if (result.view) {
    const key = [result.view.room, user, result.reply.country].join(':')
    sendView(result.reply, result.view.game, key, input.revision)
  }
  if (result.listing) await list(result.listing)
  if (result.result) result.reply.profile = await profile(user, nick, result.result)
  if (result.report)
    await transact('report:' + user + ':' + code + ':' + result.report.id, 86400 * 30, () => ({
      next: { sender: result.report!.user, message: result.report!.text, reported: Date.now() },
      result: null,
    }))
  return result.reply
}

type Query = { user: string; nick: string; input: Input }
type Batch = { queries: Query[]; done: Promise<Change[]> }
type Lane = { tail: Promise<void>; open?: Batch }
const lanes = new Map<string, Lane>()

// One writer at a time on this instance. Without this, each staggered poll
// can read the same Redis revision, simulate the entire world, then throw
// that work away and retry. CAS is still required across server instances.
async function roomRequest(code: string, query: Query, joining?: string, initial?: Room, lock?: Buffer) {
  const lane: Lane = lanes.get(code) ?? { tail: Promise.resolve() }

  const batchable = query.input.op === 'sync' || query.input.op === 'cmd'
  if (batchable && lane.open && lane.open.queries.length < config.players) {
    const group = lane.open
    const index = group.queries.push(query) - 1
    return (await group.done)[index]
  }
  const queries = [query]
  // A lease change or membership operation must run in its own transaction.
  // Normal orders and passive requests are batched in arrival order.
  const ready =
    batchable && !lanes.has(code) ? new Promise<void>((resolve) => setTimeout(resolve, 20)) : lane.tail
  const done = ready.then(() => {
    // Freeze the batch before reading so a later caller cannot observe an
    // older lease or fog snapshot, even when another instance is active.
    if (lane.open?.queries === queries) lane.open = undefined
    return runRoom(code, queries, joining, initial, lock)
  })
  lane.open = batchable ? { queries, done } : undefined
  const clear = () => {
    if (lane.tail === tail) lanes.delete(code)
  }
  const tail = done.then(clear, clear)
  lane.tail = tail
  lanes.set(code, lane)
  return (await done)[0]
}

async function runRoom(
  code: string,
  queries: Query[],
  joining?: string,
  initial?: Room,
  lock?: Buffer,
): Promise<Change[]> {
  const reject = (notice?: string) => ({
    result: queries.map((): Change => ({ reply: notice ? fail(notice) : { expired: true } })),
  })
  const requestedAt = Date.now()
  const batch = await transact<Stored<Room>, Change[] | null>('room:' + code, lifetime, (prev) => {
    if (initial && prev) return reject('Biraz bekle')
    // CAS retries must start with an untouched candidate.
    const r = prev ? restore<Room>(prev) : initial && structuredClone(initial)
    if (!r) return reject(joining ? 'Oda bulunamadı' : undefined)
    if (joining && prev?.lock && (!lock || !timingSafeEqual(lock, Buffer.from(prev.lock, 'hex'))))
      return reject('Şifre hatalı')
    const users = new Set(Object.values(r.seats).map((s) => s.user))
    if (!joining && !queries.some((q) => users.has(q.user))) return reject()
    // Existing rooms used one country key per seat. Assign opaque IDs once,
    // before building a public roster, without changing the active lease.
    let migrated = upgradeDiary(r.game)
    for (const [country, s] of Object.entries(r.seats)) {
      if (s.id) continue
      delete r.seats[country]
      Object.assign(s, member(s.name, country))
      r.seats[s.id] = s
      migrated = true
    }
    const now = Date.now(),
      before = r.clock
    assignSquads(r.game)
    // A competing writer may have already advanced through this poll.
    const simulate = requestedAt - before >= 300 || queries.some((q) => q.input.op !== 'sync')
    if (simulate) {
      restorePlanning(r.game, r.planning)
      advance(r, now)
    }
    const result: Change[] = []
    for (const { input, user, nick } of queries) {
      const change = handle(r, input, user, nick, now, joining)
      // An invalid order previously ran in its own discarded transaction.
      // Preserve that guarantee even if a rule mutates before rejecting it.
      if (queries.length > 1 && input.op === 'cmd' && !change.write && !change.reply.expired)
        return { result: null }
      result.push(change)
    }
    // Project only after the entire tick, never from a partially mutated
    // board. Each seat still gets a separate sanitized view and response.
    const frame = queries.length > 1 ? politicalView(r.game) : undefined
    for (const change of result) {
      const country = change.reply.country
      if (country) change.view = { room: r.id, game: visionFor(r.game, country, frame) }
    }
    const write = result.some((change) => change.write || (change.view && (migrated || before !== r.clock)))
    if (write && simulate) r.planning = checkpoint(r.game)
    return {
      next: write ? archive(r) : undefined,
      result,
    }
  })
  if (batch) return batch
  // Isolate rejected commands while preserving order and CAS. The group
  // is frozen and capped at room capacity before entering this fallback.
  const half = Math.ceil(queries.length / 2)
  const left = await runRoom(code, queries.slice(0, half))
  const right = await runRoom(code, queries.slice(half))
  return left.concat(right)
}
