import assert from "node:assert/strict";
import test from "node:test";
import type { Point } from "../config";
import { units } from "../config";
import { applyWorldCommand } from "./commands";
import { createWorldGame, issueWorldMove, issueWorldPlan, stepWorld, WORLD_STEP, warBetween } from "./engine";
import { groupForUnit } from "./army-groups";
import { worldFrontSections } from "./fronts";
import { CELL, COLS, ROWS, cellPoint, countryIndexById, initialOwners, ownerAt, worldCell, worldLineClear } from "./geography";
import { packWorld, unpackWorld } from "./online-protocol";
import { validWorld } from "./storage";
import type { WorldGame, WorldUnit } from "./types";

const original = createWorldGame("germany", "real-group-integration", ["germany", "poland"], { difficulty: "normal", fog: false });
const german = countryIndexById.get("germany")!, polish = countryIndexById.get("poland")!;
function fixture() {
  const game = structuredClone(original);
  game.units = []; game.nextAi = Number.MAX_SAFE_INTEGER;
  return game;
}
function patch(): Point {
  const width = 16, height = 14;
  for (let row = 0; row + height < ROWS; row++) for (let col = 0; col + width < COLS; col++) {
    if (initialOwners[row * COLS + col] !== german) continue;
    let clear = true;
    for (let y = 0; y < height && clear; y++) for (let x = 0; x < width; x++) {
      if (initialOwners[(row + y) * COLS + col + x] !== german) { clear = false; break; }
    }
    if (clear) return cellPoint(row * COLS + col);
  }
  throw new Error("No German integration patch");
}
const home = patch();
function troop(game: WorldGame, point: Point, country = "germany"): WorldUnit {
  const unit: WorldUnit = { ...point, id: game.nextId++, country, kind: "light", hp: units.light.hp, cooldown: 100,
    stance: "manual", order: { mode: "hold" }, path: [], waypoint: 0, replan: 0, nextOrder: 0, pocketed: false };
  game.units.push(unit); return unit;
}
function advance(game: WorldGame, seconds: number) {
  for (let i = 0; i < Math.round(seconds / WORLD_STEP); i++) stepWorld(game, WORLD_STEP);
}
function group(game: WorldGame, army: WorldUnit[], name = "Integration") {
  assert.equal(applyWorldCommand(game, army[0].country, { kind: "group-create", ids: army.map(unit => unit.id), name, color: "#60a5fa" }), true);
  const result = groupForUnit(game, army[0].id); assert.ok(result); return result;
}
function border(): [Point, Point] {
  for (let cell = 0; cell < initialOwners.length; cell++) {
    if (initialOwners[cell] !== german) continue;
    const neighbors = [cell % COLS ? cell - 1 : -1, cell % COLS + 1 < COLS ? cell + 1 : -1, cell - COLS, cell + COLS];
    for (const next of neighbors) if (next >= 0 && next < initialOwners.length && initialOwners[next] === polish) return [cellPoint(cell), cellPoint(next)];
  }
  throw new Error("No German/Polish boundary");
}

test("real group commands distribute paths over successive engine steps within the global four-path budget", () => {
  const game = fixture();
  const army = Array.from({ length: 8 }, (_, index) => troop(game, { x: home.x + .5, y: home.y + .5 + index * .6 }));
  const first = group(game, army.slice(0, 4)), second = group(game, army.slice(4), "Second");
  for (const current of [first, second]) assert.equal(applyWorldCommand(game, "germany", { kind: "group-order", groupId: current.id,
    order: "defend", line: [{ x: home.x + 7, y: home.y + 1 }, { x: home.x + 7, y: home.y + 6 }] }), true);
  stepWorld(game, WORLD_STEP);
  assert.equal(army.filter(unit => unit.order.mode === "move").length, 4);
  stepWorld(game, WORLD_STEP);
  assert.equal(army.filter(unit => unit.order.mode === "move").length, 8);
  const targets = army.map(unit => unit.order.mode === "move" ? worldCell(unit.order.point) : -1);
  assert.equal(new Set(targets).size, 8);
  assert.ok(army.every(unit => unit.path.length && unit.path.every(point => ownerAt(game.territory, point) === german)));
});

test("inland automatic groups use real A* paths to separate reachable German-Polish front positions", () => {
  const game = fixture(); game.wars = [{ a: "germany", b: "poland", at: 0 }];
  const army = Array.from({ length: 8 }, (_, index) => troop(game, { x: home.x + .5, y: home.y + .5 + index * .5 }));
  group(game, army.slice(0, 4), "Distant north"); group(game, army.slice(4), "Distant south");
  const origins = army.map(unit => ({ x: unit.x, y: unit.y }));
  const legalFront = worldFrontSections(game).filter(section => section.a === "germany" || section.b === "germany")
    .flatMap(section => section.a === "germany" ? section.pointsA : section.pointsB);
  for (let tick = 0; tick < 4; tick++) stepWorld(game, WORLD_STEP);
  assert.ok(army.every(unit => unit.order.mode === "move" && unit.path.length > 0));
  const goals = army.map(unit => unit.order.mode === "move" ? unit.order.point : { x: -1, y: -1 });
  assert.equal(new Set(goals.map(worldCell)).size, army.length);
  assert.ok(goals.every(point => ownerAt(game.territory, point) === german && legalFront.some(edge =>
    Math.hypot(point.x - edge.x, point.y - edge.y) <= 1.5)), "defenders hold friendly land just behind real hostile edges");
  assert.ok(goals.every((point, index) => Math.hypot(point.x - origins[index].x, point.y - origins[index].y) > 8),
    "the tested objectives lie beyond the old local search radius");
  assert.ok(army.every(unit => unit.path.every(point => [german, polish].includes(ownerAt(game.territory, point)))),
    "real worldPath routes stay on accessible ground");
  assert.ok(army.every((unit, index) => Math.hypot(unit.x - origins[index].x, unit.y - origins[index].y) > 0),
    "the actual engine walks these paths instead of merely recording distant goals");
});

test("real individual move, plan and stance commands suspend group control until a new group order", () => {
  const game = fixture(), army = Array.from({ length: 3 }, (_, index) => troop(game, { x: home.x + 1, y: home.y + 1 + index * 2 }));
  const current = group(game, army);
  applyWorldCommand(game, "germany", { kind: "group-order", groupId: current.id, order: "defend", line: [{ x: home.x + 7, y: home.y + 2 }, { x: home.x + 7, y: home.y + 6 }] });
  stepWorld(game, WORLD_STEP);
  const point = { x: home.x + 6, y: home.y + 1 };
  assert.equal(applyWorldCommand(game, "germany", { kind: "move", ids: [army[0].id], point }), true);
  assert.equal(applyWorldCommand(game, "germany", { kind: "plan", ids: [army[1].id], axis: [{ x: home.x + 5, y: home.y + 3 }, { x: home.x + 5, y: home.y + 6 }] }), true);
  assert.equal(applyWorldCommand(game, "germany", { kind: "stance", ids: [army[2].id], stance: "hold" }), true);
  assert.ok(army.every(unit => unit.groupPaused));
  const firstOrder = structuredClone(army[0].order), secondOrder = structuredClone(army[1].order), held = { x: army[2].x, y: army[2].y };
  advance(game, 4);
  assert.deepEqual(army[0].order, firstOrder); assert.deepEqual(army[1].order, secondOrder);
  assert.deepEqual({ x: army[2].x, y: army[2].y }, held);
  assert.ok(army.every(unit => groupForUnit(game, unit.id)?.id === current.id));
  applyWorldCommand(game, "germany", { kind: "group-order", groupId: current.id, order: "hold" });
  assert.ok(army.every(unit => !unit.groupPaused && unit.order.mode === "hold" && unit.path.length === 0));
});

test("individual Attack and Defend resume actual planning after group suspension, while Hold stays manual", () => {
  for (const stance of ["attack", "defend"] as const) {
    const game = fixture(); game.wars = [{ a: "germany", b: "poland", at: 0 }];
    const unit = troop(game, { x: home.x + 1, y: home.y + 2 });
    const current = group(game, [unit]);
    assert.ok(applyWorldCommand(game, "germany", { kind: "group-order", groupId: current.id, order: "hold" }));
    assert.ok(applyWorldCommand(game, "germany", { kind: "stance", ids: [unit.id], stance }));
    assert.equal(unit.groupPaused, true, "the individual command suspends the old group task");
    const origin = { x: unit.x, y: unit.y };
    advance(game, 2);
    assert.equal(unit.stance, stance);
    assert.equal(unit.order.mode, "move", `${stance} must reach the real path planner despite retained membership`);
    assert.ok(unit.path.length > 0);
    assert.ok(Math.hypot(unit.x - origin.x, unit.y - origin.y) > 0, `${stance} must physically walk`);
    assert.equal(groupForUnit(game, unit.id)?.id, current.id);
    assert.ok(applyWorldCommand(game, "germany", { kind: "stance", ids: [unit.id], stance: "hold" }));
    const held = { x: unit.x, y: unit.y };
    advance(game, 2);
    assert.deepEqual({ x: unit.x, y: unit.y }, held);
    assert.equal(unit.stance, "manual");
  }
});

test("saved and online-restored suspended group stances keep the same moving orders", () => {
  const game = fixture(); game.wars = [{ a: "germany", b: "poland", at: 0 }];
  const unit = troop(game, { x: home.x + 1, y: home.y + 2 });
  group(game, [unit]);
  applyWorldCommand(game, "germany", { kind: "stance", ids: [unit.id], stance: "attack" });
  const restored = unpackWorld(JSON.parse(JSON.stringify(packWorld(game))));
  assert.ok(restored && validWorld(restored));
  advance(game, 2); advance(restored, 2);
  assert.equal(unit.order.mode, "move");
  assert.deepEqual(restored.units, game.units);
  assert.deepEqual(restored.groups, game.groups);
  assert.deepEqual(restored.territory, game.territory);
});

test("repeated Attack or Defend keeps existing routes and pending queue priority", () => {
  for (const stance of ["attack", "defend"] as const) {
    const game = fixture(); game.wars = [{ a: "germany", b: "poland", at: 0 }];
    const army = Array.from({ length: 12 }, (_, index) => troop(game, { x: home.x + 1, y: home.y + 1 + index * .1 }));
    group(game, army);
    const command = { kind: "stance", ids: army.map(unit => unit.id), stance } as const;
    applyWorldCommand(game, "germany", command);
    stepWorld(game, WORLD_STEP);
    const first = structuredClone(army), paths = army.map(unit => unit.path);
    assert.ok(first.some(unit => unit.path.length));
    assert.ok(first.some(unit => unit.nextOrder <= game.elapsed));
    applyWorldCommand(game, "germany", command);
    assert.deepEqual(army, first, "a repeated stance preserves both moving and still-queued members");
    assert.ok(army.every((unit, index) => unit.path === paths[index]));
    for (let tick = 0; tick < 20; tick++) {
      applyWorldCommand(game, "germany", command);
      stepWorld(game, WORLD_STEP);
    }
    assert.ok(army.every(unit => unit.nextOrder > game.elapsed), "even repeated clicks let the last queued soldiers receive their turn");
    assert.ok(army.every(unit => unit.path.length > 0));
  }
});

test("unreachable individual moves and plans preserve the existing group task and entrenchment intent", () => {
  const game = fixture(), unit = troop(game, { x: home.x + 1, y: home.y + 2 }), current = group(game, [unit]);
  applyWorldCommand(game, "germany", { kind: "group-order", groupId: current.id, order: "defend", line: [{ x: home.x + 7, y: home.y + 2 }] });
  stepWorld(game, WORLD_STEP);
  assert.equal(unit.order.mode, "move"); unit.entrenching = true;
  const before = structuredClone(unit), path = unit.path, order = unit.order;
  // Open sea is now reachable through an owned coastal city. A neutral
  // country's inland capital remains illegal for both a march and a landing.
  const paris = game.cities.find(city => city.id === "france-0")!;
  const unreachable = { x: paris.x + .2, y: paris.y + .2 }, axis = [{ x: paris.x + 1, y: paris.y - 1 }, unreachable];
  assert.equal(issueWorldMove(game, [unit.id], unreachable), false);
  assert.deepEqual(unit, before); assert.equal(unit.path, path); assert.equal(unit.order, order);
  assert.equal(issueWorldPlan(game, [unit.id], axis), false);
  assert.deepEqual(unit, before); assert.equal(unit.path, path); assert.equal(unit.order, order);
  // The shared command API reports an unreachable order to the UI while
  // preserving exactly the same old task as the direct engine commands.
  assert.equal(applyWorldCommand(game, "germany", { kind: "move", ids: [unit.id], point: unreachable }), false);
  assert.equal(applyWorldCommand(game, "germany", { kind: "plan", ids: [unit.id], axis }), false);
  assert.deepEqual(unit, before); assert.equal(unit.groupPaused, false);
});

test("mixed ground and air selections suspend group control only for units that can execute the move or plan", () => {
  for (const command of ["move", "plan"] as const) {
    const game = fixture(), ground = troop(game, { x: home.x + 1, y: home.y + 2 }), air = troop(game, { x: home.x + 1, y: home.y + 4 });
    air.kind = "aircraft"; air.hp = units.aircraft.hp;
    const current = group(game, [ground, air]);
    applyWorldCommand(game, "germany", { kind: "group-order", groupId: current.id, order: "defend", line: [{ x: home.x + 7, y: home.y + 2 }, { x: home.x + 7, y: home.y + 4 }] });
    stepWorld(game, WORLD_STEP);
    ground.entrenching = true;
    const before = structuredClone(ground), path = ground.path, order = ground.order;
    const paris = game.cities.find(city => city.id === "france-0")!;
    const ids = [ground.id, air.id], point = { x: paris.x + .2, y: paris.y + .2 };
    const accepted = command === "move" ? issueWorldMove(game, ids, point) : issueWorldPlan(game, ids, [{ x: paris.x + 1, y: paris.y - 1 }, point]);
    assert.equal(accepted, true); assert.equal(air.groupPaused, true);
    assert.equal(air.order.mode, command === "move" ? "move" : "route");
    assert.deepEqual(ground, before); assert.equal(ground.groupPaused, false);
    assert.equal(ground.path, path); assert.equal(ground.order, order);
    assert.equal(groupForUnit(game, ground.id)?.id, current.id); assert.equal(groupForUnit(game, air.id)?.id, current.id);
  }
});

test("a valid already-completed offensive plan cancels an old march and retains its completed route state", () => {
  const game = fixture(), unit = troop(game, { x: home.x + 5, y: home.y + 2 }), current = group(game, [unit]);
  applyWorldCommand(game, "germany", { kind: "group-order", groupId: current.id, order: "defend", line: [{ x: home.x + 7, y: home.y + 2 }] });
  stepWorld(game, WORLD_STEP);
  assert.equal(String(unit.order.mode), "move");
  const position = { x: unit.x, y: unit.y };
  assert.equal(issueWorldPlan(game, [unit.id], [{ x: home.x + 1, y: home.y + 2 }, { x: home.x + 3, y: home.y + 2 }]), true);
  assert.equal(unit.order.mode, "route"); assert.equal(unit.groupPaused, true); assert.equal(unit.path.length, 0);
  assert.ok(unit.order.mode === "route" && unit.order.next === unit.order.points.length);
  advance(game, .5);
  assert.deepEqual({ x: unit.x, y: unit.y }, position, "an army already beyond the objective must not retain the former march or walk backward");
  assert.ok(unit.order.mode === "route" && unit.order.next === unit.order.points.length);
});

test("a reachable shared offensive axis retains blocked formation flanks as waiting routes", () => {
  const game = fixture(), origin = { x: home.x + 1, y: home.y + 2 };
  const army = Array.from({ length: 30 }, () => troop(game, origin));
  group(game, army);
  // A short reachable axis can generate a wider front than the local national
  // corridor. These blocked derived lanes are valid waiting orders, unlike an
  // explicitly unreachable axis, and must survive pooled online snapshots.
  const axis = [origin, { x: home.x + 3, y: home.y + 2 }];
  assert.equal(issueWorldPlan(game, army.map(unit => unit.id), axis), true);
  assert.ok(army.every(unit => unit.order.mode === "route" && unit.groupPaused));
  assert.ok(army.some(unit => unit.path.length > 0), "accessible formation lanes start moving");
  assert.ok(army.some(unit => unit.order.mode === "route" && unit.order.next < unit.order.points.length && !unit.path.length),
    "blocked flanks keep their full pending route instead of losing the shared plan");
  const restored = unpackWorld(JSON.parse(JSON.stringify(packWorld(game))));
  assert.ok(restored); assert.deepEqual(restored.units, game.units);
});

test("unchanged front lines retain actual engine path arrays instead of oscillating or replanning every tick", () => {
  const game = fixture(), army = [troop(game, { x: home.x + 1, y: home.y + 2 }), troop(game, { x: home.x + 1, y: home.y + 6 })];
  const current = group(game, army);
  applyWorldCommand(game, "germany", { kind: "group-order", groupId: current.id, order: "defend", line: [{ x: home.x + 7, y: home.y + 2 }, { x: home.x + 7, y: home.y + 6 }] });
  stepWorld(game, WORLD_STEP);
  const paths = army.map(unit => unit.path), goals = army.map(unit => structuredClone(unit.order));
  advance(game, 6.1);
  assert.ok(army.every((unit, index) => unit.path === paths[index]));
  assert.deepEqual(army.map(unit => unit.order), goals);
  assert.ok(army.every(unit => unit.x > home.x + 1), "the retained paths still physically advance");
});

test("packed network snapshots preserve real group paths, paused manual orders and deterministic continuation", () => {
  const game = fixture(), army = [troop(game, { x: home.x + 1, y: home.y + 2 }), troop(game, { x: home.x + 1, y: home.y + 6 })];
  const current = group(game, army);
  applyWorldCommand(game, "germany", { kind: "group-order", groupId: current.id, order: "defend", line: [{ x: home.x + 7, y: home.y + 2 }, { x: home.x + 7, y: home.y + 6 }] });
  advance(game, .5);
  applyWorldCommand(game, "germany", { kind: "move", ids: [army[0].id], point: { x: home.x + 6, y: home.y + 3 } });
  assert.ok(validWorld(game));
  const restored = unpackWorld(JSON.parse(JSON.stringify(packWorld(game)))); assert.ok(restored);
  assert.deepEqual(restored.groups, game.groups); assert.equal(restored.units[0].groupPaused, true);
  advance(game, 5); advance(restored, 5);
  assert.deepEqual(restored, game); assert.ok(validWorld(restored));
});

test("peace cancels foreign attack destinations but a grouped manual unit can physically withdraw across its current host", () => {
  const game = fixture(), [friendly, foreign] = border();
  game.wars = [{ a: "germany", b: "poland", at: 0 }];
  const unit = troop(game, foreign), current = group(game, [unit]);
  const foreignTarget = game.cities.find(city => city.owner === "poland")!;
  applyWorldCommand(game, "germany", { kind: "move", ids: [unit.id], point: { x: foreignTarget.x, y: foreignTarget.y } });
  assert.equal(unit.groupPaused, true);
  assert.equal(applyWorldCommand(game, "germany", { kind: "offer", target: "poland", treaty: "peace" }), true);
  const offer = game.offers![0]; assert.ok(offer);
  assert.equal(applyWorldCommand(game, "poland", { kind: "respond", offerId: offer.id, accept: true }), true);
  assert.equal(warBetween(game, "germany", "poland"), false);
  assert.equal(unit.order.mode, "hold");
  assert.equal(applyWorldCommand(game, "germany", { kind: "move", ids: [unit.id], point: friendly }), true);
  assert.equal(unit.order.mode, "move");
  advance(game, 4);
  assert.equal(ownerAt(game.territory, unit), german);
  assert.equal(ownerAt(game.territory, foreign), polish, "peaceful withdrawal does not occupy the host country");
  assert.equal(groupForUnit(game, unit.id)?.id, current.id); assert.equal(unit.groupPaused, true);
});

test("capital capitulation removes defeated group membership before the finished match is saved", () => {
  const game = fixture(), ownUnit = troop(game, { x: home.x + 1, y: home.y + 1 }), foreign = border()[1];
  const enemyUnit = troop(game, foreign, "poland");
  const ownGroup = group(game, [ownUnit]), enemyGroup = group(game, [enemyUnit], "Polish command");
  game.wars = [{ a: "germany", b: "poland", at: 0 }];
  game.cities.find(city => city.id === "poland-0")!.owner = "germany";
  stepWorld(game, WORLD_STEP);
  assert.equal(game.countries.poland.capitulated, true); assert.equal(game.result, "won");
  assert.equal(groupForUnit(game, enemyUnit.id), undefined);
  assert.equal(game.groups!.some(item => item.id === enemyGroup.id), false);
  assert.equal(game.groups!.some(item => item.id === ownGroup.id), true);
  assert.ok(validWorld(game));
});

test("expired access cancels an old inland march without preventing withdrawal to owned territory", () => {
  const game = fixture(), [friendly, foreign] = border();
  const unit = troop(game, foreign); group(game, [unit]);
  let destination: Point | undefined;
  for (let dy = -4; dy <= 4 && !destination; dy++) for (let dx = -4; dx <= 4; dx++) {
    const candidate = { x: foreign.x + dx * CELL, y: foreign.y + dy * CELL };
    if (ownerAt(game.territory, candidate) === polish && Math.hypot(candidate.x - foreign.x, candidate.y - foreign.y) > 1.5 &&
      worldLineClear(foreign, candidate, game.territory, new Set([polish]))) { destination = candidate; break; }
  }
  assert.ok(destination);
  game.treaties = [{ kind: "access", a: "poland", b: "germany", at: 0, until: .2 }];
  assert.equal(applyWorldCommand(game, "germany", { kind: "move", ids: [unit.id], point: destination }), true);
  assert.equal(unit.order.mode, "move");
  game.elapsed = .2; stepWorld(game, WORLD_STEP);
  assert.deepEqual(game.treaties, []); assert.equal(unit.order.mode, "hold");
  assert.deepEqual({ x: unit.x, y: unit.y }, foreign, "expiration must not grant further movement inside the host");
  assert.equal(applyWorldCommand(game, "germany", { kind: "move", ids: [unit.id], point: friendly }), true);
  advance(game, 4); assert.equal(ownerAt(game.territory, unit), german);
  assert.equal(ownerAt(game.territory, foreign), polish);
});

test("real group maneuver orders resume entrenched soldiers without retaining automatic digging intent", () => {
  const game = fixture(), unit = troop(game, { x: home.x + 1, y: home.y + 2 }), current = group(game, [unit]);
  assert.equal(applyWorldCommand(game, "germany", { kind: "entrench", ids: [unit.id], enabled: true }), true);
  assert.equal(unit.entrenching, true); assert.equal(unit.groupPaused, true);
  applyWorldCommand(game, "germany", { kind: "group-order", groupId: current.id, order: "defend", line: [{ x: home.x + 7, y: home.y + 2 }] });
  assert.equal(unit.entrenching, false); assert.equal(unit.groupPaused, false);
  stepWorld(game, WORLD_STEP); assert.equal(unit.order.mode, "move");
  assert.ok(unit.x > home.x + 1);
});
