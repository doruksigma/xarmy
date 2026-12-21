import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { z } from 'zod'
import { nations, regions } from '../src/atlas'
import { archive, restore, type Stored } from '../src/campaign-storage'
import { config } from '../src/balance'
import { command, createGame, step } from '../src/engine'
import { visionFor } from '../src/vision'
import { claimGarrison, type GarrisonHistory } from '../src/garrison'
import { assignSquads } from '../src/squads'
import type { Chat, Player, RoomInfo } from '../src/protocol'
import { pack, type Reply } from '../src/site-protocol'
import { action, admission, message, name, filter } from './schema'
import { transact } from './site-storage'

// Serverless transport for the Next site. A room advances to server time inside
// one versioned transaction, regardless of the number or speed of clients.
const envelope = z.strictObject({
  atlas: z.int().optional(),
  token: z.string().regex(/^[0-9a-f]{64}$/),
  name: z.string().max(28),
  op: z.enum([
    'join',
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
type Seat = {
  user: string
  name: string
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
const info = (r: Room): RoomInfo => ({
  code: r.code,
  name: r.name,
  private: r.private,
  locked: !!r.lock,
  training: false,
  count: Object.keys(r.game.players).length,
  elapsed: r.game.elapsed,
  difficulty: r.game.difficulty,
  free:
    r.game.winners || Object.keys(r.seats).length >= config.players
      ? []
      : nations.map((n) => n.id).filter((id) => !r.seats[id] && !r.game.countries[id].fallen),
})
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
    if (now - s.seen > 15000) delete r.game.players[id]
    if (now - s.seen > 120000) delete r.seats[id]
  }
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
  write?: boolean
  listing?: RoomInfo
  result?: { id: string; won: boolean; captured: number }
  report?: Entry
}
function handle(r: Room, input: Input, user: string, nick: string, now: number, joining?: string): Change {
  const op = input.op
  const denied = (notice: string) => ({ reply: fail(notice) })
  const current = Object.keys(r.seats).find((c) => r.seats[c].user === user)
  const prior = current && r.seats[current]
  const g = r.game
  if (op === 'switch') {
    if (typeof input.data !== 'string' || !Object.hasOwn(g.countries, input.data))
      return denied('Geçersiz ülke')
    joining = input.data
  }
  // A seat moves in one CAS transaction. Validate the target before releasing
  // the old country. A delayed request from a replaced tab cannot control it.
  const retry = op === 'switch' && current === joining && prior && prior.lease === input.rid
  if (op !== 'join' && (!prior || (prior.lease !== input.lease && !retry))) {
    return { reply: { expired: true } }
  }
  const id = joining || current
  if (!id) return { reply: { expired: true } }
  if (joining && !retry) {
    if (g.winners) return denied('Oyun sona erdi')
    if (g.countries[id].fallen) return denied('Ülke teslim oldu')
    if (id !== current && (r.seats[id] || (!current && Object.keys(r.seats).length >= config.players)))
      return denied('Ülke dolu')
    if (current && current !== id) {
      delete r.seats[current]
      delete g.players[current]
    }
    if (id !== current) claimGarrison(r, id)
    r.seats[id] = {
      user,
      name: nick,
      seen: now,
      sent: prior ? prior.sent : 0,
      requests: [],
      chatFrom: prior && current === id ? prior.chatFrom : r.msg,
      lease: input.lease && op === 'switch' ? input.rid : input.lease,
    }
  }
  const seat = r.seats[id]
  const beat = now - seat.seen >= 4000
  if (beat || op !== 'sync') seat.seen = now
  g.players[id] = seat.name
  if (op === 'leave') {
    delete r.seats[id]
    delete g.players[id]
    return { reply: { left: true }, write: true, listing: !r.private ? info(r) : undefined }
  }
  const res: Change = { reply: {} }
  const replay = seat.requests.includes(input.rid)
  if (!replay && ['cmd', 'say', 'report'].includes(op)) {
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
      const audience = Object.entries(r.seats)
        .filter(
          ([c]) =>
            channel === 'all' ||
            c === id ||
            g.alliances.some((pair) => pair.includes(c) && pair.includes(id)),
        )
        .map(([, p]) => p.user)
      r.chat.push({ id: ++r.msg, from: id, name: seat.name, channel, text: filter(text), user, audience })
      r.chat = r.chat.slice(-70)
    }
    if (op === 'report') {
      const m = r.chat.find(
        (m) => m.id === input.data && m.id > seat.chatFrom && m.user !== user && m.audience.includes(user),
      )
      if (!m) return invalidChange()
      res.report = m
      res.reply.notice = 'Bildirildi'
    }
    seat.requests = [...seat.requests.slice(-19), input.rid]
  }
  if (!r.private && (joining || now - r.listed > 20000 || g.winners)) {
    res.listing = info(r)
    r.listed = now
  }
  if (g.winners)
    res.result = { id: r.id, won: g.winners.includes(id), captured: g.countries[id].stats.captured }
  res.reply.room = info(r)
  res.reply.country = id
  res.reply.game = pack(visionFor(g, id))
  res.reply.chat = r.chat
    .filter((m) => m.id > Math.max(seat.chatFrom, input.after ?? 0) && m.audience.includes(user))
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
  if (input.atlas !== regions.length)
    return { expired: true, notice: 'Harita güncellendi. Sayfayı yenile.' }
  let code = input.code,
    joining: string | undefined,
    initial: Room | undefined,
    lock: Buffer | undefined
  if (input.op === 'join') {
    const parsed = admission.safeParse(input.data)
    if (!parsed.success) return invalid()
    const { create, country, password } = parsed.data
    if ((create && parsed.data.code) || create?.training) return invalid()
    joining = country
    code = parsed.data.code
    if (!code && !create) code = (await list()).find((r) => r.free.includes(country))?.code
    if (!code) {
      code = fresh(3).toUpperCase()
      const secure = password ? ((await key(password, code, 32)) as Buffer) : undefined
      initial = {
        id: fresh(16),
        code,
        name: filter(create?.name || 'Europa ' + code),
        private: !!create?.private || !!secure,
        lock: secure?.toString('hex'),
        game: createGame(create?.difficulty || 'normal'),
        clock: Date.now(),
        seats: {},
        listed: 0,
        chat: [],
        msg: 0,
      }
    } else if (password) lock = (await key(password, code, 32)) as Buffer
  }
  if (!code) return invalid()
  const result = await transact<Stored<Room>, Change>('room:' + code, lifetime, (prev) => {
    if (initial && prev) return { result: { reply: fail('Biraz bekle') } }
    // CAS retries must start with an untouched candidate.
    const r = prev ? restore<Room>(prev) : initial && structuredClone(initial)
    if (!r) return { result: { reply: joining ? fail('Oda bulunamadı') : { expired: true } } }
    if (joining && prev?.lock && (!lock || !timingSafeEqual(lock, Buffer.from(prev.lock, 'hex'))))
      return { result: { reply: fail('Şifre hatalı') } }
    if (!joining && !Object.values(r.seats).some((s) => s.user === user))
      return { result: { reply: { expired: true } } }
    const now = Date.now(),
      before = r.clock
    assignSquads(r.game)
    if (now - before >= 300 || input.op !== 'sync') advance(r, now)
    const change = handle(r, input, user, nick, now, joining)
    return { next: change.write || (change.reply.game && before !== r.clock) ? archive(r) : undefined, result: change }
  })
  if (result.listing) await list(result.listing)
  if (result.result) result.reply.profile = await profile(user, nick, result.result)
  if (result.report)
    await transact('report:' + user + ':' + code + ':' + result.report.id, 86400 * 30, () => ({
      next: { sender: result.report!.user, message: result.report!.text, reported: Date.now() },
      result: null,
    }))
  return result.reply
}
