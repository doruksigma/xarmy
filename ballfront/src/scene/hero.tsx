import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { CanvasTexture, Group } from 'three'
import { GROUND, menuComposition, type View } from './camera'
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

// One blurred silhouette projects the pair onto the relief. Bake in
// aircraft-local coordinates once and steer it with the formation.
function airShadow() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 256
  const c = canvas.getContext('2d')!
  c.filter = 'blur(5px)'
  c.fillStyle = '#ffffff'
  function silhouette(x: number, y: number, size: number) {
    for (const [z, w, d] of [
      [-0.08, 0.11, 0.51],
      [0.08, 0.69, 0.145],
      [-0.405, 0.258, 0.09],
    ]) {
      c.beginPath()
      c.ellipse(x, y + z * size, w * size, d * size, 0, 0, Math.PI * 2)
      c.fill()
    }
  }
  silhouette(160, 171, 106)
  silhouette(91, 79, 64)
  return new CanvasTexture(canvas)
}

// A diorama built with the playable models. Keep the characters in the
// open portion of the atlas as the menu changes from a column to a drawer.
export function Parade({ v, country }: { v: View; country: string }) {
  const cast = useRef<Group>(null)
  const flight = useRef<Group>(null)
  const shadow = useMemo(createShade, [])
  const planes = useRef<Group>(null)
  const silhouette = useMemo(airShadow, [])
  useEffect(() => () => silhouette.dispose(), [silhouette])
  useEffect(() => () => shadow.dispose(), [shadow])
  useFrame(({ clock }) => {
    if (!cast.current || !flight.current) return
    const scale = menuComposition(v).scale
    const small = v.sw / v.sh < 1.1
    cast.current.rotation.y = v.angle
    cast.current.scale.setScalar(scale)
    const t = clock.elapsedTime
    const wing = flight.current
    // Long, shallow banking turn, returning along the opposite course.
    const time = 0.145 * t - 0.72
    wing.position.set(
      Math.sin(time) * 6.8,
      small ? 1.4 : 3.15 + Math.sin(t * 0.41) * 0.4,
      -11.1 + Math.cos(time) * 1.63,
    )
    wing.rotation.y = Math.atan2(Math.cos(time) * 6.8, -Math.sin(time) * 1.63)
    wing.rotation.z = 0.16 * Math.sin(time)
    if (planes.current) {
      planes.current.position.set(
        wing.position.x + wing.position.y * 0.74,
        0.028,
        wing.position.z - wing.position.y * 0.43,
      )
      planes.current.rotation.y = wing.rotation.y
    }
  })
  return (
    <group ref={cast} position={[58, GROUND + 0.035, 55.5]}>
      <mesh
        position={[-2.47, 0.036, 1.41]}
        rotation={[-Math.PI / 2, 0, 0]}
        scale={[9.7, 8.62, 1]}
        renderOrder={7}
      >
        <planeGeometry />
        <meshBasicMaterial transparent depthWrite={false} map={shadow} color="#111c36" />
      </mesh>
      <mesh
        position={[4.93, 0.036, -0.88]}
        rotation={[-Math.PI / 2, -0.56, 0, 'YXZ']}
        scale={[11.95, 14.64, 1]}
        renderOrder={7}
      >
        <planeGeometry />
        <meshBasicMaterial transparent depthWrite={false} map={shadow} color="#111c36" />
      </mesh>
      <Model
        kind="commander"
        country={country}
        scale={6.15}
        position={[-3.15, 0.11, 1.4]}
        rotation={[-0.22, 0.21, 0.04]}
        hero
      />
      <Model
        kind="heavy"
        country={country === 'germany' ? 'france' : 'germany'}
        scale={7.22}
        position={[3.87, 0, -0.34]}
        rotation={[0, -0.57, 0]}
        hero
      />
      <group ref={planes}>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[-1.18, 0, -1.59]} renderOrder={7}>
          <planeGeometry args={[9.46, 9.46]} />
          <meshBasicMaterial color="#1c2a42" map={silhouette} transparent depthWrite={false} opacity={0.29} />
        </mesh>
      </group>
      <group ref={flight}>
        <Model kind="fighter" country="uk" rotation={[0, 0, -0.29]} scale={3.92} hero moving />
        <Model
          kind="fighter"
          country="uk"
          position={[-2.56, -0.21, -3.42]}
          rotation={[0, 0, -0.24]}
          scale={2.38}
          hero
          moving
        />
      </group>
    </group>
  )
}
