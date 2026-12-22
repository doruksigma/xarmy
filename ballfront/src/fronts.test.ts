import test from 'node:test'
import assert from 'node:assert/strict'
import { nation, regions } from './atlas'
import { createGame } from './engine'
import { visionFor } from './vision'
import { frontsFor, cutOff } from './fronts'

test('fronts use only live visible progress and split by opponent, direction and adjacent land', () => {
  const g = createGame()
  const side = 'turkey'
  const front = () => frontsFor(visionFor(g, side).provinces, side)
  g.wars.push([side, 'bulgaria'], [side, 'greece'])
  assert.equal(front().fronts.length, 0)
  const edirne = regions.find((r) => r.home === side && r.city === 'Edirne')!
  const next = edirne.neighbors.find((id) => regions[id].home === side && !regions[id].city)!
  const other = regions.find((r) => r.home === side && r.city === 'Kars')!.id
  const capital = nation[side].capital
  function capture(id: number, attacker = 'bulgaria', capture = 42) {
    Object.assign(g.provinces[id], { attacker, capture })
  }
  capture(edirne.id)
  capture(other)
  capture(next, 'bulgaria', 95)
  const border = regions.find(
    (r) => r.home === 'bulgaria' && r.neighbors.some((n) => regions[n].home === side),
  )!
  capture(border.id, side)
  capture(capital, 'greece', 1)
  capture(nation.germany.capital, side)
  capture(nation.italy.capital, 'france')
  const { fronts, enemies } = front()
  assert.equal(fronts.length, 4)
  assert.deepEqual(fronts[0].ids, [capital])
  assert.equal(enemies.get('bulgaria')!.length, 3)
  assert.deepEqual(enemies.get('bulgaria')![0].ids, [edirne.id, next])
  assert.deepEqual(enemies.get('bulgaria')![2].ids, [border.id])
  capture(next, 'bulgaria', 0)
  delete g.provinces[edirne.id].attacker
  assert.equal(front().fronts.length, 3)
})
test('supply alert includes only living, disembarked friendly soldiers and clears on reconnection', () => {
  const g = createGame()
  const own = g.units.filter((u) => u.owner === 'turkey')
  const enemy = g.units.find((u) => u.owner === 'bulgaria')!
  const units = [...own.slice(0, 3), enemy]
  for (const u of units) u.supplied = false
  own[1].hp = 0
  own[2].embarked = true
  assert.deepEqual([...cutOff(units, 'turkey').values()], [[own[0].id]])
  own[0].supplied = true
  assert.equal(cutOff(units, 'turkey').size, 0)
})
