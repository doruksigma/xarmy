import { calendarDate, type Scenario } from './calendar'
import type { Commander, Difficulty, Game, Province, Unit } from './contract'
export type Coop = {
  self: string
  players: { id: string; name: string; country: string; away?: boolean }[]
  incoming?: string
  outgoing?: string
}
export type RoomInfo = {
  scenario?: 'barbarossa'
  code: string
  name: string
  count: number
  free: string[]
  elapsed: number
  difficulty: Difficulty
  private: boolean
  locked: boolean
  training: boolean
}
export type Player = { name: string; games: number; wins: number; regions: number }
export type Chat = { id: number; from: string; name: string; channel: 'all' | 'ally'; text: string }
export type Patch = {
  coop?: Coop
  seq: number
  state: Partial<Omit<Game, 'units' | 'provinces' | 'commanders'>>
  provinces: [number, Province][]
  units: Unit[]
  commanders: Commander[]
  lost: number[]
  gone: number[]
}
export type Campaign = {
  coop?: Coop
  localRound?: number
  room: RoomInfo
  country: string
  game: Game
  seq: number
}
function applyList<T extends { id: number }>(old: T[], updates: T[], deleted: number[]) {
  if (!updates.length && !deleted.length) return old
  const map = new Map(old.map((a) => [a.id, a]))
  for (const id of deleted) map.delete(id)
  for (const item of updates) map.set(item.id, item)
  return Array.from(map.values())
}
export function merge(game: Game, p: Patch): Game {
  const provinces = p.provinces.length ? game.provinces.slice() : game.provinces
  for (const [id, province] of p.provinces) provinces[id] = province
  // JSON omits undefined, so explicit deletions are sent as null.
  return {
    ...game,
    ...p.state,
    provinces,
    units: applyList(game.units, p.units, p.lost),
    commanders: applyList(game.commanders, p.commanders, p.gone),
  }
}
export function date(seconds: number, lang: string, scenario?: Scenario) {
  return calendarDate({ elapsed: seconds, scenario }).toLocaleDateString(lang === 'en' ? 'en-GB' : 'tr-TR', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}
