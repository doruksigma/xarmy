import { regions } from './atlas'
import type { Country, Game, Point, Province, Unit } from './contract'
import { emptyBuildings, emptyProvince, hasBuilding } from './province-state'

/** Observations belong to a seat in this campaign. Never store the entire
 * authority, another player's sightings, or a live reference to a unit here. */
type History = { when: Float64Array; strength: Uint16Array; known: Set<number> }
const reports = new WeakMap<Game, Map<string, History>>()
const unknownTech = Object.freeze({
  infantry: 0,
  armor: 0,
  artillery: 0,
  air: 0,
  navy: 0,
  industry: 0,
  supply: 0,
})

function history(g: Game, country: string): History {
  let map = reports.get(g)
  if (!map) {
    map = new Map()
    reports.set(g, map)
  }
  let h = map.get(country)
  if (!h) {
    h = {
      when: new Float64Array(regions.length),
      strength: new Uint16Array(regions.length),
      known: new Set(),
    }
    map.set(country, h)
  }
  return h
}

// Build the non-secret ownership layer once per simultaneous broadcast.
// Never cache it across ticks, as orders can change territorial control.
export function politicalView(g: Game) {
  const owned = new Map<string, number[]>()
  const base = g.provinces.map(({ owner }, id) => {
    if (owner) {
      const ids = owned.get(owner)
      if (ids) ids.push(id)
      else owned.set(owner, [id])
    }
    return emptyProvince(owner, false)
  })
  return { owned, base }
}

export function sight(g: Game, country: string, frame?: ReturnType<typeof politicalView>) {
  const allies = new Set([country])
  for (const [a, b] of g.alliances) {
    if (a === country) allies.add(b)
    if (b === country) allies.add(a)
  }
  const seen = new Uint8Array(regions.length)
  const sonar = new Uint8Array(regions.length)
  const visible: number[] = []
  function reveal(id: number, mask: Uint8Array) {
    if (mask[id] === 2) return
    if (frame && mask === seen && !mask[id]) visible.push(id)
    mask[id] = 2
    for (const next of regions[id].neighbors) {
      if (mask[next]) continue
      mask[next] = 1
      if (frame && mask === seen) visible.push(next)
    }
  }
  if (frame) {
    for (const owner of allies) for (const id of frame.owned.get(owner) ?? []) reveal(id, seen)
  } else {
    for (let r = 0; r < g.provinces.length; r++) if (allies.has(g.provinces[r].owner)) reveal(r, seen)
  }
  for (const u of g.units) {
    if (u.hp <= 0 || !allies.has(u.owner)) continue
    reveal(u.region, seen)
    if (u.kind === 'destroyer') reveal(u.region, sonar)
    if (u.kind === 'fighter' && u.mission) {
      for (const next of regions[u.region].neighbors) reveal(next, seen)
    }
  }
  function canSee(u: Unit) {
    return (
      u.hp > 0 &&
      (allies.has(u.owner) ||
        Boolean(seen[u.region] && (u.kind !== 'submarine' || sonar[u.region] || u.cooldown > 0)))
    )
  }
  return { allies, seen, canSee, visible }
}

function publicNation(c: Country, ally: boolean, finished: boolean): Country {
  return {
    money: 0,
    people: 0,
    oil: 0,
    income: 0,
    tech: ally ? c.tech : unknownTech,
    // Produced - lost would reconstruct a hidden army from its initial roster.
    stats: finished ? c.stats : { wins: c.stats.wins, captured: c.stats.captured, lost: 0, produced: 0 },
    queue: [],
    fallen: c.fallen,
    master: c.master,
    surrender: c.surrender,
  }
}

// Shots are cosmetic. Never leak the source of a shot from beyond sight by
// copying the authority's effect list. Account for sub-tick unit movement.
function key(p: Point) {
  return Math.round(p.y * 2) * 1024 + Math.round(p.x * 2)
}

/** Read-only wire projection. Ownership and treaty status are public. Never
 * send another country's treasury, build queue or undiscovered orders. */
export function visionFor(g: Game, country: string, frame = politicalView(g)): Game {
  const { seen, allies, canSee, visible } = sight(g, country, frame)
  const memory = history(g, country)
  const countries: Game['countries'] = {}
  for (const [id, c] of Object.entries(g.countries))
    countries[id] = id === country ? c : publicNation(c, allies.has(id), !!g.winners)
  const units: Unit[] = []
  const counts = new Uint16Array(regions.length)
  const endpoints = g.shots.length ? new Set<number>() : undefined
  for (const u of g.units) {
    if (!canSee(u)) continue
    endpoints?.add(key(u))
    if (allies.has(u.owner)) units.push(u)
    else {
      counts[u.region]++
      units.push({
        id: u.id,
        stack: u.stack,
        separate: u.separate,
        owner: u.owner,
        kind: u.kind,
        region: u.region,
        x: u.x,
        y: u.y,
        hp: Math.ceil(u.hp / 10) * 10,
        morale: Math.round(u.morale / 10) * 10,
        path: [],
        cooldown: u.cooldown > 0 ? 1 : 0,
        embarked: u.embarked,
        mission: u.mission ? 'airborne' : undefined,
      })
    }
  }
  const provinces = frame.base.slice()
  for (const i of visible) {
    const p = g.provinces[i]
    endpoints?.add(key(regions[i]))
    const n = counts[i]
    const estimate = n < 4 ? n : Math.round(n / 3) * 3
    if (estimate) memory.known.add(i)
    else if (memory.strength[i]) memory.known.delete(i)
    memory.strength[i] = estimate
    memory.when[i] = g.elapsed
    const supplied = allies.has(p.owner) ? p.supplied : undefined
    // Reuse the common read-only views. Mutable facilities and ongoing
    // battles stay distinct so a reference can never hide an update.
    provinces[i] =
      !estimate && p.capture === undefined && !p.attacker && !hasBuilding(p)
        ? emptyProvince(p.owner, true, supplied)
        : { ...p, visible: true, estimated: estimate || undefined, supplied }
  }
  for (const i of memory.known) {
    if (seen[i]) continue
    provinces[i] = {
      owner: g.provinces[i].owner,
      build: emptyBuildings,
      visible: false,
      estimated: memory.strength[i],
      observed: memory.when[i],
    }
  }
  const commanders = g.commanders.filter((c) => allies.has(c.owner))
  return {
    ...g,
    consentRoll: undefined,
    chronicle: g.chronicle && {
      ...g.chronicle,
      seed: undefined,
      pending: g.chronicle.pending.filter((p) => p.country === country),
      waiting: [],
    },
    history: g.history && {
      results: g.history.results,
      pending: g.history.pending?.country === country ? g.history.pending : undefined,
    },
    countries,
    units,
    commanders,
    provinces,
    offers: g.offers.filter((o) => o.to === country || o.from === country),
    events: g.events.filter((e) => !e.to || e.to === country),
    shots: g.shots.filter((s) => endpoints?.has(key(s.from)) && endpoints.has(key(s.to))),
  }
}
