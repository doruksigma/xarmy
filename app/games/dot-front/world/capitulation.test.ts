import assert from "node:assert/strict";
import test from "node:test";
import { CAPITULATION_LOSS_PERCENT, units } from "../config";
import { WORLD_AIRCRAFT_DECAY, worldUnitStats } from "./combat";
import type { Kind, Point } from "../config";
import { resolveWorldCapitulations } from "./capitulation";
import { countryAlive, createWorldGame, issueWorldMove, monthlyWars, stepWorld, summaryWorld, warBetween, worldRecruitmentPoint, WORLD_STEP } from "./engine";
import { CELL, cellPoint, COLS, countryIndexById, initialOwners, ownerAt } from "./geography";
import { packWorld, unpackWorld } from "./online-protocol";
import { validWorld } from "./storage";
import { worldPositionSupplied, worldSupplied } from "./logistics";
import type { WorldGame, WorldUnit } from "./types";

const original = createWorldGame("france", "capitulation-tests");
const index = (country: string) => countryIndexById.get(country)!;
const homeland = (country: string) => Array.from(initialOwners.keys()).filter(cell => initialOwners[cell] === index(country));
const germanHome = homeland("germany"), polishHome = homeland("poland");
const threshold = (cells: readonly number[]) => Math.ceil(cells.length * CAPITULATION_LOSS_PERCENT / 100);

function fixture(): WorldGame {
  const game = structuredClone(original);
  game.units = []; game.nextAi = Number.MAX_SAFE_INTEGER;
  game.wars = [{ a: "germany", b: "france", at: 0 }];
  return game;
}
function occupy(game: WorldGame, cells: readonly number[], country: string) {
  for (const cell of cells) game.territory[cell] = index(country);
  game.revision++;
}
function army(game: WorldGame, country: string, point: Point, kind: Kind = "light"): WorldUnit {
  const unit: WorldUnit = { ...point, id: game.nextId++, country, kind, hp: worldUnitStats(kind).hp,
    cooldown: 1000, stance: "manual", order: { mode: "hold" }, path: [], waypoint: 0,
    replan: 0, nextOrder: 0, pocketed: false };
  game.units.push(unit); return unit;
}

test("70% uses original land cells exactly, excludes sea and cannot be offset by foreign conquests", () => {
  const game = fixture(), limit = threshold(germanHome), berlin = game.cities.find(city => city.id === "germany-0")!;
  const ground = army(game, "germany", berlin), plane = army(game, "germany", berlin, "aircraft");
  const foreign = homeland("france").slice(0, 300);
  occupy(game, foreign, "germany");
  occupy(game, germanHome.slice(0, limit - 1), "france");
  assert.deepEqual(resolveWorldCapitulations(game), []);
  assert.equal(game.countries.germany.capitulated, undefined);
  assert.ok(countryAlive(game, "germany"));
  occupy(game, [germanHome[limit - 1]], "france");
  assert.deepEqual(resolveWorldCapitulations(game), ["germany"]);
  assert.equal(game.countries.germany.capitulated, true);
  assert.equal(countryAlive(game, "germany"), false);
  assert.equal(ground.hp, 0); assert.equal(plane.hp, 0);
  assert.equal(game.countries.germany.losses, 2);
  assert.ok(!game.units.some(unit => unit.country === "germany"));
  assert.ok(!game.cities.some(city => city.owner === "germany"));
  assert.ok(germanHome.every(cell => game.territory[cell] === index("france")));
  assert.ok(foreign.every(cell => game.territory[cell] === index("france")));
  assert.ok(initialOwners.every((owner, cell) => Boolean(owner) === Boolean(game.territory[cell])), "land/sea mask is immutable");
  const losses = game.countries.germany.losses, events = game.events.length;
  assert.deepEqual(resolveWorldCapitulations(game), []);
  assert.equal(game.countries.germany.losses, losses); assert.equal(game.events.length, events);
  assert.equal(validWorld(game), true);
});

test("the largest surviving homeland occupier receives the surrender, while other conquests stay owned", () => {
  const game = fixture(); game.wars.push({ a: "germany", b: "poland", at: 0 });
  const limit = threshold(germanHome), split = Math.ceil(limit * .6);
  occupy(game, germanHome.slice(0, split), "france");
  occupy(game, germanHome.slice(split, limit), "poland");
  const city = game.cities.find(item => item.id === "germany-0")!;
  city.production = 59; city.capturing = "poland"; city.progress = 7;
  resolveWorldCapitulations(game);
  assert.equal(city.owner, "france"); assert.equal(city.production, 0);
  assert.equal(city.capturing, null); assert.equal(city.progress, 0);
  assert.ok(germanHome.slice(split, limit).every(cell => game.territory[cell] === index("poland")));
  assert.ok(germanHome.slice(limit).every(cell => game.territory[cell] === index("france")));
});

test("equal occupier shares choose the same atlas-order beneficiary regardless of war order", () => {
  const game = fixture(); game.wars.push({ a: "germany", b: "poland", at: 0 });
  const half = Math.ceil(threshold(germanHome) / 2);
  occupy(game, germanHome.slice(0, half), "france");
  occupy(game, germanHome.slice(half, half * 2), "poland");
  const reversed = structuredClone(game); reversed.wars.reverse();
  resolveWorldCapitulations(game); resolveWorldCapitulations(reversed);
  const expected = index("france") < index("poland") ? "france" : "poland";
  assert.equal(game.cities.find(city => city.id === "germany-0")!.owner, expected);
  assert.deepEqual(game.territory, reversed.territory);
});

test("a smaller surviving occupier takes priority over a larger simultaneously defeated occupier", () => {
  const game = fixture(); game.wars.push({ a: "germany", b: "poland", at: 0 });
  const limit = threshold(germanHome), split = Math.floor(limit * .2);
  occupy(game, germanHome.slice(0, split), "france");
  occupy(game, germanHome.slice(split, limit), "poland");
  occupy(game, polishHome.slice(0, threshold(polishHome)), "germany");
  assert.deepEqual(resolveWorldCapitulations(game), ["germany", "poland"]);
  assert.ok(game.countries.germany.capitulated); assert.ok(game.countries.poland.capitulated);
  assert.ok(!game.cities.some(city => ["germany", "poland"].includes(city.owner)), "fallen conqueror's annexations pass to its surviving successor");
  assert.ok(germanHome.slice(limit).every(cell => game.territory[cell] === index("france")));
  assert.ok(polishHome.every(cell => game.territory[cell] === index("france")));
});

test("both online humans capitulate in one step and see a draw before any production can rescue them", () => {
  const game = fixture(); game.player = "germany"; game.humanCountries = ["germany", "poland"];
  game.wars = [{ a: "germany", b: "poland", at: 0 }];
  for (const country of ["germany", "poland"]) {
    const city = game.cities.find(item => item.owner === country)!;
    army(game, country, city); city.production = 60;
    game.countries[country].aircraft = 10; game.countries[country].artillery = 60;
  }
  occupy(game, germanHome.slice(0, threshold(germanHome)), "poland");
  occupy(game, polishHome.slice(0, threshold(polishHome)), "germany");
  const before = game.nextId; stepWorld(game, WORLD_STEP);
  assert.equal(game.result, "draw"); assert.equal(game.nextId, before);
  assert.equal(summaryWorld(game, new Set(), "germany").result, "draw");
  assert.equal(summaryWorld(game, new Set(), "poland").result, "draw");
  assert.equal(countryAlive(game, "germany"), false); assert.equal(countryAlive(game, "poland"), false);
  assert.equal(game.units.length, 0);
  const restored = unpackWorld(packWorld(game));
  assert.ok(restored); assert.equal(restored.result, "draw");
  assert.equal(restored.countries.germany.capitulated, true);
  assert.equal(restored.countries.poland.capitulated, true);
});

test("online capitulation produces mirrored host and guest victory/defeat, including after snapshot restore", () => {
  for (const loser of ["germany", "poland"]) {
    const winner = loser === "germany" ? "poland" : "germany", game = fixture();
    game.player = "germany"; game.humanCountries = ["germany", "poland"];
    game.wars = [{ a: "germany", b: "poland", at: 0 }];
    const home = loser === "germany" ? germanHome : polishHome;
    occupy(game, home.slice(0, threshold(home)), winner);
    army(game, loser, game.cities.find(city => city.owner === loser)!);
    stepWorld(game, WORLD_STEP);
    assert.equal(summaryWorld(game, new Set(), loser).result, "lost");
    assert.equal(summaryWorld(game, new Set(), winner).result, "won");
    const restored = unpackWorld(packWorld(game)); assert.ok(restored);
    assert.equal(summaryWorld(restored, new Set(), loser).result, "lost");
    assert.equal(summaryWorld(restored, new Set(), winner).result, "won");
  }
});

test("mutually fallen AI countries cannot revive, and peaceful survivors can route into and capture their land and cities", () => {
  const game = fixture(); game.wars = [{ a: "germany", b: "poland", at: 0 }];
  occupy(game, germanHome.slice(0, threshold(germanHome)), "poland");
  occupy(game, polishHome.slice(0, threshold(polishHome)), "germany");
  resolveWorldCapitulations(game);
  let pair: [number, number] | undefined;
  for (let cell = 0; cell < initialOwners.length && !pair; cell++) {
    if (initialOwners[cell] !== index("france")) continue;
    for (const neighbor of [cell % COLS ? cell - 1 : -1, cell % COLS + 1 < COLS ? cell + 1 : -1, cell - COLS, cell + COLS]) {
      if (neighbor >= 0 && neighbor < initialOwners.length && initialOwners[neighbor] === index("germany")) { pair = [cell, neighbor]; break; }
    }
  }
  assert.ok(pair);
  const scout = army(game, "france", cellPoint(pair[0]));
  assert.equal(issueWorldMove(game, [scout.id], cellPoint(pair[1])), true);
  const berlin = game.cities.find(city => city.id === "germany-0")!;
  Object.assign(scout, { x: berlin.x, y: berlin.y, order: { mode: "hold" }, path: [], waypoint: 0 });
  stepWorld(game, WORLD_STEP);
  assert.equal(ownerAt(game.territory, berlin), index("france"));
  assert.equal(berlin.capturing, "france"); assert.equal(berlin.progress, WORLD_STEP);
  assert.equal(game.result, null); assert.equal(game.wars.length, 0, "ended wars are removed and occupation does not forge a new declaration");
  const restored = unpackWorld(packWorld(game)); assert.ok(restored, "peaceful capture of fallen ownership is save/network valid");
  const restoredBerlin = restored.cities.find(city => city.id === "germany-0")!;
  restoredBerlin.progress = 23.95; stepWorld(restored, WORLD_STEP);
  assert.equal(restoredBerlin.owner, "france");
  assert.ok(!restored.units.some(unit => ["germany", "poland"].includes(unit.country)));
  assert.ok(!monthlyWars(restored).some(war => [war.a, war.b].some(country => ["germany", "poland"].includes(country))));
  assert.equal(validWorld(restored), true);
});

test("legacy zero-money armies keep health and production, while aircraft only pay their natural decay", () => {
  const game = fixture(); game.player = "germany"; game.wars = []; game.elapsed = 2;
  const berlin = game.cities.find(city => city.id === "germany-0")!;
  for (const city of game.cities) if (city.owner === "germany" && city !== berlin) city.owner = "france";
  game.countries.germany.money = 0; game.countries.germany.shortage = 2;
  for (let i = 0; i < 20; i++) army(game, "germany", berlin, "artillery");
  const plane = army(game, "germany", berlin, "aircraft");
  for (let i = 0; i < 10; i++) stepWorld(game, WORLD_STEP);
  assert.ok(game.units.filter(unit => unit.kind === "artillery").every(unit => unit.hp === units.artillery.hp));
  assert.ok(Math.abs(plane.hp - (worldUnitStats("aircraft").hp - WORLD_AIRCRAFT_DECAY)) < 1e-8);
  assert.equal(game.countries.germany.money, 0); assert.equal(game.countries.germany.shortage, 0);
  assert.ok(berlin.production > .99); assert.equal(summaryWorld(game).result, null);
  assert.ok(!("money" in summaryWorld(game))); assert.ok(!("upkeep" in summaryWorld(game)));
});

test("capitulation remains optional for legacy snapshots and invalid markers or revived formations are rejected", () => {
  const game = fixture(); assert.equal(validWorld(game), true);
  const invalid = structuredClone(game); Object.assign(invalid.countries.germany, { capitulated: "true" });
  assert.equal(validWorld(invalid), false);
  game.countries.germany.capitulated = true;
  army(game, "germany", game.cities.find(city => city.id === "germany-0")!);
  assert.equal(validWorld(game), false);
});

test("surrender removes only ended wars and justifications, invalidates diplomacy and clears dead attack targets", () => {
  const game = fixture();
  game.wars.push({ a: "france", b: "italy", at: 0 });
  game.justifications = [{ from: "germany", to: "poland", started: 0, readyAt: 30 },
    { from: "italy", to: "france", started: 0, readyAt: 30 }];
  const german = army(game, "germany", game.cities.find(city => city.owner === "germany")!);
  const french = army(game, "france", game.cities.find(city => city.owner === "france")!);
  french.order = { mode: "attack", target: german.id }; french.path = [{ x: french.x, y: french.y }];
  assert.equal(warBetween(game, "france", "germany"), true, "prime the diplomacy cache before surrender");
  occupy(game, germanHome.slice(0, threshold(germanHome)), "france");
  resolveWorldCapitulations(game);
  assert.deepEqual(game.wars, [{ a: "france", b: "italy", at: 0 }]);
  assert.deepEqual(game.justifications, [{ from: "italy", to: "france", started: 0, readyAt: 30 }]);
  assert.equal(warBetween(game, "france", "germany"), false);
  assert.deepEqual(summaryWorld(game).wars, ["italy"]);
  assert.deepEqual(french.order, { mode: "hold" }); assert.deepEqual(french.path, []);
  const restored = unpackWorld(packWorld(game)); assert.ok(restored);
  assert.deepEqual(summaryWorld(restored).wars, ["italy"]);
});

test("already capitulated legacy countries transfer residual land, foreign holdings and cities once, then leave the war list", () => {
  const game = fixture(), berlin = game.cities.find(city => city.id === "germany-0")!;
  const colony = game.cities.find(city => city.owner === "poland")!;
  const colonyCell = Math.floor(colony.y / CELL) * COLS + Math.floor(colony.x / CELL);
  occupy(game, germanHome.slice(0, threshold(germanHome)), "france");
  occupy(game, [colonyCell], "germany"); colony.owner = "germany";
  game.countries.germany.capitulated = true; game.countries.germany.losses = 7;
  assert.ok(validWorld(game), "published legacy snapshots with old war records remain accepted");
  const events = game.events.length;
  assert.deepEqual(resolveWorldCapitulations(game), [], "repair is not a second defeat event");
  assert.ok(!game.territory.includes(index("germany")));
  assert.equal(berlin.owner, "france"); assert.equal(colony.owner, "france");
  assert.equal(game.wars.length, 0); assert.equal(game.countries.germany.losses, 7);
  assert.equal(game.events.length, events);
  const completed = structuredClone(game);
  resolveWorldCapitulations(game); assert.deepEqual(game, completed);
  const restored = unpackWorld(packWorld(game)); assert.ok(restored);
  stepWorld(restored, WORLD_STEP);
  assert.ok(!restored.territory.includes(index("germany"))); assert.equal(restored.wars.length, 0);
});

test("a partially repaired save with no old war record recovers a clear surviving conqueror, without peace-time annexations", () => {
  const game = fixture(); game.wars = [];
  occupy(game, germanHome.slice(0, threshold(germanHome)), "france");
  assert.deepEqual(resolveWorldCapitulations(game), [], "ownership edits alone do not start a peaceful surrender");
  assert.ok(game.territory.includes(index("germany")));
  game.countries.germany.capitulated = true;
  resolveWorldCapitulations(game);
  assert.ok(!game.territory.includes(index("germany")));
  assert.ok(!game.cities.some(city => city.owner === "germany"));
  assert.equal(game.wars.length, 0);
});

test("an enemy with no cities and no living armies surrenders its residual land even below the territorial threshold", () => {
  const game = fixture();
  for (const city of game.cities) if (city.owner === "germany") city.owner = "france";
  // A neutral holder of the capital isolates elimination from the separate
  // hostile-capital trigger; France still holds the other conquered cities.
  game.cities.find(city => city.id === "germany-0")!.owner = "poland";
  assert.ok(germanHome.every(cell => game.territory[cell] === index("germany")));
  assert.equal(countryAlive(game, "germany"), false);
  assert.deepEqual(resolveWorldCapitulations(game), ["germany"]);
  assert.ok(!game.territory.includes(index("germany")));
  assert.equal(game.wars.length, 0); assert.ok(validWorld(game));
  assert.match(game.events[0].text, /bütün şehirlerini ve ordularını/);
});

test("a surrendered city follows its actual surviving occupier so another conqueror's land cannot block recruitment", () => {
  const game = fixture(); game.wars.push({ a: "germany", b: "poland", at: 0 });
  const berlin = game.cities.find(city => city.id === "germany-0")!;
  const cell = Math.floor(berlin.y / CELL) * COLS + Math.floor(berlin.x / CELL);
  assert.equal(initialOwners[cell], index("germany"));
  occupy(game, germanHome.filter(home => home !== cell).slice(0, threshold(germanHome)), "france");
  occupy(game, [cell], "poland");
  resolveWorldCapitulations(game);
  assert.equal(ownerAt(game.territory, berlin), index("poland"));
  assert.equal(berlin.owner, "poland"); assert.equal(berlin.production, 0);
  assert.ok(!game.cities.some(city => city.owner === "germany"));
  assert.ok(validWorld(game));
});

test("legacy city ownership repair also follows a surviving local occupier after the old wars were already removed", () => {
  const game = fixture(); game.wars = [];
  const berlin = game.cities.find(city => city.id === "germany-0")!;
  const cell = Math.floor(berlin.y / CELL) * COLS + Math.floor(berlin.x / CELL);
  occupy(game, germanHome.filter(home => home !== cell).slice(0, threshold(germanHome)), "france");
  occupy(game, [cell], "poland"); game.countries.germany.capitulated = true;
  resolveWorldCapitulations(game);
  assert.equal(berlin.owner, "poland"); assert.equal(ownerAt(game.territory, berlin), index("poland"));
  assert.equal(game.wars.length, 0); assert.ok(validWorld(game));
});

test("repeated checks of a repaired peace state preserve collections without country-pair allocations or atlas reads", () => {
  const game = fixture();
  for (let i = 0; i < 20; i++) army(game, "france", game.cities.find(city => city.owner === "france")!);
  occupy(game, germanHome.slice(0, threshold(germanHome)), "france");
  resolveWorldCapitulations(game);
  let atlasReads = 0;
  game.territory = new Proxy(game.territory, { get(target, property) {
    if (typeof property === "string" && /^\d+$/.test(property)) atlasReads++;
    return Reflect.get(target, property, target);
  } });
  resolveWorldCapitulations(game); // The replaced atlas is observed once.
  const reads = atlasReads, references = { units: game.units, wars: game.wars, justifications: game.justifications,
    territory: game.territory, cities: game.cities, countries: game.countries, events: game.events };
  const constructors = [globalThis.Uint8Array, globalThis.Uint16Array, globalThis.Uint32Array] as const;
  let matrixAllocations = 0;
  const countAllocation = { construct(target: typeof Uint8Array | typeof Uint16Array | typeof Uint32Array, args: unknown[]) {
    if (typeof args[0] === "number" && args[0] > 1000) matrixAllocations++;
    return Reflect.construct(target, args);
  } };
  try {
    globalThis.Uint8Array = new Proxy<typeof Uint8Array>(constructors[0], countAllocation);
    globalThis.Uint16Array = new Proxy<typeof Uint16Array>(constructors[1], countAllocation);
    globalThis.Uint32Array = new Proxy<typeof Uint32Array>(constructors[2], countAllocation);
    for (let tick = 0; tick < 100; tick++) { game.elapsed += WORLD_STEP; resolveWorldCapitulations(game); }
  } finally {
    [globalThis.Uint8Array, globalThis.Uint16Array, globalThis.Uint32Array] = constructors;
  }
  assert.equal(atlasReads, reads); assert.equal(matrixAllocations, 0);
  for (const key of Object.keys(references) as (keyof typeof references)[]) assert.strictEqual(game[key], references[key], key);
});

test("the idempotence guard still notices the last city changing owner and the last army dying in place", () => {
  const game = fixture(), city = game.cities.find(item => item.owner === "germany" && item.id !== "germany-0")!;
  const unit = army(game, "germany", city);
  for (const other of game.cities) if (other.owner === "germany" && other !== city) other.owner = "france";
  game.cities.find(item => item.id === "germany-0")!.owner = "poland";
  assert.deepEqual(resolveWorldCapitulations(game), []);
  const territory = game.territory, revision = game.revision, cities = game.cities, units = game.units;
  city.owner = "france";
  assert.deepEqual(resolveWorldCapitulations(game), [], "a living cityless army still fights");
  unit.hp = 0;
  assert.strictEqual(game.territory, territory); assert.equal(game.revision, revision);
  assert.strictEqual(game.cities, cities); assert.strictEqual(game.units, units);
  assert.deepEqual(resolveWorldCapitulations(game), ["germany"]);
  assert.equal(game.wars.length, 0); assert.ok(!game.territory.includes(index("germany")));
  assert.ok(validWorld(game));
});

test("a stale ended war appended to an existing array is still cleaned after an idempotent repair", () => {
  const game = fixture();
  occupy(game, germanHome.slice(0, threshold(germanHome)), "france"); resolveWorldCapitulations(game);
  const units = game.units, justifications = game.justifications, events = game.events.length;
  game.wars.push({ a: "germany", b: "france", at: 0 });
  assert.deepEqual(resolveWorldCapitulations(game), []);
  assert.equal(game.wars.length, 0); assert.equal(game.events.length, events);
  assert.strictEqual(game.units, units); assert.strictEqual(game.justifications, justifications);
});

test("losing the last army while at war is terminal even when an earlier fallen conqueror owns the lost homeland", () => {
  const game = fixture();
  occupy(game, germanHome.slice(0, threshold(germanHome)), "poland");
  for (const city of game.cities) if (city.owner === "germany") city.owner = "poland";
  game.countries.poland.capitulated = true;
  const last = army(game, "germany", cellPoint(germanHome.at(-1)!));
  game.justifications = [{ from: "germany", to: "italy", started: 0, readyAt: 30 }];
  assert.deepEqual(resolveWorldCapitulations(game), [], "the surviving cityless army still fights");
  assert.equal(warBetween(game, "germany", "france"), true);
  const territory = game.territory.slice(), revision = game.revision;
  last.hp = 0;
  assert.deepEqual(resolveWorldCapitulations(game), ["germany"]);
  assert.equal(game.countries.germany.capitulated, true); assert.equal(countryAlive(game, "germany"), false);
  assert.equal(game.countries.germany.losses, 1); assert.equal(game.units.length, 0);
  assert.deepEqual(game.wars, []); assert.deepEqual(game.justifications, []);
  assert.equal(warBetween(game, "germany", "france"), false);
  assert.deepEqual(summaryWorld(game).wars, []);
  assert.deepEqual(game.territory, territory, "no territory is awarded to an opponent with no actual occupation");
  assert.equal(game.revision, revision);
  assert.ok(validWorld(game));
  const restored = unpackWorld(packWorld(game)); assert.ok(restored);
  assert.deepEqual(resolveWorldCapitulations(restored), []);
  assert.equal(restored.countries.germany.losses, 1); assert.deepEqual(restored.wars, []);
});

test("a coastal surrendered city recruits an isolated local garrison without creating a supply anchor", () => {
  const game = fixture(); game.player = "germany"; game.humanCountries = ["germany", "spain"];
  game.wars = [{ a: "france", b: "germany", at: 0 }, { a: "france", b: "spain", at: 0 }];
  const city = game.cities.find(item => item.id === "france-6")!, frenchHome = homeland("france");
  assert.equal(ownerAt(game.territory, city), 0, "the real atlas city marker lies in a sea cell");
  occupy(game, frenchHome.slice(0, Math.ceil(frenchHome.length * .71)), "germany");
  const coast = frenchHome.filter(cell => {
    const point = cellPoint(cell);
    return Math.hypot(point.x - city.x, point.y - city.y) <= 2;
  });
  occupy(game, coast, "spain");
  assert.equal(worldRecruitmentPoint(game, "germany", city), null);
  assert.ok(worldRecruitmentPoint(game, "spain", city));
  assert.deepEqual(resolveWorldCapitulations(game), ["france"]);
  assert.equal(city.owner, "spain", "a majority conqueror must not receive a city whose only local land belongs to another victor");
  assert.equal(ownerAt(game.territory, city), 0, "surrender does not fill the sea");
  assert.ok(coast.every(cell => game.territory[cell] === index("spain")));
  const point = worldRecruitmentPoint(game, city.owner, city); assert.ok(point);
  assert.equal(ownerAt(game.territory, point), index("spain"));
  assert.ok(Math.hypot(point.x - city.x, point.y - city.y) <= 1);
  assert.equal(worldPositionSupplied(game, "spain", point), false, "the annexed coastal enclave has no friendly land connection");
  city.production = 60; const firstId = game.nextId;
  stepWorld(game, WORLD_STEP);
  const recruit = game.units.find(unit => unit.id >= firstId && unit.country === "spain"); assert.ok(recruit);
  assert.ok(Math.hypot(recruit.x - city.x, recruit.y - city.y) <= 1);
  assert.equal(ownerAt(game.territory, recruit), index("spain"));
  assert.equal(worldSupplied(game, recruit), false, "local city production does not supply the resulting field army");
  game.treaties = [{ kind: "access", a: "germany", b: "spain", at: game.elapsed }];
  assert.equal(worldSupplied(game, recruit), true, "a real friendly route still reconnects the garrison");
  game.treaties = [];
  assert.equal(worldSupplied(game, recruit), false, "recruitment and temporary access never create a permanent new anchor");
  assert.equal(city.production, 0); assert.ok(validWorld(game));
});
