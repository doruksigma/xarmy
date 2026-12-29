import { useSyncExternalStore } from 'react'
import { Mesh, type BufferGeometry } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { Region } from '../contract'

// The Blender scene has an editing layout. Its object transforms are only for
// that contact sheet. The web atlas places each mesh in its own local units.
export const miniatures = [
  'Townhouse',
  'Mansard',
  'Konak',
  'Campanile',
  'Mosque',
  'Cathedral',
  'Ironworks',
  'Barracks',
  'Lighthouse',
  'Aerodrome',
  'Viaduct',
  'Bastion',
  'Fir',
  'Orchard',
  'Foothills',
  'Glacier',
  'Pagoda',
  'Machiya',
  'Stupa',
  'Durbar',
  'Adobe',
  'Kasbah',
  'Mission',
  'Capitol',
  'Deco',
  'Stilts',
  'Tukul',
  'GreatCourt',
  'Palm',
  'Acacia',
] as const
export type Miniature = (typeof miniatures)[number]
export type Architecture = Record<Miniature, BufferGeometry>

export async function decodeArchitecture(data: ArrayBuffer) {
  const { scene } = await new GLTFLoader().parseAsync(data, '')
  const result = {} as Architecture
  for (const name of miniatures) {
    const item = scene.getObjectByName(name)
    if (
      !(item instanceof Mesh) ||
      !item.geometry.hasAttribute('color') ||
      !item.geometry.hasAttribute('normal')
    )
      throw new Error('Missing painted miniature: ' + name)
    result[name] = item.geometry
  }
  return result
}

let architecture: Architecture | undefined
let loading: Promise<void> | undefined
const subscribers = new Set<() => void>()
function subscribe(refresh: () => void) {
  if (!architecture) subscribers.add(refresh)
  loading ??= fetch(new URL('../models/assets/architecture.glb', import.meta.url))
    .then((response) => {
      if (!response.ok) throw new Error(String(response.status))
      return response.arrayBuffer()
    })
    .then(decodeArchitecture)
    .then((library) => {
      architecture = library
      for (const update of subscribers) update()
    })
    .catch((err) => {
      // Fallback scenery remains complete if the asset could not be loaded.
      console.warn('Ballfront scenery', err)
      loading = undefined
    })
    .finally(() => subscribers.clear())
  return () => {
    subscribers.delete(refresh)
  }
}

const skip = () => () => {}
export function useArchitecture(enabled: boolean) {
  return useSyncExternalStore(enabled ? subscribe : skip, () => (enabled ? architecture : undefined))
}

// Select buildings from the cultural landscape at scenario start. Occupation
// changes political flags and borders, not the town's architectural history.
const southern = new Set(['turkey', 'egypt', 'iraq', 'iran', 'transjordan', 'saudi', 'albania'])
const eastern = new Set(['ussr', 'bulgaria', 'romania', 'yugoslavia', 'greece'])
const slate = new Set([
  'france',
  'belgium',
  'luxembourg',
  'germany',
  'uk',
  'austria',
  'netherlands',
  'denmark',
])

type Site = Pick<Region, 'home' | 'city' | 'capital'> & Partial<Pick<Region, 'x' | 'y'>>
const tropical = new Set([
  'brunei',
  'malaya',
  'indochina',
  'eastindies',
  'indonesia',
  'philippines',
  'siam',
  'vietnam',
  'tonga',
])
const orient = new Set(['china', 'japan', 'korea', 'mongolia', 'manchukuo', 'tannutuva'])
const highlands = new Set(['bhutan', 'tibet', 'nepal'])
const desert = new Set(['kuwait', 'afghanistan', 'xinjiang', 'oman', 'bahrain', 'trucial', 'qatar', 'yemen'])
const civicCentres = new Set([
  'Sydney',
  'Melbourne',
  'Wellington',
  'Auckland',
  'New York',
  'Toronto',
  'Chicago',
  'San Francisco',
  'Montréal',
  'Shanghai',
  'Şanghay',
  'Bombay',
  'Osaka',
  'Kalküta',
  'Pekin',
  'Seul',
  'Hong Kong',
  'Dakar',
  'Cezayir',
  'Timbuktu',
  'Rio de Janeiro',
  'Kazablanka',
  'Honolulu',
  'Port Moresby',
  'Singapur',
  'Rangoon',
  'Lagos',
  'Cape Town',
  'Hanoi',
  'Mexico City',
  'Lima',
  'Tunus',
])

// Colonies keep their regional architecture. Coordinates are projected once
// when instancing scenery, independent of the occupier or camera position.
function globalStyle(r: Site): [Miniature, Miniature] | undefined {
  const lon = (r.x ?? 180) - 180,
    lat = 85 - (r.y ?? 85)
  if (lon < -30 || (lon > 170 && lat > 49 && r.home === 'usa')) {
    if (lon < -135 && lat < 31) return ['Stilts', 'Capitol']
    if (lat > 49 && r.home === 'denmark') return ['Mansard', 'Campanile']
    if (lat > 24 && ['usa', 'canada', 'newfoundland'].includes(r.home)) {
      return ['Mansard', r.capital ? 'Capitol' : 'Deco']
    }
    return ['Mission', r.capital ? 'Capitol' : 'Campanile']
  }
  if (r.home === 'newzealand' || (r.home === 'australia' && lat < -10)) {
    return ['Townhouse', 'Capitol']
  }
  if (tropical.has(r.home) || (lon > 90 && lat < 24)) {
    if (lon > 125) return ['Stilts', 'Capitol']
    if (['brunei', 'malaya', 'eastindies', 'indonesia'].includes(r.home)) return ['Stilts', 'Mosque']
    return ['Stilts', r.home === 'vietnam' ? 'Pagoda' : 'Stupa']
  }
  if (highlands.has(r.home)) return ['Adobe', 'Stupa']
  if (r.home === 'india') return ['Adobe', 'Durbar']
  if (desert.has(r.home)) return ['Adobe', 'Mosque']
  if (orient.has(r.home) || (lon > 108 && lat < 45)) return ['Machiya', 'Pagoda']
  if (lon > -30 && lon < 57 && lat < 36 && r.x != null) {
    if (r.home === 'southafrica' || lat < -28) return ['Mission', 'Capitol']
    if (lon > 42 && lat < -10) return ['Stilts', 'Campanile']
    if (lat > 18) return ['Adobe', lon < 26 ? 'Kasbah' : 'Mosque']
    if (lat > 7 && lon < 25) return ['Tukul', 'GreatCourt']
    if (r.home === 'ethiopia') return ['Tukul', 'Cathedral']
    return ['Tukul', lat < -5 ? 'Campanile' : 'Capitol']
  }
}

export function treeStyle(r: Pick<Region, 'x' | 'y'>, world: boolean, pine: boolean): Miniature {
  if (world) {
    const lat = 85 - r.y,
      lon = r.x - 180
    if (lon > -19 && lon < 45 && lat > -28 && lat < 17 && Math.abs(lat) > 6) return 'Acacia'
    if (Math.abs(lat) < 26 || (lon > -15 && lon < 54 && lat > 20 && lat < 34)) return 'Palm'
  }
  return pine ? 'Fir' : 'Orchard'
}

export function townStyle(r: Site, world = false) {
  const local = world && globalStyle(r)
  if (local)
    return { house: local[0], landmark: r.capital || civicCentres.has(r.city ?? '') ? local[1] : undefined }
  const ottoman = southern.has(r.home)
  const landmark: Miniature | undefined =
    r.capital || ['İstanbul', 'Edirne', 'Bursa', 'Konya', 'Leningrad', 'Kiev'].includes(r.city ?? '')
      ? ottoman
        ? 'Mosque'
        : eastern.has(r.home)
          ? 'Cathedral'
          : 'Campanile'
      : undefined
  const house: Miniature = ottoman ? 'Konak' : slate.has(r.home) ? 'Mansard' : 'Townhouse'
  return { landmark, house }
}
