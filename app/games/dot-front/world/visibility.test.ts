import assert from "node:assert/strict";
import test from "node:test";
import { units } from "../config";
import { initialOwners, WORLD_HEIGHT, WORLD_WIDTH } from "./geography";
import { invalidateWorldVisibility, primeWorldVisibility, visibleWorldUnits, worldPointVisible, worldUnitVisible, WORLD_SIGHT, WORLD_CITY_SIGHT } from "./visibility";
import type { WorldGame, WorldUnit } from "./types";

function game(): WorldGame {
  return { version: 1, id: "visibility", player: "germany", elapsed: 0, nextId: 1, seed: 1, month: 0, nextAi: 0,
    territory: new Uint16Array(initialOwners), revision: 0, countries: {}, cities: [], units: [], wars: [], justifications: [], events: [], nextEvent: 1, result: null };
}
function army(id: number, country: string, x: number, y: number, kind: WorldUnit["kind"] = "light"): WorldUnit {
  return { id, country, kind, x, y, hp: units[kind].hp, cooldown: 0, stance: "manual", order: { mode: "hold" },
    path: [], waypoint: 0, replan: 0, nextOrder: 0, pocketed: false };
}
const ids = (match: WorldGame, viewer = "germany") => visibleWorldUnits(match, viewer).map(unit => unit.id);

test("legacy fog-off games show living armies; fog hides distant enemies and neutrals without mutating the simulation", () => {
  const match = game();
  match.units = [army(1, "germany", 100, 100), army(2, "france", 105, 100), army(3, "france", 120, 100), army(4, "uk", 130, 100)];
  const before = structuredClone(match);
  assert.deepEqual(ids(match), [1, 2, 3, 4]); assert.equal(worldPointVisible(match, "germany", { x: 500, y: 300 }), true);
  assert.deepEqual(match, before);
  match.options = { difficulty: "normal", fog: true };
  assert.deepEqual(ids(match), [1, 2], "same-clock fog toggling cannot reuse a fog-off list");
  assert.equal(worldUnitVisible(match, "germany", match.units[2]), false);
  assert.equal(worldPointVisible(match, "germany", { x: 106, y: 100 }), true);
  assert.equal(worldPointVisible(match, "germany", { x: 106.01, y: 100 }), false);
  match.units[1].hp = 0; invalidateWorldVisibility(match);
  assert.deepEqual(ids(match), [1]); assert.equal(worldUnitVisible(match, "germany", match.units[1]), false);
  match.options.fog = false; assert.deepEqual(ids(match), [1, 3, 4]);
});

test("only active direct alliances share unit and city vision; access and expired alliances do not", () => {
  const match = game(); match.options = { difficulty: "hard", fog: true };
  match.units = [army(1, "germany", 100, 100), army(2, "france", 160, 100, "aircraft"), army(3, "uk", 171, 100), army(4, "uk", 204, 100)];
  match.cities = [{ id: "ally-city", name: "City", home: "france", owner: "france", x: 200, y: 100,
    terrain: "plains", port: false, capturing: null, progress: 0, production: 0 }];
  match.treaties = [{ kind: "access", a: "germany", b: "france", at: 0 }];
  assert.deepEqual(ids(match), [1]);
  match.treaties = [{ kind: "alliance", a: "france", b: "germany", at: 0, until: 10 }];
  assert.deepEqual(ids(match), [1, 2, 3]);
  assert.equal(worldPointVisible(match, "germany", { x: 203.5, y: 100 }), true);
  assert.equal(worldPointVisible(match, "germany", { x: 204, y: 100 }), false);
  match.elapsed = 10; assert.deepEqual(ids(match), [1], "expiration is automatic at its exact timestamp");
  match.treaties = [{ kind: "alliance", a: "germany", b: "france", at: 11 }]; assert.deepEqual(ids(match), [1]);
  match.elapsed = 11; assert.deepEqual(ids(match), [1, 2, 3]);
  match.countries.france = { id: "france", money: 0, shortage: 0, artillery: 0, aircraft: 0, losses: 0, capitulated: true };
  invalidateWorldVisibility(match); assert.deepEqual(ids(match), [1], "fallen allies provide no remote intel");
});

test("movement, replacement snapshots and independent online viewers invalidate sight correctly", () => {
  const match = game(); match.options = { difficulty: "normal", fog: true };
  match.units = [army(1, "germany", 100, 100), army(2, "france", 110, 100)];
  assert.deepEqual(ids(match), [1]); assert.deepEqual(ids(match, "france"), [2]);
  const before = visibleWorldUnits(match, "germany");
  assert.equal(visibleWorldUnits(match, "germany"), before, "unchanged drawing frames reuse the filtered list");
  match.units[0].x = 106; invalidateWorldVisibility(match);
  assert.deepEqual(ids(match), [1, 2]); assert.deepEqual(ids(match, "france"), [1, 2]);
  match.units = [army(1, "germany", 100, 100), army(2, "france", 110, 100)];
  assert.deepEqual(ids(match), [1], "same-time snapshot array replacement invalidates automatically");
  match.units[0].x = 106; match.elapsed += .1; assert.deepEqual(ids(match), [1, 2]);
  assert.equal(worldPointVisible(match, "germany", { x: NaN, y: 0 }), false);
});

test("six hundred army sight queries reuse one bounded spatial view per simulation step", () => {
  const match = game(); match.options = { difficulty: "normal", fog: true };
  match.units = Array.from({ length: 600 }, (_, index) => army(index + 1, index % 2 ? "france" : "germany",
    5 + index % 40 * 13, 5 + Math.floor(index / 40) * 20));
  let reads = 0;
  for (const unit of match.units) {
    const x = unit.x; Object.defineProperty(unit, "x", { get() { reads++; return x; }, enumerable: true });
  }
  const visible = visibleWorldUnits(match, "germany");
  assert.equal(visible.length, 300); assert.ok(reads < 12_000, "building sight reads entities linearly instead of pairing every army");
  reads = 0;
  for (let frame = 0; frame < 60; frame++) assert.equal(visibleWorldUnits(match, "germany"), visible);
  assert.equal(reads, 0, "sixty render frames perform no repeated entity-coordinate scan");
});

test("trusted worker visibility primes only its exact viewer snapshot and invalidates on subsequent changes", () => {
  const authoritative = game(); authoritative.options = { difficulty: "normal", fog: true };
  authoritative.units = [army(1, "germany", 100, 100), army(2, "france", 105, 100), army(3, "france", 120, 100)];
  const mirror = structuredClone(authoritative), byId = new Map(mirror.units.map(unit => [unit.id, unit]));
  const known = ids(authoritative);
  primeWorldVisibility(mirror, "germany", known, byId);
  assert.deepEqual(ids(mirror), known);
  assert.equal(visibleWorldUnits(mirror, "germany")[1], mirror.units[1], "the display reads current mirror objects, not transferred clones");
  assert.equal(worldPointVisible(mirror, "germany", { x: 106.1, y: 100 }), false, "worker IDs do not enlarge geographical sight");
  assert.deepEqual(ids(mirror, "france"), [1, 2, 3], "another viewer gets its independently calculated sight");
  mirror.units[0].x = 115; mirror.elapsed += .1;
  assert.deepEqual(ids(mirror), [1, 3], "elapsed time invalidates a primed list");
  mirror.units[0].x = 100; invalidateWorldVisibility(mirror);
  assert.deepEqual(ids(mirror), [1, 2], "same-step in-place commands invalidate as usual");
  mirror.units[1].hp = 0; invalidateWorldVisibility(mirror);
  primeWorldVisibility(mirror, "germany", [1, 1, 2, 999], byId);
  assert.deepEqual(ids(mirror), [1], "unknown, duplicate and dead IDs never create display entities");
});

test("worker-provided sight skips coordinate testing of thousands of hidden armies on the drawing thread", () => {
  const match = game(); match.options = { difficulty: "normal", fog: true };
  match.units = [army(1, "germany", 100, 100), ...Array.from({ length: 15_000 }, (_, index) => army(index + 2, "france", 200, 200))];
  let hiddenReads = 0;
  for (const unit of match.units.slice(1)) Object.defineProperty(unit, "x", { get() { hiddenReads++; return 200; }, enumerable: true });
  primeWorldVisibility(match, "germany", [1], new Map(match.units.map(unit => [unit.id, unit])));
  for (let frame = 0; frame < 120; frame++) assert.deepEqual(ids(match), [1]);
  assert.equal(hiddenReads, 0);
});

test("contained sight circles preserve the unpruned union through boundaries, alliance expiry, captures and movement", () => {
  const match = game(); match.options = { difficulty: "hard", fog: true };
  match.units = Array.from({ length: 600 }, (_, index) => army(index + 1, "germany",
    118 + index % 20 * .2, 118 + Math.floor(index / 20) * .13, index % 3 ? "light" : "heavy"));
  // The largest circles deliberately come last in the simulation's order.
  match.units.push(army(601, "germany", 120, 120, "aircraft"), army(602, "france", 180, 120, "aircraft"),
    army(603, "uk", 230, 120, "aircraft"), army(604, "germany", 126, 120));
  match.cities = [200, 220].map((x, index) => ({ id: `city-${index}`, name: "City", home: "france", owner: "france",
    x, y: 120, terrain: "plains", port: false, capturing: null, progress: 0, production: 0 }));
  match.treaties = [{ kind: "alliance", a: "germany", b: "france", at: 0, until: 10 }];
  const points = Array.from({ length: 3200 }, (_, index) => ({ x: 90 + index * 37 % 160 + (index % 13) / 17,
    y: 95 + index * 19 % 50 + (index % 7) / 11 }));
  // Include exact and near-tangent circle edges, bin seams and world edges.
  for (const unit of [match.units[600], match.units[601], match.units[603]]) {
    const reach = Math.sqrt(WORLD_SIGHT[unit.kind] ** 2 + 1e-9);
    for (const delta of [-1e-8, -1e-11, 0, 1e-11, 1e-8]) for (let angle = 0; angle < 16; angle++) {
      points.push({ x: unit.x + Math.cos(angle * Math.PI / 8) * (reach + delta),
        y: unit.y + Math.sin(angle * Math.PI / 8) * (reach + delta) });
    }
  }
  points.push({ x: 0, y: 0 }, { x: WORLD_WIDTH, y: 100 }, { x: 100, y: WORLD_HEIGHT });
  const verify = (friends: Set<string>) => {
    const sources = [...match.units.filter(unit => unit.hp > 0 && friends.has(unit.country)).map(unit =>
      ({ x: unit.x, y: unit.y, squared: WORLD_SIGHT[unit.kind] ** 2 })),
    ...match.cities.filter(city => friends.has(city.owner)).map(city => ({ x: city.x, y: city.y, squared: WORLD_CITY_SIGHT ** 2 }))];
    const before = structuredClone(match);
    for (const point of points) {
      // Reference the original unpruned nine-bin query, including its epsilon.
      const expected = point.x >= 0 && point.y >= 0 && point.x < WORLD_WIDTH && point.y < WORLD_HEIGHT &&
        sources.some(source => Math.abs(Math.floor(source.x / 12) - Math.floor(point.x / 12)) <= 1 &&
          Math.abs(Math.floor(source.y / 12) - Math.floor(point.y / 12)) <= 1 &&
          (source.x - point.x) ** 2 + (source.y - point.y) ** 2 <= source.squared + 1e-9);
      assert.equal(worldPointVisible(match, "germany", point), expected, `vision at ${point.x},${point.y}`);
    }
    assert.deepEqual(match, before, "source compaction never mutates armies, cities or diplomatic state");
  };
  verify(new Set(["germany", "france"]));
  match.elapsed = 10; verify(new Set(["germany"]));
  match.cities[0].owner = "germany"; match.revision++; verify(new Set(["germany"]));
  match.units[600].x += 20; invalidateWorldVisibility(match); verify(new Set(["germany"]));
});

test("dense coincident and contained armies do not multiply per-point fog work", () => {
  const match = game(); match.options = { difficulty: "normal", fog: true };
  match.units = Array.from({ length: 600 }, (_, index) => army(index + 1, "germany",
    100 + index % 3, 100 + index % 5 * .3, index % 2 ? "light" : "heavy"));
  match.units.push(army(601, "germany", 100, 100, "aircraft"));
  assert.equal(worldPointVisible(match, "germany", { x: 100, y: 100 }), true);
  let reads = 0;
  const point = { get x() { reads++; return 111.9; }, y: 104 };
  for (let query = 0; query < 100; query++) assert.equal(worldPointVisible(match, "germany", point), false);
  assert.ok(reads < 2000, `covered circles must not repeat their distance test for each query (${reads} coordinate reads)`);
});
