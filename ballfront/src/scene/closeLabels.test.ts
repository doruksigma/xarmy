import assert from 'node:assert/strict'
import test from 'node:test'
import { PerspectiveCamera, Vector3 } from 'three'
import { nation, regions } from '../atlas'
import { createGame } from '../engine'
import { GROUND } from './camera'
import { closeProjection, closeUnits } from './closeLabels'
import { poseFor } from './spacing'
import { followWalker, newWalk } from './walk'

const game = createGame()
const capital = regions[nation.turkey.capital]
const army = game.units.find((u) => u.owner === 'turkey' && u.kind === 'infantry')!
const size = { width: 844, height: 390 }

test('third-person taps track the rendered garrison, camera heading, zoom and viewport', () => {
  const pose = poseFor([army])
  const cam = new PerspectiveCamera(52, 1, 0.055, 68)
  const walker = newWalk(capital.id)
  for (const [width, height] of [
    [844, 390],
    [375, 667],
    [1440, 768],
  ]) {
    walker.azimuth += 0.9
    walker.distance += 0.4
    followWalker(walker, cam, width / height)
    pose.render.x = walker.pose.x - 0.81 * Math.cos(walker.azimuth)
    pose.render.y = walker.pose.y + 0.81 * Math.sin(walker.azimuth)
    const [model] = closeUnits(
      cam,
      { width, height },
      game,
      new Map([[army.id, pose]]),
      new Set([army.id]),
      undefined,
    )
    const actual = new Vector3(pose.render.x, pose.height + 0.43 * pose.size, pose.render.y).project(cam)
    assert.ok(Math.abs(model.pos.x - ((actual.x + 1) * width) / 2) < 0.001)
    assert.ok(Math.abs(model.pos.y - ((1 - actual.y) * height) / 2) < 0.001)
    assert.ok(model.radius > 0)
  }
})
test('behind-camera, fogged, unrendered and avatar-occluded troops have no hit target', () => {
  const cam = new PerspectiveCamera(52, size.width / size.height, 0.055, 68)
  cam.position.set(capital.x, GROUND + 0.23, capital.y + 4)
  cam.updateMatrixWorld()
  const pose = poseFor([{ ...army, x: capital.x, y: capital.y, region: capital.id }])
  const poses = new Map([[army.id, pose]])
  const models = new Set([army.id])
  assert.equal(closeUnits(cam, size, game, poses, models, undefined).length, 1)
  assert.equal(closeUnits(cam, size, game, poses, new Set(), undefined).length, 0)
  const hidden = { ...game, provinces: [...game.provinces] }
  hidden.provinces[capital.id] = { ...game.provinces[capital.id], visible: false }
  assert.equal(closeUnits(cam, size, hidden, poses, models, undefined).length, 0)
  const person = closeProjection(cam, size, capital.x, capital.y + 1, GROUND + 0.23)
  assert.equal(closeUnits(cam, size, game, poses, models, person).length, 0)
  pose.render.y = capital.y + 6
  assert.equal(closeUnits(cam, size, game, poses, models, undefined).length, 0)
})
