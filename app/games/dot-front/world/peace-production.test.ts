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
]) test(`all feasible countries receive first city recruits before support fills the minute wave: ${scenario.name}`, () => {
  const game = createWorldGame(scenario.player, `peace-production-${scenario.name}`, scenario.humans);
  const before = counts(game), firstRecruit = game.nextId;
  const feasible = countries.map(country => {
    const owned = game.cities.filter(city => city.owner === country.id);
    const local = owned.filter(city => worldRecruitmentPoint(game, country.id, city));
    const costs = local.map(city => units[atlasSlots.get(city.id)! % 5 === 0 ? "heavy" : "light"].supply);
    const available = owned.length * 5 - before.get(country.id)!.used;
    return { id: country.id, ground: costs.length > 0 && available >= Math.min(...costs) };
  });
  assert.equal(feasible.filter(country => country.ground).length, countries.length,
    "every starting country in these scenarios can afford at least one local ground recruit");
  advance(game, SUPPORT_INTERVALS.aircraft);
  const tenSeconds = counts(game);
  assert.ok(countries.some(country => tenSeconds.get(country.id)!.aircraft > before.get(country.id)!.aircraft),
    "first-recruit reservations still allow aircraft at their ten-second interval");
  assert.ok(countries.every(country => tenSeconds.get(country.id)!.ground === before.get(country.id)!.ground &&
    tenSeconds.get(country.id)!.artillery === before.get(country.id)!.artillery), "ground and artillery keep their minute-long timers");
  advance(game, CITY_PRODUCTION - SUPPORT_INTERVALS.aircraft - WORLD_STEP);
  const beforeMinute = counts(game), vacancies = MAX_WORLD_UNITS - game.units.length;
  assert.ok(vacancies >= countries.length, "earlier aircraft preserve enough real slots for every country's first city recruit");
  assert.ok(countries.every(country => beforeMinute.get(country.id)!.ground === before.get(country.id)!.ground),
    "city clocks cannot complete before60 seconds");
  advance(game, WORLD_STEP);
  const after = counts(game);
  for (const country of feasible) {
    const initial = before.get(country.id)!, current = after.get(country.id)!;
    if (country.ground) assert.ok(current.ground > initial.ground, `${country.id}: peaceful AI and humans must receive a first ground formation`);
    assert.equal(current.artillery, beforeMinute.get(country.id)!.artillery, `${country.id}: ready cities take precedence over national artillery`);
    assert.equal(current.aircraft, beforeMinute.get(country.id)!.aircraft, `${country.id}: repeated aircraft cannot take a ready city's vacant slot`);
    assert.equal(game.countries[country.id].artillery, SUPPORT_INTERVALS.artillery, `${country.id}: blocked artillery keeps its ready clock`);
    assert.equal(game.countries[country.id].aircraft, SUPPORT_INTERVALS.aircraft, `${country.id}: blocked aircraft keeps its ready clock`);
  }
  assert.equal(game.units.length, MAX_WORLD_UNITS);
  const cityBirths = countries.reduce((sum, country) => sum + after.get(country.id)!.ground - beforeMinute.get(country.id)!.ground, 0);
  assert.equal(cityBirths, vacancies, "every slot available at the minute boundary serves a ready city");
  assert.equal(game.cities.filter(city => city.production === 0).length, cityBirths);
  assert.equal(game.cities.filter(city => city.production === CITY_PRODUCTION).length, game.cities.length - cityBirths,
    "the600 limit retains every unserved city's completed timer");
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

test("ready national support retains its clock while full and resumes when no city backlog competes for a vacancy", () => {
  const game = createWorldGame("germany", "peace-support-resume");
  advance(game, CITY_PRODUCTION);
  assert.equal(game.units.length, MAX_WORLD_UNITS);
  assert.equal(game.countries.germany.artillery, SUPPORT_INTERVALS.artillery);
  const nextId = game.nextId;
  advance(game, WORLD_STEP);
  assert.equal(game.nextId, nextId); assert.equal(game.countries.germany.artillery, SUPPORT_INTERVALS.artillery);
  // Model a later valid post-wave snapshot: cities are preparing their next
  // minute, while the previously blocked national support is still ready.
  for (const city of game.cities) city.production = 0;
  game.productionCursor = countries.findIndex(country => country.id === "germany");
  game.units.splice(game.units.findIndex(unit => unit.country === "germany" && isGround(unit.kind)), 1);
  assert.ok(validWorld(game));
  const restored = unpackWorld(JSON.parse(JSON.stringify(packWorld(game)))); assert.ok(restored);
  for (const state of [game, restored]) {
    advance(state, WORLD_STEP);
    assert.equal(state.units.length, MAX_WORLD_UNITS); assert.equal(state.nextId, nextId + 1);
    const recruit = state.units.find(unit => unit.id === nextId)!;
    assert.equal(recruit.country, "germany"); assert.equal(recruit.kind, "artillery");
    assert.equal(state.countries.germany.artillery, 0);
    assert.equal(state.countries.germany.aircraft, SUPPORT_INTERVALS.aircraft, "the second support request still waits for its own vacancy");
    assert.ok(state.cities.every(city => city.production === WORLD_STEP), "support cannot consume city progress");
  }
  assert.deepEqual(restored, game);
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
