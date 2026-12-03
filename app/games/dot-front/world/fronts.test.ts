import assert from "node:assert/strict";
import test from "node:test";
import { CELL, COLS, ROWS, countryIndexById, worldCell } from "./geography";
import { updateWorldFrontCells, updateWorldFrontCellsSince, worldFrontSections } from "./fronts";
import type { WorldGame } from "./types";

const own = countryIndexById.get("germany")!, foe = countryIndexById.get("poland")!, neutral = countryIndexById.get("france")!;
function fixture(): WorldGame {
  const territory = new Uint16Array(COLS * ROWS);
  for (let y = 40; y < 160; y++) for (let x = 40; x < 220; x++) territory[y * COLS + x] = x < 160 ? own : x < 200 ? foe : neutral;
  return { version: 1, id: "front-index", player: "germany", elapsed: 0, nextId: 1, seed: 1, month: 0, nextAi: 0,
    territory, revision: 0, countries: Object.fromEntries(["germany", "poland", "france"].map(id => [id,
      { id, money: 0, shortage: 0, artillery: 0, aircraft: 0, losses: 0 }])), cities: [], units: [],
    wars: [{ a: "germany", b: "poland", at: 0 }], justifications: [], events: [], nextEvent: 1, result: null };
}

test("front sections contain only real hostile land edges and distinct passable positions on both sides", () => {
  const game = fixture(), sections = worldFrontSections(game);
  assert.ok(sections.length > 4, "a long front has several separate sectors");
  assert.equal(sections.flatMap(section => section.edges).length, 120);
  for (const section of sections) {
    assert.deepEqual(new Set([section.a, section.b]), new Set(["germany", "poland"]));
    for (const [country, points] of [[section.a, section.pointsA], [section.b, section.pointsB]] as const) {
      assert.equal(new Set(points.map(point => point.cell)).size, points.length);
      assert.ok(points.every(point => game.territory[worldCell(point)] === countryIndexById.get(country)));
      assert.ok(points.every(point => Math.abs(Math.hypot(point.nx, point.ny) - 1) < 1e-8));
    }
    assert.ok(section.edges.every(edge => edge.a.x === 80 && edge.b.x === 80 && edge.b.y - edge.a.y === CELL));
  }
});

test("one-cell occupation refreshes only its neighborhood and exactly matches a clean full rebuild", () => {
  const game = fixture(), territory = game.territory;
  let reads = 0;
  game.territory = new Proxy(game.territory, { get(target, key) {
    if (typeof key === "string" && /^\d+$/.test(key)) reads++;
    return Reflect.get(target, key, target);
  } });
  const original = worldFrontSections(game); assert.ok(reads >= COLS * ROWS);
  reads = 0;
  assert.equal(worldFrontSections(game), original); assert.equal(reads, 0, "shared queries do not rescan the world");
  const cell = 90 * COLS + 160;
  game.territory[cell] = own; game.revision++;
  updateWorldFrontCells(game, [cell]);
  const incremental = worldFrontSections(game);
  assert.ok(reads <= 32, `one changed cell reads a bounded five-cell edge neighborhood: ${reads}`);
  const fresh = { ...game, territory: territory.slice() };
  assert.deepEqual(incremental, worldFrontSections(fresh));
  assert.notEqual(incremental, original);
});

test("incremental discovery is independent of changed-cell iteration order and snapshot cache history", () => {
  const game = fixture(), restored = structuredClone(game);
  worldFrontSections(game); worldFrontSections(restored);
  const cells = Array.from({ length: 20 }, (_, index) => (60 + index) * COLS + 160);
  for (const state of [game, restored]) { for (const cell of cells) state.territory[cell] = own; state.revision++; }
  updateWorldFrontCells(game, cells); updateWorldFrontCells(restored, [...cells].reverse());
  assert.deepEqual(worldFrontSections(game), worldFrontSections(restored));
  assert.deepEqual(worldFrontSections(game), worldFrontSections(structuredClone(restored)));
});

test("batched worker revisions retain exact fronts without rescanning the world", () => {
  const game = fixture(), territory = game.territory;
  let reads = 0;
  game.territory = new Proxy(territory, { get(target, key) {
    if (typeof key === "string" && /^\d+$/.test(key)) reads++;
    return Reflect.get(target, key, target);
  } });
  worldFrontSections(game); reads = 0;
  const changed = [90 * COLS + 160, 105 * COLS + 159];
  game.territory[changed[0]] = own;
  game.territory[changed[1]] = foe;
  game.revision += 4;
  updateWorldFrontCellsSince(game, changed, 0);
  const incremental = worldFrontSections(game);
  assert.ok(reads < 80, `a complete four-revision delta only reads its changed neighborhoods: ${reads}`);
  assert.deepEqual(incremental, worldFrontSections({ ...game, territory: territory.slice() }));
  const previous = incremental; reads = 0;
  game.revision += 2; updateWorldFrontCellsSince(game, [], 4);
  assert.equal(worldFrontSections(game), previous, "a batch with no final political difference advances its cache revision");
  assert.equal(reads, 0);
  game.territory[100 * COLS + 160] = own; game.revision++;
  updateWorldFrontCellsSince(game, [], 5);
  assert.deepEqual(worldFrontSections(game), worldFrontSections({ ...game, territory: territory.slice() }));
  assert.ok(reads >= COLS * ROWS, "a stale delta base cannot leave old front geometry cached");
});

test("war and ceasefire changes refilter political edges without reading the raster again", () => {
  const game = fixture();
  let reads = 0;
  game.territory = new Proxy(game.territory, { get(target, key) {
    if (typeof key === "string" && /^\d+$/.test(key)) reads++;
    return Reflect.get(target, key, target);
  } });
  worldFrontSections(game); reads = 0;
  game.wars.push({ a: "poland", b: "france", at: 0 });
  assert.ok(worldFrontSections(game).some(section => section.a === "france" || section.b === "france"));
  game.treaties = [{ kind: "ceasefire", a: "germany", b: "poland", at: 0, until: 120 }];
  assert.ok(worldFrontSections(game).every(section => section.a !== "germany" && section.b !== "germany"));
  assert.equal(reads, 0);
  game.elapsed = 120;
  assert.ok(worldFrontSections(game).every(section => section.a !== "germany" && section.b !== "germany"), "expiry never reactivates a war ended by ceasefire");
  const oldWar = game.wars.find(war => war.a === "germany" || war.b === "germany")!;
  oldWar.at = 120;
  assert.ok(worldFrontSections(game).some(section => section.a === "germany" || section.b === "germany"), "a later actual declaration creates a front again");
  oldWar.at = 0;
  game.countries.france.capitulated = true;
  assert.deepEqual(worldFrontSections(game), []);
  assert.equal(reads, 0, "ceasefire history and new declarations reuse political geometry");
});

test("missed revisions and replaced territories rebuild once instead of preserving obsolete front lines", () => {
  const game = fixture(); worldFrontSections(game);
  for (let y = 40; y < 160; y++) game.territory[y * COLS + 159] = foe;
  game.revision += 2; updateWorldFrontCells(game, []);
  const changed = worldFrontSections(game);
  assert.ok(changed.flatMap(section => section.edges).every(edge => edge.a.x === 79.5));
  assert.deepEqual(changed, worldFrontSections(structuredClone(game)));
  game.territory = new Uint16Array(COLS * ROWS);
  assert.deepEqual(worldFrontSections(game), []);
});
