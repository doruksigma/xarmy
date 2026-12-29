import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createGame, command, step } from './engine'
import { nation, regions } from './atlas'
import { upgradeDiary, schedule, stepChronicle, willingness, validChronicle } from './chronicle'
import { categories, dayAt } from './chronicle-types'
import { available, locus, zone } from './chronicle-land'
import { atWar, beginWar, conquer, stepDiplomacy, transfer, allied, surrender } from './diplomacy'
import { visionFor } from './vision'
import type { Game } from './contract'
import { serialize, readSnapshot } from './local-snapshot'
import * as earth from '../.world-runtime/src/chronicle'
import { createGame as createWorld, command as worldCommand } from '../.world-runtime/src/engine'
import { nation as nations, regions as earthRegions } from '../.world-runtime/src/atlas'
import { zone as worldZone } from '../.world-runtime/src/chronicle-land'
import { archive, restore } from './campaign-storage'

const entry = (id: string) => schedule.find((e) => e.id === id)!
const at = (g: Game, id: string) => {
  g.elapsed = entry(id).at
  stepChronicle(g)
}
function vote(g: Game, event: string, accept = true) {
  const p = g.chronicle!.pending.find((p) => p.event === event)
  assert.ok(p, event + ' expected')
  assert.equal(command(g, p.country, { type: 'history', accept, id: p.id }), null)
}
function fixture(id: string) {
  const g = createGame()
  const h = g.chronicle!
  h.seed = 217
  h.cursor = schedule.findIndex((e) => e.id === id)
  assert.notEqual(h.cursor, -1)
  for (const e of schedule.slice(0, h.cursor))
    h.outcomes[e.id] = { at: e.at, result: 'accepted', land: 0, reason: 'approved', tension: 0, votes: [] }
  g.elapsed = entry(id).at
  for (const c of Object.keys(g.countries)) g.players[c] = c
  return g
}
test('both theatres contain ten years, unique civil dates and valid participants, links and territorial zones', () => {
  for (const [list, atlas, z] of [
    [schedule, nation, zone],
    [earth.schedule, nations, worldZone],
  ] as const) {
    assert.ok(list.length >= (atlas === nation ? 160 : 250))
    assert.equal(new Set(list.map((e) => e.when.slice(0, 4))).size, 10)
    assert.deepEqual(new Set(list.map((e) => e.kind)), new Set(Object.keys(categories)))
    const seen = new Set<string>()
    let last = -1
    for (const e of list) {
      assert.ok(!seen.has(e.id) && e.at >= last && e.at <= dayAt('1945-12-31'), e.id)
      assert.equal(new Date(e.when).toISOString().slice(0, 10), e.when)
      assert.ok(e.requires.every((id) => seen.has(id)) && e.countries.every((id) => atlas[id]), e.id)
      if (e.effects.territory) assert.ok(z(e).length, e.id)
      seen.add(e.id)
      last = e.at
    }
  }
  assert.ok(!entry('pearl') && earth.schedule.some((e) => e.id === 'pearl'))
})
test('campaign starts with no alternate switch, pending decisions survive save/reload and are private', () => {
  const g = createGame()
  g.players.germany = 'G'
  g.players.austria = 'A'
  step(g, 0)
  assert.equal(g.chronicle!.cursor, 0)
  at(g, 'anschluss')
  const h = g.chronicle!
  const a = h.pending.find((p) => p.event === 'anschluss')!
  assert.ok(a && h.pending.some((p) => p.event === 'rhineland'))
  assert.ok(!visionFor(g, 'austria').chronicle!.pending.some((p) => p.id === a.id))
  assert.equal(visionFor(g, 'germany').chronicle!.seed, undefined)
  assert.ok(command(g, 'austria', { type: 'history', id: a.id, accept: true }))
  vote(g, 'anschluss')
  assert.ok(command(g, 'germany', { type: 'history', id: a.id, accept: false }))
  const save = serialize({
    game: g,
    country: 'germany',
    paused: true,
    room: {
      code: 'SOLO',
      name: 'Main',
      private: true,
      locked: false,
      training: true,
      count: 1,
      free: [],
      elapsed: g.elapsed,
      difficulty: g.difficulty,
    },
  })
  const next = readSnapshot(save, 'SOLO')!.game
  assert.deepEqual(next.chronicle, h)
  vote(next, 'anschluss', false)
  stepChronicle(next)
  assert.equal(next.provinces[nation.austria.capital].owner, 'austria')
  assert.equal(next.chronicle!.outcomes.anschluss.result, 'declined')
  assert.equal(next.chronicle!.outcomes.anschluss.votes.length, 2)
  assert.ok(!next.chronicle!.pending.some((p) => p.event === 'anschluss'))
})
test('the same date opens two wars, honors an existing pact and refuses a duplicate vote', () => {
  const g = fixture('denmark')
  g.pacts.push(['germany', 'denmark'])
  at(g, 'norway')
  assert.equal(g.chronicle!.outcomes.denmark.reason, 'treaty')
  vote(g, 'norway')
  assert.ok(atWar(g, 'germany', 'norway'))
  assert.ok(!atWar(g, 'germany', 'denmark'))
  const h = fixture('denmark')
  at(h, 'norway')
  vote(h, 'norway', false)
  vote(h, 'denmark')
  assert.ok(atWar(h, 'germany', 'denmark') && !atWar(h, 'germany', 'norway'))
})
test('Munich gates the Sudeten decision while unrelated proposals continue, rejection is final', () => {
  const g = fixture('munich')
  at(g, 'zaolzie')
  assert.ok(g.chronicle!.waiting.includes('sudeten'))
  assert.ok(g.chronicle!.pending.find((p) => p.event === 'zaolzie'))
  vote(g, 'munich', false)
  assert.equal(g.chronicle!.outcomes.sudeten.reason, 'condition')
  assert.ok(!g.chronicle!.waiting.length)
})
test('the AI weighs exposure and pressure, a reproducible seed permits both alternatives', () => {
  const g = fixture('anschluss')
  assert.equal(willingness(g, entry('anschluss'), 'austria'), 90)
  const prior = willingness(g, entry('poland'), 'germany')
  g.wars.push(['germany', 'france'])
  g.countries.germany.surrender = 10
  assert.ok(willingness(g, entry('poland'), 'germany') < prior)
  const results = new Set()
  for (let seed = 1; seed <= 50 && results.size < 2; seed++) {
    const n = fixture('anschluss')
    n.chronicle!.seed = seed
    delete n.players.austria
    at(n, 'anschluss')
    vote(n, 'anschluss')
    results.add(n.chronicle!.outcomes.anschluss.result)
  }
  assert.deepEqual(results, new Set(['accepted', 'declined']))
})
test('an occupation preserves sovereignty, an annexation needs new votes, war over a capital is not instant surrender', () => {
  const g = fixture('lithuania-occupation')
  at(g, 'lithuania-occupation')
  vote(g, 'lithuania-occupation')
  vote(g, 'lithuania-occupation')
  const i = nation.lithuania.capital
  assert.equal(g.provinces[i].owner, 'ussr')
  assert.equal(g.chronicle!.titles[i], 'lithuania')
  at(g, 'lithuania')
  vote(g, 'lithuania')
  vote(g, 'lithuania')
  assert.equal(g.countries.lithuania.fallen, true)
  assert.equal(g.chronicle!.titles[i], undefined)
  const h = createGame()
  beginWar(h, 'germany', 'france')
  conquer(h, nation.france.capital, 'germany')
  stepDiplomacy(h, 25)
  assert.ok(!h.countries.france.fallen)
  assert.equal(h.chronicle!.titles[nation.france.capital], 'france')
  conquer(h, nation.france.capital, 'france')
  assert.equal(h.chronicle!.titles[nation.france.capital], undefined)
})
test('civil war creates an independent force, partial transfers cannot seize third-party property', () => {
  const g = fixture('spain-civil')
  at(g, 'spain-civil')
  vote(g, 'spain-civil')
  assert.ok(g.units.some((u) => u.owner === 'nationalists' && u.commander))
  assert.ok(atWar(g, 'nationalists', 'spain'))
  assert.equal(g.provinces[nation.spain.capital].owner, 'spain')
  const h = fixture('vienna2')
  at(h, 'vienna2')
  const [i, j] = available(h, entry('vienna2'))
  vote(h, 'vienna2')
  transfer(h, i, 'turkey')
  vote(h, 'vienna2')
  assert.equal(h.provinces[i].owner, 'turkey')
  assert.equal(h.provinces[j].owner, 'hungary')
})
test('battle reports, capitulations and dates cannot gift land', () => {
  const g = fixture('paris')
  beginWar(g, 'germany', 'france')
  at(g, 'paris')
  assert.equal(g.chronicle!.outcomes.paris.reason, 'battle')
  assert.equal(g.provinces[locus(entry('paris')).id].owner, 'france')
  const n = fixture('germany-end')
  at(n, 'germany-end')
  assert.ok(!n.countries.germany.fallen)
  const h = fixture('germany-end')
  surrender(h, 'germany', 'ussr')
  at(h, 'germany-end')
  assert.equal(h.chronicle!.outcomes['germany-end'].result, 'accepted')
})
test('historic alliances, switching sides and rejected posthumous proposals respect the current state', () => {
  const g = fixture('rome-berlin')
  at(g, 'rome-berlin')
  vote(g, 'rome-berlin')
  vote(g, 'rome-berlin')
  assert.ok(allied(g, 'italy', 'germany'))
  const h = fixture('italy-switch')
  h.alliances.push(['italy', 'germany'])
  at(h, 'italy-switch')
  vote(h, 'italy-switch')
  assert.ok(!allied(h, 'italy', 'germany') && atWar(h, 'italy', 'germany'))
  const m = fixture('anschluss')
  at(m, 'anschluss')
  vote(m, 'anschluss')
  m.countries.germany.fallen = true
  vote(m, 'anschluss')
  assert.equal(m.chronicle!.outcomes.anschluss.reason, 'absent')
})
test('fast-forward through 1945 consumes all world and European events once; no news gifts military victories', () => {
  for (const [make, c, land] of [
    [createGame, { stepChronicle, schedule, validChronicle }, regions],
    [createWorld, earth, earthRegions],
  ] as const) {
    const g = make()
    g.chronicle!.seed = 99
    g.elapsed = dayAt('1945-12-31')
    c.stepChronicle(g)
    assert.ok(c.validChronicle(g))
    assert.equal(Object.keys(g.chronicle!.outcomes).length, c.schedule.length)
    assert.ok(g.provinces.every((p, i) => !land[i].home || g.countries[p.owner]))
    const snap = structuredClone(g.chronicle)
    c.stepChronicle(g)
    assert.deepEqual(g.chronicle, snap)
    assert.ok(!g.wars.some(([a, b]) => allied(g, a, b)))
  }
})
test('world seats choose a Pacific operation without a corresponding European entry', () => {
  const g = createWorld()
  g.players.japan = 'J'
  g.elapsed = dayAt('1937-07-07')
  earth.stepChronicle(g)
  const p = g.chronicle!.pending.find((p) => p.event === 'china-war')!
  assert.equal(worldCommand(g, 'japan', { type: 'history', id: p.id, accept: true }), null)
  assert.ok(atWar(g, 'japan', 'china'))
  assert.ok(g.countries.india.master === 'uk')
  assert.throws(() => restore(archive({ game: g })))
})
test('legacy Europe archive moves forward without a backlog or a repeated annexation', () => {
  const g = createGame('normal', undefined, 'legacy')
  g.elapsed = entry('anschluss').at + 1
  g.history!.results = ['declined']
  assert.ok(upgradeDiary(g))
  stepChronicle(g)
  assert.ok(validChronicle(g))
  assert.equal(g.chronicle!.outcomes.anschluss.result, 'declined')
  assert.equal(g.chronicle!.outcomes.rhineland.reason, 'legacy')
  assert.ok(!g.countries.nationalists)
  assert.ok(!upgradeDiary(g))
})
