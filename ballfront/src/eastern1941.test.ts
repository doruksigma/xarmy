import assert from 'node:assert/strict'
import test from 'node:test'
import { nation, regions } from './atlas'
import type { Game } from './contract'
import { createGame } from './engine'
import { resupply } from './ground-combat'
import { seaSpawn } from './navy'

const owner = (g: Game, city: string) => {
  const r = regions.find((r) => r.city === city)
  assert.ok(r, city)
  return g.provinces[r.id].owner
}

test('June 1941 follows the Polish demarcation line, Memel exception and eastern Baltic occupations', () => {
  const g = createGame('normal', 'barbarossa')
  for (const name of ['Klaipėda', 'Varşova', 'Gdynia', 'Lublin', 'Kraków', 'Rzeszów'])
    assert.equal(owner(g, name), 'germany', name)
  for (const name of ['Wilno', 'Baranowicze', 'Białystok', 'Tarnopol', 'Lutsk', 'Kaunas', 'Tallinn', 'Riga'])
    assert.equal(owner(g, name), 'ussr', name)
  for (const id of ['estonia', 'lithuania', 'latvia', 'poland', 'norway', 'denmark', 'iceland']) {
    assert.ok(g.countries[id].fallen)
    assert.ok(!g.provinces.some((p) => p.owner === id))
    assert.ok(!g.units.some((u) => u.owner === id))
    assert.ok(!g.commanders.some((c) => c.owner === id))
  }
  assert.equal(g.countries.germany.stats.wins, 0)
  assert.equal(g.countries.ussr.stats.captured, 0)
  assert.equal(g.settlements.length, 0)
  const fresh = createGame()
  assert.equal(owner(fresh, 'Klaipėda'), 'lithuania')
  assert.equal(owner(fresh, 'Białystok'), 'poland')
})
test('Scandinavian occupations exclude Atlantic Allied islands and the Petsamo corridor', () => {
  const g = createGame('normal', 'barbarossa')
  for (const name of ['Oslo', 'Narvik', 'Kopenhag', 'Bergen']) assert.equal(owner(g, name), 'germany', name)
  for (const name of ['Reykjavik', 'Tórshavn', 'Scoresbysund']) assert.equal(owner(g, name), 'uk', name)
  assert.equal(owner(g, 'Viipuri'), 'ussr')
  for (const name of ['Oulu', 'Kotka', 'Helsinki', 'Åland']) assert.equal(owner(g, name), 'finland', name)
  const petsamo = regions.filter((r) => r.home === 'finland' && r.province === 'Murmansk')
  assert.ok(petsamo.length && petsamo.every((r) => g.provinces[r.id].owner === 'finland'))
  const ship = g.units.find((u) => u.owner === 'finland' && u.kind === 'destroyer')
  assert.ok(ship)
  assert.equal(ship.base, nation.finland.capital)
  assert.equal(ship.region, seaSpawn(nation.finland.capital))
  assert.ok(g.provinces[ship.base].build.port)
})
test('Bessarabia and Northern Bukovina pass to USSR, Dobruja stays divided and frontline supply is intact', () => {
  const g = createGame('normal', 'barbarossa')
  assert.equal(owner(g, 'Kişinev'), 'ussr')
  for (const name of ['Yaş', 'Galați', 'Köstence']) assert.equal(owner(g, name), 'romania', name)
  for (const [area, country] of [
    ['Chernivtsi', 'ussr'],
    ['Cahul', 'ussr'],
    ['Silistra', 'bulgaria'],
    ['Dobrich', 'bulgaria'],
  ]) {
    const cells = regions.filter((r) => r.province === area)
    assert.ok(cells.length && cells.every((r) => g.provinces[r.id].owner === country), area)
  }
  resupply(g)
  for (const id of ['finland', 'germany', 'romania', 'ussr']) {
    const enemy = id === 'ussr' ? 'germany' : 'ussr'
    const front = regions.filter(
      (r) => g.provinces[r.id].owner === id && r.neighbors.some((n) => g.provinces[n].owner === enemy),
    )
    assert.ok(front.length && front.every((r) => g.provinces[r.id].supplied), id)
  }
})
