import assert from 'node:assert/strict'
import test from 'node:test'
import { PerspectiveCamera } from 'three'
import { nation, regions } from '../atlas'
import { columnIds, stacks } from '../balls-view'
import { createGame, command } from '../engine'
import { claimGarrison } from '../garrison'
import { pauseEntity } from '../ground-routes'
import { movementRoutes } from './routes'
import { GROUND, viewState } from './camera'
import { poseFor, separate, visualStacks } from './spacing'
import { followWalker, newWalk } from './walk'

const owner = 'turkey'
const start = regions[nation.turkey.capital]
const phone = { width: 844, height: 390 }
const tactical = { ...viewState(), sw: phone.width, sh: phone.height, x: start.x, y: start.y }

test('a single marker with distributed front orders keeps moving arrows after deselection in all views', () => {
  const game = createGame()
  game.players[owner] = 'Oyuncu'
  claimGarrison({ game }, owner)
  const units = stacks(game, owner).flat()
  const members = units.map((u) => u.id)
  assert.equal(
    command(game, owner, {
      type: 'balls',
      squad: units[0].squad,
      ids: columnIds([units]),
      members,
      order: 'guard',
      border: 'bulgaria',
    }),
    null,
  )
  const poses = new Map(Array.from(visualStacks(units), (row) => [row[0].id, poseFor(row)]))
  assert.equal(poses.size, 1)
  const models = new Set(poses.keys())
  separate(poses, tactical, models)
  const plan = movementRoutes(game, owner, poses, new Set(), tactical)
  assert.ok(plan.layers[0].arrows.length > 4)
  assert.equal(plan.times.length, 0)
  const selected = movementRoutes(game, owner, poses, new Set(members), tactical)
  assert.deepEqual(selected.layers[1].lines, plan.layers[0].lines)
  assert.ok(selected.times.length > 0)
  const camera = new PerspectiveCamera(52)
  const walker = newWalk(start.id)
  for (const distance of [6.55, 40, 260]) {
    walker.distance = distance
    followWalker(walker, camera, phone.width / phone.height)
    const { layers } = movementRoutes(game, owner, poses, new Set(), { camera, ...phone, models })
    assert.ok(layers[0].arrows.length >= 4)
    for (let i = 0; i < layers[0].lines.length; i++) {
      const n = layers[0].lines[i]
      assert.ok(n > 0 && n < (i % 2 ? phone.height : phone.width))
    }
  }
  for (const u of units) pauseEntity(u)
  assert.equal(movementRoutes(game, owner, poses, new Set(), tactical).layers[0].lines.length, 0)
})

test('one arrow per physical column, no hidden positions or foreign orders', () => {
  const game = createGame()
  const unit = game.units.find((u) => u.owner === owner && u.kind === 'infantry')!
  const lead = {
    ...unit,
    region: start.id,
    x: start.x,
    y: start.y,
    tx: start.x + 0.05,
    ty: start.y,
    stack: unit.id,
  }
  const pose = poseFor([lead, { ...lead, id: lead.id + 1 }])
  const poses = new Map([[lead.id, pose]])
  separate(poses, tactical, new Set())
  const routes = (country: string) => movementRoutes(game, country, poses, new Set(), tactical).layers[0]
  const active = routes(owner)
  assert.equal(active.arrows.length, 4)
  assert.ok(Math.hypot(active.arrows[0] - pose.screen.x, active.arrows[1] - pose.screen.y) > pose.radius)
  assert.equal(routes('greece').lines.length, 0)
  game.provinces[start.id].visible = false
  assert.equal(routes(owner).lines.length, 0)
})

test('the near plane clips routes crossing the camera and fully hides routes behind it', () => {
  const game = createGame()
  const source = game.units.find((u) => u.owner === owner && u.kind === 'infantry')!
  const plane = {
    ...source,
    kind: 'fighter' as const,
    region: start.id,
    x: start.x,
    y: start.y + 4,
    path: [start.id],
  }
  const poses = new Map([[plane.id, poseFor([plane])]])
  const camera = new PerspectiveCamera(52, phone.width / phone.height)
  const visible = (z: number) => {
    camera.position.set(start.x, GROUND + 0.5, start.y + z)
    camera.updateMatrixWorld()
    return movementRoutes(game, owner, poses, new Set(), { camera, ...phone, models: new Set() }).layers[0]
  }
  const crossing = visible(2)
  assert.equal(crossing.arrows.length, 4)
  assert.ok(crossing.arrows[3] < 0)
  assert.equal(visible(-1).lines.length, 0)
})

test('an unselected short march remains visible next to overlapping continent badges', () => {
  const game = createGame()
  const source = game.units.find((u) => u.owner === owner && u.kind === 'infantry')!
  const unit = {
    ...source,
    region: start.id,
    x: start.x,
    y: start.y,
    tx: start.x + 0.01,
    ty: start.y,
    path: [],
    stack: undefined,
  }
  const pose = poseFor([unit])
  const poses = new Map([[unit.id, pose]])
  const camera = new PerspectiveCamera(52, phone.width / phone.height, 0.1, 500)
  camera.position.set(start.x, 260, start.y)
  camera.rotation.x = -Math.PI / 2
  camera.updateMatrixWorld()
  const badges = new Map([
    [pose, { x: phone.width / 2, y: phone.height / 2, half: 16 }],
    [poseFor([source]), { x: phone.width / 2 + 34, y: phone.height / 2, half: 16 }],
  ])
  const { layers } = movementRoutes(game, owner, poses, new Set(), {
    camera,
    ...phone,
    models: new Set(),
    badges,
  })
  assert.equal(layers[0].arrows.length, 4)
  const [x, y] = layers[0].arrows
  for (const b of badges.values()) assert.ok(Math.abs(x - b.x) > b.half + 7 || Math.abs(y - b.y) > 17)
})
