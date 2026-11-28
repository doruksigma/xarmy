import assert from "node:assert/strict";
import test from "node:test";
import { battlePlanGeometry, battlePlanWidth, createBattlePlan, projectOnBattleAxis } from "./battle-plan";
import { applyGameCommand, isGameCommand } from "./commands";
import { canTraverse, commandRoute, commandUnit, createMatch, step } from "./engine";
import { HEIGHT, STEP, WIDTH, dist } from "./config";
import { passable } from "./terrain";
import { validMatch } from "./storage";
import { MAX_ONLINE_BODY_BYTES, packMatch, unpackMatch } from "./online-protocol";

const bounds = { width: WIDTH, height: HEIGHT };
const axis = [{ x: 5.5, y: 12.5 }, { x: 12.5, y: 12.5 }, { x: 20.5, y: 12.5 }];

test("an offensive axis begins at each army's forward projection and ends in a perpendicular spread", () => {
  const actors = [10.5, 12.5, 14.5].map((y, index) => ({ id: index + 1, x: 10.5, y }));
  const plan = createBattlePlan(actors, axis, bounds);
  assert.equal(plan.width, 2.8); assert.equal(plan.lanes.length, 3);
  for (const lane of plan.lanes) {
    assert.ok(lane.points[0].x > 10.5, "no army first marches back to the arrow tail");
    assert.ok(lane.points.every(point => point.x > 10.5));
    assert.equal(lane.objective.x, 20.5);
  }
  assert.equal(new Set(plan.lanes.map(lane => lane.objective.y)).size, 3);
  assert.equal(plan.front[0].x, plan.front[1].x);
  assert.deepEqual(createBattlePlan([...actors].reverse(), axis, bounds), plan, "selection array order cannot reshuffle formation lanes");
});

test("advanced armies join a later curved segment and armies beyond the objective keep their ground", () => {
  const line = [{ x: 10, y: 10 }, { x: 30, y: 10 }, { x: 30, y: 30 }];
  const plan = createBattlePlan([{ id: 1, x: 31, y: 24 }], line, bounds);
  assert.ok(plan.lanes[0].points.every(point => point.y > 24));
  assert.deepEqual(plan.lanes[0].objective, { x: 30, y: 30 });
  const advanced = createBattlePlan([{ id: 1, x: 30, y: 33 }], line, bounds);
  assert.deepEqual(advanced.lanes[0].points, [{ x: 30, y: 33 }]);
  const crossing = [{ x: 5, y: 5 }, { x: 15, y: 15 }, { x: 5, y: 15 }, { x: 15, y: 5 }];
  assert.ok(projectOnBattleAxis({ x: 10, y: 10 }, crossing).progress > 25, "a crossing picks its forward passage");
});

test("large groups occupy distinct shallow ranks and geometry supports a differently sized world", () => {
  const actors = Array.from({ length: 600 }, (_, id) => ({ id: id + 1, x: 20, y: 10 + id * .1 }));
  const plan = createBattlePlan(actors, [{ x: 15, y: 45 }, { x: 100, y: 45 }], bounds);
  assert.equal(plan.width, 36);
  assert.equal(new Set(plan.lanes.map(lane => `${lane.objective.x}:${lane.objective.y}`)).size, 600);
  assert.ok(Math.max(...plan.lanes.map(lane => lane.depth)) < 34);
  assert.ok(plan.lanes.every(lane => lane.points.length <= 128));
  const world = createBattlePlan([{ id: "france", x: 700, y: 230 }], [{ x: 650, y: 230 }, { x: 900, y: 230 }], { width: 1000, height: 500 });
  assert.equal(world.lanes[0].objective.x, 900);
  assert.ok(world.lanes[0].points[0].x > 700);
});

test("front geometry is bounded and idempotent at edges and retains a perpendicular tangent", () => {
  for (const finish of [{ x: WIDTH, y: HEIGHT }, { x: 1, y: 1 }, { x: 140, y: 2 }]) {
    const geometry = battlePlanGeometry([{ x: 70, y: 45 }, finish], battlePlanWidth(50), bounds);
    assert.deepEqual(battlePlanGeometry(geometry.axis, geometry.width, bounds), geometry);
    for (const point of [...geometry.axis, ...geometry.front]) assert.ok(point.x >= 0 && point.x < WIDTH && point.y >= 0 && point.y < HEIGHT);
    const cross = { x: geometry.front[1].x - geometry.front[0].x, y: geometry.front[1].y - geometry.front[0].y };
    assert.ok(Math.abs(cross.x * geometry.tangent.x + cross.y * geometry.tangent.y) < .002);
  }
});

test("authorized group arrows move forward immediately, keep independent lanes and restore the same plan", () => {
  const state = createMatch("normal", "offensive-lanes", true, "plains");
  const group = state.units.filter(unit => unit.team === 1).slice(0, 3);
  group.forEach((unit, index) => Object.assign(unit, { x: 10.5, y: 10.5 + index * 2, stance: "manual" }));
  const ids = group.map(unit => unit.id);
  assert.ok(applyGameCommand(state, 1, { kind: "order", ids, order: { mode: "route", points: axis, next: 0 } }));
  const goals = group.map(unit => unit.order.mode === "route" ? unit.order.points.at(-1)! : unit);
  assert.equal(new Set(goals.map(point => `${point.x}:${point.y}`)).size, 3);
  assert.ok(goals.every(point => point.x === 20.5));
  for (let tick = 0; tick < 20; tick++) step(state, STEP, [], () => {});
  assert.ok(group.every(unit => unit.x > 10.5), "the former shared-tail command moved every army backwards");
  const saved = JSON.parse(JSON.stringify(state)); assert.ok(validMatch(saved));
  for (let tick = 0; tick < 100; tick++) { step(state, STEP, [], () => {}); step(saved, STEP, [], () => {}); }
  assert.deepEqual(saved, state);
  assert.ok(group.every(unit => unit.order.mode === "route" && unit.order.plan?.axis.length === 3));
  const first = group[0].order, second = group[1].order;
  if (first.mode === "route" && second.mode === "route") {
    first.plan!.axis[0].x = 99; assert.equal(second.plan!.axis[0].x, 5.5);
    first.points[0].x = 99; assert.notEqual(second.points[0].x, 99);
  }
});

test("a single drawn army follows the forward corridor and terrain A* remains mandatory", () => {
  const state = createMatch("normal", "offensive-river", true, "valley"), unit = state.units[0];
  Object.assign(unit, { x: 61.5, y: 18.5 });
  commandUnit(state, unit.id, { mode: "route", points: [{ x: 40.5, y: 18.5 }, { x: 82.5, y: 18.5 }], next: 0 });
  assert.equal(unit.order.mode, "route");
  for (let tick = 0; tick < 800; tick++) {
    for (const other of state.units) if (other !== unit) { other.stance = "manual"; other.cooldown = 100; }
    const previous = { x: unit.x, y: unit.y };
    step(state, STEP, [], () => {});
    assert.ok(canTraverse(previous, unit, state.map)); assert.ok(passable(unit, state.map));
  }
  assert.ok(unit.x > 72);
});

test("untrusted clients cannot supply authoritative plan lanes and invalid axes never mutate orders", () => {
  const state = createMatch("normal", "plan-validation", true, "plains"), unit = state.units[0];
  const before = structuredClone(unit);
  const plan = { axis, width: 2.8, offset: 0, depth: 0 };
  assert.equal(isGameCommand({ kind: "order", ids: [unit.id], order: { mode: "route", points: axis, next: 0, plan } }), false);
  commandRoute(state, [unit.id], [{ x: NaN, y: 1 }]);
  commandRoute(state, [unit.id], new Array(1));
  assert.deepEqual(unit, before);
  const shape = createBattlePlan([{ id: 1, x: 10, y: 10 }], [{ x: 20, y: 10 }, { x: 20, y: 10 }], bounds);
  assert.ok(shape.lanes[0].points.every(point => Number.isFinite(point.x) && Number.isFinite(point.y)));
  assert.ok(dist(shape.lanes[0].objective, { x: 20, y: 10 }) < 1e-8);
});

test("a maximum-size army and dense drawn arrow remain inside the online snapshot budget", () => {
  const state = createMatch("normal", "large-offensive-packet", true, "plains"), template = state.units[0];
  state.units = Array.from({ length: 600 }, (_, index) => ({ ...structuredClone(template), id: index + 1,
    x: 10.5, y: 10.5 + index * .1, stance: "manual" as const }));
  state.nextId = 601;
  const line = Array.from({ length: 128 }, (_, index) => ({ x: 5.5 + index * .8, y: 40.5 + Math.sin(index / 12) * 5 }));
  commandRoute(state, state.units.map(unit => unit.id), line);
  assert.ok(state.units.every(unit => unit.order.mode === "route" && unit.order.plan!.axis.length <= 10));
  const packed = packMatch(state);
  assert.ok(new TextEncoder().encode(JSON.stringify(packed)).length < MAX_ONLINE_BODY_BYTES);
  assert.deepEqual(unpackMatch(packed), state);
  assert.equal(new Set(state.units.map(unit => unit.order.mode === "route" ? JSON.stringify(unit.order.points.at(-1)) : "hold")).size, 600);
});
