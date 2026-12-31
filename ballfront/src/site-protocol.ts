import { merge } from './protocol'
import type { Game, Province } from './contract'
import type { Campaign, Chat, Patch, Player, RoomInfo } from './protocol'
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
// A cold instance can return a full frame even when no borders changed.
// Retain the immutable province array if *every* value is the same, including
// visibility, scouting and hidden fields. This keeps map and front caches hot.
function sameDistrict(a: Province, b: Province) {
  if (a === b) return true
  if (a.owner !== b.owner || a.visible !== b.visible || a.supplied !== b.supplied) return false
  if (
    a.attacker !== b.attacker ||
    a.capture !== b.capture ||
    a.observed !== b.observed ||
    a.estimated !== b.estimated
  ) return false
  const buildings = Object.keys(a.build) as (keyof Province['build'])[]
  return buildings.length === Object.keys(b.build).length && buildings.every((k) => a.build[k] === b.build[k])
}
export function unpack({ provinces: changes, atlas, groups, ...state }: BoardState, prior?: Province[]): Game {
  if (atlas !== regions.length) throw new Error('Harita güncellendi. Sayfayı yenile.')
  const provinces = base.slice()
  for (const [record, ids] of groups) {
    const p = emptyProvince(record.owner, !!record.visible, record.supplied)
    for (const i of ids) provinces[i] = p
  }
  for (const [i, p] of changes) provinces[i] = p
  if (prior && prior.length === provinces.length && provinces.every((p, i) => sameDistrict(p, prior[i])))
    return { ...state, provinces: prior }
  return { ...state, provinces }
}
export type WireCampaign = Omit<Campaign, 'game'> & { game: BoardState }
export function readWorld(world: WireCampaign): Campaign {
  return { ...world, game: unpack(world.game) }
}
export type SitePatch = Patch & {
  nations?: Game['countries']
}

// Only an exact baseline receives edits. A unit leaving sight disappears,
// and a newly revealed unit always arrives as a complete, filtered record.
export function mergeSite(game: Game, patch: SitePatch): Game {
  const next = merge(game, patch)
  if (patch.nations) next.countries = { ...next.countries, ...patch.nations }
  return next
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
  revision?: string
  patch?: SitePatch
  country?: string
  chat?: Chat[]
  ok?: string
  left?: boolean
}
