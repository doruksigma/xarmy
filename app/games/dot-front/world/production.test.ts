import assert from "node:assert/strict";
import test from "node:test";
import { CITY_PRODUCTION, units } from "../config";
import type { Kind, Point } from "../config";
import { createWorldGame, MAX_COUNTRY_UNITS, stepWorld, summaryWorld, warBetween, worldLogistics, worldProductionSummary, worldRecruitmentPoint, WORLD_STEP } from "./engine";
import { cities, countries, countryIndexById, cellPoint } from "./geography";
import { packWorld, unpackWorld } from "./online-protocol";
import { validWorld } from "./storage";
import { offerTreaty } from "./treaties";
import { worldPositionSupplied } from "./logistics";
import type { WorldGame, WorldUnit } from "./types";

const original = createWorldGame("germany", "world-production-tests", ["germany", "france"]);
function fixture(): WorldGame {
  const game = structuredClone(original);
  game.units = []; game.nextAi = Number.MAX_SAFE_INTEGER;
  return game;
}
function soldier(game: WorldGame, country: string, origin: Point, kind: Kind = "light"): WorldUnit {
  const unit: WorldUnit = { x: origin.x, y: origin.y, id: game.nextId++, country, kind, hp: units[kind].hp,
    cooldown: 1000, stance: "manual", order: { mode: "hold" }, path: [], waypoint: 0,
    replan: 0, nextOrder: 0, pocketed: false };
  game.units.push(unit); return unit;
}
const lightCity = (game: WorldGame, country: string) => game.cities.find(city => city.owner === country && cities.findIndex(atlas => atlas.id === city.id) % 5 !== 0)!;

test("a full foreign country cannot consume another country's city allowance", () => {
  const game = fixture(), berlin = lightCity(game, "germany"), paris = lightCity(game, "france");
  const usa = game.cities.find(city => city.owner === "usa")!;
  while (game.units.length < MAX_COUNTRY_UNITS) soldier(game, "usa", usa);
  berlin.production = paris.production = CITY_PRODUCTION;
  stepWorld(game, WORLD_STEP);
  assert.equal(game.units.length, MAX_COUNTRY_UNITS + 2);
  assert.equal(game.units.filter(unit => unit.country === "usa").length, MAX_COUNTRY_UNITS);
  assert.equal(berlin.production, 0); assert.equal(paris.production, 0);
  assert.equal(worldProductionSummary(game, "germany").countryUsed, 1);
  assert.equal(worldProductionSummary(game, "usa").reason, "country-limit");
});

test("legacy numeric supply costs cannot block ready city recruits below the country's army limit", () => {
  const game = fixture(), light = lightCity(game, "germany"), heavy = game.cities.find(city => city.owner === "germany" && city !== light)!;
  light.recruit = "light"; heavy.recruit = "heavy";
  light.production = heavy.production = CITY_PRODUCTION;
  const oldCapacity = worldLogistics(game, "germany").capacity;
  while (game.units.length < oldCapacity + 10) soldier(game, "germany", light);
  game.countries.germany.productionCursor = cities.findIndex(city => city.id === heavy.id);
  assert.equal(worldProductionSummary(game, "germany").nextKind, "heavy");
  assert.equal(worldProductionSummary(game, "germany").reason, "ready");
  const before = game.nextId; stepWorld(game, WORLD_STEP);
  assert.equal(game.nextId, before + 2);
  assert.deepEqual(game.units.filter(unit => unit.id >= before).map(unit => unit.kind), ["heavy", "light"]);
  assert.equal(light.production, 0); assert.equal(heavy.production, 0);
});

test("all affordable ready cities recruit once at their exact minute boundary when room remains", () => {
  const game = fixture(), own = game.cities.filter(city => city.owner === "germany");
  game.elapsed = CITY_PRODUCTION - WORLD_STEP;
  for (const city of own) city.production = game.elapsed;
  const before = game.nextId;
  stepWorld(game, WORLD_STEP / 2);
  assert.equal(game.nextId, before, "59.95 seconds is not a completed minute");
  stepWorld(game, WORLD_STEP / 2);
  assert.equal(game.nextId, before + own.length);
  assert.equal(game.units.filter(unit => unit.country === "germany").length, own.length);
  assert.ok(own.every(city => city.production === 0));
  stepWorld(game, WORLD_STEP);
  assert.equal(game.nextId, before + own.length, "the completed wave cannot run twice on the following frame");
  assert.ok(own.every(city => city.production === WORLD_STEP));
});

test("a legacy600-world snapshot resumes every ready city's actual birth instead of retaining a shared cap", () => {
  const game = createWorldGame("germany", "legacy600-all-city-resume");
  let cursor = 0;
  while (game.units.length < 600) {
    const city = game.cities[cursor++ % game.cities.length];
    const point = worldRecruitmentPoint(game, city.owner, city); assert.ok(point);
    soldier(game, city.owner, point);
  }
  game.elapsed = 60;
  for (const city of game.cities) city.production = CITY_PRODUCTION;
  for (const state of Object.values(game.countries)) { state.artillery = 60; state.aircraft = 10; state.recruitmentMilestones = 3; }
  assert.ok(validWorld(game));
  const restored = unpackWorld(JSON.parse(JSON.stringify(packWorld(game)))); assert.ok(restored);
  const nextId = restored.nextId; stepWorld(restored, WORLD_STEP);
  assert.equal(restored.cities.filter(city => city.production === 0).length, 909);
  const born = restored.units.filter(unit => unit.id >= nextId && (unit.kind === "light" || unit.kind === "heavy"));
  assert.equal(born.length, 909, "each completed city clock corresponds to a real new entity");
  assert.equal(born.filter(unit => unit.country === "germany").length, 35);
  assert.equal(born.filter(unit => unit.country === "ussr").length, 76);
  assert.ok(restored.units.length > 600); assert.ok(validWorld(restored));
});

test("a country's600 ready cities wait independently and use exactly its freed slots after restore", () => {
  const game = fixture(), german = game.cities.filter(city => city.owner === "germany").slice(0, 3), french = lightCity(game, "france");
  for (const city of german) { city.production = CITY_PRODUCTION; city.recruit = "heavy"; }
  french.production = CITY_PRODUCTION;
  game.countries.germany.artillery = 60; game.countries.germany.aircraft = 10;
  while (game.units.length < MAX_COUNTRY_UNITS) soldier(game, "germany", german[0]);
  const before = game.nextId; stepWorld(game, WORLD_STEP);
  assert.equal(game.units.filter(unit => unit.country === "germany").length, MAX_COUNTRY_UNITS);
  assert.equal(game.nextId, before + 1, "France still recruits while Germany is full");
  assert.ok(german.every(city => city.production === CITY_PRODUCTION));
  assert.equal(french.production, 0);
  assert.equal(worldProductionSummary(game, "germany").reason, "country-limit");
  const restored = unpackWorld(JSON.parse(JSON.stringify(packWorld(game)))); assert.ok(restored);
  for (const state of [game, restored]) {
    state.units.splice(0, 2);
    const nextId = state.nextId;
    stepWorld(state, WORLD_STEP);
    assert.equal(state.units.filter(unit => unit.country === "germany").length, MAX_COUNTRY_UNITS);
    assert.equal(state.nextId, nextId + 2);
    assert.ok(state.units.filter(unit => unit.id >= nextId).every(unit => unit.country === "germany" && unit.kind === "heavy"));
    assert.equal(state.cities.filter(city => german.some(source => source.id === city.id) && city.production === 0).length, 2);
    assert.equal(state.countries.germany.artillery, 60); assert.equal(state.countries.germany.aircraft, 10);
    stepWorld(state, WORLD_STEP);
    assert.equal(state.nextId, nextId + 2, "a full country cannot overproduce on the next frame");
  }
  assert.deepEqual(restored, game);
});

test("support can use another owned rear city when the capital's local ground has fallen", () => {
  const game = fixture(), capital = game.cities.find(city => city.id === countries.find(country => country.id === "germany")!.capital)!;
  const german = countryIndexById.get("germany")!, polish = countryIndexById.get("poland")!;
  for (let cell = 0; cell < game.territory.length; cell++) {
    const point = cellPoint(cell);
    if (game.territory[cell] === german && Math.hypot(point.x - capital.x, point.y - capital.y) < 2) game.territory[cell] = polish;
  }
  game.revision++;
  assert.equal(worldRecruitmentPoint(game, "germany", capital), null);
  game.countries.germany.artillery = 60;
  stepWorld(game, WORLD_STEP);
  const recruit = game.units.find(unit => unit.country === "germany" && unit.kind === "artillery");
  assert.ok(recruit, "an unusable capital must not block all other local rear cities");
  assert.ok(Math.hypot(recruit.x - capital.x, recruit.y - capital.y) > 2);
  assert.equal(game.countries.germany.artillery, 0);
});

test("a newly captured isolated city resets its minute then spawns a local unsupplied garrison", () => {
  const game = fixture(), city = game.cities.find(city => city.owner === "poland" && city.id !== "poland-0")!;
  game.wars = [{ a: "germany", b: "poland", at: 0 }];
  soldier(game, "germany", city);
  city.capturing = "germany"; city.progress = 23.8; city.production = 17; city.recruit = "artillery";
  stepWorld(game, WORLD_STEP); stepWorld(game, WORLD_STEP);
  assert.equal(city.owner, "germany"); assert.equal(city.production, 0); assert.equal(city.recruit, undefined);
  assert.ok(offerTreaty(game, "germany", "poland", "peace"));
  assert.equal(game.wars.length, 0);
  const point = worldRecruitmentPoint(game, "germany", city); assert.ok(point);
  assert.equal(worldPositionSupplied(game, "germany", point), false);
  for (let tick = 0; tick < 599; tick++) stepWorld(game, WORLD_STEP);
  assert.ok(Math.abs(city.production - 59.9) < 1e-6);
  const nextId = game.nextId; stepWorld(game, WORLD_STEP);
  assert.equal(city.production, 0);
  const recruit = game.units.find(unit => unit.id >= nextId && unit.country === "germany" && Math.hypot(unit.x - city.x, unit.y - city.y) <= 2.21);
  assert.ok(recruit, "the captured city's own sixty-second clock creates its local garrison");
  assert.equal(worldPositionSupplied(game, "germany", recruit), false, "recruitment cannot invent a new national supply root");
});

test("a city without locally owned ground waits without spawning in a distant colony", () => {
  const game = fixture(), city = lightCity(game, "germany"); city.production = CITY_PRODUCTION;
  const german = countryIndexById.get("germany")!, french = countryIndexById.get("france")!;
  for (let cell = 0; cell < game.territory.length; cell++) {
    const point = cellPoint(cell);
    if (game.territory[cell] === german && Math.hypot(point.x - city.x, point.y - city.y) < 2) game.territory[cell] = french;
  }
  game.revision++;
  assert.equal(worldRecruitmentPoint(game, "germany", city), null);
  const before = game.nextId; stepWorld(game, WORLD_STEP);
  assert.equal(game.nextId, before); assert.equal(city.production, CITY_PRODUCTION);
  assert.equal(worldProductionSummary(game, "germany").reason, "occupied");
});

test("local recruitment checks a bounded neighborhood instead of searching distant colonies", () => {
  const game = fixture(), paris = game.cities.find(city => city.owner === "france")!;
  let cellsRead = 0;
  game.territory = new Proxy(game.territory, { get(target, property) {
    if (typeof property === "string" && /^\d+$/.test(property)) cellsRead++;
    return Reflect.get(target, property, target);
  } });
  assert.equal(worldRecruitmentPoint(game, "germany", paris), null);
  assert.ok(cellsRead <= 26, `${cellsRead} cells inspected; recruitment must remain a local operation`);
});

test("legacy campaigns accept absent recruitment state and reject invalid optional cursors or milestones", () => {
  const legacy = fixture(); assert.ok(validWorld(legacy));
  for (const bad of [-1, .5, NaN, countries.length, undefined]) {
    const game = structuredClone(legacy); game.productionCursor = bad;
    assert.equal(validWorld(game), false);
  }
  for (const bad of [-1, .5, NaN, cities.length + 2, undefined]) {
    const game = structuredClone(legacy); game.countries.germany.productionCursor = bad;
    assert.equal(validWorld(game), false);
  }
  for (const bad of [-1, .5, NaN, 4, undefined]) {
    const game = structuredClone(legacy); game.countries.germany.recruitmentMilestones = bad;
    assert.equal(validWorld(game), false);
  }
  const current = structuredClone(legacy); current.productionCursor = countries.length - 1;
  current.countries.germany.productionCursor = cities.length + 1;
  current.countries.germany.recruitmentMilestones = 3;
  assert.ok(validWorld(current)); assert.deepEqual(unpackWorld(JSON.parse(JSON.stringify(packWorld(current)))), current);
  assert.equal(worldProductionSummary(legacy, "uk").reason, "recruiting");
});

test("paused legacy surrenders do not show fallen countries as active diplomatic enemies", () => {
  const game = fixture();
  game.countries.poland.capitulated = true;
  game.wars = [{ a: "germany", b: "poland", at: 0 }];
  assert.equal(warBetween(game, "germany", "poland"), false);
  assert.deepEqual(summaryWorld(game).wars, []);
  assert.equal(worldProductionSummary(game, "poland").reason, "capitulated");
});

test("automatic support reserves slots for the entire next city wave inside its own country", () => {
  const game = fixture(), own = game.cities.filter(city => city.owner === "germany");
  while (game.units.length < MAX_COUNTRY_UNITS - own.length - 1) soldier(game, "germany", own[0]);
  game.countries.germany.aircraft = 10;
  const first = game.nextId;
  assert.equal(worldProductionSummary(game, "germany").reason, "reserved");
  stepWorld(game, WORLD_STEP); assert.equal(game.nextId, first);
  game.countries.germany.artillery = 60;
  stepWorld(game, WORLD_STEP);
  assert.equal(game.nextId, first + 1); assert.equal(game.units.at(-1)!.kind, "artillery");
  assert.equal(game.countries.germany.aircraft, 10);
  for (const city of own) city.production = CITY_PRODUCTION;
  stepWorld(game, WORLD_STEP);
  assert.equal(game.units.filter(unit => unit.country === "germany").length, MAX_COUNTRY_UNITS);
  assert.ok(own.every(city => city.production === 0));
  assert.equal(game.countries.germany.aircraft, 10, "automatic aircraft cannot steal a city-wave slot");
});

test("fogged support recruitment ignores hidden enemies and changes its rear city only after discovery", async () => {
  const { worldPointVisible, worldUnitVisible } = await import("./visibility");
  const { worldPositionSupplied } = await import("./logistics");
  const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
  // Include an AI producer as well as the host: using game.player's sight for
  // every country would incorrectly reveal the host's own army to Poland.
  for (const producer of ["germany", "poland"]) {
    const enemyCountry = producer === "germany" ? "poland" : "germany";
    const baseline = fixture(); baseline.options = { difficulty: "normal", fog: true };
    baseline.wars = [{ a: producer, b: enemyCountry, at: 0 }];
    baseline.countries[producer].artillery = 60;
    const capital = baseline.cities.find(city => city.id === countries.find(country => country.id === producer)!.capital)!;
    const capitalPoint = worldRecruitmentPoint(baseline, producer, capital)!;
    const local = baseline.cities.filter(city => {
      if (city.owner !== producer) return false;
      const point = worldRecruitmentPoint(baseline, producer, city);
      return point && worldPositionSupplied(baseline, producer, point);
    });
    const candidates = baseline.cities.filter(city => city.owner === enemyCountry).flatMap(city => {
      const point = worldRecruitmentPoint(baseline, enemyCountry, city);
      if (!point || worldPointVisible(baseline, producer, point) || distance(point, capitalPoint) <= 16) return [];
      const rear = local.filter(own => distance(own, point) >= 8)
        .sort((a, b) => distance(a, point) - distance(b, point) || a.id.localeCompare(b.id))[0];
      return rear && rear.id !== capital.id ? [{ point, rear }] : [];
    });
    assert.ok(candidates.length, `${producer}: real atlas has a hidden contact that would change rear-city ranking`);
    const { point, rear } = candidates[0];
    const hidden = structuredClone(baseline), discovered = structuredClone(baseline);
    const hiddenEnemy = soldier(hidden, enemyCountry, point);
    const discoveredEnemy = soldier(discovered, enemyCountry, point);
    soldier(discovered, producer, { x: point.x, y: point.y + 6 }, "aircraft");
    assert.equal(worldUnitVisible(hidden, producer, hiddenEnemy), false);
    assert.equal(worldUnitVisible(discovered, producer, discoveredEnemy), true, "a real friendly scout reveals the contact");
    const expectedRearPoint = worldRecruitmentPoint(discovered, producer, rear)!;
    const recruits = [baseline, hidden, discovered].map(game => {
      const nextId = game.nextId; stepWorld(game, WORLD_STEP);
      const recruit = game.units.find(unit => unit.id >= nextId && unit.country === producer && unit.kind === "artillery");
      assert.ok(recruit); assert.equal(game.countries[producer].artillery, 0);
      return { x: recruit.x, y: recruit.y, kind: recruit.kind };
    });
    assert.deepEqual(recruits[1], recruits[0], `${producer}: an unseen army cannot redirect support recruitment`);
    assert.ok(distance(recruits[0], capitalPoint) < .01, "without a known threat the capital remains the default");
    assert.ok(distance(recruits[2], expectedRearPoint) < .01, "a discovered threat activates the actual rear-city ranking");
    assert.notDeepEqual(recruits[2], recruits[0]);
  }
});
