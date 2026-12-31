import { occupyAfterDefeat } from './chronicle-land'
import { timeline } from './calendar'
import { nation, countriesFor, regions } from './atlas'
import { aiProfiles as profiles, config, stats } from './balance'
import { skills, techs } from './contract'
import type { Building, Command, Game, Kind, Region, Unit } from './contract'
import { allied, atWar, blocked, opponents } from './diplomacy'
import { affordableBatch, botSlots, isSoldier } from './recruit'
import { maxBatch, researchCost } from './economy'
import { aiNavy } from './navy'
import { sight } from './vision'
import { releaseForAI } from './garrison'
import { dist, reachable } from './ground-routes'

type Action = (cmd: Command) => string | null
const isGround = (u: Unit) => !u.embarked && isSoldier(u.kind)
const strength = (u: Unit) => ((stats[u.kind].attack * u.hp) / stats[u.kind].hp) * (0.3 + 0.007 * u.morale)

// Cache geography only. Re-read sovereignty and visible defenders at planning
// time, so a captured port opens new routes and neutral coasts stay neutral.
const coastCache = new Map<number, number[]>()
function nearbyCoast(port: number) {
  let shore = coastCache.get(port)
  if (shore) return shore
  const seen = new Set([port]),
    queue = [{ id: port, depth: 0 }]
  shore = []
  for (const { id, depth } of queue) {
    for (const next of regions[id].neighbors) {
      if (seen.has(next)) continue
      seen.add(next)
      if (regions[next].terrain === 'sea') {
        if (depth < 5) queue.push({ id: next, depth: depth + 1 })
      } else if (depth) shore.push(next)
    }
  }
  coastCache.set(port, shore)
  return shore
}

// Only geography is immutable. Re-read every owner for each country, even
// if a previous country transferred land earlier in this simulation step.
const landIds = regions.filter((r) => r.terrain !== 'sea').map((r) => r.id)

function inspect(g: Game, id: string) {
  const { canSee, allies } = sight(g, id)
  const peerSets = new Map<string, Set<number>>(),
    home: Region[] = []
  const enemyPower = new Map<string, number>(),
    strengthByProvince = new Map<number, number>()
  const forces: Unit[] = []
  let deployed = 0,
    support = 0
  for (const u of g.units) {
    if (u.hp <= 0) continue
    if (u.owner === id) {
      deployed++
      if (isSoldier(u.kind)) {
        if (!u.embarked) forces.push(u)
      } else support++
    } else if (canSee(u) && !allies.has(u.owner)) {
      const value = strength(u)
      strengthByProvince.set(u.region, (strengthByProvince.get(u.region) ?? 0) + value)
      enemyPower.set(u.owner, (enemyPower.get(u.owner) ?? 0) + value)
    }
  }
  const territory = new Map<string, number>()
  // Atlas districts are clustered. Accumulate contiguous runs without
  // two Map lookups per district per bot.
  let previous = '', run = 0
  for (const region of landIds) {
    const owner = g.provinces[region].owner
    if (!owner) continue
    if (previous !== owner) {
      if (run) territory.set(previous, (territory.get(previous) ?? 0) + run)
      previous = owner
      run = 0
    }
    run++
    if (owner === id) {
      const r = regions[region]
      home.push(r)
      for (const next of r.neighbors) {
        const foreign = g.provinces[next].owner
        if (!foreign || foreign === id || g.countries[foreign].fallen) continue
        let line = peerSets.get(foreign)
        if (!line) {
          line = new Set()
          peerSets.set(foreign, line)
        }
        line.add(next)
      }
    }
  }
  if (run) territory.set(previous, (territory.get(previous) ?? 0) + run)
  const peers = new Map<string, number[]>()
  for (const [foreign, line] of peerSets) peers.set(foreign, [...line])
  const coast = new Map<string, Set<number>>()
  for (const port of home)
    if (g.provinces[port.id].build.port && !g.provinces[port.id].attacker) {
      for (const next of nearbyCoast(port.id)) {
        const other = g.provinces[next].owner
        if (!other || other === id || g.countries[other].fallen) continue
        let sites = coast.get(other)
        if (!sites) {
          sites = new Set()
          coast.set(other, sites)
        }
        sites.add(next)
      }
    }
  const power = forces.reduce((sum, u) => sum + strength(u), 0)
  return { territory, home, forces, deployed, support, peers, coast, enemyPower, strengthByProvince, power }
}
type Intel = ReturnType<typeof inspect>

function relations(g: Game, id: string, intel: Intel, round: number, act: Action) {
  const { peers, enemyPower, power } = intel
  let wars = opponents(g, id)
  for (const offer of [...g.offers])
    if (offer.to === id) {
      const { from, treaty } = offer
      const joint = opponents(g, from).some((country) => wars.includes(country))
      const threat = enemyPower.get(from) ?? 0
      const affinity = g.chronicle?.relations[[id, from].sort().join('/')] ?? 0
      const accept =
        (treaty === 'nap' && affinity >= -25) ||
        (treaty === 'alliance' &&
          (joint ||
            affinity >= 25 ||
            (affinity >= -10 && peers.has(from) && !g.alliances.some((pair) => pair.includes(id))))) ||
        (treaty === 'access' && (joint || allied(g, from, id) || threat < power * 0.35)) ||
        (treaty === 'peace' && (wars.length > 1 || threat > power * 0.55 || !!g.countries[id].surrender)) ||
        (treaty === 'demand' &&
          offer.region !== undefined &&
          threat > power * 2 &&
          !regions[offer.region].city)
      act({ type: 'respond', id: offer.id, accept })
    }
  wars = opponents(g, id)
  if (wars.length) {
    if (round % 4 === 0) {
      const strongest = wars.slice().sort((a, b) => (enemyPower.get(b) ?? 0) - (enemyPower.get(a) ?? 0))[0]
      if (power < (enemyPower.get(strongest) ?? 0) * 0.65 || g.countries[id].surrender)
        act({ type: 'diplomacy', target: strongest, action: 'peace' })
    }
    return
  }
  // Historical plans set the agenda until the calendar ends. Combat,
  // defending, diplomacy and responses to player actions remain active.
  if (g.chronicle && g.elapsed < 1826.5) {
    // A neighbour can exploit a genuine diplomatic fracture, without
    // queuing unrelated conquests during a calm pre-war period.
    if (![...peers.keys()].some((x) => (g.chronicle!.relations[[id, x].sort().join('/')] ?? 0) < -10)) return
  }
  const profile = profiles[g.difficulty]
  // Evaluate the current map again at declaration. Keep independent fronts
  // moving without ganging up on a country that already has a war or a plan.
  if (
    g.elapsed < profile.grace ||
    g.countries[id].master ||
    g.countries[id].surrender ||
    intel.forces.length < 6 ||
    g.justifications.some((j) => j.to === id) ||
    g.provinces[nation[id].capital].attacker
  )
    return
  const scheduled =
    g.history && !g.tutorial
      ? timeline.slice(g.history.results.length).filter((e) => e.at >= g.elapsed || !!g.history?.pending)
      : []
  const area = (x: string) => intel.territory.get(x) ?? 0
  const canTarget = (x: string) =>
    (!g.chronicle || g.elapsed >= 1826.5 || (g.chronicle.relations[[id, x].sort().join('/')] ?? 0) < -10) &&
    area(x) < intel.home.length &&
    (peers.has(x) || intel.coast.has(x)) &&
    !blocked(g, id, x) &&
    !g.countries[x].master &&
    !g.countries[x].surrender &&
    !opponents(g, x).length &&
    !(g.tutorial && g.tutorial.step < 7 && g.players[x]) &&
    !g.justifications.some((j) => j.from !== id && (j.to === x || j.from === x)) &&
    !scheduled.some(
      (e) =>
        (e.from === id && e.to === x) ||
        ((e.kind === 'annex' || e.kind === 'prague') && (e.to === x || e.to === id)) ||
        (e.kind === 'war' && e.at - g.elapsed < 90 && (e.from === x || e.to === x || e.from === id)),
    )
  // Withdraw obsolete AI plans so their old targets can plan a new front.
  const plan = g.justifications.find((j) => j.from === id && canTarget(j.to))
  if (g.justifications.some((j) => j.from === id && j !== plan))
    g.justifications = g.justifications.filter((j) => j.from !== id || j === plan)
  if (plan && plan.ready > g.elapsed) return
  const candidates = [...new Set([...peers.keys(), ...intel.coast.keys()])]
  if (!plan && round % 12 === 2 && !g.alliances.some((pair) => pair.includes(id))) {
    const ally = candidates.find(
      (x) => area(x) >= intel.home.length && !g.justifications.some((j) => j.to === x || j.from === x),
    )
    if (ally) act({ type: 'diplomacy', target: ally, action: 'alliance' })
  }
  // Political borders are public, military strength comes only from sight.
  const resistance = (x: string) => Math.max(enemyPower.get(x) ?? 0, stats.infantry.attack * 8)
  const score = (x: string) => resistance(x) + (peers.has(x) ? 0 : 180) + (60 * area(x)) / intel.home.length
  const target = plan?.to ?? candidates.filter(canTarget).sort((a, b) => score(a) - score(b))[0]
  if (!target || power < resistance(target) * profile.caution) {
    if (plan) g.justifications = g.justifications.filter((j) => j !== plan)
    return
  }
  act({ type: 'diplomacy', target, action: plan ? 'war' : 'justify' })
}

function spend(g: Game, id: string, intel: Intel, round: number, act: Action) {
  const c = g.countries[id]
  const profile = profiles[g.difficulty]
  const { home, forces } = intel
  const secure = home.filter((r) => !g.provinces[r.id].attacker)
  const capital = regions[nation[id].capital]
  const center = secure.includes(capital)
    ? capital
    : (secure
        .filter((r) => g.provinces[r.id].build.barracks)
        .sort((a, b) => dist(a, capital) - dist(b, capital))[0] ?? secure[0])
  if (!center) return
  let mainland: Set<number> | undefined
  const connected = (r: Region) => (mainland ??= reachable(g, id, center.id)).has(r.id)
  // Array order is not a supply route: Germany's first barracks is in East
  // Prussia, behind neutral Poland. Recruit land reserves beside the capital
  // or in its connected territory; build a missing local facility there.
  const site = (building: Building) =>
    (g.provinces[center.id].build[building] ? center : undefined) ??
    secure.find((r) => connected(r) && g.provinces[r.id].build[building]) ??
    (building === 'port' ? secure.find((r) => g.provinces[r.id].build.port) : undefined)
  const fortify = (region: number, building: Building) => act({ type: 'build', region, building })
  // Restore damaged assembly lines before buying more queued orders.
  for (const job of c.queue) {
    const province = g.provinces[job.region],
      building = stats[job.kind].building
    if (!province.attacker && !province.build[building]) fortify(job.region, building)
  }
  if (!site('barracks')) fortify(center.id, 'barracks')
  const slots = botSlots(c, home.length, intel.deployed, intel.support)
  // Stop reserving cash for infantry once the quota has been filled.
  const surplus = () =>
    slots.free ? c.money - Math.floor(c.people / stats.infantry.people) * stats.infantry.cost : c.money
  const opening = g.elapsed <= profile.period + 0.2
  if (!opening && surplus() >= 300 && (!site('factory') || round % 8 === 1)) {
    fortify(
      secure.find((r) => connected(r) && r.city && !g.provinces[r.id].build.factory)?.id ?? center.id,
      'factory',
    )
  }
  if (!opening && !c.research && round % profile.researchEvery === 0) {
    const tech = [...techs].sort((a, b) => c.tech[a] - c.tech[b])[0]
    if (c.tech[tech] < profile.researchMax && surplus() >= researchCost(c.tech[tech]))
      act({ type: 'research', tech })
  }
  if (!opening && round % 8 === 5 && surplus() >= 300) {
    const key = secure.find((r) => r.city && r.neighbors.some((n) => atWar(g, id, g.provinces[n].owner)))
    if (key) fortify(key.id, 'fort')
  }
  if (!slots.free) return
  const produce = (kind: Kind, count: number) => {
    const ground = isSoldier(kind)
    const qty = Math.min(count, slots.free, ground ? Infinity : slots.support, affordableBatch(c, kind))
    if (!qty || (stats[kind].duration && c.queue.length >= profile.queue)) return false
    const building = stats[kind].building
    let place = site(building)
    if (!place && building !== 'port' && !fortify(center.id, building)) place = center
    if (!place || act({ type: 'produce', region: place.id, kind, qty }) !== null) return false
    slots.free -= qty
    if (!ground) slots.support -= qty
    return true
  }
  // Reserve at most one available place for a support order before the
  // instant ground batches fill this turn. Never strand a place if it fails.
  if (slots.support && forces.length >= config.capacity) {
    const support = (['fighter', 'bomber', 'destroyer', 'submarine', 'battleship'] as const)[round % 5]
    const reserved = Math.min(maxBatch, slots.free - 1) * stats.infantry.cost
    if (c.money >= reserved + stats[support].cost) produce(support, 1)
  }

  if (!slots.free) return
  // Tanks use half the manpower of infantry. On a cash-rich, manpower-poor
  // turn they actually increase the number of troops we can field.
  const armor = forces.filter((u) => u.kind === 'tank' || u.kind === 'heavy').length
  const guns = forces.filter((u) => u.kind === 'artillery').length
  if (guns * 10 < forces.length && surplus() >= 265) produce('artillery', 1)
  if (!opening && armor * 6 < forces.length && surplus() >= 610 && round % 3 === 0) produce('heavy', 1)
  // Bound work per planning tick even with a large inherited treasury.
  for (let batch = 0; batch < 8 && slots.free; batch++) {
    const tanks = Math.floor(surplus() / (stats.tank.cost - stats.infantry.cost / 2))
    if (tanks > 0 && produce('tank', tanks)) continue
    if (!opening && round % 3 === 1 && surplus() >= 80 && produce('motor', Math.floor(surplus() / 80)))
      continue
    if (produce('infantry', maxBatch)) continue
    if (produce('tank', maxBatch) || produce('artillery', maxBatch)) continue
    break
  }
}

function mobilize(g: Game, id: string, forces: Unit[], act: Action) {
  const own = g.commanders.filter((c) => c.owner === id)
  const reserves = forces.filter((u) => !u.commander)
  const groups = new Map<number, Unit[]>()
  for (const c of own) groups.set(c.id, [])
  for (const u of forces) if (u.commander) groups.get(u.commander)?.push(u)
  // Fill reachable vacancies before forming new groups. Use the same
  // automatic field orders as a player, with at most ten soldiers per group.
  let remaining = reserves.length
  for (const c of own) {
    if (!remaining) break
    const group = groups.get(c.id)!
    if (c.voyage || group.length >= config.capacity || act({ type: 'reinforce', id: c.id })) continue
    const joined = reserves.filter((u) => u.commander === c.id)
    group.push(...joined)
    remaining -= joined.length
  }
  const waiting = new Map<number, Unit[]>()
  for (const u of reserves) {
    if (u.commander) continue
    const list = waiting.get(u.region) ?? []
    list.push(u)
    waiting.set(u.region, list)
  }
  for (const list of waiting.values()) {
    for (let i = 0; i < list.length; i += config.capacity) {
      const group = list.slice(i, i + config.capacity)
      const ids = group.map((u) => u.id)
      if (act({ type: 'balls', ids, members: ids, order: 'defend' })) continue
      const c = g.commanders.at(-1)
      if (!c || c.id !== group[0].commander) continue
      releaseForAI(group)
      own.push(c)
      groups.set(c.id, group)
    }
  }
  return { own, groups }
}

function deploy(g: Game, id: string, intel: Intel, round: number, act: Action) {
  const { peers, forces, enemyPower, strengthByProvince } = intel
  const { own, groups } = mobilize(g, id, forces, act)
  for (const [key, army] of Object.entries(g.countries[id].squadProgress ?? {})) {
    if (army.points)
      act({
        type: 'squadSkill',
        id: +key,
        skill: skills[(round + Number(key)) % skills.length],
        spent: army.level - 1 - army.points,
      })
  }
  const wars = opponents(g, id)
  const threats = [...peers.keys()].filter((x) => !allied(g, id, x))
  const plans = new Set(
    g.justifications.flatMap((j) => (j.from === id ? [j.to] : j.to === id ? [j.from] : [])),
  )
  const urgency = (a: string) =>
    Number(wars.includes(a)) * 1e5 + Number(plans.has(a)) * 1e4 + (enemyPower.get(a) ?? 0)
  threats.sort((a, b) => urgency(b) - urgency(a))
  const profile = profiles[g.difficulty]
  const active = threats.filter((w) => wars.includes(w))
  const preparing = threats.filter((w) => plans.has(w))
  const fronts = active.length ? active : preparing.length ? preparing : threats
  const ready = own.filter((c) => !c.voyage && groups.get(c.id)!.length)
  // Keep the second army on guard even as new formations arrive. Rotate
  // attacking armies across all active borders before doubling up.
  const attacks = Math.max(1, Math.floor(ready.length * profile.support))
  let pushing = 0,
    guarding = 0
  const reservesOnGuard = ready.length > active.length ? ready[1] : undefined
  const capital = nation[id].capital
  const seat = g.provinces[capital]
  const lostCapital = wars.includes(seat.owner)
  const danger =
    seat.attacker ||
    regions[capital].neighbors.some((r) => wars.includes(g.provinces[r].owner) || !!g.provinces[r].attacker)
  const nearest = () =>
    ready.reduce((best, c) => (dist(c, regions[capital]) < dist(best, regions[capital]) ? c : best))
  const defender = ready.length && danger && seat.owner === id ? nearest() : undefined
  // One breakout target per land component, considering only reachable edges.
  const cuts = new Map<number, number | undefined>()
  const breakout = (from: number) => {
    if (cuts.has(from)) return cuts.get(from)
    const component = reachable(g, id, from)
    let best: number | undefined,
      distance = Infinity
    for (const r of component) {
      if (g.provinces[r].owner !== id) continue
      for (const n of regions[r].neighbors) {
        if (!wars.includes(g.provinces[n].owner)) continue
        const value = dist(regions[n], regions[capital]) + (strengthByProvince.get(n) ?? 0) / 10
        if (value < distance) {
          best = n
          distance = value
        }
      }
    }
    for (const r of component) cuts.set(r, best)
    return best
  }
  const overseas = wars.flatMap((w) => [...(intel.coast.get(w) ?? [])])
  let expedition = own.some((c) => c.voyage)
  for (const [index, c] of ready.entries()) {
    if (c.points) act({ type: 'skill', id: c.id, skill: skills[(round + index) % skills.length] })
    const members = groups.get(c.id)!
    if (c === defender) {
      if (c.region === capital && members.every((u) => u.region === capital)) {
        if (c.order !== 'defend') act({ type: 'order', order: 'defend', id: c.id })
        continue
      }
      if (c.order === 'move' && c.target === capital && c.path.length) continue
      if (!act({ type: 'order', order: 'move', region: capital, id: c.id })) continue
    }
    // A lost capital interrupts supply nationwide. Retreating from every
    // border then makes recovery impossible: fight back towards the source.
    if (lostCapital && peers.has(seat.owner)) {
      if (c.order === 'attack' && c.border === seat.owner) continue
      if (!act({ type: 'order', order: 'attack', border: seat.owner, region: capital, id: c.id })) continue
    }
    const isolated = members.filter((u) => u.supplied === false).length > members.length / 2
    const weak = members.filter((u) => u.morale < 30 || u.hp < stats[u.kind].hp * 0.3).length
    if (isolated && active.length && g.provinces[c.region].supplied === false) {
      const cut = breakout(c.region)
      if (cut !== undefined) {
        if (c.order === 'attack' && c.border === g.provinces[cut].owner) continue
        if (!act({ type: 'order', order: 'attack', region: cut, id: c.id })) continue
      }
    }
    if (lostCapital && overseas.length) {
      if (!expedition && members.length >= 3) {
        const target = overseas.reduce((a, b) =>
          dist(regions[a], regions[capital]) <= dist(regions[b], regions[capital]) ? a : b,
        )
        expedition = !act({ type: 'landing', id: c.id, region: target })
      }
      continue
    }
    if (isolated || weak > members.length / 2) {
      // Do not repeatedly merge a column back into the same cut-off city.
      if (g.provinces[c.region].supplied === false && !active.length) continue
      if (c.order !== 'retreat') act({ type: 'order', order: 'retreat', id: c.id })
      continue
    }
    if (c.path.length && c.order === 'retreat') continue
    // Allow a recent landing to establish its beachhead before replanning.
    if (wars.includes(g.provinces[c.region].owner) && c.order === 'attack') continue
    // Keep part of a multi-army force on guard instead of committing every
    // available commander to the first opening.
    const reserveGuard = c === reservesOnGuard || pushing >= Math.max(attacks, active.length)
    const launch = () => {
      if (reserveGuard || expedition || !overseas.length || members.length < 4) return false
      const score = (r: Region) =>
        Math.hypot(c.x - r.x, c.y - r.y) +
        (strengthByProvince.get(r.id) ?? 0) -
        (r.port ? 12 : r.city ? 5 : 0)
      const sites = overseas.map((r) => regions[r]).sort((a, b) => score(a) - score(b))
      expedition = sites.slice(0, 3).some((r) => !act({ type: 'landing', id: c.id, region: r.id }))
      return expedition
    }
    if (!active.length && launch()) continue
    if (!fronts.length) continue
    const guard = !active.length || reserveGuard || members.length < 3
    const border = fronts[(guard ? guarding++ : pushing++) % fronts.length]
    const front = peers.get(border)!
    // Do not recall an entire offensive just because enemy reserves were
    // spotted elsewhere. Look for a lightly defended crossing first.
    const local = members.reduce((sum, u) => sum + strength(u), 0)
    const opening = front.some((r) => (strengthByProvince.get(r) ?? 0) * profile.caution < local)
    const outmatched = intel.power < (enemyPower.get(border) ?? 0) * profile.caution
    const order = guard || (outmatched && !opening) ? 'guard' : 'attack'
    if (c.border === border && c.order === order) continue
    // Favor a weak salient that can be cut off or a road to the capital.
    const value = (r: number) => {
      const tile = regions[r]
      const exits = tile.neighbors.filter((n) => g.provinces[n].owner === border).length
      return (strengthByProvince.get(r) ?? 0) + exits * 12 - (tile.capital ? 100 : tile.city ? 22 : 0)
    }
    let target = front[0],
      best = value(target)
    for (let i = 1; i < front.length; i++) {
      const score = value(front[i])
      if (score < best) {
        best = score
        target = front[i]
      }
    }
    // A colony can share a frontier the home army cannot reach over land.
    if (act({ type: 'order', id: c.id, order, border, region: target }) && active.length) launch()
  }
}

// Stagger countries over the full interval so a busy room never asks every
// general to plan on one tick. The schedule is reproducible from game time.
// Socket.IO detects a dropped connection immediately. Leave the old
// orders running during a short reconnect, before a bot can regroup them.
// The Next transport already grants 15 seconds through its heartbeat.
const handovers = new WeakMap<Game, Map<string, number>>()
export function reserveOrders(g: Game, country: string) {
  let deadlines = handovers.get(g)
  if (!deadlines) handovers.set(g, (deadlines = new Map()))
  deadlines.set(country, g.elapsed + 3)
}

export function aiStep(g: Game, dt: number, dispatch: (g: Game, id: string, cmd: Command) => string | null) {
  const period = profiles[g.difficulty].period
  const nations = countriesFor(g)
  const slot = period / nations.length
  const first = Math.floor((g.elapsed - dt + 1e-7) / slot)
  const last = Math.floor((g.elapsed + 1e-7) / slot)
  for (let turn = first; turn < last; turn++) {
    const index = turn % nations.length
    const id = nations[index].id
    if (g.players[id] || g.countries[id].fallen) continue
    const handover = handovers.get(g)
    if (handover?.has(id)) {
      if (g.elapsed < handover.get(id)!) continue
      handover.delete(id)
    }
    const round = Math.floor(turn / nations.length)
    const act: Action = (cmd) => dispatch(g, id, cmd)
    for (const pending of [...g.settlements])
      if (pending.winner === id && !occupyAfterDefeat(g, pending.loser, id))
        act({ type: 'settle', target: pending.loser, deal: 'annex' })
    const intel = inspect(g, id)
    releaseForAI(intel.forces)
    const beforeProduction = g.units.length
    spend(g, id, intel, round + index, act)
    for (let i = beforeProduction; i < g.units.length; i++) {
      const u = g.units[i]
      if (u.owner === id && isGround(u)) {
        intel.forces.push(u)
        intel.power += strength(u)
      }
    }
    relations(g, id, intel, round + (index % 10), act)
    deploy(g, id, intel, round, act)
    if (g.wars.some((pair) => pair.includes(id))) aiNavy(g, id)
  }
}
