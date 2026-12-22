import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import {
  BoxGeometry,
  Box3,
  Fog,
  Frustum,
  Matrix4,
  Vector3,
  CircleGeometry,
  Color,
  ConeGeometry,
  DodecahedronGeometry,
  Group,
  InstancedMesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  BufferGeometry,
  Float32BufferAttribute,
} from 'three'
import { regions, rivers, regionWeight } from '../atlas'
import { instanceVisibility } from './culling'
import type { Game, Point, Region } from '../contract'
import { Kit } from '../models/geometry'
import { GROUND } from './camera'
import { contains } from '../ground-routes'
import { groundRegion } from './walkground'
import { overWater, viewDepth } from './walk'
import { pixelsPerUnit } from './surface'
import type { WalkerPose } from './WalkerModel'

// One object per tile would make even a zoomed-out view prohibitively
// expensive. Shared meshes batch every seed, with an extra detail pass
// reserved for close views. Instances don't participate in pointer picking.
// Snow lines follow the breaks in the rock, rather than overlapping a
// second, slightly larger cone. One indexed batch shares each silhouette.
function summit(snow: boolean) {
  const points: number[] = [],
    tints: number[] = []
  const side = [0.56, 0.45, 0.53, 0.33, 0.57, 0.44, 0.61, 0.37, 0.5]
  const seam = [0.73, 0.62, 0.69, 0.81, 0.61, 0.55, 0.73, 0.6, 0.72]
  function vertex(i: number, height: number, tone: string) {
    const theta = (2 * Math.PI * i) / side.length + 0.11 * Math.sin(i * 17.4)
    const size = side[i] * (1 - height)
    points.push(
      Math.cos(theta) * size + 0.085 * height,
      height - 0.5,
      Math.sin(theta) * size - 0.064 * height,
    )
    const color = new Color(tone)
    tints.push(color.r, color.g, color.b)
  }
  for (let i = 0; i < side.length; i++) {
    const j = (i + 1) % side.length
    const rock = i % 3 === 0 ? '#a69884' : i % 2 ? '#90847b' : '#8a8e98'
    const base = '#665d5b'
    vertex(i, 0, base)
    vertex(i, seam[i], rock)
    vertex(j, 0, base)
    vertex(j, 0, base)
    vertex(i, seam[i], rock)
    vertex(j, seam[j], rock)
    vertex(i, seam[i], snow ? '#ced9e3' : rock)
    vertex(i, 1, snow ? '#fffcea' : '#c9bda9')
    vertex(j, seam[j], snow ? '#e4e8ee' : rock)
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(points, 3))
  geometry.setAttribute('color', new Float32BufferAttribute(tints, 3))
  geometry.computeVertexNormals()
  return geometry
}

// A sunlit crown with blue-green occlusion under each tree. The colours
// multiply each instance's own tint and do not add a second foliage pass.
function canopy(shape: BufferGeometry) {
  const position = shape.getAttribute('position')
  const colors = []
  for (let i = 0; i < position.count; i++) {
    const t = position.getY(i) + 0.5
    colors.push(0.46 + 0.96 * t, 0.59 + 0.72 * t, 0.77 + 0.22 * t)
  }
  shape.setAttribute('color', new Float32BufferAttribute(colors, 3))
  return shape
}

function penumbra() {
  const disc = new CircleGeometry(0.5, 12).rotateX(-Math.PI / 2)
  const opacity = new Float32Array(disc.getAttribute('position').count * 4).fill(1)
  for (let i = 7; i < opacity.length; i += 4) opacity[i] = 0
  disc.setAttribute('color', new Float32BufferAttribute(opacity, 4))
  return disc
}

// One instanced trim mesh per neighbourhood. Windows use flat quads on
// the local walls so they stay attached even when the house is rotated.
function facade() {
  const trim = new Kit(false)
  trim.box('#79655a', [0, 0.05, 0], [1.07, 0.1, 1.07])
  trim.box('#764437', [0, 0.964, 0], [1.14, 0.073, 1.14])
  trim.box('#6c4837', [0, 0.21, 0.51], [0.25, 0.42, 0.052])
  trim.box('#a85e39', [0, 0.445, 0.59], [0.39, 0.052, 0.22])
  trim.box('#9e684f', [0.31, 1.24, -0.16], [0.145, 0.53, 0.14])
  trim.box('#543c39', [0.31, 1.518, -0.16], [0.19, 0.04, 0.18])
  for (let i = 0; i < 4; i++) {
    const yaw = (i * Math.PI) / 2
    for (const u of [-0.237, 0.237]) {
      const x = Math.sin(yaw) * 0.51 + Math.cos(yaw) * u
      const z = Math.cos(yaw) * 0.51 - Math.sin(yaw) * u
      trim.add(new PlaneGeometry(0.2, 0.235), '#344453', [x, 0.707, z], [0, yaw, 0])
    }
  }
  return trim.finish()
}

// One strip includes both verges and a pair of worn tracks. The road
// network is scenery only; political outlines stay visible above the roads.
function lane() {
  const road = new Kit(false)
  for (const [offset, width, tint] of [
    [-0.45, 0.1, '#a78058'],
    [-0.314, 0.172, '#ead099'],
    [0, 0.456, '#dbb17b'],
    [0.314, 0.172, '#ead099'],
    [0.45, 0.1, '#a78058'],
  ] as const)
    road.add(new PlaneGeometry(width, 1), tint, [offset, 0, 0], [-Math.PI / 2, 0, 0])
  return road.finish()
}

type Form = 'lane' | 'cube' | 'facade' | 'snow' | 'peak' | 'pine' | 'shade' | 'roof' | 'foliage'
type Item = { x: number; y: number; z: number; w: number; h: number; d: number; c: string; yaw: number }
const shape: Record<Form, () => BufferGeometry> = {
  cube: () => new BoxGeometry(),
  facade,
  lane,
  pine: () => canopy(new ConeGeometry(0.5, 1, 6)),
  peak: () => summit(false),
  snow: () => summit(true),
  shade: penumbra,
  roof: () => new ConeGeometry(0.707, 1, 4).rotateY(Math.PI / 4),
  foliage: () => canopy(new DodecahedronGeometry(0.5, 0)),
}
function kit() {
  // Keep batches local so a close view does not submit every tree in Europe.
  const data = new Map<Form, Map<number, Item[]>>()
  function part(
    form: Form,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    c: string,
    yaw = 0,
  ) {
    const cell = Math.floor(x / 6) + 64 * Math.floor(z / 6)
    let buckets = data.get(form)
    if (!buckets) data.set(form, (buckets = new Map()))
    let bucket = buckets.get(cell)
    if (!bucket) buckets.set(cell, (bucket = []))
    bucket.push({ x, y: y + GROUND, z, w, h, d, c, yaw })
  }
  function shade(x: number, z: number, size: number) {
    part('shade', x + size * 0.23, 0.008, z - 0.135 * size, size * 1.95, 1, size * 1.39, '#131a29', -0.97)
  }
  function done() {
    const group = new Group()
    const obj = new Object3D()
    const paint = new Color(),
      point = new Vector3()
    const batches: ReturnType<typeof instanceVisibility>[] = []
    for (const [name, buckets] of data) {
      const geometry = shape[name]()
      const material =
        name === 'shade'
          ? new MeshBasicMaterial({ transparent: true, opacity: 0.61, depthWrite: false, vertexColors: true })
          : new MeshLambertMaterial({ flatShading: true, vertexColors: !!geometry.getAttribute('color') })
      let count = 0
      for (const items of buckets.values()) count += items.length
      const mesh = new InstancedMesh(geometry, material, count)
      const cells = []
      let j = 0
      for (const items of buckets.values()) {
        const bounds = new Box3()
        for (const i of items) {
          obj.position.set(i.x, i.y, i.z)
          obj.rotation.set(0, i.yaw, 0)
          obj.scale.set(i.w, i.h, i.d)
          obj.updateMatrix()
          mesh.setMatrixAt(j, obj.matrix)
          mesh.setColorAt(j++, paint.set(i.c))
          const radius = Math.max(i.w, i.d) * 0.85
          bounds.expandByPoint(point.set(i.x - radius, i.y - i.h, i.z - radius))
          bounds.expandByPoint(point.set(i.x + radius, i.y + i.h * 1.6, i.z + radius))
        }
        cells.push({ bounds, count: items.length })
      }
      batches.push(instanceVisibility(mesh, cells))
      group.add(mesh)
    }
    return {
      group,
      clip(frustum: Frustum) {
        for (const update of batches) update(frustum)
      },
    }
  }
  return { part, shade, done }
}
function free({ group }: { group: Group }) {
  for (const child of group.children)
    if (child instanceof InstancedMesh) {
      child.dispose()
      child.geometry.dispose()
      child.material.dispose()
    }
}

// Build only local approaches to neighbouring towns, once per atlas.
// Check both sides of the lane against the coast so tracks never cross water.
function avenues() {
  const road = kit()
  const land = (x: number, y: number) => {
    const r = groundRegion({ x, y })
    return r !== undefined && regions[r].terrain !== 'sea'
  }
  // Keep the same town approaches when the two urban districts become
  // separated by additional sectors of their own province.
  const roads = new Map<number, Set<number>>()
  for (const r of regions) {
    const a = r.parent ?? r.id
    if (!regions[a].city) continue
    let links = roads.get(a)
    if (!links) roads.set(a, (links = new Set()))
    for (const id of r.neighbors) {
      const b = regions[id].parent ?? id
      if (a !== b && regions[b].city) links.add(b)
    }
  }
  for (const [id, links] of roads) {
    const town = regions[id]
    const next = Array.from(links, (id) => regions[id]).filter(
      (r) => r.city && r.home === town.home && (town.capital || (!r.capital && r.id > town.id)),
    )
    const length = (p: Region) => Math.hypot(p.x - town.x, p.y - town.y)
    next.sort((a, b) => length(a) - length(b))
    for (const destination of next.slice(0, town.capital ? 4 : 1)) {
      const extent = length(destination)
      if (extent < 1.3 || extent > 6) continue
      const dx = (destination.x - town.x) / extent,
        dz = (destination.y - town.y) / extent
      let clear = true
      for (let d = 0.2; d < extent; d += 0.16) {
        const x = town.x + dx * d,
          z = town.y + dz * d
        if (!land(x + dz * 0.08, z - dx * 0.08) || !land(x - dz * 0.08, z + dx * 0.08)) {
          clear = false
          break
        }
      }
      if (!clear) continue
      const a = Math.atan2(dx, dz)
      road.part(
        'lane',
        town.x + (dx * extent) / 2,
        0.004,
        town.y + (dz * extent) / 2,
        0.18,
        1,
        extent,
        '#fff9eb',
        a,
      )
      for (let i = 0; i < 3; i++) {
        const d = 0.76 + i * 0.31
        if (d > extent - 0.6) break
        const side = ((i + town.id) % 2 ? 1 : -1) * 0.23
        const px = town.x + dx * d + dz * side,
          pz = town.y + dz * d - dx * side
        if (!land(px, pz)) continue
        const h = 0.23 + 0.055 * ((town.id + i) % 3)
        road.part('cube', px, 0.064, pz, 0.034, 0.13, 0.034, '#644334')
        road.part('foliage', px, 0.115 + h * 0.48, pz, 0.18, h, 0.18, i % 2 ? '#6e9d44' : '#388959', a)
        road.shade(px, pz, 0.24)
      }
    }
  }
  return road.done()
}

function decorate(quality: number, play: boolean) {
  // Store a compact walking surface for the same mountains we draw.
  // Sample nearby peaks instead of raycasting against the entire atlas.
  const peaks = new Map<number, { x: number; z: number; h: number; w: number }[]>()
  function elevation(p: Point) {
    const cell = Math.floor(p.x) + Math.floor(p.y) * 512
    let highest = 0
    for (let j = -1; j <= 1; j++)
      for (let i = -1; i <= 1; i++) {
        const group = peaks.get(cell + i + j * 512)
        if (!group) continue
        for (const peak of group) {
          const d = Math.hypot(peak.x - p.x, (peak.z - p.y) / 0.88)
          highest = Math.max(highest, peak.h * (1 - Math.max(0, d - 0.09) / (peak.w * 0.55)))
        }
      }
    return highest
  }
  const main = kit(),
    fine = kit(),
    hi = quality > 0
  let seed = 87239
  const rand = () => ((seed = Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  for (const r of regions) {
    if (r.terrain === 'sea') continue
    seed = 43577 + r.id * 593
    const mountain = r.terrain === 'mountain',
      forest = r.terrain === 'forest',
      desert = r.terrain === 'desert'
    const extent = mountain ? 0.95 : forest ? 0.76 : 0.49
    // More map sectors should not multiply vegetation or cover city models.
    const samples = mountain ? (hi ? 3 : 2) : forest ? (hi ? 7 : 4) : desert ? 0 : rand() > 0.6 ? 1 : 0
    const n = Math.floor(samples * Math.sqrt(regionWeight[r.id]) + rand())
    for (let i = 0; i < n; i++) {
      const x = r.x + (rand() - 0.5) * extent * 2,
        z = r.y + (rand() - 0.5) * extent * 2
      if (((r.city || r.capital) && Math.hypot(x - r.x, z - r.y) < 0.76) || !contains(r, { x, y: z }))
        continue
      const yaw = rand() * Math.PI
      const k = i >= 2 && (!forest || i > 3) ? fine : main
      if (mountain) {
        const h = 0.43 + 0.91 * rand(),
          w = h * (1.19 + 0.51 * rand())
        const cell = Math.floor(x) + Math.floor(z) * 512
        const group = peaks.get(cell) ?? []
        group.push({ x, z, h, w })
        peaks.set(cell, group)
        k.shade(x, z, w * 1.1)
        k.part(
          h > 0.72 ? 'snow' : 'peak',
          x,
          h * 0.5,
          z,
          w,
          h,
          w * 0.88,
          rand() < 0.6 ? '#fffdf9' : '#eee6e2',
          yaw,
        )
      } else {
        const h = 0.27 + rand() * 0.27,
          w = h * (0.56 + 0.14 * rand())
        const tone = rand() > 0.6 ? '#33835b' : rand() > 0.5 ? '#245f56' : '#699146'
        k.shade(x, z, w * 1.47)
        k.part('cube', x, h * 0.17, z, w * 0.19, h * 0.34, w * 0.19, '#654332')
        if (forest || rand() > 0.45) {
          k.part('pine', x, h * 0.53, z, w, h * 0.74, w, tone, yaw)
          if (hi) fine.part('pine', x, h * 0.8, z, w * 0.82, h * 0.65, w * 0.82, '#508944', yaw)
        } else k.part('foliage', x, h * 0.62, z, w * 1.25, h * 0.77, w * 1.25, tone, yaw)
      }
    }
    if (!r.city && !r.capital) continue
    const x = r.x,
      z = r.y
    const count = r.capital ? 7 : 3
    main.shade(x, z, r.capital ? 1.01 : 0.62)
    for (let i = 0; i < count; i++) {
      const t = i * 2.38,
        rad = Math.sqrt(i) * 0.215
      const px = x + Math.cos(t) * rad,
        pz = z + Math.sin(t) * rad
      const h = (0.19 + rand() * 0.19) * (r.capital ? 1.25 : 0.86),
        w = 0.15 + 0.09 * rand(),
        c = rand() < 0.5 ? '#f1d997' : '#fff5d7'
      const yaw = (rand() - 0.5) * 0.86
      const k = i > 3 ? fine : main
      k.part('cube', px, h * 0.5, pz, w, h, w, c, yaw)
      k.part('roof', px, h + 0.061, pz, w * 1.14, 0.128, w * 1.14, rand() > 0.55 ? '#b44b35' : '#754f44', yaw)
      if (hi) {
        fine.part('facade', px, 0, pz, w, h, w, '#ffffff', yaw)
        fine.shade(px, pz, w * 1.58)
      }
    }
    // Small, alternating cypress clusters flank the streets. Keep them
    // out of the harbour and the centre where units and facilities sit.
    if (hi) {
      const sign = r.id % 2 ? 1 : -1
      for (let i = 0; i < 3; i++) {
        const px = x + (i - 1) * 0.17 + sign * 0.12
        const pz = z - (r.capital ? 0.65 : 0.46) + (i % 2) * 0.04
        if (!contains(r, { x: px, y: pz })) continue
        const h = i === 1 ? 0.39 : 0.27
        fine.shade(px, pz, 0.21)
        fine.part('cube', px, 0.055, pz, 0.035, 0.11, 0.035, '#633927')
        fine.part('foliage', px, h / 2 + 0.061, pz, 0.153, h, 0.15, i === 1 ? '#397a4b' : '#659347')
      }
    }
    if (r.capital) {
      main.part('cube', x - 0.27, 0.34, z - 0.21, 0.2, 0.68, 0.2, '#f1d397')
      main.part('roof', x - 0.27, 0.845, z - 0.21, 0.23, 0.34, 0.23, '#497679')
      if (hi) fine.part('facade', x - 0.27, 0, z - 0.21, 0.2, 0.68, 0.2, '#ffffff')
      main.part('cube', x - 0.27, 1.08, z - 0.21, 0.035, 0.22, 0.035, '#ffbf44')
    }
  }
  for (const line of rivers) {
    for (let i = 2; i < line.length; i += 7) {
      const p = line[i],
        q = line[i - 1],
        a = Math.atan2(q.x - p.x, q.y - p.y)
      main.part('cube', p.x, 0.047, p.y, 0.38, 0.09, 0.125, '#986341', a)
      fine.part('cube', p.x, 0.099, p.y, 0.38, 0.023, 0.12, '#fee9bd', a)
    }
  }
  return { main: main.done(), fine: fine.done(), streets: play ? avenues() : undefined, elevation }
}

const eligible = regions.filter((r) => r.city || r.capital || r.port)
function facilityRows(game?: Game) {
  const rows: string[] = []
  if (!game) {
    for (const r of eligible)
      if (r.port || r.capital)
        rows.push([r.id, r.capital ? 1 : 0, 0, 0, r.capital ? 1 : 0, r.port ? 1 : 0, 0].join(','))
  } else
    for (const r of regions) {
      const b = game.provinces[r.id]?.build
      if (b && (b.factory || b.barracks || b.armor || b.airfield || b.port || b.fort))
        rows.push(
          [
            r.id,
            b.factory || 0,
            b.barracks || 0,
            b.armor || 0,
            b.airfield || 0,
            b.port || 0,
            b.fort || 0,
          ].join(','),
        )
    }
  return rows.join('/')
}
function facilities(key: string) {
  const { part, shade, done } = kit()
  const chimneys: Point[] = []
  for (const row of key ? key.split('/') : []) {
    const [id, factory, barracks, armor, field, port, fort] = row.split(',').map(Number)
    const r = regions[id],
      x = r.x,
      z = r.y
    if (port) {
      const water = r.neighbors.map((i) => regions[i]).find((n) => n.terrain === 'sea')
      if (water) {
        const pier = shoreline(r, water),
          a = Math.atan2(water.x - x, water.y - z)
        part('cube', pier.x, 0.018, pier.y, 0.19, 0.081, 0.73, '#77503c', a)
        part('cube', pier.x, 0.13, pier.y, 0.07, 0.25, 0.075, '#f9f4dd')
        part('cube', pier.x, 0.266, pier.y, 0.075, 0.07, 0.075, '#ae3730')
      }
    }
    if (field) {
      const fx = x + 0.57
      part('cube', fx, 0.019, z, 0.23, 0.031, 0.94, '#52616f')
      for (let i = -2; i <= 2; i++) part('cube', fx, 0.04, z + i * 0.16, 0.018, 0.015, 0.074, '#f5e5c9')
    }
    if (factory || armor) {
      const w = 0.33 + 0.027 * (factory + armor)
      shade(x - 0.57, z + 0.15, w * 1.3)
      part('cube', x - 0.57, 0.129, z + 0.15, w, 0.24, 0.28, '#964835')
      for (let i = 0; i < 3; i++)
        part('roof', x - 0.57 + ((i - 1) * w) / 3, 0.28, z + 0.15, w * 0.33, 0.11, 0.29, '#636775')
      part('cube', x - 0.66, 0.24, z + 0.12, 0.086, 0.48, 0.086, '#a95235')
      part('cube', x - 0.66, 0.42, z + 0.12, 0.095, 0.071, 0.094, '#ffefe4')
      chimneys.push({ x: x - 0.66, y: z + 0.12 })
    }
    if (barracks) {
      // Ridge tents use existing box and roof batches. A plank plinth and
      // bright ridge poles keep the canvas legible from both cameras.
      const cx = x + 0.24,
        cz = z - 0.46
      shade(cx, cz, 0.34)
      part('cube', cx, 0.02, cz, 0.31, 0.04, 0.33, '#745841')
      part('cube', cx, 0.08, cz, 0.265, 0.092, 0.28, '#657856')
      part('cube', cx, 0.081, cz + 0.142, 0.092, 0.102, 0.012, '#293c38')
      part('roof', cx, 0.165, cz, 0.3, 0.123, 0.31, '#98a653')
      part('cube', cx, 0.216, cz, 0.028, 0.025, 0.145, '#f1d997')
    }
    if (fort) {
      const h = 0.14 + 0.039 * fort
      for (let i = -1; i <= 1; i++) part('cube', x + i * 0.16, h / 2, z + 0.52, 0.145, h, 0.129, '#818280')
    }
  }
  return { batch: done(), chimneys }
}
function shoreline(a: Region, b: Region) {
  let low = 0,
    high = 1
  for (let i = 0; i < 12; i++) {
    const t = (low + high) / 2
    if (contains(a, { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })) low = t
    else high = t
  }
  return { x: a.x + (b.x - a.x) * low, y: a.y + (b.y - a.y) * low }
}
export function Landmarks({ quality, game, avatar }: { quality: number; game?: Game; avatar?: WalkerPose }) {
  const play = !!avatar
  const scenery = useMemo(() => decorate(quality, play), [quality, play])
  useFrame(() => {
    if (avatar) avatar.elevation = overWater(avatar) ? 0.014 - GROUND : scenery.elevation(avatar)
  }, -4)
  const key = useMemo(() => facilityRows(game), [game?.provinces])
  const buildings = useMemo(() => facilities(key), [key])
  const smoke = useMemo(() => {
    const mesh = new InstancedMesh(
      new DodecahedronGeometry(0.5),
      new MeshBasicMaterial({ color: '#ebe4d9', transparent: true, opacity: 0.56, depthWrite: false }),
      Math.max(buildings.chimneys.length * 3, 1),
    )
    mesh.frustumCulled = false
    return mesh
  }, [buildings])
  useEffect(
    () => () => {
      free(scenery.main)
      free(scenery.fine)
      if (scenery.streets) free(scenery.streets)
    },
    [scenery],
  )
  useEffect(
    () => () => {
      free(buildings.batch)
      smoke.geometry.dispose()
      smoke.material.dispose()
      smoke.dispose()
    },
    [buildings, smoke],
  )
  const basis = useMemo(() => new Object3D(), [])
  const view = useMemo(
    () => ({
      clip: new Frustum(),
      matrix: new Matrix4(),
      last: new Matrix4(),
      zoom: -1,
      horizon: -1,
    }),
    [scenery, buildings],
  )
  useFrame(({ clock, camera, size, scene }) => {
    const zoom = pixelsPerUnit(camera, size.height)
    const perspective = camera instanceof PerspectiveCamera
    const horizon = perspective && scene.fog instanceof Fog ? Math.max(0, camera.far - scene.fog.far) : 0
    view.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    if (view.zoom !== zoom || view.horizon !== horizon || !view.matrix.equals(view.last)) {
      view.last.copy(view.matrix)
      view.zoom = zoom
      view.horizon = horizon
      const frustum = view.clip.setFromProjectionMatrix(view.matrix)
      frustum.planes[4].constant -= horizon
      scenery.main.group.visible = zoom > 6
      buildings.batch.group.visible = zoom > 11
      if (scenery.main.group.visible) scenery.main.clip(frustum)
      if (buildings.batch.group.visible) buildings.batch.clip(frustum)
      // Window trim, local roads and extra branches become subpixel at
      // distance. Keep the city and mountain silhouettes out to the fog.
      if (perspective) {
        const detail = Math.max(15, viewDepth(camera) * 1.32)
        frustum.planes[4].constant -= Math.max(0, camera.far - horizon - detail)
      }
      if (scenery.streets) {
        scenery.streets.group.visible = perspective && zoom > 25
        if (scenery.streets.group.visible) scenery.streets.clip(frustum)
      }
      scenery.fine.group.visible = quality > 0 && zoom > 19
      if (scenery.fine.group.visible) scenery.fine.clip(frustum)
    }
    smoke.visible = quality > 0 && zoom > 20
    if (!smoke.visible) return
    let n = 0
    for (const p of buildings.chimneys) {
      if (!view.clip.containsPoint(basis.position.set(p.x, GROUND + 0.9, p.y))) continue
      for (let j = 0; j < 3; j++) {
        const t = (clock.elapsedTime * 0.245 + j / 3 + p.x) % 1
        basis.position.set(p.x + t * t * 0.42, GROUND + 0.51 + 0.71 * t, p.y)
        basis.scale.setScalar(0.105 * Math.sin(Math.PI * t))
        basis.updateMatrix()
        smoke.setMatrixAt(n++, basis.matrix)
      }
    }
    smoke.count = n
    if (n) {
      smoke.instanceMatrix.clearUpdateRanges()
      smoke.instanceMatrix.addUpdateRange(0, n * 16)
      smoke.instanceMatrix.needsUpdate = true
    }
  })
  return (
    <>
      <primitive object={scenery.main.group} />
      <primitive object={scenery.fine.group} />
      {scenery.streets && <primitive object={scenery.streets.group} />}
      <primitive object={buildings.batch.group} />
      <primitive object={smoke} />
    </>
  )
}
