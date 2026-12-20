import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { NoToneMapping, type OrthographicCamera } from 'three'
import { regions } from './atlas'
import type { Point, SceneProps } from './contract'
import { reachable } from './ground-routes'
import { isLand } from './scene/spacing'
import { Board, frontiers, nearestBorder } from './scene/board'
import { bindControls, cameraTick, unproject, viewState } from './scene/camera'
import { Parade } from './scene/hero'
import { inside, Landmarks } from './scene/landmarks'
import { Ocean } from './scene/ocean'
import { useSurface } from './scene/surface'
import { Forces, type Hit } from './scene/forces'

const bounds = regions.map((r) => ({
  x0: Math.min(...r.polygon.map((p) => p.x)),
  x1: Math.max(...r.polygon.map((p) => p.x)),
  y0: Math.min(...r.polygon.map((p) => p.y)),
  y1: Math.max(...r.polygon.map((p) => p.y)),
}))
function tile(p: Point) {
  for (let i = 0; i < bounds.length; i++) {
    const b = bounds[i]
    if (p.x >= b.x0 && p.x <= b.x1 && p.y >= b.y0 && p.y <= b.y1 && inside(p, regions[i].polygon)) return i
  }
  return undefined
}
function BoardGame({ props, overlay }: { props: SceneProps; overlay: RefObject<HTMLCanvasElement | null> }) {
  const view = useMemo(viewState, [])
  const surface = useSurface(props.quality, props.mode === 'menu')
  const canvas = useThree((s) => s.gl.domElement)
  const g = props.game
  const frontier = useMemo(() => {
    if (!g || !props.unitIds?.length || props.pickingRegion) return []
    const selected = new Set(props.unitIds)
    const origins = new Set(
      g.units
        .filter((u) => u.owner === props.country && selected.has(u.id) && isLand(u))
        .map((u) => u.region),
    )
    if (!origins.size) return []
    const eligible = new Set<number>()
    for (const origin of origins) {
      const area = reachable(g, props.country, origin)
      for (const id of area) origins.delete(id)
      for (const id of area) if (g.provinces[id].owner === props.country) eligible.add(id)
    }
    return frontiers(props, eligible)
  }, [g, props.country, props.unitIds, props.pickingRegion])
  const [hover, setHover] = useState<number>()
  const hits = useRef<Hit[]>([])
  const hot = useRef({ props, frontier })
  hot.current = { props, frontier }
  useEffect(() => {
    if (props.mode === 'menu') return
    function click(p: Point, touch: boolean) {
      const { props: state, frontier: edges } = hot.current
      if (state.mode === 'play') {
        const border = nearestBorder(view, p, edges, touch ? 22 : 11)
        let best = Infinity,
          hit: Hit | undefined
        for (const candidate of hits.current) {
          const d = Math.hypot(candidate.x - p.x, candidate.y - p.y)
          if (d < Math.max(candidate.radius, touch ? 19 : 9) && d < best) {
            best = d
            hit = candidate
          }
        }
        const id = tile(unproject(p, view))
        const direct = hit && best <= hit.radius
        if (
          hit &&
          state.pickingRegion &&
          direct &&
          regions[hit.region].city &&
          state.game?.provinces[hit.region].owner === state.country
        ) {
          state.onRegion(hit.region)
          return
        }
        if (
          id !== undefined &&
          regions[id].city &&
          state.game?.provinces[id].owner === state.country &&
          !direct
        ) {
          state.onRegion(id)
          return
        }
        if (border && !direct) {
          state.onRegion(border.region, border.country)
          return
        }
        if (hit && !state.pickingRegion) {
          state.onUnit(hit.id)
          return
        }
      }
      const id = tile(unproject(p, view))
      if (id !== undefined) state.onRegion(id)
      else state.onCancel()
    }
    return bindControls(
      canvas,
      view,
      click,
      () => hot.current.props.onCancel(),
      (p) => {
        const id = p ? tile(unproject(p, view)) : undefined
        setHover(id)
        canvas.style.cursor = id !== undefined ? 'pointer' : 'grab'
      },
    )
  }, [props.mode, view, canvas])
  useFrame(({ camera, size, clock }, dt) => {
    cameraTick(
      view,
      props,
      camera as OrthographicCamera,
      size.width,
      size.height,
      clock.elapsedTime,
      Math.min(dt, 0.066),
    )
  }, -3)
  return (
    <>
      <color attach="background" args={['#287e9b']} />
      <hemisphereLight args={['#e3f2ff', '#939dc1', 1.65]} />
      <directionalLight position={[-6, 8, 4]} color="#ffebc8" intensity={2.55} />
      <directionalLight position={[4, 3, -5]} color="#ffe6a8" intensity={1.88} />
      <Ocean surface={surface} />
      <Board surface={surface} props={props} front={frontier} hovered={hover} />
      <Landmarks quality={props.quality} game={g} />
      {props.mode === 'menu' ? (
        <Parade v={view} country={props.country} />
      ) : (
        <Forces view={view} props={props} hits={hits} overlay={overlay} />
      )}
    </>
  )
}
export default function Scene(props: SceneProps) {
  const overlay = useRef<HTMLCanvasElement>(null)
  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        pointerEvents: props.mode === 'menu' ? 'none' : 'auto',
        background: '#526e79',
        overflow: 'hidden',
      }}
    >
      <Canvas
        orthographic
        camera={{ near: 0.1, far: 610, position: [0, 230, 100] }}
        dpr={Math.min(
          window.devicePixelRatio || 1,
          [props.mode === 'menu' ? 1 : 0.8, 1, 1.5, 2][props.quality],
        )}
        gl={{
          antialias: props.quality > 0,
          alpha: false,
          powerPreference: 'high-performance',
          toneMapping: NoToneMapping,
        }}
        flat
      >
        <BoardGame props={props} overlay={overlay} />
      </Canvas>
      {props.mode !== 'menu' && (
        <canvas
          aria-hidden
          ref={overlay}
          style={{ pointerEvents: 'none', position: 'absolute', inset: 0, width: '100%', height: '100%' }}
        />
      )}
    </div>
  )
}
