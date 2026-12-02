import assert from "node:assert/strict";
import test from "node:test";
import { CITY_PRODUCTION, units } from "../config";
import type { Kind, Point } from "../config";
import { createWorldGame, MAX_WORLD_UNITS, stepWorld, summaryWorld, warBetween, worldLogistics, worldProductionSummary, worldRecruitmentPoint, WORLD_STEP } from "./engine";
import { cities, countries, countryIndexById, cellPoint } from "./geography";
import { packWorld, unpackWorld } from "./online-protocol";
import { validWorld } from "./storage";
import type { WorldGame, WorldUnit } from "./types";

const original = createWorldGame("germany", "world-production-tests", ["germany", "france"]);
function fixture(): WorldGame {
  const game = structuredClone(original);
  game.units = []; game.nextAi = Number.MAX_SAFE_INTEGER;
  return game;
}
function soldier(game: WorldGame, country: string, origin: Point, kind: Kind = "light"): WorldUnit {
  const unit: WorldUnit = { ...origin, id: game.nextId++, country, kind, hp: units[kind].hp,
    cooldown: 1000, stance: "manual", order: { mode: "hold" }, path: [], waypoint: 0,
    replan: 0, nextOrder: 0, pocketed: false };
  game.units.push(unit); return unit;
}
const lightCity = (game: WorldGame, country: string) => game.cities.find(city => city.owner === country && cities.findIndex(atlas => atlas.id === city.id) % 5 !== 0)!;

test("scarce world army vacancies rotate between ready countries and survive a room snapshot", () => {
  const game = fixture(), berlin = lightCity(game, "germany"), paris = lightCity(game, "france");
  const usa = game.cities.find(city => city.owner === "usa")!;
  while (game.units.length < MAX_WORLD_UNITS - 1) soldier(game, "usa", usa);
  berlin.production = CITY_PRODUCTION; paris.production = CITY_PRODUCTION;
  game.productionCursor = countries.findIndex(country => country.id === "germany");
  stepWorld(game, WORLD_STEP);
  assert.equal(game.units.length, MAX_WORLD_UNITS);
  assert.equal(game.units.at(-1)!.country, "germany");
  assert.equal(berlin.production, 0); assert.equal(paris.production, CITY_PRODUCTION);
  assert.equal(worldProductionSummary(game, "france").reason, "world-limit");
  berlin.production = CITY_PRODUCTION;
  const resumed = unpackWorld(JSON.parse(JSON.stringify(packWorld(game))));
  assert.ok(resumed); assert.deepEqual(resumed, game);
  for (const state of [game, resumed]) {
    state.units.splice(state.units.findIndex(unit => unit.country === "usa"), 1);
    stepWorld(state, WORLD_STEP);
    assert.equal(state.units.length, MAX_WORLD_UNITS);
    assert.equal(state.units.at(-1)!.country, "france", "the first country cannot steal the next vacancy");
  }
  assert.deepEqual(resumed, game);
});

test("a ready expensive support request cannot block an affordable city and keeps its own progress", () => {
  const game = fixture(), city = lightCity(game, "germany"), capacity = worldLogistics(game, "germany").capacity;
  // This checks ordinary queue fairness after the country's protected opening
  // ground/artillery deployments have already completed.
  game.countries.germany.recruitmentMilestones = 3;
  while (worldLogistics(game, "germany").used < capacity - 2) soldier(game, "germany", city);
  city.production = CITY_PRODUCTION - WORLD_STEP * 2;
  game.countries.germany.artillery = 60;
  game.countries.germany.productionCursor = cities.length;
  const before = game.nextId;
  stepWorld(game, WORLD_STEP);
  assert.equal(game.nextId, before);
  assert.equal(game.countries.germany.productionCursor, cities.length);
  stepWorld(game, WORLD_STEP);
  assert.equal(city.production, 0);
  assert.equal(game.nextId, before + 1, "ready affordable infantry takes precedence over blocked support");
  assert.equal(game.units.at(-1)!.kind, "light");
  assert.equal(game.countries.germany.artillery, 60);
  const status = worldProductionSummary(game, "germany");
  assert.equal(status.reason, "supply"); assert.equal(status.nextKind, "artillery"); assert.equal(status.neededSupply, 3);
  game.units.splice(0, 2); stepWorld(game, WORLD_STEP);
  assert.equal(game.units.at(-1)!.kind, "artillery"); assert.equal(game.countries.germany.artillery, 0);
  assert.equal(city.production, WORLD_STEP);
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

test("an unaffordable heavy city does not block a later light city or consume its ready clock", () => {
  const game = fixture(), light = lightCity(game, "germany"), heavy = game.cities.find(city => city.owner === "germany" && city !== light)!;
  light.recruit = "light"; heavy.recruit = "heavy";
  light.production = heavy.production = CITY_PRODUCTION;
  game.countries.germany.recruitmentMilestones = 3;
  game.countries.germany.productionCursor = cities.findIndex(city => city.id === heavy.id);
  const capacity = worldLogistics(game, "germany").capacity;
  while (worldLogistics(game, "germany").used < capacity - 1) soldier(game, "germany", light);
  assert.equal(worldProductionSummary(game, "germany").nextKind, "light", "HUD uses the same feasible city selection as production");
  assert.equal(worldProductionSummary(game, "germany").reason, "ready");
  const before = game.nextId; stepWorld(game, WORLD_STEP);
  assert.equal(game.nextId, before + 1); assert.equal(game.units.at(-1)!.kind, "light");
  assert.equal(light.production, 0); assert.equal(heavy.production, CITY_PRODUCTION);
});

test("at600 ready cities wait, then exactly the freed slots recruit cities before any country's support after restore", () => {
  const game = fixture(), usa = game.cities.find(city => city.owner === "usa")!;
  const ready = ["germany", "france"].flatMap(id => game.cities.filter(city => city.owner === id).slice(0, 2));
  for (const state of Object.values(game.countries)) state.recruitmentMilestones = 3;
  for (const city of ready) { city.production = CITY_PRODUCTION; city.recruit = "light"; }
  for (const id of ["germany", "france", "uk"]) {
    game.countries[id].artillery = 60; game.countries[id].aircraft = 10;
  }
  game.productionCursor = countries.findIndex(country => country.id === "uk");
  while (game.units.length < MAX_WORLD_UNITS) soldier(game, "usa", usa);
  const before = game.nextId; stepWorld(game, WORLD_STEP);
  assert.equal(game.nextId, before); assert.equal(game.units.length, MAX_WORLD_UNITS);
  assert.ok(ready.every(city => city.production === CITY_PRODUCTION));
  assert.equal(worldProductionSummary(game, "germany").reason, "world-limit");
  const restored = unpackWorld(JSON.parse(JSON.stringify(packWorld(game)))); assert.ok(restored);
  for (const state of [game, restored]) {
    state.units.splice(0, 3);
    stepWorld(state, WORLD_STEP);
    assert.equal(state.units.length, MAX_WORLD_UNITS); assert.equal(state.nextId, before + 3);
    const newUnits = state.units.filter(unit => unit.id >= before);
    assert.equal(newUnits.length, 3); assert.ok(newUnits.every(unit => unit.kind === "light"));
    assert.deepEqual(new Set(newUnits.map(unit => unit.country)), new Set(["germany", "france"]), "both countries take turns before either repeats");
    assert.equal(state.cities.filter(city => ready.some(source => source.id === city.id) && city.production === 0).length, 3);
    for (const id of ["germany", "france", "uk"]) {
      assert.equal(state.countries[id].artillery, 60); assert.equal(state.countries[id].aircraft, 10);
    }
    stepWorld(state, WORLD_STEP);
    assert.equal(state.nextId, before + 3, "no extra birth while the world is full again");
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

test("captured cities recruit for their new owner and blocked local ground is explicitly reported", () => {
  const game = fixture(), city = lightCity(game, "germany");
  city.production = CITY_PRODUCTION;
  const german = countryIndexById.get("germany")!, french = countryIndexById.get("france")!;
  // Keep only one German recruitment city; other German cities now belong to
  // France. The whole campaign still has a valid, unchanged atlas city list.
  for (const other of game.cities) if (other.owner === "germany" && other !== city) other.owner = "france";
  for (let cell = 0; cell < game.territory.length; cell++) {
    const point = cellPoint(cell);
    if (game.territory[cell] === german && Math.hypot(point.x - city.x, point.y - city.y) < 2) game.territory[cell] = french;
  }
  game.revision++;
  assert.equal(worldProductionSummary(game, "germany").reason, "occupied");
  const before = game.nextId; stepWorld(game, WORLD_STEP);
  assert.equal(game.nextId, before); assert.equal(city.production, CITY_PRODUCTION);
  // Keep Germany alive while the newly isolated French city waits, so this
  // logistics check is not ended by the separate two-player victory rule.
  soldier(game, "germany", game.cities.find(item => item.id === "germany-0")!);
  const waitingId = game.nextId;
  city.owner = "france";
  stepWorld(game, WORLD_STEP);
  assert.equal(game.nextId, waitingId, "an isolated captured city waits for a friendly supply connection");
  assert.equal(city.production, CITY_PRODUCTION);
  game.treaties = [{ kind: "access", a: "germany", b: "france", at: game.elapsed }];
  stepWorld(game, WORLD_STEP);
  assert.equal(game.units.at(-1)!.country, "france"); assert.equal(city.production, 0);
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

test("opening reservations block early aircraft but never block affordable ready cities", () => {
  const game = fixture(), city = lightCity(game, "germany"), capacity = worldLogistics(game, "germany").capacity;
  for (const state of Object.values(game.countries)) state.recruitmentMilestones = 3;
  game.countries.germany.recruitmentMilestones = 0;
  while (worldLogistics(game, "germany").used < capacity - 4) soldier(game, "germany", city);
  game.countries.germany.aircraft = 10;
  const nextId = game.nextId;
  assert.equal(worldProductionSummary(game, "germany").reason, "reserved");
  stepWorld(game, WORLD_STEP);
  assert.equal(game.nextId, nextId); assert.equal(game.countries.germany.aircraft, 10);
  for (const own of game.cities) if (own.owner === "germany") own.production = CITY_PRODUCTION;
  game.countries.germany.artillery = 60;
  stepWorld(game, WORLD_STEP);
  const recruits = game.units.filter(unit => unit.id >= nextId);
  assert.ok(recruits.length > 1);
  assert.ok(recruits.every(unit => unit.kind === "light" || unit.kind === "heavy"));
  assert.equal(game.countries.germany.recruitmentMilestones, 1);
  assert.equal(game.countries.germany.artillery, 60);
  assert.equal(game.countries.germany.aircraft, 10);
  assert.equal(worldLogistics(game, "germany").used, capacity);
});

test("first-deployment slots release after city loss, defeat or locally blocked recruitment", () => {
  for (const release of ["city-loss", "defeat", "blocked"] as const) {
    const game = fixture(), usa = game.cities.find(city => city.owner === "usa")!;
    for (const state of Object.values(game.countries)) state.recruitmentMilestones = 3;
    game.countries.poland.recruitmentMilestones = 2;
    while (game.units.length < MAX_WORLD_UNITS - 1) soldier(game, "usa", usa);
    game.countries.germany.aircraft = 10;
    const nextId = game.nextId;
    assert.equal(worldProductionSummary(game, "germany").reason, "reserved");
    stepWorld(game, WORLD_STEP);
    assert.equal(game.nextId, nextId, release);
    if (release === "city-loss") {
      for (const city of game.cities) if (city.owner === "poland") city.owner = "usa";
    } else if (release === "defeat") game.countries.poland.capitulated = true;
    else {
      const polish = countryIndexById.get("poland")!, american = countryIndexById.get("usa")!;
      game.territory = game.territory.map(owner => owner === polish ? american : owner); game.revision++;
    }
    stepWorld(game, WORLD_STEP);
    assert.equal(game.units.length, MAX_WORLD_UNITS, release);
    assert.equal(game.units.find(unit => unit.id === nextId)?.country, "germany", release);
    assert.equal(game.units.find(unit => unit.id === nextId)?.kind, "aircraft", release);
    assert.equal(game.countries.germany.aircraft, 0, release);
  }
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
