import type { Point } from "../config";
import type { WorldUnit } from "./types";

const BIN_SIZE = 8;
// A national army has at most 600 members; building bins for one or two
// local decisions costs more than its cheap bounded scan. Index larger
// multi-country contact arrays, where rejecting distant bins pays off.
const LINEAR_LIMIT = 1024;
type Index = Map<number, Map<number, number[]>>;

/** Keep the original inclusive Math.hypot boundary. The square comparison is
 * used only far enough from it that floating-point rounding cannot decide the
 * result; near ties still use the original predicate. */
export function withinTacticalRange(a: Point, b: Point, range: number): boolean {
  const dx = a.x - b.x, dy = a.y - b.y;
  if (!Number.isFinite(range) || range < 0) return Math.hypot(dx, dy) <= range;
  const squared = dx * dx + dy * dy, radius = range * range;
  const tolerance = Math.max(1e-10, radius * Number.EPSILON * 8);
  if (Math.abs(dx) > range + tolerance || Math.abs(dy) > range + tolerance) return false;
  if (squared < radius - tolerance) return true;
  if (squared > radius + tolerance) return false;
  return Math.hypot(dx, dy) <= range;
}

function linear(army: readonly WorldUnit[], point: Point, range: number): WorldUnit[] {
  if (!Number.isFinite(range) || range < 0) return army.filter(unit => Math.hypot(unit.x - point.x, unit.y - point.y) <= range);
  const radius = range * range, tolerance = Math.max(1e-10, radius * Number.EPSILON * 8);
  const lower = radius - tolerance, upper = radius + tolerance;
  return army.filter(unit => {
    const dx = unit.x - point.x, dy = unit.y - point.y, squared = dx * dx + dy * dy;
    return squared < lower || squared <= upper && Math.hypot(dx, dy) <= range;
  });
}

/** Create once for one synchronous planning pass, then discard it. Unit
 * positions and source arrays must stay fixed within that pass. The resulting
 * arrays retain source order, including duplicate references, so accumulated
 * strength and every existing tie-break remain exactly reproducible. */
export function createTacticalNearby(): (army: readonly WorldUnit[], point: Point, range: number) => WorldUnit[] {
  const indexes = new WeakMap<readonly WorldUnit[], Index>();
  return (army, point, range) => {
    if (army.length <= LINEAR_LIMIT || !Number.isFinite(range) || range < 0 ||
      !Number.isFinite(point.x) || !Number.isFinite(point.y)) return linear(army, point, range);
    // Expanding only the bin survey protects inclusive comparisons when a
    // floating-point endpoint rounds onto a bin edge. The exact predicate
    // below still decides membership and never enlarges the tactical radius.
    const guard = 1e-10;
    const minX = Math.floor((point.x - range - guard) / BIN_SIZE), maxX = Math.floor((point.x + range + guard) / BIN_SIZE);
    const minY = Math.floor((point.y - range - guard) / BIN_SIZE), maxY = Math.floor((point.y + range + guard) / BIN_SIZE);
    // A broad survey should not visit more empty bins than a direct army scan.
    if ((maxX - minX + 1) * (maxY - minY + 1) > army.length) return linear(army, point, range);
    let index = indexes.get(army);
    if (!index) {
      index = new Map();
      for (let position = 0; position < army.length; position++) {
        const unit = army[position], x = Math.floor(unit.x / BIN_SIZE), y = Math.floor(unit.y / BIN_SIZE);
        let column = index.get(x); if (!column) { column = new Map(); index.set(x, column); }
        let bucket = column.get(y); if (!bucket) { bucket = []; column.set(y, bucket); }
        bucket.push(position);
      }
      indexes.set(army, index);
    }
    const buckets: number[][] = [];
    let candidates = 0;
    for (let x = minX; x <= maxX; x++) {
      const column = index.get(x); if (!column) continue;
      for (let y = minY; y <= maxY; y++) {
        const bucket = column.get(y); if (!bucket) continue;
        candidates += bucket.length;
        // Dense battles benefit from a linear scan and need no index sorting.
        if (candidates * 2 >= army.length) return linear(army, point, range);
        buckets.push(bucket);
      }
    }
    const matches: number[] = [];
    for (const bucket of buckets) for (const position of bucket) {
      if (withinTacticalRange(army[position], point, range)) matches.push(position);
    }
    matches.sort((a, b) => a - b);
    return matches.map(position => army[position]);
  };
}
