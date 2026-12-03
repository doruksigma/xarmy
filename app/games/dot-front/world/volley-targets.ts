import type { Point } from "../config";
import type { WorldUnit } from "./types";

type Bucket = { units: WorldUnit[]; left: number; right: number; top: number; bottom: number };
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
function inside(a: Point, b: Point, radius: number): boolean {
  const squared = (a.x - b.x) ** 2 + (a.y - b.y) ** 2, limit = radius * radius;
  return squared < limit - 1e-10 || squared <= limit + 1e-10 && distance(a, b) <= radius;
}

/** Exact former targeting rules: densest blast, nearest attacker distance/ID
 * ties, then the closest bounded victims. Only already visible, in-range
 * enemies enter here. Spatial counts avoid quadratic distance scans in large
 * armies; a fully enclosed bucket contributes its exact population at once. */
export function worldVolleyTargets(attacker: Point, enemies: readonly WorldUnit[], radius?: number, limit = 1): WorldUnit[] {
  if (!enemies.length) return [];
  if (radius === undefined) {
    let nearest = enemies[0], best = distance(attacker, nearest);
    for (let index = 1; index < enemies.length; index++) {
      const candidate = enemies[index], d = distance(attacker, candidate);
      if (d < best || d === best && candidate.id < nearest.id) { nearest = candidate; best = d; }
    }
    return [nearest];
  }
  const buckets = new Map<string, Bucket>();
  if (enemies.length > 32) for (const unit of enemies) {
    const key = `${Math.floor(unit.x / radius)}:${Math.floor(unit.y / radius)}`, bucket = buckets.get(key);
    if (bucket) {
      bucket.units.push(unit); bucket.left = Math.min(bucket.left, unit.x); bucket.right = Math.max(bucket.right, unit.x);
      bucket.top = Math.min(bucket.top, unit.y); bucket.bottom = Math.max(bucket.bottom, unit.y);
    } else buckets.set(key, { units: [unit], left: unit.x, right: unit.x, top: unit.y, bottom: unit.y });
  }
  const squaredRadius = radius * radius;
  const countAt = (point: Point) => {
    if (!buckets.size) return enemies.reduce((count, other) => count + Number(inside(point, other, radius)), 0);
    let count = 0;
    const column = Math.floor(point.x / radius), row = Math.floor(point.y / radius);
    for (let y = row - 1; y <= row + 1; y++) for (let x = column - 1; x <= column + 1; x++) {
      const bucket = buckets.get(`${x}:${y}`); if (!bucket) continue;
      const farX = Math.max(Math.abs(point.x - bucket.left), Math.abs(point.x - bucket.right));
      const farY = Math.max(Math.abs(point.y - bucket.top), Math.abs(point.y - bucket.bottom));
      if (farX * farX + farY * farY < squaredRadius - 1e-10) { count += bucket.units.length; continue; }
      const nearX = Math.max(0, bucket.left - point.x, point.x - bucket.right);
      const nearY = Math.max(0, bucket.top - point.y, point.y - bucket.bottom);
      if (nearX * nearX + nearY * nearY > squaredRadius + 1e-10) continue;
      for (const other of bucket.units) if (inside(point, other, radius)) count++;
    }
    return count;
  };
  let target = enemies[0], bestScore = -1, bestDistance = Infinity;
  const repeatedPositions = new Map<string, number>();
  for (const candidate of enemies) {
    const key = `${candidate.x}:${candidate.y}`;
    let score = repeatedPositions.get(key);
    if (score === undefined) { score = countAt(candidate); repeatedPositions.set(key, score); }
    if (score < bestScore) continue;
    const d = distance(attacker, candidate);
    if (score > bestScore || d < bestDistance || d === bestDistance && candidate.id < target.id) {
      target = candidate; bestScore = score; bestDistance = d;
    }
  }
  const victims: { unit: WorldUnit; distance: number }[] = [];
  for (const unit of enemies) if (inside(target, unit, radius)) {
    const d = distance(target, unit);
    let index = 0;
    while (index < victims.length && (victims[index].distance < d || victims[index].distance === d && victims[index].unit.id < unit.id)) index++;
    if (index < limit) { victims.splice(index, 0, { unit, distance: d }); if (victims.length > limit) victims.pop(); }
  }
  return victims.map(victim => victim.unit);
}
