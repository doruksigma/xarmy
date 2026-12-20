import {
  Box3,
  BufferAttribute,
  BufferGeometry,
  DynamicDrawUsage,
  Frustum,
  Matrix4,
  Vector3,
  type Camera,
} from 'three'

// Keep a single draw call per board layer. Index contiguous spatial batches
// once, then submit only the batches that intersect the orthographic frustum.
// Unlike clipping in the vertex shader this also avoids vertex processing for
// distant shorelines, borders and triangles, including after Q/E rotation.
function tiles(geometry: BufferGeometry) {
  const positions = geometry.getAttribute('position')
  const source = geometry.index?.array
  const count = source?.length ?? positions.count
  const cells = new Map<number, { bounds: Box3; ids: number[]; visible: boolean }>()
  const point = new Vector3()
  for (let i = 0; i < count; i += 3) {
    const a = source?.[i] ?? i
    const key = Math.floor(positions.getX(a) / 10) + 32 * Math.floor(positions.getZ(a) / 10)
    let cell = cells.get(key)
    if (!cell) {
      cell = { bounds: new Box3(), ids: [], visible: false }
      cells.set(key, cell)
    }
    for (let j = i; j < i + 3; j++) {
      const vertex = source?.[j] ?? j
      cell.ids.push(vertex)
      cell.bounds.expandByPoint(point.fromBufferAttribute(positions, vertex))
    }
  }
  // Include expansion of screen-space lines in the shoreline shader.
  const blocks = Array.from(cells.values(), (c) => ({
    ...c,
    bounds: c.bounds.expandByScalar(4),
    ids: new Uint32Array(c.ids),
  }))
  const indices = new BufferAttribute(new Uint32Array(count), 1).setUsage(DynamicDrawUsage)
  geometry.setIndex(indices)
  geometry.setDrawRange(0, 0)
  return (frustum: Frustum) => {
    let changed = false
    for (const block of blocks) {
      const visible = frustum.intersectsBox(block.bounds)
      if (visible !== block.visible) {
        changed = true
        block.visible = visible
      }
    }
    if (!changed) return
    let next = 0
    for (const b of blocks)
      if (b.visible) {
        indices.array.set(b.ids, next)
        next += b.ids.length
      }
    geometry.setDrawRange(0, next)
    indices.clearUpdateRanges()
    if (next) indices.addUpdateRange(0, next)
    indices.needsUpdate = true
  }
}

export function boardVisibility(geometries: BufferGeometry[]) {
  const frustum = new Frustum(),
    previous = new Matrix4(),
    current = new Matrix4()
  const update = geometries.map(tiles)
  return (cam: Camera) => {
    cam.updateMatrixWorld()
    current.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)
    if (current.equals(previous)) return
    previous.copy(current)
    frustum.setFromProjectionMatrix(current)
    for (const apply of update) apply(frustum)
  }
}
