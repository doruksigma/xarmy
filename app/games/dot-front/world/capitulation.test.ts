import assert from "node:assert/strict";
import test from "node:test";
import { AIRCRAFT_DECAY, CAPITULATION_LOSS_PERCENT, units } from "../config";
import type { Kind, Point } from "../config";
import { resolveWorldCapitulations } from "./capitulation";
import { countryAlive, createWorldGame, issueWorldMove, monthlyWars, stepWorld, summaryWorld, WORLD_STEP } from "./engine";
import { cellPoint, COLS, countryIndexById, initialOwners, ownerAt } from "./geography";
import { packWorld, unpackWorld } from "./online-protocol";
import { validWorld } from "./storage";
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
  const unit: WorldUnit = { ...point, id: game.nextId++, country, kind, hp: units[kind].hp,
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
  assert.equal(game.result, null); assert.equal(game.wars.length, 1, "occupation does not forge a war declaration");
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
  assert.ok(Math.abs(plane.hp - (units.aircraft.hp - AIRCRAFT_DECAY)) < 1e-8);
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
