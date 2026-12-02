import assert from "node:assert/strict";
import test from "node:test";
import { units } from "../config";
import { initialOwners } from "./geography";
import { invalidateWorldVisibility, visibleWorldUnits, worldPointVisible, worldUnitVisible } from "./visibility";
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
