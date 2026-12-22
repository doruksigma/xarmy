import { memo, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import {
  CircleGeometry,
  PerspectiveCamera,
  Float32BufferAttribute,
  MeshStandardMaterial,
  Vector2,
  type Group,
  type Mesh,
  type MeshBasicMaterial,
} from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { asset, Kit } from '../models/geometry'
import { firstPerson, mapWalkerSize, WALKER_SIZE } from './walk'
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

const porcelain = new MeshStandardMaterial({ vertexColors: true, roughness: 0.49 })
const white = '#ffffff'
const seam = '#b2c3d7'
const trim = '#f0f6fc'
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
  const kit = block(0.346, 0.298, 0.293, 0.064)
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
  // The belt, epaulettes and silver rank badge are cast into the same
  // porcelain mesh as the torso. No extra draw calls per moving joint.
  kit.box(seam, [0, -0.134, 0], [0.337, 0.039, 0.209], undefined, 0.007)
  kit.box(trim, [0, -0.133, 0], [0.34, 0.024, 0.211], undefined, 0.007)
  kit.box(white, [0, -0.134, -0.107], [0.066, 0.042, 0.018], undefined, 0.006)
  kit.box(trim, [0, -0.134, 0.109], [0.066, 0.042, 0.018], undefined, 0.006)
  kit.box(seam, [0, -0.134, 0.117], [0.038, 0.022, 0.006])
  kit.star('#cad7e5', [0, 0.109, 0.099], 0.03, 0.01)
  for (const y of [-0.083, -0.029, 0.025, 0.079])
    kit.cylinder(seam, [0, y, -0.099], 0.008, 0.008, 0.006, [Math.PI / 2, 0, 0], 8)
  for (const side of [-1, 1]) {
    kit.box(trim, [side * 0.082, -0.01, -0.099], [0.091, 0.089, 0.018], undefined, 0.009)
    kit.box(seam, [side * 0.082, 0.023, -0.107], [0.094, 0.013, 0.008])
    kit.box(white, [side * 0.082, 0.033, -0.11], [0.094, 0.019, 0.012], undefined, 0.004)
    for (const y of [0.012, 0.05]) {
      const tilt = side * 0.42
      kit.box(seam, [side * 0.034, y, 0.099], [0.08, 0.021, 0.009], [0, 0, tilt])
      kit.box(white, [side * 0.034, y + 0.006, 0.104], [0.079, 0.013, 0.009], [0, 0, tilt], 0.003)
    }
  }
  return kit.finish()
}
function glove() {
  const kit = block(0.145, 0.35, 0.173, 0.031, 0.07)
  kit.box(seam, [0, -0.068, 0], [0.151, 0.032, 0.178], undefined, 0.01)
  kit.box(trim, [0, -0.07, 0], [0.154, 0.017, 0.181], undefined, 0.006)
  kit.box(seam, [0, 0.144, 0], [0.151, 0.035, 0.176], undefined, 0.014)
  kit.box(white, [0, 0.157, 0], [0.153, 0.036, 0.18], undefined, 0.016)
  kit.box(trim, [0, 0.177, 0], [0.044, 0.008, 0.144], undefined, 0.003)
  return kit.finish()
}
function boot() {
  const kit = block(0.15, 0.339, 0.184, 0.024, 0.23)
  kit.box('#f7faff', [0, -0.12, -0.02], [0.157, 0.084, 0.225], undefined, 0.02)
  kit.box('#d5ddea', [0, -0.156, -0.02], [0.157, 0.027, 0.224], undefined, 0.009)
  return kit.finish()
}

// Project the articulated model onto a small ground patch with a soft
// silhouette. Only the ten joint coordinates change as the avatar moves.
const shadeVertex = `
  varying vec2 ground;
  void main() {
    ground = position.xz;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
  }
`
const shadeFragment = `
  varying vec2 ground;
  uniform vec2 pin[10];
  uniform float lift, ripple, phase;
  float limb(vec2 a, vec2 b, float width) {
    vec2 q = ground-a, line = b-a;
    float f = clamp(dot(q,line)/max(.0001,dot(line,line)),0.,1.);
    return length(q-f*line)-width;
  }
  void main(){
    float torso = limb(pin[0],pin[1],.158);
    torso = min(torso,limb(pin[2],pin[3],.082));
    torso = min(torso,limb(pin[4],pin[5],.082));
    torso = min(torso,limb(pin[6],pin[7],.096));
    torso = min(torso,limb(pin[8],pin[9],.096));
    float blur = .046 + .092*lift + .065*length(ground);
    float silhouette = .40 * (1.-smoothstep(-blur,blur,torso));
    float base = .51 * (1.-smoothstep(.025,.38,length(ground*vec2(1.,1.54))));
    gl_FragColor=vec4(.008,.018,.044, (silhouette + base*.94)/(1.+1.35*lift));
    if (ripple > 0.) {
      float r=length(ground);
      float edge=abs(fract(r*2.4 - phase)-.5);
      float foam=(1.-smoothstep(.015,.092,edge))*(1.-smoothstep(.22,.85,r));
      gl_FragColor=mix(gl_FragColor,vec4(.60,.96,1.,.82),foam*ripple);
    }
    #include <colorspace_fragment>
  }
`
function castPatch() {
  const disc = new CircleGeometry(1.52, 24).rotateX(-Math.PI / 2)
  return disc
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
  const patch = useRef<Mesh>(null!)
  const contact = useMemo(
    () => ({
      uniforms: {
        pin: { value: Array.from({ length: 10 }, () => new Vector2()) },
        lift: { value: 0 },
        phase: { value: 0 },
        ripple: { value: 0 },
      },
    }),
    [],
  )
  const arm = asset('walker.arm', glove)
  const leg = asset('walker.leg', boot)

  useFrame(({ clock, camera }, dt) => {
    const t = clock.elapsedTime
    const air = Math.min(1, pose.jump * 4)
    const walk = pose.speed * (1 - air)
    const swing = Math.sin(pose.stride) * walk
    const breath = Math.sin(t * 2.4) * (1 - pose.speed)
    root.current.position.set(pose.x, GROUND + pose.elevation, pose.y)
    const size = map ? mapWalkerSize(map) : WALKER_SIZE
    root.current.scale.setScalar(size)
    root.current.visible = map
      ? map.zoom >= 14
      : !(camera instanceof PerspectiveCamera && firstPerson(camera))
    // Face the actual route on the map, then ease back to the idle portrait.
    const heading = map && pose.speed < 0.035 && !pose.jump ? map.angle + Math.PI : pose.yaw
    const turn = heading - root.current.rotation.y
    root.current.rotation.y = map
      ? root.current.rotation.y + Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-dt * 16))
      : pose.yaw
    body.current.position.y = pose.jump / size + swing * swing * 0.025 + Math.abs(swing) * 0.013
    body.current.position.x = -0.014 * swing
    chest.current.position.y = 0.348 + breath * 0.005
    chest.current.rotation.set(-0.12 * pose.speed + air * 0.09, -0.155 * swing, 0.052 * swing)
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
    if (map) {
      shade.current.opacity = 0.72 / (1 + pose.jump * 3)
    } else {
      patch.current.position.copy(root.current.position)
      patch.current.position.y += 0.011
      root.current.updateMatrixWorld()
      const joint = (index: number, part: Group, y: number) => {
        const m = part.matrixWorld.elements
        const h = m[13] + y * m[5] - root.current.position.y
        contact.uniforms.pin.value[index].set(
          (m[12] + y * m[4] - pose.x + h * 0.69) / WALKER_SIZE,
          (m[14] + y * m[6] - pose.y - h * 0.46) / WALKER_SIZE,
        )
      }
      joint(0, chest.current, 0.035)
      joint(1, face.current, 0.004)
      joint(2, leftArm.current, 0)
      joint(3, leftArm.current, -0.232)
      joint(4, rightArm.current, 0)
      joint(5, rightArm.current, -0.232)
      joint(6, leftLeg.current, 0)
      joint(7, leftLeg.current, -0.23)
      joint(8, rightLeg.current, 0)
      joint(9, rightLeg.current, -0.23)
      contact.uniforms.lift.value = pose.jump / WALKER_SIZE
      contact.uniforms.phase.value = (t * 1.3) % 1
      contact.uniforms.ripple.value = pose.elevation < 0 ? (0.3 + 0.7 * pose.speed) * (1 - air) : 0
    }
  })

  return (
    <>
      {!map && (
        <mesh ref={patch} scale={WALKER_SIZE} geometry={asset('walker.cast', castPatch)}>
          <shaderMaterial
            args={[contact]}
            vertexShader={shadeVertex}
            fragmentShader={shadeFragment}
            transparent
            depthWrite={false}
          />
        </mesh>
      )}
      <group ref={root} scale={WALKER_SIZE}>
        {map && (
          <mesh geometry={asset('walker.shadow', shadow)} position={[0, 0.009, 0]} scale={[0.86, 1, 0.57]}>
            <meshBasicMaterial ref={shade} color="#091327" transparent vertexColors depthWrite={false} />
          </mesh>
        )}
        <group ref={body} dispose={null}>
          <group ref={chest} position-y={0.348}>
            <mesh geometry={asset('walker.torso', torso)} material={porcelain} position-y={0.1735} />
            <group ref={face} position-y={0.51}>
              <mesh geometry={asset('walker.head', head)} material={porcelain} />
              <mesh
                ref={gaze}
                geometry={asset('walker.eyes', eyes)}
                material={porcelain}
                position-y={0.021}
              />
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
    </>
  )
})
