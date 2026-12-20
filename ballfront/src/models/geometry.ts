import {
  BufferGeometry,
  BoxGeometry,
  Color,
  CylinderGeometry,
  Euler,
  Float32BufferAttribute,
  Matrix4,
  Quaternion,
  SphereGeometry,
  Vector3,
  TorusGeometry,
  MeshStandardMaterial,
} from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'

export type Vec = [number, number, number]
export const pi = Math.PI
export const black = '#151d28',
  rubber = '#27323a',
  brass = '#e4a534',
  gold = '#ffcf53',
  glint = '#fff29a'
export const steel = '#71848b',
  shade = '#40545e',
  navy = '#23334a',
  glass = '#58b6c9',
  red = '#db4933',
  white = '#fbf5dc'
export const paint = new MeshStandardMaterial({ vertexColors: true, roughness: 0.64, metalness: 0.13 })
const cache = new Map<string, BufferGeometry>()
export function asset(key: string, build: () => BufferGeometry) {
  if (!cache.has(key)) cache.set(key, build())
  return cache.get(key)!
}

// Bake each independently moving part into one vertex-colored mesh.
// Geometry and materials are shared across all countries and renderer instances.
export class Kit {
  positions: number[] = []
  normals: number[] = []
  colors: number[] = []
  constructor(readonly detailed = true) {}
  add(
    g: BufferGeometry,
    ink: string,
    [x, y, z]: Vec,
    [a, b, c]: Vec = [0, 0, 0],
    [sx, sy, sz]: Vec = [1, 1, 1],
  ) {
    const m = new Matrix4().compose(
      new Vector3(x, y, z),
      new Quaternion().setFromEuler(new Euler(a, b, c)),
      new Vector3(sx, sy, sz),
    )
    g.applyMatrix4(m)
    const color = new Color(ink),
      pos = g.getAttribute('position'),
      normals = g.getAttribute('normal')
    for (let i = 0; i < (g.index?.count ?? pos.count); i++) {
      const index = g.index?.getX(i) ?? i
      this.positions.push(pos.getX(index), pos.getY(index), pos.getZ(index))
      this.normals.push(normals.getX(index), normals.getY(index), normals.getZ(index))
      this.colors.push(color.r, color.g, color.b)
    }
    g.dispose()
  }
  box(ink: string, pos: Vec, [w, h, d]: Vec, rot?: Vec, radius = 0) {
    this.add(
      this.detailed && radius ? new RoundedBoxGeometry(w, h, d, 1, radius) : new BoxGeometry(w, h, d),
      ink,
      pos,
      rot,
    )
  }
  cylinder(
    ink: string,
    pos: Vec,
    top: number,
    bottom: number,
    height: number,
    rot?: Vec,
    n = 12,
    scale?: Vec,
  ) {
    this.add(
      new CylinderGeometry(top, bottom, height, this.detailed ? n : Math.min(n, 8)),
      ink,
      pos,
      rot,
      scale,
    )
  }
  orb(ink: string, pos: Vec, size: Vec, rot?: Vec, cap = false) {
    this.add(
      new SphereGeometry(
        1,
        this.detailed ? 24 : 10,
        this.detailed ? 12 : 6,
        0,
        pi * 2,
        0,
        cap ? pi * 0.5 : pi,
      ),
      ink,
      pos,
      rot,
      size,
    )
  }
  ring(ink: string, pos: Vec, r: number, tube: number, rot?: Vec) {
    this.add(new TorusGeometry(r, tube, 6, this.detailed ? 36 : 12), ink, pos, rot)
  }
  star(ink: string, pos: Vec, r: number, thickness = 0.015) {
    const p: number[] = []
    const point = (i: number) => {
      const a = (i * pi) / 5,
        d = i % 2 ? r * 0.43 : r
      return [Math.sin(a) * d, Math.cos(a) * d]
    }
    for (let i = 0; i < 10; i++) {
      const a = point(i),
        b = point(i + 1)
      p.push(0, 0, thickness, ...b, 0, ...a, 0)
    }
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute(p, 3))
    g.computeVertexNormals()
    this.add(g, ink, pos)
  }
  finish() {
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute(this.positions, 3))
    g.setAttribute('normal', new Float32BufferAttribute(this.normals, 3))
    g.setAttribute('color', new Float32BufferAttribute(this.colors, 3))
    g.computeBoundingSphere()
    return g
  }
}

export function ballGeometry(full: boolean) {
  return asset('flag.' + full, () => {
    const shape = new SphereGeometry(0.43, full ? 52 : 16, full ? 32 : 12)
    const p = shape.attributes.position
    for (let i = 0; i < p.count; i++)
      shape.attributes.uv.setXY(i, p.getX(i) / 0.86 + 0.5, p.getY(i) / 0.86 + 0.5)
    return shape
  })
}
export function eyes(full: boolean) {
  return asset('eyes.' + full, () => {
    const k = new Kit(full)
    for (const sign of [-1, 1]) {
      const rot: Vec = [-0.1, sign * 0.355, sign * 0.18]
      k.orb('#10151e', [sign * 0.145, 0, 0.396], [0.141, 0.115, 0.036], rot)
      k.orb('#ffffff', [sign * 0.151, 0.002, 0.412], [0.119, 0.092, 0.027], rot)
    }
    return k.finish()
  })
}

export function hat(commander: boolean, full: boolean) {
  return asset('hat.' + commander + full, () => {
    const k = new Kit(full)
    if (commander) {
      // Flared service cap, lacquered visor, piping, chin cord and cockade.
      k.cylinder(black, [0, 0.219, 0], 0.413, 0.398, 0.068, undefined, 48)
      k.cylinder('#24364d', [0, 0.286, 0], 0.437, 0.407, 0.127, undefined, 48)
      k.orb('#111b25', [0, 0.208, 0.23], [0.398, 0.038, 0.319], [-0.045, 0, 0])
      k.cylinder('#2b4257', [0, 0.39, 0], 0.509, 0.413, 0.154, [-0.097, 0, 0], 40)
      k.cylinder('#405c6e', [0, 0.488, 0], 0.449, 0.509, 0.051, [-0.097, 0, 0], 40)
      k.cylinder('#304b63', [0, 0.515, 0], 0.412, 0.449, 0.02, [-0.097, 0, 0], 40)
      k.cylinder(brass, [0, 0.227, 0], 0.419, 0.419, 0.019, undefined, 48)
      k.cylinder(gold, [0, 0.305, 0], 0.437, 0.438, 0.014, undefined, 48)
      k.cylinder(brass, [0, 0.459, 0], 0.512, 0.512, 0.014, [-0.097, 0, 0], 48)
      k.cylinder(navy, [0, 0.394, 0.44], 0.097, 0.097, 0.076, [pi / 2, 0, 0], 28)
      k.cylinder(gold, [0, 0.395, 0.482], 0.079, 0.079, 0.016, [pi / 2, 0, 0], 24)
      k.star(red, [0, 0.395, 0.493], 0.071)
      if (full) {
        k.ring(brass, [0, 0.395, 0.485], 0.084, 0.009)
        for (const sign of [-1, 1]) {
          k.orb(gold, [sign * 0.377, 0.256, 0.192], [0.024, 0.025, 0.026])
          for (let i = 0; i < 3; i++) {
            const length = 0.087 + 0.025 * i
            k.box(
              i === 1 ? brass : gold,
              [sign * (0.094 + length / 2), 0.349 + i * 0.027, 0.419 + i * 0.01],
              [length, 0.021, 0.025],
              [0, 0.31 * sign, sign * 0.18],
            )
          }
        }
        k.cylinder('#283c4e', [0, 0.524, 0], 0.103, 0.113, 0.01, [-0.097, 0, 0])
      }
    } else {
      // Rolled helmet rim with a brass field-star and dark leather ear covers.
      k.orb('#65754b', [0, 0.19, 0], [0.445, 0.324, 0.447], undefined, true)
      k.cylinder('#414f35', [0, 0.198, 0], 0.446, 0.469, 0.054, undefined, 40)
      k.cylinder('#293527', [0, 0.165, 0], 0.47, 0.474, 0.018, undefined, 40)
      k.cylinder('#8a955d', [0, 0.182, 0], 0.469, 0.47, 0.015, undefined, 40)
      for (const sign of [-1, 1]) {
        k.box('#38452f', [sign * 0.407, 0.088, -0.03], [0.068, 0.197, 0.246], undefined, 0.025)
        if (full) k.orb('#b6b980', [sign * 0.441, 0.114, 0.015], [0.014, 0.038, 0.037])
      }
      k.star(gold, [0, 0.287, 0.433], 0.072)
      if (full) k.cylinder('#384831', [0, 0.279, 0.415], 0.084, 0.084, 0.017, [pi / 2, 0, 0], 20)
    }
    return k.finish()
  })
}
export function weapon(full: boolean) {
  return asset('rifle.' + full, () => {
    const k = new Kit(full)
    k.box('#74432a', [0, 0, 0], [0.079, 0.57, 0.126], [0, 0, -0.15], 0.013)
    k.box('#3c4c50', [0.035, 0.243, 0], [0.073, 0.277, 0.093], [0, 0, -0.15])
    k.box('#362a27', [0.01, 0.025, 0.071], [0.08, 0.098, 0.058])
    k.cylinder('#263b48', [0.071, 0.487, 0], 0.023, 0.029, 0.305, [0, 0, -0.15])
    k.box(steel, [0.09, 0.602, 0], [0.068, 0.044, 0.072], [0, 0, -0.15])
    k.box('#37291d', [0, -0.284, 0], [0.103, 0.03, 0.146])
    k.box('#39352b', [0, 0.048, 0], [0.124, 0.132, 0.15], undefined, 0.03)
    return k.finish()
  })
}
