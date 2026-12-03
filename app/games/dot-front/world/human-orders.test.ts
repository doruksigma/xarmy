import assert from "node:assert/strict";
import test from "node:test";
import { units } from "../config";
import type { Point } from "../config";
import { runWorldAI } from "./ai";
import type { WorldAIContext } from "./ai";
import { COLS, ROWS, countries, countryIndexById, initialOwners, ownerAt, worldCell } from "./geography";
import type { WorldGame, WorldUnit } from "./types";

const germany = countryIndexById.get("germany")!, poland = countryIndexById.get("poland")!;
function army(id: number, country = "germany", x = 286.25, y = 74.25): WorldUnit {
  return { id, country, x, y, kind: "light", hp: units.light.hp, cooldown: 100,
    stance: "attack", order: { mode: "hold" }, path: [], waypoint: 0, replan: 0, nextOrder: 0, pocketed: false };
}
function fixture(): WorldGame {
  return { version: 1, id: "human-order-queue", player: "germany", elapsed: 0, nextId: 10000, seed: 1936,
    month: 0, nextAi: 0, territory: initialOwners.slice(), revision: 0,
    countries: Object.fromEntries(countries.map(country => [country.id, {
      id: country.id, money: 0, shortage: 0, artillery: 0, aircraft: 0, losses: 0,
    }])), cities: [
      { id: "germany-0", name: "Berlin", home: "germany", owner: "germany", x: 286.25, y: 74.25,
        terrain: "plains", port: false, production: 0, capturing: null, progress: 0 },
      { id: "poland-0", name: "Warsaw", home: "poland", owner: "poland", x: 294.25, y: 74.25,
        terrain: "plains", port: false, production: 0, capturing: null, progress: 0 },
    ], units: [], wars: [{ a: "germany", b: "poland", at: 0 }], justifications: [], events: [], nextEvent: 1, result: null };
}
function planner(game: WorldGame, fail = true) {
  const attempts: { id: number; country: string; at: number; point: Point }[] = [];
  let remaining = 4;
  const api: WorldAIContext = {
    allowed: () => new Set([germany, poland]), visible: () => false, supplied: () => true, managed: () => false,
    remainingPlans: () => remaining,
    move(unit, point) {
      remaining--; attempts.push({ id: unit.id, country: unit.country, at: game.elapsed, point: { ...point } });
      if (!fail) { unit.order = { mode: "move", point: { ...point } }; unit.path = [{ ...point }]; unit.waypoint = 0; }
      return !fail;
    },
  };
  return { api, attempts, tick() { remaining = 4; game.elapsed += .1; runWorldAI(game, api); } };
}

test("600 explicit human orders drain despite 5000 foreign armies and failed searches cannot starve later IDs", () => {
  const game = fixture();
  const human = Array.from({ length: 600 }, (_, i) => army(i + 1));
  // Ten legal country populations remain in the world; their manual orders
  // must not enter or enlarge the human planner's due queue.
  const foreignCountries = countries.filter(country => !["germany", "poland"].includes(country.id)).slice(0, 10);
  const foreign = Array.from({ length: 5000 }, (_, i) => {
    const unit = army(i + 601, foreignCountries[Math.floor(i / 500)].id); unit.stance = "manual"; return unit;
  });
  game.units = [...foreign, ...human];
  const { tick, attempts } = planner(game);
  for (let i = 0; i < 150; i++) tick();
  assert.equal(new Set(attempts.map(item => item.id)).size, 600);
  assert.equal(attempts.length, 600, "all pending members precede already attempted members");
  assert.equal(attempts[0].at, .1, "the first human command is handled in the next decision step regardless of ID phase");
  assert.ok(attempts.every(item => item.id <= 600));
  const batches = new Map<number, number>();
  for (const item of attempts) batches.set(item.at, (batches.get(item.at) ?? 0) + 1);
  assert.ok([...batches.values()].every(count => count <= 4));
});

test("human commands take three paths while older computer commands retain one shared planning slot", () => {
  const game = fixture(); game.elapsed = 30;
  const humans = Array.from({ length: 20 }, (_, i) => { const unit = army(i + 1); unit.nextOrder = 30; return unit; });
  const computers = Array.from({ length: 12 }, (_, i) => army((i + 20) * 30 + 1, "poland", 294.25, 74.25 + i * .1));
  game.units = [...computers, ...humans];
  const { tick, attempts } = planner(game); tick();
  assert.equal(attempts.length, 4);
  assert.equal(attempts.filter(item => item.country === "germany").length, 3);
  assert.equal(attempts.filter(item => item.country === "poland").length, 1);
});

test("paused group members accept explicit attack stances while manual soldiers remain untouched", () => {
  const game = fixture(), attacker = army(17), manual = army(18);
  attacker.groupPaused = true; manual.groupPaused = true; manual.stance = "manual";
  game.units = [attacker, manual];
  const before = structuredClone(manual), { tick, attempts } = planner(game); tick();
  assert.ok(attempts.some(item => item.id === attacker.id));
  assert.deepEqual(manual, before);
});

test("host and guest equal-deadline armies alternate priority and resume identically after a snapshot", () => {
  const game = fixture(); game.humanCountries = ["germany", "poland"];
  game.units = [
    ...Array.from({ length: 20 }, (_, i) => army(i + 1)),
    ...Array.from({ length: 20 }, (_, i) => army(i + 21, "poland", 294.25, 74.25)),
  ];
  const first = planner(game); first.tick();
  const restored = structuredClone(game), second = planner(restored);
  const before = first.attempts.length;
  for (let i = 0; i < 9; i++) { first.tick(); second.tick(); }
  assert.deepEqual(first.attempts.slice(before), second.attempts);
  assert.deepEqual(restored, game);
  assert.ok(game.units.every(unit => unit.nextOrder > game.elapsed),
    "both complete selections are serviced; an army already at its assigned slot needs no route search");
  assert.equal(new Set(first.attempts.slice(0, 8).map(item => item.country)).size, 2);
});


function twoFronts() {
  const game = fixture(), france = countryIndexById.get("france")!;
  game.territory = new Uint16Array(COLS * ROWS);
  for (let row = 80; row < 112; row++) for (let col = 80; col < 160; col++) {
    game.territory[row * COLS + col] = col < 104 ? poland : col >= 136 ? france : germany;
  }
  game.wars.push({ a: "germany", b: "france", at: 0 });
  game.cities = []; game.units = Array.from({ length: 30 }, (_, i) => army(i + 1, "germany", 60.25, 42.25 + i * .25));
  return game;
}

test("Attack spreads an ungrouped formation over opposite fronts using each border's outward direction", () => {
  const game = twoFronts(), { tick, attempts, api } = planner(game, false);
  api.allowed = () => new Set([germany, poland, countryIndexById.get("france")!]);
  for (let i = 0; i < 8; i++) tick();
  const goals = attempts.map(attempt => attempt.point);
  assert.equal(new Set(attempts.map(attempt => attempt.id)).size, 30);
  assert.ok(goals.filter(point => point.x < 52).length >= 10, "the westward front gets a substantive part of the army");
  assert.ok(goals.filter(point => point.x > 68).length >= 10, "the eastward front attacks at the same time");
  assert.ok(new Set(goals.map(worldCell)).size >= 20, "front positions do not collapse into a single target");
});

test("Defend occupies friendly rear-edge slots outside the occupation radius instead of creeping into enemy ground", () => {
  const game = twoFronts(); game.units.forEach(unit => { unit.stance = "defend"; });
  const { tick, attempts, api } = planner(game, false);
  api.allowed = () => new Set([germany, poland, countryIndexById.get("france")!]);
  for (let i = 0; i < 8; i++) tick();
  assert.equal(new Set(attempts.map(attempt => attempt.id)).size, 30);
  assert.ok(attempts.some(attempt => attempt.point.x < 56) && attempts.some(attempt => attempt.point.x > 64));
  assert.ok(attempts.every(attempt => ownerAt(game.territory, attempt.point) === germany));
  assert.ok(attempts.every(attempt => attempt.point.x >= 52.65 && attempt.point.x <= 67.35),
    "a settled defender's .65 occupation radius cannot paint the next enemy column");
});

test("human artillery remains behind both advancing fronts and invisible enemies do not change orders", () => {
  const first = twoFronts(); first.units.slice(0, 10).forEach(unit => { unit.kind = "artillery"; unit.hp = units.artillery.hp; });
  const hidden = structuredClone(first);
  hidden.units.push(...Array.from({ length: 20 }, (_, i) => {
    const unit = army(i + 500, "poland", 52.25, 43.25 + i * .1); unit.stance = "manual"; return unit;
  }));
  const a = planner(first, false), b = planner(hidden, false);
  for (const state of [a, b]) state.api.allowed = () => new Set([germany, poland, countryIndexById.get("france")!]);
  for (let i = 0; i < 10; i++) { a.tick(); b.tick(); }
  assert.deepEqual(first.units, hidden.units.slice(0, 30), "public border allocation does not inspect unseen force positions");
  const artillery = a.attempts.filter(attempt => attempt.id <= 10);
  assert.equal(new Set(artillery.map(attempt => attempt.id)).size, 10);
  assert.ok(artillery.every(attempt => ownerAt(first.territory, attempt.point) === germany));
});
