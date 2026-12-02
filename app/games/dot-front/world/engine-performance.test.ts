import assert from "node:assert/strict";
import test from "node:test";
import { units } from "../config";
import { createWorldGame, stepWorld, WORLD_STEP } from "./engine";
import { countryIndexById, ownerAt } from "./geography";
import type { WorldGame, WorldUnit } from "./types";

const original = createWorldGame("germany", "engine-work-budget");
function fixture() {
  const game = structuredClone(original);
  game.units = []; game.nextAi = Number.MAX_SAFE_INTEGER;
  return game;
}
function soldier(game: WorldGame, country: string, point: { x: number; y: number }): WorldUnit {
  const unit: WorldUnit = { ...point, id: game.nextId++, country, kind: "light", hp: units.light.hp,
    cooldown: 100, stance: "manual", order: { mode: "hold" }, path: [], waypoint: 0, replan: 0, nextOrder: 0, pocketed: false };
  game.units.push(unit); return unit;
}

test("a full peaceful army does not run combat and city distance scans but still advances cooldowns", () => {
  const game = fixture(), berlin = game.cities.find(city => city.id === "germany-0")!;
  for (let index = 0; index < 600; index++) soldier(game, "germany", berlin);
  berlin.capturing = "poland"; berlin.progress = 12;
  const before = game.territory.slice(), hypot = Math.hypot;
  let calls = 0;
  Math.hypot = (...values: number[]) => { calls++; return hypot(...values); };
  try { stepWorld(game, WORLD_STEP); } finally { Math.hypot = hypot; }
  assert.ok(calls < 600, `peaceful hold positions must not perform thousands of distance tests (${calls})`);
  assert.ok(game.units.every(unit => unit.cooldown === 100 - WORLD_STEP));
  assert.deepEqual(game.territory, before); assert.equal(berlin.progress, 0); assert.equal(berlin.capturing, null);
});

test("neutral ground presence still contests hostile occupation on another country's active land", () => {
  const game = fixture(), warsaw = game.cities.find(city => city.id === "poland-0")!;
  game.wars = [{ a: "germany", b: "poland", at: 0 }];
  const attacker = soldier(game, "germany", warsaw), neutral = soldier(game, "spain", warsaw);
  stepWorld(game, WORLD_STEP);
  assert.equal(ownerAt(game.territory, warsaw), countryIndexById.get("poland"));
  assert.equal(attacker.hp, units.light.hp); assert.equal(neutral.hp, units.light.hp);
  assert.equal(warsaw.capturing, "germany"); assert.equal(warsaw.progress, WORLD_STEP);
});

test("a defender killed by the current volley cannot linger in the shared spatial index and stop city capture", () => {
  const game = fixture(), warsaw = game.cities.find(city => city.id === "poland-0")!;
  game.wars = [{ a: "germany", b: "poland", at: 0 }];
  const attacker = soldier(game, "germany", warsaw), defender = soldier(game, "poland", warsaw);
  attacker.cooldown = 0; defender.hp = 1;
  warsaw.capturing = "germany"; warsaw.progress = 24 - WORLD_STEP; warsaw.production = 12;
  stepWorld(game, WORLD_STEP);
  assert.ok(!game.units.includes(defender)); assert.equal(game.countries.poland.losses, 1);
  assert.equal(warsaw.owner, "germany"); assert.equal(warsaw.production, 0); assert.equal(warsaw.progress, 0);
  assert.equal(game.events.filter(event => event.kind === "capture").length, 1);
  assert.deepEqual(game.events.find(event => event.kind === "capture")!.countries, ["poland", "germany"],
    "the losing and capturing countries retain their own real event under fog");
});
