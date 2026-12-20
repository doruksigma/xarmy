import { memo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import {
  CircleGeometry,
  Float32BufferAttribute,
  MeshStandardMaterial,
  type Group,
  type Mesh,
  type MeshBasicMaterial,
} from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { asset, Kit } from '../models/geometry'
import { GROUND, type View } from './camera'

export type WalkerPose = {
  x: number
  y: number
  yaw: number
  stride: number
  speed: number
  jump: number
  elevation: number
}

const porcelain = new MeshStandardMaterial({ vertexColors: true, roughness: 0.62 })
const white = '#ffffff'
const ink = '#192337'

// Use one mesh per pivot. The white blocks have a little baked contact
// shading at the neck and hips so the joints stay legible in full sun.
function block(w: number, h: number, d: number, radius: number, upperShade = 0) {
  const kit = new Kit()
  kit.add(new RoundedBoxGeometry(w, h, d, 2, radius), white, [0, 0, 0])
  for (let i = 0; i < kit.positions.length; i += 3) {
    const shade = upperShade * Math.max(0, (kit.positions[i + 1] / h) * 4 - 1)
    kit.colors[i] -= shade
    kit.colors[i + 1] -= shade * 0.91
    kit.colors[i + 2] -= shade * 0.67
  }
  return kit
}

function head() {
  const kit = block(0.33, 0.284, 0.293, 0.055)
  kit.cord(
    ink,
    [
      [-0.042, -0.032, -0.147],
      [0, -0.052, -0.147],
      [0.042, -0.032, -0.147],
    ],
    0.0085,
  )
  return kit.finish()
}

function eyes() {
  const kit = new Kit(false)
  for (const side of [-1, 1]) {
    kit.orb(ink, [side * 0.064, 0, -0.146], [0.017, 0.027, 0.005])
    kit.orb(white, [side * 0.064 + 0.004, 0.01, -0.151], [0.004, 0.005, 0.0015])
  }
  return kit.finish()
}

function torso() {
  const kit = block(0.324, 0.347, 0.193, 0.026, 0.26)
  kit.cylinder(white, [0, 0.179, 0], 0.087, 0.087, 0.063)
  return kit.finish()
}

function shadow() {
  const disc = new CircleGeometry(0.5, 24).rotateX(-Math.PI / 2)
  const colors = new Float32Array(disc.attributes.position.count * 4).fill(1)
  for (let i = 7; i < colors.length; i += 4) colors[i] = 0
  disc.setAttribute('color', new Float32BufferAttribute(colors, 4))
  return disc
}

// Feet at y=0, crown at y=1. North (-Z) is forward at zero yaw.
export const WalkerModel = memo(function WalkerModel({ pose, map }: { pose: WalkerPose; map?: View }) {
  const root = useRef<Group>(null!)
  const body = useRef<Group>(null!)
  const chest = useRef<Group>(null!)
  const face = useRef<Group>(null!)
  const gaze = useRef<Mesh>(null!)
  const leftArm = useRef<Group>(null!)
  const rightArm = useRef<Group>(null!)
  const leftLeg = useRef<Group>(null!)
  const rightLeg = useRef<Group>(null!)
  const shade = useRef<MeshBasicMaterial>(null!)
  const arm = asset('walker.arm', () => block(0.143, 0.35, 0.173, 0.028).finish())
  const leg = asset('walker.leg', () => block(0.15, 0.339, 0.184, 0.024, 0.23).finish())

  useFrame(({ clock }, dt) => {
    const t = clock.elapsedTime
    const air = Math.min(1, pose.jump * 4)
    const walk = pose.speed * (1 - air)
    const swing = Math.sin(pose.stride) * walk
    const breath = Math.sin(t * 2.4) * (1 - pose.speed)
    root.current.position.set(pose.x, GROUND + pose.elevation, pose.y)
    root.current.visible = !map || map.zoom >= 14
    // Face the actual route on the map, then ease back to the idle portrait.
    const heading = map && pose.speed < 0.035 && !pose.jump ? map.angle + Math.PI : pose.yaw
    const turn = heading - root.current.rotation.y
    root.current.rotation.y = map
      ? root.current.rotation.y + Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-dt * 16))
      : pose.yaw
    body.current.position.y = pose.jump + Math.abs(swing) * 0.019
    chest.current.position.y = 0.348 + breath * 0.005
    chest.current.rotation.set(-0.12 * pose.speed, -0.12 * swing, 0.044 * swing)
    face.current.rotation.set(
      (map ? 0.59 : 0.094) + 0.033 * breath,
      0.09 * swing + 0.073 * Math.sin(t * 1.36),
      0,
    )
    gaze.current.scale.y = Math.max(0.09, Math.min(1, Math.abs((t % 4.2) - 2.6) * 14))
    leftLeg.current.rotation.x = swing * 0.66 + air * 0.51
    rightLeg.current.rotation.x = -swing * 0.66 - air * 0.4
    const spread = 0.055 + 0.024 * breath + 1.96 * air
    leftArm.current.rotation.set(-swing * 0.75, 0, -spread)
    rightArm.current.rotation.set(swing * 0.75, 0, spread)
    shade.current.opacity = 0.72 / (1 + pose.jump * 3)
  })

  return (
    <group ref={root}>
      <mesh geometry={asset('walker.shadow', shadow)} position={[0, 0.009, 0]} scale={[0.86, 1, 0.57]}>
        <meshBasicMaterial ref={shade} color="#091327" transparent vertexColors depthWrite={false} />
      </mesh>
      <group ref={body} dispose={null}>
        <group ref={chest} position-y={0.348}>
          <mesh geometry={asset('walker.torso', torso)} material={porcelain} position-y={0.1735} />
          <group ref={face} position-y={0.51}>
            <mesh geometry={asset('walker.head', head)} material={porcelain} />
            <mesh ref={gaze} geometry={asset('walker.eyes', eyes)} material={porcelain} position-y={0.021} />
          </group>
          <group ref={leftArm} position={[-0.245, 0.277, 0]}>
            <mesh geometry={arm} material={porcelain} position-y={-0.111} />
          </group>
          <group ref={rightArm} position={[0.245, 0.277, 0]}>
            <mesh geometry={arm} material={porcelain} position-y={-0.111} />
          </group>
        </group>
        <group ref={leftLeg} position={[-0.081, 0.289, 0]}>
          <mesh geometry={leg} material={porcelain} position-y={-0.1195} />
        </group>
        <group ref={rightLeg} position={[0.081, 0.289, 0]}>
          <mesh geometry={leg} material={porcelain} position-y={-0.1195} />
        </group>
      </group>
    </group>
  )
})
