import test from 'node:test'
import assert from 'node:assert/strict'
import { nation, regions } from './atlas'
import { calendarDate, timeline } from './calendar'
import { land, type Game } from './contract'
import { atWar } from './diplomacy'
import { createGame, command, step } from './engine'
import { stepHistory, award } from './history'
import { readSnapshot, serialize } from './local-snapshot'
import { visionFor } from './vision'

function save(game: Game) {
  return serialize({
    game,
    country: 'germany',
    paused: true,
    room: {
      scenario: game.scenario,
      name: 'Test',
      code: game.scenario ? 'EAST' : 'SOLO',
      training: true,
      private: true,
      locked: false,
      difficulty: game.difficulty,
      elapsed: game.elapsed,
      free: [],
      count: 1,
    },
  })
}
function prompt(game: Game, who: string, accept = true) {
  const p = game.history!.pending!
  assert.equal(p.country, who)
  assert.equal(command(game, who, { type: 'history', id: p.id, accept }), null)
}
test('calendar dates, exact event triggers, consent, invalid subjects and replay', () => {
  const g = createGame('normal', undefined, 'legacy')
  g.players = { germany: 'a', austria: 'b' }
  for (const e of timeline) assert.equal(calendarDate({ elapsed: e.at }).toISOString().slice(0, 10), e.when)
  g.elapsed = timeline[0].at - 0.1
  stepHistory(g)
  assert.ok(!g.history!.pending)
  step(g, 0.1)
  const id = g.history!.pending!.id
  assert.ok(!visionFor(g, 'austria').history!.pending)
  assert.equal(visionFor(g, 'germany').consentRoll, undefined)
  assert.ok(command(g, 'austria', { type: 'history', id, accept: true }))
  prompt(g, 'germany')
  assert.ok(command(g, 'germany', { type: 'history', id, accept: true }))
  prompt(g, 'austria', false)
  assert.equal(g.provinces[nation.austria.capital].owner, 'austria')
  assert.deepEqual(g.history!.results, ['declined'])
})
test('annexation saves the decision and 90% roll, dissolves Austria only upon acceptance', () => {
  for (const roll of [0.8999, 0.9]) {
    const g = createGame('normal', undefined, 'legacy')
    g.players.germany = 'A'
    g.elapsed = timeline[0].at
    g.wars.push(['austria', 'italy'])
    stepHistory(g)
    g.consentRoll = roll
    const back = readSnapshot(save(g), 'SOLO')!.game
    prompt(back, 'germany')
    const accepted = roll < 0.9
    assert.equal(back.provinces[nation.austria.capital].owner, accepted ? 'germany' : 'austria')
    assert.equal(!!back.countries.austria.fallen, accepted)
    assert.equal(atWar(back, 'italy', 'austria'), !accepted)
    assert.equal(
      back.units.some((u) => u.owner === 'austria'),
      !accepted,
    )
    assert.equal(back.countries.germany.stats.wins, 0)
    assert.equal(back.consentRoll, undefined)
  }
})
test('Vienna awards transfer distinct districts; Munich, Prague, Poland and Benelux follow chronology', () => {
  const g = createGame('normal', undefined, 'legacy')
  g.players = Object.fromEntries(Object.keys(g.countries).map((k) => [k, k]))
  for (const e of timeline.slice(0, -1)) {
    g.elapsed = e.at
    stepHistory(g)
    prompt(g, e.from)
    if (e.kind === 'war') assert.ok(atWar(g, e.from, e.to))
    else {
      prompt(g, e.to)
      if (e.kind === 'annex' || e.kind === 'prague')
        assert.equal(g.provinces[nation[e.to].capital].owner, e.from)
      else {
        const districts = regions.filter((r) => award(e.kind, r))
        assert.ok(districts.length)
        assert.ok(districts.every((r) => g.provinces[r.id].owner === e.from))
        assert.equal(g.provinces[nation[e.to].capital].owner, e.to)
      }
    }
  }
  assert.equal(g.history!.results.filter((r) => r === 'accepted').length, 9)
})
test('expired decisions decline, signed pacts block scripted wars, legacy saves skip past events', () => {
  const g = createGame('normal', undefined, 'legacy')
  g.players.germany = 'A'
  g.elapsed = timeline[0].at
  stepHistory(g)
  g.elapsed += 45
  stepHistory(g)
  assert.equal(g.history!.results[0], 'declined')
  delete g.history
  g.elapsed = timeline[4].at
  g.pacts.push(['poland', 'germany'])
  stepHistory(g)
  assert.deepEqual((g as Game).history?.results, Array(5).fill('skipped'))
  assert.equal(g.wars.length, 0)
})
test('Barbarossa uses its own slot, eight vs seven full formations, live land border and opening grace', () => {
  const g = createGame('normal', 'barbarossa')
  g.players = { germany: 'a', ussr: 'b' }
  assert.equal(calendarDate(g).toISOString().slice(0, 10), '1941-06-22')
  assert.ok(atWar(g, 'germany', 'ussr'))
  assert.equal(g.history, undefined)
  for (const id of ['germany', 'ussr']) {
    const enemy = id === 'ussr' ? 'germany' : 'ussr'
    const troops = g.units.filter((u) => u.owner === id && (land as readonly string[]).includes(u.kind))
    assert.equal(troops.length, id === 'germany' ? 80 : 70)
    const groups = new Set(troops.map((u) => u.squad))
    assert.equal(groups.size, troops.length / 10)
    assert.equal(new Set(troops.map((u) => u.region)).size, groups.size)
    assert.ok(
      troops.every(
        (u) =>
          g.provinces[u.region].owner === id &&
          regions[u.region].neighbors.some((n) => g.provinces[n].owner === enemy),
      ),
    )
  }
  step(g, 5)
  assert.equal(g.countries.germany.stats.lost + g.countries.ussr.stats.lost, 0)
  const raw = save(g)
  assert.equal(readSnapshot(raw, 'SOLO'), undefined)
  const back = readSnapshot(raw, 'EAST')!.game
  assert.equal(back.scenario, 'barbarossa')
  step(back, 20)
  assert.ok(back.countries.ussr.stats.lost + back.countries.germany.stats.lost > 0)
})
