import { coordinates, mapPoint, nation, regions, world } from './atlas'
import type { Chapter } from './chronicle-types'
import type { Game, Region } from './contract'
import { award } from './history'
import { easternOwner } from './eastern1941'
import { balkanOwner } from './balkan-map'
import { westernOwner } from './occupation1941'
import { transfer, absorb, beginWar, allied } from './diplomacy'
import { birth, updateIncome } from './economy'
import { makeCommander } from './army'
import { government } from './government'
import { assignSquads } from './squads'

const centres = new Map<string, Region>()
export function locus(e: Chapter) {
  let best = centres.get(e.id)
  if (best) return best
  const { x, y } = mapPoint(e.lon, e.lat)
  const distance = (r: Region) => (r.x - x) ** 2 + (r.y - y) ** 2
  const names = e.place.toLowerCase().split(' · ')
  let score = Infinity
  for (const r of regions) {
    if (!r.home) continue
    const d = distance(r) * (r.city && names.includes(r.city.toLowerCase()) ? 0.001 : 1)
    if (d < score) {
      score = d
      best = r
    }
  }
  centres.set(e.id, best!)
  return best!
}
const zones = new Map<string, number[]>()
// Select sectors of the original administration, never "the nearest living
// state". A third party occupying one of them remains in control.
function inZone(e: Chapter, r: Region) {
  const { lon, lat } = coordinates(r)
  if (e.id === 'bohemia')
    return r.home === 'czechoslovakia' && ['Čechy', 'Morava a Slezsko'].includes(r.province ?? '')
  if (e.id === 'austria-free') return r.home === 'austria'
  if (e.id === 'anton') return r.home === 'france' && lat > 41 && lon < 10
  if (r.home !== e.to) return false
  switch (e.zone) {
    case 'spain-civil':
      return (
        r.id !== nation.spain.capital &&
        ((lat > 40.1 && lon < -3.1 && lat < 43.13) ||
          (lon < -6 && lat > 40) ||
          (lat < 38 && lon < -4.5) ||
          r.id === nation.nationalists.capital)
      )
    case 'vienna1':
    case 'vienna2':
    case 'sudeten':
      return (
        award(e.zone, r) &&
        r.id !== nation.slovakia.capital &&
        r.id !== nation[e.to].capital &&
        !(e.id === 'sudeten' && lon > 18)
      )
    case 'zaolzie':
      return lon > 18.1 && lon < 19 && lat > 49.4 && lat < 50.05
    case 'slovakia':
      return r.province === 'Slovensko' || r.id === nation.slovakia.capital
    case 'prague':
      return ['Čechy', 'Morava a Slezsko'].includes(r.province ?? '')
    case 'ruthenia':
      return r.province === 'Podkarpatská Rus'
    case 'memel':
      return (r.province === 'Klaipedos' && lat < 55.95) || (lon < 21.55 && lat < 55.96 && lat > 55.1)
    case 'hatay':
      return r.province === 'İskenderun Sancağı' || (lat > 35.78 && lat < 36.95 && lon > 35.7 && lon < 36.6)
    case 'moscow-peace':
    case 'bessarabia':
      return (
        ['Cernăuți', 'Cetatea Albă', 'Viipuri'].includes(r.province ?? '') ||
        easternOwner(r) === 'ussr' ||
        (e.id === 'bessarabia' && lon > 28.5 && lat > 45.3)
      )
    case 'dobrogea':
      return (
        ['Silistra', 'Dobrich', 'Durostor', 'Caliacra'].includes(r.province ?? '') ||
        (lat < 44.08 && lon > 27 && lat > 43.35)
      )
    case 'vichy':
      return (
        (westernOwner(r) === 'vichy' && lon > -2 && lon < 10 && lat > 41) || r.id === nation.vichy.capital
      )
    case 'siam-border':
      return (lon < 103.3 && lat < 14.5) || (lat > 17 && lon < 101.65)
    case 'indochina-north':
      return lat >= 17
    case 'indochina-south':
      return lat < 17
    case 'croatia':
      return balkanOwner(r) === 'croatia' || r.id === nation.croatia.capital
    case 'rsi':
      return lat > 43.5
    case 'korea':
      return lat > 33 && lat < 43 && lon > 124.2 && lon < 130
    case 'vietnam':
      return lon > 107.3 || (lat > 19 && lon > 104.4) || (lat < 11 && lon > 104.7)
    case 'margarethe':
      return r.id === nation.hungary.capital || r.neighbors.includes(nation.hungary.capital)
    case 'poland-partition':
    case 'indonesia':
    case 'indochina-coup':
    case 'iceland':
    case 'latvia-occupation':
    case 'lithuania-occupation':
    case 'estonia-occupation':
      return true
    default:
      return e.kind === 'annex'
  }
}
export function zone(e: Chapter) {
  let cells = zones.get(e.id)
  if (!cells) {
    cells = regions.filter((r) => !!r.home && inZone(e, r)).map((r) => r.id)
    // At world scale some named districts occupy one cell. Only consider
    // the correct original country and the immediate historical locality.
    if (
      !cells.length &&
      ['zaolzie', 'memel', 'hatay', 'dobrogea', 'vienna1', 'ruthenia', 'siam-border'].includes(e.id)
    ) {
      const r = regions.filter((r) => r.home === e.to && r.id !== nation[e.to].capital)
      const p = mapPoint(e.lon, e.lat),
        d = (a: Region) => Math.hypot(a.x - p.x, a.y - p.y)
      r.sort((a, b) => d(a) - d(b))
      if (r[0] && d(r[0]) < (world ? 1.75 : 2.6)) cells.push(r[0].id)
    }
    zones.set(e.id, cells)
  }
  return cells
}
export const creates = (e: Chapter) =>
  ['civil', 'puppet', 'independence'].includes(e.kind) || e.id === 'vichy'
export function available(g: Game, e: Chapter) {
  return zone(e).filter((i) => {
    const p = g.provinces[i],
      title = g.chronicle!.titles[i] ?? p.owner
    if (p.attacker) return false
    if (e.id === 'poland-partition') return ['germany', 'ussr'].includes(p.owner) && title === 'poland'
    if (e.id === 'vietnam' && p.owner === 'japan')
      return title === 'indochina' && (g.countries.japan.fallen || !!g.countries.japan.surrender)
    if (e.id === 'croatia') return ['germany', 'italy'].includes(p.owner) && title === 'yugoslavia'
    if (e.id === 'bohemia') return p.owner === 'germany' && title === 'czechoslovakia'
    if (e.id === 'korea') return ['japan', 'usa', 'ussr'].includes(p.owner) && title === 'japan'
    if (e.id === 'austria-free')
      return ['ussr', 'uk', 'usa', 'france'].includes(p.owner) && title === 'germany'
    if (e.id === 'rsi') return p.owner === 'germany' && title === 'italy'
    if (e.id === 'moscow-peace') return title === 'finland' && ['finland', 'ussr'].includes(p.owner)
    if (e.kind === 'annex') return title === e.to && [e.from, e.to].includes(p.owner)
    return p.owner === e.to && title === e.to
  })
}
export function legalize(g: Game, loser: string, winner: string) {
  for (const [key, owner] of Object.entries(g.chronicle!.titles)) {
    if (owner === loser && g.provinces[+key].owner === winner) delete g.chronicle!.titles[+key]
  }
}
function found(g: Game, e: Chapter, land: number[]) {
  const id = e.from,
    capital = nation[id].capital
  const c = (g.countries[id] = government())
  for (const i of land) transfer(g, i, id)
  Object.assign(g.provinces[capital].build, { barracks: 1 })
  const chief = makeCommander(g, id, capital, '1. Ordu')
  const first = g.units.length
  for (let n = 0; n < Math.min(e.kind === 'civil' ? 8 : 4, Math.max(1, Math.ceil(land.length / 3))); n++)
    birth(g, id, capital, 'infantry').commander = chief.id
  assignSquads(g, first)
  if (e.kind === 'civil') beginWar(g, id, e.to)
  if (e.kind === 'puppet') {
    c.master = 'germany'
    if (!allied(g, id, c.master)) g.alliances.push([id, c.master])
  }
  if (e.id === 'rsi') beginWar(g, id, 'italy')
}
export function implementLand(g: Game, e: Chapter) {
  const land = available(g, e)
  if (creates(e)) found(g, e, land)
  else if (e.kind === 'annex') {
    absorb(g, e.to, e.from)
    legalize(g, e.to, e.from)
  } else
    for (const i of land) {
      const { lat, lon } = coordinates(regions[i])
      const owner =
        e.id === 'korea'
          ? lat >= 38
            ? 'ussr'
            : 'usa'
          : e.id === 'poland-partition'
            ? lon > 23.8
              ? 'ussr'
              : 'germany'
            : e.from
      transfer(g, i, owner, e.kind === 'occupation')
    }
  updateIncome(g)
  return land.length
}

// A defeated country's AI peace conference can choose temporary military
// districts. Only the victor's forces and actual co-belligerents qualify.
export function occupyAfterDefeat(g: Game, loser: string, winner: string) {
  if (!g.chronicle || !['germany', 'japan'].includes(loser)) return false
  const participants = g.chronicle.defeats?.[loser]?.opponents ?? []
  const eligible = (x: string) => participants.includes(x) && g.countries[x] && !g.countries[x].fallen
  const seats = ['ussr', 'usa', 'france', 'uk'].filter(eligible)
  if (!seats.includes(winner) || seats.length < 2) return false
  for (const r of regions) {
    const p = g.provinces[r.id]
    if (p.owner !== loser && !(seats.includes(p.owner) && g.chronicle.titles[r.id] === loser)) continue
    const { lat, lon } = coordinates(r)
    let occupant = winner
    if (loser === 'germany') occupant = lon > 11.5 ? 'ussr' : lat >= 51 ? 'uk' : lon < 8.3 ? 'france' : 'usa'
    else if (lon > 124.2 && lon < 130 && lat > 33 && lat < 43) occupant = lat >= 38 ? 'ussr' : 'usa'
    else occupant = lat > 46 ? 'ussr' : 'usa'
    transfer(g, r.id, eligible(occupant) ? occupant : winner, true)
  }
  g.settlements = g.settlements.filter((s) => s.loser !== loser)
  updateIncome(g)
  return true
}
