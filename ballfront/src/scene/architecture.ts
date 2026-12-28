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

export function townStyle(r: Pick<Region, 'home' | 'city' | 'capital'>) {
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
