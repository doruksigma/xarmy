import { timeline } from './calendar'
import { nation, countriesFor, regions, regionWeight } from './atlas'
import { aiProfiles as profiles, config, stats } from './balance'
import { land, skills, techs } from './contract'
import type { Building, Command, Game, Kind, Region, Unit } from './contract'
import { allied, atWar, opponents } from './diplomacy'
import { aiNavy } from './navy'
import { sight } from './vision'
import { releaseForAI } from './garrison'
import { reachable } from './ground-routes'

type Action = (cmd: Command) => string | null
const isGround = (u: Unit) => !u.embarked && (land as readonly Kind[]).includes(u.kind)
const strength = (u: Unit) => ((stats[u.kind].attack * u.hp) / stats[u.kind].hp) * (0.3 + 0.007 * u.morale)
const pairwise = (pairs: Game['pacts'], a: string, b: string) =>
  pairs.some((pair) => pair.includes(a) && pair.includes(b))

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

function inspect(g: Game, id: string) {
  const { canSee } = sight(g, id)
  const peers = new Map<string, number[]>(),
    home: Region[] = []
  const enemyPower = new Map<string, number>(),
    strengthByProvince = new Map<number, number>()
  const own: Unit[] = []
  for (const u of g.units) {
    if (u.owner === id) own.push(u)
    else if (canSee(u) && !allied(g, id, u.owner)) {
      const value = strength(u)
      strengthByProvince.set(u.region, (strengthByProvince.get(u.region) ?? 0) + value)
      enemyPower.set(u.owner, (enemyPower.get(u.owner) ?? 0) + value)
    }
  }
  for (const r of regions)
    if (g.provinces[r.id].owner === id) {
      home.push(r)
      for (const next of r.neighbors) {
        const foreign = g.provinces[next].owner
        if (!foreign || foreign === id || g.countries[foreign].fallen) continue
        let line = peers.get(foreign)
        if (!line) {
          line = []
          peers.set(foreign, line)
        }
        if (!line.includes(next)) line.push(next)
      }
    }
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
  const forces = own.filter(isGround)
  const power = forces.reduce((sum, u) => sum + strength(u), 0)
  return { own, home, forces, peers, coast, enemyPower, strengthByProvince, power }
}
type Intel = ReturnType<typeof inspect>

function relations(g: Game, id: string, intel: Intel, round: number, act: Action) {
  const { peers, enemyPower, power } = intel
  const wars = opponents(g, id)
  for (const offer of [...g.offers])
    if (offer.to === id) {
      const { from, treaty } = offer
      const joint = opponents(g, from).some((country) => wars.includes(country))
      const threat = enemyPower.get(from) ?? 0
      const accept =
        treaty === 'nap' ||
        (treaty === 'alliance' &&
          (joint || (peers.has(from) && !g.alliances.some((pair) => pair.includes(id))))) ||
        (treaty === 'access' && (joint || allied(g, from, id) || threat < power * 0.35)) ||
        (treaty === 'peace' && (wars.length > 1 || threat > power * 0.55 || !!g.countries[id].surrender)) ||
        (treaty === 'demand' &&
          offer.region !== undefined &&
          threat > power * 2 &&
          !regions[offer.region].city)
      act({ type: 'respond', id: offer.id, accept })
    }
  if (wars.length) {
    if (round % 4 === 0) {
      const strongest = wars.slice().sort((a, b) => (enemyPower.get(b) ?? 0) - (enemyPower.get(a) ?? 0))[0]
      if (power < (enemyPower.get(strongest) ?? 0) * 0.65 || g.countries[id].surrender)
        act({ type: 'diplomacy', target: strongest, action: 'peace' })
    }
    return
  }
  const profile = profiles[g.difficulty]
  const plan = g.justifications.find((x) => x.from === id && (peers.has(x.to) || intel.coast.has(x.to)))
  const seekAlly = !plan && round % 12 === 2 && !g.alliances.some((pair) => pair.includes(id))
  const mobilize = plan ? plan.ready <= g.elapsed : round % 10 === profile.mobilize
  // A single shared planning window keeps otherwise independent national
  // clocks from starting dozens of wars together. Recheck it at declaration
  // too, including for simultaneous justifications inherited from old saves.
  const allowed =
    mobilize &&
    g.elapsed >= Math.max(profile.grace, g.aiNextExpansion ?? 0) &&
    g.wars.length < profile.wars &&
    !g.countries[id].master &&
    !g.countries[id].surrender &&
    intel.forces.length >= 6 &&
    !g.justifications.some((j) => j.to === id) &&
    // Give the initiator its first turn after readiness. Abandoned plans
    // from disconnected players or an obsolete frontier cannot freeze play.
    (plan || !g.justifications.some((j) => !g.players[j.from] && g.elapsed <= j.ready + profile.period))
  if (!seekAlly && !allowed) return
  // Let the Austrian and Czech questions reach the negotiating table.
  // Existing plans, player diplomacy and defensive responses still stand.
  const scheduled =
    g.history && !g.tutorial && !plan
      ? timeline.slice(g.history.results.length).filter((e) => e.at >= g.elapsed || !!g.history?.pending)
      : []
  const candidates = [...new Set([...peers.keys(), ...intel.coast.keys()])].filter(
    (x) =>
      !allied(g, id, x) &&
      !pairwise(g.pacts, id, x) &&
      !scheduled.some(
        (e) =>
          (e.from === id && e.to === x) ||
          (e.to === id && e.from === x) ||
          ((e.kind === 'annex' || e.kind === 'prague') && (e.to === x || e.to === id || e.from === x)) ||
          (e.kind === 'war' && e.at - g.elapsed < 300 && (e.to === x || e.to === id)),
      ),
  )
  // Fog of war hides reserves. Budget for a modest garrison instead of
  // treating every unseen capital as completely undefended.
  const score = (x: string) =>
    Math.max(enemyPower.get(x) ?? 0, stats.infantry.attack * 8) + (peers.has(x) ? 0 : 55)
  candidates.sort((a, b) => score(a) - score(b))
  if (seekAlly && candidates.length > 1) {
    act({ type: 'diplomacy', target: candidates.at(-1)!, action: 'alliance' })
    return
  }
  if (!allowed) return
  const target = candidates.find(
    (x) =>
      (!plan || plan.to === x) &&
      g.countries[x].master !== id &&
      !opponents(g, x).length &&
      !g.justifications.some((j) => j.from !== id && (j.to === x || j.from === x)) &&
      power > score(x) * profile.caution,
  )
  if (!target) return
  if (act({ type: 'diplomacy', target, action: plan ? 'war' : 'justify' }) === null) {
    if (plan) g.aiNextExpansion = g.elapsed + profile.cooldown
  }
}

function spend(g: Game, id: string, intel: Intel, round: number, act: Action) {
  const c = g.countries[id]
  const profile = profiles[g.difficulty]
  const { home, own, forces } = intel
  const secure = home.filter((r) => !g.provinces[r.id].attacker)
  const center = secure.find((r) => r.capital && r.home === id) ?? secure.find((r) => r.city) ?? secure[0]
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
  if (!site('factory') || (round % 8 === 1 && c.money > 850)) {
    fortify(
      secure.find((r) => connected(r) && r.city && !g.provinces[r.id].build.factory)?.id ?? center.id,
      'factory',
    )
  }
  if (!c.research && c.money > 550 && round % profile.researchEvery === 0) {
    const tech = [...techs].sort((a, b) => c.tech[a] - c.tech[b])[0]
    if (c.tech[tech] < profile.researchMax) act({ type: 'research', tech })
  }
  if (intel.peers.size && round % 8 === 5 && c.money > 800) {
    const key = secure.find((r) => r.city && r.neighbors.some((n) => atWar(g, id, g.provinces[n].owner)))
    if (key) fortify(key.id, 'fort')
  }
  // This strategic target limits peacetime overproduction. It is not a
  // server-imposed army cap, and the AI pays all costs in full.
  // Splitting an existing province into smaller sectors must not give the
  // AI an incentive to recruit five times the previous force.
  const territory = home.reduce((area, r) => area + regionWeight[r.id], 0)
  const target = Math.min(
    profile.armyMax,
    profile.armyBase +
      Math.ceil(Math.sqrt(territory) * profile.armySize - 1e-8) +
      opponents(g, id).length * profile.warReserve,
  )
  const queued = c.queue.reduce((sum, job) => sum + job.qty, 0)
  if (own.length + queued >= target) return
  const produce = (kind: Kind) => {
    if (stats[kind].duration && c.queue.length >= profile.queue) return false
    const building = stats[kind].building
    const place = site(building)
    if (!place) {
      if (building !== 'port') fortify(center.id, building)
      return false
    }
    return act({ type: 'produce', region: place.id, kind, qty: 1 }) === null
  }
  const rotation: Kind[] = [
    'infantry',
    'tank',
    'motor',
    'artillery',
    'fighter',
    'heavy',
    'infantry',
    'bomber',
    'submarine',
    'destroyer',
  ]
  const choice = forces.length < 5 ? 'infantry' : rotation[round % rotation.length]
  if (!produce(choice) && choice !== 'infantry') produce('infantry')
}

function deploy(g: Game, id: string, intel: Intel, round: number, act: Action) {
  const { peers, forces, enemyPower, strengthByProvince, home } = intel
  const own = g.commanders.filter((c) => c.owner === id)
  const reserve = forces.filter((u) => !u.commander)
  if (!own.length || (reserve.length >= 4 && forces.length > config.capacity * own.length)) {
    const location = reserve.find((u) => g.provinces[u.region].owner === id)?.region ?? home[0]?.id
    if (location !== undefined && !act({ type: 'create', name: own.length + 1 + '. Ordu', region: location }))
      own.push(g.commanders.at(-1)!)
  }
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
  const urgency = (a: string) =>
    Number(wars.includes(a)) * 1e5 +
    Number(g.justifications.some((j) => (j.to === a && j.from === id) || (j.to === id && j.from === a))) *
      1e4 +
    (enemyPower.get(a) ?? 0)
  threats.sort((a, b) => urgency(b) - urgency(a))
  const profile = profiles[g.difficulty]
  const active = wars.filter((w) => peers.has(w))
  const overseas = wars.flatMap((w) => [...(intel.coast.get(w) ?? [])])
  let expedition = own.some((c) => c.voyage)
  for (const [index, c] of own.entries()) {
    if (c.voyage) continue
    if (c.points) act({ type: 'skill', id: c.id, skill: skills[(round + index) % skills.length] })
    const members = forces.filter((u) => u.commander === c.id)
    if (
      members.length < config.capacity &&
      reserve.length &&
      (members.length < 6 || forces.length > own.length * 8 || active.length)
    )
      act({ type: 'reinforce', id: c.id })
    if (!members.length) continue
    const weak = members.filter(
      (u) => u.supplied === false || u.morale < 30 || u.hp < stats[u.kind].hp * 0.3,
    ).length
    if (weak > members.length / 2) {
      if (c.order !== 'retreat') act({ type: 'order', order: 'retreat', id: c.id })
      continue
    }
    if (c.path.length && c.order === 'retreat') continue
    const capital = nation[id].capital
    const underAttack = !!g.provinces[capital].attacker
    if (index === 0 && underAttack && g.provinces[capital].owner === id) {
      if (c.region !== capital) act({ type: 'order', order: 'move', region: capital, id: c.id })
      else act({ type: 'order', order: 'defend', id: c.id })
      continue
    }
    // Allow a recent landing to establish its beachhead before replanning.
    if (wars.includes(g.provinces[c.region].owner) && c.order === 'attack') continue
    // Keep part of a multi-army force on guard instead of committing every
    // available commander to the first opening.
    const reserveGuard = index >= Math.max(1, Math.floor(own.length * profile.support))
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
    if (!threats.length) continue
    const border = active.length ? active[index % active.length] : threats[index % threats.length]
    const defensive =
      !active.length ||
      reserveGuard ||
      members.length < 3 ||
      intel.power < (enemyPower.get(border) ?? 0) * profile.caution
    const order = defensive ? 'guard' : 'attack'
    if (c.border === border && c.order === order) continue
    const front = peers.get(border)!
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
export function aiStep(g: Game, dt: number, dispatch: (g: Game, id: string, cmd: Command) => string | null) {
  const period = profiles[g.difficulty].period
  const nations=countriesFor(g)
  const slot = period / nations.length
  const first = Math.floor((g.elapsed - dt + 1e-7) / slot)
  const last = Math.floor((g.elapsed + 1e-7) / slot)
  for (let turn = first; turn < last; turn++) {
    const index = turn % nations.length
    const id = nations[index].id
    if (g.players[id] || g.countries[id].fallen) continue
    const round = Math.floor(turn / nations.length)
    const act: Action = (cmd) => dispatch(g, id, cmd)
    for (const pending of [...g.settlements])
      if (pending.winner === id) act({ type: 'settle', target: pending.loser, deal: 'annex' })
    const intel = inspect(g, id)
    releaseForAI(intel.forces)
    relations(g, id, intel, round + (index % 10), act)
    spend(g, id, intel, round + index, act)
    deploy(g, id, intel, round, act)
    if (g.wars.some((pair) => pair.includes(id))) aiNavy(g, id)
  }
}
