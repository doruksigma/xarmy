import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { Fog, NoToneMapping, PerspectiveCamera, Vector2, type OrthographicCamera } from 'three'
import { GraphicsBoundary, GraphicsFrame } from './GraphicsBoundary'
import { mountGraphics, useGraphicsStatus } from './graphics'
import { regions } from './atlas'
import type { Point, SceneProps } from './contract'
import type { Pocket } from './encirclement'
import { reachable } from './ground-routes'
import { isLand } from './scene/spacing'
import { Board, closestEdge, frontiers, nearestBorder } from './scene/board'
import { bindControls, cameraTick, GROUND, locate, unproject, viewState } from './scene/camera'
import { Parade } from './scene/hero'
import { Landmarks } from './scene/landmarks'
import { Ocean } from './scene/ocean'
import { Sky } from './scene/sky'
import { useSurface } from './scene/surface'
import { Forces, type Hit } from './scene/forces'
import { WalkerModel } from './scene/WalkerModel'
import {
  bindMovement,
  bindWalk,
  effectiveZoom,
  followWalker,
  mapWalkerSize,
  moveWalkerTo,
  stepWalker,
  viewDepth,
  walkPoint,
  type Walk,
} from './scene/walk'
import { frameBudget } from './scene/frame-budget'
import { groundRegion as tile } from './scene/region-index'

type MapProps = SceneProps & {
  walker?: Walk
  walking?: boolean
  showAvatar?: boolean
  blocked?: boolean
  onWalk?: () => void
  pockets?: Pocket[]
}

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
  const fog = useMemo(() => new Fog('#c9e2ed', 22, 66), [])
  useFrame(({ camera }) => {
    if (!props.walking || !(camera instanceof PerspectiveCamera)) return
    const depth = viewDepth(camera)
    fog.near = Math.max(20, depth * 1.55)
    fog.far = Math.max(58, depth * 3.3 + 22)
  })
  return (
    <>
      <color attach="background" args={[props.walking ? '#c9e2ed' : '#3278ab']} />
      {props.walking && <primitive object={fog} attach="fog" />}
      <hemisphereLight args={['#f7fbff', '#9bb2d6', 1.62]} />
      <directionalLight position={[-6, 8, 4]} color="#fff3df" intensity={2.85} />
      <directionalLight position={[4, 3, -5]} color="#ffe5ab" intensity={2.15} />
      {props.walking && <Sky surface={surface} />}
      <Ocean surface={surface} />
      <Board surface={surface} props={props} front={frontier} hovered={hover} />
      <Landmarks quality={props.quality} game={props.game} />
    </>
  )
}

function BoardGame({ props, overlay }: { props: MapProps; overlay: RefObject<HTMLCanvasElement | null> }) {
  const view = useMemo(viewState, [])
  const canvas = useThree((s) => s.gl.domElement)
  const set = useThree((s) => s.set)
  const get = useThree((s) => s.get)
  const follow = useMemo(() => new PerspectiveCamera(50, 1, 0.08, 220), [])
  const g = props.game
  const { walker, walking, blocked, pockets } = props
  const lastFocus = useRef<number | undefined>(props.focus?.key)

  useLayoutEffect(() => {
    if (!walking) return
    const previous = get().camera
    set({ camera: follow })
    return () => set({ camera: previous })
  }, [walking, follow, set, get])

  // Pressing F, clicking the minimap, or focusing a city moves your white Roblox character there.
  useEffect(() => {
    if (!walking || !walker || !props.focus) return
    if (props.focus.key === lastFocus.current) return
    lastFocus.current = props.focus.key
    moveWalkerTo(walker, props.focus.x, props.focus.y)
  }, [walking, walker, props.focus])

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

  // Bind WASD / Space / Shift stably across the entire play session so UI/modal updates never drop keys.
  useEffect(() => {
    if (props.mode !== 'play' || !walker) return
    canvas.tabIndex = 0
    canvas.focus({ preventScroll: true })
    return bindMovement(
      view,
      walker,
      () => !!hot.current.props.walking,
      canvas,
      () => !!hot.current.props.blocked,
    )
  }, [props.mode, view, walker, canvas])

  useEffect(() => {
    if (props.mode === 'menu' || blocked) return
    hits.current.length = 0
    if (walking && walker) {
      setHover(undefined)
      return bindWalk(canvas, walker, (p, touch) => {
        const { props: state, frontier: edges } = hot.current
        // First check 3D-projected Countryball units & badges so clicking armies works seamlessly in Roblox 3D mode.
        let best = Infinity,
          hit: Hit | undefined
        for (const candidate of hits.current) {
          const d = Math.hypot(candidate.x - p.x, candidate.y - p.y)
          if (d < Math.max(candidate.radius, touch ? 22 : 12) && d < best) {
            best = d
            hit = candidate
          }
        }
        const ndc = new Vector2((p.x * 2) / canvas.clientWidth - 1, 1 - (p.y * 2) / canvas.clientHeight)
        const ground = walkPoint(follow, ndc)
        const id = ground ? tile(ground) : undefined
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
        if (hit && !state.pickingRegion) {
          state.onUnit(hit.id)
          return
        }
        if (!ground || id === undefined) {
          state.onCancel()
          return
        }
        const distance = Math.hypot(
          ground.x - follow.position.x,
          ground.y - follow.position.z,
          follow.position.y - GROUND,
        )
        const radius = Math.min(1.8, ((touch ? 22 : 12) * distance) / (canvas.clientHeight * follow.zoom))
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
        // Clicking directly on the white character (when visible and no troops are selected) toggles 3rd-person walk view.
        if (
          !hit &&
          state.walker &&
          state.showAvatar !== false &&
          state.onWalk &&
          !state.pickingRegion &&
          !state.unitIds?.length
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
            Math.max(touch ? 22 : 13, view.zoom * mapWalkerSize(view) * 0.42)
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
  }, [props.mode, view, canvas, blocked, walking, walker, follow])

  useFrame(({ camera, size, clock }, dt) => {
    const stepDt = Math.min(dt, 0.066)
    if (props.mode === 'play' && walker && !blocked) {
      stepWalker(walker, stepDt, walking ? undefined : view)
    }
    if (walking && walker) {
      view.sw = size.width
      view.sh = size.height
      followWalker(walker, follow, size.width / Math.max(1, size.height), stepDt, props.showAvatar !== false)
      view.x = view.tx = walker.pose.x
      view.y = view.ty = walker.pose.y
      view.zoom = effectiveZoom(follow, size.height)
      if (props.onCamera && clock.elapsedTime - view.reported > 0.12) {
        props.onCamera({ x: walker.pose.x, y: walker.pose.y })
        view.reported = clock.elapsedTime
      }
    } else {
      cameraTick(view, props, camera as OrthographicCamera, size.width, size.height, clock.elapsedTime, stepDt)
    }
  }, -3)

  return (
    <>
      {props.mode === 'menu' ? (
        <Parade v={view} country={props.country} />
      ) : (
        <>
          <Atlas props={props} frontier={frontier} hover={hover} />
          {props.mode === 'play' && walker && props.showAvatar !== false && (
            <WalkerModel pose={walker.pose} map={walking ? undefined : view} />
          )}
          <Forces
            view={view}
            props={props}
            hits={hits}
            overlay={overlay}
            walking={!!walking}
            pockets={pockets}
          />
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
        background: '#3d79a8',
        overflow: 'hidden',
      }}
    >
      <Canvas
        orthographic
        camera={{ near: 0.1, far: 610, position: [0, 230, 100] }}
        dpr={
          scale *
          Math.min(window.devicePixelRatio || 1, [props.mode === 'menu' ? 1 : 0.85, 1, 1.5, 2][props.quality])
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
