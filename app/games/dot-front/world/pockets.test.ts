import assert from "node:assert/strict";
import test from "node:test";
import { units } from "../config";
import type { Kind } from "../config";
import { CELL, COLS, ROWS, cellPoint, cities, countries, countryIndexById, initialOwners, nearestLand, worldCell, worldPath } from "./geography";
import { resolveWorldPockets } from "./pockets";
import type { WorldGame, WorldUnit } from "./types";

const german = countryIndexById.get("germany")!, french = countryIndexById.get("france")!;
function game(): WorldGame {
  return { version: 1, id: "world-pocket-fixture", player: "germany", elapsed: 10, nextId: 1, seed: 1,
    month: 0, nextAi: 0, territory: initialOwners.slice(), revision: 0,
    countries: Object.fromEntries(countries.map(country => [country.id, { id: country.id, money: 1000, shortage: 0,
      artillery: 0, aircraft: 0, losses: 0 }])), cities: [], units: [], wars: [{ a: "germany", b: "france", at: 0 }],
    justifications: [], events: [], nextEvent: 1, result: null };
}
function army(state: WorldGame, kind: Kind, country: string, cell: number): WorldUnit {
  const unit: WorldUnit = { ...cellPoint(cell), id: state.nextId++, country, kind, hp: units[kind].hp, cooldown: 0,
    stance: "manual", order: { mode: "hold" }, path: [], waypoint: 0, replan: 0, nextOrder: 0, pocketed: false };
  state.units.push(unit); return unit;
}
function encircled(id = "germany-city-0", connected = true) {
  const state = game(), source = cities.find(city => city.id === id)!;
  const city = { id: source.id, name: source.name, x: source.x, y: source.y, home: source.country,
    owner: "germany", terrain: source.terrain, port: Boolean(source.port), capturing: "france", progress: 12, production: 39 };
  state.cities = [city];
  const center = worldCell(city), col = center % COLS, row = Math.floor(center / COLS), ring: number[] = [];
  for (let y = row - 3; y <= row + 3; y++) for (let x = col - 3; x <= col + 3; x++) {
    const cell = y * COLS + x;
    assert.equal(initialOwners[cell], german, `${id}: fixture must remain on real initial German land`);
    if (x === col - 3 || x === col + 3 || y === row - 3 || y === row + 3) { state.territory[cell] = french; ring.push(cell); }
  }
  if (connected) {
    const paris = cities.find(city => city.id === "france-0")!;
    const goal = nearestLand(paris, new Set([french]))!;
    const path = worldPath(cellPoint(row * COLS + col - 3), goal, initialOwners, new Set([german, french]));
    assert.ok(path.length > 0, "captor needs a real land connection to its initial supply anchor");
    let previous = row * COLS + col - 3;
    for (const point of path) {
      const cell = worldCell(point), x = cell % COLS, y = Math.floor(cell / COLS);
      assert.ok(!(x > col - 3 && x < col + 3 && y > row - 3 && y < row + 3), "corridor must not paint the pocket interior");
      state.territory[cell] = french;
      // Real moving occupation paints a footprint; a diagonal A* path alone
      // would leave disconnected corner-touching cells in this synthetic road.
      if (x !== previous % COLS && y !== Math.floor(previous / COLS)) {
        state.territory[Math.floor(previous / COLS) * COLS + x] = french;
        state.territory[y * COLS + previous % COLS] = french;
      }
      previous = cell;
    }
  }
  state.revision++;
  return { state, city, center, col, row, ring };
}

test("a closed wartime pocket transfers its real land and city and eliminates enemy ground armies once", () => {
  const { state, city, center, col, row } = encircled();
  const trapped = ["light", "heavy", "artillery"].map(kind => army(state, kind as Kind, "germany", center));
  const air = army(state, "aircraft", "germany", center), friend = army(state, "heavy", "france", center);
  const neutral = army(state, "light", "spain", center);
  assert.ok(resolveWorldPockets(state) >= 25);
  for (let y = row - 2; y <= row + 2; y++) for (let x = col - 2; x <= col + 2; x++) assert.equal(state.territory[y * COLS + x], french);
  assert.equal(city.owner, "france"); assert.equal(city.progress, 0); assert.equal(city.production, 0); assert.equal(city.capturing, null);
  assert.ok(trapped.every(unit => unit.hp === 0 && unit.country === "germany" && !state.units.includes(unit)));
  assert.equal(state.countries.germany.losses, 3);
  assert.ok(state.units.includes(air) && state.units.includes(friend) && state.units.includes(neutral));
  assert.equal(air.hp, units.aircraft.hp); assert.equal(state.events.length, 1); assert.equal(state.events[0].kind, "capture");
  const revision = state.revision;
  assert.equal(resolveWorldPockets(state), 0); state.elapsed += 2;
  assert.equal(resolveWorldPockets(state), 0);
  assert.equal(state.revision, revision); assert.equal(state.countries.germany.losses, 3); assert.equal(state.events.length, 1);
});

test("a one-cell friendly supply corridor prevents enclosure until it physically closes", () => {
  const { state, center, col, row, city } = encircled();
  const gap = row * COLS + col + 3; state.territory[gap] = german;
  const unit = army(state, "light", "germany", center);
  resolveWorldPockets(state); assert.equal(city.owner, "germany"); assert.equal(state.territory[center], german);
  state.territory[gap] = french; state.revision++; state.elapsed += .1;
  assert.equal(resolveWorldPockets(state), 0, "the expensive world flood is throttled to once a second");
  assert.equal(unit.hp, units.light.hp);
  state.elapsed += .9;
  assert.ok(resolveWorldPockets(state) > 0); assert.equal(unit.hp, 0); assert.equal(city.owner, "france");
});

test("peace and a neutral third-country boundary block pocket annexation", () => {
  const peaceful = encircled(); peaceful.state.wars = [];
  const before = peaceful.state.territory.slice(); army(peaceful.state, "heavy", "germany", peaceful.center);
  assert.equal(resolveWorldPockets(peaceful.state), 0); assert.deepEqual(peaceful.state.territory, before);
  assert.equal(peaceful.state.countries.germany.losses, 0); assert.equal(peaceful.city.owner, "germany");
  const neutral = encircled();
  neutral.state.territory[(neutral.row - 3) * COLS + neutral.col] = countryIndexById.get("poland")!;
  resolveWorldPockets(neutral.state); assert.equal(neutral.city.owner, "germany"); assert.equal(neutral.state.territory[neutral.center], german);
});

test("initial capitals, East Prussia, colonies and already enclosed peaceful countries remain supplied", () => {
  const state = game();
  state.wars.push({ a: "india", b: "nepal", at: 0 }, { a: "uk", b: "france", at: 0 }, { a: "germany", b: "poland", at: 0 });
  assert.equal(resolveWorldPockets(state), 0); assert.deepEqual(state.territory, initialOwners);
  const capital = encircled("germany-0");
  const unit = army(capital.state, "heavy", "germany", capital.center);
  resolveWorldPockets(capital.state);
  assert.equal(capital.state.territory[capital.center], german, "the still-owned Berlin anchor supplies its component");
  assert.equal(capital.city.owner, "germany"); assert.equal(unit.hp, units.heavy.hp);
});

test("an isolated enclosing force cannot steal a pocket from the grounded side", () => {
  const { state, center, city, ring } = encircled("germany-city-0", false);
  const defender = army(state, "light", "germany", center), invader = army(state, "light", "france", ring[0]);
  assert.ok(resolveWorldPockets(state) > 0, "the isolated invading ring itself is cut off");
  assert.equal(city.owner, "germany"); assert.ok(state.units.includes(defender));
  assert.ok(!state.units.includes(invader)); assert.equal(state.countries.france.losses, 1);
  assert.ok(ring.every(cell => state.territory[cell] === german));
});

test("a prepainted city center inside the pocket transfers once without swapping the captor's inner land", () => {
  const { state, city, center } = encircled();
  state.territory[center] = french;
  const defender = army(state, "heavy", "germany", center), captor = army(state, "light", "france", center);
  const aircraft = army(state, "aircraft", "germany", center);
  assert.ok(resolveWorldPockets(state) > 0);
  assert.equal(state.territory[center], french); assert.equal(city.owner, "france");
  assert.ok(!state.units.includes(defender)); assert.ok(state.units.includes(captor)); assert.ok(state.units.includes(aircraft));
  assert.equal(state.events.length, 1); state.elapsed++;
  assert.equal(resolveWorldPockets(state), 0); assert.equal(state.events.length, 1);
});

test("sea alone cannot encircle an occupied island or invent a capturing country", () => {
  const state = game();
  let island = -1;
  for (let cell = COLS + 1; cell < COLS * (ROWS - 1) - 1; cell++) {
    if (cell % COLS === 0 || cell % COLS === COLS - 1 || !initialOwners[cell] || initialOwners[cell] === german) continue;
    if (![cell - 1, cell + 1, cell - COLS, cell + COLS].some(next => initialOwners[next])) { island = cell; break; }
  }
  assert.ok(island >= 0);
  const old = countries[initialOwners[island] - 1].id;
  state.wars.push({ a: "germany", b: old, at: 0 }); state.territory[island] = german; state.revision++;
  const unit = army(state, "light", "germany", island);
  assert.equal(resolveWorldPockets(state), 0); assert.equal(state.territory[island], german); assert.ok(state.units.includes(unit));
});

test("coastal city labels just offshore use their local land, including an already painted city footprint", () => {
  for (const prepaint of [false, true]) {
    const state = game(), source = cities.find(city => city.id === "france-6")!;
    assert.equal(initialOwners[worldCell(source)], 0, "Brest's atlas label is just offshore");
    const land = nearestLand(source, new Set([french]))!, center = worldCell(land);
    assert.ok(Math.hypot(land.x - source.x, land.y - source.y) <= .75);
    const col = center % COLS, row = Math.floor(center / COLS), ring: number[] = [];
    const city = { id: source.id, name: source.name, x: source.x, y: source.y, home: "france", owner: "france",
      terrain: source.terrain, port: true, capturing: "germany", progress: 8, production: 42 };
    state.cities = [city];
    for (let y = row - 3; y <= row + 3; y++) for (let x = col - 3; x <= col + 3; x++) {
      const cell = y * COLS + x;
      if (!initialOwners[cell]) continue;
      assert.equal(initialOwners[cell], french);
      if (x === col - 3 || x === col + 3 || y === row - 3 || y === row + 3) { state.territory[cell] = german; ring.push(cell); }
    }
    const berlin = nearestLand(cities.find(item => item.id === "germany-0")!, new Set([german]))!;
    ring.sort((a, b) => Math.hypot(cellPoint(a).x - berlin.x, cellPoint(a).y - berlin.y) - Math.hypot(cellPoint(b).x - berlin.x, cellPoint(b).y - berlin.y));
    const path = worldPath(cellPoint(ring[0]), berlin, initialOwners, new Set([german, french]));
    assert.ok(path.length > 0);
    let previous = ring[0];
    for (const point of path) {
      const cell = worldCell(point), x = cell % COLS, y = Math.floor(cell / COLS);
      assert.ok(!(x > col - 3 && x < col + 3 && y > row - 3 && y < row + 3));
      state.territory[cell] = german;
      if (x !== previous % COLS && y !== Math.floor(previous / COLS)) {
        state.territory[Math.floor(previous / COLS) * COLS + x] = german;
        state.territory[y * COLS + previous % COLS] = german;
      }
      previous = cell;
    }
    if (prepaint) for (let y = row - 2; y <= row + 2; y++) for (let x = col - 2; x <= col + 2; x++) {
      const cell = y * COLS + x;
      if (state.territory[cell] && Math.hypot((x + .5) * CELL - city.x, (y + .5) * CELL - city.y) <= .75) state.territory[cell] = german;
    }
    state.revision++;
    assert.ok(resolveWorldPockets(state) > 0);
    assert.equal(city.owner, "germany"); assert.equal(city.production, 0); assert.equal(city.progress, 0);
    assert.equal(state.events.length, 1);
  }
});
