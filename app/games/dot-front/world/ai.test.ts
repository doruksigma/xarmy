import assert from "node:assert/strict";
import test from "node:test";
import { units } from "../config";
import type { Kind, Point } from "../config";
import { createWorldWarScorer, runWorldAI, worldWarDesirability } from "./ai";
import type { WorldAIContext } from "./ai";
import { CELL, countries, countryIndexById, initialOwners, ownerAt, worldCell, worldLineClear, worldPath } from "./geography";
import type { WorldCity, WorldGame, WorldUnit } from "./types";
import { invalidateWorldVisibility, worldUnitVisible } from "./visibility";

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
  cycle(game, api); assert.deepEqual(game.units, before); assert.equal(attempts.length, 0);
  defended.stance = "attack"; cycle(game, api);
  assert.ok(attempts.some(item => item.id === defended.id && item.moved));
  assert.deepEqual(manual, before[0]); assert.deepEqual(grouped, before[1]);
});

test("a defensive human soldier does not abandon its sector for a distant invader on national land", () => {
  const game = fixture(); game.humanCountries = ["france", "germany"];
  const defender = soldier(1, 286.25, 74.25), invader = soldier(40, 310.25, 75.25, "poland");
  game.units = [defender, invader];
  assert.equal(ownerAt(game.territory, invader), germany);
  const { api, attempts } = context(game); cycle(game, api);
  assert.ok(!attempts.some(item => item.id === defender.id)); assert.equal(defender.order.mode, "hold");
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
  assert.ok(Number.isFinite(worldWarDesirability(game, "germany", "poland", false)), "a visible ground incursion is a concrete defensive exception");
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
