// Small-scale scenery is built once in local space. Each colour, detail
// and baked contact gradient is carried by the vertices of an instance.
import {
  BufferGeometry,
  CircleGeometry,
  Color,
  ConeGeometry,
  DataTexture,
  Float32BufferAttribute,
  LinearFilter,
  LinearMipmapLinearFilter,
  PlaneGeometry,
} from 'three'
import { Kit, pi } from '../models/geometry'

const cream = '#eedcb7',
  ash = '#5b5551',
  brass = '#dfa649',
  glass = '#2d4855'

// Recessed openings in a wall. Quads rather than boxes because the backs
// of the windows will never be visible. Face 0 is +Z and face 1 is +X.
function face(k: Kit, side: number, u: number, y: number, z: number, w: number, h: number, tint: string) {
  const a = (side * pi) / 2
  k.add(
    new PlaneGeometry(w, h),
    tint,
    [Math.sin(a) * z + Math.cos(a) * u, y, Math.cos(a) * z - Math.sin(a) * u],
    [0, a, 0],
  )
}

function shaded(k: Kit, height: number) {
  // Cool reflected skylight in the foundation and lower walls.
  for (let i = 0; i < k.colors.length; i += 3) {
    const occlusion = Math.min(1, Math.max(0, 1 - k.positions[i + 1] / height))
    k.colors[i] *= 1 - 0.53 * occlusion
    k.colors[i + 1] *= 1 - 0.46 * occlusion
    k.colors[i + 2] *= 1 - 0.32 * occlusion
  }
  return k.finish()
}

export function facade() {
  const k = new Kit(false)
  k.box('#837770', [0, 0.055, 0], [1.08, 0.11, 1.08])
  k.box('#513328', [0, 0.97, 0], [1.11, 0.054, 1.11])
  k.box('#f0cb96', [0, 0.93, 0], [1.04, 0.035, 1.04])
  k.box('#946548', [0, 0.225, 0.51], [0.22, 0.45, 0.05])
  k.box('#665345', [0, 0.43, 0.585], [0.36, 0.04, 0.23])
  k.box(cream, [0, 0.05, 0.59], [0.34, 0.08, 0.18])
  k.box('#a55739', [0.25, 1.19, -0.14], [0.135, 0.58, 0.15])
  k.box('#6d4939', [0.25, 1.483, -0.14], [0.17, 0.055, 0.18])
  for (let wall = 0; wall < 4; wall++) {
    for (const y of [0.295, 0.695])
      for (const u of [-0.316, 0, 0.316]) {
        if (wall === 0 && u === 0 && y < 0.4) continue
        face(k, wall, u, y, 0.505, 0.197, 0.241, cream)
        face(k, wall, u, y, 0.51, 0.157, 0.194, glass)
        face(k, wall, u + 0.024, y + 0.05, 0.516, 0.086, 0.048, '#8ba9af')
        face(k, wall, u, y - 0.095, 0.522, 0.216, 0.033, '#644f42')
      }
  }
  return shaded(k, 0.4)
}

export function belfry() {
  const k = new Kit(false)
  k.box('#e5c28b', [0, 0.48, 0], [0.88, 0.96, 0.88])
  k.box('#7b644f', [0, 0.064, 0], [1.02, 0.13, 1.02])
  for (const y of [0.52, 0.89]) {
    k.box('#9a7555', [0, y - 0.02, 0], [0.993, 0.03, 0.993])
    k.box(cream, [0, y, 0], [1.044, 0.032, 1.044])
  }
  for (let i = 0; i < 4; i++) {
    const a = (i * pi) / 2
    for (const x of [-0.16, 0.16]) face(k, i, x, 0.35, 0.445, 0.111, 0.18, glass)
    for (const x of [-0.375, 0.375]) face(k, i, x, 0.5, 0.445, 0.074, 0.86, cream)
    // Enameled clock dial with a dark bezel and separate hands.
    for (const [r, d, tint] of [
      [0.36, 0.449, '#243741'],
      [0.295, 0.456, '#fff1c4'],
    ] as const)
      k.add(
        new CircleGeometry(r, 16),
        tint,
        [Math.sin(a) * d, 0.708, Math.cos(a) * d],
        [0, a, 0],
        [1, 0.3, 1],
      )
    face(k, i, 0, 0.735, 0.464, 0.035, 0.067, glass)
    face(k, i, 0.057, 0.707, 0.465, 0.141, 0.012, glass)
  }
  k.add(new ConeGeometry(0.86, 0.476, 4).rotateY(pi / 4), '#376565', [0, 1.171, 0])
  k.cylinder('#876538', [0, 1.405, 0], 0.038, 0.053, 0.247, undefined, 6)
  k.cylinder(brass, [0, 1.525, 0], 0.041, 0.087, 0.062, undefined, 8)
  return shaded(k, 0.6)
}

export function foundry() {
  const k = new Kit(false)
  k.box('#954d35', [0, 0.114, 0], [1, 0.228, 0.29])
  k.box(ash, [0, 0.027, 0], [1.06, 0.044, 0.311])
  for (const side of [0, 2])
    for (let i = -3; i <= 3; i++) {
      const x = i * 0.142
      face(k, side, x, 0.144, 0.147, 0.092, 0.113, '#e8be8a')
      face(k, side, x, 0.144, 0.149, 0.078, 0.102, glass)
      face(k, side, x, 0.17, 0.151, 0.071, 0.033, '#85a3ab')
    }
  for (let i = -1; i <= 1; i++) {
    const x = i / 3
    k.box('#5d7072', [x, 0.242, 0], [0.34, 0.046, 0.321], [0, 0, 0.104])
    k.box('#39434a', [x + 0.13, 0.25, 0], [0.038, 0.063, 0.322])
  }
  for (const x of [-0.26, 0.27]) {
    const h = x < 0 ? 0.48 : 0.396
    k.cylinder('#ad5338', [x, h * 0.74, -0.03], 0.081, 0.117, h * 0.55, undefined, 9, [1, 1, 0.35])
    for (const y of [0.83, 0.94])
      k.cylinder(cream, [x, h * y, -0.03], 0.095, 0.099, 0.024, undefined, 9, [1, 1, 0.35])
    k.cylinder('#422f2a', [x, h * 1.012, -0.03], 0.097, 0.098, 0.016, undefined, 9, [1, 1, 0.35])
  }
  return shaded(k, 0.216)
}

export function airstrip() {
  const k = new Kit(false)
  k.box('#787168', [0, 0.014, 0], [0.26, 0.024, 0.98])
  k.box('#49494a', [0, 0.025, 0], [0.226, 0.019, 0.948])
  for (let i = -3; i <= 3; i++) k.box('#f0dab1', [0, 0.035, i * 0.098], [0.012, 0.003, 0.056])
  for (const sign of [-1, 1]) {
    for (let i = -2; i <= 2; i++) k.box(cream, [i * 0.034, 0.035, sign * 0.406], [0.019, 0.004, 0.066])
    k.box('#ab9b7f', [sign * 0.106, 0.035, 0], [0.009, 0.003, 0.921])
  }
  k.box('#b1a48b', [0.241, 0.065, 0.13], [0.18, 0.13, 0.25])
  k.box('#2d3640', [0.241, 0.059, 0.257], [0.156, 0.104, 0.009])
  k.cylinder('#687470', [0.241, 0.121, 0.13], 0.106, 0.106, 0.27, [pi / 2, 0, 0], 10, [1, 1, 0.55])
  k.box('#d4b783', [0.206, 0.11, -0.09], [0.079, 0.22, 0.074])
  k.box(glass, [0.206, 0.227, -0.09], [0.096, 0.047, 0.089])
  k.box(ash, [0.206, 0.26, -0.09], [0.116, 0.021, 0.113])
  k.cylinder('#20272b', [0.206, 0.32, -0.09], 0.004, 0.006, 0.12, undefined, 5)
  return shaded(k, 0.029)
}

export function harbour() {
  const k = new Kit(false)
  k.box('#684d3a', [0, 0.018, 0], [0.193, 0.075, 0.74])
  for (const d of [-1, 1]) {
    k.box('#ccab77', [d * 0.093, 0.063, 0], [0.018, 0.018, 0.743])
    for (let i = -2; i <= 2; i++) k.box('#382b20', [d * 0.095, 0.018, i * 0.163], [0.026, 0.138, 0.031])
  }
  k.box('#a1805f', [0, 0.058, 0], [0.165, 0.017, 0.738])
  k.cylinder('#f5dfb9', [0, 0.174, 0.26], 0.044, 0.073, 0.221, undefined, 10)
  for (const y of [0.145, 0.228]) {
    const r = 0.07 - (y - 0.14) * 0.126
    k.cylinder('#b74036', [0, y, 0.26], r - 0.005, r, 0.042, undefined, 10)
  }
  k.cylinder(ash, [0, 0.289, 0.26], 0.068, 0.068, 0.02, undefined, 10)
  k.cylinder('#ffe4a0', [0, 0.327, 0.26], 0.04, 0.04, 0.063, undefined, 8)
  k.cylinder('#ac302c', [0, 0.381, 0.26], 0.009, 0.061, 0.061, undefined, 10)
  for (const i of [-1, 1]) k.box('#a5623a', [i * 0.042, 0.098, -0.146 + i * 0.061], [0.069, 0.066, 0.064])
  return shaded(k, 0.097)
}

export function encampment() {
  const k = new Kit(false)
  k.box('#89735a', [0, 0.017, 0], [0.34, 0.036, 0.33])
  k.box('#757347', [0, 0.075, 0], [0.24, 0.09, 0.256])
  k.box('#302e25', [0, 0.086, 0.13], [0.09, 0.102, 0.017])
  for (const s of [-1, 1]) {
    k.box('#9a995d', [s * 0.066, 0.153, 0], [0.183, 0.013, 0.299], [0, 0, -s * 0.71])
    for (const i of [-1, 0, 1])
      k.box('#dbcc96', [s * 0.065, 0.16, i * 0.121], [0.182, 0.008, 0.012], [0, 0, -s * 0.71])
    k.box('#d7bc7d', [0, 0.117, s * 0.143], [0.012, 0.198, 0.012])
    k.box(ash, [s * 0.137, 0.054, 0.12], [0.058, 0.064, 0.069])
  }
  return shaded(k, 0.123)
}

export function pillbox() {
  const k = new Kit(false)
  k.cylinder('#817b72', [0, 0.47, 0], 0.205, 0.234, 0.94, undefined, 8, [1, 1, 0.57])
  k.cylinder('#4a4945', [0, 0.16, 0], 0.229, 0.24, 0.32, undefined, 8, [1, 1, 0.57])
  k.cylinder('#303133', [0, 0.77, 0], 0.213, 0.217, 0.145, undefined, 8, [1, 1, 0.57])
  k.cylinder('#a69c85', [0, 0.943, 0], 0.212, 0.233, 0.195, undefined, 8, [1, 1, 0.57])
  for (const s of [-1, 1])
    k.cylinder('#3c3e39', [s * 0.062, 0.778, 0.14], 0.014, 0.015, 0.156, [pi / 2, 0, 0], 6)
  return shaded(k, 0.68)
}

export function crossing() {
  const k = new Kit(false)
  k.box('#725e50', [0, 0.058, 0], [0.416, 0.031, 0.126])
  k.box('#cdad7f', [0, 0.075, 0], [0.411, 0.009, 0.119])
  for (const s of [-1, 1]) {
    k.box('#8c8171', [s * 0.133, 0.03, 0], [0.065, 0.06, 0.142])
    k.box('#62493b', [0, 0.119, s * 0.066], [0.42, 0.014, 0.012])
    for (let i = -2; i <= 2; i++) k.box(ash, [i * 0.095, 0.093, s * 0.066], [0.012, 0.051, 0.013])
  }
  return shaded(k, 0.083)
}

// Tactical LOD. Four elevations and a hipped roof share one 14-triangle
// instance. A tiny mipmapped strip gives the walls windows and cornices
// even on devices that skip the full Blender library.
export function cottage(slate: boolean) {
  const positions: number[] = [],
    colours: number[] = [],
    uv: number[] = []
  const brick = new Color('#fff0d6')
  const tile = new Color(slate ? '#506c83' : '#b65133')
  type Point = [number, number, number]
  const vertex = (p: Point, u: number, v: number, roof = false) => {
    const c = roof ? tile : brick
    const k = roof ? (p[1] > 0.8 ? 1.65 : 0.62) : p[1] ? 1.05 : 0.59
    positions.push(...p)
    colours.push(c.r * k, c.g * k, c.b * k)
    uv.push(u, v)
  }
  const eave = 0.68
  const corners: Point[] = [
    [-0.5, eave, 0.5],
    [0.5, eave, 0.5],
    [0.5, eave, -0.5],
    [-0.5, eave, -0.5],
  ]
  const left: Point = [-0.23, 1, 0],
    right: Point = [0.23, 1, 0]
  for (let i = 0; i < 4; i++) {
    const a = corners[i],
      b = corners[(i + 1) % 4]
    const footA: Point = [a[0], 0, a[2]],
      footB: Point = [b[0], 0, b[2]]
    vertex(footA, 0, 0)
    vertex(footB, 1, 0)
    vertex(b, 1, 0.71)
    vertex(footA, 0, 0)
    vertex(b, 1, 0.71)
    vertex(a, 0, 0.71)
    const ridge = b[0] < 0 ? left : right
    vertex(a, 0, 0.78, true)
    vertex(b, 1, 0.78, true)
    vertex(ridge, 0.75, 0.99, true)
    if (i % 2 === 0) {
      vertex(a, 0, 0.78, true)
      vertex(ridge, 0.75, 0.99, true)
      vertex(a[0] < 0 ? left : right, 0.25, 0.99, true)
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(positions, 3))
  g.setAttribute('color', new Float32BufferAttribute(colours, 3))
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  g.computeVertexNormals()
  return g
}

function elevations() {
  const pixels = new Uint8Array(64 * 64 * 4)
  for (let y = 0; y < 64; y++)
    for (let x = 0; x < 64; x++) {
      const pane = Math.abs(x - 15) < 6 || Math.abs(x - 48) < 6
      const window = pane && ((y > 9 && y < 21) || (y > 27 && y < 38))
      const doorway = x > 26 && x < 37 && y < 20
      const trim = y === 23 || y === 24 || y === 40 || y === 41
      const shade = y > 46 ? (y % 4 === 0 ? 167 : 238) : trim ? 255 : y < 5 || y > 41 ? 105 : 219
      const col = window
        ? y === 19 || y === 36
          ? [143, 184, 219]
          : [18, 38, 54]
        : doorway
          ? [47, 29, 25]
          : [shade, shade, shade]
      pixels.set([...col, 255], (x + y * 64) * 4)
    }
  const tex = new DataTexture(pixels, 64, 64)
  tex.magFilter = LinearFilter
  tex.minFilter = LinearMipmapLinearFilter
  tex.generateMipmaps = tex.needsUpdate = true
  return tex
}
export const walls = elevations()

function penumbra() {
  // On the rotated quad the miniature stands at u=0.34. Keep the tight
  // contact under its feet and feather only the directional cast.
  const n = 64,
    data = new Uint8Array(n * n * 4)
  const fade = (r: number) => (r > 1 ? 0 : 1 - r * r * (3 - 2 * r))
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const u = (x + 0.5) / n,
        v = (y + 0.5) / n - 0.5
      const foot = Math.hypot((u - 0.34) / 0.33, v / 0.46)
      const cast = Math.hypot((u - 0.58) / 0.41, v / 0.36)
      data.set([255, 255, 255, Math.round(255 * (0.63 * fade(foot) + 0.37 * fade(cast)))], (x + n * y) * 4)
    }
  const map = new DataTexture(data, n, n)
  map.magFilter = map.minFilter = LinearFilter
  map.needsUpdate = true
  return map
}
export const contact = penumbra()
