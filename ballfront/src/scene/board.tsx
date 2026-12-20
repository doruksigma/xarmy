import { useMemo, useLayoutEffect, useEffect } from 'react'
import { useFrame } from '@react-three/fiber'
import { BufferAttribute, BufferGeometry, Color, DoubleSide, ShapeUtils, Vector2 } from 'three'
import { regions, nation, borders, rivers } from '../atlas'
import type { Border, Point, SceneProps } from '../contract'
import { boardVisibility } from './culling'
import { terrainVertex, terrainFragment, type Surface } from './surface'
import { GROUND, locate, type View } from './camera'

const relief = { forest: '#519969', mountain: '#cbb299', sea: '#146492', desert: '#f1cc78', plain: '#b7d483' }
export const countryColor = (id: string) => nation[id]?.color ?? '#919fad'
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
        const c = new Color(y ? '#d2b485' : '#755a3f').multiplyScalar(light)
        wallTones.push(c.r, c.g, c.b)
      }
    }
  }
  const color = new BufferAttribute(new Float32Array(points.length), 3)
  base.setAttribute('position', new BufferAttribute(new Float32Array(points), 3))
  base.setAttribute('color', color)
  base.setIndex(corners)
  edges.setAttribute('position', new BufferAttribute(new Float32Array(walls), 3))
  edges.setAttribute('color', new BufferAttribute(new Float32Array(wallTones), 3))
  return { base, edges, color, starts, colors: [] as number[] }
}
function strokeBuffers(paths: readonly Point[][], altitude: number) {
  const points: number[] = [],
    normals: number[] = [],
    offsets: number[] = [],
    corners: number[] = []
  for (const line of paths) {
    offsets.push(points.length / 3)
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
          points.push(p.x, altitude, p.y)
          normals.push((x * end - y * side) / l, (y * end + x * side) / l)
        }
      corners.push(k, k + 2, k + 1, k + 1, k + 2, k + 3)
    }
  }
  offsets.push(points.length / 3)
  const geometry = new BufferGeometry(),
    ink = new BufferAttribute(new Float32Array((points.length / 3) * 4), 4)
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(points), 3))
  geometry.setAttribute('offset', new BufferAttribute(new Float32Array(normals), 2))
  geometry.setAttribute('ink', ink)
  geometry.setIndex(corners)
  const colors: number[] = [],
    sizes: number[] = []
  return {
    geometry,
    set(index: number, width: number, color: string) {
      const hex = parseInt(color.slice(1), 16)
      if (colors[index] === hex && sizes[index] === width) return
      sizes[index] = width
      colors[index] = hex
      const c = new Color(hex)
      for (let j = offsets[index]; j < offsets[index + 1]; j++) ink.setXYZW(j, c.r, c.g, c.b, width)
      ink.needsUpdate = true
    },
  }
}

type Stroke = ReturnType<typeof strokeBuffers>
const strokeVertex = `
attribute vec2 offset;
attribute vec4 ink;
uniform float pixel;
uniform float time;
varying vec3 vColor;
void main(){
  vColor=ink.rgb;
  float weight=abs(ink.a);
  if(!isOrthographic && weight<1.)weight*=1.-smoothstep(.08,.26,pixel);
  if(ink.a<0.)weight*=1.+.16*sin(5.*time);
  vec3 p=position;
  p.xz+=offset*weight*pixel*.5;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
}
`
const strokeFragment = `
varying vec3 vColor;
uniform float opacity;
uniform vec2 fogRange;
void main(){
  gl_FragColor=vec4(vColor,opacity * (1. - smoothstep(fogRange.x, fogRange.y, 1. / gl_FragCoord.w)));
  #include <colorspace_fragment>
}
`
function Ink({
  stroke,
  opacity,
  order,
  surface,
}: {
  stroke: Stroke
  opacity: number
  order: number
  surface: Surface
}) {
  const shader = useMemo(
    () => ({
      uniforms: {
        time: surface.drift,
        pixel: surface.pixel,
        fogRange: surface.fogRange,
        opacity: { value: opacity },
      },
    }),
    [surface, opacity],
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
  const shorelines = shore.map((e) => e.points)
  const political = inland.map((e) => e.points)
  const foam = strokeBuffers(shorelines, 0.028),
    aqua = strokeBuffers(shorelines, 0.015)
  const riversInk = strokeBuffers(rivers, GROUND + 0.011),
    ridges = strokeBuffers(political, GROUND + 0.015),
    edges = strokeBuffers(political, GROUND + 0.017),
    rim = strokeBuffers(shorelines, GROUND + 0.006)
  shore.forEach((_, i) => {
    aqua.set(i, 8, '#55cde0')
    foam.set(i, 2.3, '#c2f4e6')
    rim.set(i, 1.5, '#ffefb3')
  })
  rivers.forEach((_, i) => riversInk.set(i, 1.45, '#4097bd'))
  return { land, foam, aqua, riversInk, ridges, edges, rim }
}
export type Frontier = { e: Border; region: number; country: string }
export function frontiers(props: SceneProps, reachable: Set<number>) {
  const out: Frontier[] = []
  const g = props.game
  if (!g) return out
  for (const e of inland) {
    const a = g.provinces[e.a].owner,
      b = g.provinces[e.b].owner
    if (a === b) continue
    if (a === props.country && reachable.has(e.a)) out.push({ e, region: e.a, country: b })
    if (b === props.country && reachable.has(e.b)) out.push({ e, region: e.b, country: a })
  }
  return out
}
export function nearestBorder(v: View, p: Point, visible: Frontier[], radius: number) {
  return closestEdge(p, visible, radius, v)
}

// The tactical map measures in pixels. A perspective ray picks on the ground plane.
export function closestEdge(p: Point, visible: Frontier[], radius: number, v?: View) {
  let nearest: Frontier | undefined,
    best = radius ** 2
  for (const f of visible) {
    const line = f.e.points
    for (let i = 1; i < line.length; i++) {
      const a = v ? locate(line[i - 1].x, line[i - 1].y, v) : line[i - 1],
        b = v ? locate(line[i].x, line[i].y, v) : line[i]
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
  const clip = useMemo(
    () =>
      boardVisibility([
        b.land.base,
        b.land.edges,
        ...[b.rim, b.aqua, b.foam, b.ridges, b.edges, b.riversInk].map((s) => s.geometry),
      ]),
    [b],
  )
  useFrame(({ camera }) => clip(camera), -2)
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
    const owners = regions.map((r) => g?.provinces[r.id]?.owner ?? r.home)
    const allies = new Set(g?.alliances.filter((pair) => pair.includes(country)).flat())
    const enemies = new Set(g?.wars.filter((pair) => pair.includes(country)).flat())
    const selectedIds = new Set(props.unitIds)
    const assigned = new Set(
      g?.units.filter((u) => u.owner === country && selectedIds.has(u.id)).map((u) => u.commander),
    )
    const targets = new Set(
      g?.commanders
        .filter(
          (c) =>
            assigned.has(c.id) && c.owner === country && ['guard', 'advance', 'attack'].includes(c.order),
        )
        .map((c) => c.border),
    )
    const active = new Set(front.map((f) => f.e))
    const strength = new Map<number, number>()
    if (layer === 'military' && g)
      for (const u of g.units) strength.set(u.region, (strength.get(u.region) ?? 0) + 1)
    const white = new Color('#fff4bb'),
      fog = new Color('#293955'),
      c = new Color()
    for (const r of regions) {
      if (r.terrain === 'sea') continue
      const p = g?.provinces[r.id],
        id = owners[r.id]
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
            tint = strength.get(r.id) ? (id === country ? '#68b6f9' : '#e79861') : '#678272'
            break
        }
      }
      c.set(tint).multiplyScalar(0.955 + 0.07 * Math.cos(r.id * 77))
      if (mode === 'select' && id === country) c.lerp(white, 0.32)
      if (mode === 'play' && p?.visible === false && id !== country) c.lerp(fog, 0.4)
      if (hovered === r.id) c.lerp(white, 0.19)
      if (mode === 'play' && selected === r.id) c.lerp(white, 0.4)
      const value = c.getHex()
      if (land.colors[r.id] === value) continue
      land.colors[r.id] = value
      for (let i = land.starts[r.id]; i < land.starts[r.id + 1]; i++) land.color.setXYZ(i, c.r, c.g, c.b)
      land.color.needsUpdate = true
    }
    inland.forEach((e, i) => {
      const a = owners[e.a],
        z = owners[e.b]
      const accent = mode === 'play' && selected !== undefined && (e.a === selected || e.b === selected)
      const choose = mode === 'select' && a !== z && (a === country || z === country)
      const available = active.has(e)
      const gold = available && (targets.has(a) || targets.has(z))
      if (choose || accent || available) {
        b.ridges.set(i, gold ? 8 : 4.5, '#283048')
        b.edges.set(
          i,
          gold ? -5.5 : available ? 3 : 2.9,
          gold ? '#ffdc05' : available ? '#7affef' : '#ffce59',
        )
      } else if (a !== z) {
        b.ridges.set(i, 2.5, '#4b4950')
        b.edges.set(i, 1.17, '#fff1ca')
      } else {
        b.ridges.set(i, 0, '#000000')
        const seam =
          regions[e.a].home === regions[e.b].home && regions[e.a].province === regions[e.b].province
        b.edges.set(i, seam ? 0 : mode === 'menu' ? 0.42 : 0.83, '#535668')
      }
    })
    shore.forEach((e, i) => {
      const choose = mode === 'select' && [owners[e.a], owners[e.b]].includes(country)
      const accent = mode === 'play' && [e.a, e.b].includes(selected ?? -1)
      b.rim.set(i, choose || accent ? 3.4 : 1.55, choose || accent ? '#ffde68' : '#ffefb3')
    })
  }, [b, g, mode, layer, country, props.unitIds, front, hovered, selected])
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
        <meshBasicMaterial vertexColors side={DoubleSide} />
      </mesh>
      <Ink surface={surface} stroke={b.aqua} opacity={0.18} order={1} />
      <Ink surface={surface} stroke={b.foam} opacity={0.77} order={2} />
      <Ink surface={surface} stroke={b.rim} opacity={0.9} order={3} />
      <Ink surface={surface} stroke={b.riversInk} opacity={0.88} order={4} />
      <Ink surface={surface} stroke={b.ridges} opacity={0.82} order={5} />
      <Ink surface={surface} stroke={b.edges} opacity={0.77} order={6} />
    </>
  )
}
