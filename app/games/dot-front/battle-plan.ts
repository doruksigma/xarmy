import type { Point } from "./config";

export type PlanBounds = { width: number; height: number };
export type BattlePlanData = { axis: Point[]; width: number; offset: number; depth: number };
export type PlanActor<Id extends number | string = number> = Point & { id: Id };
export type BattlePlanLane<Id extends number | string = number> = {
  id: Id; points: Point[]; offset: number; depth: number; objective: Point;
};
export const PLAN_SPACING = 1.4;
export const PLAN_MAX_WIDTH = 36;
const EPSILON = .001;
const length = (point: Point) => Math.hypot(point.x, point.y);
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const bounded = (point: Point, bounds: PlanBounds): Point => ({
  x: Math.max(0, Math.min(bounds.width - EPSILON, Math.round(point.x * 1000) / 1000)),
  y: Math.max(0, Math.min(bounds.height - EPSILON, Math.round(point.y * 1000) / 1000)),
});
const direction = (a: Point, b: Point): Point => {
  const size = distance(a, b) || 1;
  return { x: (b.x - a.x) / size, y: (b.y - a.y) / size };
};

/** Full frontage; larger armies form shallow additional ranks, not one pile. */
export const battlePlanWidth = (count: number): number =>
  Math.min(PLAN_MAX_WIDTH, Math.max(0, (Math.min(count, 27) - 1) * PLAN_SPACING));

function cleanAxis(points: readonly Point[], bounds: PlanBounds): Point[] {
  const result: Point[] = [];
  for (const point of points) {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
    const next = bounded(point, bounds);
    if (!result.length || distance(next, result[result.length - 1]) >= EPSILON) result.push(next);
  }
  // Input capture already limits guides to 128. Keep that bound for other
  // consumers too while preserving the start, endpoint and intervening shape.
  return result.length <= 128 ? result : Array.from({ length: 128 }, (_, index) =>
    result[Math.round(index * (result.length - 1) / 127)]);
}

function simplifyAxis(axis: readonly Point[], limit: number): Point[] {
  const points = axis.map(point => ({ ...point }));
  while (points.length > limit) {
    let remove = 1, least = Infinity;
    for (let index = 1; index + 1 < points.length; index++) {
      const a = points[index - 1], b = points[index], c = points[index + 1];
      const error = Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) / Math.max(EPSILON, distance(a, c));
      if (error < least) { least = error; remove = index; }
    }
    points.splice(remove, 1);
  }
  return points;
}

/** Shared render geometry, independent of terrain or the tactical map size. */
export function battlePlanGeometry(points: readonly Point[], requestedWidth: number, bounds: PlanBounds) {
  const axis = cleanAxis(points, bounds);
  const last = axis.at(-1) ?? bounded({ x: 0, y: 0 }, bounds);
  const tangent = axis.length > 1 ? direction(axis[axis.length - 2], last) : { x: 1, y: 0 };
  const normal = { x: -tangent.y, y: tangent.x };
  // Keep the drawn endpoint and tangent unchanged. Shrinking frontage near an
  // edge is idempotent; repeatedly nudging the endpoint would rotate saved plans.
  const roomX = Math.abs(normal.x) > 1e-9 ? Math.min(last.x, bounds.width - EPSILON - last.x) / Math.abs(normal.x) : Infinity;
  const roomY = Math.abs(normal.y) > 1e-9 ? Math.min(last.y, bounds.height - EPSILON - last.y) / Math.abs(normal.y) : Infinity;
  const width = Math.max(0, Math.min(PLAN_MAX_WIDTH, requestedWidth, 2 * roomX, 2 * roomY));
  const half = width / 2;
  const front: [Point, Point] = [
    bounded({ x: last.x - normal.x * half, y: last.y - normal.y * half }, bounds),
    bounded({ x: last.x + normal.x * half, y: last.y + normal.y * half }, bounds),
  ];
  return { axis, front, tangent, normal, width };
}

function metrics(axis: readonly Point[]) {
  const cumulative = [0];
  for (let index = 1; index < axis.length; index++) cumulative.push(cumulative[index - 1] + distance(axis[index - 1], axis[index]));
  return cumulative;
}

/** Ties choose the forward segment, so crossings cannot send an army to the origin. */
export function projectOnBattleAxis(point: Point, axis: readonly Point[]) {
  const cumulative = metrics(axis);
  let best = Infinity, progress = 0, projection = axis[0] ?? { ...point }, tangent = { x: 1, y: 0 };
  for (let index = 0; index + 1 < axis.length; index++) {
    const a = axis[index], b = axis[index + 1], segment = cumulative[index + 1] - cumulative[index];
    if (segment < EPSILON) continue;
    const along = Math.max(0, Math.min(1, ((point.x - a.x) * (b.x - a.x) + (point.y - a.y) * (b.y - a.y)) / (segment * segment)));
    const candidate = { x: a.x + (b.x - a.x) * along, y: a.y + (b.y - a.y) * along };
    const separation = distance(point, candidate), at = cumulative[index] + segment * along;
    if (separation < best - 1e-8 || (Math.abs(separation - best) <= 1e-8 && at > progress)) {
      best = separation; progress = at; projection = candidate; tangent = direction(a, b);
    }
  }
  return { point: { ...projection }, progress, total: cumulative.at(-1) ?? 0,
    lateral: -(point.x - projection.x) * tangent.y + (point.y - projection.y) * tangent.x, tangent };
}

function alongAxis(axis: readonly Point[], cumulative: readonly number[], progress: number) {
  if (axis.length < 2) return { point: axis[0], tangent: { x: 1, y: 0 } };
  let index = 0;
  while (index + 2 < axis.length && cumulative[index + 1] < progress) index++;
  const a = axis[index], b = axis[index + 1], size = cumulative[index + 1] - cumulative[index];
  const t = size ? Math.max(0, Math.min(1, (progress - cumulative[index]) / size)) : 1;
  let tangent = direction(a, b);
  if (t > 1 - 1e-8 && index + 2 < axis.length) {
    const next = direction(b, axis[index + 2]), sum = { x: tangent.x + next.x, y: tangent.y + next.y };
    const size = length(sum);
    if (size > EPSILON) tangent = { x: sum.x / size, y: sum.y / size };
  }
  return { point: { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }, tangent };
}

/** Assign independent forward lanes while retaining a shared offensive axis. */
export function createBattlePlan<Id extends number | string>(actors: readonly PlanActor<Id>[], points: readonly Point[], bounds: PlanBounds) {
  // Orders are copied into each unit's saved/network state. Preserve important
  // bends while bounding the whole formation's guide budget, including 600-unit
  // selections; a long mouse gesture must not overflow online snapshots.
  const guideLimit = Math.max(8, Math.min(128, Math.floor(6000 / Math.max(actors.length, 1))));
  let source = simplifyAxis(cleanAxis(points, bounds), guideLimit);
  if (source.length === 1 && actors.length) {
    const center = bounded({ x: actors.reduce((sum, actor) => sum + actor.x, 0) / actors.length,
      y: actors.reduce((sum, actor) => sum + actor.y, 0) / actors.length }, bounds);
    if (distance(center, source[0]) > EPSILON) source = [center, source[0]];
  }
  const geometry = battlePlanGeometry(source, battlePlanWidth(actors.length), bounds);
  const { axis, width, tangent, normal } = geometry;
  const lanes: BattlePlanLane<Id>[] = [];
  if (!actors.length || !axis.length) return { ...geometry, lanes };
  const cumulative = metrics(axis), total = cumulative.at(-1) ?? 0, endpoint = axis[axis.length - 1];
  const columns = Math.max(1, Math.min(actors.length, Math.floor(width / PLAN_SPACING) + 1));
  const slots = Array.from({ length: actors.length }, (_, index) => {
    const row = Math.floor(index / columns), rowCount = Math.min(columns, actors.length - row * columns);
    const offset = rowCount === 1 ? 0 : ((index % columns) / (rowCount - 1) - .5) * width;
    return { offset, depth: row * PLAN_SPACING };
  }).sort((a, b) => a.offset - b.offset || a.depth - b.depth);
  const ordered = actors.map(actor => ({ actor, projection: projectOnBattleAxis(actor, axis) })).sort((a, b) =>
    a.projection.lateral - b.projection.lateral || b.projection.progress - a.projection.progress ||
    (typeof a.actor.id === "number" && typeof b.actor.id === "number" ? a.actor.id - b.actor.id : String(a.actor.id) < String(b.actor.id) ? -1 : 1));
  for (let index = 0; index < ordered.length; index++) {
    const { actor, projection } = ordered[index], { offset, depth } = slots[index];
    const objective = bounded({ x: endpoint.x + normal.x * offset - tangent.x * depth,
      y: endpoint.y + normal.y * offset - tangent.y * depth }, bounds);
    // An army already beyond the objective never marches backwards to the
    // drawn origin or endpoint. Its existing advanced ground remains occupied.
    if ((actor.x - endpoint.x) * tangent.x + (actor.y - endpoint.y) * tangent.y > EPSILON) {
      const current = bounded(actor, bounds);
      lanes.push({ id: actor.id, points: [current], offset, depth, objective: current }); continue;
    }
    const finish = Math.max(0, total - depth), entry = Math.min(finish, projection.progress + PLAN_SPACING);
    const progresses = [entry, ...cumulative.filter(value => value > entry + EPSILON && value < finish - EPSILON), finish];
    const guides: Point[] = [];
    for (const progress of progresses) {
      const frame = alongAxis(axis, cumulative, progress);
      const point = bounded({ x: frame.point.x - frame.tangent.y * offset, y: frame.point.y + frame.tangent.x * offset }, bounds);
      if (!guides.length || distance(point, guides[guides.length - 1]) > EPSILON) guides.push(point);
    }
    if (guides.length) guides[guides.length - 1] = objective;
    else guides.push(objective);
    lanes.push({ id: actor.id, points: guides.slice(0, 128), offset, depth, objective });
  }
  return { ...geometry, lanes };
}
