import {
  BufferGeometry,
  Float32BufferAttribute,
  Color,
  IcosahedronGeometry,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  RepeatWrapping,
} from 'three'
import { Kit, pi, type Vec } from '../models/geometry'

const tau = pi * 2
function triangles() {
  const xyz: number[] = [],
    rgb: number[] = []
  return {
    vertex(v: Vec, c: Color) {
      xyz.push(...v)
      rgb.push(c.r, c.g, c.b)
    },
    finish() {
      const geo = new BufferGeometry()
      geo.setAttribute('position', new Float32BufferAttribute(xyz, 3))
      geo.setAttribute('color', new Float32BufferAttribute(rgb, 3))
      geo.computeVertexNormals()
      return geo
    },
  }
}

// Continuous folded ridges. Each sector shares its corner with the next,
// including at the irregular snow line. Outer scree breaks up the silhouette.
export function summit(snow: boolean) {
  const rock = triangles()
  const sides = 16
  const girth = [
    0.58, 0.44, 0.49, 0.38, 0.51, 0.42, 0.57, 0.49, 0.39, 0.45, 0.6, 0.38, 0.59, 0.39, 0.55, 0.37,
  ]
  const rings = [0, 0.17, 0.48, 0.71, 0.9, 1]
  function corner(level: number, index: number): Vec {
    const i = index % sides
    const top = rings[level]
    const h =
      level === 0 || level === 5
        ? top
        : top + (0.04 + 0.053 * (level === 3 ? 1 : 0)) * Math.cos(i * 3.71 + level * 7.18)
    const a = (tau * i) / sides + 0.077 * Math.sin(i * 14.07 + level)
    const r = girth[i] * Math.pow(1 - h, 0.81) * (1 + 0.12 * Math.sin(i * 7 + level * 4.5))
    return [Math.cos(a) * r + 0.081 * h, h - 0.5, Math.sin(a) * r - 0.05 * h]
  }
  for (let i = 0; i < sides; i++) {
    const slab = new Color(i % 4 === 0 ? '#9c876e' : i % 3 === 0 ? '#948d7c' : '#77777b')
    const wall = new Color(i % 3 === 0 ? '#c4ba9f' : '#a9a69e')
    const stone = [new Color('#635d46'), slab, wall, slab, wall, new Color('#dfd3bb')]
    for (let l = 0; l < 5; l++) {
      const ice = snow && l >= 3
      const low = ice ? new Color(l === 3 ? '#b3bfcd' : '#e5e8ef') : stone[l]
      const high = ice ? new Color(l === 3 ? '#e5e8ef' : '#fffcee') : stone[l + 1]
      const a = corner(l, i),
        b = corner(l, i + 1),
        c = corner(l + 1, i),
        d = corner(l + 1, i + 1)
      rock.vertex(a, low)
      rock.vertex(c, high)
      rock.vertex(b, low)
      if (l < 4) {
        rock.vertex(b, low)
        rock.vertex(c, high)
        rock.vertex(d, high)
      }
    }
  }
  return rock.finish()
}

// A shared fir with staggered whorls and drooping, irregular bough tips.
// Downward faces are shaded so walking below a tree never reveals an empty cone.
export function spruce() {
  const fir = triangles()
  const deep = new Color(0.21, 0.35, 0.4)
  for (let level = 0; level < 4; level++) {
    const n = level === 3 ? 7 : 11
    const light = new Color(0.88 + level * 0.24, 0.88 + level * 0.157, 0.81 + level * 0.047)
    const inner = new Color(0.53 + level * 0.135, 0.68 + level * 0.117, 0.74 + level * 0.04)
    const y = -0.44 + level * 0.206
    const r = 0.54 - 0.087 * level
    const tip: Vec = [0, Math.min(0.5, y + 0.406), 0]
    const core: Vec = [0, y + 0.022, 0]
    const branch = (index: number): Vec => {
      const j = index % n,
        a = (tau * j) / n + level * 1.79
      const w = r * (j % 2 === 0 ? 0.98 : 0.69) * (1 + 0.084 * Math.cos(j * 3 + level * 8))
      return [w * Math.sin(a), y - (j % 2 === 0 ? 0.05 : -0.039) + 0.02 * Math.cos(j * 1.82), w * Math.cos(a)]
    }
    for (let j = 0; j < n; j++) {
      const a = branch(j),
        b = branch(j + 1)
      fir.vertex(a, j % 2 === 0 ? light : inner)
      fir.vertex(b, j % 2 === 0 ? inner : light)
      fir.vertex(tip, level === 3 ? light : deep)
      fir.vertex(b, deep)
      fir.vertex(a, deep)
      fir.vertex(core, deep)
    }
  }
  return fir.finish()
}

export function broadleaf() {
  const k = new Kit(false)
  for (let i = 0; i < 5; i++) {
    const a = i * 2.39
    const trunk = i === 4
    const r = trunk ? 0.32 : 0.278 + 0.025 * Math.cos(i * 2)
    k.add(
      new IcosahedronGeometry(1),
      '#ffffff',
      trunk ? [0, 0.15, 0] : [0.24 * Math.cos(a), -0.146 + 0.13 * Math.sin(i * 1.7), 0.225 * Math.sin(a)],
      [a, 0, -a],
      [r, r * 1.11, r],
    )
  }
  for (let i = 0; i < k.colors.length; i += 3) {
    const t = Math.max(0, k.positions[i + 1] + 0.5)
    const fleck = 0.892 + 0.18 * Math.cos(k.positions[i] * 33 + k.positions[i + 2] * 19)
    k.colors[i] = (0.247 + t * 1.495) * fleck
    k.colors[i + 1] = (0.43 + t * 1.025) * fleck
    k.colors[i + 2] = (0.56 + t * 0.432) * fleck
  }
  return k.finish()
}

// A small, filtered, repeatable tile adds stone flecks, mortar variation and
// leaf mottling in close shots. The shared mip chain avoids moiré at a distance.
function grain() {
  const n = 128,
    pixels = new Uint8Array(n * n * 4)
  let seed = 612931
  const sample = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 8) / 16777216
  const noise = new Float32Array(n * n)
  for (const step of [1, 2, 4, 8, 16]) {
    const m = n / step
    const field = Float32Array.from({ length: m * m }, sample)
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const u = x / step,
          v = y / step,
          i = Math.floor(u),
          j = Math.floor(v),
          a = u - i,
          b = v - j
        const lerp = (row: number) => (1 - a) * field[row * m + i] + a * field[row * m + ((i + 1) % m)]
        noise[x + y * n] += ((1 - b) * lerp(j) + b * lerp((j + 1) % m) - 0.5) * (step === 1 ? 102 : 43)
      }
  }
  for (let i = 0; i < noise.length; i++) {
    const ink = Math.max(48, Math.min(255, 206 + noise[i]))
    pixels.set([ink, ink, ink, 255], i * 4)
  }
  const texture = new DataTexture(pixels, n, n)
  texture.wrapS = texture.wrapT = RepeatWrapping
  texture.magFilter = LinearFilter
  texture.minFilter = LinearMipmapLinearFilter
  texture.generateMipmaps = texture.needsUpdate = true
  return texture
}
export const weathering = grain()

// Project on the face's dominant plane. No shader derivatives, extra draw
// calls, or textures streamed from the network.
export function project(geo: BufferGeometry, ratio = 1) {
  const p = geo.getAttribute('position'),
    norm = geo.getAttribute('normal')
  const uv = new Float32Array(p.count * 2)
  for (let i = 0; i < p.count; i++) {
    const x = Math.abs(norm.getX(i)),
      y = Math.abs(norm.getY(i)),
      z = Math.abs(norm.getZ(i))
    uv[i * 2] = x > y && x > z ? p.getZ(i) : p.getX(i)
    uv[i * 2 + 1] = y > x && y > z ? p.getZ(i) * ratio : p.getY(i)
  }
  geo.setAttribute('uv', new Float32BufferAttribute(uv, 2))
}
