import assert from "node:assert/strict";
import test from "node:test";
import { units } from "../config";
import type { Kind, Point } from "../config";
import { createWorldWarScorer, runWorldAI, worldWarDesirability } from "./ai";
import type { WorldAIContext } from "./ai";
import { CELL, countries, countryIndexById, initialOwners, ownerAt, worldCell, worldLineClear, worldPath } from "./geography";
import type { WorldCity, WorldGame, WorldUnit } from "./types";
import { invalidateWorldVisibility, worldUnitVisible } from "./visibility";
import { createWorldGame, stepWorld, WORLD_STEP } from "./engine";
import { createArmyGroup, orderArmyGroup } from "./army-groups";

const germany = countryIndexById.get("germany")!, poland = countryIndexById.get("poland")!;
const original: WorldGame = { version: 1, id: "world-ai-test", player: "france", elapsed: 0, nextId: 1000, seed: 19360101,
  month: 0, nextAi: 0, territory: initialOwners.slice(), revision: 0, cities: [], units: [], wars: [], justifications: [],
  events: [], nextEvent: 1, result: null, countries: Object.fromEntries(countries.map(country => [country.id, {
    id: country.id, money: 0, shortage: 0, artillery: 0, aircraft: 0, losses: 0,
  }])) };
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
function city(id: string, country: string, x: number, y: number): WorldCity {
  return { id, name: id, owner: country, home: country, x, y, capturing: null, progress: 0, production: 0, terrain: "plains", port: false };
}
function soldier(id: number, x: number, y: number, country = "germany", kind: Kind = "light"): WorldUnit {
  return { id, country, x, y, kind, hp: units[kind].hp, cooldown: 0, stance: "defend", order: { mode: "hold" },
    path: [], waypoint: 0, nextOrder: 0, replan: 0, pocketed: false, morale: 100 };
}
function fixture(): WorldGame {
  const game = structuredClone(original);
  // A small tactical theater on genuine European land. Preserve every sea
  // cell so the real pathfinder's registered coastline remains trustworthy.
  game.territory = initialOwners.map(owner => owner ? germany : 0);
  game.units = [];
  game.cities = [city("germany-0", "germany", 286.25, 74.25), city("germany-rear", "germany", 283.25, 75.25),
    city("poland-a", "poland", 294.25, 73.25), city("poland-b", "poland", 294.25, 79.25), city("poland-c", "poland", 296.25, 76.25)];
  for (const target of game.cities.filter(item => item.owner === "poland")) for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
    const cell = worldCell({ x: target.x + dx * CELL, y: target.y + dy * CELL });
    if (game.territory[cell]) game.territory[cell] = poland;
  }
  game.wars = [{ a: "germany", b: "poland", at: 0 }]; game.nextAi = 0;
  return game;
}
function context(game: WorldGame, overrides: Partial<WorldAIContext> = {}) {
  const attempts: { id: number; point: Point; at: number; moved: boolean }[] = [];
  const api: WorldAIContext = {
    allowed: country => new Set([countryIndexById.get(country)!, ...game.wars.flatMap(war => war.a === country ? [countryIndexById.get(war.b)!]
      : war.b === country ? [countryIndexById.get(war.a)!] : [])]),
    supplied: unit => ownerAt(game.territory, unit) === countryIndexById.get(unit.country),
    visible: () => true, managed: () => false,
    move(unit, point) {
      const path = unit.kind === "aircraft" ? [{ ...point }] : worldPath(unit, point, game.territory, api.allowed(unit.country), 24000);
      attempts.push({ id: unit.id, point: { ...point }, at: game.elapsed, moved: !!path.length });
      if (!path.length) return false;
      unit.path = path; unit.waypoint = 0; unit.order = { mode: "move", point: { ...point } };
      return true;
    }, ...overrides,
  };
  return { api, attempts };
}
function cycle(game: WorldGame, api: WorldAIContext, seconds = 4.1) {
  for (let count = 0; count < Math.round(seconds * 10); count++) {
    game.elapsed += .1; runWorldAI(game, api);
  }
}

test("AI and human automatic stances preserve every explicit naval phase", () => {
  for (const human of [false, true]) {
    const game = fixture(); if (human) game.player = "germany";
    const naval = (["city", "coast", "sea", "land", "afloat"] as const).map((phase, index) => {
      const unit = soldier(index + 1, 288.25, 72.25 + index);
      unit.transport = { phase, cityId: "germany-0", coast: { x: 286.25, y: 70.25 }, berth: { x: 286.25, y: 69.75 }, target: { x: 285.25, y: 68.25 } };
      unit.order = { mode: "move", point: { ...unit.transport.target } }; unit.path = [{ ...unit.transport.berth }];
      unit.stance = "attack"; return unit;
    });
    const control = soldier(101, 288.25, 77.25); control.stance = "attack";
    game.units = [...naval, control]; const before = structuredClone(naval), { api, attempts } = context(game);
    cycle(game, api);
    assert.ok(attempts.some(attempt => attempt.id === control.id), "ordinary armies must still receive automatic orders");
    assert.equal(attempts.some(attempt => naval.some(unit => unit.id === attempt.id)), false);
    assert.deepEqual(naval, before, "planning must preserve the route, phase and order timer throughout the voyage");
  }
});

test("world AI uses real legal routes, holds a capital reserve and spreads infantry over weak city objectives", () => {
  const game = fixture();
  game.units = Array.from({ length: 10 }, (_, index) => soldier(index + 1, 288.25 + index % 3, 72.25 + Math.floor(index / 3) * 2));
  const { api, attempts } = context(game), capital = game.cities[0];
  cycle(game, api);
  assert.ok(attempts.length >= 8); assert.ok(attempts.every(item => item.moved));
  const goals = game.units.flatMap(unit => unit.order.mode === "move" ? [unit.order.point] : []);
  assert.ok(goals.some(point => distance(point, capital) < 1.5), "a reserve remains around the capital");
  assert.ok(game.cities.filter(item => item.owner === "poland").filter(target => goals.some(point => distance(point, target) < 1.5)).length >= 2,
    "several real weak objectives receive troops rather than every army stacking at one city");
  for (const unit of game.units) {
    let previous: Point = unit;
    for (const point of unit.path) { assert.ok(worldLineClear(previous, point, game.territory, api.allowed(unit.country))); previous = point; }
    assert.equal(unit.hp, units.light.hp);
  }
});

test("capital threats get nearby defenders without recalling every remote offensive formation", () => {
  const game = fixture(), capital = game.cities[0];
  game.units = [soldier(1, 285.25, 74.25), soldier(2, 287.25, 74.25), soldier(3, 288.25, 74.25),
    ...Array.from({ length: 5 }, (_, index) => soldier(index + 4, 293.25, 78.25 + index * .3)),
    soldier(40, capital.x + 1, capital.y, "poland")];
  const { api } = context(game); cycle(game, api);
  const nearDefenders = game.units.slice(0, 3).filter(unit => unit.order.mode === "move" && distance(unit.order.point, capital) < 2.5);
  assert.ok(nearDefenders.length >= 2);
  assert.ok(game.units.slice(3, 8).some(unit => unit.order.mode === "move" && distance(unit.order.point, game.cities[3]) < 2));
});

test("damaged, demoralized and disconnected infantry retreat toward safe supplied land", () => {
  for (const reason of ["damage", "morale", "supply"] as const) {
    const game = fixture(), unit = soldier(1, 290.25, 75.25);
    if (reason === "damage") unit.hp = 8;
    if (reason === "morale") unit.morale = 15;
    game.units = [unit, soldier(40, 292.25, 75.25, "poland", "heavy")];
    const { api, attempts } = context(game, { supplied: candidate => reason !== "supply" || candidate.x < 289 });
    cycle(game, api);
    const move = attempts.find(item => item.id === unit.id)!;
    assert.ok(move?.moved, reason);
    assert.ok(distance(move.point, game.units[1]) > distance(unit, game.units[1]), reason);
    assert.ok(api.supplied({ ...unit, ...move.point }), reason);
    assert.equal(unit.hp, reason === "damage" ? 8 : units.light.hp, "planning never heals or grants stats");
  }
});

test("rear artillery stays on friendly land and aircraft support visible ground contacts", () => {
  const game = fixture(), battery = soldier(1, 285.25, 74.25, "germany", "artillery"), plane = soldier(2, 285.25, 75.25, "germany", "aircraft");
  const enemy = soldier(40, 293.25, 74.25, "poland"); game.units = [battery, plane, enemy];
  const { api, attempts } = context(game); cycle(game, api);
  const artillery = attempts.find(item => item.id === battery.id)!, air = attempts.find(item => item.id === plane.id)!;
  assert.ok(artillery?.moved); assert.equal(ownerAt(game.territory, artillery.point), germany);
  assert.ok(distance(artillery.point, enemy) >= 8, "a fragile battery seeks a rear firing position");
  assert.ok(air?.moved); assert.ok(distance(air.point, enemy) <= units.aircraft.range);
});

test("hidden enemies never attract aircraft or artillery and cannot trigger an infantry retreat", () => {
  const first = fixture(), second = structuredClone(first);
  first.units = [soldier(1, 290.25, 75.25), soldier(2, 285.25, 75.25, "germany", "aircraft"), soldier(3, 285.25, 74.25, "germany", "artillery")];
  second.units = structuredClone(first.units);
  second.units.push(...Array.from({ length: 12 }, (_, index) => soldier(index + 40, 290.25 + index * .05, 75.25, "poland", "heavy")));
  const a = context(first), b = context(second, { visible: () => false });
  cycle(first, a.api); cycle(second, b.api);
  assert.deepEqual(second.units.slice(0, 3), first.units);
  assert.ok(!b.attempts.some(item => item.id === 2 || item.id === 3));
});

test("manual commands, managed army groups and the defensive guest remain under human control", () => {
  const game = fixture(); game.humanCountries = ["france", "germany"];
  const manual = soldier(1, 286.25, 74.25), grouped = soldier(2, 287.25, 74.25), defended = soldier(3, 288.25, 74.25);
  manual.stance = "manual"; game.units = [manual, grouped, defended];
  const before = structuredClone(game.units), { api, attempts } = context(game, { managed: unit => unit.id === grouped.id });
  cycle(game, api);
  assert.deepEqual(manual, before[0]); assert.deepEqual(grouped, before[1]);
  assert.ok(attempts.some(item => item.id === defended.id && item.moved && ownerAt(game.territory, item.point) === germany),
    "the guest defensive stance deploys to friendly front ground instead of remaining idle");
  defended.stance = "attack"; defended.nextOrder = game.elapsed; cycle(game, api);
  assert.ok(attempts.some(item => item.id === defended.id && item.moved));
  assert.deepEqual(manual, before[0]); assert.deepEqual(grouped, before[1]);
});

test("a defensive human soldier does not abandon its sector for a distant invader on national land", () => {
  const game = fixture(); game.humanCountries = ["france", "germany"];
  const defender = soldier(1, 286.25, 74.25), invader = soldier(40, 310.25, 75.25, "poland");
  game.units = [defender, invader];
  assert.equal(ownerAt(game.territory, invader), germany);
  const { api, attempts } = context(game); cycle(game, api);
  const orders = attempts.filter(item => item.id === defender.id);
  assert.ok(orders.length > 0, "the explicit defender moves to the reachable border");
  assert.ok(orders.every(item => ownerAt(game.territory, item.point) === germany && distance(item.point, invader) > 8),
    "public front deployment does not chase a distant invader across the country");
});

test("an arrived city capturer keeps its objective instead of abandoning unfinished progress", () => {
  const game = fixture(), target = game.cities[2], unit = soldier(1, target.x, target.y);
  target.capturing = "germany"; target.progress = 17;
  game.territory[worldCell(unit)] = germany;
  // The capturer is closest to our capital; normal reserve selection must not
  // recall it while its city capture is already nearly finished.
  game.units = [unit, soldier(2, 310.25, 75.25), soldier(3, 311.25, 75.25), soldier(4, 312.25, 75.25)];
  const { api, attempts } = context(game); cycle(game, api);
  assert.ok(!attempts.some(item => item.id === unit.id)); assert.equal(unit.order.mode, "hold");
  assert.equal(target.progress, 17, "AI does not advance the simulation's capture clock");
});

test("global path budget includes failed routes and pending soldiers get later turns", () => {
  const game = fixture();
  game.units = Array.from({ length: 12 }, (_, index) => soldier((index + 1) * 30 + 1, 290.25, 74.25 + index * .02));
  const attempts: { id: number; at: number }[] = [];
  const { api } = context(game, { move: unit => { attempts.push({ id: unit.id, at: game.elapsed }); return false; } });
  cycle(game, api, 10);
  const batches = new Map<number, number>(); for (const attempt of attempts) batches.set(attempt.at, (batches.get(attempt.at) ?? 0) + 1);
  assert.ok([...batches.values()].every(count => count <= 4));
  assert.equal(new Set(attempts.map(item => item.id)).size, game.units.length, "old pending requests are not starved by a failed first route");
});

test("difficulty changes planning frequency and a saved decision cycle resumes deterministically", () => {
  const intervals: number[] = [];
  for (const difficulty of ["easy", "normal", "hard"] as const) {
    const game = fixture(); game.options = { difficulty, fog: false }; game.units = [soldier(1, 290.25, 75.25)];
    const { api } = context(game); cycle(game, api, .1);
    intervals.push(game.units[0].nextOrder - game.elapsed);
    assert.equal(game.units[0].hp, units.light.hp);
    const restored = structuredClone(game), other = context(restored);
    cycle(game, api, 15); cycle(restored, other.api, 15);
    assert.deepEqual(restored, game);
  }
  assert.deepEqual(intervals, [12, 9, 6]);
});

test("world war ranking prefers feasible neighboring fronts and avoids overextension or a much stronger target", () => {
  const game = fixture(); game.wars = [];
  game.units = [soldier(1, 290.25, 75.25), soldier(2, 291.25, 75.25), soldier(3, 292.25, 75.25, "poland")];
  const baseline = worldWarDesirability(game, "germany", "poland", true);
  assert.ok(baseline > worldWarDesirability(game, "germany", "poland", false));
  game.wars = [{ a: "germany", b: "italy", at: 0 }];
  assert.ok(worldWarDesirability(game, "germany", "poland", true) < baseline);
  game.wars = []; game.units.push(...Array.from({ length: 10 }, (_, index) => soldier(index + 10, 293.25, 75.25, "poland", "heavy")));
  assert.ok(worldWarDesirability(game, "germany", "poland", true) < baseline);
  assert.equal(worldWarDesirability(game, "france", "poland", true), -Infinity);
  const score = createWorldWarScorer(game);
  for (const a of ["germany", "poland", "italy"]) for (const b of ["germany", "poland", "italy"]) {
    assert.equal(score(a, b, true), worldWarDesirability(game, a, b, true), "one monthly survey preserves exact individual scores");
  }
});

test("fogged war planning cannot count hidden foreign armies but reacts when they are actually revealed", () => {
  const game = fixture(); game.wars = []; game.options = { difficulty: "normal", fog: true };
  game.units = [soldier(1, 290.25, 75.25), soldier(2, 291.25, 75.25), soldier(40, 294.25, 73.25, "poland")];
  const baseline = worldWarDesirability(game, "germany", "poland", true);
  assert.ok(Number.isFinite(baseline));
  const hidden = Array.from({ length: 20 }, (_, index) => soldier(index + 50, 340.25, 110.25 + index * .1, "poland", "heavy"));
  game.units.push(...hidden);
  assert.ok(hidden.every(unit => !worldUnitVisible(game, "germany", unit)));
  assert.equal(worldWarDesirability(game, "germany", "poland", true), baseline);
  for (const unit of hidden) Object.assign(unit, { x: 293.25, y: 75.25 });
  invalidateWorldVisibility(game);
  assert.ok(hidden.every(unit => worldUnitVisible(game, "germany", unit)));
  assert.equal(worldWarDesirability(game, "germany", "poland", true), -Infinity, "hopeless visible odds veto a new war");
});

test("three fronts, a threatened capital and an unrelated overseas target veto new wars", () => {
  const game = fixture(); game.units = [soldier(1, 290.25, 75.25), soldier(40, 294.25, 73.25, "poland")];
  game.wars = [];
  assert.ok(Number.isFinite(worldWarDesirability(game, "germany", "poland", true)));
  assert.equal(worldWarDesirability(game, "germany", "poland", false), -Infinity);
  game.wars = ["france", "italy", "spain"].map(other => ({ a: "germany", b: other, at: 0 }));
  assert.equal(worldWarDesirability(game, "germany", "poland", true), -Infinity);
  game.wars = [{ a: "germany", b: "italy", at: 0 }]; game.cities[0].capturing = "italy"; game.cities[0].progress = 7;
  assert.equal(worldWarDesirability(game, "germany", "poland", true), -Infinity);
  game.cities[0].capturing = null; game.cities[0].progress = 0;
  assert.ok(Number.isFinite(worldWarDesirability(game, "germany", "poland", true)));
  Object.assign(game.units[1], { x: 290.25, y: 75.25 });
  assert.equal(worldWarDesirability(game, "germany", "poland", false), -Infinity, "an army's presence cannot replace a real land or nearby sea border");
});

test("foreign armies at peace cannot turn distant countries into war neighbors, with or without fog", () => {
  for (const fog of [false, true]) for (const access of [false, true]) {
    const game = fixture(); game.wars = []; game.options = { difficulty: "hard", fog };
    const intruder = soldier(100, 286.45, 74.25, "oman", "heavy");
    game.units = [...Array.from({ length: 30 }, (_, index) => soldier(index + 1, 286.25, 74.25, "germany", "heavy")), intruder];
    if (access) game.treaties = [{ kind: "access", a: "germany", b: "oman", at: 0 }];
    assert.equal(ownerAt(game.territory, intruder), germany);
    assert.equal(worldUnitVisible(game, "germany", intruder), true);
    const score = createWorldWarScorer(game);
    assert.equal(score("germany", "oman", false), -Infinity,
      `${access ? "permitted visitor" : "stranded foreign army"}, fog=${fog}, is not geographic adjacency`);
    assert.ok(Number.isFinite(score("germany", "oman", true)), "strength and visibility ranking still works for an eligible border");
    assert.deepEqual(game.wars, []);
  }
});

test("overwhelming forces, passing aircraft and embarked armies never bypass geographic war eligibility", () => {
  const game = fixture(); game.wars = [];
  game.units = Array.from({ length: 600 }, (_, index) => soldier(index + 1, 286.25, 74.25, "germany", "heavy"));
  const visitor = soldier(700, 286.25, 74.25, "oman"); game.units.push(visitor);
  for (const kind of ["light", "heavy", "artillery", "aircraft"] as const) {
    visitor.kind = kind;
    assert.equal(worldWarDesirability(game, "germany", "oman", false), -Infinity, `${kind} cannot create a border`);
  }
  visitor.kind = "light";
  visitor.transport = { phase: "afloat", cityId: "oman-0", coast: { x: 0.25, y: 0.75 },
    berth: { x: 0.25, y: 0.25 }, target: { x: 0.25, y: 0.25 } };
  visitor.x = .25; visitor.y = .25;
  assert.equal(worldWarDesirability(game, "germany", "oman", false), -Infinity, "a transport's position is not a national border");
});

test("normal and hard AI send a small detachment through a visible weak encirclement gap", () => {
  for (const difficulty of ["normal", "hard"] as const) {
    const game = fixture(); game.options = { difficulty, fog: false };
    const enemy = soldier(40, 290.25, 78.25, "poland"), gap = { x: 292.75, y: 78.25 };
    game.territory[worldCell(enemy)] = poland; game.territory[worldCell(gap)] = poland;
    game.units = [[289.25, 76.25], [289.25, 77.25], [289.25, 78.25], [289.25, 79.25], [289.25, 80.25],
      [291.25, 76.25], [292.25, 77.25], [291.25, 80.25]].map(([x, y], index) => soldier(index + 1, x, y));
    game.units.push(enemy);
    const territory = game.territory.slice(), { api, attempts } = context(game);
    cycle(game, api);
    const flank = attempts.filter(item => item.id !== enemy.id && distance(item.point, gap) < .4);
    assert.ok(flank.length >= 1 && flank.length <= 2, `${difficulty}: only a small detachment closes the weak gap`);
    assert.ok(flank.every(item => item.moved));
    assert.ok(attempts.some(item => item.id !== enemy.id && distance(item.point, game.cities[0]) < 1.5), "capital reserves remain");
    assert.deepEqual(game.territory, territory, "flank orders do not paint or instantly resolve a pocket");
    const hidden = fixture(); hidden.options = { difficulty, fog: true }; hidden.units = structuredClone(game.units);
    hidden.territory = territory.slice(); hidden.units.forEach(unit => { unit.nextOrder = 0; unit.order = { mode: "hold" }; unit.path = []; unit.waypoint = 0; });
    const unseen = context(hidden, { visible: () => false }); cycle(hidden, unseen.api);
    assert.ok(!unseen.attempts.some(item => item.id !== enemy.id && distance(item.point, gap) < .4), "unseen enemies cannot cause a flank plan");
  }
});

test("nonsemantic soldier IDs do not change which sectors receive orders", () => {
  const first = fixture(); first.units = Array.from({ length: 8 }, (_, index) => soldier(index + 1, 288.25 + index % 2, 72.25 + Math.floor(index / 2) * 2));
  const second = structuredClone(first); second.units.forEach((unit, index) => { unit.id = 100 - index; });
  const a = context(first), b = context(second); cycle(first, a.api); cycle(second, b.api);
  const destinations = (game: WorldGame) => game.units.map(unit => ({ x: unit.x, y: unit.y, order: unit.order })).sort((x, y) => x.y - y.y || x.x - y.x);
  assert.deepEqual(destinations(first), destinations(second));
});

test("peaceful 600-army planning does no pathfinding or per-unit vision and supply work", () => {
  const game = fixture(); game.wars = [];
  game.units = Array.from({ length: 600 }, (_, index) => soldier(index + 1, 286.25, 74.25));
  let queries = 0;
  const { api, attempts } = context(game, { visible: () => { queries++; return true; }, supplied: () => { queries++; return true; } });
  cycle(game, api); assert.equal(queries, 0); assert.equal(attempts.length, 0);
  assert.equal(game.units.length, 600);
});

test("wartime soldiers outside their decision window do not repeat army-group membership queries", () => {
  const game = fixture();
  game.units = Array.from({ length: 600 }, (_, index) => {
    const unit = soldier(index + 1, 286.25, 74.25); unit.nextOrder = 20; return unit;
  });
  let queries = 0;
  const { api, attempts } = context(game, { managed: () => { queries++; return false; } });
  cycle(game, api, 1);
  assert.equal(queries, 0, "time/phase filtering precedes potentially expensive group lookup");
  assert.equal(attempts.length, 0);
});

test("air-only decisions share exact enemy cluster counts without planning idle infantry", () => {
  const game = fixture(); game.elapsed = .1;
  const planes = Array.from({ length: 5 }, (_, index) => soldier(1 + index * 30, 286.25, 74.25 + index, "germany", "aircraft"));
  const waiting = Array.from({ length: 9 }, (_, index) => {
    const unit = soldier(2 + index, 289.25, 75.25 + index * .3); unit.nextOrder = 100; return unit;
  });
  const enemies = Array.from({ length: 60 }, (_, index) => {
    const unit = soldier(200 + index, 300.25 + index % 10 * 3, 80.25 + Math.floor(index / 10) * 3, "poland");
    unit.stance = "manual"; return unit;
  });
  // A genuinely dense, slightly farther target should beat a lone nearer dot.
  Object.assign(enemies[0], { x: 294.25, y: 74.25 });
  for (let index = 1; index <= 5; index++) Object.assign(enemies[index], { x: 297.25, y: 74.25 + index * .1 });
  game.units = [...planes, ...waiting, ...enemies];
  let managed = 0, supplied = 0, distances = 0;
  const { api, attempts } = context(game, {
    managed: () => { managed++; return false; }, supplied: () => { supplied++; return true; },
  });
  const hypot = Math.hypot;
  Math.hypot = (...values: number[]) => { distances++; return hypot(...values); };
  try { runWorldAI(game, api); } finally { Math.hypot = hypot; }
  assert.equal(managed, planes.length, "idle infantry is not assigned reserves or queried for group membership");
  assert.equal(supplied, 0, "an air decision does not run infantry flank/supply surveys");
  assert.equal(attempts.length, 4, "the existing shared path cap remains intact");
  assert.ok(distances < 1800, `local clustering is shared instead of repeated all-pairs scans (${distances})`);
  const compare = (a: WorldUnit, b: WorldUnit) => a.y - b.y || a.x - b.x || a.kind.localeCompare(b.kind) || a.id - b.id;
  for (const attempt of attempts) {
    const plane = planes.find(unit => unit.id === attempt.id)!;
    const targets = enemies.map(enemy => ({ enemy, score: distance(plane, enemy) - enemies.filter(other => distance(enemy, other) <= 2).length * 2 }))
      .sort((a, b) => a.score - b.score || compare(a.enemy, b.enemy));
    const target = targets[0].enemy, phase = [...planes].sort(compare).findIndex(unit => unit.id === plane.id);
    assert.deepEqual(attempt.point, { x: target.x + Math.cos(phase) * 1.5, y: target.y + Math.sin(phase) * 1.5 },
      "spatial counting must retain the exact selected cluster and sortie point");
  }
});

test("exhausted shared army-group budget skips AI surveys and a partial budget permits only its remaining plans", () => {
  const game = fixture(); game.elapsed = .1;
  game.units = Array.from({ length: 6 }, (_, index) => soldier(index * 30 + 1, 288.25 + index * .2, 75.25));
  let remaining = 0, queries = 0, moves = 0;
  const before = structuredClone(game);
  const { api } = context(game, {
    remainingPlans: () => remaining,
    managed: () => { queries++; return false; },
    move: () => { moves++; remaining--; return true; },
  });
  runWorldAI(game, api); assert.deepEqual(game, before); assert.equal(queries, 0); assert.equal(moves, 0);
  remaining = 2; runWorldAI(game, api);
  assert.equal(moves, 2); assert.equal(remaining, 0);
});

test("failed group routes cannot starve the same normal AI slice and share exactly four planning slots", () => {
  const game = createWorldGame("france", "planner-fairness", undefined, { difficulty: "normal", fog: false });
  const paris = game.cities.find(city => city.id === "france-0")!, island = game.cities.find(city => city.id === "france-8")!;
  const berlin = game.cities.find(city => city.id === "germany-0")!, warsaw = game.cities.find(city => city.id === "poland-0")!;
  const grouped = Array.from({ length: 4 }, (_, index) => soldier(101 + index, paris.x, paris.y + index * .2, "france"));
  const plane = soldier(1, berlin.x, berlin.y, "germany", "aircraft"), enemy = soldier(200, warsaw.x, warsaw.y, "poland");
  enemy.stance = "manual"; enemy.cooldown = 100;
  game.units = [...grouped, plane, enemy]; game.nextId = 201;
  game.wars = [{ a: "germany", b: "poland", at: 0 }];
  const id = createArmyGroup(game, "france", grouped.map(unit => unit.id), "Unreachable island", "#60a5fa")!;
  assert.ok(id); assert.equal(orderArmyGroup(game, "france", id, "defend", [island]), true);
  // The four real land routes cannot cross the sea to Corsica. Their retries
  // and normal AI unit 1 both return at 3.1s, so permanent group-first ordering
  // repeatedly consumes this exact AI slice's entire budget.
  stepWorld(game, WORLD_STEP);
  assert.equal(grouped.filter(unit => unit.nextOrder > game.elapsed).length, 4);
  assert.ok(grouped.every(unit => unit.order.mode === "hold" && !unit.path.length));
  assert.equal(plane.order.mode, "hold");
  game.elapsed = 3; stepWorld(game, WORLD_STEP);
  assert.equal(plane.order.mode, "move", "AI gets the next priority block despite four due failed routes");
  assert.ok(plane.path.length > 0);
  assert.equal(grouped.filter(unit => unit.nextOrder > game.elapsed + .01).length, 3,
    "one real air plan leaves exactly three attempts for grouped infantry");
  assert.equal(grouped.filter(unit => unit.nextOrder <= game.elapsed + .01).length, 1);
});

function fortifiedObjective() {
  const game = fixture();
  game.territory = initialOwners.map(owner => owner ? germany : 0);
  game.cities = [city("germany-0", "germany", 280.25, 74.25), city("poland-fort", "poland", 300.25, 74.25)];
  const target = game.cities[1];
  for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) {
    const cell = worldCell({ x: target.x + x * CELL, y: target.y + y * CELL });
    if (game.territory[cell]) game.territory[cell] = poland;
  }
  game.units = [soldier(1, 290.25, 72.25), soldier(2, 290.25, 74.25), soldier(3, 290.25, 76.25), soldier(4, 281.25, 74.25),
    ...Array.from({ length: 8 }, (_, index) => {
      const defender = soldier(100 + index, target.x + index * .05, target.y, "poland", "heavy");
      defender.stance = "manual"; return defender;
    })];
  return game;
}

test("outmatched attackers gather on distinct supplied safe positions instead of walking into a visible fortified city", () => {
  const game = fortifiedObjective(), territory = game.territory.slice(), before = game.units.map(unit => unit.hp);
  const { api, attempts } = context(game); cycle(game, api);
  const moves = attempts.filter(attempt => attempt.id < 4);
  assert.equal(moves.length, 3);
  assert.ok(moves.every(move => move.moved && ownerAt(game.territory, move.point) === germany &&
    distance(move.point, game.cities[1]) > 8), "a known hopeless assault stages outside the defended city");
  assert.equal(new Set(moves.map(move => worldCell(move.point))).size, 3, "waiting troops do not stack on one marker");
  assert.ok(moves.every(move => game.units.filter(unit => unit.country === "poland")
    .every(enemy => distance(move.point, enemy) > units[enemy.kind].range + 1)));
  assert.ok(game.units[3].order.mode === "hold" || game.units[3].order.mode === "move" && distance(game.units[3].order.point, game.cities[0]) < 1.5);
  assert.deepEqual(game.territory, territory); assert.deepEqual(game.units.map(unit => unit.hp), before);
});

test("staged infantry waits without reshuffling, then commits only when actual nearby reinforcements arrive", () => {
  const game = fortifiedObjective(), first = context(game); cycle(game, first.api);
  for (const unit of game.units.filter(unit => unit.country === "germany")) if (unit.order.mode === "move") {
    Object.assign(unit, unit.order.point); unit.waypoint = unit.path.length;
  }
  const waiting = context(game); cycle(game, waiting.api, 10);
  assert.equal(waiting.attempts.length, 0, "arrival must not continually shuffle the gathering line");
  const distant = structuredClone(game), assembled = structuredClone(game);
  for (const [state, x] of [[distant, 325.25], [assembled, 293.25]] as const) {
    state.units.push(...Array.from({ length: 8 }, (_, index) => soldier(201 + index, x, 72.25 + index * .5, "germany", "heavy")));
    state.units.forEach(unit => { unit.nextOrder = 0; });
  }
  const cutOff = structuredClone(assembled), disconnected = context(cutOff, { supplied: unit => unit.id < 200 });
  cycle(cutOff, disconnected.api);
  assert.ok(!disconnected.attempts.some(move => move.id < 4 && distance(move.point, cutOff.cities[1]) < 2),
    "nearby but disconnected reinforcements must restore their supply before justifying the assault");
  const far = context(distant), near = context(assembled); cycle(distant, far.api); cycle(assembled, near.api);
  assert.ok(!far.attempts.some(move => move.id < 4 && distance(move.point, distant.cities[1]) < 2),
    "distant army totals cannot justify a locally outmatched attack");
  assert.ok(near.attempts.some(move => move.id < 4 && distance(move.point, assembled.cities[1]) < 1.5 && move.moved),
    "real arriving strength releases the assault instead of waiting forever");
});

test("hidden fortified armies do not change assault plans and a visible weak alternative stays actionable", () => {
  const unseen = fortifiedObjective(), empty = structuredClone(unseen);
  empty.units = empty.units.filter(unit => unit.country === "germany");
  const a = context(unseen, { visible: () => false }), b = context(empty); cycle(unseen, a.api); cycle(empty, b.api);
  assert.deepEqual(unseen.units.filter(unit => unit.country === "germany"), empty.units);
  assert.ok(a.attempts.some(move => move.id < 4 && distance(move.point, unseen.cities[1]) < 1.5));
  const game = fortifiedObjective(), weak = city("poland-weak", "poland", 306.25, 84.25);
  game.cities.push(weak); game.territory[worldCell(weak)] = poland;
  const { api, attempts } = context(game); cycle(game, api);
  const attacks = attempts.filter(move => move.id < 4);
  assert.equal(attacks.length, 3); assert.ok(attacks.every(move => move.moved && distance(move.point, weak) < 1.5));
});

test("a unit already at its safe gathering point cancels an obsolete march into the stronger enemy", () => {
  const game = fortifiedObjective(), unit = soldier(1, 290.25, 74.25), target = game.cities[1];
  unit.order = { mode: "move", point: { x: target.x, y: target.y } };
  unit.path = worldPath(unit, target, game.territory, new Set([germany, poland]));
  assert.ok(unit.path.length); game.units = [unit, ...game.units.filter(candidate => candidate.country === "poland")];
  const { api, attempts } = context(game); cycle(game, api);
  assert.equal(attempts.length, 1); assert.equal(attempts[0].moved, true);
  assert.ok(distance(attempts[0].point, unit) < .45, "being at the new objective cannot leave an old outward path active");
  assert.ok(unit.order.mode === "move" && distance(unit.order.point, target) > 8);
});
