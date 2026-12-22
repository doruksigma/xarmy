import type { Command, Game, Kind, Unit } from './contract'
import { regions } from './atlas'
import { atWar } from './diplomacy'
import { dist, landAt } from './ground-routes'

const invalid = 'Geçersiz birlik veya emir'
export const missionRange = (kind: Kind) => (kind === 'fighter' ? 20 : kind === 'bomber' ? 28 : 0)

export function validBase(g: Game, owner: string, id?: number): id is number {
  return id !== undefined && g.provinces[id]?.owner === owner && !!g.provinces[id].build.airfield
}

export type Mission = Extract<Command, { type: 'sortie' }>['mission']
export function sortie(g: Game, country: string, planes: Unit[], id: number, mission: Mission) {
  if (!Number.isSafeInteger(id) || !regions[id]) return invalid
  const fighter = mission === 'escort' || mission === 'patrol'
  if (!fighter && !['bomb', 'factory', 'airfield'].includes(mission)) return invalid
  const owner = g.provinces[id].owner
  if (
    owner &&
    owner !== country &&
    !atWar(g, country, owner) &&
    !(fighter && g.alliances.some((pair) => pair.includes(owner) && pair.includes(country)))
  )
    return 'Önce savaş ilan et'
  if (!fighter && mission !== 'bomb' && (!owner || !atWar(g, country, owner))) return 'Düşman bölgesi seç'
  if (mission === 'bomb' && !g.wars.some((pair) => pair.includes(country))) return 'Önce savaş ilan et'
  if (mission === 'bomb' && !landAt(id)) return invalid
  for (const p of planes) {
    if ((p.kind === 'fighter') !== fighter) return 'Uçak bu görev için uygun değil'
    if (!validBase(g, country, p.base) || p.region !== p.base || p.mission || p.cooldown > 0)
      return 'Uçak hazır değil'
    if (dist(p, regions[id]) > missionRange(p.kind)) return 'Menzil dışında'
  }
  for (const p of planes) {
    p.target = id
    p.mission = mission
    p.path = [id]
  }
  return null
}

// Rebuilt from live flights each combat tick, including on save restoration.
// 'bomb' is the existing wire value for close support, never a direct hit.
export class AirSupport {
  private readonly ready = new Map<string, Unit[]>()
  private readonly assigned = new Set<string>()
  private readonly covering = new Set<string>()

  constructor(private readonly game: Game) {}

  index(plane: Unit) {
    const { owner, target } = plane
    if (plane.mission === 'bomb' && !plane.returning && target !== undefined) {
      const key = owner + '/' + target
      this.assigned.add(key)
      if (plane.region === target && (plane.stationUntil ?? 0) > this.game.elapsed) this.covering.add(key)
      return
    }
    if (
      plane.mission ||
      plane.cooldown > 0 ||
      plane.region !== plane.base ||
      this.game.countries[owner].autoAir === false ||
      this.game.countries[owner].fallen ||
      !validBase(this.game, owner, plane.base)
    )
      return
    const wing = this.ready.get(owner)
    if (wing) wing.push(plane)
    else this.ready.set(owner, [plane])
  }

  // Called only when a friendly gun has acquired a visible ground target
  // and is actually firing. One bomber per front cell, no stacked bonus.
  forShot(owner: string, region: number) {
    const key = owner + '/' + region
    if (this.assigned.has(key)) return this.covering.has(key)
    const wing = this.ready.get(owner)
    if (!wing?.length) return false
    let nearest = missionRange('bomber')
    let index = -1
    for (let i = 0; i < wing.length; i++) {
      const distance = dist(wing[i], regions[region])
      if (distance <= nearest) {
        nearest = distance
        index = i
      }
    }
    if (index !== -1 && !sortie(this.game, owner, [wing[index]], region, 'bomb')) {
      wing.splice(index, 1)
      this.assigned.add(key)
    }
    return false
  }
}
