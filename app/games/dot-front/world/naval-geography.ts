import type { Point } from "../config";
import { CELL, COLS, ROWS, cellPoint, initialOwners, isWorldLand, registerWorldCoastline,
  worldCell } from "./geography";

export const MAX_WATER_PATH_NODES = 120_000;
export const MAX_WATER_PATH_POINTS = 4096;
export type CoastalAccess = { land: Point; water: Point; landPath: Point[] };
const SIZE = COLS * ROWS;
const directions = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [-1, -1], [1, -1]] as const;
const squared = (a: Point, b: Point) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
const copyPoint = (point: Point): Point => ({ x: point.x, y: point.y });
const seaCell = (cell: number, owners: ArrayLike<number>) => cell >= 0 && cell < SIZE && owners[cell] === 0;

export function isWorldSea(point: Point, owners: ArrayLike<number> = initialOwners): boolean {
  return seaCell(worldCell(point), owners);
}

/** Water-only supercover: sailing diagonally between two land corners is not
 * permitted, even if both endpoint cells are water. No longitude wrapping. */
export function waterLineClear(from: Point, to: Point, owners: ArrayLike<number> = initialOwners): boolean {
  if (!isWorldSea(from, owners) || !isWorldSea(to, owners)) return false;
  let x = Math.floor(from.x / CELL), y = Math.floor(from.y / CELL);
  const ex = Math.floor(to.x / CELL), ey = Math.floor(to.y / CELL), dx = to.x - from.x, dy = to.y - from.y;
  const sx = Math.sign(dx), sy = Math.sign(dy), deltaX = sx ? Math.abs(CELL / dx) : Infinity,
    deltaY = sy ? Math.abs(CELL / dy) : Infinity;
  let nextX = sx ? (((sx > 0 ? x + 1 : x) * CELL) - from.x) / dx : Infinity;
  let nextY = sy ? (((sy > 0 ? y + 1 : y) * CELL) - from.y) / dy : Infinity;
  const open = (cx: number, cy: number) => cx >= 0 && cy >= 0 && cx < COLS && cy < ROWS && seaCell(cy * COLS + cx, owners);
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

let atlasComponents: Uint32Array | undefined;
function immutableCoast(owners: ArrayLike<number>): boolean {
  return owners === initialOwners || owners instanceof Uint16Array && registerWorldCoastline(owners);
}
function components(owners: ArrayLike<number>): Uint32Array {
  const shared = immutableCoast(owners);
  if (shared && atlasComponents) return atlasComponents;
  const labels = new Uint32Array(SIZE), queue = new Uint32Array(SIZE);
  let component = 0;
  for (let start = 0; start < SIZE; start++) {
    if (!seaCell(start, owners) || labels[start]) continue;
    labels[start] = ++component;
    let head = 0, tail = 1; queue[0] = start;
    while (head < tail) {
      const cell = queue[head++], x = cell % COLS;
      for (let direction = 0; direction < 4; direction++) {
        const next = direction === 0 ? x > 0 ? cell - 1 : -1
          : direction === 1 ? x + 1 < COLS ? cell + 1 : -1
            : direction === 2 ? cell >= COLS ? cell - COLS : -1
              : cell + COLS < SIZE ? cell + COLS : -1;
        if (!seaCell(next, owners) || labels[next]) continue;
        labels[next] = component; queue[tail++] = next;
      }
    }
  }
  if (shared) atlasComponents = labels;
  return labels;
}

/** Geometric nearest water within a bounded local search; never snaps a
 * requested coastal embarkation to an unrelated ocean across the world. */
export function nearestSea(point: Point, owners: ArrayLike<number> = initialOwners, maxDistance = 8): Point | null {
  const cell = worldCell(point);
  if (cell < 0 || !Number.isFinite(maxDistance) || maxDistance < 0) return null;
  if (isWorldSea(point, owners)) return copyPoint(point);
  const radius = Math.min(Math.ceil(maxDistance / CELL) + 1, Math.max(COLS, ROWS));
  const cx = cell % COLS, cy = Math.floor(cell / COLS);
  let best = -1, distance = maxDistance * maxDistance + 1e-9;
  for (let y = Math.max(0, cy - radius); y <= Math.min(ROWS - 1, cy + radius); y++) {
    for (let x = Math.max(0, cx - radius); x <= Math.min(COLS - 1, cx + radius); x++) {
      const index = y * COLS + x; if (!seaCell(index, owners)) continue;
      const value = squared(point, cellPoint(index));
      if (value < distance || value === distance && (best < 0 || index < best)) { best = index; distance = value; }
    }
  }
  return best < 0 ? null : cellPoint(best);
}

class WaterWorkspace {
  readonly stamps = new Uint32Array(SIZE);
  readonly costs = new Float64Array(SIZE);
  readonly parents = new Int32Array(SIZE);
  readonly positions = new Int32Array(SIZE);
  readonly heap = new Int32Array(SIZE);
  generation = 0;
  length = 0;
  endX = 0;
  endY = 0;
  reset(end: number) {
    this.generation = (this.generation + 1) >>> 0;
    if (!this.generation) { this.stamps.fill(0); this.generation = 1; }
    this.length = 0; this.endX = end % COLS; this.endY = Math.floor(end / COLS);
  }
  remaining(cell: number) {
    const x = Math.abs(cell % COLS - this.endX), y = Math.abs(Math.floor(cell / COLS) - this.endY);
    return Math.max(x, y) + (Math.SQRT2 - 1) * Math.min(x, y);
  }
  before(a: number, b: number): boolean {
    const ah = this.remaining(a), bh = this.remaining(b), af = this.costs[a] + ah, bf = this.costs[b] + bh;
    return af < bf || af === bf && (ah < bh || ah === bh && a < b);
  }
  raise(cell: number) {
    let index = this.positions[cell];
    while (index > 0) {
      const parent = (index - 1) >> 1, other = this.heap[parent];
      if (!this.before(cell, other)) break;
      this.heap[index] = other; this.positions[other] = index; index = parent;
    }
    this.heap[index] = cell; this.positions[cell] = index;
  }
  add(cell: number, cost: number, parent: number) {
    this.stamps[cell] = this.generation; this.costs[cell] = cost; this.parents[cell] = parent;
    this.positions[cell] = this.length; this.heap[this.length++] = cell; this.raise(cell);
  }
  pop(): number {
    const first = this.heap[0], last = this.heap[--this.length]; this.positions[first] = -1;
    if (!this.length) return first;
    let index = 0;
    while (index * 2 + 1 < this.length) {
      let child = index * 2 + 1;
      if (child + 1 < this.length && this.before(this.heap[child + 1], this.heap[child])) child++;
      const other = this.heap[child]; if (!this.before(other, last)) break;
      this.heap[index] = other; this.positions[other] = index; index = child;
    }
    this.heap[index] = last; this.positions[last] = index; return first;
  }
}
let workspace: WaterWorkspace | undefined;
const routes = new Map<string, readonly Point[]>();
const failedRoutes = new Map<string, true>();
const pathWork = { searches: 0, corridorHits: 0, failureHits: 0 };
/** Monotonic work counters for deterministic fleet performance checks. */
export const waterPathWork = () => ({ ...pathWork });
function rememberFailure(key: string): Point[] {
  if (failedRoutes.size >= 128) failedRoutes.delete(failedRoutes.keys().next().value!);
  failedRoutes.set(key, true);
  return [];
}
function routeResult(path: readonly Point[], from: Point, to: Point): Point[] {
  const result = path.map(copyPoint);
  if (result.length && squared(result[0], from) < 1e-16) result.shift();
  if (!result.length || squared(result[result.length - 1], to) > 1e-16) result.push(copyPoint(to));
  return result;
}

/** A* over actual water cells, with one reusable bounded heap workspace.
 * Rare ocean-spanning detours use a finite full-grid BFS fallback after the
 * default A* budget; smaller caller budgets remain strict.
 * Registered campaign coastlines share connected-ocean labels and a small
 * route cache; mutations of arbitrary test/editor grids are never cached. */
export function waterPath(from: Point, to: Point, owners: ArrayLike<number> = initialOwners,
  maxNodes = MAX_WATER_PATH_NODES): Point[] {
  if (!isWorldSea(from, owners) || !isWorldSea(to, owners) || !Number.isFinite(maxNodes) || maxNodes < 1) return [];
  if (waterLineClear(from, to, owners)) return [copyPoint(to)];
  const start = worldCell(from), end = worldCell(to), shared = immutableCoast(owners);
  const reusable = shared && maxNodes >= MAX_WATER_PATH_NODES, key = `${start}:${end}`;
  if (reusable && failedRoutes.has(key)) { pathWork.failureHits++; return []; }
  const labels = components(owners);
  if (labels[start] !== labels[end]) return reusable ? rememberFailure(key) : [];
  const cached = reusable ? routes.get(key) : undefined;
  if (cached) return routeResult(cached, from, to);
  if (reusable) {
    // A fleet's formation points differ, but its long ocean corridor does not.
    // Reuse only when BOTH short connectors are demonstrably water-only. This
    // avoids 600 independent continent-scale searches without crossing capes,
    // disconnected lagoons, land corners or changing the exact destination.
    for (const path of routes.values()) {
      const first = path[0], last = path[path.length - 1];
      if (squared(from, first) > 400 || squared(last, to) > 400 ||
        !waterLineClear(from, first, owners) || !waterLineClear(last, to, owners)) continue;
      pathWork.corridorHits++;
      return routeResult(path, from, to);
    }
  }
  pathWork.searches++;
  const search = workspace ??= new WaterWorkspace(); search.reset(end); search.add(start, 0, -1);
  const limit = Math.min(MAX_WATER_PATH_NODES, Math.floor(maxNodes));
  const finish = (): Point[] => {
    const reversed: Point[] = [];
    for (let cursor = end; cursor >= 0; cursor = search.parents[cursor]) reversed.push(cellPoint(cursor));
    reversed.reverse();
    // Collinear reduction preserves every coast/corner decision exactly.
    const path = reversed.filter((point, index) => !index || index === reversed.length - 1 || Math.abs(
      (point.x - reversed[index - 1].x) * (reversed[index + 1].y - point.y) -
      (point.y - reversed[index - 1].y) * (reversed[index + 1].x - point.x)) > 1e-8);
    if (path.length + 1 > MAX_WATER_PATH_POINTS) return reusable ? rememberFailure(key) : [];
    if (shared && maxNodes >= MAX_WATER_PATH_NODES) {
      if (routes.size >= 128) routes.delete(routes.keys().next().value!);
      routes.set(key, path);
    }
    return routeResult(path, from, to);
  };
  let expanded = 0;
  while (search.length && expanded < limit) {
    const cell = search.pop();
    if (cell === end) return finish();
    expanded++;
    const x = cell % COLS, y = Math.floor(cell / COLS);
    for (const [dx, dy] of directions) {
      const nx = x + dx, ny = y + dy, next = ny * COLS + nx;
      if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS || !seaCell(next, owners) ||
        dx && dy && (!seaCell(y * COLS + nx, owners) || !seaCell(ny * COLS + x, owners))) continue;
      const known = search.stamps[next] === search.generation;
      if (known && search.positions[next] < 0) continue;
      const cost = search.costs[cell] + (dx && dy ? Math.SQRT2 : 1);
      if (known) {
        if (cost >= search.costs[next]) continue;
        search.costs[next] = cost; search.parents[next] = cell; search.raise(next);
      } else search.add(next, cost, cell);
    }
  }
  if (maxNodes >= MAX_WATER_PATH_NODES && search.length) {
    // Reuse the heap buffer as a FIFO; each cell is visited once at most.
    // Cardinal connectivity already rejected unreachable oceans above.
    search.reset(end);
    let head = 0, tail = 1;
    search.heap[0] = start; search.stamps[start] = search.generation; search.parents[start] = -1;
    while (head < tail) {
      const cell = search.heap[head++];
      if (cell === end) return finish();
      const x = cell % COLS, y = Math.floor(cell / COLS);
      for (const [dx, dy] of directions) {
        const nx = x + dx, ny = y + dy, next = ny * COLS + nx;
        if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS || !seaCell(next, owners) ||
          search.stamps[next] === search.generation ||
          dx && dy && (!seaCell(y * COLS + nx, owners) || !seaCell(ny * COLS + x, owners))) continue;
        search.stamps[next] = search.generation; search.parents[next] = cell; search.heap[tail++] = next;
      }
    }
  }
  return reusable ? rememberFailure(key) : [];
}

const coastCache = new WeakMap<object, Map<string, CoastalAccess>>();
const cloneAccess = (access: CoastalAccess): CoastalAccess => ({ land: copyPoint(access.land), water: copyPoint(access.water),
  landPath: access.landPath.map(copyPoint) });
function localLand(origin: Point, owners: ArrayLike<number>, allowed?: ReadonlySet<number>): Point | null {
  if (isWorldLand(origin, owners, allowed)) return copyPoint(origin);
  const cell = worldCell(origin); if (cell < 0) return null;
  const cx = cell % COLS, cy = Math.floor(cell / COLS); let best: Point | null = null, distance = 1 + 1e-9;
  for (let y = Math.max(0, cy - 2); y <= Math.min(ROWS - 1, cy + 2); y++) for (let x = Math.max(0, cx - 2); x <= Math.min(COLS - 1, cx + 2); x++) {
    const point = cellPoint(y * COLS + x), value = squared(origin, point);
    if (isWorldLand(point, owners, allowed) && value < distance) { best = point; distance = value; }
  }
  return best;
}

/** Find a shore reachable FROM the city/target through legal land, never a
 * nearby but disconnected island. Cities with a sub-cell sea anchor use their
 * existing adjacent local land; inland cities outside the radius return null.
 * `seaFrom` restricts the shore to the boat's current connected body of water. */
export function coastalAccess(origin: Point, owners: ArrayLike<number> = initialOwners,
  allowedOwners?: ReadonlySet<number>, maxDistance = 8, seaFrom?: Point): CoastalAccess | null {
  if (worldCell(origin) < 0 || !Number.isFinite(maxDistance) || maxDistance < 0 || maxDistance > 64 || allowedOwners?.size === 0) return null;
  const source = localLand(origin, owners, allowedOwners); if (!source) return null;
  const labels = seaFrom ? components(owners) : undefined, sea = seaFrom ? worldCell(seaFrom) : -1;
  if (seaFrom && (!isWorldSea(seaFrom, owners) || !labels![sea])) return null;
  const shared = immutableCoast(owners), key = `${origin.x}:${origin.y}:${maxDistance}:${allowedOwners ? [...allowedOwners].sort((a, b) => a - b).join(",") : "*"}:${seaFrom ? labels![sea] : "*"}`;
  let cache = shared ? coastCache.get(owners) : undefined;
  const cached = cache?.get(key);
  if (cached && cached.landPath.every(point => isWorldLand(point, owners, allowedOwners)) &&
    (!seaFrom || labels![worldCell(cached.water)] === labels![sea])) return cloneAccess(cached);
  const start = worldCell(source), parents = new Map<number, number>([[start, -1]]), queue: number[] = [start];
  let best = -1, berth = -1, distance = Infinity;
  const radius = maxDistance * maxDistance + 1e-9;
  for (let head = 0; head < queue.length; head++) {
    const cell = queue[head], point = cellPoint(cell), value = squared(origin, point), x = cell % COLS, y = Math.floor(cell / COLS);
    for (let direction = 0; direction < 4; direction++) {
      const [dx, dy] = directions[direction], nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) continue;
      const next = ny * COLS + nx;
      if (seaCell(next, owners)) {
        if (value <= radius && (!seaFrom || labels![next] === labels![sea]) && (value < distance || value === distance && (cell < best || cell === best && next < berth))) {
          best = cell; berth = next; distance = value;
        }
      } else if (!parents.has(next) && isWorldLand(cellPoint(next), owners, allowedOwners) && squared(origin, cellPoint(next)) <= radius) {
        parents.set(next, cell); queue.push(next);
      }
    }
  }
  if (best < 0) return null;
  const landPath: Point[] = [];
  for (let cursor = best; cursor >= 0; cursor = parents.get(cursor)!) landPath.push(cellPoint(cursor));
  landPath.reverse();
  if (squared(landPath[0], source) > 1e-16) landPath.unshift(source);
  const access = { land: cellPoint(best), water: cellPoint(berth), landPath };
  if (shared) {
    if (!cache) { cache = new Map(); coastCache.set(owners, cache); }
    if (cache.size >= 512) cache.delete(cache.keys().next().value!);
    cache.set(key, cloneAccess(access));
  }
  return access;
}

/** Ground continuation after disembarkation; reverse the validated local land
 * path so the returned path runs FROM the shore TO the requested destination. */
export function landingAccess(target: Point, owners: ArrayLike<number> = initialOwners,
  allowedOwners?: ReadonlySet<number>, maxDistance = 16, seaFrom?: Point): CoastalAccess | null {
  if (!isWorldLand(target, owners, allowedOwners)) return null;
  const access = coastalAccess(target, owners, allowedOwners, maxDistance, seaFrom); if (!access) return null;
  access.landPath.reverse();
  if (squared(access.landPath[access.landPath.length - 1], target) > 1e-16) access.landPath.push(copyPoint(target));
  return access;
}
