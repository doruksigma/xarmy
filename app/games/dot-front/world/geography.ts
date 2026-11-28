import atlas from "./world-data.json";

export type WorldPoint = { x: number; y: number };
export type WorldCountry = (typeof atlas.countries)[number];
export type WorldCity = (typeof atlas.cities)[number];
export type WorldTerrain = "plains" | "urban" | "forest" | "mountain" | "desert" | "marsh";
export const WORLD_WIDTH = 540;
export const WORLD_HEIGHT = 330;
export const CELL = .5;
export const COLS = 1080;
export const ROWS = 660;
export const MAX_PATH_NODES = 24_000;
export const data = atlas;
export const countries: readonly WorldCountry[] = atlas.countries;
export const cities: readonly WorldCity[] = atlas.cities;
/** Zero is sea; stable atlas order assigns country ownership values 1..92. */
export const countryIndexById = new Map(countries.map((country, index) => [country.id, index + 1]));

function decode(runs: readonly number[], limit: number): Uint16Array {
  const result = new Uint16Array(COLS * ROWS);
  let offset = 0;
  for (let index = 0; index < runs.length; index += 2) {
    const value = runs[index], count = runs[index + 1];
    if (!Number.isInteger(value) || value < 0 || value > limit || !Number.isInteger(count) ||
      count <= 0 || offset + count > result.length) throw new Error("Invalid world atlas run");
    result.fill(value, offset, offset + count); offset += count;
  }
  if (offset !== result.length) throw new Error("Incomplete world atlas");
  return result;
}

/** Copy this array for each campaign; the baseline itself is never mutated. */
export const initialOwners = decode(atlas.ownerRuns, countries.length);
const registeredCoastlines = new WeakSet<Uint16Array>([initialOwners]);
let landComponents: Uint32Array | undefined;

/** Opt in only for campaign arrays whose land/sea mask will remain immutable.
 * Ownership may change. Arbitrary mutable grids keep the uncached path behavior.
 * Existing registrations are O(1); the first registration verifies every cell.
 */
export function registerWorldCoastline(owners: Uint16Array): boolean {
  if (registeredCoastlines.has(owners)) return true;
  if (owners.length !== initialOwners.length) return false;
  for (let cell = 0; cell < owners.length; cell++) if ((owners[cell] === 0) !== (initialOwners[cell] === 0)) return false;
  registeredCoastlines.add(owners); return true;
}

function coastlineComponents(): Uint32Array {
  if (landComponents) return landComponents;
  const labels = new Uint32Array(COLS * ROWS), queue = new Uint32Array(COLS * ROWS);
  let component = 0;
  // Four-way connectivity is equivalent to eight-way movement when a diagonal
  // may not cut blocked corners. Political borders are deliberately ignored.
  for (let start = 0; start < labels.length; start++) {
    if (!initialOwners[start] || labels[start]) continue;
    labels[start] = ++component;
    let head = 0, tail = 1; queue[0] = start;
    while (head < tail) {
      const cell = queue[head++], x = cell % COLS;
      for (let direction = 0; direction < 4; direction++) {
        const next = direction === 0 ? x > 0 ? cell - 1 : -1
          : direction === 1 ? x + 1 < COLS ? cell + 1 : -1
            : direction === 2 ? cell >= COLS ? cell - COLS : -1
              : cell + COLS < labels.length ? cell + COLS : -1;
        if (next < 0 || labels[next] || !initialOwners[next]) continue;
        labels[next] = component; queue[tail++] = next;
      }
    }
  }
  landComponents = labels; return labels;
}
const terrain = Uint8Array.from(decode(atlas.terrainRuns, 5));
const terrainNames: readonly WorldTerrain[] = ["plains", "urban", "forest", "mountain", "desert", "marsh"];
const terrainCosts = [1, 1, 1.35, 1.85, 1.2, 1.6] as const;

export function worldCell(point: WorldPoint): number {
  return !Number.isFinite(point.x) || !Number.isFinite(point.y) || point.x < 0 || point.y < 0 ||
    point.x >= WORLD_WIDTH || point.y >= WORLD_HEIGHT ? -1 : Math.floor(point.y / CELL) * COLS + Math.floor(point.x / CELL);
}

export function cellPoint(index: number): WorldPoint {
  return { x: (index % COLS + .5) * CELL, y: (Math.floor(index / COLS) + .5) * CELL };
}

export function ownerAt(owners: ArrayLike<number>, point: WorldPoint): number {
  const cell = worldCell(point);
  return cell < 0 ? 0 : owners[cell] ?? 0;
}

function allowed(cell: number, owners: ArrayLike<number>, allowedOwners?: ReadonlySet<number>): boolean {
  const owner = owners[cell];
  return cell >= 0 && cell < COLS * ROWS && owner > 0 && (!allowedOwners || allowedOwners.has(owner));
}

export function isWorldLand(point: WorldPoint, owners: ArrayLike<number> = initialOwners, allowedOwners?: ReadonlySet<number>): boolean {
  return allowed(worldCell(point), owners, allowedOwners);
}

export function terrainAt(point: WorldPoint): WorldTerrain {
  const cell = worldCell(point);
  return terrainNames[cell < 0 ? 0 : terrain[cell]];
}

export function worldMovementCost(point: WorldPoint): number {
  const cell = worldCell(point);
  return terrainCosts[cell < 0 ? 0 : terrain[cell]];
}

/** Bounded search; an empty allowed set or a map with no land returns null. */
export function nearestLand(point: WorldPoint, allowedOwners?: ReadonlySet<number>, owners: ArrayLike<number> = initialOwners): WorldPoint | null {
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y) || allowedOwners?.size === 0) return null;
  const bounded = { x: Math.max(0, Math.min(WORLD_WIDTH - .00001, point.x)), y: Math.max(0, Math.min(WORLD_HEIGHT - .00001, point.y)) };
  if (isWorldLand(bounded, owners, allowedOwners)) return bounded;
  const col = Math.floor(bounded.x / CELL), row = Math.floor(bounded.y / CELL);
  let best = -1, distance = Infinity;
  for (let radius = 1; radius < Math.max(COLS, ROWS); radius++) {
    const inspect = (x: number, y: number) => {
      if (x < 0 || x >= COLS || y < 0 || y >= ROWS) return;
      const cell = y * COLS + x;
      if (!allowed(cell, owners, allowedOwners)) return;
      const at = cellPoint(cell), squared = (at.x - bounded.x) ** 2 + (at.y - bounded.y) ** 2;
      if (squared < distance || squared === distance && cell < best) { best = cell; distance = squared; }
    };
    for (let x = col - radius; x <= col + radius; x++) { inspect(x, row - radius); inspect(x, row + radius); }
    for (let y = row - radius + 1; y < row + radius; y++) { inspect(col - radius, y); inspect(col + radius, y); }
    // A diagonally near cell in this ring may be farther away than an axial
    // cell in the next ring. Stop only once unseen rings cannot improve it.
    const outside = (radius + 1) * CELL - Math.max(
      Math.abs(bounded.x - (col + .5) * CELL), Math.abs(bounded.y - (row + .5) * CELL));
    if (best >= 0 && distance <= outside * outside) return cellPoint(best);
  }
  return best < 0 ? null : cellPoint(best);
}

/** Supercover grid traversal blocks diagonal corner cutting and neutral land. */
export function worldLineClear(from: WorldPoint, to: WorldPoint, owners: ArrayLike<number> = initialOwners,
  allowedOwners?: ReadonlySet<number>): boolean {
  if (!isWorldLand(from, owners, allowedOwners) || !isWorldLand(to, owners, allowedOwners)) return false;
  let x = Math.floor(from.x / CELL), y = Math.floor(from.y / CELL);
  const ex = Math.floor(to.x / CELL), ey = Math.floor(to.y / CELL);
  const dx = to.x - from.x, dy = to.y - from.y, sx = Math.sign(dx), sy = Math.sign(dy);
  const deltaX = sx ? Math.abs(CELL / dx) : Infinity, deltaY = sy ? Math.abs(CELL / dy) : Infinity;
  let nextX = sx ? (((sx > 0 ? x + 1 : x) * CELL) - from.x) / dx : Infinity;
  let nextY = sy ? (((sy > 0 ? y + 1 : y) * CELL) - from.y) / dy : Infinity;
  const open = (cx: number, cy: number) => cx >= 0 && cx < COLS && cy >= 0 && cy < ROWS && allowed(cy * COLS + cx, owners, allowedOwners);
  while (x !== ex || y !== ey) {
    if (Math.abs(nextX - nextY) < 1e-10) {
      if (!open(x + sx, y) || !open(x, y + sy)) return false;
      x += sx; y += sy; nextX += deltaX; nextY += deltaY;
    } else if (nextX < nextY) { x += sx; nextX += deltaX; }
    else { y += sy; nextY += deltaY; }
    if (!open(x, y)) return false;
  }
  return true;
}

// A synchronous search reuses a bounded workspace. Each expanded cell can
// discover at most eight neighbors; no search can allocate more than this.
const MAX_DISCOVERED = MAX_PATH_NODES * 8 + 1;
class PathWorkspace {
  readonly stamps = new Uint32Array(COLS * ROWS);
  readonly slots = new Int32Array(COLS * ROWS);
  readonly cells = new Int32Array(MAX_DISCOVERED);
  readonly parents = new Int32Array(MAX_DISCOVERED);
  readonly costs = new Float64Array(MAX_DISCOVERED);
  readonly estimates = new Float64Array(MAX_DISCOVERED);
  readonly remaining = new Float64Array(MAX_DISCOVERED);
  readonly closed = new Uint8Array(MAX_DISCOVERED);
  readonly positions = new Int32Array(MAX_DISCOVERED);
  readonly heap = new Int32Array(MAX_DISCOVERED);
  generation = 0;
  discovered = 0;
  length = 0;

  reset() {
    this.generation = (this.generation + 1) >>> 0;
    if (!this.generation) { this.stamps.fill(0); this.generation = 1; }
    this.discovered = 0; this.length = 0;
  }
  add(cell: number, cost: number, remaining: number, parent: number): number {
    const slot = this.discovered++;
    this.stamps[cell] = this.generation; this.slots[cell] = slot;
    this.cells[slot] = cell; this.costs[slot] = cost; this.remaining[slot] = remaining;
    this.estimates[slot] = cost + remaining; this.parents[slot] = parent; this.closed[slot] = 0;
    this.positions[slot] = this.length; this.heap[this.length++] = slot;
    this.raise(slot); return slot;
  }
  private before(a: number, b: number): boolean {
    return this.estimates[a] < this.estimates[b] || this.estimates[a] === this.estimates[b] &&
      (this.remaining[a] < this.remaining[b] || this.remaining[a] === this.remaining[b] && this.cells[a] < this.cells[b]);
  }
  raise(slot: number) {
    let index = this.positions[slot];
    while (index > 0) {
      const parent = (index - 1) >> 1, other = this.heap[parent];
      if (!this.before(slot, other)) break;
      this.heap[index] = other; this.positions[other] = index; index = parent;
    }
    this.heap[index] = slot; this.positions[slot] = index;
  }
  pop(): number {
    const first = this.heap[0], last = this.heap[--this.length];
    this.positions[first] = -1;
    if (!this.length) return first;
    let index = 0;
    while (index * 2 + 1 < this.length) {
      let child = index * 2 + 1;
      if (child + 1 < this.length && this.before(this.heap[child + 1], this.heap[child])) child++;
      const other = this.heap[child];
      if (!this.before(other, last)) break;
      this.heap[index] = other; this.positions[other] = index; index = child;
    }
    this.heap[index] = last; this.positions[last] = index; return first;
  }
}
let workspace: PathWorkspace | undefined;
const directions = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [-1, -1], [1, -1]] as const;

/** Deterministic A*: the original double-precision costs and tie order are
 * preserved. A decrease-key heap replaces duplicate object nodes; stamped
 * lookup replaces per-search Map/Set allocations without clearing the world.
 */
export function worldPath(from: WorldPoint, to: WorldPoint, owners: ArrayLike<number> = initialOwners,
  allowedOwners?: ReadonlySet<number>, maxNodes = MAX_PATH_NODES): WorldPoint[] {
  if (!isWorldLand(from, owners, allowedOwners) || !Number.isFinite(maxNodes) || maxNodes < 1) return [];
  const goal = nearestLand(to, allowedOwners, owners);
  if (!goal) return [];
  const start = worldCell(from), end = worldCell(goal);
  if (start === end) return [{ ...goal }];
  if (owners instanceof Uint16Array && registeredCoastlines.has(owners)) {
    const components = coastlineComponents();
    if (components[start] !== components[end]) return [];
  }
  const endX = end % COLS, endY = Math.floor(end / COLS);
  const heuristic = (cell: number) => {
    const x = Math.abs(cell % COLS - endX), y = Math.abs(Math.floor(cell / COLS) - endY);
    return Math.max(x, y) + (Math.SQRT2 - 1) * Math.min(x, y);
  };
  const search = workspace ??= new PathWorkspace(); search.reset();
  search.add(start, 0, heuristic(start), -1);
  let expanded = 0;
  const limit = Math.min(MAX_PATH_NODES, Math.floor(maxNodes));
  while (search.length && expanded < limit) {
    const current = search.pop(), currentCell = search.cells[current];
    if (currentCell === end) {
      const path: WorldPoint[] = [cellPoint(end)];
      let cursor = current;
      while (search.cells[cursor] !== start) { cursor = search.parents[cursor]; path.push(cellPoint(search.cells[cursor])); }
      path.reverse();
      if (Math.hypot(path[0].x - from.x, path[0].y - from.y) < 1e-8) path.shift();
      const last = path[path.length - 1];
      if (!last || Math.hypot(last.x - goal.x, last.y - goal.y) > 1e-8) path.push({ ...goal });
      return path;
    }
    search.closed[current] = 1; expanded++;
    const x = currentCell % COLS, y = Math.floor(currentCell / COLS);
    for (const [dx, dy] of directions) {
      const nx = x + dx, ny = y + dy, cell = ny * COLS + nx;
      if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS || !allowed(cell, owners, allowedOwners)) continue;
      const known = search.stamps[cell] === search.generation, slot = known ? search.slots[cell] : -1;
      if (known && search.closed[slot]) continue;
      if (dx && dy && (!allowed(y * COLS + nx, owners, allowedOwners) || !allowed(ny * COLS + x, owners, allowedOwners))) continue;
      const cost = search.costs[current] + (dx && dy ? Math.SQRT2 : 1) * terrainCosts[terrain[cell]];
      if (known) {
        if (cost >= search.costs[slot]) continue;
        search.costs[slot] = cost; search.estimates[slot] = cost + search.remaining[slot]; search.parents[slot] = current;
        search.raise(slot);
      } else search.add(cell, cost, heuristic(cell), current);
    }
  }
  return [];
}
