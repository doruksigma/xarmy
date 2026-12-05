import { CELL, COLS, ROWS, countries, countryIndexById } from "./geography";
import type { WorldGame } from "./types";

/** A nearby coast is not every coast in the same ocean. Count actual cardinal
 * water steps, including the two shore crossings, rather than capital distance. */
export const WORLD_SEA_NEIGHBOR_DISTANCE = 12;
const MAX_STEPS = Math.floor(WORLD_SEA_NEIGHBOR_DISTANCE / CELL);
const SIZE = COLS * ROWS;
export type WorldWarNeighborKind = "land" | "sea";
export type WorldWarNeighbors = ReadonlyMap<string, ReadonlyMap<string, WorldWarNeighborKind>>;
type TerritoryState = Pick<WorldGame, "territory" | "revision">;
type Witness = { a: number; b: number; kind: WorldWarNeighborKind; cells: readonly number[] };
type Index = {
  territory: Uint16Array; revision: number;
  graph: Map<string, Map<string, WorldWarNeighborKind>>;
  shores: number[][]; completed: Set<number>;
};
const indexes = new WeakMap<TerritoryState, Index>();
const witnesses = new WeakMap<TerritoryState, Map<string, Witness>>();
const pair = (a: number, b: number) => a < b ? `${a}:${b}` : `${b}:${a}`;
const neighbors = (cell: number, visit: (next: number) => void) => {
  const x = cell % COLS;
  if (x) visit(cell - 1);
  if (x + 1 < COLS) visit(cell + 1);
  if (cell >= COLS) visit(cell - COLS);
  if (cell + COLS < SIZE) visit(cell + COLS);
};

function remember(game: TerritoryState, index: Index, a: number, b: number, kind: WorldWarNeighborKind, cells: readonly number[]): void {
  if (a === b || !countries[a - 1] || !countries[b - 1]) return;
  const left = index.graph.get(countries[a - 1].id)!, right = index.graph.get(countries[b - 1].id)!;
  if (left.get(countries[b - 1].id) === "land" || kind === "sea" && left.has(countries[b - 1].id)) return;
  left.set(countries[b - 1].id, kind); right.set(countries[a - 1].id, kind);
  let proof = witnesses.get(game); if (!proof) witnesses.set(game, proof = new Map());
  proof.set(pair(a, b), { a, b, kind, cells });
}

function indexFor(game: TerritoryState): Index {
  const old = indexes.get(game);
  if (old?.territory === game.territory && old.revision === game.revision) return old;
  const index: Index = { territory: game.territory, revision: game.revision,
    graph: new Map(countries.map(country => [country.id, new Map()])),
    shores: Array.from({ length: countries.length + 1 }, () => []), completed: new Set() };
  for (let cell = 0; cell < Math.min(SIZE, game.territory.length); cell++) {
    const owner = game.territory[cell]; if (!owner || !countries[owner - 1]) continue;
    const right = cell % COLS + 1 < COLS ? game.territory[cell + 1] : 0;
    const down = cell + COLS < SIZE ? game.territory[cell + COLS] : 0;
    if (right && right !== owner) remember(game, index, owner, right, "land", [cell, cell + 1]);
    if (down && down !== owner) remember(game, index, owner, down, "land", [cell, cell + COLS]);
    if (cell % COLS && game.territory[cell - 1] === 0 || cell % COLS + 1 < COLS && game.territory[cell + 1] === 0 ||
      cell >= COLS && game.territory[cell - COLS] === 0 || cell + COLS < SIZE && game.territory[cell + COLS] === 0)
      index.shores[owner].push(cell);
  }
  indexes.set(game, index); return index;
}

// Every query is synchronous. Reuse a single bounded workspace, with stamps
// instead of clearing the whole ocean for each country's coastal sources.
let workspace: { queue: Uint32Array; stamps: Uint32Array; depth: Uint8Array; parents: Int32Array; generation: number } | undefined;
function seaFor(game: TerritoryState, index: Index, owner: number, target?: number): void {
  if (index.completed.has(owner)) return;
  const work = workspace ??= { queue: new Uint32Array(SIZE), stamps: new Uint32Array(SIZE),
    depth: new Uint8Array(SIZE), parents: new Int32Array(SIZE), generation: 0 };
  work.generation = (work.generation + 1) >>> 0;
  if (!work.generation) { work.stamps.fill(0); work.generation = 1; }
  const generation = work.generation, territory = index.territory;
  let head = 0, tail = 0;
  for (const land of index.shores[owner]) neighbors(land, next => {
    if (territory[next] !== 0 || work.stamps[next] === generation) return;
    work.stamps[next] = generation; work.depth[next] = 1; work.parents[next] = -land - 1; work.queue[tail++] = next;
  });
  let found = false;
  while (head < tail && !found) {
    const cell = work.queue[head++], depth = work.depth[cell];
    neighbors(cell, next => {
      const other = territory[next];
      if (other && other !== owner && countries[other - 1]) {
        if (!index.graph.get(countries[owner - 1].id)!.has(countries[other - 1].id)) {
          const cells = [next]; let cursor = cell;
          while (cursor >= 0) { cells.push(cursor); cursor = work.parents[cursor]; }
          cells.push(-cursor - 1); cells.reverse();
          remember(game, index, owner, other, "sea", cells);
        }
        if (other === target) found = true;
      } else if (other === 0 && depth + 1 < MAX_STEPS && work.stamps[next] !== generation) {
        work.stamps[next] = generation; work.depth[next] = depth + 1; work.parents[next] = cell; work.queue[tail++] = next;
      }
    });
  }
  if (!found) index.completed.add(owner);
}

/** Full monthly survey, shared by every AI candidate in this territory version. */
export function worldWarNeighbors(game: TerritoryState): WorldWarNeighbors {
  const index = indexFor(game);
  for (let owner = 1; owner <= countries.length; owner++) seaFor(game, index, owner);
  return index.graph;
}

/** A UI pair query does not survey every country's ocean. Positive relations
 * also retain a short proof: unrelated occupation can change revision each
 * step without forcing a main-thread world scan while the panel stays open. */
export function worldWarNeighborKind(game: TerritoryState, a: string, b: string): WorldWarNeighborKind | null {
  const owner = countryIndexById.get(a), other = countryIndexById.get(b);
  if (!owner || !other || owner === other) return null;
  const proof = witnesses.get(game)?.get(pair(owner, other));
  if (proof && game.territory[proof.cells[0]] === proof.a && game.territory[proof.cells[proof.cells.length - 1]] === proof.b &&
    (proof.kind === "land" || proof.cells.slice(1, -1).every(cell => game.territory[cell] === 0))) return proof.kind;
  const index = indexFor(game), known = index.graph.get(a)!.get(b);
  if (known) return known;
  if (index.completed.has(owner) || index.completed.has(other)) return null;
  const source = index.shores[owner].length <= index.shores[other].length ? owner : other;
  seaFor(game, index, source, source === owner ? other : owner);
  return index.graph.get(a)!.get(b) ?? null;
}
