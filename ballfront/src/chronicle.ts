import { schedule } from './schedule'
export { schedule } from './schedule'
import type { Chapter, Decision, Reason, Result } from './chronicle-types'
import type { Command, Game } from './contract'
import { nation, nations, regions, world } from './atlas'
import { allied, atWar, blocked, beginWar, notify, opponents, peace } from './diplomacy'
import { armyAction } from './army'
import { available, creates, implementLand, locus } from './chronicle-land'
import { sight } from './vision'

// Date order is stable even for simultaneous declarations. Only evaluate the
// unconsumed suffix. A pending vote blocks its dependants, never another front.
const events = new Map(schedule.map((e) => [e.id, e]))
const key = (a: string, b: string) => [a, b].sort().join('/')
const alive = (g: Game, id: string) => Object.hasOwn(g.countries, id) && !g.countries[id].fallen
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))
const accepted = (g: Game, id: string) => g.chronicle!.outcomes[id]?.result === 'accepted'
const pactEnds = new Set(['barbarossa', 'ussr-japan'])
const localOperations = new Set([
  'rhineland',
  'khalkhin-gol',
  'koh-chang',
  'pearl',
  'levant',
  'madagascar',
  'torch',
])
const departures = new Set([
  'romania-leaves',
  'yugoslavia-coup',
  'cassibile',
  'italy-switch',
  'bulgaria-switch',
  'romania-switch',
])
export function beginChronicle(g: Game) {
  g.chronicle = {
    cursor: 0,
    tension: 0,
    seed: Math.floor(Math.random() * 0x7fffffff),
    titles: {},
    relations: {},
    pending: [],
    waiting: [],
    outcomes: {},
  }
  if (world) {
    for (const n of nations)
      if (n.subjectOf && alive(g, n.subjectOf)) {
        g.countries[n.id].master = n.subjectOf
        g.alliances.push([n.id, n.subjectOf])
      }
    // The second Italo-Ethiopian war began in October 1935. Addis Ababa is
    // not ceded by the calendar on 9 May if Ethiopia is still holding it.
    beginWar(g, 'italy', 'ethiopia')
  }
}
// Upgrade old Europe saves without replaying any expired decision, forcing a
// treaty, or renumbering live proposal IDs. A pending old question can still
// be answered using the old dispatcher until the next checkpoint.
export function upgradeDiary(g: Game) {
  if (g.chronicle || g.history?.pending || g.thrace || g.tutorial || g.operation || g.scenario || world)
    return false
  const legacy = g.history?.results ?? []
  const map: Record<string, number> = {
    anschluss: 0,
    munich: 1,
    sudeten: 1,
    vienna1: 2,
    prague: 3,
    poland: 4,
    benelux: 5,
    vienna2: 8,
    barbarossa: 9,
  }
  beginChronicle(g)
  const h = g.chronicle!
  for (const e of schedule) {
    const result = legacy[map[e.id]]
    if (e.at > g.elapsed) break
    h.cursor++
    h.outcomes[e.id] = {
      result: result ?? 'skipped',
      at: e.at,
      land: 0,
      votes: [],
      tension: 0,
      reason:
        result === 'accepted'
          ? 'approved'
          : result === 'declined'
            ? 'refused'
            : result === 'skipped'
              ? 'condition'
              : 'legacy',
    }
  }
  delete g.history
  delete g.consentRoll
  return true
}
function historicalPact(g: Game, e: Chapter, target: string) {
  return (
    pactEnds.has(e.id) &&
    g.chronicle!.historicPacts?.includes(key(e.from, target)) &&
    !allied(g, e.from, target)
  )
}
function targets(g: Game, e: Chapter) {
  return [e.to, ...e.others].filter(
    (id) => alive(g, id) && !atWar(g, e.from, id) && (!blocked(g, e.from, id) || historicalPact(g, e, id)),
  )
}
function check(g: Game, e: Chapter): Reason | undefined {
  const { from: a, to: b, id, kind } = e
  const state = g.chronicle!
  if (e.requires.some((r) => !accepted(g, r))) return 'condition'
  if (kind === 'surrender' && e.zone !== 'local') {
    const d = state.defeats?.[a]
    if (!d || !g.countries[a]?.fallen || ![b, ...e.others].includes(d.winner)) return 'battle'
    return
  }
  if (!alive(g, b) || (!creates(e) && !alive(g, a))) return 'absent'
  if (creates(e) && alive(g, a)) return 'condition'
  if (kind !== 'war' && e.others.some((x) => !alive(g, x))) return 'absent'
  if (e.victor || kind === 'surrender') {
    if (!atWar(g, a, b) || g.provinces[locus(e).id].owner !== (e.victor ?? b)) return 'battle'
    return
  }
  if (kind === 'operation') {
    if (id === 'rhineland' && g.provinces[locus(e).id].owner !== a) return 'control'
    if (!atWar(g, a, b) && !localOperations.has(id)) return 'battle'
    if (!atWar(g, a, b) && blocked(g, a, b) && id !== 'rhineland') return 'treaty'
  }
  if (kind === 'war') {
    if (!targets(g, e).length && !(id === 'usa-war' && atWar(g, a, b) && accepted(g, 'pearl')))
      return 'treaty'
    if (
      id === 'barbarossa' &&
      !regions.some(
        (r) => g.provinces[r.id].owner === a && r.neighbors.some((j) => g.provinces[j].owner === b),
      )
    )
      return 'control'
  }
  if (
    kind === 'switch' &&
    (atWar(g, a, b) || g.countries[a].master === b || g.pacts.some((p) => p.includes(a) && p.includes(b)))
  )
    return 'treaty'
  if (kind === 'leave' && !allied(g, a, b)) return 'treaty'
  if (kind === 'alliance' || kind === 'pact') {
    for (const [i, x] of e.countries.entries())
      for (const y of e.countries.slice(i + 1)) if (atWar(g, x, y) && id !== 'siam-japan') return 'treaty'
  }
  if (kind === 'peace' && !atWar(g, a, b)) return 'treaty'
  if (id === 'france-armistice' && g.provinces[nation.france.capital].owner !== a) return 'battle'
  if (
    id === 'ethiopia' &&
    (!g.countries.ethiopia.surrender || g.provinces[nation.ethiopia.capital].owner !== a)
  )
    return 'battle'
  if (id === 'korea' && !(g.countries.japan.surrender || accepted(g, 'japan-announced'))) return 'battle'
  if (id === 'japan-announced' && !g.countries.japan.surrender) return 'battle'
  if (['hiroshima', 'nagasaki'].includes(id) && (!atWar(g, a, b) || g.provinces[locus(e).id].owner !== b))
    return 'battle'
  if (id === 'indochina-coup' && atWar(g, a, b)) return 'treaty'
  if (id === 'guernica' && !atWar(g, a, b)) return 'battle'
  if (id === 'appeal' && !atWar(g, 'france', 'germany')) return 'battle'
  if (id === 'ghetto' && g.provinces[locus(e).id].owner !== 'germany') return 'control'
  if (id === 'auschwitz' && (!atWar(g, a, b) || g.provinces[locus(e).id].owner !== a)) return 'battle'
  if (
    id === 'elbe' &&
    (!atWar(g, a, 'germany') ||
      !atWar(g, b, 'germany') ||
      !regions.some(
        (r) =>
          r.home === 'germany' &&
          g.provinces[r.id].owner === a &&
          r.neighbors.some((i) => g.provinces[i].owner === b),
      ))
  )
    return 'battle'
  if (
    id === 'indochina-coup' &&
    !Object.entries(state.titles).some(([i, t]) => t === b && g.provinces[+i].owner === a)
  )
    return 'control'
  if (['nuremberg', 'control-council-law'].includes(id) && !g.countries.germany.fallen) return 'battle'
  if (
    kind === 'conference' &&
    e.countries.some((x, i) => e.countries.slice(i + 1).some((y) => atWar(g, x, y)))
  )
    return 'treaty'
  if (e.effects.territory || id === 'moscow-peace') {
    if (
      !creates(e) &&
      atWar(g, a, b) &&
      !['moscow-peace', 'ethiopia', 'poland-partition', 'korea', 'siam-border'].includes(id)
    )
      return 'treaty'
    const cells = available(g, e)
    if (!cells.length || (creates(e) && !cells.includes(nation[a].capital))) return 'control'
    if (kind === 'annex') {
      if (
        g.provinces.some(
          (p, i) => (p.owner === b || state.titles[i] === b) && (p.attacker || ![a, b].includes(p.owner)),
        )
      )
        return 'control'
      if (g.provinces[nation[b].capital].owner !== b && state.titles[nation[b].capital] !== b)
        return 'control'
    }
  }
}
function participants(e: Chapter) {
  if (e.choice === 'report') return []
  if (creates(e)) return e.kind === 'puppet' ? [...new Set(['germany', e.to])] : [e.to]
  if (e.id === 'poland-partition') return ['germany', 'ussr']
  if (e.id === 'korea') return ['ussr', 'usa']
  if (e.kind === 'alliance' || e.kind === 'pact' || e.kind === 'conference') return e.countries
  return e.choice === 'agreement' ? [e.from, e.to] : [e.from]
}
// A country's military assessment uses the same line of sight as field AI.
// Deterministic votes make a reload or an optimistic server retry harmless.
export function willingness(g: Game, e: Chapter, id: string) {
  const other = id === e.from ? e.to : e.from,
    h = g.chronicle!
  const view = sight(g, id)
  let force = 0,
    threat = 0
  for (const u of g.units) {
    if (u.owner === id) force += u.hp
    if (u.owner === other && view.canSee(u)) threat += u.hp
  }
  const balance = clamp((force - threat) / (400 + force + threat), -1, 1)
  const fronts = opponents(g, id).length
  const ties = (h.relations[key(id, other)] ?? 0) / 100
  const defensive = !!g.countries[id].surrender || !!g.provinces[nation[id].capital].attacker
  // A historical inclination is tempered by the actual cost of a concession,
  // allied pressure, supply losses, and how many wars are already open.
  const c = g.countries[id]
  const stranded = g.units.filter((u) => u.owner === id && u.supplied === false).length
  let score = 94
  if (e.effects.war || e.kind === 'operation')
    score += balance * 9 - fronts * 5 - ties * 15 - (defensive ? 35 : 0) - Math.min(15, stranded)
  if (e.effects.territory) {
    const count = available(g, e).length
    if (id === e.to) {
      const fraction = count / Math.max(1, g.provinces.filter((p) => p.owner === id).length)
      score += (defensive ? 10 : -Math.min(18, fraction * 17)) - balance * 4
    } else score += Math.min(5, count / 2)
  }
  if (e.kind === 'peace') score += fronts * 5 + (defensive ? 18 : 0) - balance * 14
  if (['pact', 'alliance', 'conference'].includes(e.kind))
    score += ties * 18 + fronts * 3 + (allied(g, id, other) ? 8 : 0)
  if (e.kind === 'leave' || e.kind === 'switch') score += defensive ? 10 : -ties * 10
  if (e.id === 'anschluss' && id === 'austria') score = 90 - (c.surrender ? 30 : 0)
  return Math.round(clamp(score, 5, 99))
}
function roll(g: Game, event: string, country: string) {
  let v = g.chronicle!.seed ?? 0
  for (const c of event + '/' + country) v = Math.imul(v ^ c.charCodeAt(0), 16777619)
  v = Math.imul(v ^ (v >>> 16), 0x45d9f3b)
  return ((v ^ (v >>> 16)) >>> 0) % 100
}
function breakAlliance(g: Game, a: string, b: string) {
  g.alliances = g.alliances.filter((p) => !p.includes(a) || !p.includes(b))
  g.access = g.access.filter((p) => !p.includes(a) || !p.includes(b))
}
function mobilise(g: Game, e: Chapter, target: string) {
  const r = locus(e)
  const units = g.units.filter((u) => u.owner === e.from && !u.embarked)
  const d = (p: { x: number; y: number }) => Math.hypot(p.x - r.x, p.y - r.y)
  // No spawned assault forces or overwritten human orders.
  for (const u of units.filter((u) => d(u) < (world ? 9 : 16))) u.morale = Math.min(100, u.morale + 6)
  if (g.players[e.from] || (e.id === 'rhineland' && opponents(g, e.from).length > 0)) return
  const c = g.commanders.filter((c) => c.owner === e.from && !c.voyage).sort((a, b) => d(a) - d(b))[0]
  if (!c) return
  if (e.id === 'rhineland') armyAction(g, e.from, { type: 'order', order: 'move', region: r.id, id: c.id })
  else if (atWar(g, e.from, target))
    armyAction(g, e.from, { type: 'order', order: 'attack', border: target, id: c.id })
}
function apply(g: Game, e: Chapter) {
  const h = g.chronicle!,
    { from: a, to: b, id, kind } = e
  const affected = e.effects.territory || id === 'moscow-peace' ? implementLand(g, e) : 0
  if (departures.has(id) || kind === 'leave') {
    for (const ally of [kind === 'peace' ? 'germany' : b, 'italy', 'japan'])
      if (a !== ally) breakAlliance(g, a, ally)
  }
  if (id === 'indochina-coup') {
    const former = g.countries[b].master
    if (former) breakAlliance(g, b, former)
    g.countries[b].master = a
    if (!allied(g, a, b)) g.alliances.push([a, b])
  }
  if (kind === 'switch') {
    for (const side of ['uk', 'ussr', 'usa']) if (alive(g, side) && atWar(g, a, side)) peace(g, a, side)
    beginWar(g, a, b)
  }
  if (kind === 'peace' || id === 'siam-border') peace(g, a, b)
  if (id === 'cassibile')
    for (const ally of ['usa', 'france', 'canada', 'australia', 'newzealand', 'southafrica'])
      if (atWar(g, a, ally)) peace(g, a, ally)
  if (kind === 'war') {
    for (const x of targets(g, e)) {
      if (historicalPact(g, e, x)) {
        g.pacts = g.pacts.filter((p) => !p.includes(a) || !p.includes(x))
        h.historicPacts = h.historicPacts?.filter((k) => k !== key(a, x))
      }
      beginWar(g, a, x)
    }
  }
  if (['pearl', 'koh-chang', 'levant', 'madagascar', 'torch'].includes(id) && !atWar(g, a, b))
    beginWar(g, a, b)
  if (kind === 'alliance' || kind === 'pact') {
    for (const [i, x] of e.countries.entries())
      for (const y of e.countries.slice(i + 1)) {
        if (id === 'siam-japan' && atWar(g, x, y)) peace(g, x, y)
        if (kind === 'alliance' && !allied(g, x, y)) g.alliances.push([x, y])
        if (kind === 'pact' && !id.startsWith('anti-') && !blocked(g, x, y)) {
          g.pacts.push([x, y])
          ;(h.historicPacts ??= []).push(key(x, y))
        }
        g.justifications = g.justifications.filter((p) => key(p.from, p.to) !== key(x, y))
      }
  }
  if (e.effects.military) mobilise(g, e, b)
  if (kind === 'conference' || kind === 'alliance' || kind === 'pact') {
    for (const [i, x] of e.countries.entries())
      for (const y of e.countries.slice(i + 1)) {
        const pair = key(x, y)
        if (pair !== key(a, b))
          h.relations[pair] = clamp((h.relations[pair] ?? 0) + e.effects.relationship, -100, 100)
      }
  }
  if (kind === 'government' && id !== 'vichy') {
    ;(h.administrations ??= {})[a] = id
    if (id === 'bulgaria-coup' && atWar(g, a, b)) peace(g, a, b)
  }
  const k = key(a, b)
  if (e.effects.relationship)
    h.relations[k] = clamp((h.relations[k] ?? 0) + e.effects.relationship, -100, 100)
  return affected
}
function resolve(g: Game, e: Chapter, result: Result, reason: Reason, votes: Decision[]) {
  const h = g.chronicle!
  const before = h.tension,
    pair = key(e.from, e.to),
    initial = h.relations[pair] ?? 0
  let land = 0
  if (result === 'accepted') {
    land = apply(g, e)
    h.tension = clamp(before + e.effects.tension, 0, 100)
    notify(g, e.tr, e.en)
  }
  if (result === 'declined' && e.from !== e.to) {
    const k = key(e.from, e.to)
    h.relations[k] = Math.max(-100, (h.relations[k] ?? 0) - 4)
  }
  h.outcomes[e.id] = {
    result,
    reason,
    votes,
    land,
    relation: (h.relations[pair] ?? 0) - initial,
    at: g.elapsed,
    tension: h.tension - before,
  }
}
function consider(g: Game, e: Chapter, votes: Decision[] = []) {
  const h = g.chronicle!
  const why = check(g, e)
  if (why) return resolve(g, e, 'skipped', why, votes)
  if (e.id === 'usa-war' && atWar(g, e.from, e.to) && accepted(g, 'pearl'))
    return resolve(g, e, 'accepted', 'reported', votes)
  for (const country of participants(e).slice(votes.length)) {
    if (g.players[country]) {
      h.pending.push({ event: e.id, id: g.nextId++, country, until: g.elapsed + 45, votes })
      return
    }
    const score = willingness(g, e, country)
    const accept = roll(g, e.id, country) < score
    votes.push({ country, accept, human: false, score })
    if (!accept) return resolve(g, e, 'declined', 'refused', votes)
  }
  resolve(g, e, 'accepted', e.choice === 'report' ? 'reported' : 'approved', votes)
}
function wake(g: Game) {
  const h = g.chronicle!
  const waiting = h.waiting
  h.waiting = []
  for (const id of waiting) {
    const e = events.get(id)!
    if (e.requires.some((dep) => !h.outcomes[dep])) h.waiting.push(id)
    else consider(g, e)
  }
}
export function decideChronicle(g: Game, country: string, cmd: Extract<Command, { type: 'history' }>) {
  const h = g.chronicle!
  const p = h.pending.find((p) => p.id === cmd.id && p.country === country)
  if (!p || g.elapsed >= p.until || typeof cmd.accept !== 'boolean') return 'Geçersiz emir'
  const e = events.get(p.event)!
  h.pending = h.pending.filter((x) => x !== p)
  const votes = [...p.votes, { country, accept: cmd.accept, human: true }]
  if (cmd.accept) consider(g, e, votes)
  else resolve(g, e, 'declined', 'refused', votes)
  wake(g)
  return null
}
export function stepChronicle(g: Game) {
  const h = g.chronicle!
  let changed = false
  for (const p of h.pending.slice()) {
    if (p.until > g.elapsed && alive(g, p.country)) continue
    const e = events.get(p.event)!
    h.pending = h.pending.filter((x) => x !== p)
    resolve(
      g,
      e,
      p.until <= g.elapsed ? 'declined' : 'skipped',
      p.until <= g.elapsed ? 'timeout' : 'absent',
      p.votes,
    )
    changed = true
  }
  if (changed) wake(g)
  while (h.cursor < schedule.length && schedule[h.cursor].at <= g.elapsed + 1e-7) {
    const e = schedule[h.cursor++]
    if (h.outcomes[e.id] || h.pending.some((p) => p.event === e.id) || h.waiting.includes(e.id)) continue
    if (e.requires.some((dep) => !h.outcomes[dep])) h.waiting.push(e.id)
    else consider(g, e)
  }
}
export function validChronicle(g: Game) {
  const h = g.chronicle!
  if (
    !Number.isSafeInteger(h.cursor) ||
    h.cursor < 0 ||
    h.cursor > schedule.length ||
    !Number.isFinite(h.tension) ||
    h.tension < 0 ||
    h.tension > 100 ||
    !Number.isSafeInteger(h.seed) ||
    !h.titles ||
    !h.outcomes ||
    !h.relations ||
    !Array.isArray(h.waiting) ||
    !Array.isArray(h.pending)
  )
    return false
  const ids = new Set([...Object.keys(h.outcomes), ...h.waiting, ...h.pending.map((p) => p.event)])
  return (
    ids.size === h.cursor &&
    schedule.slice(0, h.cursor).every((e) => ids.has(e.id)) &&
    Object.entries(h.titles).every(([k, v]) => regions[+k]?.home && nation[v]) &&
    Object.values(h.outcomes).every(
      (o) =>
        Number.isFinite(o.at) &&
        o.at <= g.elapsed &&
        ['accepted', 'skipped', 'declined'].includes(o.result) &&
        Array.isArray(o.votes),
    ) &&
    h.pending.every(
      (p) =>
        Number.isSafeInteger(p.id) &&
        Number.isFinite(p.until) &&
        Array.isArray(p.votes) &&
        participants(events.get(p.event)!)[p.votes.length] === p.country,
    )
  )
}
