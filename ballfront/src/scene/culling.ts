import {
  Box3,
  BufferAttribute,
  BufferGeometry,
  DynamicDrawUsage,
  Frustum,
  Fog,
  PerspectiveCamera,
  Matrix4,
  Vector3,
  type Camera,
  type InstancedMesh,
} from 'three'

// Ribbons for the same coastline or border share vertices, so clip and
// upload a single index buffer for all layers in the group. For political
// outlines place international and highlighted edges first. The darker
// second pass draws only this prefix, even when every district is in view.
function tiles(geometry: BufferGeometry, copies: BufferGeometry[] = [], layered = false) {
  const positions = geometry.getAttribute('position')
  const source = geometry.index?.array
  const count = source?.length ?? positions.count
  const cells = new Map<number, { bounds: Box3; ids: number[]; visible: boolean }>()
  const point = new Vector3()
  const stride = layered ? 6 : 3
  for (let i = 0; i < count; i += stride) {
    const a = source?.[i] ?? i
    const key = Math.floor(positions.getX(a) / 5) + 32 * Math.floor(positions.getZ(a) / 5)
    let cell = cells.get(key)
    if (!cell) {
      cell = { bounds: new Box3(), ids: [], visible: false }
      cells.set(key, cell)
    }
    for (let j = i; j < i + stride; j++) {
      const vertex = source?.[j] ?? j
      cell.ids.push(vertex)
      cell.bounds.expandByPoint(point.fromBufferAttribute(positions, vertex))
    }
  }
  // Allow for screen-space line width, shader elevation and the coastal shelf.
  const blocks = Array.from(cells.values(), (c) => ({
    ...c,
    near: false,
    tight: c.bounds.clone().expandByScalar(geometry.hasAttribute('ink') ? 0.56 : 0.01),
    bounds: c.bounds.expandByScalar(geometry.hasAttribute('ink') ? 4 : 0.01),
    ids: new Uint32Array(c.ids),
  }))
  const indices = new BufferAttribute(new Uint32Array(count), 1).setUsage(DynamicDrawUsage)
  for (const mesh of [geometry, ...copies]) {
    mesh.setIndex(indices)
    mesh.setDrawRange(0, 0)
  }
  const ink = layered ? (geometry.getAttribute('ink') as BufferAttribute) : undefined
  let revision = -1,
    threshold = -1
  return (frustum: Frustum, moved: boolean, zoom: number, detail?: Frustum) => {
    // Suppress subpixel district and regional outlines at strategic scales.
    // A capture, selection or order can promote a border even without a pan.
    const minimum = zoom >= 18 ? 0 : zoom >= 8 ? 0.65 : 1
    let changed = !!ink && (ink.version !== revision || minimum !== threshold)
    if (moved) {
      for (const block of blocks) {
        const bounds = zoom >= 12 ? block.tight : block.bounds
        const visible = frustum.intersectsBox(bounds)
        const near = visible && (!detail || detail.intersectsBox(bounds))
        if (visible !== block.visible || near !== block.near) {
          changed = true
          block.visible = visible
          block.near = near
        }
      }
    }
    if (!changed) return
    let next = 0
    if (ink) {
      revision = ink.version
      threshold = minimum
      for (let pass = 0; pass < (minimum === 1 ? 1 : 2); pass++) {
        for (const b of blocks) {
          if (!b.visible || (pass && !b.near)) continue
          for (let i = 0; i < b.ids.length; i += 6) {
            const weight = Math.abs(ink.getW(b.ids[i]))
            if (pass ? weight >= 1 || weight <= minimum : weight < 1) continue
            for (let k = 0; k < 6; k++) indices.array[next++] = b.ids[i + k]
          }
        }
        if (!pass) copies[0].setDrawRange(0, next)
      }
    } else {
      for (const b of blocks)
        if (b.visible) {
          indices.array.set(b.ids, next)
          next += b.ids.length
        }
      for (const copy of copies) copy.setDrawRange(0, next)
    }
    geometry.setDrawRange(0, next)
    indices.clearUpdateRanges()
    if (next) {
      indices.addUpdateRange(0, next)
      indices.needsUpdate = true
    }
  }
}

export function boardVisibility(
  solid: BufferGeometry[],
  coastline: [BufferGeometry, ...BufferGeometry[]],
  political: [BufferGeometry, BufferGeometry],
) {
  const frustum = new Frustum(),
    detail = new Frustum(),
    previous = new Matrix4(),
    current = new Matrix4()
  const update = solid.map((g) => tiles(g))
  update.push(tiles(coastline[0], coastline.slice(1)))
  const ink = tiles(political[0], [political[1]], true)
  let previousHorizon = 0,
    previousZoom = -1
  return (cam: Camera, zoom: number, fog: unknown) => {
    cam.updateMatrixWorld()
    current.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)
    const horizon =
      cam instanceof PerspectiveCamera && fog instanceof Fog ? Math.max(0, cam.far - fog.far) : 0
    const moved = !current.equals(previous) || horizon !== previousHorizon || zoom !== previousZoom
    if (moved) {
      previous.copy(current)
      frustum.setFromProjectionMatrix(current)
      frustum.planes[4].constant -= horizon
      // Far-away administrative seams shrink below a pixel in the orbit
      // camera. Keep actual international fronts out to the fog horizon.
      detail.copy(frustum)
      if (cam instanceof PerspectiveCamera) {
        const distance = Math.max(15, (cam.userData.viewDepth ?? 6) * 1.7)
        detail.planes[4].constant -= Math.max(0, cam.far - horizon - distance)
      }
      previousZoom = zoom
      previousHorizon = horizon
      for (const apply of update) apply(frustum, true, zoom)
    }
    ink(frustum, moved, zoom, detail)
  }
}

// Static scenery is sorted by cell once, then packed into one draw per
// shape. A stationary camera or a pan inside the same visible cells costs
// no GPU upload. The source never changes even when a cell leaves the view.
export function instanceVisibility(mesh: InstancedMesh, cells: { bounds: Box3; count: number }[]) {
  const matrix = mesh.instanceMatrix,
    color = mesh.instanceColor!
  matrix.setUsage(DynamicDrawUsage)
  color.setUsage(DynamicDrawUsage)
  mesh.frustumCulled = false
  mesh.visible = false
  mesh.count = 0
  const matrices = matrix.array.slice(),
    colors = color.array.slice()
  let end = 0
  const sections = cells.map(({ bounds, count }) => {
    const start = end
    end += count
    return {
      bounds,
      count,
      visible: false,
      matrices: matrices.subarray(start * 16, end * 16),
      colors: colors.subarray(start * 3, end * 3),
    }
  })
  return (frustum: Frustum) => {
    let changed = false
    for (const cell of sections) {
      const visible = frustum.intersectsBox(cell.bounds)
      if (visible !== cell.visible) {
        cell.visible = visible
        changed = true
      }
    }
    if (!changed) return
    let next = 0
    for (const cell of sections) {
      if (!cell.visible) continue
      matrix.array.set(cell.matrices, next * 16)
      color.array.set(cell.colors, next * 3)
      next += cell.count
    }
    mesh.count = next
    mesh.visible = next !== 0
    if (!next) return
    matrix.clearUpdateRanges()
    matrix.addUpdateRange(0, next * 16)
    matrix.needsUpdate = true
    color.clearUpdateRanges()
    color.addUpdateRange(0, next * 3)
    color.needsUpdate = true
  }
}
