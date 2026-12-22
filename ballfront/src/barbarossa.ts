import { makeCommander } from './army'
import { regions } from './atlas'
import { fronts1941 } from './calendar'
import { land, type Game, type Kind } from './contract'
import { absorb, beginWar, transfer } from './diplomacy'
import { birth } from './economy'
import { award } from './history'

// Eastern-front scenario on the existing atlas. The rest of the world stays
// playable. Historical sectors are grouped by region, never by array index.
export function barbarossa(g: Game, roster: Kind[]) {
  g.scenario = 'barbarossa'
  for (const r of regions) {
    if (award('vienna1', r) || award('vienna2', r)) transfer(g, r.id, 'hungary')
    if (r.home === 'poland') {
      const district = regions[r.parent ?? r.id]
      const east = district.x > (district.y < 44 ? 82.3 : district.y < 49 ? 84 : 82)
      if (east) transfer(g, r.id, 'ussr')
    }
  }
  for (const id of ['austria', 'czechoslovakia', 'poland']) absorb(g, id, 'germany')
  for (const id of ['estonia', 'latvia', 'lithuania']) absorb(g, id, 'ussr')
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
