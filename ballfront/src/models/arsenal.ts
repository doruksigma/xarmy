import { useSyncExternalStore } from 'react'
import { BufferAttribute, Mesh, type BufferGeometry } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { Kind } from '../contract'

const bodies = [
  'motor',
  'tank',
  'heavy',
  'artillery',
  'fighter',
  'bomber',
  'destroyer',
  'battleship',
  'submarine',
] as const
type Part = 'tankCannon' | 'turret' | 'propeller'

// One indexed draw per moving part. The opaque Blender paints pack surface
// gloss in COLOR_0.a, which must not be fed to Three as transparency.
export async function decodeArsenal(data: ArrayBuffer) {
  const { scene } = await new GLTFLoader().parseAsync(data, '')
  const geometries = new Map<string, BufferGeometry>()
  for (const key of [...bodies, 'propeller', 'turret', 'turretHeavy', 'tankCannon', 'tankCannonHeavy']) {
    const mesh = scene.getObjectByName(key)
    if (!(mesh instanceof Mesh)) throw Error('Missing miniature: ' + key)
    const g: BufferGeometry = mesh.geometry
    const src = g.getAttribute('color')
    if (
      !(src instanceof BufferAttribute && src.array instanceof Uint8Array && src.normalized) ||
      src.itemSize !== 4 ||
      src.count !== g.getAttribute('position').count
    )
      throw Error('Missing surface paint: ' + key)
    // Split the packed paint once. Avoid normalizing and then rounding every
    // component back to bytes on the main thread as the GLB arrives.
    const color = new Uint8Array(src.count * 3)
    const polish = new Uint8Array(src.count * 2)
    const hull = key === 'heavy' || key === 'tank' ? 255 : 0
    for (let i = 0; i < src.count; i++) {
      color[3 * i] = src.array[4 * i]
      color[3 * i + 1] = src.array[4 * i + 1]
      color[3 * i + 2] = src.array[4 * i + 2]
      polish[2 * i] = src.array[4 * i + 3]
      polish[2 * i + 1] = hull
    }
    g.setAttribute('color', new BufferAttribute(color, 3, true))
    g.setAttribute('polish', new BufferAttribute(polish, 2, true))
    g.name = key
    geometries.set(key, g)
    mesh.material.dispose()
  }
  return {
    vehicle: (kind: Kind) => geometries.get(kind),
    extra: (part: Part, heavy = false) =>
      geometries.get(part + (heavy && part !== 'propeller' ? 'Heavy' : '')),
  }
}

let arsenal: Awaited<ReturnType<typeof decodeArsenal>> | undefined
let loading: Promise<void> | undefined
const listeners = new Set<() => void>()
function subscribe(listener: () => void) {
  if (!arsenal) listeners.add(listener)
  loading ??= fetch(new URL('./assets/arsenal.glb', import.meta.url))
    .then((response) => {
      if (!response.ok) throw Error(String(response.status))
      return response.arrayBuffer()
    })
    .then(decodeArsenal)
    .then((models) => {
      arsenal = models
      for (const refresh of listeners) refresh()
      listeners.clear()
    })
    .catch((error) => {
      // Unaffected gameplay: the low-cost procedural fleet is always available.
      console.warn('Ballfront arsenal', error)
      listeners.clear()
    })
  return () => {
    listeners.delete(listener)
  }
}
const noop = () => () => {}
export function useArsenal(enabled: boolean) {
  return useSyncExternalStore(enabled ? subscribe : noop, () => (enabled ? arsenal : undefined))
}
