import assert from 'node:assert/strict'
import test from 'node:test'
import { nation, regions } from '../atlas'
import { columnIds, stacks } from '../balls-view'
import { createGame, command } from '../engine'
import { claimGarrison } from '../garrison'
import { pauseEntity } from '../ground-routes'
import { movementRoutes } from './routes'
import { viewState } from './camera'
import { poseFor, separate, visualStacks } from './spacing'

const owner = 'turkey'
const start = regions[nation.turkey.capital]
const phone = { width: 844, height: 390 }
const tactical = { ...viewState(), sw: phone.width, sh: phone.height, x: start.x, y: start.y }

test('a single marker with distributed front orders keeps moving arrows after deselection', () => {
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

test('a route crossing the map keeps its heading in view when both endpoints are off screen', () => {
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
  const view = { ...tactical, y: start.y + 2, zoom: 140 }
  const visible = () => {
    separate(poses, view, new Set())
    return movementRoutes(game, owner, poses, new Set(), view).layers[0]
  }
  const { lines, arrows } = visible()
  assert.equal(lines.length, 4)
  assert.ok(lines[1] < view.sh && lines[1] > view.sh / 2)
  assert.ok(lines[3] > 0 && lines[3] < view.sh / 2)
  assert.deepEqual(arrows, [lines[2], lines[3], 0, -1])
  view.x += 5
  assert.deepEqual(visible(), { lines: [], arrows: [] })
})
