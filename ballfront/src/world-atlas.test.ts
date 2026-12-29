import test from 'node:test'
import assert from 'node:assert/strict'
import { nations, regions, width, world } from '../.world-runtime/src/atlas'
import { seaDelta } from '../.world-runtime/src/dateline'
import { createGame } from '../.world-runtime/src/engine'
import { birth } from '../.world-runtime/src/economy'
import { contains } from '../.world-runtime/src/ground-routes'
import { navyAction, seaSpawn, stepNavy, waterPath } from '../.world-runtime/src/navy'
import { seaDelta as europeDelta } from './dateline'

const city = (name: string) => {
  const cell = regions.find((r) => r.city === name)
  assert.ok(cell, name)
  return cell
}
const port = (name: string) => {
  const coast = city(name)
  assert.ok(coast.port, name)
  const water = seaSpawn(coast.id)
  assert.notEqual(water, undefined)
  return water!
}

test('global chart has a reciprocal connected graph, valid centers, ports and 1936 capitals', () => {
  assert.equal(world, true)
  assert.equal(nations.length, 93)
  const ids = new Set(nations.map((n) => n.id))
  assert.equal(ids.size, nations.length)
  for (const n of nations) {
    assert.equal(regions[n.capital].home, n.id)
    assert.equal(regions[n.capital].capital, true)
    if (n.subjectOf) assert.ok(ids.has(n.subjectOf))
  }
  const seen = new Set([0])
  for (const i of seen) {
    const r = regions[i]
    assert.equal(r.id, i)
    assert.ok(contains(r, r), String(i))
    assert.ok(r.home ? ids.has(r.home) : r.terrain === 'sea')
    if (r.port) assert.notEqual(seaSpawn(r.id), undefined)
    for (const j of r.neighbors) {
      assert.ok(regions[j]?.neighbors.includes(i), i + ' → ' + j)
      seen.add(j)
    }
  }
  assert.equal(seen.size, regions.length)
})

test('1936 state, mandate, island, colony and lease anchors survive conversion', () => {
  const anchors = {
    germany: ['Königsberg', 'Breslau'],
    danzig: ['Danzig'],
    poland: ['Wilno', 'Lwów', 'Gdynia'],
    lithuania: ['Klaipėda'],
    finland: ['Viipuri', 'Petsamo'],
    czechoslovakia: ['Český Těšín', 'Užhorod', 'Bratislava', 'Karlovy Vary'],
    romania: ['Cernăuți', 'Kişinev', 'Silistra', 'Bazargic'],
    france: ['Antakya', 'Şam', 'Kazablanka', 'Pondichéry', 'Cibuti'],
    italy: ['Rodos', 'Tobruk', 'Mogadişu', 'Asmara'],
    uk: ['Gibraltar', 'Jersey', 'Hong Kong', 'Tarawa', 'Berbera', 'Guadalcanal', 'Ellice Adaları'],
    portugal: ['Goa', 'Makao', 'Dili'],
    japan: [
      'Taihoku (Taipei)',
      'Keijō (Seul)',
      'Heijō (Pyongyang)',
      'Saipan',
      'Iwo Jima',
      'Dairen',
      'Karafuto',
    ],
    usa: ['Pearl Harbor', 'Guam', 'Attu', 'Kiska', 'Midway', 'Wake', 'Panama Kanal Bölgesi'],
    australia: ['Port Moresby', 'Rabaul'],
    malaya: ['Singapur'],
    eastindies: ['Batavia'],
    indochina: ['Hanoi'],
    india: ['Rangoon'],
    ussr: ['Kiev', 'Minsk', 'Leningrad', 'Vladivostok'],
  }
  for (const [controller, names] of Object.entries(anchors)) {
    for (const name of names) assert.equal(city(name).home, controller, name)
  }
  assert.equal(city('Antakya').province, 'İskenderun Sancağı')
  assert.ok(Math.abs(city('Gibraltar').x - 174.65) < 0.1)
  assert.ok(Math.abs(city('Ellice Adaları').y - 93.52) < 0.1)
  assert.ok(city('Karlovy Vary').neighbors.some((i) => regions[i].home === 'germany'))
})

test('Suez, Bosporus and Panama canals remain navigable without continental detours', () => {
  for (const [from, to, max] of [
    ['Gibraltar', 'Sevastopol', 18],
    ['Tobruk', 'Aden', 16],
    ['New York', 'San Francisco', 26],
    ['Hong Kong', 'Guam', 12],
  ] as const) {
    const path = waterPath(port(from), port(to))
    assert.ok(path && path.length <= max, from + ' → ' + to)
    assert.ok(path.every((id) => !regions[id].home))
  }
})

test('two-way Pacific sailing crosses the date line once, at fixed speed, without crossing land', () => {
  assert.equal(europeDelta(1, 144), 143)
  const g = createGame()
  g.units = []
  g.commanders = []
  g.wars = []
  const ship = birth(g, 'japan', city('Tokyo').id, 'destroyer')
  for (const target of ['Pearl Harbor', 'Tokyo']) {
    const region = port(target)
    assert.equal(navyAction(g, 'japan', { type: 'sail', ids: [ship.id], region }), null)
    assert.ok(ship.path.length > 0 && ship.path.length < 18)
    let crossings = 0
    for (let tick = 0; tick < 400 && ship.path.length; tick++) {
      const { x, y } = ship
      g.elapsed += 0.2
      stepNavy(g, 0.2)
      if (Math.abs(x - ship.x) > width / 2) crossings++
      assert.ok(Math.hypot(seaDelta(x, ship.x), ship.y - y) <= 0.529)
      assert.ok(ship.x >= 0 && ship.x <= width)
      assert.equal(regions[ship.region].terrain, 'sea')
    }
    assert.equal(crossings, 1)
    assert.equal(ship.region, region)
    assert.equal(ship.path.length, 0)
  }
})
