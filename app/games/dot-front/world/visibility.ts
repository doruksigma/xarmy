import type { Kind, Point } from "../config";
import { WORLD_HEIGHT, WORLD_WIDTH } from "./geography";
import type { WorldGame, WorldUnit } from "./types";

export const WORLD_SIGHT: Readonly<Record<Kind, number>> = { light: 6, heavy: 5, artillery: 6, aircraft: 12 };
export const WORLD_CITY_SIGHT = 3.5;
const BIN = 12, COLS = Math.ceil(WORLD_WIDTH / BIN) + 2;
type SightSource = Point & { squared: number; radius: number };
type ViewerSight = { friends: Set<string>; bins: Map<number, SightSource[]>; visible?: readonly WorldUnit[] };
type FrameSight = {
  elapsed: number; revision: number; fog: boolean; units: WorldGame["units"]; unitCount: number;
  cities: WorldGame["cities"]; cityCount: number; treaties: WorldGame["treaties"]; treatyCount: number;
  wars: WorldGame["wars"]; warCount: number; countries: WorldGame["countries"]; viewers: Map<string, ViewerSight>;
};
const frames = new WeakMap<WorldGame, FrameSight>();
const valid = (point: Point) => Number.isFinite(point.x) && Number.isFinite(point.y) &&
  point.x >= 0 && point.y >= 0 && point.x < WORLD_WIDTH && point.y < WORLD_HEIGHT;
const binKey = (x: number, y: number) => y * COLS + x;

/** Keep the exact union of vision circles, while removing redundant sources.
 * Dense armies often stand inside an aircraft's larger sight circle. Keeping
 * all of them makes every fog pixel and interpolated position retest hundreds
 * of circles. Equal-radius groups are inserted together, so their construction
 * never compares every same-sized army with every other same-sized army. */
function sightBins(sources: Map<number, Map<number, number>>): Map<number, SightSource[]> {
  const groups = new Map<number, SightSource[]>(), bins = new Map<number, SightSource[]>();
  for (const [x, column] of sources) for (const [y, squared] of column) {
    let group = groups.get(squared); if (!group) { group = []; groups.set(squared, group); }
    group.push({ x, y, squared, radius: Math.sqrt(squared + 1e-9) });
  }
  for (const squared of [...groups.keys()].sort((a, b) => b - a)) {
    const retained: SightSource[] = [];
    for (const source of groups.get(squared)!) {
      const x = Math.floor(source.x / BIN), y = Math.floor(source.y / BIN);
      let covered = false;
      for (let by = Math.max(0, y - 1); by <= y + 1 && !covered; by++) for (let bx = Math.max(0, x - 1); bx <= x + 1 && !covered; bx++) {
        const bucket = bins.get(binKey(bx, by)); if (!bucket) continue;
        for (const outer of bucket) {
          // Use the same effective radius as seen(), plus a conservative
          // margin. Tangent/roundoff cases remain in the union instead of
          // accidentally losing a very thin visible boundary.
          const room = outer.radius - source.radius - 1e-8;
          if (room > 0 && (outer.x - source.x) ** 2 + (outer.y - source.y) ** 2 <= room * room) { covered = true; break; }
        }
      }
      if (!covered) retained.push(source);
    }
    for (const source of retained) {
      const key = binKey(Math.floor(source.x / BIN), Math.floor(source.y / BIN));
      let bucket = bins.get(key); if (!bucket) { bucket = []; bins.set(key, bucket); }
      bucket.push(source);
    }
  }
  return bins;
}

/** Call after an in-place move, capture or treaty change within the same tick.
 * Elapsed time, revision and replaced snapshot arrays invalidate automatically. */
export function invalidateWorldVisibility(game: WorldGame): void { frames.delete(game); }

function sight(game: WorldGame, viewer: string): ViewerSight {
  let frame = frames.get(game);
  if (!frame || frame.elapsed !== game.elapsed || frame.revision !== game.revision || frame.fog !== Boolean(game.options?.fog) || frame.units !== game.units ||
    frame.unitCount !== game.units.length || frame.cities !== game.cities || frame.cityCount !== game.cities.length ||
    frame.treaties !== game.treaties || frame.treatyCount !== (game.treaties?.length ?? 0) || frame.countries !== game.countries ||
    frame.wars !== game.wars || frame.warCount !== game.wars.length) {
    frame = { elapsed: game.elapsed, revision: game.revision, fog: Boolean(game.options?.fog), units: game.units, unitCount: game.units.length,
      cities: game.cities, cityCount: game.cities.length, treaties: game.treaties, treatyCount: game.treaties?.length ?? 0,
      wars: game.wars, warCount: game.wars.length, countries: game.countries, viewers: new Map() };
    frames.set(game, frame);
  }
  const cached = frame.viewers.get(viewer); if (cached) return cached;
  const friends = new Set([viewer]), sources = new Map<number, Map<number, number>>();
  for (const treaty of game.treaties ?? []) {
    if (treaty.kind !== "alliance" || treaty.at > game.elapsed || treaty.until !== undefined && treaty.until <= game.elapsed) continue;
    const ally = treaty.a === viewer ? treaty.b : treaty.b === viewer ? treaty.a : null;
    if (ally && !game.countries[ally]?.capitulated && !game.wars.some(war =>
      war.a === viewer && war.b === ally || war.b === viewer && war.a === ally)) friends.add(ally);
  }
  const add = (point: Point, radius: number) => {
    if (!valid(point)) return;
    let column = sources.get(point.x); if (!column) { column = new Map(); sources.set(point.x, column); }
    const squared = radius * radius;
    if ((column.get(point.y) ?? -1) < squared) column.set(point.y, squared);
  };
  if (game.options?.fog) {
    for (const unit of game.units) if (unit.hp > 0 && friends.has(unit.country) && !game.countries[unit.country]?.capitulated) add(unit, WORLD_SIGHT[unit.kind]);
    for (const city of game.cities) if (friends.has(city.owner) && !game.countries[city.owner]?.capitulated) add(city, WORLD_CITY_SIGHT);
  }
  const result = { friends, bins: sightBins(sources) }; frame.viewers.set(viewer, result); return result;
}

function seen(source: ViewerSight, point: Point): boolean {
  if (!valid(point)) return false;
  const x = Math.floor(point.x / BIN), y = Math.floor(point.y / BIN);
  // The largest source radius equals a bin width, so only nine local buckets
  // can affect a query. Neither rendering nor combat scans all armies per dot.
  for (let by = Math.max(0, y - 1); by <= y + 1; by++) for (let bx = Math.max(0, x - 1); bx <= x + 1; bx++) {
    const bucket = source.bins.get(binKey(bx, by)); if (!bucket) continue;
    for (const origin of bucket) if ((origin.x - point.x) ** 2 + (origin.y - point.y) ** 2 <= origin.squared + 1e-9) return true;
  }
  return false;
}

export function worldPointVisible(game: WorldGame, viewer: string, point: Point): boolean {
  return valid(point) && (!game.options?.fog || seen(sight(game, viewer), point));
}

export function worldUnitVisible(game: WorldGame, viewer: string, unit: WorldUnit): boolean {
  if (unit.hp <= 0 || !valid(unit)) return false;
  if (!game.options?.fog) return true;
  const source = sight(game, viewer);
  return unitSeen(source, unit);
}

function unitSeen(source: ViewerSight, unit: WorldUnit): boolean {
  return source.friends.has(unit.country) || seen(source, unit);
}

/** One synchronous planning/combat phase: sources cannot move or change
 * diplomacy inside that phase. Recreate after movement/capture or an online
 * snapshot. Batched callers avoid validating the same frame dependencies for
 * every nearby attacker/target pair; the public query remains fully live. */
export function createWorldVisibilityReader(game: WorldGame): (viewer: string, unit: WorldUnit) => boolean {
  const viewers = new Map<string, ViewerSight>(), fog = Boolean(game.options?.fog);
  return (viewer, unit) => {
    if (unit.hp <= 0 || !valid(unit)) return false;
    if (!fog) return true;
    let source = viewers.get(viewer);
    if (!source) { source = sight(game, viewer); viewers.set(viewer, source); }
    return unitSeen(source, unit);
  };
}

export function visibleWorldUnits(game: WorldGame, viewer: string): readonly WorldUnit[] {
  const source = sight(game, viewer);
  if (!source.visible) source.visible = game.units.filter(unit => unit.hp > 0 && valid(unit) &&
    (!game.options?.fog || unitSeen(source, unit)));
  return source.visible;
}

/** Install the canonical visible IDs calculated by the local simulation
 * worker for this exact applied snapshot. This is an internal trusted result,
 * never a player/network claim. Point sight still uses the normal live rules;
 * elapsed/revision/roster/diplomacy changes invalidate this list normally.
 */
export function primeWorldVisibility(game: WorldGame, viewer: string, visibleIds: Iterable<number>,
  byId: ReadonlyMap<number, WorldUnit> = new Map(game.units.map(unit => [unit.id, unit]))): void {
  const source = sight(game, viewer), visible: WorldUnit[] = [], added = new Set<number>();
  for (const id of visibleIds) {
    const unit = byId.get(id);
    if (!unit || added.has(id) || unit.hp <= 0 || !valid(unit)) continue;
    added.add(id); visible.push(unit);
  }
  source.visible = visible;
}
