import { useSyncExternalStore } from 'react'
import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Mesh,
  MeshStandardMaterial,
  Uint8BufferAttribute,
} from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

// A shared Blender kit, painted by regiment. One shell, one piece of
// headgear and one pair of animated eyes per sentry, regardless of detail.
type Profile = '' | 'Ridge' | 'Broad' | 'Skirt'
type Uniform = [Profile, string, string]
export const uniforms: Record<string, Uniform> = {
  turkey: ['', '#6c7954', '#b52631'],
  germany: ['Skirt', '#53635e', '#222d34'],
  france: ['Ridge', '#5b7380', '#294474'],
  uk: ['Broad', '#807654', '#a62c38'],
  italy: ['', '#667165', '#ac2436'],
  ussr: ['', '#69784b', '#bc2728'],
  poland: ['', '#7f7854', '#bb2243'],
  czechoslovakia: ['', '#717a62', '#264585'],
  yugoslavia: ['Ridge', '#637764', '#344c88'],
  spain: ['Skirt', '#827356', '#782b63'],
  portugal: ['Broad', '#607059', '#136643'],
  romania: ['Ridge', '#5d704f', '#2c5084'],
  hungary: ['Skirt', '#76744f', '#715045'],
  bulgaria: ['Skirt', '#737a5a', '#227554'],
  greece: ['', '#798769', '#1c569e'],
  albania: ['', '#58665c', '#9e2828'],
  austria: ['Skirt', '#666759', '#c92d31'],
  switzerland: ['Skirt', '#596959', '#b43134'],
  belgium: ['Ridge', '#736b48', '#27232d'],
  netherlands: ['', '#617556', '#e6842b'],
  luxembourg: ['Ridge', '#687577', '#379bcc'],
  denmark: ['Skirt', '#64755d', '#b12a36'],
  norway: ['Broad', '#697975', '#233f72'],
  sweden: ['', '#687d83', '#15668a'],
  finland: ['Skirt', '#718080', '#315685'],
  estonia: ['Skirt', '#576556', '#438ac9'],
  latvia: ['Skirt', '#716c4e', '#912b41'],
  lithuania: ['Skirt', '#707c4f', '#15805a'],
  ireland: ['Skirt', '#5d6951', '#158951'],
  iceland: ['Broad', '#64727c', '#1d57a2'],
  egypt: ['Broad', '#b59b70', '#0c8159'],
  iran: ['Ridge', '#8e825a', '#258951'],
  iraq: ['Broad', '#a79471', '#334137'],
  transjordan: ['Broad', '#c1a475', '#b52c35'],
  saudi: ['Broad', '#beaa86', '#147244'],
  vichy: ['Ridge', '#626f5b', '#ad453e'],
  slovakia: ['', '#637052', '#bc2539'],
  croatia: ['Skirt', '#64725f', '#a8312a'],
}

export async function decodeKit(data: ArrayBuffer) {
  const { scene } = await new GLTFLoader().parseAsync(data, '')
  scene.updateMatrixWorld(true)
  // All panels are indexed and use the same unit axes. Only their pigment
  // varies between countries. Keep the heavy buffers shared per silhouette.
  const panels = new Map<string, { geometry: BufferGeometry; material: MeshStandardMaterial }>()
  scene.traverse((mesh) => {
    if (!(mesh instanceof Mesh) || !(mesh.material instanceof MeshStandardMaterial)) return
    const g = mesh.geometry as BufferGeometry
    g.applyMatrix4(mesh.matrixWorld).translate(0, -0.43, 0)
    panels.set(mesh.name, { geometry: g, material: mesh.material })
  })
  function panel(name: string) {
    const item = panels.get(name)
    if (!item) throw new Error('Missing field kit part: ' + name)
    return item
  }
  const body = panel('Body').geometry
  const pos = body.getAttribute('position')
  const uv = new Float32BufferAttribute(new Float32Array(pos.count * 2), 2)
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / 0.86 + 0.5, pos.getY(i) / 0.86 + 0.5)
  body.setAttribute('uv', uv)
  body.name = 'Porcelain'

  function sections(prefix: string) {
    const sections = [...panels.keys()].filter((name) => name.startsWith(prefix + '_'))
    if (!sections.length) throw new Error('Missing uniform: ' + prefix)
    return sections
  }
  function template(name: string, parts: string[]) {
    const sections = parts.map(panel)
    const shape = mergeGeometries(sections.map((p) => p.geometry))
    const count = shape.getAttribute('position').count
    const polish = new Uint8BufferAttribute(new Uint8Array(count * 2), 2, true)
    const original = new Uint8BufferAttribute(new Uint8Array(count * 3), 3, true)
    let cursor = 0
    const runs = sections.map(({ geometry, material }, index) => {
      const first = cursor
      const end = first + geometry.getAttribute('position').count
      const eye = parts[index].startsWith('Eye_')
      const color = material.color
      const finish = eye ? 0.46 : Math.min(0.92, 1 - material.roughness + material.metalness * 0.2)
      for (; cursor < end; cursor++) {
        // The cool lower half makes the inlay read as domed glass.
        const glaze = eye ? Math.max(0, Math.min(1, 0.46 - shape.attributes.position.getY(cursor) * 5)) : 0
        original.setXYZ(
          cursor,
          color.r * (1 - 0.23 * glaze),
          color.g * (1 - 0.07 * glaze),
          eye ? 0.944 : color.b,
        )
        polish.setXY(cursor, finish, 0.3)
      }
      return { first, end, panel: parts[index] }
    })
    shape.setAttribute('polish', polish)
    shape.setAttribute('color', original)
    shape.name = name
    shape.computeBoundingSphere()
    return (dyes?: Record<string, Color>) => {
      if (!dyes) return shape
      const variant = new BufferGeometry()
      variant.name = name
      variant.index = shape.index
      variant.boundingSphere = shape.boundingSphere
      const ink = original.clone()
      for (const run of runs) {
        const color = dyes[run.panel]
        if (color) for (let i = run.first; i < run.end; i++) ink.setXYZ(i, color.r, color.g, color.b)
      }
      for (const key of ['position', 'normal', 'polish']) variant.setAttribute(key, shape.getAttribute(key))
      variant.setAttribute('color', ink)
      return variant
    }
  }
  const gaze = template('Inlaid eyes', ['Rim_L', 'Rim_R', 'Eye_L', 'Eye_R'])()
  // The rifle and its accessories share the original hand pivot in Models.
  const rifle = template('Field gear', sections('Infantry'))().translate(-0.39, 0.114, -0.162)
  const regalia = template('Dress uniform', [...sections('Officer'), ...sections('OfficerCoat')])
  const command = new Map<string, BufferGeometry>()
  const gear = new Map<string, BufferGeometry>()
  const profiles = new Map<Profile, ReturnType<typeof template>>()
  function commander(country: string) {
    if (!command.has(country)) {
      const [, tint, emblem] = uniforms[country] ?? uniforms.turkey
      const facings = new Color(emblem)
      const variant = regalia({
        Officer_Cockade: facings,
        OfficerCoat_Cockade: facings,
        Officer_Serge: new Color('#1e3856').lerp(new Color(tint), 0.21),
        Officer_Satin: new Color('#405f86').lerp(new Color(tint), 0.31),
      })
      variant.name += ' ' + country
      command.set(country, variant)
    }
    return command.get(country)!
  }
  function helmet(country: string) {
    const [profile, tint, enamel] = uniforms[country] ?? uniforms.turkey
    if (!gear.has(country)) {
      const shell = profile + 'Helmet'
      if (!profiles.has(profile)) {
        profiles.set(
          profile,
          template('Field helmet', [
            shell,
            profile + 'RolledEdge',
            profile === 'Ridge' ? 'Comb' : 'Crown',
            'ChinBand',
            'Piping',
            'Badge',
            'BadgeStar',
            'BadgeRim',
            'Studs',
            'Vents',
            'VentCores',
            ...sections('Kit'),
          ]),
        )
      }
      const color = new Color(tint)
      const variant = profiles.get(profile)!({ [shell]: color, Comb: color, Badge: new Color(enamel) })
      variant.name += ' ' + country
      gear.set(country, variant)
    }
    return gear.get(country)!
  }
  const staff = template('Regimental colours', sections('Standard'))()
  return { body, gaze, helmet, commander, rifle, staff }
}

let kit: Awaited<ReturnType<typeof decodeKit>> | undefined
let loading: Promise<void> | undefined
const observers = new Set<() => void>()
function subscribe(refresh: () => void) {
  if (!loading) {
    const url = new URL('./assets/field-kit.glb', import.meta.url)
    loading = fetch(url)
      .then((response) => {
        if (!response.ok) throw new Error(String(response.status))
        return response.arrayBuffer()
      })
      .then(decodeKit)
      .then((value) => {
        kit = value
        for (const listener of observers) listener()
        observers.clear()
      })
      .catch((error) => {
        // Keep the lightweight procedural version even if the network drops.
        console.warn('Ballfront field kit', error)
      })
  }
  if (!kit) observers.add(refresh)
  return () => {
    observers.delete(refresh)
  }
}
const none = () => () => {}
export function useFieldKit(enabled: boolean) {
  return useSyncExternalStore(enabled ? subscribe : none, () => (enabled ? kit : undefined))
}
