import assert from "node:assert/strict";
import test from "node:test";
import { CELL, COLS, ROWS, countryIndexById, initialOwners } from "./geography";
import { WORLD_SEA_NEIGHBOR_DISTANCE, worldWarNeighborKind, worldWarNeighbors } from "./war-neighbors";

const a = countryIndexById.get("germany")!, b = countryIndexById.get("poland")!, c = countryIndexById.get("france")!;
function fixture(fill = 0) {
  const game = { territory: new Uint16Array(COLS * ROWS).fill(fill), revision: 0 };
  return { game, put(x: number, y: number, owner: number) { game.territory[y * COLS + x] = owner; } };
}
const kind = (game: { territory: Uint16Array; revision: number }) => worldWarNeighborKind(game, "germany", "poland");

test("the real1936 atlas permits land and short sea neighbors but rejects Oman–Bulgaria", () => {
  const game = { territory: initialOwners.slice(), revision: 0 };
  assert.equal(worldWarNeighborKind(game, "germany", "poland"), "land");
  assert.equal(worldWarNeighborKind(game, "germany", "uk"), "sea");
  assert.equal(worldWarNeighborKind(game, "oman", "bulgaria"), null);
  assert.equal(worldWarNeighborKind(game, "bulgaria", "oman"), null);
  assert.equal(worldWarNeighborKind(game, "germany", "japan"), null);
  assert.equal(worldWarNeighborKind(game, "bulgaria", "usa"), null);
  // The actual atlas includes colonial possessions, not just European capitals.
  assert.equal(worldWarNeighborKind(game, "uk", "france"), "land");
  assert.equal(worldWarNeighborKind(game, "germany", "germany"), null);
  assert.equal(worldWarNeighborKind(game, "missing", "germany"), null);
});

test("short water crossings include both shore edges and have a strict finite distance", () => {
  const f = fixture(), steps = WORLD_SEA_NEIGHBOR_DISTANCE / CELL;
  assert.ok(Number.isInteger(steps));
  f.put(10, 10, a); f.put(10 + steps, 10, b);
  assert.equal(kind(f.game), "sea");
  f.put(10 + steps, 10, 0); f.put(11 + steps, 10, b); f.game.revision++;
  assert.equal(kind(f.game), null, "one extra water step is too far despite sharing the same ocean");
});

test("water adjacency cannot cross a land barrier or a narrow isthmus", () => {
  const f = fixture(); f.put(10, 100, a); f.put(20, 100, b);
  for (let y = 0; y < ROWS; y++) f.put(15, y, c);
  assert.equal(kind(f.game), null, "near coasts on opposite blocked seas are not neighbors");
  f.put(15, 100, 0); f.game.revision++;
  assert.equal(kind(f.game), "sea", "opening a real water corridor enables the nearby relation");
});

test("a third nearby island does not hide two countries connected by short water", () => {
  const f = fixture(); f.put(10, 100, a); f.put(20, 100, b); f.put(15, 100, c);
  const graph = worldWarNeighbors(f.game);
  assert.equal(graph.get("germany")!.get("poland"), "sea");
  assert.equal(graph.get("poland")!.get("germany"), "sea");
  assert.equal(graph.get("germany")!.get("france"), "sea");
  assert.equal(graph.get("poland")!.get("france"), "sea");
});

test("land adjacency uses real cardinal edges, never diagonal contact or row wrapping", () => {
  const f = fixture(c); f.put(10, 100, a); f.put(11, 101, b);
  assert.equal(kind(f.game), null);
  f.put(11, 100, b); f.game.revision++;
  assert.equal(kind(f.game), "land");
  const edge = fixture(c); edge.put(COLS - 1, 100, a); edge.put(0, 101, b);
  assert.equal(kind(edge.game), null);
});

test("conquered territory changes neighbors and losing the coast invalidates a prior sea proof", () => {
  const f = fixture(); f.put(10, 100, a); f.put(50, 100, b);
  assert.equal(kind(f.game), null);
  f.put(20, 100, b); f.game.revision++;
  assert.equal(kind(f.game), "sea", "a newly controlled nearby shore is sufficient without a capital or port");
  f.put(20, 100, c); f.game.revision++;
  assert.equal(kind(f.game), null, "an old positive cannot survive losing its endpoint");
  f.put(11, 100, b); f.game.revision++;
  assert.equal(kind(f.game), "land");
  f.put(11, 100, c); f.game.revision++;
  assert.equal(kind(f.game), null, "losing the border also invalidates its proof");
});

test("a stored positive sea proof rechecks its water corridor when geography changes", () => {
  const f = fixture(); f.put(10, 100, a); f.put(20, 100, b);
  assert.equal(kind(f.game), "sea");
  for (let y = 0; y < ROWS; y++) f.put(15, y, c);
  f.game.revision++;
  assert.equal(kind(f.game), null);
});

test("graph caches follow territory identity/revision and do not modify persistent game state", () => {
  const f = fixture(); f.put(10, 100, a); f.put(20, 100, b);
  const keys = Object.keys(f.game), before = f.game.territory.slice(), first = worldWarNeighbors(f.game);
  assert.equal(worldWarNeighbors(f.game), first);
  f.game.revision++;
  assert.equal(kind(f.game), "sea", "unrelated revisions retain a still-valid short proof");
  const second = worldWarNeighbors(f.game); assert.notEqual(second, first);
  assert.equal(second.get("germany")!.get("poland"), "sea");
  f.game.territory = f.game.territory.slice(); f.game.territory[100 * COLS + 20] = c;
  assert.equal(kind(f.game), null, "snapshot replacement invalidates a proof even at the same revision");
  assert.notEqual(worldWarNeighbors(f.game), second);
  assert.deepEqual(Object.keys(f.game), keys);
  before[100 * COLS + 20] = c; assert.deepEqual(f.game.territory, before);
});

test("all surveyed pairs are symmetric and land takes precedence over another sea connection", () => {
  const f = fixture(); f.put(10, 100, a); f.put(11, 100, b); f.put(30, 100, a); f.put(40, 100, b);
  const graph = worldWarNeighbors(f.game);
  assert.equal(graph.get("germany")!.get("poland"), "land");
  for (const [left, row] of graph) for (const [right, relation] of row) {
    assert.notEqual(left, right); assert.equal(graph.get(right)!.get(left), relation);
  }
});
