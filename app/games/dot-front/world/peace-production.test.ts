import assert from "node:assert/strict";
import test from "node:test";
import { CITY_PRODUCTION, SUPPORT_INTERVALS, units } from "../config";
import { createWorldGame, MAX_COUNTRY_UNITS, MAX_WORLD_UNITS, stepWorld, worldRecruitmentPoint, WORLD_STEP } from "./engine";
import { countries, countryIndexById, ownerAt } from "./geography";
import { packWorld, unpackWorld } from "./online-protocol";
import { validWorld } from "./storage";
import type { WorldGame } from "./types";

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
  assert.ok(game.units.length <= MAX_WORLD_UNITS);
  const count = new Map<string, number>();
  for (const unit of game.units) count.set(unit.country, (count.get(unit.country) ?? 0) + 1);
  for (const [country, size] of count) assert.ok(size <= MAX_COUNTRY_UNITS, `${country}: independent600-army cap`);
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
]) test(`all owned cities complete independent minute waves: ${scenario.name}`, () => {
  const game = createWorldGame(scenario.player, `peace-production-${scenario.name}`, scenario.humans);
  const before = counts(game), firstRecruit = game.nextId;
  const ownedCities = new Map(countries.map(country => [country.id, game.cities.filter(city => city.owner === country.id)]));
  assert.ok(game.cities.every(city => worldRecruitmentPoint(game, city.owner, city)), "all909 atlas cities have local owned land");
  advance(game, SUPPORT_INTERVALS.aircraft);
  const early = counts(game);
  assert.ok(countries.every(country => early.get(country.id)!.aircraft === before.get(country.id)!.aircraft + 1),
    "all countries use the same10-second automatic aircraft rule");
  assert.ok(countries.every(country => early.get(country.id)!.ground === before.get(country.id)!.ground), "city clocks remain independent60-second timers");
  advance(game, CITY_PRODUCTION - SUPPORT_INTERVALS.aircraft - WORLD_STEP);
  assert.ok(game.cities.every(city => city.production < CITY_PRODUCTION));
  advance(game, WORLD_STEP);
  const after = counts(game);
  assert.ok(game.units.length > MAX_COUNTRY_UNITS, "600 armies elsewhere cannot stop this country's wave");
  assert.equal(game.cities.filter(city => city.production === 0).length, 909);
  for (const country of countries) {
    const expected = ownedCities.get(country.id)!.length;
    assert.equal(after.get(country.id)!.ground - before.get(country.id)!.ground, expected,
      `${country.id}: every owned city creates exactly one army at60seconds`);
    assert.equal(after.get(country.id)!.artillery, before.get(country.id)!.artillery + 1,
      `${country.id}: national artillery still uses its60-second cadence when country slots permit`);
  }
  assert.equal(after.get("germany")!.ground - before.get("germany")!.ground, 35);
  assert.equal(after.get("ussr")!.ground - before.get("ussr")!.ground, 76);
  for (const unit of game.units.filter(unit => unit.id >= firstRecruit)) {
    assert.equal(ownerAt(game.territory, unit), countryIndexById.get(unit.country));
    assert.ok(ownedCities.get(unit.country)!.some(city => Math.hypot(unit.x - city.x, unit.y - city.y) <= 2.21));
  }
  assert.deepEqual(game.wars, []); assert.deepEqual(game.justifications, []);
  assert.equal(game.month, 0); assert.equal(game.result, null); assert.ok(validWorld(game));
  advance(game, CITY_PRODUCTION - WORLD_STEP);
  assert.ok(game.cities.every(city => city.production < CITY_PRODUCTION));
  advance(game, WORLD_STEP);
  assert.equal(game.cities.filter(city => city.production === 0).length, 909, "all909 second city waves complete at120seconds too");
  assertLimits(game);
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
