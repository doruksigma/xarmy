import assert from "node:assert/strict";
import test from "node:test";
import { units } from "../config";
import type { Kind } from "../config";
import { COLS, ROWS, cellPoint, cities, countries, countryIndexById, initialOwners, nearestLand, worldCell } from "./geography";
import { createWorldSupplyReader, worldFriendlyConnected, worldGroundConnections, worldPositionSupplied, worldSupplied, worldSupplyMap } from "./logistics";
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

test("embarked armies draw supply only from their still-owned connected launch city", () => {
  const game = fixture(), launch = game.cities.find(city => city.id === "germany-0")!, unit = army(game, "germany", 0);
  const sea = cellPoint(0);
  unit.transport = { phase: "sea", cityId: launch.id, coast: { ...launch }, berth: sea, target: sea };
  assert.equal(worldPositionSupplied(game, "germany", unit), false, "sea itself never bridges ground supply");
  assert.equal(worldSupplied(game, unit), true); assert.equal(createWorldSupplyReader(game)(unit), true);
  launch.owner = "france";
  assert.equal(worldSupplied(game, unit), false, "other friendly cities cannot replace the recorded launch base");
  assert.equal(createWorldSupplyReader(game)(unit), false);
  launch.owner = "germany";
  assert.equal(worldSupplied(game, unit), true); assert.equal(createWorldSupplyReader(game)(unit), true);
});

test("an encircled launch city cannot supply boats and preboarding armies still need local ground supply", () => {
  const { game, city, center, col, row } = isolated(), sea = cellPoint(0);
  const boat = army(game, "germany", 0), approach = army(game, "germany", center);
  boat.transport = { phase: "afloat", cityId: city.id, coast: { ...city }, berth: sea, target: sea };
  approach.transport = { ...boat.transport, phase: "city", cityId: "germany-0" };
  assert.equal(worldSupplied(game, boat), false); assert.equal(createWorldSupplyReader(game)(boat), false);
  assert.equal(worldSupplied(game, approach), false, "a future launch order cannot supply an isolated ground army");
  game.territory[row * COLS + col + 3] = german; game.revision++;
  assert.equal(worldSupplied(game, boat), true); assert.equal(createWorldSupplyReader(game)(boat), true);
});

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

/** Independent per-cell oracle, deliberately without component-graph caching.
 * These fixtures leave all original anchor cities with their original owners. */
function referenceSupply(game: WorldGame, country: string, friendly: ReadonlySet<number>): Uint8Array {
  const own = countryIndexById.get(country)!, anchors = worldInitialSupplyAnchors();
  const reached = new Uint8Array(initialOwners.length), work = new Uint32Array(initialOwners.length);
  let read = 0, length = 0;
  for (let cell = 0; cell < reached.length; cell++) if (anchors[cell] === own && game.territory[cell] === own) {
    reached[cell] = 1; work[length++] = cell;
  }
  while (read < length) {
    const cell = work[read++], col = cell % COLS;
    for (const next of [col ? cell - 1 : -1, col + 1 < COLS ? cell + 1 : -1, cell - COLS, cell + COLS]) {
      if (next < 0 || next >= reached.length || reached[next] || !friendly.has(game.territory[next])) continue;
      reached[next] = 1; work[length++] = next;
    }
  }
  return reached;
}

test("cached topology matches a cell-flood oracle for entire atlas ownership and allied passage", () => {
  const game = fixture();
  for (const country of ["germany", "uk", "france", "ussr"]) {
    const own = countryIndexById.get(country)!;
    assert.ok(own, country);
    assert.deepEqual(worldSupplyMap(game, country), referenceSupply(game, country, new Set([own])));
  }
  game.treaties = [{ kind: "access", a: "france", b: "germany", at: 0 }];
  assert.deepEqual(worldSupplyMap(game, "germany"), referenceSupply(game, "germany", new Set([german, french])),
    "adding passage after national-only queries builds exact adjacency immediately");
});

test("cached topology matches cell flooding through fragmented stripes, combs, holes and narrow bridges", () => {
  const game = fixture(), berlin = game.cities.find(city => city.id === "germany-0")!;
  const anchor = worldCell(berlin), col = anchor % COLS, row = Math.floor(anchor / COLS);
  assert.equal(worldInitialSupplyAnchors()[anchor], german);
  let random = 1927;
  for (let pattern = 0; pattern < 6; pattern++) {
    game.territory.fill(0);
    for (let y = row - 15; y <= row + 15; y++) for (let x = col - 40; x <= col + 40; x++) {
      random = (Math.imul(random, 1664525) + 1013904223) >>> 0;
      const value = pattern === 0 ? x % 2 ? german : french
        : pattern === 1 ? y % 2 ? german : french
          : pattern === 2 ? x === col || y % 3 === 0 ? german : 0
            : pattern === 3 ? (x + y) % 2 ? german : french
              : pattern === 4 ? x === col && y !== row || y === row ? german : 0
                : [0, german, german, french][random % 4];
      game.territory[y * COLS + x] = value;
    }
    game.territory[anchor] = german;
    // A single-cell path reaches the left edge. The disconnected right edge
    // must never join it by wrapping a row during component expansion.
    for (let x = 0; x <= col; x++) game.territory[row * COLS + x] = german;
    for (let y = row - 1; y <= row + 1; y++) game.territory[y * COLS + COLS - 1] = german;
    game.revision++;
    game.treaties = [];
    assert.deepEqual(worldSupplyMap(game, "germany"), referenceSupply(game, "germany", new Set([german])), `national pattern ${pattern}`);
    game.treaties = [{ kind: "alliance", a: "germany", b: "france", at: 0 }];
    assert.deepEqual(worldSupplyMap(game, "germany"), referenceSupply(game, "germany", new Set([german, french])), `allied pattern ${pattern}`);
  }
});

test("friendly route connectivity distinguishes separately supplied colonies and joins them only through permitted ground", () => {
  const game = fixture(), berlin = game.cities.find(city => city.id === "germany-0")!;
  const prussia = game.cities.find(city => city.id === "germany-9")!;
  assert.equal(worldPositionSupplied(game, "germany", berlin), true);
  assert.equal(worldPositionSupplied(game, "germany", prussia), true);
  assert.equal(worldFriendlyConnected(game, "germany", berlin, prussia), false);
  game.treaties = [{ kind: "access", a: "germany", b: "poland", at: 0 }];
  assert.equal(worldFriendlyConnected(game, "germany", berlin, prussia), false, "a reversed grant cannot supply a route");
  game.treaties = [{ kind: "access", a: "poland", b: "germany", at: 0, until: 11 }];
  assert.equal(worldFriendlyConnected(game, "germany", berlin, prussia), true);
  game.elapsed = 11; assert.equal(worldFriendlyConnected(game, "germany", berlin, prussia), false);
  const local = isolated();
  assert.equal(worldPositionSupplied(local.game, "germany", cellPoint(local.center)), false);
  assert.equal(worldFriendlyConnected(local.game, "germany", cellPoint(local.center), cellPoint(local.center + 1)), true,
    "local tactical movement does not require an unbroken national supply link");
});

test("cached allowed-owner clusters reject sea and row wrapping and refresh even for a retained helper", () => {
  const { game, center, col, row } = isolated(), inside = cellPoint(center);
  const berlin = game.cities.find(city => city.id === "germany-0")!;
  const allowed = new Set([german]), old = worldGroundConnections(game, allowed);
  assert.equal(old, worldGroundConnections(game, new Set([german])));
  assert.ok(old.componentAt(inside) > 0); assert.notEqual(old.componentAt(inside), old.componentAt(berlin));
  assert.equal(old.componentAt(cellPoint(0)), 0); assert.equal(old.componentAt({ x: -1, y: 0 }), 0);
  const paris = game.cities.find(city => city.id === "france-0")!;
  assert.equal(old.componentAt(paris), 0);
  const joined = worldGroundConnections(game, new Set([french, german]));
  assert.equal(joined, worldGroundConnections(game, new Set([german, french])));
  assert.equal(joined.componentAt(inside), joined.componentAt(berlin));
  game.territory[row * COLS + col + 3] = german; game.revision++;
  assert.equal(old.componentAt(inside), old.componentAt(berlin), "retained readers see the current revision");
  game.territory = game.territory.slice(); game.territory[row * COLS + col + 3] = french;
  assert.notEqual(old.componentAt(inside), old.componentAt(berlin), "snapshot replacement also refreshes readers");
});
