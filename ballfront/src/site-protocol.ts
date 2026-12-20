import type { Game, Province } from './contract'
import type { Chat, Player, RoomInfo } from './protocol'
import { regions } from './atlas'

// Geography is identical on both sides. Send visible provinces and political
// changes, leaving out thousands of hidden, unchanged districts.
export type BoardState = Omit<Game, 'provinces'> & { provinces: [number, Province][] }
export function pack(g: Game): BoardState {
  const provinces: [number, Province][] = []
  g.provinces.forEach((p, i) => {
    if (p.visible || p.estimated || p.owner !== regions[i].home) provinces.push([i, p])
  })
  return { ...g, provinces }
}
const base: Province[] = regions.map((r) => ({ owner: r.home, build: {}, visible: false }))
export function unpack(g: BoardState): Game {
  const provinces = base.slice()
  for (const [i, p] of g.provinces) provinces[i] = p
  return { ...g, provinces }
}
export type Reply = {
  notice?: string
  expired?: boolean
  profile?: Player
  rank?: Player[]
  rooms?: RoomInfo[]
  room?: RoomInfo
  game?: BoardState
  country?: string
  chat?: Chat[]
  ok?: string
  left?: boolean
}
