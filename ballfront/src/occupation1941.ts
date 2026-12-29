import { balkanOwner } from './balkan-map'
import { easternOwner } from './eastern1941'
import { coordinates, height, width, regions, states1941, capitalName, nation } from './atlas'
import type { Game, Region } from './contract'

// The unoccupied zone followed a winding line from the Basque frontier via
// Mont-de-Marsan, Libourne, Confolens, Le Blanc, Vierzon, Moulins and the Jura.
// Clip by district centres so captures, ground routes and saves keep their IDs.
const unoccupied = [
  [-1.42, 42.7],
  [-1.23, 43.15],
  [-0.78, 43.49],
  [-0.51, 43.89],
  [-0.22, 44.55],
  [-0.19, 44.91],
  [0.16, 45.35],
  [0.66, 46.01],
  [0.71, 46.48],
  [1.07, 46.63],
  [1.77, 47.12],
  [2.06, 47.22],
  [2.43, 47.08],
  [2.92, 46.84],
  [3.33, 46.55],
  [3.98, 46.47],
  [4.85, 46.78],
  [5.37, 47.08],
  [6.12, 46.58],
  [8, 46.35],
  [8, 42],
  [-1.42, 42],
]
function freeZone(x: number, y: number) {
  let inside = false
  for (let i = 0, j = unoccupied.length - 1; i < unoccupied.length; j = i++) {
    const [a, b] = unoccupied[i],
      [c, d] = unoccupied[j]
    if (b > y !== d > y && x < a + ((c - a) * (y - b)) / (d - b)) inside = !inside
  }
  return inside
}
export function westernOwner(r: Region) {
  const { lon } = coordinates(r)
  const { lat } = coordinates(r)
  if (r.home === 'france') {
    if (r.province === 'İskenderun Sancağı') return 'turkey'
    // Allied advance into the Levant, including Damascus (21 June).
    if (lon > 35 && lat < 33.6) return 'uk'
    if (lat < 41 || lon > 8 || freeZone(lon, lat)) return 'vichy'
    return 'germany'
  }
  if (r.home === 'czechoslovakia') {
    if (r.province === 'Podkarpatská Rus') return 'hungary'
    // The First Vienna Award did not cede Bratislava. Its own sector can
    // sit south of the coarse latitude used for the rest of the frontier.
    if (r.id === nation.slovakia.capital) return 'slovakia'
    if (r.province === 'Slovensko') return lat < 48.32 ? 'hungary' : 'slovakia'
    return 'germany'
  }
  return r.home
}

const transylvania = new Set([
  'Satu Mare',
  'Maramures',
  'Bistrita-Nasaud',
  'Salaj',
  'Bihor',
  'Cluj',
  'Mures',
  'Harghita',
  'Covasna',
])

export function northTransylvania(r: Region) {
  return r.home === 'romania' && transylvania.has(r.province ?? '')
}

// Use the same sector ownership for online previews, new games and post-war settlements.
// The key is the old administration, the value is the default occupier after partition.
export const administrations: Record<string, string> = {
  austria: 'germany',
  czechoslovakia: 'germany',
  poland: 'germany',
  france: 'germany',
  belgium: 'germany',
  netherlands: 'germany',
  luxembourg: 'germany',
  denmark: 'germany',
  norway: 'germany',
  iceland: 'uk',
  estonia: 'ussr',
  latvia: 'ussr',
  lithuania: 'ussr',
  yugoslavia: 'germany',
  albania: 'italy',
  greece: 'italy',
}
export const owners1941 = regions.map((r) => {
  if (r.home === 'france' || r.home === 'czechoslovakia') return westernOwner(r)
  if (northTransylvania(r)) return 'hungary'
  const owner = easternOwner(r) ?? balkanOwner(r)
  return administrations[owner] ?? owner
})
export function homeland(g: Game, r: Region) {
  return g.chronicle
    ? (g.chronicle.titles[r.id] ?? g.provinces[r.id].owner)
    : g.countries.vichy
      ? owners1941[r.id]
      : r.home
}
export const cities1941: Region[] = [
  ...states1941.map((n) => ({ ...regions[n.capital], capital: true, city: capitalName(n.id) })),
  ...regions
    .filter((r) => r.city && !states1941.some((n) => n.capital === r.id))
    .map((r) => (r.capital && administrations[r.home] ? { ...r, capital: undefined } : r)),
].sort((a, b) => Number(!!b.capital) - Number(!!a.capital))
