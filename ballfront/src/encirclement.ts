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

/**
 * Group visible, cut-off enemy ground units into geographic encirclement pockets.
 * Relies solely on authoritative visible units and province supply state so it works
 * identically in singleplayer, scenarios, World theatre and online multiplayer.
 */
export function detectPockets(g: Game, country: string): Pocket[] {
  const trappedByRegion = new Map<number, Unit[]>()
  const trappedOwners = new Set<string>()
  for (const u of g.units) {
    if (
      u.hp <= 0 ||
      u.embarked ||
      !landBall(u) ||
      u.supplied !== false ||
      !atWar(g, country, u.owner)
    )
      continue
    const prov = g.provinces[u.region]
    if (prov?.visible === false) continue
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

      // Expand across connected enemy-held or cut-off tiles up to 2 hops between trapped clusters.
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
          const sameUnsupplied = prov?.owner === enemy && prov.supplied === false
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
