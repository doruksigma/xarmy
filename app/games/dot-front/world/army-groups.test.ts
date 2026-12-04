import assert from "node:assert/strict";
import test from "node:test";
import type { Kind, Point } from "../config";
import { units } from "../config";
import { COLS, ROWS, CELL, countryIndexById, ownerAt, worldCell } from "./geography";
import { worldFrontSections, updateWorldFrontCells } from "./fronts";
import { worldGroundConnections } from "./logistics";
import { ARMY_GROUP_COLORS, GROUP_PATH_BUDGET, GROUP_UPDATE_INTERVAL, MAX_ARMY_GROUPS_PER_COUNTRY, MAX_WORLD_ARMY_GROUPS,
  automaticWorldFrontSlots, createArmyGroup, deleteArmyGroup, editArmyGroup, groupForUnit, orderArmyGroup, pauseArmyGroupUnits, updateArmyGroups } from "./army-groups";
import type { ArmyGroupHooks } from "./army-groups";
import type { WorldGame, WorldUnit } from "./types";

const own = countryIndexById.get("germany")!, foe = countryIndexById.get("poland")!, neutral = countryIndexById.get("france")!;
function fixture(): WorldGame {
  const territory = new Uint16Array(COLS * ROWS);
  for (let y = 20 / CELL; y < 80 / CELL; y++) for (let x = 20 / CELL; x < 100 / CELL; x++) {
    territory[y * COLS + x] = x < 50 / CELL ? own : x < 80 / CELL ? foe : neutral;
  }
  return { version: 1, id: "army-group-test", player: "germany", elapsed: 0, nextId: 1, seed: 1,
    month: 0, nextAi: 0, territory, revision: 0,
    countries: Object.fromEntries(["germany", "poland", "france"].map(id => [id, { id, money: 0, shortage: 0, artillery: 0, aircraft: 0, losses: 0 }])),
    cities: [
      { id: "home", name: "Home", home: "germany", owner: "germany", x: 30.25, y: 40.25, terrain: "plains", port: false, capturing: null, progress: 0, production: 0 },
      { id: "enemy", name: "Enemy", home: "poland", owner: "poland", x: 68.25, y: 40.25, terrain: "plains", port: false, capturing: null, progress: 0, production: 0 },
    ], units: [], wars: [{ a: "germany", b: "poland", at: 0 }], justifications: [], events: [], nextEvent: 1, result: null };
}
function soldier(game: WorldGame, country = "germany", x = 40.25, y = 40.25, kind: Kind = "light") {
  const unit: WorldUnit = { id: game.nextId++, country, x, y, kind, hp: units[kind].hp, cooldown: 0,
    stance: "defend", order: { mode: "hold" }, path: [], waypoint: 0, replan: 0, nextOrder: 0, pocketed: false };
  game.units.push(unit); return unit;
}
function hooks(game: WorldGame, overrides: Partial<ArmyGroupHooks> = {}) {
  const calls: { id: number; point: Point }[] = [];
  const values: ArmyGroupHooks = {
    move(unit, point) {
      calls.push({ id: unit.id, point: { ...point } });
      unit.order = { mode: "move", point: { ...point } }; unit.path = [{ ...point }]; unit.waypoint = 0;
      return true;
    },
    allowed: country => new Set(country === "germany" ? [own, foe] : [foe, own]),
    visible: () => true,
    supplied: () => true,
    ...overrides,
  };
  return { values, calls };
}
function group(game: WorldGame, army: WorldUnit[], name = "North") {
  const id = createArmyGroup(game, army[0].country, army.map(unit => unit.id), name, ARMY_GROUP_COLORS[0]);
  assert.ok(id !== null); return id;
}
const line = [{ x: 47.25, y: 30.25 }, { x: 47.25, y: 50.25 }];

test("creating and commanding groups suspends naval members without replacing their voyage", () => {
  for (const phase of ["city", "coast", "sea", "land", "afloat"] as const) {
    const game = fixture(), boat = soldier(game), ground = soldier(game, "germany", 41.25);
    boat.transport = { phase, cityId: "home", coast: { x: 20.25, y: 30.25 }, berth: { x: 19.75, y: 30.25 }, target: { x: 10.25, y: 30.25 } };
    boat.order = { mode: "move", point: { ...boat.transport.target } }; boat.path = [{ ...boat.transport.berth }];
    const before = structuredClone(boat), id = group(game, [boat, ground]);
    assert.deepEqual(boat, { ...before, groupPaused: true });
    for (const order of ["defend", "advance", "hold", "retreat", "reserve"] as const) {
      assert.ok(orderArmyGroup(game, "germany", id, order, line));
      assert.deepEqual(boat, { ...before, groupPaused: true });
    }
    orderArmyGroup(game, "germany", id, "advance", line);
    boat.groupPaused = false; // A legacy or incoming snapshot may not have set this flag yet.
    const { values, calls } = hooks(game); updateArmyGroups(game, values);
    assert.ok(calls.some(call => call.id === ground.id)); assert.equal(calls.some(call => call.id === boat.id), false);
    assert.deepEqual(boat, { ...before, groupPaused: false });
  }
});

test("automatic front allocation does not reserve ground slots for naval travelers", () => {
  const game = fixture(), naval = soldier(game), ground = soldier(game, "germany", 41.25);
  naval.transport = { phase: "city", cityId: "home", coast: { x: 20.25, y: 30.25 }, berth: { x: 19.75, y: 30.25 }, target: { x: 10.25, y: 30.25 } };
  const slots = automaticWorldFrontSlots(game, "germany", new Set([own, foe]));
  assert.equal(slots.has(naval.id), false); assert.equal(slots.has(ground.id), true);
});

test("army groups enforce country ownership, safe metadata and atomic invalid updates", () => {
  const game = fixture(), a = soldier(game), b = soldier(game, "poland", 60.25), c = soldier(game, "germany", 41.25);
  assert.equal(createArmyGroup(game, "germany", [a.id, b.id], "Mixed", "#112233"), null);
  assert.equal(createArmyGroup(game, "germany", [a.id, a.id], "Duplicate", "#112233"), null);
  assert.equal(createArmyGroup(game, "germany", [a.id], "x".repeat(33), "#112233"), null);
  assert.equal(createArmyGroup(game, "germany", [a.id], "Bad\nName", "#112233"), null);
  assert.equal(createArmyGroup(game, "germany", [a.id], "Bad color", "url(javascript:test)"), null);
  const id = createArmyGroup(game, "germany", [a.id], "  Front  ", "#AABBCC")!;
  assert.equal(groupForUnit(game, a.id)?.name, "Front"); assert.equal(groupForUnit(game, a.id)?.color, "#aabbcc");
  const before = structuredClone(game.groups);
  assert.equal(editArmyGroup(game, "germany", id, { name: "Changed", ids: [b.id] }), false);
  assert.deepEqual(game.groups, before);
  assert.equal(editArmyGroup(game, "poland", id, { ids: [b.id] }), false);
  assert.equal(orderArmyGroup(game, "poland", id, "advance", line), false);
  assert.equal(deleteArmyGroup(game, "poland", id), false);
  assert.equal(editArmyGroup(game, "germany", id, { name: "West", color: "#ff0011", ids: [a.id, c.id] }), true);
  assert.equal(groupForUnit(game, c.id)?.id, id);
});

test("membership reassignment is globally unique and removes empty former groups", () => {
  const game = fixture(), army = [soldier(game), soldier(game, "germany", 41.25), soldier(game, "germany", 42.25)];
  const first = group(game, army.slice(0, 2)), second = group(game, [army[1], army[2]], "South");
  assert.deepEqual(game.groups!.find(item => item.id === first)!.ids, [army[0].id]);
  assert.equal(groupForUnit(game, army[1].id)?.id, second);
  assert.equal(editArmyGroup(game, "germany", second, { ids: army.map(unit => unit.id) }), true);
  assert.equal(game.groups!.length, 1); assert.equal(game.groups![0].id, second);
  assert.equal(new Set(game.groups!.flatMap(item => item.ids)).size, 3);
  const states = army.map(unit => structuredClone(unit));
  assert.equal(deleteArmyGroup(game, "germany", second), true);
  assert.deepEqual(army, states); assert.equal(game.groups!.length, 0); assert.equal(game.units.length, 3);
});

test("group counts stay within twelve per country and twenty-four per world", () => {
  const game = fixture();
  const german = Array.from({ length: 13 }, (_, index) => soldier(game, "germany", 30.25, 25.25 + index));
  const polish = Array.from({ length: 12 }, (_, index) => soldier(game, "poland", 65.25, 25.25 + index));
  const french = soldier(game, "france", 90.25);
  for (let i = 0; i < MAX_ARMY_GROUPS_PER_COUNTRY; i++) group(game, [german[i]], `G${i}`);
  assert.equal(createArmyGroup(game, "germany", [german[12].id], "Thirteen", "#abcdef"), null);
  for (let i = 0; i < 12; i++) group(game, [polish[i]], `P${i}`);
  assert.equal(game.groups!.length, MAX_WORLD_ARMY_GROUPS);
  assert.equal(createArmyGroup(game, "france", [french.id], "Overflow", "#abcdef"), null);
  const replacement = createArmyGroup(game, "germany", [german[0].id], "Replacement", "#abcdef");
  assert.ok(replacement !== null); assert.equal(game.groups!.length, MAX_WORLD_ARMY_GROUPS);
});

test("front lines are copied, bounded, finite and validated before resuming manual units", () => {
  const game = fixture(), unit = soldier(game), id = group(game, [unit]);
  pauseArmyGroupUnits(game, [unit.id]);
  assert.equal(orderArmyGroup(game, "germany", id, "advance", Array.from({ length: 33 }, () => ({ x: 40, y: 40 }))), false);
  assert.equal(orderArmyGroup(game, "germany", id, "defend", [{ x: NaN, y: 40 }]), false);
  assert.equal(orderArmyGroup(game, "germany", id, "defend", [{ x: -1, y: 40 }]), false);
  assert.equal(unit.groupPaused, true);
  const points = structuredClone(line); assert.equal(orderArmyGroup(game, "germany", id, "defend", points), true);
  points[0].x = 100; assert.equal(game.groups![0].line[0].x, line[0].x); assert.equal(unit.groupPaused, false);
});

test("a drawn defense line spreads all four troop types onto distinct permitted positions", () => {
  const game = fixture(), army = (["light", "heavy", "artillery", "aircraft"] as const).map((kind, index) => soldier(game, "germany", 40.25, 31.25 + index * 6, kind));
  soldier(game, "poland", 58.25, 40.25);
  const id = group(game, army); orderArmyGroup(game, "germany", id, "defend", line);
  const h = hooks(game); updateArmyGroups(game, h.values);
  assert.equal(h.calls.length, 4); assert.equal(new Set(h.calls.map(call => worldCell(call.point))).size, 4);
  assert.ok(h.calls.every(call => ownerAt(game.territory, call.point) === own));
  assert.ok(Math.max(...h.calls.map(call => call.point.y)) - Math.min(...h.calls.map(call => call.point.y)) >= 19);
  assert.ok(h.calls.find(call => call.id === army[2].id)!.point.x < h.calls.find(call => call.id === army[0].id)!.point.x - 2);
  assert.ok(army.every(unit => unit.hp === units[unit.kind].hp), "group roles provide no combat bonus");
});

test("one-point lines still distribute soldiers and separate different groups' targets", () => {
  const game = fixture(), army = Array.from({ length: 8 }, (_, index) => soldier(game, "germany", 40.25, 30.25 + index));
  const ids = [group(game, army.slice(0, 4)), group(game, army.slice(4), "Second")];
  for (const id of ids) orderArmyGroup(game, "germany", id, "defend", [{ x: 47.25, y: 40.25 }]);
  const h = hooks(game); updateArmyGroups(game, h.values); game.elapsed = .1; updateArmyGroups(game, h.values);
  assert.equal(h.calls.length, 8); assert.equal(new Set(h.calls.map(call => worldCell(call.point))).size, 8);
});

test("advance, retreat and reserve use separate forward and safe rear positions", () => {
  for (const order of ["advance", "retreat", "reserve"] as const) {
    const game = fixture(), army = [soldier(game, "germany", 42.25, 36.25), soldier(game, "germany", 42.25, 44.25)];
    soldier(game, "poland", 58.25, 40.25);
    const id = group(game, army); orderArmyGroup(game, "germany", id, order, [{ x: 49.25, y: 35.25 }, { x: 49.25, y: 45.25 }]);
    const h = hooks(game); updateArmyGroups(game, h.values);
    assert.equal(h.calls.length, 2);
    assert.ok(h.calls.every(call => order === "advance" ? call.point.x > 50 : call.point.x < 32));
    assert.equal(new Set(h.calls.map(call => worldCell(call.point))).size, 2);
  }
});

test("cached city threat scores retain legacy retreat choices and lexical score ties", () => {
  const cases = [
    { cities: [{ id: "near", x: 44.25, y: 40.25 }, { id: "rear", x: 28.25, y: 40.25 }], enemies: [{ x: 51.25, y: 40.25 }], expected: "rear" },
    { cities: [{ id: "z-first", x: 30.25, y: 40.25 }, { id: "a-second", x: 40.25, y: 30.25 }], enemies: [], expected: "a-second" },
    { cities: [{ id: "south", x: 44.25, y: 50.25 }, { id: "north", x: 44.25, y: 30.25 }, { id: "west", x: 25.25, y: 40.25 }],
      enemies: [{ x: 50.25, y: 30.25 }, { x: 51.25, y: 30.25 }, { x: 60.25, y: 40.25 }], expected: "south" },
  ];
  for (const scenario of cases) for (const reverse of [false, true]) {
    const game = fixture(), unit = soldier(game), id = group(game, [unit]);
    game.cities = scenario.cities.map(city => ({ ...game.cities[0], ...city }));
    if (reverse) game.cities.reverse();
    const enemies = scenario.enemies.map(at => soldier(game, "poland", at.x, at.y));
    const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
    const danger = (at: Point) => enemies.reduce((sum, foe) => sum + Math.max(0, 10 - distance(at, foe)) * 8, 0);
    const legacy = [...game.cities].sort((a, b) =>
      distance(a, unit) + danger(a) - distance(b, unit) - danger(b) || a.id.localeCompare(b.id))[0];
    assert.equal(legacy.id, scenario.expected);
    orderArmyGroup(game, "germany", id, "retreat");
    const h = hooks(game); updateArmyGroups(game, h.values);
    assert.deepEqual(h.calls, [{ id: unit.id, point: { x: legacy.x, y: legacy.y } }]);
  }
});

test("city safety evaluates each city/enemy pair once instead of once per sort comparison", t => {
  const game = fixture(), unit = soldier(game), id = group(game, [unit]);
  const cityCount = 50, enemyCount = 300;
  game.cities = Array.from({ length: cityCount }, (_, index) => {
    const position = index * 17 % cityCount;
    return { ...game.cities[0], id: `city-${index}`, x: 24.25 + position % 5 * 5, y: 24.25 + Math.floor(position / 5) * 5 };
  });
  const enemies = Array.from({ length: enemyCount }, (_, index) => soldier(game, "poland", 51.25 + index % 20 * .5, 22.25 + Math.floor(index / 20) * 3));
  orderArmyGroup(game, "germany", id, "retreat");
  const original = Math.hypot;
  let calls = 0, legacyCalls = 0, optimizedCalls = 0;
  const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
  const danger = (at: Point) => enemies.reduce((sum, foe) => sum + Math.max(0, 10 - distance(at, foe)) * 8, 0);
  const h = hooks(game);
  try {
    Math.hypot = (...values: number[]) => { calls++; return original(...values); };
    const legacy = [...game.cities].sort((a, b) =>
      distance(a, unit) + danger(a) - distance(b, unit) - danger(b) || a.id.localeCompare(b.id))[0];
    legacyCalls = calls; calls = 0;
    updateArmyGroups(game, h.values); optimizedCalls = calls;
    assert.deepEqual(h.calls, [{ id: unit.id, point: { x: legacy.x, y: legacy.y } }]);
  } finally { Math.hypot = original; }
  // Includes the nearest-enemy scan, facing, center distances, and final slot
  // checks; runtime timing is deliberately not used as a flaky test threshold.
  assert.ok(optimizedCalls <= cityCount * (enemyCount + 1) + enemyCount + 6, `distance evaluations: ${optimizedCalls}`);
  assert.ok(optimizedCalls < legacyCalls / 4, `${optimizedCalls} versus legacy ${legacyCalls}`);
  t.diagnostic(`City-choice distance evaluations: ${legacyCalls} legacy; ${optimizedCalls} optimized (same target).`);
});

test("nearest hostile targeting preserves input-order ties without sorting distances repeatedly", () => {
  const game = fixture(), unit = soldier(game), id = group(game, [unit]);
  soldier(game, "poland", 40.25, 50.25); soldier(game, "poland", 40.25, 30.25);
  orderArmyGroup(game, "germany", id, "advance", [{ x: 44.25, y: 40.25 }]);
  const h = hooks(game); updateArmyGroups(game, h.values);
  assert.deepEqual(h.calls, [{ id: unit.id, point: { x: 44.25, y: 42.25 } }]);
});

test("hold stops immediately, manual unit commands stay paused, and a group order resumes them", () => {
  const game = fixture(), army = [soldier(game), soldier(game, "germany", 41.25)], id = group(game, army);
  const h = hooks(game); orderArmyGroup(game, "germany", id, "advance", line); updateArmyGroups(game, h.values);
  pauseArmyGroupUnits(game, [army[0].id]);
  army[0].order = { mode: "move", point: { x: 25.25, y: 25.25 } }; army[0].path = [{ x: 25.25, y: 25.25 }];
  const manual = structuredClone(army[0]); game.elapsed = GROUP_UPDATE_INTERVAL; updateArmyGroups(game, h.values);
  assert.deepEqual(army[0], manual); assert.equal(groupForUnit(game, army[0].id)?.id, id);
  orderArmyGroup(game, "germany", id, "hold");
  assert.ok(army.every(unit => !unit.groupPaused && unit.order.mode === "hold" && !unit.path.length));
  const before = h.calls.length; game.elapsed += .1; updateArmyGroups(game, h.values); assert.equal(h.calls.length, before);
  orderArmyGroup(game, "germany", id, "defend", line); game.elapsed += .1; updateArmyGroups(game, h.values);
  assert.ok(army.every(unit => unit.order.mode === "move"));
});

test("group decisions wait three seconds and ignore sub-cell target jitter", () => {
  const game = fixture(), unit = soldier(game), id = group(game, [unit]);
  orderArmyGroup(game, "germany", id, "defend", [{ x: 47.25, y: 40.25 }]);
  const h = hooks(game); updateArmyGroups(game, h.values); assert.equal(h.calls.length, 1);
  game.groups![0].line[0].x += .5; game.elapsed = GROUP_UPDATE_INTERVAL - .1; updateArmyGroups(game, h.values);
  assert.equal(h.calls.length, 1);
  game.elapsed = GROUP_UPDATE_INTERVAL; updateArmyGroups(game, h.values); assert.equal(h.calls.length, 1);
  game.groups![0].line[0].x -= 2; game.elapsed += GROUP_UPDATE_INTERVAL; updateArmyGroups(game, h.values);
  assert.equal(h.calls.length, 2);
});

test("settled groups defer reservations and geometry but still clean dead members before their next deadline", () => {
  const game = fixture(), army = Array.from({ length: 24 }, (_, index) => soldier(game, index < 12 ? "germany" : "poland", index < 12 ? 40.25 : 60.25, 25.25 + index));
  for (const unit of army) group(game, [unit]);
  for (const current of game.groups!) current.nextUpdate = GROUP_UPDATE_INTERVAL;
  let positionReads = 0;
  for (const unit of army) {
    const x = unit.x;
    Object.defineProperty(unit, "x", { get() { positionReads++; return x; }, configurable: true });
  }
  const originalGroups = game.groups, originalIds = game.groups!.map(current => current.ids);
  const h = hooks(game, { visible: () => { throw new Error("No geometry is due"); }, allowed: () => { throw new Error("No geometry is due"); } });
  for (let frame = 1; frame < 90; frame++) { game.elapsed = frame / 30; updateArmyGroups(game, h.values); }
  assert.equal(positionReads, 0, "idle steps must not build destination reservations");
  assert.equal(h.calls.length, 0); assert.equal(game.groups, originalGroups);
  assert.ok(game.groups!.every((current, index) => current.ids === originalIds[index]), "unchanged membership does not allocate new arrays every step");
  army[0].hp = 0; updateArmyGroups(game, h.values);
  assert.equal(groupForUnit(game, army[0].id), undefined); assert.equal(game.groups!.length, 23);
});

test("defense skips unused city danger and same-country retreat groups share only current-step perception", () => {
  const game = fixture(), army = Array.from({ length: 4 }, (_, index) => soldier(game, "germany", 40.25, 34.25 + index * 4));
  const ids = army.map(unit => group(game, [unit]));
  const enemies = Array.from({ length: 40 }, (_, index) => soldier(game, "poland", 52.25 + index % 10, 28.25 + Math.floor(index / 10) * 7));
  game.cities = Array.from({ length: 20 }, (_, index) => ({ ...game.cities[0], id: `city-${index}`, x: 24.25 + index % 5 * 5, y: 24.25 + Math.floor(index / 5) * 12 }));
  let visibleCalls = 0, coordinateReads = 0;
  for (const city of game.cities) {
    const x = city.x;
    Object.defineProperty(city, "x", { get() { coordinateReads++; return x; }, configurable: true });
  }
  const h = hooks(game, { visible: () => { visibleCalls++; return true; } });
  for (const id of ids) orderArmyGroup(game, "germany", id, "defend", line);
  updateArmyGroups(game, h.values);
  assert.equal(visibleCalls, enemies.length); assert.equal(coordinateReads, 0, "a drawn defense line never uses a safe rear city");
  for (const id of ids) orderArmyGroup(game, "germany", id, "retreat");
  game.elapsed = .1; visibleCalls = 0; coordinateReads = 0;
  updateArmyGroups(game, h.values);
  assert.equal(visibleCalls, enemies.length, "visibility is shared only within this update");
  assert.ok(coordinateReads <= game.cities.length * enemies.length + game.cities.length * ids.length + ids.length * 2,
    `one threat calculation per city/enemy pair, including all four groups: ${coordinateReads}`);
  const previous = coordinateReads;
  game.elapsed += GROUP_UPDATE_INTERVAL; updateArmyGroups(game, h.values);
  assert.equal(visibleCalls, enemies.length * 2); assert.ok(coordinateReads > previous, "later decisions reread cities and foes instead of using stale fog data");
});

test("shared planner exhaustion defers group geometry and obeys the remaining global path budget", () => {
  const game = fixture(), army = Array.from({ length: 4 }, (_, index) => soldier(game, "germany", 40.25, 32.25 + index * 4)), id = group(game, army);
  soldier(game, "poland", 60.25, 40.25);
  orderArmyGroup(game, "germany", id, "defend", line);
  let remaining = 0, visibleCalls = 0;
  const h = hooks(game, { remainingPlans: () => remaining, visible: () => { visibleCalls++; return true; },
    move: () => { remaining--; return true; } });
  updateArmyGroups(game, h.values); assert.equal(visibleCalls, 0);
  assert.ok(army.every(unit => unit.nextOrder === 0));
  remaining = 2; game.elapsed = .1; updateArmyGroups(game, h.values);
  assert.equal(remaining, 0); assert.equal(army.filter(unit => unit.nextOrder > 0).length, 2);
  assert.equal(visibleCalls, 1);
  remaining = 4; game.elapsed = .2; updateArmyGroups(game, h.values);
  assert.equal(remaining, 2); assert.ok(army.every(unit => unit.nextOrder > 0));
});

test("a moved line reaching a soldier stops its obsolete destination instead of marching away", () => {
  const game = fixture(), unit = soldier(game), id = group(game, [unit]);
  orderArmyGroup(game, "germany", id, "defend", [{ x: 47.25, y: 40.25 }]);
  const h = hooks(game); updateArmyGroups(game, h.values);
  assert.equal(unit.order.mode, "move"); assert.equal(h.calls.length, 1);
  game.groups![0].line = [{ x: unit.x + .5, y: unit.y }];
  game.elapsed = GROUP_UPDATE_INTERVAL; updateArmyGroups(game, h.values);
  assert.equal(unit.order.mode, "hold"); assert.equal(unit.path.length, 0);
  assert.equal(h.calls.length, 1, "holding a reached slot consumes no path search");
});

test("an advancing soldier already at its safe rear cancels its old march and remains defensive after supply loss", () => {
  const game = fixture(), unit = soldier(game, "germany", 30.25, 40.25), id = group(game, [unit]);
  let supplied = true;
  orderArmyGroup(game, "germany", id, "advance", [{ x: 47.25, y: 40.25 }]);
  const h = hooks(game, { supplied: () => supplied }); updateArmyGroups(game, h.values);
  assert.equal(unit.order.mode, "move"); assert.equal(unit.stance, "attack");
  supplied = false; game.elapsed = GROUP_UPDATE_INTERVAL; updateArmyGroups(game, h.values);
  assert.equal(unit.order.mode, "hold"); assert.equal(unit.stance, "defend"); assert.equal(unit.path.length, 0);
  assert.equal(h.calls.length, 1);
});

test("new maneuver orders clear manual entrenchment intent while hold can preserve it", () => {
  const game = fixture(), unit = soldier(game), id = group(game, [unit]);
  unit.entrenching = true; unit.groupPaused = true;
  orderArmyGroup(game, "germany", id, "hold");
  assert.equal(unit.entrenching, true); assert.equal(unit.groupPaused, false);
  for (const order of ["defend", "advance", "retreat", "reserve"] as const) {
    unit.entrenching = true; unit.groupPaused = true;
    orderArmyGroup(game, "germany", id, order, line);
    assert.equal(unit.entrenching, false); assert.equal(unit.groupPaused, false);
  }
});

test("the four-path budget is global, counts failures and fairly drains larger groups", () => {
  const game = fixture(), army = Array.from({ length: 16 }, (_, index) => soldier(game, "germany", 39.25, 25.25 + index));
  const first = group(game, army.slice(0, 8)), second = group(game, army.slice(8), "Other");
  for (const id of [first, second]) orderArmyGroup(game, "germany", id, "defend", line);
  const attempted: number[] = [];
  const h = hooks(game, { move: unit => { attempted.push(unit.id); return false; } });
  updateArmyGroups(game, h.values); updateArmyGroups(game, h.values); assert.equal(attempted.length, GROUP_PATH_BUDGET);
  game.elapsed = .1; updateArmyGroups(game, h.values); assert.ok(attempted.slice(4).every(id => id >= army[8].id));
  for (const time of [.2, .3]) { game.elapsed = time; updateArmyGroups(game, h.values); }
  assert.equal(attempted.length, 16); assert.equal(new Set(attempted).size, 16);
});

test("automatic defense reuses shared front and connectivity indexes instead of scanning the atlas per group", () => {
  const game = fixture(), army = Array.from({ length: 4 }, (_, index) => soldier(game, "germany", 42.25, 30.25 + index * 6));
  soldier(game, "poland", 56.25, 40.25); group(game, army);
  let reads = 0;
  game.territory = new Proxy(game.territory, { get(target, key) {
    if (typeof key === "string" && /^\d+$/.test(key)) reads++;
    return Reflect.get(target, key, target);
  } });
  worldFrontSections(game); worldGroundConnections(game, new Set([own, foe])); reads = 0;
  const h = hooks(game); updateArmyGroups(game, h.values);
  assert.equal(h.calls.length, 4); assert.ok(reads < 500, `cached front decisions read only final legal positions: ${reads}`);
  assert.ok(h.calls.every(call => ownerAt(game.territory, call.point) === own));
});

test("deep inland automatic groups reach the actual distant front and divide its sectors", () => {
  const game = fixture(), army = Array.from({ length: 12 }, (_, index) => soldier(game, "germany", 25.25, 40.25 + index % 4 * .1));
  for (let index = 0; index < 3; index++) group(game, army.slice(index * 4, index * 4 + 4), `Sector ${index}`);
  const h = hooks(game);
  for (let frame = 0; frame < 3; frame++) { game.elapsed = frame / 10; updateArmyGroups(game, h.values); }
  assert.equal(h.calls.length, 12); assert.equal(new Set(h.calls.map(call => worldCell(call.point))).size, 12);
  assert.ok(h.calls.every(call => call.point.x === 49.25), "all targets are on the distant actual friendly side, not near the inland army or city");
  assert.ok(Math.max(...h.calls.map(call => call.point.y)) - Math.min(...h.calls.map(call => call.point.y)) >= 16,
    "different groups cover separate sections instead of converging on one point");
  const before = h.calls.length;
  game.elapsed = 2.9; updateArmyGroups(game, h.values); assert.equal(h.calls.length, before);
  game.elapsed = 3.3; updateArmyGroups(game, h.values); assert.equal(h.calls.length, before, "unchanged distant routes survive the next decision without oscillation");
});

test("automatic front assignment rejects nearer fronts across sea and neutral barriers", () => {
  const game = fixture();
  for (let y = 48 / CELL; y < 52 / CELL; y++) for (let x = 20 / CELL; x < 100 / CELL; x++) game.territory[y * COLS + x] = 0;
  for (let y = 52 / CELL; y < 80 / CELL; y++) for (let x = 20 / CELL; x < 80 / CELL; x++) game.territory[y * COLS + x] = x < 30 / CELL ? own : foe;
  const unit = soldier(game, "germany", 25.25, 45.25); group(game, [unit]);
  const h = hooks(game); updateArmyGroups(game, h.values);
  assert.equal(h.calls.length, 1); assert.equal(h.calls[0].point.x, 49.25); assert.ok(h.calls[0].point.y < 48);
  const blocked = fixture();
  for (let y = 20 / CELL; y < 80 / CELL; y++) for (let x = 35 / CELL; x < 40 / CELL; x++) blocked.territory[y * COLS + x] = neutral;
  const stranded = soldier(blocked, "germany", 25.25, 40.25); group(blocked, [stranded]);
  const denied = hooks(blocked); updateArmyGroups(blocked, denied.values);
  assert.equal(denied.calls.length, 0, "a peaceful third country cannot be used to reach a hostile front");
});

test("automatic front slots keep support behind the line, preserve manual suspension and retreat on supply loss", () => {
  const game = fixture(), army = (["light", "heavy", "artillery", "aircraft"] as const).map(kind => soldier(game, "germany", 25.25, 40.25, kind));
  const id = group(game, army), h = hooks(game); updateArmyGroups(game, h.values);
  assert.equal(h.calls.find(call => call.id === army[0].id)!.point.x, 49.25);
  assert.equal(h.calls.find(call => call.id === army[2].id)!.point.x, 46.25);
  assert.equal(h.calls.find(call => call.id === army[3].id)!.point.x, 48.25);
  pauseArmyGroupUnits(game, [army[0].id]);
  army[0].order = { mode: "move", point: { x: 22.25, y: 30.25 } }; army[0].path = [{ x: 22.25, y: 30.25 }];
  const manual = structuredClone(army[0]); game.elapsed = GROUP_UPDATE_INTERVAL; updateArmyGroups(game, h.values);
  assert.deepEqual(army[0], manual);
  orderArmyGroup(game, "germany", id, "advance"); game.elapsed += .1;
  const retreat = hooks(game, { supplied: () => false }); updateArmyGroups(game, retreat.values);
  assert.ok(retreat.calls.every(call => call.point.x < 32)); assert.ok(army.every(unit => unit.stance === "defend"));
});

test("front movement refreshes automatic goals after the deadline and resumes identically without an index cache", () => {
  const game = fixture(), army = [soldier(game, "germany", 25.25, 35.25), soldier(game, "germany", 25.25, 45.25)];
  group(game, army); updateArmyGroups(game, hooks(game).values);
  const changed: number[] = [];
  for (let y = 20 / CELL; y < 80 / CELL; y++) for (let x = 50 / CELL; x < 54 / CELL; x++) {
    const cell = y * COLS + x; game.territory[cell] = own; changed.push(cell);
  }
  game.revision++; updateWorldFrontCells(game, changed);
  const restored = structuredClone(game), first = hooks(game), second = hooks(restored);
  game.elapsed = restored.elapsed = 1; updateArmyGroups(game, first.values); updateArmyGroups(restored, second.values);
  assert.equal(first.calls.length, 0);
  game.elapsed = restored.elapsed = GROUP_UPDATE_INTERVAL; updateArmyGroups(game, first.values); updateArmyGroups(restored, second.values);
  assert.equal(first.calls.length, 2); assert.ok(first.calls.every(call => call.point.x === 53.25));
  assert.deepEqual(first.calls, second.calls); assert.deepEqual(restored, game);
});

test("hidden enemies cannot reveal their positions by displacing reserved automatic front slots", () => {
  const game = fixture(), unit = soldier(game, "germany", 25.25, 40.25), hidden = soldier(game, "poland", 70.25, 40.25);
  group(game, [unit]); const second = structuredClone(game);
  const a = hooks(game, { visible: () => false }); updateArmyGroups(game, a.values);
  assert.equal(a.calls.length, 1);
  Object.assign(second.units.find(unit => unit.id === hidden.id)!, a.calls[0].point);
  const b = hooks(second, { visible: () => false }); updateArmyGroups(second, b.values);
  assert.deepEqual(b.calls, a.calls);
});

test("hidden enemy positions do not alter orders and forbidden territory is never selected", () => {
  const first = fixture(), army = [soldier(first, "germany", 42.25, 36.25), soldier(first, "germany", 42.25, 44.25)];
  const hidden = soldier(first, "poland", 44.25, 40.25); group(first, army);
  const second = structuredClone(first); second.units.find(unit => unit.id === hidden.id)!.x = 75.25;
  const a = hooks(first, { visible: () => false }), b = hooks(second, { visible: () => false });
  updateArmyGroups(first, a.values); updateArmyGroups(second, b.values); assert.deepEqual(a.calls, b.calls);
  const blocked = fixture(), unit = soldier(blocked), id = group(blocked, [unit]);
  orderArmyGroup(blocked, "germany", id, "advance", line);
  const denied = hooks(blocked, { allowed: () => new Set() }); updateArmyGroups(blocked, denied.values);
  assert.equal(denied.calls.length, 0);
});

test("unsupplied advances regroup on friendly ground and treaties suppress hostile targeting", () => {
  const game = fixture(), unit = soldier(game, "germany", 42.25), id = group(game, [unit]);
  soldier(game, "poland", 55.25, 40.25); orderArmyGroup(game, "germany", id, "advance", [{ x: 49.25, y: 40.25 }]);
  const h = hooks(game, { supplied: () => false }); updateArmyGroups(game, h.values);
  assert.equal(h.calls.length, 1); assert.ok(h.calls[0].point.x < 32); assert.equal(unit.stance, "defend");
  const treaty = fixture(), defender = soldier(treaty, "germany", 42.25), held = group(treaty, [defender]);
  treaty.treaties = [{ kind: "ceasefire", a: "germany", b: "poland", at: 0, until: 60 }];
  orderArmyGroup(treaty, "germany", held, "defend", line);
  const t = hooks(treaty, { visible: () => { throw new Error("ceasefire armies are not hostile targets"); } });
  updateArmyGroups(treaty, t.values); assert.equal(t.calls.length, 1);
});

test("dead or foreign members and empty groups are cleaned without removing surviving units", () => {
  const game = fixture(), army = [soldier(game), soldier(game, "germany", 41.25), soldier(game, "germany", 42.25)];
  const first = group(game, army.slice(0, 2)); group(game, [army[2]], "Lost");
  army[0].hp = 0; army[2].country = "poland";
  updateArmyGroups(game, hooks(game).values);
  assert.equal(game.groups!.length, 1); assert.equal(game.groups![0].id, first); assert.deepEqual(game.groups![0].ids, [army[1].id]);
  assert.equal(game.units.length, 3); assert.equal(groupForUnit(game, army[2].id), undefined);
});

test("group lines, roles, manual flags and deadlines reproduce the same decisions after restore", () => {
  const game = fixture(), army = [soldier(game, "germany", 40.25, 32.25), soldier(game, "germany", 40.25, 48.25)], id = group(game, army);
  orderArmyGroup(game, "germany", id, "defend", line); updateArmyGroups(game, hooks(game).values);
  pauseArmyGroupUnits(game, [army[1].id]);
  const restored = structuredClone(game);
  const a = hooks(game), b = hooks(restored);
  for (const time of [1, 3, 6, 9]) {
    game.elapsed = restored.elapsed = time;
    updateArmyGroups(game, a.values); updateArmyGroups(restored, b.values);
  }
  assert.deepEqual(restored, game); assert.deepEqual(a.calls, b.calls);
});


test("all national stance units and automatic groups cover opposite fronts before adding nearby ranks", () => {
  for (const sameEnemy of [true, false]) {
    const game = fixture();
    for (let y = 20 / CELL; y < 80 / CELL; y++) for (let x = 20 / CELL; x < 100 / CELL; x++) {
      game.territory[y * COLS + x] = x < 30 / CELL ? sameEnemy ? foe : neutral : x < 60 / CELL ? own : foe;
    }
    if (!sameEnemy) game.wars.push({ a: "germany", b: "france", at: 0 });
    const army = Array.from({ length: 10 }, (_, index) => soldier(game, "germany", 57.25, 40.25 + index * .1));
    group(game, army.slice(0, 3));
    group(game, army.slice(3, 6), "Second");
    army[6].stance = "attack";
    army[7].stance = "defend";
    army[8].stance = "manual";
    const held = group(game, [army[9]], "Held"); orderArmyGroup(game, "germany", held, "hold");
    const allowed = new Set([own, foe, ...(sameEnemy ? [] : [neutral])]);
    const slots = automaticWorldFrontSlots(game, "germany", allowed);
    assert.equal(slots.size, 8, "ordinary stances share coverage with active groups; held/manual formations stay untouched");
    const west = [...slots.values()].filter(slot => slot.point.x < 40), east = [...slots.values()].filter(slot => slot.point.x > 50);
    assert.ok(west.length >= 3 && east.length >= 3, `both opposite borders receive a fair screen: ${west.length}/${east.length}`);
    assert.ok(west.every(slot => slot.facing.x < 0) && east.every(slot => slot.facing.x > 0), "each front advances outward in its own direction");
    assert.deepEqual(automaticWorldFrontSlots(structuredClone(game), "germany", allowed), slots);
  }
});

test("two sparse units cover separate short and long reachable fronts even beside the longer front", () => {
  const game = fixture();
  // A small separate western enemy enclave and a much longer eastern border.
  for (let y = 38 / CELL; y < 42 / CELL; y++) for (let x = 20 / CELL; x < 22 / CELL; x++) game.territory[y * COLS + x] = foe;
  soldier(game, "germany", 48.25, 40.25); soldier(game, "germany", 48.25, 41.25);
  const slots = [...automaticWorldFrontSlots(game, "germany", new Set([own, foe])).values()];
  assert.equal(slots.length, 2);
  assert.ok(slots.some(slot => slot.point.x < 24), "one army covers the tiny opposite front instead of filling the closest long border");
  assert.ok(slots.some(slot => slot.point.x > 48));
});

test("sparse defense spans the full length of a border instead of the nearest sector", () => {
  const game = fixture(); soldier(game, "germany", 45.25, 40.25); soldier(game, "germany", 45.25, 41.25);
  soldier(game, "germany", 45.25, 42.25);
  const slots = [...automaticWorldFrontSlots(game, "germany", new Set([own, foe])).values()];
  assert.equal(slots.length, 3);
  assert.ok(Math.max(...slots.map(slot => slot.point.y)) - Math.min(...slots.map(slot => slot.point.y)) > 40);
});

test("six hundred ordinary stance armies receive distinct border or rear-rank cells and retain issued assignments", () => {
  const game = fixture();
  const army = Array.from({ length: 600 }, () => soldier(game, "germany", 35.25, 40.25));
  const allowed = new Set([own, foe]);
  const slots = automaticWorldFrontSlots(game, "germany", allowed);
  assert.equal(slots.size, 600);
  assert.equal(new Set([...slots.values()].map(slot => worldCell(slot.point))).size, 600,
    "excess ranks must not all stack at the same border target");
  for (const unit of army.slice(0, 4)) {
    const slot = slots.get(unit.id)!;
    unit.order = { mode: "move", point: { x: slot.point.x - slot.facing.x * .75, y: slot.point.y - slot.facing.y * .75 } };
  }
  const next = automaticWorldFrontSlots(game, "germany", allowed);
  for (const unit of army.slice(0, 4)) assert.deepEqual(next.get(unit.id), slots.get(unit.id),
    "the next bounded planning batch must not steal an already-issued slot");
});
