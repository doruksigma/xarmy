import { Server, type Socket } from 'socket.io'
import { randomBytes, randomUUID, createHash, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import type { Server as Http } from 'node:http'
import { world, nations, countriesFor, regions } from '../src/atlas'
import { reserveOrders } from '../src/ai'
import { config } from '../src/balance'
import type { Chat, RoomInfo } from '../src/protocol'
import { command, createGame, step } from '../src/engine'
import { politicalView, visionFor } from '../src/vision'
import { claimGarrison, type GarrisonHistory } from '../src/garrison'
import type { repository } from './db'
import { changes } from './delta'
import { cooperate, member, presence, roster, type Member } from './coop'
import { pack } from '../src/site-protocol'
import { action, admission, message, name, filter } from './schema'
const key = promisify(scrypt)
type Seat = Member & {
  sentRoster?: string
  revoke: () => void
  user: string
  socket?: Socket
  until: number
  delta: ReturnType<typeof changes>
}
type Room = GarrisonHistory & {
  id: string
  code: string
  name: string
  training: boolean
  private: boolean
  lock?: Buffer
  seats: Map<string, Seat>
  empty: number
  chat: (Chat & { author: string; audience: Set<string> })[]
  done: boolean
  msg: number
  paused: boolean
}
const fresh = () => randomBytes(3).toString('hex').toUpperCase()
const count = (room: Room) => [...room.seats.values()].filter((s) => !s.away).length
function summary(r: Room): RoomInfo {
  const g = r.game
  const taken = new Set([...r.seats.values()].map((s) => s.country))
  return {
    scenario: g.scenario,
    code: r.code,
    name: r.name,
    count: count(r),
    private: r.private,
    locked: !!r.lock,
    training: r.training,
    elapsed: g.elapsed,
    difficulty: g.difficulty,
    free:
      r.done || r.seats.size >= config.players
        ? []
        : countriesFor(g)
            .map((n) => n.id)
            .filter((id) => !g.countries[id].fallen && !taken.has(id)),
  }
}
export function service(http: Http, db: Awaited<ReturnType<typeof repository>>) {
  const io = new Server(http, {
    path: world ? '/world/socket.io' : '/socket.io',
    destroyUpgrade: false,
    maxHttpBufferSize: 32 * 1024,
    serveClient: false,
    allowRequest: (req, cb) => {
      const origin = req.headers.origin
      try {
        cb(null, !origin || new URL(origin).host === req.headers.host || origin === process.env.BF_ORIGIN)
      } catch {
        cb(null, false)
      }
    },
  })
  const rooms = new Map<string, Room>()
  function sync(room: Room, seat: Seat) {
    const { country } = seat
    const g = visionFor(room.game, country)
    seat.delta = changes()
    const { seq } = seat.delta(g)
    const coop = room.training ? undefined : roster([...room.seats.values()], seat)
    seat.sentRoster = JSON.stringify(coop)
    seat.socket?.emit('world', { game: pack(g), room: summary(room), country, seq, coop })
  }
  let last = performance.now(),
    carry = 0,
    frame = 0
  const interval = setInterval(() => {
    const now = performance.now()
    carry += Math.min(0.5, (now - last) / 1000)
    last = now
    while (carry >= 0.1) {
      carry -= 0.1
      frame++
      for (const r of rooms.values()) {
        for (const [c, s] of r.seats) if (!s.socket && s.until < Date.now()) r.seats.delete(c)
        if (!count(r)) {
          if (Date.now() - r.empty > 180000) rooms.delete(r.code)
          continue
        }
        if (r.done || r.paused) continue
        step(r.game, 0.1)
        if (r.game.winners?.length) {
          r.done = true
          if (!r.training) void db.finish(r.game, r.id, r.seats).catch(console.error)
        }
        if (frame % 2 === 0 || r.done) {
          const board = politicalView(r.game)
          const members = [...r.seats.values()]
          presence(r.game, members, Date.now())
          for (const seat of members) {
            if (!seat.socket?.connected || (!seat.socket.conn.transport.writable && !r.done)) continue
            const delta = seat.delta(visionFor(r.game, seat.country, board))
            if (!r.training) {
              const coop = roster(members, seat)
              const json = JSON.stringify(coop)
              if (json !== seat.sentRoster) {
                delta.coop = coop
                seat.sentRoster = json
              }
            }
            seat.socket.emit('delta', delta)
          }
        }
      }
    }
  }, 30)
  io.on('connection', async (socket) => {
    if (socket.handshake.auth.atlas !== regions.length) {
      socket.emit('notice', 'Harita güncellendi. Sayfayı yenile.')
      return socket.disconnect(true)
    }
    const token = socket.handshake.auth.token
    if (typeof token !== 'string' || !/^[0-9a-f]{64}$/.test(token)) return socket.disconnect(true)
    const user = createHash('sha256').update(token).digest('hex')
    let player = filter(name.safeParse(socket.handshake.auth.name).data || 'Komutan')
    let r: Room | undefined,
      seatKey = '',
      joining = false,
      lastChat = 0,
      allowance = 40,
      since = Date.now(),
      notBefore = 0,
      syncAt = 0
    const err = (s: string) => {
      socket.emit('notice', s)
    }
    socket.use((_, next) => {
      const t = Date.now()
      allowance = Math.min(40, allowance + (t - since) / 100)
      since = t
      if (--allowance >= 0) next()
      else if (allowance < -40) socket.disconnect(true)
    })
    const leave = (reserve: boolean) => {
      if (!r) return
      const s = r.seats.get(seatKey)
      if (s?.socket === socket) {
        if (reserve) {
          s.socket = undefined
          s.away = true
          s.until = Date.now() + 120000
        } else r.seats.delete(seatKey)
        presence(r.game, [...r.seats.values()], Date.now())
        if (reserve && !r.game.players[s.country]) reserveOrders(r.game, s.country)
        if (!count(r)) r.empty = Date.now()
      }
      r = undefined
      seatKey = ''
    }
    const take = (room: Room, c: string, previous?: [string, Seat]) => {
      seatKey = previous?.[0] ?? c
      r = room
      const seat: Seat = {
        ...(previous ? { id: previous[1].id, country: c, name: player } : member(player, c)),
        user,
        socket,
        until: 0,
        delta: changes(),
        revoke: () => {
          // Disconnected reservations have no active socket to revoke.
          if (r !== room || room.seats.get(seatKey)?.socket !== socket) return
          leave(false)
          socket.emit('expired')
        },
      }
      r.seats.set(seatKey, seat)
      presence(room.game, [...room.seats.values()], Date.now())
      sync(room, seat)
      socket.emit('paused', room.paused)
    }
    const transfer = (room: Room, target: string) => {
      const prior = [...room.seats].find(([, s]) => s.user === user)
      if (room.done) return err('Oyun sona erdi')
      if (!Object.hasOwn(room.game.countries, target)) return err('Geçersiz ülke')
      if (room.game.countries[target].fallen) return err('Ülke teslim oldu')
      const same = prior?.[1].country === target
      if (
        (!same && [...room.seats.values()].some((s) => s.country === target)) ||
        (!prior && room.seats.size >= config.players)
      )
        return err('Ülke dolu')
      if (prior) {
        const [old, s] = prior
        if (s.socket !== socket) s.revoke()
        if (room.training && !same) room.paused = false
        room.seats.delete(old)
        if (!same) for (const m of room.chat) m.audience.delete(user)
      }
      if (!same) claimGarrison(room, target)
      take(room, target, same ? prior : undefined)
    }
    socket.on('coop', (data) => {
      const me = r?.seats.get(seatKey)
      if (!r || !me || me.socket !== socket || joining || r.training || r.done) return err('Geçersiz istek')
      const old = me.country
      const error = cooperate(r.game, [...r.seats.values()], me, data, Date.now())
      if (error) return err(error)
      if (old !== me.country) {
        r.seats.delete(seatKey)
        seatKey = me.id
        r.seats.set(seatKey, me)
        for (const m of r.chat) m.audience.delete(user)
        sync(r, me)
      }
    })
    socket.on('switch', (target) => {
      if (!r || joining || typeof target !== 'string') return err('Geçersiz istek')
      transfer(r, target)
    })
    socket.on('disconnect', () => leave(true))
    socket.on('pingTime', (cb) => {
      if (typeof cb === 'function') cb()
    })
    socket.on('rooms', () =>
      socket.emit('rooms', [...rooms.values()].filter((x) => !x.private && !x.done).map(summary)),
    )
    socket.on(
      'rank',
      () =>
        void db
          .rank()
          .then((top) => socket.emit('rank', top))
          .catch(() => err('Kayıt hatası')),
    )
    socket.on('profile', (value) => {
      const who = name.safeParse(value)
      if (!who.success) return err('Geçersiz ad')
      player = filter(who.data)
      if (r) {
        r.seats.get(seatKey)!.name = player
        presence(r.game, [...r.seats.values()], Date.now())
      }
      void db
        .user(user, player)
        .then((p) => socket.emit('profile', p))
        .catch(() => err('Kayıt hatası'))
    })
    socket.on('join', async (value) => {
      const a = admission.safeParse(value)
      if (!a.success || joining || (a.data.code && a.data.create)) return err('Geçersiz istek')
      if (world && (a.data.create?.training || a.data.create?.scenario)) return err('Geçersiz istek')
      if (r) {
        if (a.data.create || (a.data.code && r.code !== a.data.code)) return err('Geçersiz istek')
        return transfer(r, a.data.country)
      }
      if (Date.now() < notBefore) return err('Biraz bekle')
      joining = true
      try {
        const { code, country: c, create, password } = a.data
        let room = code ? rooms.get(code) : undefined
        if (create) {
          if (rooms.size >= 30) return err('Sunucu dolu')
          let code = fresh()
          while (rooms.has(code)) code = fresh()
          const lock = password ? ((await key(password, code, 32)) as Buffer) : undefined
          if (!socket.connected) return
          const training = !!create.training
          room = {
            code,
            id: randomUUID(),
            name: filter(create.name),
            training,
            private: training || create.private || !!lock,
            lock,
            game: createGame(
              training ? 'easy' : create.difficulty,
              training ? undefined : create.scenario,
              training ? 'legacy' : undefined,
            ),
            done: false,
            paused: false,
            seats: new Map(),
            empty: Date.now(),
            msg: 0,
            chat: [],
          }
          if (!Object.hasOwn(room.game.countries, c)) return err('Geçersiz ülke')
          if (room.game.countries[c].fallen) return err('Ülke teslim oldu')
          if (training) room.game.tutorial = { step: 0 }
          rooms.set(code, room)
        } else if (!code) {
          if (!nations.some((n) => n.id === c)) return err('Geçersiz ülke')
          room = [...rooms.values()].find(
            (x) => !x.private && !x.game.scenario && summary(x).free.includes(c),
          )
          if (!room) {
            if (rooms.size >= 30) return err('Sunucu dolu')
            let code = fresh()
            while (rooms.has(code)) code = fresh()
            room = {
              code,
              id: randomUUID(),
              name: (world ? 'World • ' : 'Europa • ') + code,
              training: false,
              private: false,
              game: createGame('normal'),
              done: false,
              paused: false,
              seats: new Map(),
              empty: Date.now(),
              msg: 0,
              chat: [],
            }
            rooms.set(code, room)
          }
        } else if (!room || room.training) return err('Oda bulunamadı')
        else if (room.lock) {
          notBefore = Date.now() + 1000
          if (!timingSafeEqual(room.lock, (await key(password || '', room.code, 32)) as Buffer))
            return err('Şifre hatalı')
        }
        if (!socket.connected || rooms.get(room.code) !== room) return
        transfer(room, c)
      } catch (e) {
        console.error(e)
        err('Geçersiz istek')
      } finally {
        joining = false
      }
    })
    socket.on('resume', (code) => {
      if (r || joining || typeof code !== 'string') return
      const room = rooms.get(code)
      if (room)
        for (const [c, s] of room.seats)
          if (s.user === user && !s.socket && s.until > Date.now()) return take(room, s.country, [c, s])
      socket.emit('expired')
    })
    socket.on('leave', () => {
      leave(false)
      socket.emit('left')
    })
    socket.on('pause', () => {
      if (r?.training) {
        r.paused = !r.paused
        socket.emit('paused', r.paused)
      }
    })
    socket.on('resync', () => {
      if (r && Date.now() > syncAt) {
        syncAt = Date.now() + 1000
        sync(r, r.seats.get(seatKey)!)
      }
    })
    socket.on('cmd', (v) => {
      if (!r || r.done || r.paused) return err('Geçersiz emir')
      const input = action.safeParse(v)
      if (!input.success) return err('Geçersiz emir')
      try {
        const error = command(r.game, r.seats.get(seatKey)!.country, input.data)
        if (error) err(error)
        else socket.emit('ok', input.data.type)
      } catch (e) {
        console.error(e)
        err('Geçersiz emir')
      }
    })
    socket.on('say', (v) => {
      const input = message.safeParse(v)
      if (!input.success || !r || Date.now() - lastChat < 700) return
      lastChat = Date.now()
      const { channel, text } = input.data
      const { country } = r.seats.get(seatKey)!
      const msg: Chat = { id: ++r.msg, from: country, name: player, text: filter(text), channel }
      const audience = new Set<string>()
      for (const s of r.seats.values())
        if (
          s.socket &&
          (channel === 'all' ||
            s.country === country ||
            r.game.alliances.some((pair) => pair.includes(country) && pair.includes(s.country)))
        ) {
          s.socket.emit('chat', msg)
          audience.add(s.user)
        }
      r.chat.push({ ...msg, author: user, audience })
      if (r.chat.length > 100) r.chat.shift()
    })
    socket.on('report', (id) => {
      const msg = r?.chat.find((m) => m.id === id)
      if (!r || !msg || !msg.audience.delete(user) || msg.author === user) return
      void db
        .report(user, msg.author, msg.text, r.id)
        .then(() => err('Bildirildi'))
        .catch(() => err('Kayıt hatası'))
    })
    try {
      const p = await db.user(user, player)
      socket.emit('profile', p)
    } catch {
      err('Kayıt hatası')
    }
  })
  return {
    rooms,
    io,
    close: async () => {
      clearInterval(interval)
      await io.close()
      await db.close()
    },
  }
}
