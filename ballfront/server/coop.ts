import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { Coop } from '../src/protocol'
import type { Game } from '../src/contract'

// A seat has one public, room-scoped ID. Authentication material, user hashes
// and the private invitation record must never be spread into a public view.
export type Member = Coop['players'][number] & { invite?: { to: string; until: number } }
export const member = (name: string, country: string): Member => ({ id: randomUUID(), name, country })
const request = z.strictObject({ action: z.enum(['invite', 'accept', 'decline', 'cancel']), id: z.uuid() })

// Both transports reserve disconnected seats. Only present players control
// the simulation, and only the last departing partner hands a country to AI.
export function presence(g: Game, seats: Member[], now: number) {
  const players: Game['players'] = {}
  for (const s of seats) {
    if (!s.away) players[s.country] = players[s.country] ? players[s.country] + ' · ' + s.name : s.name
    const offer = s.invite
    if (!offer) continue
    const peer = seats.find((m) => m.id === offer.to)
    if (
      offer.until <= now ||
      s.away ||
      !peer ||
      peer.away ||
      g.countries[s.country].fallen ||
      g.countries[peer.country].fallen ||
      g.winners
    )
      delete s.invite
  }
  g.players = players
}

export function roster(seats: Member[], me: Member): Coop {
  return {
    self: me.id,
    players: seats.map(({ id, name, country, away }) => ({ id, name, country, away })),
    outgoing: me.invite?.to,
    incoming: seats.find((m) => m.invite?.to === me.id)?.id,
  }
}

// No operation creates another seat. Accept transfers only the invited
// player's existing seat and never resets the receiving country's garrison.
export function cooperate(g: Game, seats: Member[], me: Member, payload: unknown, now: number) {
  const parsed = request.safeParse(payload)
  if (!parsed.success || g.tutorial || g.winners) return 'Geçersiz istek'
  presence(g, seats, now)
  const { action, id } = parsed.data
  const other = seats.find((m) => m.id === id)
  if (
    !other ||
    other === me ||
    other.away ||
    me.away ||
    me.country === other.country ||
    g.countries[other.country].fallen ||
    g.countries[me.country].fallen
  )
    return 'Geçersiz davet'
  if (action === 'cancel') {
    if (me.invite?.to !== id) return 'Geçersiz davet'
    delete me.invite
    return
  }
  if (action === 'decline') {
    if (other.invite?.to !== me.id) return 'Geçersiz davet'
    delete other.invite
    return
  }
  if (seats.some((m) => m !== me && m !== other && (m.country === me.country || m.country === other.country)))
    return 'Ülke dolu'
  if (action === 'invite') {
    if (me.invite || other.invite || seats.some((m) => m.invite?.to === id || m.invite?.to === me.id))
      return 'Bekleyen davet var'
    me.invite = { to: id, until: now + 90000 }
    return
  }
  if (other.invite?.to !== me.id) return 'Geçersiz davet'
  delete other.invite
  me.country = other.country
  presence(g, seats, now)
}
