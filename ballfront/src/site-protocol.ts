import type { Game, Province } from './contract'
import type { Campaign, Chat, Player, RoomInfo } from './protocol'
import { regions } from './atlas'
import { emptyProvince } from './province-state'

// Only pack the seat's fog-filtered projection. Group large numbers of
// identical visible districts and omit unchanged hidden ones entirely.
export type BoardState = Omit<Game, 'provinces'> & {
  atlas: number
  provinces: [number, Province][]
  groups: [Province, number[]][]
}
export function pack(g: Game): BoardState {
  const provinces: [number, Province][] = []
  const groups = new Map<Province, number[]>()
  for (let i = 0; i < g.provinces.length; i++) {
    const p = g.provinces[i]
    if (!p.visible && !p.estimated && p.owner === regions[i].home) continue
    if (p === emptyProvince(p.owner, !!p.visible, p.supplied)) {
      const group = groups.get(p)
      if (group) group.push(i)
      else groups.set(p, [i])
    } else provinces.push([i, p])
  }
  return { ...g, atlas: regions.length, provinces, groups: Array.from(groups) }
}
const base = regions.map((r) => emptyProvince(r.home, false))
export function unpack({ provinces: changes, atlas, groups, ...state }: BoardState): Game {
  if (atlas !== regions.length) throw new Error('Harita güncellendi. Sayfayı yenile.')
  const provinces = base.slice()
  for (const [record, ids] of groups) {
    const p = emptyProvince(record.owner, !!record.visible, record.supplied)
    for (const i of ids) provinces[i] = p
  }
  for (const [i, p] of changes) provinces[i] = p
  return { ...state, provinces }
}
export type WireCampaign = Omit<Campaign, 'game'> & { game: BoardState }
export function readWorld(world: WireCampaign): Campaign {
  return { ...world, game: unpack(world.game) }
}
export type Reply = {
  coop?: Campaign['coop']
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
