import { nation, regions, regionWeight } from './atlas'
import { stats } from './balance'
import { land } from './contract'
import type { Commander, Game, Province, Unit } from './contract'
import { atWar, canPass, conquer, notify } from './diplomacy'
import { dist } from './ground-routes'
import { sight } from './vision'

const ground = (u: Unit) => u.hp > 0 && !u.embarked && (land as readonly string[]).includes(u.kind)

/** One flood per country across controlled territory, plus supply by sea
 * between ports. No stockpile: breaking a corridor cuts its whole component. */
function connectSupply(g: Game) {
  const ports = new Map<string, number[]>()
  for (let id = 0; id < g.provinces.length; id++) {
    const p = g.provinces[id]
    if (!p.owner) continue
    p.supplied = false
    if (p.build.port) {
      const list = ports.get(p.owner)
      if (list) list.push(id)
      else ports.set(p.owner, [id])
    }
  }
  for (const country of Object.keys(g.countries)) {
    const source = nation[country]?.capital
    if (source === undefined || g.provinces[source].owner !== country) continue
    const queue = [source]
    g.provinces[source].supplied = true
    for (const id of queue) {
      const next = regions[id].neighbors
      if (g.provinces[id].build.port && ports.has(country)) {
        for (const port of ports.get(country)!)
          if (!g.provinces[port].supplied) {
            queue.push(port)
            g.provinces[port].supplied = true
          }
        ports.delete(country)
      }
      for (const n of next) {
        const p = g.provinces[n]
        if (p.owner === country && !p.supplied) {
          p.supplied = true
          queue.push(n)
        }
      }
    }
  }
}

// Unit positions can change while all roads and ports stay connected.
export function resupply(g: Game, rebuild = true) {
  if (rebuild) connectSupply(g)
  for (const u of g.units)
    if (ground(u)) {
      const p = g.provinces[u.region]
      u.supplied =
        p.owner === u.owner
          ? !!p.supplied
          : (canPass(g, u.owner, p.owner) && !!p.supplied) ||
            regions[u.region].neighbors.some(
              (n) => g.provinces[n].owner === u.owner && g.provinces[n].supplied,
            )
    }
}

function earn(g: Game, commander: Commander | undefined, value: number) {
  if (!commander) return
  commander.xp += value
  const next = Math.min(10, 1 + Math.floor(commander.xp / 100))
  const stats = g.countries[commander.owner].stats
  if (commander.xp >= (stats.best?.xp ?? 0))
    stats.best = { name: commander.name, xp: commander.xp, level: Math.max(next, commander.level) }
  if (next <= commander.level) return
  commander.points += next - commander.level
  commander.level = next
  notify(
    g,
    commander.name + ' seviye ' + next + ' oldu.',
    commander.name + ' reached level ' + next + '.',
    commander.owner,
  )
}

const experience = (c?: Commander) => 1 + ((c?.level ?? 1) - 1) * 0.02
const armored = (u: Unit) => u.kind === 'heavy' || u.kind === 'tank'
const tech = (g: Game, u: Unit) => 1 + 0.085 * (g.countries[u.owner].tech[stats[u.kind].tech] - 1)
const spirit = (u: Unit) => (0.55 + 0.0045 * u.morale) * (u.supplied === false ? 0.72 : 1)
export function landDamage(
  g: Game,
  source: Unit,
  victim: Unit,
  leader?: Commander,
  defender?: Commander,
  air = false,
) {
  const gun = stats[source.kind],
    target = stats[victim.kind],
    r = regions[victim.region]
  const armorSkill = armored(source) ? (leader?.skills.armor ?? 0) : 0
  const battery = source.kind === 'artillery' ? (leader?.skills.artillery ?? 0) : 0
  const bonus = 1 + ((leader?.skills.attack ?? 0) + armorSkill + battery) * 0.06
  const armorTerrain = !armored(source)
    ? 1
    : r.terrain === 'plain' && !r.city
      ? 1.22
      : r.terrain === 'mountain'
        ? 0.62
        : r.terrain === 'forest' || r.city
          ? 0.8
          : 1
  const flank = source.kind === 'artillery' && dist(source, victim) < 1.25 ? 0.38 : 1
  const river = r.river && g.provinces[r.id].owner === victim.owner && source.kind !== 'artillery' ? 0.74 : 1
  const power =
    gun.attack *
    tech(g, source) *
    bonus *
    experience(leader) *
    spirit(source) *
    armorTerrain *
    (air ? 1.12 : 1) *
    flank *
    river
  const fort = g.provinces[r.id].owner === victim.owner ? (g.provinces[r.id].build.fort ?? 0) : 0
  const defense =
    (target.defense + target.armor) *
    tech(g, victim) *
    spirit(victim) *
    experience(defender) *
    (1 + 0.06 * (defender?.skills.defense ?? 0)) *
    (defender?.order === 'defend' ? 1.4 : 1)
  const cover =
    (r.terrain === 'mountain' ? 1.35 : r.terrain === 'forest' ? 1.12 : 1) *
    (r.city ? 1.25 : 1) *
    (1 + 0.09 * fort)
  return Math.max(1, Math.round((0.51 * power) / ((1 + defense / 100) * cover)))
}

const bin = (x: number, y: number) => Math.floor(x / 3) + Math.floor(y / 3) * 128
type Grid = Map<number, Unit[]>
function add(grid: Grid, key: number, u: Unit) {
  const list = grid.get(key)
  if (list) list.push(u)
  else grid.set(key, [u])
}

function assault(g: Game, u: Unit, cmd: Commander | undefined) {
  return (
    !!cmd &&
    (cmd.order === 'attack' || cmd.order === 'advance') &&
    atWar(g, u.owner, g.provinces[u.region].owner)
  )
}

// An occupation starts only under a ground unit. Track previous captures
// too, so the final casualty or a withdrawal immediately resets progress.
// Rebuild the index on the first step of a loaded campaign.
const contested = new WeakMap<Game, Set<number>>()
function activeCaptures(g: Game) {
  let active = contested.get(g)
  if (!active) {
    active = new Set<number>()
    for (let i = 0; i < g.provinces.length; i++) if (g.provinces[i].attacker) active.add(i)
    contested.set(g, active)
  }
  return active
}

/** Resolve damage simultaneously. Candidate lookup uses local spatial bins
 * per belligerent. No neutral country's units participate in the search. */
export function fight(g: Game, dt: number, commanders: Map<number, Commander>) {
  const armies = new Map<string, Grid>(),
    occupied: Grid = new Map()
  const spotted = new Map<string, Uint8Array>()
  const fighting = new Map<string, string[]>(),
    support = new Set<string>()
  const incoming = new Map<Unit, number>(),
    fired = new Set<Unit>()
  for (const [a, b] of g.wars) {
    const left = fighting.get(a),
      right = fighting.get(b)
    if (left) left.push(b)
    else fighting.set(a, [b])
    if (right) right.push(a)
    else fighting.set(b, [a])
  }
  for (const u of g.units) {
    if (!ground(u)) {
      if (u.hp > 0 && u.mission && (u.kind === 'fighter' || u.kind === 'bomber')) {
        support.add(u.owner + '/' + u.region)
        for (const n of regions[u.region].neighbors) support.add(u.owner + '/' + n)
      }
      continue
    }
    u.cooldown = Math.max(0, u.cooldown - dt)
    if (!fighting.has(u.owner)) continue
    let grid = armies.get(u.owner)
    if (!grid) {
      grid = new Map()
      armies.set(u.owner, grid)
    }
    add(grid, bin(u.x, u.y), u)
    add(occupied, u.region, u)
  }
  for (const u of g.units) {
    const enemies = fighting.get(u.owner)
    if (!enemies || !ground(u) || u.cooldown > 0) continue
    const leader = commanders.get(u.commander ?? -1),
      range = stats[u.kind].range
    let victim: Unit | undefined,
      best = Infinity
    const x0 = Math.floor((u.x - range) / 3),
      x1 = Math.floor((u.x + range) / 3)
    const y0 = Math.floor((u.y - range) / 3),
      y1 = Math.floor((u.y + range) / 3)
    for (const enemy of enemies) {
      const grid = armies.get(enemy)
      if (!grid) continue
      for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++) {
          const bucket = grid.get(x + 128 * y)
          if (!bucket) continue
          for (const target of bucket) {
            const d = dist(u, target)
            if (d > range || d > best) continue
            // The gunner sees its own district and immediate neighbors.
            // Longer shots require an actual allied spotter.
            if (u.region !== target.region && !regions[u.region].neighbors.includes(target.region)) {
              let seen = spotted.get(u.owner)
              if (!seen) {
                seen = sight(g, u.owner).seen
                spotted.set(u.owner, seen)
              }
              if (!seen[target.region]) continue
            }
            if (d < best || target.id < (victim?.id ?? Infinity)) {
              best = d
              victim = target
            }
          }
        }
    }
    if (!victim) continue
    const damage = landDamage(
      g,
      u,
      victim,
      leader,
      commanders.get(victim.commander ?? -1),
      support.has(u.owner + '/' + victim.region),
    )
    incoming.set(victim, (incoming.get(victim) ?? 0) + damage)
    fired.add(u)
    u.cooldown = (u.kind === 'artillery' ? 4.2 : u.kind === 'heavy' ? 3.4 : 2.4) + (u.id % 7) * 0.06
    earn(g, leader, 2)
    g.shots.push({
      id: g.nextId++,
      from: { x: u.x, y: u.y },
      to: { x: victim.x, y: victim.y },
      time: g.elapsed,
      kind: u.kind,
      damage,
    })
  }
  for (const u of g.units)
    if (ground(u)) {
      const leader = commanders.get(u.commander ?? -1),
        damage = incoming.get(u) ?? 0
      const morale = leader?.skills.morale ?? 0
      if (damage) {
        u.hp = Math.max(0, u.hp - damage)
        earn(g, leader, 1)
      }
      const isolated = u.supplied === false
      const losses = (damage / stats[u.kind].hp) * 45 + (fired.has(u) ? 0.6 : 0)
      const drain = isolated ? 2 / (1 + 0.13 * (g.countries[u.owner].tech.supply - 1)) : 0
      const recovery = isolated || damage || u.cooldown > 0 ? 0 : 0.85 * (1 + 0.1 * morale)
      u.morale = Math.max(0, Math.min(100, u.morale + dt * (recovery - drain) - losses / (1 + 0.1 * morale)))
    }

  const active = activeCaptures(g)
  for (const [id, row] of occupied) {
    if (row.some((u) => u.owner !== g.provinces[id].owner)) active.add(id)
  }
  if (!active.size) return
  // Preserve the previous stable order for simultaneous captures.
  const affected = [...active].sort((a, b) => a - b)
  active.clear()
  for (const i of affected) {
    const p = g.provinces[i],
      units = occupied.get(i)
    const group = units?.filter((u) => u.hp > 0 && assault(g, u, commanders.get(u.commander ?? -1)))
    const owner = group?.[0]?.owner
    if (!owner || !group) {
      clearCapture(p)
      continue
    }
    if (p.attacker !== owner) clearCapture(p)
    // Important: a surviving defender anywhere inside the district blocks
    // occupation. Aggressors close the gap inside large contested districts.
    const foe = units!.find((u) => u.hp > 0 && atWar(g, owner, u.owner))
    if (foe) {
      if (p.attacker) active.add(i)
      for (const u of group)
        if (
          u.owner === owner &&
          u.kind !== 'artillery' &&
          !u.path.length &&
          dist(u, foe) > stats[u.kind].range * 0.9
        ) {
          u.tx = foe.x
          u.ty = foe.y
        }
      continue
    }
    const taking = group.filter((u) => u.owner === owner)
    p.attacker = owner
    // Travel distance scales with the square root of a sector's share of
    // the old province. Keep cities and forts slow enough to counterattack.
    const fort = p.build.fort ?? 0
    const depth = regions[i].city ? 1.5 : fort ? 1 : Math.max(0.45, Math.sqrt(regionWeight[i]))
    const resistance = depth * (1 + 0.2 * fort)
    const speed = taking.reduce((v, u) => v + spirit(u), 0)
    p.capture = Math.min(100, (p.capture ?? 0) + (dt * (6 + 4 * Math.min(3, speed))) / resistance)
    if (p.capture < 100) {
      active.add(i)
      continue
    }
    conquer(g, i, owner)
    for (const id of new Set(taking.map((u) => u.commander!))) {
      const c = commanders.get(id)
      earn(g, c, 15)
      if (c?.order === 'advance') c.order = 'guard'
    }
  }
}
function clearCapture(p: Province) {
  delete p.attacker
  delete p.capture
}
