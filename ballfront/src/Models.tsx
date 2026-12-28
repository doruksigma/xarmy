import { memo, useId, useRef } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import type { ThreeElements } from '@react-three/fiber'
import {
  AdditiveBlending,
  CanvasTexture,
  DoubleSide,
  Color,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  SpriteMaterial,
} from 'three'
import type { Kind } from './contract'
import { asset, ballGeometry, eyes, hat, paint, pi, weapon } from './models/geometry'
import { extra, vehicle, levelMarks, treads, treadPhases } from './models/vehicles'
import { useFieldKit } from './models/field-kit'
import { useArsenal } from './models/arsenal'
import { enamel } from './models/enamel'
import { GraphicsBoundary } from './GraphicsBoundary'
import { useGraphicsReady } from './graphics'
import { flagURL, flagSkin, standard } from './models/flags'
export { flagURL } from './models/flags'

export type ModelProps = ThreeElements['group'] & {
  kind: Kind | 'commander'
  country: string
  moving?: boolean
  march?: { stride: number; gait: number }
  firing?: boolean
  damaged?: boolean
  aim?: number
  level?: number
  detail?: 'high' | 'low'
  hero?: boolean
}
const inks = new Map<string, MeshStandardMaterial>()
const whiteEyes = new MeshBasicMaterial({ vertexColors: true, toneMapped: false })
const effectMaterials = new Map<boolean, MeshBasicMaterial>()
function groundEffect(wake = false) {
  if (!effectMaterials.has(wake)) {
    const image = document.createElement('canvas')
    image.width = image.height = 128
    const c = image.getContext('2d')!
    if (wake) {
      for (const sign of [-1, 1])
        for (let i = 0; i < 9; i++) {
          c.strokeStyle = 'rgba(224,252,255,' + (0.62 - i * 0.05) + ')'
          c.lineWidth = i < 3 ? 3 : 1
          c.beginPath()
          c.moveTo(64 + sign * (14 - i), 9)
          c.bezierCurveTo(64 + sign * 26, 56, 64 + sign * (33 - i), 85, 64 + sign * (59 - i * 4), 125 - i * 4)
          c.stroke()
        }
    } else {
      const gradient = c.createRadialGradient(64, 64, 0, 64, 64, 64)
      gradient.addColorStop(0, 'rgba(16,24,29,.68)')
      gradient.addColorStop(0.45, 'rgba(16,24,29,.50)')
      gradient.addColorStop(0.8, 'rgba(16,24,29,.12)')
      gradient.addColorStop(1, 'rgba(16,24,29,0)')
      c.fillStyle = gradient
      c.fillRect(0, 0, 128, 128)
    }
    effectMaterials.set(
      wake,
      new MeshBasicMaterial({
        transparent: true,
        map: new CanvasTexture(image),
        depthWrite: false,
        toneMapped: false,
      }),
    )
  }
  return effectMaterials.get(wake)!
}
let glimmer: SpriteMaterial | undefined
function lampGlow() {
  if (!glimmer) {
    const image = document.createElement('canvas')
    image.width = image.height = 64
    const ctx = image.getContext('2d')!
    const fade = ctx.createRadialGradient(32, 32, 0, 32, 32, 32)
    fade.addColorStop(0, '#fff')
    fade.addColorStop(0.17, 'rgba(255,250,200,.96)')
    fade.addColorStop(0.38, 'rgba(255,193,84,.28)')
    fade.addColorStop(1, 'rgba(255,170,40,0)')
    ctx.fillStyle = fade
    ctx.fillRect(0, 0, 64, 64)
    glimmer = new SpriteMaterial({
      map: new CanvasTexture(image),
      blending: AdditiveBlending,
      transparent: true,
      depthWrite: false,
    })
  }
  return glimmer
}

function face(country: string) {
  if (!inks.has(country)) {
    const map = flagSkin(country)
    inks.set(
      country,
      enamel(
        new MeshStandardMaterial({
          map,
          emissiveMap: map,
          emissive: new Color(0.12, 0.12, 0.12),
        }),
      ),
    )
  }
  return inks.get(country)!
}
const decals = new Map<string, MeshBasicMaterial>()
function decal(country: string) {
  if (!decals.has(country))
    decals.set(country, new MeshBasicMaterial({ map: standard(country), side: DoubleSide }))
  return decals.get(country)!
}
const plane = asset('ground', () => new PlaneGeometry())
const hitting = new MeshBasicMaterial({
  color: '#ff572a',
  transparent: true,
  opacity: 0.38,
  depthWrite: false,
})
const muzzle = new MeshBasicMaterial({ color: '#ffe277', toneMapped: false })

// +Z is the forward direction. The game owns heading and world position,
// including takeoff height. Animation offsets are local to each mini.
export const Model = memo(function Model({
  kind,
  country,
  moving = false,
  march,
  firing = false,
  damaged = false,
  aim,
  level = 1,
  detail = 'high',
  hero = false,
  ...props
}: ModelProps) {
  const full = hero || detail === 'high'
  const commander = kind === 'commander',
    troop = commander || kind === 'infantry'
  const tank = kind === 'tank' || kind === 'heavy',
    heavy = kind === 'heavy'
  const flying = kind === 'fighter' || kind === 'bomber'
  const ship = kind === 'destroyer' || kind === 'battleship' || kind === 'submarine'
  const kit = useFieldKit(full && (troop || tank || kind === 'motor'))
  const arsenal = useArsenal(full && !troop)
  const body = useRef<Group>(null),
    sentry = useRef<Group>(null),
    gaze = useRef<Group>(null)
  const spinner = useRef<Group>(null),
    turret = useRef<Group>(null),
    barrel = useRef<Group>(null)
  const tread = useRef<Mesh>(null),
    wake = useRef<Group>(null),
    hit = useRef<Group>(null)
  const phase = (parseInt(useId().replace(/[^0-9a-z]/gi, '') || '0', 36) % 100) * 0.132
  const needsReset = useRef(false)
  useFrame(({ clock }, dt) => {
    if (!body.current) return
    const active = full || (march ? march.gait > 0 : moving) || damaged || firing || ship || Boolean(aim)
    if (!active && !needsReset.current) return
    needsReset.current = active
    const t = clock.elapsedTime + phase,
      step = Math.sin(t * 11),
      slow = Math.sin(t * 2.2)
    const gait = march?.gait ?? (moving ? 1 : 0)
    const sway = march ? Math.sin(march.stride) * gait : step * gait
    if (sentry.current) {
      sentry.current.rotation.y = hero ? Math.sin(t * 0.83) * 0.135 : 0
      sentry.current.rotation.z = hero && !moving ? slow * 0.019 : sway * 0.025
      sentry.current.rotation.x = hero ? (tank ? -0.28 : -0.135) + slow * 0.035 : -0.105
      if (gaze.current) {
        gaze.current.scale.y = 0.075 + 0.925 * Math.min(1, Math.abs((t % 4.7) - 2) * 16)
        gaze.current.rotation.y = hero ? 0.06 * Math.sin(t * 1.51) : 0
      }
    }
    if (turret.current) {
      const d = (aim ?? (hero ? Math.sin(t * 0.54) * 0.16 : 0)) - turret.current.rotation.y
      turret.current.rotation.y += Math.atan2(Math.sin(d), Math.cos(d)) * Math.min(1, dt * 7)
    }
    if (barrel.current) barrel.current.position.z = firing ? -0.057 * Math.abs(step) : 0
    if (tread.current && moving) tread.current.geometry = treads(heavy, Math.floor(t * 33) % treadPhases)
    if (spinner.current && (moving || hero))
      for (const blade of spinner.current.children) blade.rotation.z = t * 29
    if (wake.current) wake.current.scale.x = 1 + 0.047 * Math.sin(t * 5)
    if (hit.current) hit.current.visible = damaged && Math.sin(t * 24) > 0.1
    const bob = troop
      ? hero && !moving
        ? 0.009 * slow
        : 0.019 * Math.abs(sway)
      : flying
        ? moving
          ? 0.05 * slow
          : 0
        : ship
          ? 0.012 * slow
          : moving
            ? 0.009 * Math.sin(t * 32)
            : 0
    body.current.position.set(
      damaged ? 0.018 * Math.cos(t * 46) : 0,
      bob,
      firing && !tank ? -0.036 * Math.abs(step) : 0,
    )
    body.current.rotation.z = ship ? slow * 0.048 : flying && (hero || moving) ? Math.sin(t * 1.25) * 0.21 : 0
  })
  const character = (troop || tank || kind === 'motor') && (
    <group
      ref={sentry}
      position={troop ? [0, 0.43, 0] : tank ? [-0.041, 0.706, -0.051] : [0, 0.613, 0.105]}
      scale={troop ? 1 : tank ? 0.365 : 0.301}
    >
      <mesh geometry={kit?.body ?? ballGeometry(full)} material={face(country)} castShadow={hero} />
      <mesh
        geometry={kit ? commander ? kit.commander(country) : kit.helmet(country) : hat(commander, full)}
        material={paint}
        castShadow={hero}
      />
      <group ref={gaze} position={[0, kit ? 0 : 0.017, 0]}>
        <mesh geometry={kit?.gaze ?? eyes(full)} material={kit ? paint : whiteEyes} />
      </group>
      {troop && level > 1 && <mesh geometry={levelMarks(kind, Math.min(5, level - 1))} material={paint} />}
      {kind === 'infantry' && (
        <mesh geometry={kit?.rifle ?? weapon(full)} material={paint} position={[0.39, -0.114, 0.162]} />
      )}
    </group>
  )
  const ranks = Math.min(5, Math.max(0, level - 1))
  return (
    <group {...props} dispose={null}>
      {!flying && !ship && (
        <mesh
          geometry={plane}
          material={groundEffect()}
          rotation={[-pi / 2, 0, 0]}
          position={[0.055, 0.008, -0.04]}
          scale={troop ? [1.39, 1.07, 1] : [1.24, 1.59, 1]}
          raycast={() => {}}
        />
      )}
      {ship && moving && (
        <group ref={wake}>
          <mesh
            geometry={plane}
            material={groundEffect(true)}
            rotation={[-pi / 2, 0, pi]}
            position={[0, 0.034, -0.631]}
            scale={[1.27, 1.8, 1]}
            raycast={() => {}}
          />
        </group>
      )}
      <group ref={body}>
        {!troop && (
          <mesh
            geometry={arsenal?.vehicle(kind) ?? vehicle(kind, full)}
            material={paint}
            castShadow={hero}
            receiveShadow={hero}
          />
        )}
        {full && ship && (
          <mesh
            geometry={plane}
            material={decal(country)}
            position={
              kind === 'submarine'
                ? [0.057, 0.367, -0.032]
                : arsenal
                  ? [0.051, kind === 'battleship' ? 0.599 : 0.527, 0.054]
                  : [0.051, kind === 'battleship' ? 0.597 : 0.533, 0.029]
            }
            scale={[0.104, 0.058, 1]}
          />
        )}
        {full && kind === 'artillery' && (
          <mesh
            geometry={plane}
            material={decal(country)}
            position={arsenal ? [0.176, 0.316, 0.191] : [0.169, 0.37, 0.144]}
            rotation={arsenal ? [-0.201, 0.093, 0] : [-0.14, 0, 0]}
            scale={[0.122, 0.072, 1]}
          />
        )}
        {full &&
          flying &&
          [-1, 1].map((s) => (
            <mesh
              key={s}
              geometry={plane}
              material={decal(country)}
              position={[s * (kind === 'bomber' ? 0.843 : 0.696) * 0.704, 0.288, 0.066]}
              rotation={[-pi / 2, 0, 0]}
              scale={[0.111, 0.075, 1]}
            />
          ))}
        {!tank && character}
        {tank && (
          <>
            {hero &&
              [-1, 1].map((side) => (
                <sprite
                  key={side}
                  material={lampGlow()}
                  position={[side * 0.32, 0.377, 0.465]}
                  scale={[0.276, 0.276, 1]}
                />
              ))}
            {full && <mesh ref={tread} geometry={treads(heavy, 0)} material={paint} />}
            <group ref={turret}>
              <mesh
                geometry={arsenal?.extra('turret', heavy) ?? extra('turret', full, heavy)}
                material={paint}
                castShadow={hero}
              />
              <group ref={barrel}>
                <mesh
                  geometry={arsenal?.extra('tankCannon', heavy) ?? extra('tankCannon', full, heavy)}
                  material={paint}
                  castShadow={hero}
                />
                {firing && (
                  <mesh
                    geometry={ballGeometry(false)}
                    material={muzzle}
                    position={[0.036, 0.485, heavy ? 0.91 : 0.78]}
                    scale={[0.16, 0.16, 0.34]}
                  />
                )}
              </group>
              {character}
            </group>
          </>
        )}
        {flying && (
          <group ref={spinner}>
            {(kind === 'fighter' ? [0] : [-0.304, 0.304]).map((x) => (
              <mesh
                key={x}
                geometry={arsenal?.extra('propeller') ?? extra('propeller', full)}
                material={paint}
                position={[x, 0.217, 0.419]}
              />
            ))}
          </group>
        )}
        {!troop && ranks > 0 && <mesh geometry={levelMarks(kind, ranks)} material={paint} />}
        {damaged && (
          <group ref={hit}>
            <mesh geometry={ballGeometry(false)} position={[0, 0.35, 0]} material={hitting} scale={1.21} />
          </group>
        )}
      </group>
    </group>
  )
})

// This small independent portrait remains visible while the map camera moves.
export const Portrait = memo(function Portrait({ country }: { country: string }) {
  const fallback = <img className="flag" src={flagURL(country)} alt="" />
  if (!useGraphicsReady()) return fallback
  return (
    <GraphicsBoundary fallback={fallback}>
      <Canvas
        frameloop="demand"
        camera={{ position: [0, 0.76, 2.54], fov: 29, near: 0.1, far: 8 }}
        dpr={[1, 1.5]}
        gl={{ antialias: true, alpha: true }}
        onCreated={({ camera }) => camera.lookAt(0, 0.51, 0)}
      >
        <hemisphereLight args={['#fff9ed', '#c7d4eb', 1.8]} />
        <directionalLight position={[-3, 5, 4]} intensity={2.1} />
        <directionalLight position={[3, 2, -2]} color="#ffdb89" intensity={2} />
        <Model country={country} kind="commander" rotation={[0, 0.21, 0]} hero />
      </Canvas>
    </GraphicsBoundary>
  )
})
