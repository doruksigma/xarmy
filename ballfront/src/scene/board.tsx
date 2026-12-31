import { useMemo, useLayoutEffect, useEffect } from 'react'
import { useFrame } from '@react-three/fiber'
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  ShapeUtils,
  Vector2,
} from 'three'
import { regions, borders, rivers } from '../atlas'
import { atlasUpdates, countryColor, hostileEdge, warNeighbors } from './map-ink'
import { reachable } from '../ground-routes'
import { landBall } from '../balls-view'
import type { Border, Game, Point, SceneProps } from '../contract'
import { boardVisibility } from './culling'
import { terrainVertex, terrainFragment, surfaceCommon, type Surface } from './surface'
import { GROUND, locate, type View } from './camera'
import { effectiveZoom } from './walk'

const habitat = { plain: 1, forest: 2, mountain: 3, desert: 4 }
const relief = { forest: '#519969', mountain: '#cbb299', sea: '#146492', desert: '#f1cc78', plain: '#b7d483' }
export { countryColor }
// Update just the edited vertex ranges for captures, fog and selection.
// Coalesce large changes (e.g. switching map modes) into one GPU transfer.
function mark(attribute: BufferAttribute, first: number, end: number) {
  if (!attribute.version) return
  const list = attribute.updateRanges
  if (list[0]?.count === attribute.array.length) return
  const last = list[list.length - 1]
  if (last && last.start + last.count === first) last.count = end - last.start
  else if (list.length < 48) attribute.addUpdateRange(first, end - first)
  else {
    attribute.clearUpdateRanges()
    attribute.addUpdateRange(0, attribute.array.length)
  }
}
function makeAtlas() {
  const points: number[] = [],
    corners: number[] = [],
    starts: number[] = []
  const walls: number[] = [],
    wallTones: number[] = []
  const base = new BufferGeometry(),
    edges = new BufferGeometry()
  for (const r of regions) {
    starts.push(points.length / 3)
    if (r.terrain === 'sea') continue
    const ring = r.polygon.map((p) => new Vector2(p.x, p.y))
    const index = points.length / 3
    for (const triangle of ShapeUtils.triangulateShape(ring, [])) {
      corners.push(triangle[0] + index, triangle[1] + index, triangle[2] + index)
    }
    for (const p of ring) points.push(p.x, GROUND, p.y)
  }
  starts.push(points.length / 3)
  for (const e of borders) {
    if ((regions[e.a].terrain === 'sea') === (regions[e.b].terrain === 'sea')) continue
    for (let i = 1; i < e.points.length; i++) {
      const p = e.points[i - 1],
        q = e.points[i]
      const light = 0.69 + 0.3 * Math.sin(Math.atan2(q.y - p.y, q.x - p.x) * 2)
      for (const [x, y, z] of [
        [p.x, 0, p.y],
        [p.x, GROUND, p.y],
        [q.x, GROUND, q.y],
        [p.x, 0, p.y],
        [q.x, GROUND, q.y],
        [q.x, 0, q.y],
      ]) {
        walls.push(x, y, z)
        const c = new Color(y ? '#665446' : '#182945').multiplyScalar(light)
        wallTones.push(c.r, c.g, c.b)
      }
    }
  }
  const color = new BufferAttribute(new Float32Array(points.length), 3).setUsage(DynamicDrawUsage)
  // One byte per vertex keeps the geographic palette independent of
  // ownership colours. Value zero reserves the political and data overlays.
  const biome = new BufferAttribute(new Uint8Array(points.length / 3), 1).setUsage(DynamicDrawUsage)
  base.setAttribute('biome', biome)
  base.setAttribute('position', new BufferAttribute(new Float32Array(points), 3))
  base.setAttribute('color', color)
  base.setIndex(corners)
  edges.setAttribute('position', new BufferAttribute(new Float32Array(walls), 3))
  edges.setAttribute('color', new BufferAttribute(new Float32Array(wallTones), 3))
  return {
    base,
    biome,
    edges,
    color,
    starts,
    changes: atlasUpdates(),
    tints: [] as string[],
    flags: new Uint8Array(regions.length),
    owners: [] as string[],
    active: new Set<Border>(),
    targets: new Set<string | undefined>(),
    enemies: new Set<string>(),
    country: '',
    selected: undefined as number | undefined,
    mode: '',
  }
}
// Layered cut edge of the raised board. Reuse the top surface shader's
// noise atlas and drift so the sides also respond to passing clouds.
const cliffVertex = `
  varying vec3 vPoint, vTint, vWorldPos;
  varying vec2 vClip;
  void main() {
    vPoint = position;
    vTint = color;
    vec4 wp = modelMatrix * vec4(position, 1.);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
    vClip = gl_Position.xy;
  }
`
const cliffFragment =
  surfaceCommon +
  `
  varying vec3 vPoint, vTint, vWorldPos;
  varying vec2 vClip;
  void main() {
    float y = vPoint.y / ${GROUND};
    vec2 p = vPoint.xz;
    float rock = texture2D(paper, p * .68).r - .5;
    float layer = y + rock * .17;
    float strata = smoothstep(.28, .33, layer) - .64 * smoothstep(.72, .78, layer);
    float lip = smoothstep(.85, .90, layer) - .78 * smoothstep(.96, 1., layer);
    // Warm sunlit sandstone/limestone cliff edge with cool wet splash line at sea level.
    vec3 col = vTint * 1.12 * (.86 + strata * .45 - lip * .28 + rock * .52);
    col += vec3(.07, .055, .028) * smoothstep(.78, .98, y);
    col = mix(col * vec3(.65, .82, .94) + vec3(.018, .085, .105), col, smoothstep(.05, .36, y));
    vec3 lit = daylight(col, p, vClip);
    gl_FragColor = vec4(aerialHaze(lit, vWorldPos), 1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`
function ribbon(paths: readonly Point[][]) {
  const points: number[] = [],
    normals: number[] = [],
    offsets: number[] = [],
    corners: number[] = []
  for (const line of paths) {
    offsets.push(points.length / 3)
    let distance = 0
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1],
        b = line[i],
        x = b.x - a.x,
        y = b.y - a.y,
        l = Math.hypot(x, y)
      if (!l) continue
      const k = points.length / 3
      for (const p of [a, b])
        for (const side of [-1, 1]) {
          const end = p === a ? -0.44 : 0.44
          points.push(p.x, 0, p.y)
          // Offset, distance along the line and side. Dashes follow all bends
          // of a border and remain attached to it when the camera turns.
          normals.push((x * end - y * side) / l, (y * end + x * side) / l, distance + (p === b ? l : 0), side)
        }
      distance += l
      corners.push(k, k + 2, k + 1, k + 1, k + 2, k + 3)
    }
  }
  offsets.push(points.length / 3)
  return {
    positions: new BufferAttribute(new Float32Array(points), 3),
    offsets,
    normals: new BufferAttribute(new Float32Array(normals), 4),
    index: new BufferAttribute(new Uint32Array(corners), 1),
  }
}
function strokeBuffers(shape: ReturnType<typeof ribbon>, altitude: number) {
  const { positions, offsets, normals, index } = shape
  const geometry = new BufferGeometry(),
    ink = new BufferAttribute(new Float32Array(positions.count * 4), 4).setUsage(DynamicDrawUsage)
  geometry.setAttribute('position', positions)
  geometry.setAttribute('offset', normals)
  geometry.setAttribute('ink', ink)
  geometry.setIndex(index)
  const colors: number[] = [],
    sizes: number[] = [],
    paint = new Color()
  let dirty = false
  return {
    geometry,
    altitude,
    set(index: number, width: number, hex: number, striped = false) {
      // A negative red channel tags the red/white layer, avoiding another
      // full dynamic buffer, draw call and border clipping pass.
      if (striped) hex = -hex
      if (colors[index] === hex && sizes[index] === width) return
      sizes[index] = width
      colors[index] = hex
      const c = paint.setHex(Math.abs(hex))
      if (striped) c.r = -c.r
      for (let j = offsets[index]; j < offsets[index + 1]; j++) ink.setXYZW(j, c.r, c.g, c.b, width)
      mark(ink, offsets[index] * 4, offsets[index + 1] * 4)
      dirty = true
    },
    flush() {
      if (dirty) ink.needsUpdate = true
      dirty = false
    },
  }
}

type Stroke = ReturnType<typeof strokeBuffers>
const strokeVertex = `
attribute vec4 offset;
attribute vec4 ink;
uniform float pixel, altitude, strokeFloor;
uniform float time;
varying vec3 vColor;
varying float coverage, along, across;
void main(){
  vColor=ink.rgb;
  float weight=abs(ink.a);
  float closeup=1.-smoothstep(.013,.09,pixel);
  if (ink.a<0.) weight*=1.+.16*sin(5.*time);
  vec3 p=position;
  p.y=altitude;
  float width=weight*pixel*(.79+.47*closeup);
  float expanded=max(width+.52*pixel,strokeFloor);
  coverage=width/max(.00001,expanded);
  // Print internal boundaries in a lighter wash than the national outline.
  if (weight<1.) coverage*=.46;
  p.xz+=offset.xy*expanded*.5;
  along=offset.z/(pixel*14.);
  across=offset.w;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
}
`
const strokeFragment = `
varying vec3 vColor;
varying float coverage, along, across;
uniform float opacity;
uniform bool river;
void main(){
  vec3 col=abs(vColor);
  if(vColor.r<0.) {
    float stripe=smoothstep(.215,.285,abs(fract(along)-.5));
    col=mix(vec3(1.08,1.02,.88),col,stripe);
  }
  if(river) {
    float bank = smoothstep(.34, .92, abs(across));
    float sheen = (1. - smoothstep(0., .38, abs(across))) * .22;
    col = mix(col + vec3(.08, .18, .28) * sheen, vec3(.012, .085, .28), bank);
  }
  float aa=min(.83,.55*fwidth(across));
  float edge=1.-smoothstep(1.-aa,1.,abs(across));
  gl_FragColor=vec4(col,opacity*coverage*edge);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`
function Ink({
  stroke,
  river = false,
  opacity,
  order,
  surface,
}: {
  stroke: Stroke
  river?: boolean
  opacity: number
  order: number
  surface: Surface
}) {
  const shader = useMemo(
    () => ({
      uniforms: {
        river: { value: river },
        time: surface.drift,
        pixel: surface.pixel,
        strokeFloor: surface.strokeFloor,
        altitude: { value: stroke.altitude },
        opacity: { value: opacity },
      },
    }),
    [surface, opacity, stroke, river],
  )
  return (
    <mesh geometry={stroke.geometry} renderOrder={order}>
      <shaderMaterial
        vertexShader={strokeVertex}
        fragmentShader={strokeFragment}
        side={DoubleSide}
        transparent
        depthWrite={false}
        args={[shader]}
        forceSinglePass
      />
    </mesh>
  )
}
const shore = borders.filter((e) => (regions[e.a].terrain === 'sea') !== (regions[e.b].terrain === 'sea'))
const inland = borders.filter((e) => regions[e.a].terrain !== 'sea' && regions[e.b].terrain !== 'sea')
function buffers() {
  const land = makeAtlas()
  const shorelines = ribbon(shore.map((e) => e.points))
  const political = ribbon(inland.map((e) => e.points))
  const foam = strokeBuffers(shorelines, 0.028),
    aqua = strokeBuffers(shorelines, 0.015)
  const riversInk = strokeBuffers(ribbon(rivers), GROUND + 0.011),
    ridges = strokeBuffers(political, GROUND + 0.015),
    edges = strokeBuffers(political, GROUND + 0.017),
    rim = strokeBuffers(shorelines, GROUND + 0.006)
  shore.forEach((_, i) => {
    aqua.set(i, 8, 0x6ac6d8)
    foam.set(i, 1.9, 0xd8f5f1)
    rim.set(i, 1.42, 0x131929)
  })
  rivers.forEach((_, i) => riversInk.set(i, 2.64, 0x419de3))
  for (const stroke of [aqua, foam, rim, riversInk]) stroke.flush()
  const clip = boardVisibility(
    [land.base, land.edges, riversInk.geometry],
    [rim.geometry, aqua.geometry, foam.geometry],
    [edges.geometry, ridges.geometry],
  )
  return { land, foam, aqua, riversInk, ridges, edges, rim, clip }
}
const inlandAt = regions.map((): number[] => [])
inland.forEach((e, i) => {
  inlandAt[e.a].push(i)
  inlandAt[e.b].push(i)
})
export type Frontier = { e: Border; region: number; country: string }
export function frontiers(props: SceneProps, reachable: Set<number>) {
  const out: Frontier[] = []
  const g = props.game
  if (!g) return out
  for (const region of reachable) {
    if (g.provinces[region].owner !== props.country) continue
    for (const index of inlandAt[region]) {
      const e = inland[index]
      const country = g.provinces[e.a === region ? e.b : e.a].owner
      if (country !== props.country) out.push({ e, region, country })
    }
  }
  return out
}
// Do not flood-fill the player's country again for every motion delta.
// Routes depend on the selected origins, territorial control and transit,
// but not elapsed time, manpower, HP or progress within a district.
export function selectedFrontiers() {
  let previous:
    | (Pick<Game, 'provinces' | 'access' | 'alliances'> & {
        country: string
        origins: Set<number>
        lines: Frontier[]
      })
    | undefined
  return (props: SceneProps): Frontier[] => {
    const { game, country, unitIds, pickingRegion } = props
    if (!game || !unitIds?.length || pickingRegion) {
      previous = undefined
      return []
    }
    const selected = new Set(unitIds)
    const origins = new Set<number>()
    for (const u of game.units)
      if (u.owner === country && selected.has(u.id) && landBall(u)) origins.add(u.region)
    if (!origins.size) return []
    const { provinces, access, alliances } = game
    const old = previous
    if (
      old &&
      old.country === country &&
      old.access === access &&
      old.alliances === alliances &&
      old.origins.size === origins.size &&
      [...origins].every((id) => old.origins.has(id)) &&
      (old.provinces === provinces || provinces.every((p, id) => p.owner === old.provinces[id].owner))
    ) {
      old.provinces = provinces
      return old.lines
    }
    const remaining = new Set(origins)
    const eligible = new Set<number>()
    for (const origin of remaining)
      for (const id of reachable(game, country, origin)) {
        remaining.delete(id)
        if (provinces[id].owner === country) eligible.add(id)
      }
    const lines = frontiers(props, eligible)
    previous = { country, origins, provinces, access, alliances, lines }
    return lines
  }
}

export function nearestBorder(v: View, p: Point, visible: Frontier[], radius: number) {
  let nearest: Frontier | undefined,
    best = radius ** 2
  for (const f of visible) {
    const line = f.e.points
    for (let i = 1; i < line.length; i++) {
      const a = locate(line[i - 1].x, line[i - 1].y, v),
        b = locate(line[i].x, line[i].y, v)
      const dx = b.x - a.x,
        dy = b.y - a.y
      const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)))
      const d = (p.x - a.x - t * dx) ** 2 + (p.y - a.y - t * dy) ** 2
      if (d < best) {
        best = d
        nearest = f
      }
    }
  }
  return nearest
}
export function closestEdge(ground: Point, visible: Frontier[], radius: number) {
  let nearest: Frontier | undefined,
    best = radius ** 2
  for (const f of visible) {
    const line = f.e.points
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1],
        b = line[i]
      const dx = b.x - a.x,
        dy = b.y - a.y
      const t = Math.max(
        0,
        Math.min(1, ((ground.x - a.x) * dx + (ground.y - a.y) * dy) / (dx * dx + dy * dy || 1)),
      )
      const d = (ground.x - a.x - t * dx) ** 2 + (ground.y - a.y - t * dy) ** 2
      if (d < best) {
        best = d
        nearest = f
      }
    }
  }
  return nearest
}
export function Board({
  props,
  front,
  hovered,
  surface,
}: {
  surface: Surface
  props: SceneProps
  front: Frontier[]
  hovered?: number
}) {
  const b = useMemo(buffers, [])
  const shader = useMemo(() => ({ uniforms: surface }), [surface])
  useFrame(({ camera, size }) => b.clip(camera, effectiveZoom(camera, size.height)), -2)
  useEffect(
    () => () => {
      b.land.base.dispose()
      b.land.edges.dispose()
      for (const s of [b.rim, b.aqua, b.foam, b.ridges, b.edges, b.riversInk]) s.geometry.dispose()
    },
    [b],
  )
  const { country, game: g, mode, layer, selected } = props
  useLayoutEffect(() => {
    const land = b.land
    const owners = land.owners
    const changed = new Set<number>()
    let colorChanged = false,
      biomeChanged = false
    const allies = new Set<string>()
    // Legal titles may differ from actual military control.
    const enemies = warNeighbors(layer === 'sovereignty' ? [] : (g?.wars ?? []), country)
    if (layer === 'diplomacy' && g) {
      for (const pair of g.alliances)
        if (pair.includes(country)) for (const member of pair) allies.add(member)
    }
    const strength = new Set<number>()
    if (layer === 'military' && g) for (const u of g.units) strength.add(u.region)
    const white = new Color('#fff4bb'),
      fog = new Color('#293955'),
      c = new Color()
    for (const r of land.changes(props, hovered)) {
      if (r.terrain === 'sea') continue
      const p = g?.provinces[r.id],
        id =
          (layer === 'sovereignty' ? g?.chronicle?.titles[r.id] : undefined) ??
          p?.owner ??
          props.previewOwners?.[r.id] ??
          r.home
      if (owners[r.id] !== id) {
        owners[r.id] = id
        changed.add(r.id)
      }
      let tint = countryColor(id)
      if (mode === 'play') {
        switch (layer) {
          case 'terrain':
            tint = relief[r.terrain]
            break
          case 'diplomacy':
            tint =
              id === country
                ? '#5aa3f0'
                : allies.has(id)
                  ? '#63c784'
                  : enemies.has(id)
                    ? '#e66954'
                    : '#abaca9'
            break
          case 'supply':
            tint = id !== country ? '#84919c' : p?.supplied === false ? '#d76339' : '#67b894'
            break
          case 'economy':
            tint = r.oil ? '#9e7bcb' : p?.build.factory ? '#faba55' : r.city ? '#a9d58a' : '#6a9b90'
            break
          case 'military':
            tint = strength.has(r.id) ? (id === country ? '#68b6f9' : '#e79861') : '#678272'
            break
        }
      }
      const flags =
        (mode === 'select' && id === country ? 1 : 0) |
        (mode === 'play' && p?.visible === false && id !== country ? 2 : 0) |
        (hovered === r.id ? 4 : 0) |
        (mode === 'play' && selected === r.id ? 8 : 0) |
        // Keep country colors at every zoom unless the player explicitly selects terrain.
        (layer === 'terrain' || mode === 'menu' ? 0 : 16)
      if (land.tints[r.id] === tint && land.flags[r.id] === flags) continue
      // Capture, fog and war/peace transitions can change the ink even
      // when the pointer and the selected army have not moved.
      if (enemies.has(id) && (land.flags[r.id] ^ flags) & 2) changed.add(r.id)
      land.tints[r.id] = tint
      land.flags[r.id] = flags
      // Preserve the old large-scale colour variation between provinces.
      c.set(tint).multiplyScalar(0.955 + 0.07 * Math.cos((r.parent ?? r.id) * 77))
      if (flags & 1) c.lerp(white, 0.32)
      if (flags & 2) c.lerp(fog, 0.26)
      if (flags & 4) c.lerp(white, 0.19)
      if (flags & 8) c.lerp(white, 0.4)
      const first = land.starts[r.id],
        end = land.starts[r.id + 1]
      for (let i = first; i < end; i++) land.color.setXYZ(i, c.r, c.g, c.b)
      // Selection and hover affect the wash, never the underlying material.
      // Previously the ground detail disappeared on every pointer crossing.
      const biome = flags & 16 ? 0 : habitat[r.terrain]
      if (land.biome.getX(first) !== biome) {
        land.biome.array.fill(biome, first, end)
        mark(land.biome, first, end)
        biomeChanged = true
      }
      mark(land.color, first * 3, end * 3)
      colorChanged = true
    }
    if (colorChanged) land.color.needsUpdate = true
    if (biomeChanged) land.biome.needsUpdate = true

    // Movement, economy, hover, and fog-only updates do not repaint borders.
    const targets = new Set<string | undefined>()
    if (front.length && g) {
      const selectedIds = new Set(props.unitIds)
      const assigned = new Set<number>()
      for (const u of g.units) {
        if (u.commander !== undefined && u.owner === country && selectedIds.has(u.id))
          assigned.add(u.commander)
      }
      for (const c of g.commanders)
        if (assigned.has(c.id) && c.owner === country && ['guard', 'advance', 'attack'].includes(c.order))
          targets.add(c.border)
    }
    // A capture or a fog change only affects the adjacent segments.
    // Keep the full rebuild for a change of seat, layer style or orders.
    const local =
      (mode === 'play' || !changed.size) &&
      land.mode === mode &&
      land.enemies.size === enemies.size &&
      [...enemies].every((id) => land.enemies.has(id)) &&
      land.country === country &&
      land.selected === selected &&
      land.active.size === front.length &&
      front.every((v) => land.active.has(v.e)) &&
      land.targets.size === targets.size &&
      [...targets].every((id) => land.targets.has(id))
    if (local && changed.size === 0) return
    land.mode = mode
    land.enemies = enemies
    land.country = country
    land.selected = selected
    land.targets = targets
    if (!local) land.active = new Set(front.map((f) => f.e))
    const edge = (e: Border, i: number) => {
      const a = owners[e.a],
        z = owners[e.b]
      const accent = mode === 'play' && selected !== undefined && (e.a === selected || e.b === selected)
      const choose = mode === 'select' && a !== z && (a === country || z === country)
      const available = land.active.has(e)
      const gold = available && (targets.has(a) || targets.has(z))
      if (choose || accent || available) {
        b.ridges.set(i, gold ? 8 : 4.5, 0x283048)
        b.edges.set(i, gold ? -5.5 : available ? 3 : 2.9, gold ? 0xffdc05 : available ? 0x7affef : 0xffce59)
      } else if (a !== z) {
        const obscured = Boolean((land.flags[e.a] | land.flags[e.b]) & 2)
        if (hostileEdge(a, z, country, enemies, obscured)) {
          b.ridges.set(i, 5.4, 0x5c0d0a)
          b.edges.set(i, 4.1, 0xe81e17, false)
        } else {
          b.ridges.set(i, 2.5, 0x1a1922)
          b.edges.set(i, 1.8, 0x0e0f15)
        }
      } else {
        b.ridges.set(i, 0, 0x000000)
        const seam =
          regions[e.a].home === regions[e.b].home && regions[e.a].province === regions[e.b].province
        b.edges.set(i, seam ? (mode === 'menu' ? 0 : 0.62) : mode === 'menu' ? 0.42 : 0.9, 0x5d5347)
      }
    }
    if (local) {
      for (const id of changed) for (const i of inlandAt[id]) edge(inland[i], i)
    } else {
      inland.forEach(edge)
      // Coastline width depends only on country selection and district selection.
      shore.forEach((e, i) => {
        const choose = mode === 'select' && (owners[e.a] === country || owners[e.b] === country)
        const accent = mode === 'play' && (e.a === selected || e.b === selected)
        b.rim.set(i, choose || accent ? 3.4 : 1.42, choose || accent ? 0xffde68 : 0x131929)
      })
    }
    b.ridges.flush()
    b.edges.flush()
    b.rim.flush()
  }, [b, g, mode, layer, country, props.unitIds, props.previewOwners, front, hovered, selected])
  return (
    <>
      <mesh geometry={b.land.base}>
        <shaderMaterial
          args={[shader]}
          vertexShader={terrainVertex}
          fragmentShader={terrainFragment}
          vertexColors
          side={DoubleSide}
        />
      </mesh>
      <mesh geometry={b.land.edges}>
        <shaderMaterial
          args={[shader]}
          vertexShader={cliffVertex}
          fragmentShader={cliffFragment}
          vertexColors
          side={DoubleSide}
        />
      </mesh>
      <Ink surface={surface} stroke={b.aqua} opacity={0.18} order={1} />
      <Ink surface={surface} stroke={b.foam} opacity={0.39} order={2} />
      <Ink surface={surface} stroke={b.rim} opacity={0.9} order={3} />
      <Ink surface={surface} stroke={b.riversInk} river opacity={0.95} order={4} />
      <Ink surface={surface} stroke={b.ridges} opacity={0.82} order={5} />
      <Ink surface={surface} stroke={b.edges} opacity={0.96} order={6} />
    </>
  )
}
