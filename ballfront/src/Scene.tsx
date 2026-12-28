import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { NoToneMapping, type OrthographicCamera } from 'three'
import { GraphicsBoundary, GraphicsFrame } from './GraphicsBoundary'
import { mountGraphics, useGraphicsStatus } from './graphics'
import { regions } from './atlas'
import type { Point, SceneProps } from './contract'
import { reachable } from './ground-routes'
import { isLand } from './scene/spacing'
import { Board, frontiers, nearestBorder } from './scene/board'
import { bindControls, cameraTick, unproject, viewState } from './scene/camera'
import { Parade } from './scene/hero'
import { Landmarks } from './scene/landmarks'
import { Ocean } from './scene/ocean'
import { useSurface } from './scene/surface'
import { Forces, type Hit } from './scene/forces'
import { frameBudget } from './scene/frame-budget'
import { groundRegion as tile } from './scene/region-index'

type MapProps = SceneProps & { blocked?: boolean }
function Atlas({
  props,
  frontier,
  hover,
}: {
  props: MapProps
  frontier: ReturnType<typeof frontiers>
  hover?: number
}) {
  const surface = useSurface(props.quality, false)
  return (
    <>
      <color attach="background" args={['#287e9b']} />
      <hemisphereLight args={['#eef6ff', '#92a9d1', 1.46]} />
      <directionalLight position={[-6, 8, 4]} color="#fff0d8" intensity={2.84} />
      <directionalLight position={[4, 3, -5]} color="#ffe1a1" intensity={2.2} />
      <Ocean surface={surface} />
      <Board surface={surface} props={props} front={frontier} hovered={hover} />
      <Landmarks quality={props.quality} game={props.game} />
    </>
  )
}
function BoardGame({ props, overlay }: { props: MapProps; overlay: RefObject<HTMLCanvasElement | null> }) {
  const view = useMemo(viewState, [])
  const canvas = useThree((s) => s.gl.domElement)
  const g = props.game
  const { blocked } = props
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
    if (props.mode === 'menu' || blocked) return
    hits.current.length = 0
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
  }, [props.mode, view, canvas, blocked])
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
      {props.mode === 'menu' ? (
        <Parade v={view} country={props.country} />
      ) : (
        <>
          <Atlas props={props} frontier={frontier} hover={hover} />
          <Forces view={view} props={props} hits={hits} overlay={overlay} />
        </>
      )}
    </>
  )
}
function Resolution({ scale, change }: { scale: number; change: (value: number) => void }) {
  const sample = useMemo(frameBudget, [])
  useFrame((_, dt) => {
    const next = sample(dt, scale)
    if (next !== scale) change(next)
  })
  return null
}
export default function Scene(props: MapProps) {
  const status = useGraphicsStatus()
  useLayoutEffect(mountGraphics, [])
  if (status === 'failed' || status === 'checking') return null
  return (
    <GraphicsBoundary>
      <MapCanvas {...props} />
    </GraphicsBoundary>
  )
}
function MapCanvas(props: MapProps) {
  const [scale, setScale] = useState(1)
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
        dpr={
          scale *
          Math.min(window.devicePixelRatio || 1, [props.mode === 'menu' ? 1 : 0.8, 1, 1.5, 2][props.quality])
        }
        gl={{
          antialias: props.quality >= 2,
          alpha: false,
          powerPreference: 'high-performance',
          toneMapping: NoToneMapping,
        }}
        flat
      >
        <GraphicsFrame />
        <Resolution scale={scale} change={setScale} />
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
