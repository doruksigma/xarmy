import assert from "node:assert/strict";
import test from "node:test";
import { CITY_PRODUCTION, SUPPORT_INTERVALS, units } from "../config";
import { createWorldGame, MAX_WORLD_UNITS, stepWorld, worldRecruitmentPoint, WORLD_STEP } from "./engine";
import { cities as atlasCities, countries, countryIndexById, ownerAt } from "./geography";
import { packWorld, unpackWorld } from "./online-protocol";
import { validWorld } from "./storage";
import type { WorldGame } from "./types";

const atlasSlots = new Map(atlasCities.map((city, index) => [city.id, index]));
const isGround = (kind: string) => kind === "light" || kind === "heavy";

function counts(game: WorldGame) {
  return new Map(countries.map(country => {
    const army = game.units.filter(unit => unit.country === country.id);
    return [country.id, { ground: army.filter(unit => isGround(unit.kind)).length,
      artillery: army.filter(unit => unit.kind === "artillery").length,
      aircraft: army.filter(unit => unit.kind === "aircraft").length,
      used: army.reduce((sum, unit) => sum + units[unit.kind].supply, 0) }];
  }));
}

function assertLimits(game: WorldGame) {
  assert.ok(game.units.length <= MAX_WORLD_UNITS, "peaceful recruitment keeps the shared 600-formation limit");
  const capacity = new Map<string, number>(), used = new Map<string, number>();
  for (const city of game.cities) capacity.set(city.owner, (capacity.get(city.owner) ?? 0) + 5);
  for (const unit of game.units) used.set(unit.country, (used.get(unit.country) ?? 0) + units[unit.kind].supply);
  for (const [country, supply] of used) assert.ok(supply <= (capacity.get(country) ?? 0), `${country}: local supply must not be exceeded`);
}

function advance(game: WorldGame, seconds: number) {
  for (let tick = 0; tick < Math.round(seconds / WORLD_STEP); tick++) {
    stepWorld(game, WORLD_STEP);
    assertLimits(game);
  }
}

for (const scenario of [
  { name: "human USSR", player: "ussr", humans: undefined },
  { name: "human Germany and AI USSR", player: "germany", humans: undefined },
  { name: "online Germany host and USSR guest", player: "germany", humans: ["germany", "ussr"] },
]) test(`all feasible countries receive their first peaceful recruits by one minute: ${scenario.name}`, () => {
  const game = createWorldGame(scenario.player, `peace-production-${scenario.name}`, scenario.humans);
  const before = counts(game), firstRecruit = game.nextId;
  const feasible = countries.map(country => {
    const owned = game.cities.filter(city => city.owner === country.id);
    const local = owned.filter(city => worldRecruitmentPoint(game, country.id, city));
    const costs = local.map(city => units[atlasSlots.get(city.id)! % 5 === 0 ? "heavy" : "light"].supply);
    const available = owned.length * 5 - before.get(country.id)!.used;
    return { id: country.id, ground: costs.length > 0 && available >= Math.min(...costs),
      // These countries can afford both reservations regardless of which
      // feasible city wins the initial ground-production turn.
      artillery: costs.length > 0 && available >= Math.max(...costs) + units.artillery.supply };
  });
  assert.equal(feasible.filter(country => country.ground).length, countries.length,
    "every starting country in these scenarios can afford at least one local ground recruit");
  advance(game, SUPPORT_INTERVALS.aircraft);
  const tenSeconds = counts(game);
  assert.ok(countries.some(country => tenSeconds.get(country.id)!.aircraft > before.get(country.id)!.aircraft),
    "first-recruit reservations still allow aircraft at their ten-second interval");
  assert.ok(countries.every(country => tenSeconds.get(country.id)!.ground === before.get(country.id)!.ground &&
    tenSeconds.get(country.id)!.artillery === before.get(country.id)!.artillery), "ground and artillery keep their minute-long timers");
  advance(game, CITY_PRODUCTION - SUPPORT_INTERVALS.aircraft);
  const after = counts(game);
  for (const country of feasible) {
    const initial = before.get(country.id)!, current = after.get(country.id)!;
    if (country.ground) assert.ok(current.ground > initial.ground, `${country.id}: peaceful AI and humans must receive a first ground formation`);
    if (country.artillery) assert.ok(current.artillery > initial.artillery, `${country.id}: feasible first artillery cannot lose its reserved capacity to repeated aircraft`);
  }
  const ownedCities = new Map(countries.map(country => [country.id, game.cities.filter(city => city.owner === country.id)]));
  for (const unit of game.units.filter(unit => unit.id >= firstRecruit)) {
    assert.equal(ownerAt(game.territory, unit), countryIndexById.get(unit.country), "recruits appear on their own country's local land");
    assert.ok(ownedCities.get(unit.country)!.some(city => Math.hypot(unit.x - city.x, unit.y - city.y) <= 2.21),
      `${unit.country}: a recruit must come from a local owned city, not a distant border or colony`);
  }
  assert.deepEqual(game.wars, []); assert.deepEqual(game.justifications, []);
  assert.equal(game.month, 0); assert.equal(game.result, null);
  assert.ok(validWorld(game));
});

test("all 92 metadata capitals provide a valid local recruitment point without a war", () => {
  const game = createWorldGame("germany", "peace-capital-recruitment");
  assert.equal(countries.length, 92);
  for (const country of countries) {
    const capital = game.cities.find(city => city.id === country.capital);
    assert.ok(capital, country.name); assert.equal(capital.owner, country.id, country.name);
    const point = worldRecruitmentPoint(game, country.id, capital);
    assert.ok(point, country.name);
    assert.ok(Math.hypot(point.x - capital.x, point.y - capital.y) <= 1, country.name);
    assert.equal(ownerAt(game.territory, point), countryIndexById.get(country.id), country.name);
  }
  assert.deepEqual(game.wars, []); assert.deepEqual(game.justifications, []);
});

test("fresh peaceful campaigns and a mid-minute room snapshot recruit deterministically", () => {
  const first = createWorldGame("germany", "peace-production-determinism", ["germany", "ussr"]);
  const second = createWorldGame("germany", "peace-production-determinism", ["germany", "ussr"]);
  advance(first, 30); advance(second, 30);
  assert.deepEqual(second, first);
  const restored = unpackWorld(JSON.parse(JSON.stringify(packWorld(first))));
  assert.ok(restored, "reserved first-recruit state survives the real online/save codec");
  assert.deepEqual(restored, first);
  advance(first, 30); advance(second, 30); advance(restored, 30);
  assert.deepEqual(second, first); assert.deepEqual(restored, first,
    "resuming during the first minute preserves production ordering, timers, IDs and reservation milestones");
  assert.deepEqual(restored.wars, []); assert.deepEqual(restored.justifications, []);
});
