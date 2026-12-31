import { nation, regions } from './atlas'
import { stats } from './balance'
import { landBall } from './balls-view'
import type { Game, Point, Unit } from './contract'
import { atWar } from './diplomacy'
import { dist } from './ground-routes'

export type Pocket = {
  key: string
  enemy: string
  divisions: number
  manpower: number
  x: number
  y: number
  regions: number[]
  unitIds: number[]
  armyName?: string
}

// Convert simulation unit manpower to grand-strategy soldier headcount (e.g. 1 infantry = 15,000 soldiers).
const HEADCOUNT_SCALE = 150

export function unitHeadcount(u: Pick<Unit, 'kind'>) {
  return Math.round(stats[u.kind].people * HEADCOUNT_SCALE)
}

// An enemy's supply network is private. A player can still see when their
// own border completely encloses an enemy enclave. Prove this using the
// filtered map alone. An unseen interior, possible exit, port or capital
// rules out a confirmed pocket. Memoize connected components per snapshot.
function surrounded(g: Game, country: string, unit: Unit, closed: Map<number, boolean>) {
  const { region, owner } = unit
  const cell = g.provinces[region]
  if (!cell?.visible) return false
  if (cell.owner === country) {
    // A raiding column can draw supply from one adjacent friendly region.
    return regions[region].neighbors.every(
      (n) => regions[n].terrain === 'sea' || g.provinces[n].owner === country,
    )
  }
  if (cell.owner !== owner) return false
  if (closed.has(region)) return closed.get(region)
  const area = new Set([region])
  let enclosed = true
  let border = false
  for (const id of area) {
    const p = g.provinces[id]
    if (!p.visible || p.build.port || nation[owner].capital === id) {
      enclosed = false
      break
    }
    for (const next of regions[id].neighbors) {
      if (regions[next].terrain === 'sea') continue
      const adjacent = g.provinces[next]
      if (adjacent.owner === country) border = true
      else if (adjacent.owner === owner && closed.get(next) !== false) area.add(next)
      else {
        enclosed = false
        break
      }
    }
    if (!enclosed) break
  }
  for (const id of area) closed.set(id, enclosed && border)
  return enclosed && border
}

/**
 * Group visible, cut-off enemy ground units into geographic encirclement pockets.
 * Relies solely on authoritative visible units and province supply state so it works
 * identically in singleplayer, scenarios, World theatre and online multiplayer.
 */
export function detectPockets(g: Game, country: string): Pocket[] {
  if (!g.wars.some(([a, b]) => a === country || b === country)) return []
  const closed = new Map<number, boolean>()
  const trappedByRegion = new Map<number, Unit[]>()
  const trappedOwners = new Set<string>()
  for (const u of g.units) {
    if (!landBall(u) || !atWar(g, country, u.owner)) continue
    if (g.provinces[u.region]?.visible === false) continue
    if (u.supplied ?? !surrounded(g, country, u, closed)) continue
    let list = trappedByRegion.get(u.region)
    if (!list) {
      list = []
      trappedByRegion.set(u.region, list)
    }
    list.push(u)
    trappedOwners.add(u.owner)
  }
  if (!trappedByRegion.size) return []

  // Collect friendly ground units once to identify which player army closed each pocket.
  const friendly = g.units.filter((u) => u.owner === country && u.hp > 0 && !u.embarked && landBall(u))
  const pockets: Pocket[] = []
  const visited = new Set<string>()

  for (const enemy of trappedOwners) {
    for (const [startRegion, startUnits] of trappedByRegion) {
      if (!startUnits.some((u) => u.owner === enemy)) continue
      const tag = enemy + ':' + startRegion
      if (visited.has(tag)) continue
      visited.add(tag)

      // Join adjacent units and empty districts inside the same verified perimeter.
      const queue = [startRegion]
      const clusterRegions = new Set<number>([startRegion])
      const units: Unit[] = []
      for (const rId of queue) {
        const here = trappedByRegion.get(rId)
        if (here) {
          for (const u of here) if (u.owner === enemy) units.push(u)
        }
        for (const n of regions[rId].neighbors) {
          const nTag = enemy + ':' + n
          if (visited.has(nTag) || regions[n].terrain === 'sea') continue
          const prov = g.provinces[n]
          const hasEnemyTrapped = trappedByRegion.get(n)?.some((u) => u.owner === enemy)
          const sameUnsupplied =
            prov?.owner === enemy && prov.visible !== false && (prov.supplied === false || closed.get(n))
          if (hasEnemyTrapped || sameUnsupplied) {
            visited.add(nTag)
            clusterRegions.add(n)
            queue.push(n)
          }
        }
      }
      if (!units.length) continue
      let sx = 0,
        sy = 0,
        manpower = 0
      const unitIds: number[] = []
      for (const u of units) {
        sx += u.x
        sy += u.y
        manpower += unitHeadcount(u)
        unitIds.push(u.id)
      }
      const center: Point = { x: sx / units.length, y: sy / units.length }
      let armyName: string | undefined
      let bestDist = Infinity
      for (const f of friendly) {
        const d = dist(f, center)
        if (d < bestDist) {
          bestDist = d
          armyName = f.squadName
        }
      }
      unitIds.sort((a, b) => a - b)
      const sortedRegions = [...clusterRegions].sort((a, b) => a - b)
      pockets.push({
        key: `${enemy}:${sortedRegions[0]}`,
        enemy,
        divisions: units.length,
        manpower,
        x: center.x,
        y: center.y,
        regions: sortedRegions,
        unitIds,
        armyName,
      })
    }
  }
  return pockets.sort((a, b) => b.manpower - a.manpower || b.divisions - a.divisions)
}

export function formatHeadcount(n: number, lang: 'tr' | 'en') {
  return new Intl.NumberFormat(lang === 'tr' ? 'tr-TR' : 'en-US').format(Math.round(n))
}

export function pocketSubtitle(pocket: Pocket, lang: 'tr' | 'en') {
  const foe = nation[pocket.enemy]?.[lang] ?? pocket.enemy
  const army = pocket.armyName || (lang === 'tr' ? 'ORDUN' : 'YOUR ARMY')
  if (lang === 'tr') {
    return `${army.toLocaleUpperCase('tr')}, ${foe.toLocaleUpperCase('tr')} GÜÇLERİNDEN ${pocket.divisions} TÜMENİ KUŞATTI!`
  }
  return `YOUR ${army.toUpperCase()} TRAPPED ${pocket.divisions} ${pocket.divisions === 1 ? 'DIVISION' : 'DIVISIONS'} OF ${foe.toUpperCase()}!`
}
