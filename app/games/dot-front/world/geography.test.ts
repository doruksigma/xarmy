import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import {
  CELL, COLS, ROWS, WORLD_HEIGHT, WORLD_WIDTH, cellPoint, cities, countries, countryIndexById,
  data, initialOwners, isWorldLand, nearestLand, ownerAt, terrainAt, worldCell, worldLineClear, worldPath,
  registerWorldCoastline,
} from "./geography";

test("the independent local atlas retains all 92 countries, 909 city records and documented microstates", () => {
  assert.equal(countries.length, 92); assert.equal(cities.length, 909);
  assert.equal(initialOwners.length, COLS * ROWS);
  assert.equal(COLS * CELL, WORLD_WIDTH); assert.equal(ROWS * CELL, WORLD_HEIGHT);
  const represented = new Set(initialOwners);
  for (const country of countries) {
    const capital = cities.find(city => city.id === country.capital);
    assert.ok(capital, country.id); assert.equal(capital.country, country.id);
    assert.ok(represented.has(countryIndexById.get(country.id)!), country.id);
    assert.ok(country.path.startsWith("M"));
    assert.ok(country.subjectOf === null || countryIndexById.has(country.subjectOf));
  }
  assert.deepEqual(data.minimumMarkers.map(marker => marker.country), ["andorra", "monaco", "vatican"]);
  for (const marker of data.minimumMarkers) {
    assert.equal(initialOwners[marker.cell], countryIndexById.get(marker.country));
  }
  assert.ok(initialOwners.some(owner => owner === 0), "oceans remain water");
});

test("projected capitals and colonial control retain the original atlas identities", () => {
  const berlin = cities.find(city => city.id === "germany-0")!;
  assert.equal(berlin.name, "Berlin"); assert.equal(berlin.x, 290.1); assert.equal(berlin.y, 71.46);
  assert.equal(ownerAt(initialOwners, berlin), countryIndexById.get("germany"));
  assert.equal(countries.find(country => country.id === "india")?.subjectOf, "uk");
  assert.equal(countries.find(country => country.id === "eastindies")?.subjectOf, "netherlands");
  const suez = cities.find(city => city.id === "egypt-2")!;
  assert.equal(suez.country, "egypt"); assert.equal(suez.controller, "uk");
  assert.equal(ownerAt(initialOwners, nearestLand(suez, new Set([countryIndexById.get("uk")!]))!), countryIndexById.get("uk"));
  assert.equal(cities.find(city => city.id === "usa-global-panama-canal")?.country, "usa");
  assert.equal(cities.find(city => city.id === "uk-global-gibraltar")?.country, "uk");
});

test("all 909 cities retain a local friendly spawn without stealing existing capitals", () => {
  assert.equal(data.cityAnchors.length, 45);
  const capitalIds = new Set(countries.map(country => country.capital));
  const anchorCells = new Set<number>();
  for (const anchor of data.cityAnchors) {
    assert.ok(!capitalIds.has(anchor.city), "country capitals already have protected land");
    assert.ok(!anchorCells.has(anchor.cell), "separate city anchors never replace one another");
    anchorCells.add(anchor.cell);
    assert.equal(initialOwners[anchor.cell], countryIndexById.get(anchor.controller));
    assert.ok(!data.minimumMarkers.some(marker => marker.cell === anchor.cell));
  }
  for (const city of cities) {
    const controller = countryIndexById.get(city.controller)!;
    const spawn = nearestLand(city, new Set([controller]));
    assert.ok(spawn, city.id);
    assert.equal(ownerAt(initialOwners, spawn), controller, city.id);
    assert.ok(Math.hypot(spawn.x - city.x, spawn.y - city.y) <= .75 + 1e-8,
      `${city.id}: recruits must remain at their city instead of crossing an ocean`);
  }
  for (const id of ["uk-global-pcn", "japan-19", "usa-26", "uk-global-gibraltar"]) {
    assert.ok(data.cityAnchors.some(anchor => anchor.city === id), id);
  }
});

test("coordinate conversion rejects out-of-world values and maps cell centers exactly", () => {
  for (const index of [0, COLS - 1, COLS, COLS * ROWS - 1, 71234]) assert.equal(worldCell(cellPoint(index)), index);
  for (const point of [{ x: -1, y: 0 }, { x: 0, y: -1 }, { x: WORLD_WIDTH, y: 0 },
    { x: 0, y: WORLD_HEIGHT }, { x: NaN, y: 0 }, { x: 0, y: Infinity }]) {
    assert.equal(worldCell(point), -1); assert.equal(ownerAt(initialOwners, point), 0);
  }
});

const gridFixture = () => {
  const owners = new Uint16Array(COLS * ROWS);
  const paint = (x: number, y: number, owner = 1) => { owners[y * COLS + x] = owner; };
  return { owners, paint, point: (x: number, y: number) => cellPoint(y * COLS + x) };
};

test("land search respects owner permissions and handles unavailable land without hanging", () => {
  const { owners, paint, point } = gridFixture();
  paint(10, 10, 2); paint(12, 10, 1);
  assert.deepEqual(nearestLand(point(10, 10), new Set([1]), owners), point(12, 10));
  assert.equal(nearestLand(point(10, 10), new Set(), owners), null);
  assert.equal(nearestLand({ x: NaN, y: 0 }), null);
  assert.equal(nearestLand(point(10, 10), new Set([3]), owners), null);
  assert.equal(isWorldLand(point(10, 10), owners, new Set([1])), false);
  assert.equal(isWorldLand(point(10, 10), owners, new Set([2])), true);
});

test("world paths and straight traversal cannot cut blocked diagonal corners or cross neutral land", () => {
  const { owners, paint, point } = gridFixture();
  paint(10, 10); paint(11, 11);
  assert.equal(worldLineClear(point(10, 10), point(11, 11), owners), false);
  assert.deepEqual(worldPath(point(10, 10), point(11, 11), owners), []);
  paint(10, 11); paint(11, 10, 2);
  const friendly = new Set([1]);
  const route = worldPath(point(10, 10), point(11, 11), owners, friendly);
  assert.equal(route.length, 2);
  assert.deepEqual(route[0], point(10, 11));
  let previous = point(10, 10);
  for (const next of route) {
    assert.ok(worldLineClear(previous, next, owners, friendly)); previous = next;
  }
  assert.equal(worldLineClear(point(10, 10), point(11, 11), owners, new Set([1, 2])), true);
});

test("bounded A star is deterministic, routes around sea, and obeys its work budget", () => {
  const { owners, paint, point } = gridFixture();
  for (let y = 10; y <= 18; y++) for (let x = 10; x <= 18; x++) paint(x, y);
  for (let y = 10; y < 18; y++) paint(14, y, 0);
  const from = point(11, 11), to = point(17, 11);
  assert.equal(worldLineClear(from, to, owners), false);
  const route = worldPath(from, to, owners);
  assert.ok(route.length > 6); assert.deepEqual(route, worldPath(from, to, owners));
  assert.deepEqual(route.at(-1), to); assert.ok(route.every(next => isWorldLand(next, owners)));
  let previous = from;
  for (const next of route) { assert.ok(worldLineClear(previous, next, owners)); previous = next; }
  assert.deepEqual(worldPath(from, to, owners, undefined, 1), []);
  assert.deepEqual(worldPath(from, to, owners, undefined, NaN), []);
  assert.deepEqual(worldPath(point(0, 0), to, owners), []);
});

test("Germany has real connected land routes and mountain countries retain traversable land", () => {
  const germany = countryIndexById.get("germany")!, own = new Set([germany]);
  const berlin = nearestLand(cities.find(city => city.id === "germany-0")!, own)!;
  const hamburg = nearestLand(cities.find(city => city.country === "germany" && city.name === "Hamburg")!, own)!;
  const route = worldPath(berlin, hamburg, initialOwners, own);
  assert.ok(route.length > 0); assert.ok(route.every(point => ownerAt(initialOwners, point) === germany));
  const swiss = countryIndexById.get("switzerland")!;
  const bern = nearestLand(cities.find(city => city.id === "switzerland-0")!, new Set([swiss]))!;
  assert.equal(terrainAt(bern), "mountain"); assert.ok(isWorldLand(bern));
});

test("registered campaign coasts reject ocean routes while unregistered mutable grids can open a bridge", () => {
  const campaign = initialOwners.slice(), access = new Set([countryIndexById.get("usa")!]);
  const washington = nearestLand(cities.find(city => city.id === "usa-0")!, access, campaign)!;
  const canal = nearestLand(cities.find(city => city.id === "usa-global-panama-canal")!, access, campaign)!;
  assert.equal(registerWorldCoastline(campaign), true);
  assert.equal(registerWorldCoastline(campaign), true);
  assert.deepEqual(worldPath(washington, canal, campaign, access), []);
  const island = cities.find(city => city.id === "usa-26")!;
  const islandPoint = nearestLand(island, access, campaign)!;
  assert.deepEqual(worldPath(washington, islandPoint, campaign, access), []);
  const { owners, paint, point } = gridFixture();
  paint(10, 10); paint(12, 10);
  assert.equal(registerWorldCoastline(owners), false, "a custom coast cannot accidentally opt into the immutable atlas cache");
  assert.deepEqual(worldPath(point(10, 10), point(12, 10), owners), []);
  paint(11, 10);
  const connected = worldPath(point(10, 10), point(12, 10), owners);
  assert.equal(connected.length, 2, "adding custom land after a failed search must remain visible");
  paint(11, 10, 0);
  assert.deepEqual(worldPath(point(10, 10), point(12, 10), owners), []);
  const invalid = initialOwners.slice(); invalid[0] = initialOwners[0] ? 0 : 1;
  assert.equal(registerWorldCoastline(invalid), false);
});

// Captured from the original Map/Set A* before the typed-workspace optimization.
// This corpus fixes actual route choices, terrain costs, neutral access, island
// failures and expansion budgets independently of the optimized heap internals.
test("optimized pathfinding exactly preserves pre-optimization real and synthetic routes", () => {
  const expected: Record<string, [number, string]> = {
  "germany:germany-city-3": [
    21,
    "15d14576bf9c8845d0219fddae5c53d25bebd485857950726868d2428a46aabf"
  ],
  "germany:germany-city-24": [
    0,
    "4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945"
  ],
  "france:france-5": [
    19,
    "4cb61cf2ce43b9e2e73470af2a923b2146e598bc5b3babd2ce10b0f438e7586e"
  ],
  "france:france-global-com": [
    0,
    "4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945"
  ],
  "italy:italy-4": [
    11,
    "11719730e6746a4d25f716f56825bdc5ad79df4b0bff747e988307d516c412d3"
  ],
  "italy:italy-global-7": [
    0,
    "4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945"
  ],
  "india:india-6": [
    42,
    "01546eccc7b5b949e47baa42b0a2603c119c3cda5c34bd890de6936d537aaaa7"
  ],
  "india:india-global-kas": [
    32,
    "8acc01a7c0b964b655faa675b3111d10d03529465ea8a97fba50dc95848732bf"
  ],
  "usa:usa-9": [
    57,
    "dcdcb592c13baa6a52f6e40f2a98e77c7fa1208ca7cd353e9c1abf45ad7306a0"
  ],
  "usa:usa-global-panama-canal": [
    0,
    "4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945"
  ],
  "ussr:ussr-city-8": [
    13,
    "58f83075e5d94c1f78030e33a122dbffe76c0a22c53f396eb0f8222ee6a5f008"
  ],
  "ussr:ussr-global-26": [
    45,
    "42df71326839d4f3e7581f8507c9722d22997b860e76e67676333530e71715ee"
  ],
  "synthetic:1": [
    82,
    "27265333b7dd822a92781dcc76f79435238eb584e4e7b42b4928f6c90e36fe3c"
  ],
  "synthetic:2": [
    81,
    "861ee398af4b4d47b615fcd176354358453e292102601179cf0713758adb22cf"
  ],
  "synthetic:3": [
    0,
    "4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945"
  ],
  "synthetic:4": [
    74,
    "08e3562f98427ed3a12fb4e2b46a326471edbc08bf41df1d6f62f37e789b3c50"
  ],
  "synthetic:5": [
    80,
    "b9fcee35261f21d9ae63e08562ccb56f5b82370cf2453dae2ee9285d08e255e0"
  ],
  "synthetic:6": [
    71,
    "cb58bb1552abcb3f9dce751057a2fa0cc3f3169f1f0008308e342a9b53e41092"
  ]
};
  const check = (name: string, from: { x: number; y: number }, to: { x: number; y: number },
    owners: Uint16Array, access: ReadonlySet<number>, budget?: number) => {
    const path = worldPath(from, to, owners, access, budget);
    assert.deepEqual([path.length, createHash("sha256").update(JSON.stringify(path)).digest("hex")],
      expected[name], name);
  };
  for (const id of ["germany", "france", "italy", "india", "usa", "ussr"]) {
    const country = countries.find(item => item.id === id)!, land = cities.filter(city => city.country === id);
    const access = new Set([countryIndexById.get(id)!]);
    const from = nearestLand(land.find(city => city.id === country.capital)!, access)!;
    for (const target of [land[Math.floor(land.length / 3)], land.at(-1)!]) {
      check(`${id}:${target.id}`, from, target, initialOwners, access);
    }
  }
  for (let seed = 1; seed <= 6; seed++) {
    const owners = new Uint16Array(COLS * ROWS); let rng = seed;
    for (let y = 100; y < 164; y++) for (let x = 100; x < 164; x++) {
      rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
      owners[y * COLS + x] = rng % 7 === 0 ? 0 : x === 132 && y !== 140 ? 2 : 1;
    }
    const from = cellPoint(101 * COLS + 101), to = cellPoint(162 * COLS + 162);
    owners[worldCell(from)] = owners[worldCell(to)] = 1;
    check(`synthetic:${seed}`, from, to, owners, new Set(seed % 2 ? [1] : [1, 2]));
    assert.deepEqual(worldPath(from, to, owners, new Set([1]), 120), [], `budget:${seed}`);
  }
});
