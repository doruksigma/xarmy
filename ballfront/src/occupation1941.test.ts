import test from 'node:test'
import assert from 'node:assert/strict'
import { allNations, nation, regions } from './atlas'
import { createGame } from './engine'
import { owners1941, administrations } from './occupation1941'
import { resupply } from './ground-combat'
test('22 June 1941 splits France and Central Europe without altering the main campaign', () => {
  const g = createGame('normal', 'barbarossa'),
    original = createGame()
  assert.deepEqual(
    g.provinces.map((p) => p.owner),
    owners1941,
  )
  assert.deepEqual(
    original.provinces.map((p) => p.owner),
    regions.map((r) => r.home),
  )
  for (const id of ['belgium', 'netherlands', 'luxembourg', 'austria']) {
    assert.ok(
      regions.filter((r) => r.home === id).every((r) => g.provinces[r.id].owner === 'germany'),
      id,
    )
  }
  const cities: Record<string, string[]> = {
    germany: ['Bordeaux', 'La Rochelle', 'Paris', 'Nantes', 'Lille', 'Brno', 'Poitiers', 'Dijon'],
    vichy: [
      'Toulouse',
      'Lyon',
      'Grenoble',
      'Clermont-Ferrand',
      'Limoges',
      'Marsilya',
      'Nice',
      'Tunus',
      'Cezayir',
      'Rabat',
      'Ajaccio',
    ],
    hungary: ['Cluj'],
    slovakia: ['Žilina'],
  }
  for (const [owner, names] of Object.entries(cities))
    for (const city of names) {
      const r = regions.find((r) => r.city === city)
      assert.ok(r, city)
      assert.equal(g.provinces[r.id].owner, owner, city)
    }
  assert.ok(
    regions
      .filter((r) => r.province === 'İskenderun Sancağı')
      .every((r) => g.provinces[r.id].owner === 'turkey'),
  )
  resupply(g)
  for (const { id, capital } of allNations) {
    if (administrations[id]) {
      assert.equal(g.countries[id].fallen, true, id)
      assert.ok(!g.units.some((u) => u.owner === id), id)
      assert.ok(!g.provinces.some((p) => p.owner === id), id)
    } else {
      assert.equal(g.provinces[capital].owner, id)
      assert.ok(g.provinces[capital].supplied, id)
      assert.ok(
        g.units.some((u) => u.owner === id),
        id,
      )
    }
  }
  assert.equal(regions[nation.vichy.capital].province, 'Allier')
  assert.equal(regions[nation.slovakia.capital].province, 'Slovensko')
})
