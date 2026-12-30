import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import {
  BoxGeometry,
  Box3,
  Frustum,
  Matrix4,
  PerspectiveCamera,
  Vector3,
  CircleGeometry,
  Color,
  ConeGeometry,
  DataTexture,
  LinearFilter,
  Group,
  InstancedMesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  Float32BufferAttribute,
} from 'three'
import { facade, belfry, airstrip, foundry, harbour, encampment, pillbox, crossing } from './hamlets'
import { summit, spruce, broadleaf, project, weathering } from './woodland'
import { regions, rivers, regionWeight, world } from '../atlas'
import { townStyle, treeStyle, useArchitecture, type Architecture, type Miniature } from './architecture'
import { cityScale, cityStreets } from './city-layout'
import { instanceVisibility } from './culling'
import type { Game, Point, Region } from '../contract'
import { GROUND } from './camera'
import { effectiveZoom } from './walk'
import { contains } from '../ground-routes'

// One object per tile would make even a zoomed-out view prohibitively
// expensive. Shared meshes batch every seed, with an extra detail pass
// reserved for close views. Instances don't participate in pointer picking.
function penumbra() {
  // Fast contact falloff near the base, broad blurred cast at the far edge.
  const disc = new CircleGeometry(0.5, 16).rotateX(-Math.PI / 2)
  const opacity = new Float32Array(disc.getAttribute('position').count * 4).fill(1)
  for (let i = 7; i < opacity.length; i += 4) opacity[i] = 0
  disc.setAttribute('color', new Float32BufferAttribute(opacity, 4))
  return disc
}

const shape = {
  cube: () => new BoxGeometry(),
  facade,
  belfry,
  crossing,
  foundry,
  harbour,
  airstrip,
  encampment,
  pillbox,
  pine: spruce,
  peak: () => summit(false),
  snow: () => summit(true),
  shade: penumbra,
  roof: () => new ConeGeometry(0.707, 1, 4).rotateY(Math.PI / 4),
  foliage: broadleaf,
}
type Form = keyof typeof shape | Miniature
type Item = { x: number; y: number; z: number; w: number; h: number; d: number; c: string; yaw: number }
function kit(assets?: Architecture) {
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
    part('shade', x + size * 0.275, 0.008, z - 0.18 * size, size * 2.09, 1, size * 1.36, '#0a1322', 0.584)
  }
  function done() {
    const group = new Group()
    const obj = new Object3D()
    const paint = new Color(),
      point = new Vector3()
    const batches: ReturnType<typeof instanceVisibility>[] = []
    for (const [name, buckets] of data) {
      // Each batch owns its GPU buffers. Rebuilding a captured city's
      // facilities must never dispose the shared source or another batch.
      const geometry =
        name in shape ? shape[name as keyof typeof shape]() : assets![name as Miniature].clone()
      if (name !== 'shade') project(geometry)
      const material =
        name === 'shade'
          ? new MeshBasicMaterial({ transparent: true, opacity: 0.64, depthWrite: false, vertexColors: true })
          : new MeshStandardMaterial({
              map: weathering,
              color: new Color(1.16, 1.15, 1.13),
              roughness: name === 'snow' || name === 'Glacier' ? 0.42 : 0.66,
              metalness: name === 'foundry' || name === 'harbour' || name === 'airstrip' ? 0.18 : 0.06,
              vertexColors: geometry.hasAttribute('color'),
            })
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
      clip(frustum: Frustum, origin?: Vector3, maxDistSq?: number) {
        for (const update of batches) update(frustum, origin, maxDistSq)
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

function decorate(quality: number, assets?: Architecture) {
  const main = kit(assets),
    towns = kit(),
    distant = kit(),
    fine = kit(assets),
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
        const h = 0.29 + 0.48 * rand(),
          w = h * (1.19 + 0.51 * rand())
        k.shade(x, z, w * 1.1)
        k.part(
          assets ? (h > 0.72 ? 'Glacier' : 'Foothills') : h > 0.72 ? 'snow' : 'peak',
          x,
          assets ? 0 : h * 0.5,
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
        const tone = rand() > 0.6 ? '#42633e' : rand() > 0.5 ? '#284938' : '#698039'
        k.shade(x, z, w * 1.47)
        const pine = forest || rand() > 0.45
        if (assets) {
          const width = w * (pine ? 1.12 : 1.39)
          k.part(
            treeStyle(r, world, pine),
            x,
            0,
            z,
            width,
            h,
            width,
            tone === '#42633e' ? '#ffefd7' : tone === '#284938' ? '#c1cccf' : '#ffffff',
            yaw,
          )
          continue
        }
        k.part('cube', x, h * 0.17, z, w * 0.144, h * 0.34, w * 0.144, '#57422f')
        if (pine) {
          k.part('pine', x, h * 0.631, z, w, h * 0.947, w, tone, yaw)
        } else k.part('foliage', x, h * 0.62, z, w * 1.25, h * 0.77, w * 1.25, tone, yaw)
      }
    }
    if (!r.city && !r.capital) continue
    const x = r.x,
      z = r.y
    const { landmark, house } = townStyle(r, world)
    const s = cityScale
    main.shade(x, z, (r.capital ? 1.01 : 0.65) * s)
    const plan = r.capital ? cityStreets.capital : cityStreets.town
    const yaw = (rand() - 0.5) * 0.29
    // At tactical scale only a compact town impression is printed. No
    // individual facilities or tall trees compete with the army counters.
    towns.shade(x, z, (r.capital ? 0.56 : 0.37) * s)
    const angle = r.id * 1.937
    for (let i = 0; i < (r.capital ? 16 : 9); i++) {
      const radius = Math.sqrt(i) * 0.099 * s
      const turn = angle + i * 2.4
      const block = (0.128 - i * 0.004) * s
      towns.part(
        'cube', x + Math.cos(turn) * radius, block * 0.28, z + Math.sin(turn) * radius * 0.84,
        block, block * 0.56, block * 0.8, ['#766757', '#948470', '#685d52'][i % 3], yaw + angle,
      )
    }
    for (const [i, [dx, dz]] of plan.entries()) {
      const px = x + dx * s,
        pz = z + dz * s
      const h = (0.273 + rand() * 0.13) * (r.capital ? 1.19 : 0.92) * s
      const w = (0.207 + 0.033 * rand()) * s
      const c = rand() < 0.5 ? '#d8af81' : '#fff0d7'
      const clay = (r.id + i) % 3 === 0
      const coarse = assets ? distant : main
      coarse.part('cube', px, h * 0.35, pz, w, h * 0.7, w, c, yaw)
      coarse.part(
        'roof',
        px,
        h * 0.85,
        pz,
        w * 1.12,
        h * 0.3,
        w * 1.12,
        !clay && house === 'Mansard' ? '#485968' : '#ac5535',
        yaw,
      )
      if (hi) {
        if (assets)
          fine.part(
            clay && !world ? 'Townhouse' : house,
            px,
            0,
            pz,
            w,
            h,
            w,
            i % 2 ? '#fff2de' : '#ffffff',
            yaw,
          )
        else fine.part('facade', px, 0, pz, w, h * 0.7, w, '#ffffff', yaw)
        fine.shade(px, pz, w * 1.58)
      }
    }
    // Small, alternating cypress clusters flank the streets. Keep them
    // out of the harbour and the centre where units and facilities sit.
    if (hi && !world) {
      const sign = r.id % 2 ? 1 : -1
      for (let i = 0; i < 3; i++) {
        const px = x + (i - 1) * 0.17 + sign * 0.12
        const pz = z - (r.capital ? 0.65 : 0.46) + (i % 2) * 0.04
        if (!contains(r, { x: px, y: pz })) continue
        const h = i === 1 ? 0.39 : 0.27
        fine.shade(px, pz, 0.21)
        if (assets)
          fine.part(treeStyle(r, world, true), px, 0, pz, 0.16, h, 0.165, i === 1 ? '#cee9d8' : '#ffffff', i)
        else {
          fine.part('cube', px, 0.055, pz, 0.035, 0.11, 0.035, '#633927')
          fine.part('foliage', px, h / 2 + 0.061, pz, 0.153, h, 0.15, i === 1 ? '#397a4b' : '#659347')
        }
      }
    }
    if (landmark) {
      const px = x - 0.304 * s,
        pz = z - 0.341 * s
      main.shade(px, pz, 0.48 * s)
      if (assets) {
        const size = (r.capital ? 0.831 : 0.698) * s
        main.part(landmark, px, 0, pz, size, size, size, '#ffffff', -0.14)
      } else main.part('belfry', px, 0, pz, 0.196 * s, 0.68 * s, 0.196 * s, '#ffffff')
    }
  }
  for (const line of rivers) {
    for (let i = 2; i < line.length; i += 7) {
      const p = line[i],
        q = line[i - 1],
        a = Math.atan2(q.x - p.x, q.y - p.y)
      main.part(assets ? 'Viaduct' : 'crossing', p.x, 0, p.y, 1, 1, 1, '#ffffff', a)
    }
  }
  return { main: main.done(), towns: towns.done(), distant: distant.done(), fine: fine.done() }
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
function facilities(key: string, assets?: Architecture) {
  const { part, shade, done } = kit(assets)
  const s = cityScale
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
        shade(pier.x, pier.y, 0.26 * s)
        part(assets ? 'Lighthouse' : 'harbour', pier.x, 0, pier.y, s, s, s, '#ffffff', a)
      }
    }
    if (field) {
      shade(x + 0.78 * s, z, 0.37 * s)
      part(assets ? 'Aerodrome' : 'airstrip', x + 0.57 * s, 0, z, s, s, s, '#ffffff')
    }
    if (factory || armor) {
      const w = (0.33 + 0.027 * (factory + armor)) * s
      const fx = x - 0.57 * s, fz = z + 0.15 * s
      shade(fx, fz, w * 1.33)
      part(assets ? 'Ironworks' : 'foundry', fx, 0, fz, assets ? w / 0.4 : w, s, s, '#ffffff')
      chimneys.push({ x: fx - 0.26 * w, y: z + 0.12 * s })
    }
    if (barracks) {
      shade(x + 0.24 * s, z - 0.46 * s, 0.36 * s)
      part(assets ? 'Barracks' : 'encampment', x + 0.24 * s, 0, z - 0.46 * s, s, s, s, '#ffffff')
    }
    if (fort) {
      const h = (0.14 + 0.039 * fort) * s
      shade(x, z + 0.52 * s, 0.41 * s)
      part(assets ? 'Bastion' : 'pillbox', x, 0, z + 0.52 * s, s, assets ? h / 0.24 : h, s, '#ffffff')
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
// The plume is a handful of camera-facing soft sprites batched across
// every factory. An irregular alpha channel breaks up their silhouette.
function vapour() {
  const n = 64,
    pixels = new Uint8Array(n * n * 4)
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const dx = (2 * (x + 0.5)) / n - 1,
        dy = (2 * (y + 0.5)) / n - 1
      const radius = Math.hypot(dx, dy)
      const wisps = 0.86 + 0.14 * Math.sin(dy * 11 + Math.sin(dx * 13)) + 0.078 * Math.sin(dx * 24 + dy * 24)
      pixels.set([238, 228, 213, Math.min(255, Math.max(0, (1 - radius) * wisps * 355))], (x + y * n) * 4)
    }
  const texture = new DataTexture(pixels, n, n)
  texture.magFilter = texture.minFilter = LinearFilter
  texture.needsUpdate = true
  return texture
}

export function Landmarks({ quality, game }: { quality: number; game?: Game }) {
  const assets = useArchitecture(quality > 0)
  const scenery = useMemo(() => decorate(quality, assets), [quality, assets])
  const key = useMemo(() => facilityRows(game), [game?.provinces])
  const buildings = useMemo(() => facilities(key, assets), [key, assets])
  const smoke = useMemo(() => {
    const mesh = new InstancedMesh(
      new PlaneGeometry(1, 1),
      new MeshBasicMaterial({ map: vapour(), transparent: true, opacity: 0.46, depthWrite: false }),
      Math.max(buildings.chimneys.length * 5, 1),
    )
    mesh.frustumCulled = false
    return mesh
  }, [buildings])
  useEffect(
    () => () => {
      free(scenery.main)
      free(scenery.towns)
      free(scenery.distant)
      free(scenery.fine)
    },
    [scenery],
  )
  useEffect(
    () => () => {
      free(buildings.batch)
      smoke.geometry.dispose()
      smoke.material.map?.dispose()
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
    }),
    [scenery, buildings],
  )
  useFrame(({ clock, camera, size }) => {
    const zoom = effectiveZoom(camera, size.height)
    view.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    const perspective = camera instanceof PerspectiveCamera
    const mainMax = perspective ? 70 : undefined
    const mainMaxSq = mainMax ? mainMax * mainMax : undefined
    const fineMaxSq = perspective ? 36 * 36 : undefined
    const townMaxSq = perspective ? 115 * 115 : undefined
    if (Math.abs(view.zoom - zoom) > 0.08 || !view.matrix.equals(view.last)) {
      view.last.copy(view.matrix)
      view.zoom = zoom
      const frustum = view.clip.setFromProjectionMatrix(view.matrix)
      const origin = perspective ? camera.position : undefined
      const table = perspective ? 18 : world ? 56 : 45
      scenery.main.group.visible = zoom > table
      scenery.towns.group.visible = zoom > 7 && zoom <= table
      if (scenery.towns.group.visible) scenery.towns.clip(frustum, origin, townMaxSq)
      buildings.batch.group.visible = scenery.main.group.visible
      if (scenery.main.group.visible) scenery.main.clip(frustum, origin, mainMaxSq)
      if (buildings.batch.group.visible) buildings.batch.clip(frustum, origin, mainMaxSq)
      scenery.fine.group.visible = quality >= 2 && zoom > (perspective ? 38 : table * 1.35)
      if (scenery.fine.group.visible) scenery.fine.clip(frustum, origin, fineMaxSq)
      scenery.distant.group.visible = scenery.main.group.visible && !scenery.fine.group.visible
      if (scenery.distant.group.visible) scenery.distant.clip(frustum, origin, mainMaxSq)
    }
    smoke.visible = quality > 0 && buildings.batch.group.visible
    if (!smoke.visible) return
    let n = 0
    basis.quaternion.copy(camera.quaternion)
    for (const p of buildings.chimneys) {
      basis.position.set(p.x, GROUND + 0.9 * cityScale, p.y)
      if (perspective && basis.position.distanceToSquared(camera.position) > 38 * 38) continue
      if (!view.clip.containsPoint(basis.position)) continue
      for (let j = 0; j < 5; j++) {
        const t = (clock.elapsedTime * 0.245 + j / 5 + p.x) % 1
        basis.position.set(p.x + t * t * 0.42 * cityScale, GROUND + (0.51 + 0.71 * t) * cityScale, p.y)
        basis.scale.setScalar((0.165 + 0.131 * t) * Math.sin(Math.PI * t) ** 0.54 * cityScale)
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
      <primitive object={scenery.towns.group} />
      <primitive object={scenery.main.group} />
      <primitive object={scenery.distant.group} />
      <primitive object={scenery.fine.group} />
      <primitive object={buildings.batch.group} />
      <primitive object={smoke} />
    </>
  )
}
