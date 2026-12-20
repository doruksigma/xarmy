import { test } from 'node:test'
import assert from 'node:assert/strict'
import { OrthographicCamera, Vector3 } from 'three'
import { GROUND, locate, unproject, viewState } from './scene/camera'
import { frontiers, nearestBorder } from './scene/board'
import { createGame } from './engine'
import { nation } from './atlas'
import { reachableBorders } from './ground-routes'
import type { SceneProps } from './contract'

const game = createGame()
const seat = game.commanders.find((c) => c.owner === 'turkey')!
const ignore = () => {}
const props: SceneProps = {
  mode: 'play',
  game,
  country: seat.owner,
  commander: seat.id,
  quality: 1,
  layer: 'political',
  lang: 'tr',
  onRegion: ignore,
  onCommander: ignore,
  onUnit: ignore,
  onCancel: ignore,
}
const lines = frontiers(props, new Set(reachableBorders(game, seat.owner, nation.turkey.capital)))
const segment = lines.find((x) => x.country === 'bulgaria')!.e.points
const a = segment[1],
  b = segment[2]
const target = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
test('frontier selection matches the Three camera after rotating, zooming and resizing', () => {
  for (const [w, h] of [
    [390, 844],
    [1024, 768],
    [1440, 900],
  ])
    for (let i = 0; i < 6; i++) {
      const angle = i * 1.05,
        pitch = 1.1,
        elevation = Math.sin(pitch),
        lift = Math.cos(pitch)
      const v = {
        ...viewState(),
        sw: w,
        sh: h,
        sin: Math.sin(angle),
        cos: Math.cos(angle),
        pitch,
        angle,
        lift,
        elevation,
        zoom: 24 + 8 * i,
        x: target.x + 1,
        y: target.y - 0.7,
      }
      const cam = new OrthographicCamera(-w / 2, w / 2, h / 2, -h / 2, 0.1, 610)
      cam.zoom = v.zoom
      cam.position.set(v.x + v.lift * v.sin * 250, GROUND + v.elevation * 250, v.y + v.lift * v.cos * 250)
      cam.lookAt(v.x, GROUND, v.y)
      cam.updateProjectionMatrix()
      cam.updateMatrixWorld()
      const p = new Vector3(target.x, GROUND, target.y).project(cam)
      const screen = { x: ((1 + p.x) * w) / 2, y: ((1 - p.y) * h) / 2 }
      const u = unproject(screen, v),
        label = locate(target.x, target.y, v)
      assert.ok(Math.hypot(target.x - u.x, target.y - u.y) < 1e-7)
      assert.ok(Math.hypot(screen.x - label.x, screen.y - label.y) < 1e-7)
      assert.equal(nearestBorder(v, screen, lines, w < 600 ? 22 : 11)?.country, 'bulgaria')
    }
})
