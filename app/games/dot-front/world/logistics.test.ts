import assert from "node:assert/strict";
import test from "node:test";
import { units } from "../config";
import type { Kind } from "../config";
import { COLS, ROWS, cellPoint, cities, countries, countryIndexById, initialOwners, nearestLand, worldCell } from "./geography";
import { worldPositionSupplied, worldSupplied, worldSupplyMap } from "./logistics";
import { worldInitialSupplyAnchors } from "./pockets";
import type { WorldGame, WorldUnit } from "./types";

const german = countryIndexById.get("germany")!, french = countryIndexById.get("france")!;
function fixture(): WorldGame {
  return { version: 1, id: "world-logistics-test", player: "germany", elapsed: 10, nextId: 1, seed: 1,
    month: 0, nextAi: 0, territory: initialOwners.slice(), revision: 0,
    countries: Object.fromEntries(countries.map(country => [country.id, { id: country.id, money: 0, shortage: 0,
      artillery: 0, aircraft: 0, losses: 0 }])),
    cities: cities.map(city => ({ id: city.id, name: city.name, x: city.x, y: city.y, home: city.country,
      owner: city.controller, terrain: city.terrain, port: Boolean(city.port), capturing: null, progress: 0, production: 0 })),
    units: [], wars: [], justifications: [], events: [], nextEvent: 1, result: null };
}
function army(game: WorldGame, country: string, cell: number, kind: Kind = "light"): WorldUnit {
  const unit: WorldUnit = { ...cellPoint(cell), id: game.nextId++, country, kind, hp: units[kind].hp,
    cooldown: 0, stance: "manual", order: { mode: "hold" }, path: [], waypoint: 0, replan: 0, nextOrder: 0, pocketed: false };
  game.units.push(unit); return unit;
}
function isolated() {
  const game = fixture(), city = game.cities.find(item => item.id === "germany-city-0")!;
  const center = worldCell(city), col = center % COLS, row = Math.floor(center / COLS), ring: number[] = [];
  for (let y = row - 3; y <= row + 3; y++) for (let x = col - 3; x <= col + 3; x++) {
    const cell = y * COLS + x;
    assert.equal(initialOwners[cell], german);
    if (x === col - 3 || x === col + 3 || y === row - 3 || y === row + 3) { game.territory[cell] = french; ring.push(cell); }
  }
  game.revision++;
  return { game, city, center, col, row, ring };
}

test("every original disconnected national and colonial anchor starts supplied", () => {
  const game = fixture(), anchors = worldInitialSupplyAnchors(), checked = new Set<string>();
  for (let cell = 0; cell < anchors.length; cell++) if (anchors[cell]) {
    const country = countries[anchors[cell] - 1].id;
    assert.equal(worldPositionSupplied(game, country, cellPoint(cell)), true, `${country} anchor ${cell}`);
    checked.add(country);
  }
  assert.equal(checked.size, countries.length);
  for (const city of game.cities) {
    const own = countryIndexById.get(city.owner)!, land = nearestLand(city, new Set([own]));
    assert.ok(land); assert.equal(worldPositionSupplied(game, city.owner, land!), true, city.name);
  }
});

test("a closed pocket loses supply, a physical one-cell corridor restores it, and diagonal contact does not", () => {
  const { game, city, center, col, row } = isolated(), unit = army(game, "germany", center);
  assert.equal(worldSupplied(game, unit), false); assert.equal(worldPositionSupplied(game, "germany", city), false);
  const diagonal = (row - 3) * COLS + col - 3; game.territory[diagonal] = german; game.revision++;
  assert.equal(worldSupplied(game, unit), false);
  const gap = row * COLS + col + 3; game.territory[gap] = german; game.revision++;
  assert.equal(worldSupplied(game, unit), true);
  game.territory[gap] = french; game.revision++;
  assert.equal(worldSupplied(game, unit), false);
});

test("alliance and directed access can bridge friendly land but a truce or reverse grant cannot", () => {
  const { game, center } = isolated(), unit = army(game, "germany", center);
  const treaty = { a: "france", b: "germany", at: 0, until: 20 };
  for (const kind of ["nonaggression", "ceasefire"] as const) {
    game.treaties = [{ ...treaty, kind }]; assert.equal(worldSupplied(game, unit), false);
  }
  game.treaties = [{ ...treaty, kind: "access", a: "germany", b: "france" }];
  assert.equal(worldSupplied(game, unit), false);
  game.treaties = [{ ...treaty, kind: "access" }]; assert.equal(worldSupplied(game, unit), true);
  game.elapsed = 20; assert.equal(worldSupplied(game, unit), false, "expiration invalidates reach without repainting land");
  game.treaties = [{ ...treaty, kind: "alliance", until: undefined }]; assert.equal(worldSupplied(game, unit), true);
  game.wars = [{ a: "germany", b: "france", at: 0 }]; assert.equal(worldSupplied(game, unit), false);
});

test("capturing the source city cuts its supply immediately even before that anchor's ground is painted", () => {
  const game = fixture(), berlin = game.cities.find(city => city.id === "germany-0")!;
  const armyAtBerlin = army(game, "germany", worldCell(berlin));
  assert.equal(worldSupplied(game, armyAtBerlin), true);
  const before = worldSupplyMap(game, "germany");
  berlin.owner = "france";
  assert.equal(worldSupplied(game, armyAtBerlin), false);
  const after = worldSupplyMap(game, "germany"); assert.notEqual(before, after);
  assert.equal(after[worldCell(berlin)], 0); assert.equal(before[worldCell(berlin)], 1);
  berlin.owner = "germany"; assert.equal(worldSupplied(game, armyAtBerlin), true);
});

test("captured isolated ports cannot create new national supply roots", () => {
  const game = fixture(), source = cities.find(city => city.id === "japan-0")!;
  const land = nearestLand(source, new Set([countryIndexById.get("japan")!]))!, cell = worldCell(land);
  game.territory[cell] = german; game.revision++;
  const city = game.cities.find(item => item.id === source.id)!; city.owner = "germany"; city.port = true;
  const unit = army(game, "germany", cell);
  assert.equal(worldSupplied(game, unit), false);
  assert.equal(worldPositionSupplied(game, "germany", land), false);
});

test("aircraft keep supply over sea and hostile terrain only while a connected owned base remains", () => {
  const game = fixture(), plane = army(game, "germany", 0, "aircraft");
  assert.equal(game.territory[0], 0); assert.equal(worldSupplied(game, plane), true);
  const paris = game.cities.find(city => city.id === "france-0")!;
  plane.x = paris.x; plane.y = paris.y; assert.equal(worldSupplied(game, plane), true);
  for (const city of game.cities) if (city.owner === "germany") city.owner = "france";
  assert.equal(worldSupplied(game, plane), false, "same-frame owner mutation invalidates the cached base");
  const berlin = game.cities.find(city => city.id === "germany-0")!; berlin.owner = "germany";
  assert.equal(worldSupplied(game, plane), true, "same-frame liberation can restore an unavailable base");
  plane.hp = 0; assert.equal(worldSupplied(game, plane), false);
});

test("offshore city labels use bounded local owned land without inventing a sea corridor", () => {
  const game = fixture(), brest = game.cities.find(city => city.id === "france-6")!;
  assert.equal(initialOwners[worldCell(brest)], 0);
  assert.equal(worldPositionSupplied(game, "france", brest), true);
  assert.equal(worldPositionSupplied(game, "germany", cellPoint(0)), false);
  assert.equal(worldPositionSupplied(game, "germany", { x: -1, y: 20 }), false);
  assert.equal(worldPositionSupplied(game, "missing", brest), false);
});

test("unchanged map queries reuse a full mask; ownership revision and replacement state invalidate it", () => {
  const { game, center, col, row } = isolated();
  const first = worldSupplyMap(game, "germany"); assert.equal(first.length, COLS * ROWS);
  for (let i = 0; i < 100; i++) assert.equal(worldSupplyMap(game, "germany"), first);
  assert.equal(first[center], 0);
  game.territory[row * COLS + col + 3] = german; game.revision++;
  const connected = worldSupplyMap(game, "germany"); assert.notEqual(connected, first); assert.equal(connected[center], 1);
  assert.equal(first[center], 0, "previously rendered masks remain stable");
  game.territory = game.territory.slice();
  assert.notEqual(worldSupplyMap(game, "germany"), connected);
  game.countries.germany.capitulated = true;
  assert.equal(worldPositionSupplied(game, "germany", cellPoint(center)), false);
  assert.equal(worldSupplyMap(game, "germany").some(Boolean), false);
});

test("cached 600-army queries agree with fresh snapshot supply after city, treaty and country changes", () => {
  const { game, center } = isolated();
  const berlin = game.cities.find(city => city.id === "germany-0")!;
  const paris = game.cities.find(city => city.id === "france-0")!;
  for (let i = 0; i < 600; i++) army(game, i % 3 ? "germany" : "france",
    i % 3 ? i % 2 ? center : worldCell(berlin) : worldCell(paris), i % 5 ? "light" : "aircraft");
  const equivalent = () => {
    const actual = game.units.map(unit => worldSupplied(game, unit));
    const snapshot = structuredClone(game);
    assert.deepEqual(actual, snapshot.units.map(unit => worldSupplied(snapshot, unit)));
    return actual;
  };
  const before = equivalent();
  for (let repeat = 0; repeat < 4; repeat++) assert.deepEqual(game.units.map(unit => worldSupplied(game, unit)), before);
  game.treaties = [{ kind: "access", a: "france", b: "germany", at: 0, until: 20 }];
  assert.notDeepEqual(equivalent(), before);
  game.treaties[0].kind = "nonaggression";
  assert.deepEqual(equivalent(), before, "same-array treaty mutation invalidates the fast path");
  game.treaties[0].kind = "alliance";
  equivalent(); game.countries.france.capitulated = true;
  equivalent(); game.countries.france.capitulated = false;
  equivalent(); game.elapsed = 20;
  assert.deepEqual(equivalent(), before, "elapsed time expires a treaty without a graph rebuild");
  game.treaties[0].until = 100; equivalent();
  game.wars.push({ a: "germany", b: "france", at: game.elapsed });
  assert.deepEqual(equivalent(), before, "same-array new war blocks friendly passage immediately");
  game.wars[0].b = "poland"; equivalent();
  berlin.owner = "france"; equivalent();
  game.cities = structuredClone(game.cities); game.cities.find(city => city.id === berlin.id)!.owner = "germany";
  equivalent();
});
