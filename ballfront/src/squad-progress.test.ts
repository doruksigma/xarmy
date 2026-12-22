import assert from 'node:assert/strict'
import test from 'node:test'
import { action } from '../server/schema'
import { changes } from '../server/delta'
import { nation, nations } from './atlas'
import { aiProfiles } from './balance'
import { aiStep } from './ai'
import { makeCommander } from './army'
import { archive, restore } from './campaign-storage'
import type { Game } from './contract'
import { birth } from './economy'
import { command, createGame } from './engine'
import { fight, landDamage } from './ground-combat'
import { groundSpeed } from './ground-front'
import { merge } from './protocol'
import { assignSquads } from './squads'
import { earn, validProgress } from './squad-progress'
import { visionFor } from './vision'

const owner = 'turkey',
  enemy = 'bulgaria'
function start() {
  const g = createGame()
  const c = g.countries[owner]
  const leader = g.commanders.find((a) => a.owner === owner)!
  const soldiers = g.units.filter((u) => u.owner === owner && u.squad)
  const [a, b] = soldiers
  const id = a.squad!
  const p = c.squadProgress![id]
  return { g, c, leader, soldiers, a, b, id, p }
}

test('orders may mix squads but a soldier uses only their own XP, speed and damage', () => {
  const { g, c, leader, a, b, p } = start()
  earn(g, a, leader, 300)
  assert.equal(command(g, owner, { type: 'squad', ids: [b.id], name: 'Edirne' }), null)
  const other = c.squadProgress![b.squad!]
  assert.equal(other.xp, 0)
  assert.equal(a.commander, b.commander)
  const spend = (skill: 'speed' | 'attack') =>
    command(g, owner, { type: 'squadSkill', id: a.squad!, skill, spent: p.level - 1 - p.points })
  assert.equal(spend('speed'), null)
  assert.equal(spend('attack'), null)
  a.kind = b.kind = 'tank'
  leader.skills.speed = 9
  leader.skills.attack = 9
  const target = birth(g, enemy, a.region, 'heavy')
  assert.equal(groundSpeed(g, leader, a), 1.08 * groundSpeed(g, leader, b))
  assert.ok(landDamage(g, a, target, leader) > landDamage(g, b, target, leader))
  g.wars.push([owner, enemy])
  g.units = [a, b, target]
  for (const u of [a, b]) Object.assign(u, { x: target.x, y: target.y, stack: a.id })
  target.cooldown = 10
  fight(g, 0.1, new Map([[leader.id, leader]]))
  assert.deepEqual([p.xp, other.xp, leader.xp], [302, 2, 0])
  assert.equal(command(g, owner, { type: 'squad', ids: [b.id], name: 'Kent', rename: b.squad }), null)
  assert.equal(other.name, 'Kent')
})

test('promotion uses the seat and a monotonic spent count, private in full and delta views', () => {
  const { g, c, leader, a, p, id, soldiers } = start()
  earn(g, a, leader, 200)
  const request = { type: 'squadSkill', id, skill: 'defense', spent: 0 } as const
  assert.ok(action.safeParse(request).success)
  assert.ok(!action.safeParse({ ...request, skill: 'toString' }).success)
  assert.ok(command(g, enemy, request))
  assert.ok(command(g, owner, { ...request, skill: 'wrong' } as never))
  assert.ok(command(g, owner, { ...request, id: leader.id }))
  assert.equal(
    command(g, owner, { type: 'squad', ids: soldiers.map((u) => u.id), rename: id, name: 'Balkan' }),
    null,
  )
  assert.equal(c.stats.best?.name, 'Balkan')
  const tick = changes()
  const before = structuredClone(visionFor(g, owner))
  tick(before)
  assert.equal(command(g, owner, request), null)
  assert.ok(command(g, owner, request))
  earn(g, a, leader, 100)
  assert.ok(command(g, owner, { ...request, skill: 'armor' }))
  assert.equal(p.points, 2)
  assert.equal(p.skills.defense, 1)
  const after = merge(before, structuredClone(tick(visionFor(g, owner))))
  assert.deepEqual(after.countries[owner].squadProgress, c.squadProgress)
  assert.equal(visionFor(g, enemy).countries[owner].squadProgress, undefined)
  earn(g, a, leader, 3000)
  assert.equal(p.level, 10)
  assert.equal(p.points, 8)
  assert.ok(validProgress(p))
  assert.equal(c.stats.best?.xp, p.xp)
})

test('legacy migration credits one clear identity once, never two in a mixed column', () => {
  for (const mixed of [true, false]) {
    const { g, c, leader, id, b } = start()
    if (mixed) assert.equal(command(g, owner, { type: 'squad', ids: [b.id], name: 'Bölük' }), null)
    delete c.squadProgress
    Object.assign(leader, { xp: 260, level: 3, points: 1 })
    leader.skills.defense = 1
    const { game } = restore<{ game: Game }>(structuredClone(archive({ game: g })))
    assignSquads(game)
    const ledger = game.countries[owner].squadProgress!
    assert.equal(
      Object.values(ledger).reduce((v, p) => v + p.xp, 0),
      mixed ? 0 : 260,
    )
    assert.equal(ledger[id].name, '1. Ordu')
    assert.equal(ledger[id].skills.defense, mixed ? 0 : 1)
    const once = structuredClone(ledger)
    assignSquads(game)
    assert.deepEqual(ledger, once)
  }
})

test('an embarked soldier still occupies a slot and rejoining does not clone points', () => {
  const { g, c, leader, soldiers, id, a, p } = start()
  earn(g, a, leader, 110)
  a.embarked = true
  const recruit = birth(g, owner, nation[owner].capital, 'infantry')
  assignSquads(g, g.units.length - 1)
  assert.notEqual(recruit.squad, id)
  assert.equal(c.squadProgress![recruit.squad!].xp, 0)
  soldiers[1].hp = 0
  const replacement = birth(g, owner, nation[owner].capital, 'infantry')
  assignSquads(g, g.units.length - 1)
  assert.equal(replacement.squad, id)
  assert.equal(p.points, 1)
  assert.equal(p.xp, 110)
})

test('one occupation awards 15 XP per contributing squad regardless of route count', () => {
  const { g, c, leader, a, b, p, soldiers } = start()
  const third = soldiers[2]
  assert.equal(command(g, owner, { type: 'squad', ids: [third.id], name: 'Merkez' }), null)
  const second = makeCommander(g, owner, a.region, '')
  b.commander = second.id
  leader.order = second.order = 'advance'
  g.units = [a, b, third]
  g.wars.push([owner, enemy])
  const target = g.provinces[a.region]
  Object.assign(target, { owner: enemy, capture: 99.9, attacker: owner })
  const routes = new Map(g.commanders.map((c) => [c.id, c]))
  fight(g, 0.2, routes)
  fight(g, 0.2, routes)
  assert.equal(target.owner, owner)
  assert.equal(c.squadProgress![third.squad!].xp, 15)
  assert.equal(p.xp, 15)
  assert.equal(second.xp + leader.xp, 0)
})

test('AI spends earned points through the very same validated dispatch', () => {
  const { g, p, a, leader, id } = start()
  g.players = Object.fromEntries(nations.filter((n) => n.id !== owner).map((n) => [n.id, n.tr]))
  earn(g, a, leader, 100)
  const period = aiProfiles[g.difficulty].period
  g.elapsed = period
  let count = 0
  aiStep(g, period, (game, seat, cmd) => {
    if (cmd.type === 'squadSkill') {
      count++
      assert.equal(seat, owner)
      assert.equal(cmd.id, id)
      assert.ok(action.safeParse(cmd).success)
    }
    return command(game, seat, cmd)
  })
  assert.equal(count, 1)
  assert.equal(p.points, 0)
  assert.ok(validProgress(p))
})
