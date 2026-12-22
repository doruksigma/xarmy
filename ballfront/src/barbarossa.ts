import { makeCommander } from './army'
import { regions, nation } from './atlas'
import { fronts1941 } from './calendar'
import { land, type Game, type Kind } from './contract'
import { absorb, beginWar, transfer } from './diplomacy'
import { birth } from './economy'
import { administrations, owners1941 } from './occupation1941'
import { seaSpawn } from './navy'

// Eastern-front scenario on the existing atlas. The rest of the world stays
// playable. Historical sectors are grouped by region, never by array index.
export function barbarossa(g: Game, roster: Kind[]) {
  g.scenario = 'barbarossa'
  for (const r of regions) if (r.home !== owners1941[r.id]) transfer(g, r.id, owners1941[r.id])
  for (const [id, owner] of Object.entries(administrations)) absorb(g, id, owner)
  rebaseFinland(g)
  for (const [owner, size] of Object.entries(fronts1941)) {
    const enemy = owner === 'ussr' ? 'germany' : 'ussr'
    const line = regions
      .filter(
        (r) => g.provinces[r.id].owner === owner && r.neighbors.some((n) => g.provinces[n].owner === enemy),
      )
      .sort((a, b) => a.y - b.y)
    if (!line.length) throw Error('Barbarossa requires a land front')
    g.units = g.units.filter((u) => u.owner !== owner || !(land as readonly string[]).includes(u.kind))
    g.commanders = g.commanders.filter((c) => c.owner !== owner)
    for (let i = 0; i < size / 10; i++) {
      const r = line[Math.floor(((i + 0.5) * line.length * 10) / size)]
      const c = makeCommander(g, owner, r.id, i + 1 + '. Ordu')
      const stack = g.nextId
      for (const kind of roster) {
        const u = birth(g, owner, r.id, kind)
        Object.assign(u, { x: r.x, y: r.y, commander: c.id, stack, cooldown: 20 })
      }
    }
  }
  beginWar(g, 'germany', 'ussr')
}

function rebaseFinland(g: Game) {
  // The 1936 Finnish fleet starts in Viipuri. Rebase the same ship at an
  // open Finnish port before the match, without creating any extra units.
  const base = nation.finland.capital
  const sea = seaSpawn(base)
  if (sea !== undefined) {
    for (const ship of g.units) {
      if (ship.owner !== 'finland' || ship.kind !== 'destroyer') continue
      ship.base = base
      ship.region = sea
      ship.x = regions[sea].x
      ship.y = regions[sea].y
    }
  }
}
