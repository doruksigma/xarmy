import { useSyncExternalStore } from 'react'
import { BufferGeometry, Float32BufferAttribute, Mesh, Uint8BufferAttribute } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { Kit, brass, gold, black, white } from './geometry'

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
  const part = (name: string): BufferGeometry => {
    const mesh = scene.getObjectByName(name)
    if (!(mesh instanceof Mesh)) throw new Error('Missing field kit part: ' + name)
    return mesh.geometry.clone().applyMatrix4(mesh.matrixWorld).translate(0, -0.43, 0)
  }
  const body = part('Body')
  const pos = body.getAttribute('position')
  const uv = new Float32BufferAttribute(new Float32Array(pos.count * 2), 2)
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / 0.86 + 0.5, pos.getY(i) / 0.86 + 0.5)
  body.setAttribute('uv', uv)
  body.name = 'Porcelain'
  const eyes = new Kit()
  for (const side of ['L', 'R']) {
    eyes.add(part('Rim_' + side), '#101922', [0, 0, 0])
    eyes.add(part('Eye_' + side), '#fffaf1', [0, 0, 0])
  }
  const gaze = eyes.finish()
  gaze.name = 'Inlaid eyes'
  const gear = new Map<string, BufferGeometry>()
  // Keep only one copy of the dense positions and normals per profile.
  const templates = new Map<Profile, BufferGeometry>()
  function helmet(country: string) {
    const [profile, tint, enamel] = uniforms[country] ?? uniforms.turkey
    if (!gear.has(country)) {
      const k = new Kit()
      const add = (n: string, ink: string) => k.add(part(n), ink, [0, 0, 0])
      add(profile + 'Helmet', tint)
      add(profile + 'RolledEdge', '#303936')
      if (profile === 'Ridge') add('Comb', tint)
      else add('Crown', '#3c4941')
      add('ChinBand', '#69432e')
      add('Piping', brass)
      add('Badge', enamel)
      add('BadgeStar', white)
      add('BadgeRim', gold)
      add('Studs', brass)
      add('Vents', '#503d35')
      add('VentCores', black)
      const g = k.finish()
      g.name = 'Field helmet ' + country
      const copy = templates.get(profile)
      if (!copy) templates.set(profile, g)
      else for (const key of ['normal', 'position', 'polish']) g.setAttribute(key, copy.getAttribute(key))
      g.setAttribute(
        'color',
        new Uint8BufferAttribute(
          k.colors.map((v) => Math.round(v * 255)),
          3,
          true,
        ),
      )
      gear.set(country, g)
    }
    return gear.get(country)!
  }
  return { body, gaze, helmet }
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
