import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { CanvasTexture, Group, SRGBColorSpace, TextureLoader, Points, AdditiveBlending } from 'three'
import { GROUND, menuComposition, type View } from './camera'
import { standard } from '../models/flags'
import { useFieldKit } from '../models/field-kit'
import { Model } from '../Models'

// Elliptical penumbra for the title tableau. The terrain only has one
// ground height, so it doesn't need a second full shadow-camera render.
function createShade() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 128
  const c = canvas.getContext('2d')!
  const g = c.createRadialGradient(64, 64, 0, 64, 64, 64)
  for (const [r, a] of [
    [0, 0.8],
    [0.42, 0.63],
    [0.62, 0.38],
    [0.8, 0.106],
    [1, 0],
  ]) {
    g.addColorStop(r, 'rgba(255,255,255,' + a + ')')
  }
  c.fillStyle = g
  c.fillRect(0, 0, 128, 128)
  return new CanvasTexture(canvas)
}

// One composited Cycles pass for the thousands of distant trees, buildings
// and the sunlit lake. The playable models in front are lit and animated live.
function Pass({ v }: { v: View }) {
  const sky = useMemo(() => {
    const texture = new TextureLoader().load(new URL('./dawn.webp', import.meta.url).href)
    texture.colorSpace = SRGBColorSpace
    return texture
  }, [])
  useEffect(() => () => sky.dispose(), [sky])
  useFrame(() => {
    const aspect = v.sw / v.sh
    const portrait = aspect <= 1.1
    const width = Math.min(1, aspect * (portrait ? 1.26 : 0.5))
    const height = portrait ? 2.55 : Math.min(1, Math.max(0.86, 2 / aspect))
    sky.repeat.set(width, height)
    sky.offset.set((1 - width) * 0.646, (1 - height) * (portrait ? 1 : 0.4))
  })
  return <primitive object={sky} attach="background" />
}

function Dust({ v }: { v: View }) {
  const ref = useRef<Points>(null)
  const points = useMemo(() => new Float32Array(84 * 3), [])
  useFrame(({ clock }) => {
    if (!ref.current) return
    const t = clock.elapsedTime
    for (let i = 0; i < points.length; i += 3) {
      points[i] = ((i * 6.754 + t * (0.23 + 0.15 * Math.sin(i))) % 24) - 12
      points[i + 1] = 0.4 + ((i * 3.62) % 9) + 0.34 * Math.sin(t * 0.65 + i)
      points[i + 2] = ((i * 2.78) % 9) - 4
    }
    ref.current.geometry.attributes.position.needsUpdate = true
    ref.current.visible = v.sw > 700
  })
  return (
    <points ref={ref} frustumCulled={false}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[points, 3]} />
      </bufferGeometry>
      <pointsMaterial
        size={1.8}
        color="#ffce70"
        transparent
        opacity={0.56}
        depthWrite={false}
        blending={AdditiveBlending}
      />
    </points>
  )
}

// The cloth bends around a fixed hoist. Its UVs also drive the embroidery
// and fold shading, so switching countries never replaces a geometry.
function Colours({ country }: { country: string }) {
  const kit = useFieldKit(true)
  const flutter = useMemo(() => ({ phase: { value: 0 }, flag: { value: standard(country) } }), [country])
  const still = useMemo(() => window.matchMedia('(prefers-reduced-motion: reduce)'), [])
  useFrame(({ clock }) => {
    flutter.phase.value = still.matches ? 1.4 : clock.elapsedTime * 2.8
  })
  if (!kit) return null
  return (
    <group position={[-6.68, 0, -1.64]} rotation={[0, 0, 0.052]} scale={9.76}>
      <mesh geometry={kit.staff} dispose={null}>
        <meshStandardMaterial vertexColors roughness={0.32} metalness={0.18} />
      </mesh>
      <mesh position={[0.234, 0.842, 0]}>
        <planeGeometry args={[0.448, 0.27, 32, 10]} />
        <shaderMaterial
          key={country}
          uniforms={flutter}
          vertexShader={`
        uniform float phase;
        varying vec2 at;
        varying float light;
        void main() {
          at = uv;
          vec3 p = position;
          float q = uv.x*10. + uv.y*.9 - phase;
          p.z += uv.x*(.049*sin(q)+.017*cos(1.9*q));
          p.y += uv.x*(.021*sin(q*.55+.25)-.038*(1.-uv.x));
          p.x -= uv.x*.032*(1.+.25*sin(q));
          light = .79+.29*cos(q)-.15*sin(q*1.9)+.32*pow(uv.y,4.);
          gl_Position = projectionMatrix*modelViewMatrix*vec4(p,1.);
        }`}
          fragmentShader={`
        uniform sampler2D flag;
        varying vec2 at;
        varying float light;
        void main() {
          vec3 ink = texture2D(flag,at).rgb;
          float braid = min(min(at.y,1.-at.y),1.5*(1.-at.x));
          float trim = 1.-smoothstep(.006,.019,braid);
          gl_FragColor=vec4(mix(ink,vec3(1.,.58,.12),trim)*light + vec3(.019,.01,.018),1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`}
        />
      </mesh>
    </group>
  )
}

export function Parade({ v, country }: { v: View; country: string }) {
  const cast = useRef<Group>(null)
  const flight = useRef<Group>(null)
  const shadow = useMemo(createShade, [])
  useEffect(() => () => shadow.dispose(), [shadow])
  useFrame(({ clock }) => {
    if (!cast.current || !flight.current) return
    const scale = menuComposition(v).scale
    cast.current.rotation.y = v.angle
    cast.current.scale.setScalar(scale)
    const t = clock.elapsedTime
    const wing = flight.current
    const time = 0.139 * t - 1.27
    wing.position.set(
      0.4 + Math.sin(time) * 5.33,
      (v.sw / v.sh <= 1.1 ? 5.68 : 8.67) + Math.sin(t * 0.41) * 0.56,
      -10.8 + Math.cos(time) * 1.63,
    )
    wing.rotation.y = Math.atan2(Math.cos(time) * 5.33, -Math.sin(time) * 1.63)
    wing.rotation.z = 0.12 * Math.sin(time)
  })
  return (
    <>
      <Pass v={v} />
      <hemisphereLight args={['#fff2df', '#8290be', 1.38]} />
      <directionalLight position={[-5, 7, 4]} color="#ffe0bf" intensity={2.4} />
      <directionalLight position={[1, 3, -6]} color="#ffc37e" intensity={5.5} />
      <directionalLight position={[5, 2, 3]} color="#c7dfff" intensity={0.76} />
      <group ref={cast} position={[58, GROUND + 0.035, 55.5]}>
        <Dust v={v} />
        <Colours country={country} />
        <mesh position={[-3.58, 0.036, 1.24]} rotation={[-Math.PI / 2, 0, 0]} scale={[10.4, 8.8, 1]}>
          <planeGeometry />
          <meshBasicMaterial transparent depthWrite={false} map={shadow} color="#201721" />
        </mesh>
        <mesh
          position={[4.55, 0.036, -0.02]}
          rotation={[-Math.PI / 2, -0.56, 0, 'YXZ']}
          scale={[13.1, 15.42, 1]}
        >
          <planeGeometry />
          <meshBasicMaterial transparent depthWrite={false} map={shadow} color="#20161c" />
        </mesh>
        <Model
          kind="commander"
          country={country}
          scale={7.12}
          position={[-3.57, 0.11, 1.46]}
          rotation={[-0.06, 0.27, 0.035]}
          hero
        />
        <Model
          kind="heavy"
          country={country === 'germany' ? 'france' : 'germany'}
          scale={8.06}
          position={[4.06, 0, -0.34]}
          rotation={[0, -0.57, 0]}
          hero
        />
        <group ref={flight}>
          <Model kind="fighter" country="uk" rotation={[0, 0, -0.29]} scale={3.36} hero moving />
          <Model
            kind="fighter"
            country="uk"
            position={[-2.56, -0.21, -3.42]}
            rotation={[0, 0, -0.24]}
            scale={2.14}
            hero
            moving
          />
        </group>
      </group>
    </>
  )
}
