import assert from "node:assert/strict";
import test from "node:test";
import { CELL, COLS, ROWS, cellPoint, cities, countryIndexById, initialOwners, isWorldLand, nearestLand,
  worldCell, worldLineClear } from "./geography";
import { coastalAccess, isWorldSea, landingAccess, MAX_WATER_PATH_POINTS, nearestSea, waterLineClear, waterPath, waterPathWork } from "./naval-geography";

const fixture = (fill = 1) => {
  const owners = new Uint16Array(COLS * ROWS).fill(fill);
  return { owners, point: (x: number, y: number) => cellPoint(y * COLS + x),
    put(x: number, y: number, owner = 0) { owners[y * COLS + x] = owner; } };
};
function assertSeaRoute(from: { x: number; y: number }, route: { x: number; y: number }[], owners: ArrayLike<number>) {
  assert.ok(route.length > 0 && route.length <= MAX_WATER_PATH_POINTS);
  let prior = from;
  for (const point of route) { assert.ok(isWorldSea(point, owners)); assert.ok(waterLineClear(prior, point, owners)); prior = point; }
}

test("sea paths reject land, invalid coordinates and diagonals squeezed between land corners", () => {
  const f = fixture(); f.put(10, 10); f.put(11, 11);
  assert.equal(waterLineClear(f.point(10, 10), f.point(11, 11), f.owners), false);
  assert.deepEqual(waterPath(f.point(10, 10), f.point(11, 11), f.owners), []);
  f.put(10, 11); f.put(11, 10);
  const path = waterPath(f.point(10, 10), f.point(11, 11), f.owners);
  assertSeaRoute(f.point(10, 10), path, f.owners);
  assert.deepEqual(path.at(-1), f.point(11, 11));
  for (const point of [f.point(12, 12), { x: NaN, y: 2 }, { x: -1, y: 3 }, { x: 540, y: 10 }]) {
    assert.equal(isWorldSea(point, f.owners), false);
    assert.deepEqual(waterPath(point, f.point(10, 10), f.owners), []);
  }
});

test("water A* follows a real winding channel, respects its budget, and does not retain mutable editor masks", () => {
  const f = fixture();
  for (let x = 10; x <= 30; x++) { f.put(x, 10); f.put(x, 20); }
  for (let y = 10; y <= 20; y++) f.put(30, y);
  const from = f.point(10, 10), to = { ...f.point(10, 20), x: f.point(10, 20).x + .1 };
  assert.equal(waterLineClear(from, to, f.owners), false);
  assert.deepEqual(waterPath(from, to, f.owners, 1), []);
  const path = waterPath(from, to, f.owners);
  assertSeaRoute(from, path, f.owners); assert.deepEqual(path.at(-1), to);
  assert.ok(path.some(point => point.x === f.point(30, 10).x), "the route actually reaches the channel's distant turn");
  assert.ok(path.length <= 5, "collinear channel segments remain compact");
  assert.deepEqual(waterPath(from, to, f.owners), path, "tie-breaking is deterministic");
  f.put(30, 15, 1);
  assert.deepEqual(waterPath(from, to, f.owners), [], "a newly closed channel cannot reuse an old route");
});

test("coastal access walks only reachable legal land and never boards from a different adjacent island", () => {
  const f = fixture(0);
  for (let x = 10; x <= 16; x++) for (let y = 10; y <= 16; y++) f.put(x, y, 1);
  for (let x = 18; x <= 20; x++) for (let y = 11; y <= 15; y++) f.put(x, y, 2);
  const origin = f.point(14, 13), access = coastalAccess(origin, f.owners, new Set([1]), 3);
  assert.ok(access); assert.equal(f.owners[worldCell(access.land)], 1); assert.ok(isWorldSea(access.water, f.owners));
  assert.equal(Math.abs(access.land.x - access.water.x) + Math.abs(access.land.y - access.water.y), CELL);
  let prior = origin;
  for (const point of access.landPath) { assert.ok(worldLineClear(prior, point, f.owners, new Set([1]))); prior = point; }
  assert.deepEqual(access.landPath.at(-1), access.land);
  assert.equal(coastalAccess(origin, f.owners, new Set([2]), 3), null, "there is no local legal city anchor on another island");
  assert.equal(coastalAccess(origin, f.owners, new Set([1]), .2), null, "inland cities do not snap beyond their coast radius");
  assert.equal(coastalAccess(origin, f.owners, new Set(), 3), null);
});

test("landings choose the boat's own sea basin and return a legal shore-to-target continuation", () => {
  const f = fixture();
  for (let y = 18; y <= 22; y++) {
    for (let x = 17; x <= 19; x++) f.put(x, y);
    for (let x = 25; x <= 30; x++) f.put(x, y);
  }
  const target = { ...f.point(21, 20), x: f.point(21, 20).x + .1 }, legal = new Set([1]);
  const nearest = coastalAccess(target, f.owners, legal, 4)!;
  assert.equal(nearest.water.x, f.point(19, 20).x);
  const landed = landingAccess(target, f.owners, legal, 4, f.point(28, 20)); assert.ok(landed);
  assert.equal(landed.water.x, f.point(25, 20).x, "a nearer disconnected lake is rejected");
  assert.deepEqual(landed.landPath[0], landed.land); assert.deepEqual(landed.landPath.at(-1), target);
  let prior = landed.land;
  for (const point of landed.landPath) { assert.ok(worldLineClear(prior, point, f.owners, legal)); prior = point; }
  assert.equal(landingAccess(target, f.owners, new Set([2]), 4, f.point(28, 20)), null);
  assert.equal(landingAccess(target, f.owners, legal, 4, f.point(32, 20)), null);
});

test("coastal city anchors and nearest-sea queries stay local instead of teleporting across water", () => {
  const f = fixture(0);
  for (let x = 10; x <= 13; x++) for (let y = 10; y <= 13; y++) f.put(x, y, 1);
  const origin = { x: 4.99, y: 5.75 }, access = coastalAccess(origin, f.owners, new Set([1]), 2);
  assert.ok(access); assert.ok(isWorldLand(access.landPath[0], f.owners, new Set([1])));
  assert.ok(Math.hypot(access.landPath[0].x - origin.x, access.landPath[0].y - origin.y) <= 1);
  assert.equal(nearestSea(f.point(11, 11), f.owners, .1), null);
  assert.ok(nearestSea(f.point(11, 11), f.owners, 2));
  assert.equal(nearestSea({ x: NaN, y: 2 }, f.owners), null);
  assert.equal(coastalAccess({ x: 200, y: 200 }, f.owners, new Set([1])), null);
});

test("real 1936 coast routes connect non-port towns and transatlantic destinations without shared mutable paths", () => {
  const city = (name: string) => cities.find(item => item.name === name)!;
  const kiel = city("Kiel"), germany = new Set([countryIndexById.get("germany")!]);
  assert.equal(kiel.port, false);
  const access = coastalAccess(kiel, initialOwners, germany, 8); assert.ok(access, "actual coastal towns need not carry the atlas port flag");
  const british = new Set([countryIndexById.get("uk")!]);
  const dover = landingAccess(nearestLand(city("Dover"), british)!, initialOwners, british, 16, access.water);
  assert.ok(dover);
  assertSeaRoute(access.water, waterPath(access.water, dover.water), initialOwners);
  const brest = coastalAccess(city("Brest"), initialOwners, new Set([countryIndexById.get("france")!]))!;
  const american = new Set([countryIndexById.get("usa")!]);
  const york = landingAccess(nearestLand(city("New York"), american)!, initialOwners, american, 16, brest.water)!;
  assert.ok(brest && york);
  const transatlantic = waterPath(brest.water, york.water); assertSeaRoute(brest.water, transatlantic, initialOwners);
  assert.deepEqual(transatlantic.at(-1), york.water);
  const saved = structuredClone(access), second = coastalAccess(kiel, initialOwners, germany)!;
  assert.ok(second.landPath.every(point => Object.keys(point).sort().join(",") === "x,y"), "city metadata never leaks into movement points");
  second.land.x = -1; second.water.x = -1; second.landPath[0].x = -1;
  assert.deepEqual(coastalAccess(kiel, initialOwners, germany), saved, "cached boarding paths never alias caller state");
  transatlantic[0].x = -1;
  assertSeaRoute(brest.water, waterPath(brest.water, york.water), initialOwners);
});

test("cached city access revalidates ownership before reusing its land corridor", () => {
  const owners = initialOwners.slice(), kiel = cities.find(item => item.name === "Kiel")!;
  const germany = countryIndexById.get("germany")!, france = countryIndexById.get("france")!;
  const access = coastalAccess(kiel, owners, new Set([germany])); assert.ok(access);
  // Lose every local German cell; a registered coastline can keep its sea
  // geometry cache, but must not retain an inaccessible boarding route.
  const center = worldCell(kiel), cx = center % COLS, cy = Math.floor(center / COLS);
  for (let y = cy - 20; y <= cy + 20; y++) for (let x = cx - 20; x <= cx + 20; x++) {
    const at = y * COLS + x; if (owners[at] === germany) owners[at] = france;
  }
  assert.equal(coastalAccess(kiel, owners, new Set([germany])), null);
});


test("long Hamburg–Tokyo voyages use the finite ocean fallback without crossing land", () => {
  const germany = new Set([countryIndexById.get("germany")!]), japan = new Set([countryIndexById.get("japan")!]);
  const hamburg = cities.find(city => city.name === "Hamburg")!, tokyo = cities.find(city => city.name === "Tokyo")!;
  const departure = coastalAccess(hamburg, initialOwners, germany)!;
  const arrival = landingAccess(nearestLand(tokyo, japan)!, initialOwners, japan, 16, departure.water)!;
  assert.ok(departure && arrival);
  const route = waterPath(departure.water, arrival.water);
  assertSeaRoute(departure.water, route, initialOwners);
  assert.deepEqual(route.at(-1), arrival.water);
  assert.deepEqual(waterPath(departure.water, arrival.water, initialOwners, 1), [], "small explicit budgets cannot invoke fallback or reuse a cached full-budget result");
  const copied = structuredClone(route); route[0].x = -1;
  assert.deepEqual(waterPath(departure.water, arrival.water), copied);
});


test("600 fleet destinations reuse one safe long corridor while retaining exact goals", () => {
  const germany = new Set([countryIndexById.get("germany")!]);
  const kiel = cities.find(city => city.name === "Kiel")!;
  const departure = coastalAccess(kiel, initialOwners, germany)!;
  // A narrow gulf across the globe, rather than a cheap open-water straight line.
  const target = { x: 100.25, y: 120.25 }, goals = [target];
  for (let y = -50; y < 50 && goals.length < 600; y++) for (let x = -30; x < 30 && goals.length < 600; x++) {
    const point = { x: target.x + x * .1, y: target.y + y * .1 };
    if (waterLineClear(target, point)) goals.push(point);
  }
  assert.equal(goals.length, 600);
  const before = waterPathWork();
  for (const point of goals) {
    const route = waterPath(departure.water, point);
    assertSeaRoute(departure.water, route, initialOwners);
    assert.deepEqual(route.at(-1), point, "formation destinations must remain distinct");
  }
  const after = waterPathWork();
  assert.ok(after.searches - before.searches <= 1, "formation points must not trigger 600 continent-scale searches");
  assert.ok(after.corridorHits - before.corridorHits >= 500);
  assert.deepEqual(waterPath(departure.water, goals[599], initialOwners, 1), [], "a corridor cannot bypass an explicit small work budget");
  const hamburg = coastalAccess(cities.find(city => city.name === "Hamburg")!, initialOwners, germany)!;
  assertSeaRoute(hamburg.water, waterPath(hamburg.water, target), initialOwners);
});

test("failed immutable ocean routes share a bounded cache across repeated launch attempts", () => {
  const tokyo = coastalAccess(cities.find(city => city.name === "Tokyo")!, initialOwners,
    new Set([countryIndexById.get("japan")!]))!;
  // The default nearest Tokyo berth belongs to a small disconnected basin.
  // A seaFrom-constrained landing chooses an ocean berth instead, as above.
  const starts = ["Kiel", "Hamburg", "Brest", "New York", "Dover", "Sydney"].map(name => {
    const city = cities.find(item => item.name === name)!;
    return coastalAccess(city)!.water;
  });
  for (const from of starts) assert.deepEqual(waterPath(from, tokyo.water), []);
  const before = waterPathWork();
  for (let i = 0; i < 600; i++) {
    const from = starts[i % starts.length], target = { x: tokyo.water.x + (i % 3) * .01, y: tokyo.water.y };
    assert.deepEqual(waterPath(from, target), []);
  }
  const after = waterPathWork();
  assert.equal(after.searches, before.searches);
  assert.equal(after.failureHits - before.failureHits, 600);
});
