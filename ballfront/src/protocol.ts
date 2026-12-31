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
type Edit<T> = Partial<T> & { id: number }
export type Patch = {
  coop?: Coop
  seq: number
  state: Partial<Omit<Game, 'units' | 'provinces' | 'commanders'>>
  provinces: [number, Province][]
  units: Unit[]
  edits?: Edit<Unit>[]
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
function applyList<T extends { id: number }>(old: T[], updates: T[], deleted: number[], edits?: Edit<T>[]) {
  if (!updates.length && !deleted.length && !edits?.length) return old
  // Full replacements and sparse motion edits share one index. Unchanged
  // units keep their identity and paths without materialising [id, unit] pairs.
  const map = new Map<number, T>()
  for (const item of old) map.set(item.id, item)
  for (const id of deleted) map.delete(id)
  for (const item of updates) map.set(item.id, item)
  if (edits) {
    for (const edit of edits) {
      const previous = map.get(edit.id)
      if (!previous) throw new Error('Birlik bilgisi eksik.')
      map.set(edit.id, { ...previous, ...edit })
    }
  }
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
    units: applyList(game.units, p.units, p.lost, p.edits),
    commanders: applyList(game.commanders, p.commanders, p.gone),
  }
}
const dateFormats: Record<string, Intl.DateTimeFormat> = {}
export function date(seconds: number, lang: string, scenario?: Scenario) {
  const locale = lang === 'en' ? 'en-GB' : 'tr-TR'
  const format = (dateFormats[locale] ??= new Intl.DateTimeFormat(locale, {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }))
  return format.format(calendarDate({ elapsed: seconds, scenario }))
}
