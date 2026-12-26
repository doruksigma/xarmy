import { BufferGeometry, CylinderGeometry, Float32BufferAttribute, Quaternion, Vector3 } from 'three'
import { Kit, type Vec } from './geometry'

// Skin a series of closed, counterclockwise cross-sections. Separate cap
// vertices keep the ends crisp without hard edges along the fuselage.
export function loft(k: Kit, ink: string, stations: Vec[][], hard = false) {
  const n = stations[0].length
  const points = stations.flat()
  const indices: number[] = []
  for (let row = 0; row < stations.length - 1; row++) {
    for (let col = 0; col < n; col++) {
      const a = row * n + col,
        b = row * n + ((col + 1) % n)
      indices.push(a, b, a + n, b, b + n, a + n)
    }
  }
  for (const end of [0, stations.length - 1]) {
    const base = points.length
    points.push(...stations[end])
    for (let i = 1; i < n - 1; i++) {
      if (end) indices.push(base, base + i, base + i + 1)
      else indices.push(base, base + i + 1, base + i)
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(points.flat(), 3))
  g.setIndex(indices)
  const surface = hard ? g.toNonIndexed() : g
  if (hard) g.dispose()
  surface.computeVertexNormals()
  k.add(surface, ink, [0, 0, 0])
}

// Narrow stays, handrails, spars and hydraulic actuators. Each is baked
// into the parent mesh, including on ships with dozens of cables.
export function rod(k: Kit, ink: string, from: Vec, to: Vec, radius: number, taper = 1) {
  const axis = new Vector3(...to).sub(new Vector3(...from))
  const pipe = new CylinderGeometry(radius * taper, radius, axis.length(), 5, 1, true)
  pipe.applyQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), axis.normalize()))
  k.add(pipe, ink, [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2, (from[2] + to[2]) / 2])
}
