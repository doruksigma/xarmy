import assert from 'node:assert/strict'
import test from 'node:test'
import { aiStep } from './ai'
import { nations } from './atlas'
import { config } from './balance'
import { command, createGame } from './engine'
import { stepDiplomacy } from './diplomacy'
import type { Game } from './contract'

// Isolate diplomatic choices from troop production and battle outcomes. The
// real dispatcher still checks every offer, acceptance and war declaration.
function diplomacyTurn(g: Game, dt: number) {
  g.elapsed += dt
  aiStep(g, dt, (world, id, cmd) =>
    cmd.type === 'diplomacy' || cmd.type === 'respond' ? command(world, id, cmd) : 'skip',
  )
  stepDiplomacy(g, dt)
}

test('opening wars are staggered, bounded by difficulty and never pile up on one country', () => {
  const starts: number[] = []
  for (const [difficulty, cap] of [
    ['easy', 2],
    ['normal', 3],
    ['hard', 4],
  ] as const) {
    const g = createGame(difficulty)
    g.players.turkey = 'Player'
    let first = 0
    for (let i = 0; i < 600; i += 4) {
      diplomacyTurn(g, 4)
      assert.ok(g.justifications.length <= 1)
      assert.ok(g.wars.length <= cap)
      assert.equal(new Set(g.wars.flat()).size, 2 * g.wars.length)
      if (g.wars.length && !first) first = g.elapsed
    }
    assert.ok(first > config.justify + 40)
    assert.equal(g.wars.length, cap)
    starts.push(first)
  }
  assert.ok(starts[0] > starts[1] && starts[1] > starts[2])
})

test('ready justifications in old saves observe the shared cooldown, including across a reload', () => {
  const g = createGame()
  g.players = Object.fromEntries(nations.map((n) => [n.id, n.id]))
  delete g.players.germany
  delete g.players.greece
  g.elapsed = 900
  g.justifications = [
    { from: 'germany', to: 'poland', ready: 800 },
    { from: 'greece', to: 'turkey', ready: 800 },
  ]
  diplomacyTurn(g, 7)
  assert.equal(g.wars.length, 1)
  const saved = JSON.parse(JSON.stringify(g)) as Game
  diplomacyTurn(saved, 35)
  assert.equal(saved.wars.length, 1)
  diplomacyTurn(saved, 70)
  assert.equal(saved.wars.length, 2)
})

test('the AI cooldown leaves human diplomacy and emergency capital defense available', () => {
  const g = createGame()
  g.players = Object.fromEntries(nations.map((n) => [n.id, n.id]))
  delete g.players.germany
  g.aiNextExpansion = 600
  assert.equal(command(g, 'poland', { type: 'diplomacy', action: 'justify', target: 'germany' }), null)
  g.elapsed = config.justify
  assert.equal(command(g, 'poland', { type: 'diplomacy', action: 'war', target: 'germany' }), null)
  const army = g.commanders.find((c) => c.owner === 'germany')!
  g.provinces[army.region].attacker = 'poland'
  aiStep(g, 7, command)
  assert.equal(army.order, 'defend')
})

test('an AI at war keeps its second army guarding the frontier while the first attacks', () => {
  const g = createGame()
  g.players = Object.fromEntries(nations.map((n) => [n.id, n.id]))
  delete g.players.germany
  const lead = g.commanders.find((c) => c.owner === 'germany')!
  assert.equal(command(g, 'germany', { type: 'create', name: '2. Ordu', region: lead.region }), null)
  const reserve = g.commanders.at(-1)!
  assert.equal(command(g, 'germany', { type: 'reinforce', id: reserve.id }), null)
  g.wars.push(['germany', 'poland'])
  g.elapsed = 7
  aiStep(g, 7, command)
  assert.equal(lead.order, 'attack')
  assert.equal(reserve.order, 'guard')
  assert.equal(reserve.border, 'poland')
})
