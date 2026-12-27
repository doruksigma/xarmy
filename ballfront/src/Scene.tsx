import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { Fog, NoToneMapping, PerspectiveCamera, Vector2, type OrthographicCamera } from 'three'
import { GraphicsBoundary, GraphicsFrame } from './GraphicsBoundary'
import { mountGraphics, useGraphicsStatus } from './graphics'
import { regions } from './atlas'
import type { Point, SceneProps } from './contract'
import { reachable } from './ground-routes'
import { isLand } from './scene/spacing'
import { Board, frontiers, nearestBorder, closestEdge } from './scene/board'
import { bindControls, cameraTick, GROUND, locate, unproject, viewState } from './scene/camera'
import { Parade } from './scene/hero'
import { Landmarks } from './scene/landmarks'
import { Sky } from './scene/sky'
import { Ocean } from './scene/ocean'
import { useSurface } from './scene/surface'
import { Forces, type Hit } from './scene/forces'
import { WalkerModel } from './scene/WalkerModel'
import {
  mapWalkerSize,
  viewDepth,
  bindMovement,
  bindWalk,
  followWalker,
  stepWalker,
  walkPoint,
  type Walk,
} from './scene/walk'
import { frameBudget } from './scene/frame-budget'
import { groundRegion as tile } from './scene/walkground'

type MapProps = SceneProps & {
  walker?: Walk
  walking?: boolean
  blocked?: boolean
  onWalk?: () => void
}
function BoardGame({ props, overlay }: { props: MapProps; overlay: RefObject<HTMLCanvasElement | null> }) {
  const view = useMemo(viewState, [])
  const surface = useSurface(props.quality, props.mode === 'menu')
  const canvas = useThree((s) => s.gl.domElement)
  const g = props.game
  const { walker, walking, blocked } = props
  const set = useThree((s) => s.set)
  const get = useThree((s) => s.get)
  const fog = useMemo(() => new Fog('#c9e2ed', 7, 35), [])
  const follow = useMemo(() => new PerspectiveCamera(52, 1, 0.055, 68), [])
  useLayoutEffect(() => {
    if (!walking) return
    const previous = get().camera
    set({ camera: follow })
    return () => set({ camera: previous })
  }, [walking, follow, set, get])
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
    return bindMovement(view, walker, () => !!hot.current.props.walking, canvas)
  }, [props.mode, view, walker, blocked, canvas])
  useEffect(() => {
    if (props.mode === 'menu' || blocked) return
    hits.current.length = 0
    if (walking && walker) {
      setHover(undefined)
      return bindWalk(canvas, walker, (p, touch) => {
        const { props: state, frontier: edges } = hot.current
        // City labels and troops are drawn in screen coordinates. Exact hits
        // outrank the extra tap radius on touchscreens.
        let hit: Hit | undefined
        let best = Infinity
        for (const candidate of hits.current) {
          const d = Math.hypot(candidate.x - p.x, candidate.y - p.y)
          if (d > Math.max(candidate.radius, touch ? 18 : 8)) continue
          const score = d + (d > candidate.radius ? 100 : 0)
          if (score < best) {
            hit = candidate
            best = score
          }
        }
        if (hit) {
          if (hit.id < 0 || state.pickingRegion) state.onRegion(hit.region)
          else state.onUnit(hit.id)
          return
        }
        const ndc = new Vector2((p.x * 2) / canvas.clientWidth - 1, 1 - (p.y * 2) / canvas.clientHeight)
        const ground = walkPoint(follow, ndc)
        if (!ground) return
        const id = tile(ground)
        if (id === undefined) return
        const distance = Math.hypot(
          ground.x - follow.position.x,
          ground.y - follow.position.z,
          follow.position.y - GROUND,
        )
        const radius = Math.min(1.6, ((touch ? 20 : 10) * distance) / (canvas.clientHeight * follow.zoom))
        const border = closestEdge(ground, edges, radius)
        if (border) state.onRegion(border.region, border.country)
        else state.onRegion(id)
      })
    }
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
        if (
          !hit &&
          state.walker &&
          state.onWalk &&
          !state.pickingRegion &&
          !state.unitIds?.length &&
          view.zoom >= 14
        ) {
          const { x, y } = state.walker.pose
          const projected = locate(
            x,
            y,
            view,
            GROUND + state.walker.pose.elevation + state.walker.pose.jump + mapWalkerSize(view) * 0.5,
          )
          if (
            Math.hypot(projected.x - p.x, projected.y - p.y) <
            Math.max(touch ? 20 : 11, view.zoom * mapWalkerSize(view) * 0.4)
          ) {
            state.onWalk()
            return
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
  }, [props.mode, view, canvas, walker, walking, blocked, follow])
  useFrame((_, dt) => {
    if (walker && !blocked) stepWalker(walker, dt, walking ? undefined : view)
  }, -5)
  useFrame(({ camera, size, clock }, dt) => {
    if (walking && walker) {
      followWalker(walker, follow, size.width / size.height)
      const depth = viewDepth(follow)
      fog.near = Math.max(7, depth * 1.48)
      fog.far = Math.max(35, depth * 2.5 + 15)
      return
    }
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
      <color attach="background" args={[walking ? '#c9e2ed' : '#287e9b']} />
      {walking && <primitive attach="fog" object={fog} />}
      {walking && <Sky surface={surface} />}
      {walker && <WalkerModel pose={walker.pose} map={walking ? undefined : view} />}
      <hemisphereLight args={['#eef6ff', '#92a9d1', 1.46]} />
      <directionalLight position={[-6, 8, 4]} color="#fff0d8" intensity={2.84} />
      <directionalLight
        position={[4, 3, -5]}
        color={walking ? '#cbecff' : '#ffe1a1'}
        intensity={walking ? 1.84 : 2.2}
      />
      <Ocean surface={surface} />
      <Board surface={surface} props={props} front={frontier} hovered={hover} />
      <Landmarks avatar={walker?.pose} quality={props.quality} game={g} />
      {props.mode === 'menu' ? (
        <Parade v={view} country={props.country} />
      ) : (
        <Forces
          avatar={walker?.pose}
          walk={walking ? walker : undefined}
          view={view}
          props={props}
          hits={hits}
          overlay={overlay}
        />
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
