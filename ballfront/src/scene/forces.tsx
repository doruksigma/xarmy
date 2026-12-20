import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { useFrame } from '@react-three/fiber'
import { Color, Group, InstancedMesh, Object3D, DodecahedronGeometry, MeshBasicMaterial } from 'three'
import type { Entity, Game, SceneProps, Shot } from '../contract'
import { stats } from '../balance'
import { regions } from '../atlas'
import { displayHeight, separate, poseFor, visualStacks, isLand, type Pose } from './spacing'
import { Model } from '../Models'
import { GROUND, locate, type View } from './camera'
import { paintHUD, type Hit } from './labels'
export type { Hit } from './labels'
type Props = {
  view: View
  props: SceneProps
  hits: RefObject<Hit[]>
  overlay: RefObject<HTMLCanvasElement | null>
}

const moving = (u: Entity) => u.path.length > 0 || u.tx !== undefined
const heading = (u: Entity) => {
  const p = regions[u.path[0]]
  return p
    ? Math.atan2(p.x - u.x, p.y - u.y)
    : u.tx === undefined || u.ty === undefined
      ? 0
      : Math.atan2(u.tx - u.x, u.ty - u.y)
}
function updatePoses(g: Game | undefined, poses: Map<number, Pose>) {
  const living = new Set<number>()
  if (g) {
    for (const members of visualStacks(g.units)) {
      const e = members[0]
      living.add(e.id)
      let p = poses.get(e.id)
      if (!p) {
        p = poseFor(members)
        p.yaw = heading(e)
        poses.set(e.id, p)
      } else {
        if (p.entity.hp > e.hp) p.hit = g.elapsed
        p.entity = e
        p.members = members
      }
    }
    // A single spatial key per shooter, independent of target count. Never
    // look outside the filtered game supplied to this seat.
    const key = (x: number, y: number) => Math.round(x * 3) + Math.round(y * 3) * 1024
    const volley = new Map<number, Shot>()
    for (const s of g.shots) if (g.elapsed - s.time < 0.5) volley.set(key(s.from.x, s.from.y), s)
    if (volley.size)
      for (const u of g.units) {
        const s = volley.get(key(u.x, u.y))
        if (s && s.kind === u.kind) {
          const pose = poses.get(u.stack ?? u.id)
          if (!pose) continue
          pose.attack = s.time
          pose.aim = Math.atan2(s.to.x - u.x, s.to.y - u.y)
        }
      }
  }
  for (const id of poses.keys()) if (!living.has(id)) poses.delete(id)
}
function vignetteCandidates(view: View, props: SceneProps, poses: Map<number, Pose>) {
  const list: { key: number; rank: number }[] = []
  const picked = new Set(props.unitIds ?? [])
  if (view.zoom >= 14)
    for (const [key, p] of poses) {
      const point = locate(p.x, p.y, view, p.height)
      if (point.x < -64 || point.y < -64 || point.x > view.sw + 64 || point.y > view.sh + 64) continue
      const priority = p.members.some((m) => picked.has(m.id)) ? 0 : p.entity.owner === props.country ? 1 : 2
      const rank = priority * 5000 + Math.abs(point.x - view.sw / 2) + Math.abs(point.y - view.sh / 2)
      list.push({ key, rank })
    }
  return list
    .sort((a, b) => a.rank - b.rank)
    .slice(0, [16, 32, 48, 72][props.quality])
    .map((p) => p.key)
}

function Miniature({
  pose,
  level,
  view,
  g,
  high,
}: {
  pose: Pose
  level: number
  view: View
  g: Game
  high: boolean
}) {
  const ref = useRef<Group>(null)
  const e = pose.entity,
    flight = 'mission' in e && !!e.mission
  const ground = isLand(e)
  const kind = e.embarked ? 'destroyer' : ground ? 'infantry' : e.kind
  const active = moving(e) || flight
  const firing = g.elapsed - pose.attack < 0.36,
    damaged = g.elapsed - pose.hit < 0.26
  useFrame((_, dt) => {
    const obj = ref.current
    if (!obj) return
    obj.position.set(pose.render.x, pose.height, pose.render.y)
    obj.scale.setScalar(pose.size)
    // Faces stay readable as units march in any direction.
    const yaw = ground ? view.angle + 0.18 : active ? heading(pose.entity) : pose.yaw
    const change = Math.atan2(Math.sin(yaw - pose.yaw), Math.cos(yaw - pose.yaw))
    pose.yaw += change * Math.min(1, dt * 8)
    obj.rotation.set(0, pose.yaw, flight ? Math.max(-0.42, Math.min(0.42, -change)) : 0, 'YXZ')
  })
  return (
    <group ref={ref}>
      <Model
        rotation={[ground ? -0.5 : 0, 0, 0]}
        position={ground ? [0, 0.053, 0.206] : [0, 0, 0]}
        country={e.owner}
        kind={kind}
        detail={high ? 'high' : 'low'}
        level={level}
        moving={active}
        firing={firing}
        damaged={damaged}
        aim={firing ? pose.aim - pose.yaw : undefined}
      />
    </group>
  )
}

const colors = ['#fffec1', '#fca02f', '#db4d28', '#635e55', '#91877d', '#a19d91'].map((c) => new Color(c))
function Salvos({ game }: { game?: Game }) {
  const particles = useMemo(() => {
    const mesh = new InstancedMesh(new DodecahedronGeometry(0.5, 0), new MeshBasicMaterial(), 48 * 6)
    mesh.frustumCulled = false
    mesh.count = 0
    return mesh
  }, [])
  const seen = useRef(new Map<number, { shot: Shot; age: number }>())
  const dummy = useMemo(() => new Object3D(), [])
  useEffect(
    () => () => {
      particles.geometry.dispose()
      particles.material.dispose()
      particles.dispose()
    },
    [particles],
  )
  useFrame((_, dt) => {
    let n = 0
    if (game)
      for (const s of game.shots.slice(-48))
        if (game.elapsed - s.time < 0.4 && !seen.current.has(s.id)) {
          seen.current.set(s.id, { shot: s, age: Math.max(0, game.elapsed - s.time) })
        }
    for (const [id, entry] of seen.current) {
      entry.age += dt
      const { shot: s, age } = entry
      if (age > 1.4) {
        seen.current.delete(id)
        continue
      }
      if (n + 6 > 48 * 6) break
      const place = (x: number, h: number, y: number, size: number, col: number) => {
        dummy.position.set(x, h, y)
        dummy.scale.setScalar(size)
        dummy.updateMatrix()
        particles.setMatrixAt(n, dummy.matrix)
        particles.setColorAt(n++, colors[col])
      }
      if (age < 0.29) {
        const t = age / 0.29
        const h = GROUND + 0.39 + (s.kind === 'artillery' ? 1.65 : 0.12) * Math.sin(Math.PI * t)
        for (let i = 0; i < 3; i++) {
          const f = Math.max(0, t - i * 0.042)
          place(
            s.from.x + (s.to.x - s.from.x) * f,
            h,
            s.from.y + (s.to.y - s.from.y) * f,
            0.153 - i * 0.031,
            i,
          )
        }
      } else {
        const t = (age - 0.29) / 1.11
        for (let i = 0; i < 6; i++) {
          const angle = i * 2.39 + id
          const size = 0.329 * (1 - t) * (s.kind === 'artillery' || s.kind === 'bomber' ? 1.65 : 1)
          place(
            s.to.x + 0.33 * t * Math.cos(angle),
            GROUND + 0.24 + t * (0.44 + i * 0.165),
            s.to.y + 0.37 * t * Math.sin(angle),
            size,
            t < 0.19 ? i % 3 : 3 + (i % 3),
          )
        }
      }
    }
    particles.count = n
    if (n) {
      particles.instanceMatrix.needsUpdate = true
      if (particles.instanceColor) particles.instanceColor.needsUpdate = true
    }
  })
  return <primitive object={particles} />
}
export function Forces({ view, props, hits, overlay }: Props) {
  const poses = useMemo(() => new Map<number, Pose>(), [])
  const [roster, setRoster] = useState<number[]>([])
  const models = useMemo(() => new Set(roster), [roster])
  const last = useRef({ list: -1, hud: -1, camera: '' })
  const game = props.game
  useMemo(() => {
    updatePoses(game, poses)
  }, [game, poses])
  useFrame(({ clock }, dt) => {
    const t = clock.elapsedTime,
      tick = last.current
    const k = 1 - Math.exp(-dt * 12)
    for (const p of poses.values()) {
      const dest = p.entity
      p.x += (dest.x - p.x) * k
      p.y += (dest.y - p.y) * k
      p.height += (displayHeight(p.entity) - p.height) * Math.min(1, dt * 3.7)
    }
    if (t - tick.list > 0.17) {
      tick.list = t
      const next = vignetteCandidates(view, props, poses)
      if (next.length !== models.size || next.some((id) => !models.has(id))) setRoster(next)
    }
    separate(poses, view, models)
    if (!overlay.current) return
    const key = [
      view.x,
      view.y,
      view.sw,
      view.sh,
      view.zoom,
      view.angle,
      props.country,
      props.lang,
      props.unitIds?.join(),
    ].join('/')
    const rate = props.mode === 'select' ? 5 : props.quality === 0 ? 22 : 33
    if (key === tick.camera && t - tick.hud < 1 / rate) return
    tick.hud = t
    tick.camera = key
    paintHUD(overlay.current, props, view, hits.current, poses, models, t)
  }, -1)
  return (
    <>
      {game &&
        roster.map((key) => {
          const p = poses.get(key)
          if (!p) return null
          const e = p.entity
          const level = game.countries[e.owner]?.tech[stats[e.kind].tech] ?? 1
          return (
            <Miniature
              key={key}
              pose={p}
              view={view}
              g={game}
              level={level}
              high={props.quality > 0 && view.zoom > 39}
            />
          )
        })}
      <Salvos game={game} />
    </>
  )
}
