import assert from 'node:assert/strict'
import test from 'node:test'
import { nation, regions } from './atlas'
import { balkanOwner } from './balkan-map'
import type { Game } from './contract'
import { createGame } from './engine'
import { resupply } from './ground-combat'

function cities(g: Game, country: string, names: string[]) {
  for (const name of names) {
    const r = regions.find((r) => r.city === name)
    assert.ok(r, name)
    assert.equal(g.provinces[r.id].owner, country, name)
    assert.equal(balkanOwner(r), country, name)
  }
}

test('The June 1941 Yugoslav partition gives Zagreb a connected, functioning Croatian state', () => {
  const g = createGame('normal', 'barbarossa')
  cities(g, 'croatia', ['Zagreb', 'Osijek', 'Banja Luka', 'Saraybosna', 'Mostar', 'Dubrovnik'])
  cities(g, 'germany', ['Maribor', 'Belgrad', 'Kragujevac', 'Niš'])
  cities(g, 'italy', ['Ljubljana', 'Split', 'Priština', 'Podgorica', 'Tiran', 'Vlorë'])
  cities(g, 'bulgaria', ['Üsküp', 'Bitola'])
  for (const area of ['Medimurska', 'Severno-Backi', 'Zapadno-Backi', 'Južno-Backi']) {
    const cells = regions.filter((r) => r.province === area)
    assert.ok(cells.length && cells.every((r) => g.provinces[r.id].owner === 'hungary'), area)
  }
  for (const id of ['yugoslavia', 'greece', 'albania']) {
    assert.ok(g.countries[id].fallen)
    assert.ok(!g.provinces.some((p) => p.owner === id))
    assert.ok(!g.units.some((u) => u.owner === id))
    assert.ok(!g.commanders.some((c) => c.owner === id))
  }
  assert.equal(regions[nation.croatia.capital].city, 'Zagreb')
  assert.ok(g.provinces[nation.croatia.capital].build.airfield)
  assert.ok(!g.countries.croatia.fallen && g.units.some((u) => u.owner === 'croatia'))
  resupply(g)
  assert.ok(g.provinces.every((p) => p.owner !== 'croatia' || p.supplied))
  const original = createGame()
  assert.ok(!original.countries.croatia)
  assert.equal(original.provinces[nation.croatia.capital].owner, 'yugoslavia')
})

test('Greek occupation zones and Tobruk holdout coexist with Italian Libya and Egypt', () => {
  const g = createGame('normal', 'barbarossa')
  cities(g, 'germany', ['Atina', 'Selanik', 'Heraklion'])
  cities(g, 'bulgaria', ['Kavala'])
  cities(g, 'italy', ['Yanya', 'Larisa', 'Patras', 'Kalamata', 'Trablus', 'Bingazi'])
  cities(g, 'uk', ['Tobruk'])
  cities(g, 'egypt', ['Kahire', 'Süveyş', 'İskenderiye'])
  assert.deepEqual(
    new Set(regions.filter((r) => r.province === 'Kriti').map(balkanOwner)),
    new Set(['germany', 'italy']),
  )
  const sollum = regions.filter((r) => r.home === 'egypt' && balkanOwner(r) === 'italy')
  assert.equal(sollum.length, 1)
  assert.ok(sollum[0].neighbors.some((i) => regions[i].home === 'italy'))
  assert.ok(sollum[0].neighbors.some((i) => !regions[i].home))
  const tobruk = regions.find((r) => r.city === 'Tobruk')!
  resupply(g)
  assert.ok(g.provinces[tobruk.id].build.port && g.provinces[tobruk.id].supplied)
  assert.ok(tobruk.neighbors.every((i) => !regions[i].home || g.provinces[i].owner === 'italy'))
  assert.equal(createGame().provinces[tobruk.id].owner, 'italy')
})
