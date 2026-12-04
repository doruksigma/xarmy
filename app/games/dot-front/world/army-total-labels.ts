import { formatSoldiers } from "../manpower";
import { worldSoldiersInUnit as soldiersInUnit } from "./manpower";
import type { Point } from "../config";
import { countries, cities, countryIndexById, ownerAt, worldCell } from "./geography";
import type { WorldGame, WorldUnit } from "./types";
import type { View } from "./render";
import { visibleWorldUnits } from "./visibility";
import { worldCopy } from "./copy";
import { ceasefireEndedWar } from "./treaties";

export type WorldArmyAnchor = Point & { country: string; area: number };
export type WorldLabelBounds = { left: number; right: number; top: number; bottom: number };
export type WorldArmyTotalLabel = {
  country: string; soldiers: number; text: string; name: string; x: number; y: number;
  fontSize: number; angle: number; bounds: WorldLabelBounds; clearOfUnits: boolean; ownedFootprint: boolean; seen?: boolean;
};
const ANGLE = .24, COS = Math.cos(ANGLE), SIN = Math.sin(ANGLE);
const capitals = new Map(countries.map(country => [country.id, cities.find(city => city.id === country.capital)!]));
const countryById = new Map(countries.map(country => [country.id, country]));
const worldPoint = (view: View, point: Point): Point => ({ x: (point.x - view.x) / view.scale, y: (point.y - view.y) / view.scale });
const screenPoint = (view: View, point: Point): Point => ({ x: point.x * view.scale + view.x, y: point.y * view.scale + view.y });
const overlaps = (a: WorldLabelBounds, b: WorldLabelBounds, padding = 0) =>
  a.left < b.right + padding && a.right > b.left - padding && a.top < b.bottom + padding && a.bottom > b.top - padding;
type Geometry = { key: string; viewKey: string; owners: Uint16Array; points: Map<string, Point[]>;
  samples: { cell: number; owner: number }[] };
type Layout = { key: string; labels: WorldArmyTotalLabel[]; elapsed: number; owners: Uint16Array };
const geometries = new WeakMap<WorldGame, Geometry>(), layouts = new WeakMap<WorldGame, Layout>();
type ArmySnapshot = { visible: readonly WorldUnit[]; all: Map<string, WorldUnit[]>; seen: Map<string, WorldUnit[]>;
  obstacleKey: string; obstacles: WorldLabelBounds[] };
const armySnapshots = new WeakMap<WorldGame, ArmySnapshot>();

function armySnapshot(game: WorldGame, visible: readonly WorldUnit[]): ArmySnapshot {
  const previous = armySnapshots.get(game);
  if (previous?.visible === visible) return previous;
  const group = (source: readonly WorldUnit[]) => {
    const result = new Map<string, WorldUnit[]>();
    for (const unit of source) {
      let bucket = result.get(unit.country);
      if (!bucket) { bucket = []; result.set(unit.country, bucket); }
      bucket.push(unit);
    }
    return result;
  };
  const all = group(game.units), snapshot = { visible, all, seen: game.options?.fog ? group(visible) : all,
    obstacleKey: "", obstacles: [] };
  armySnapshots.set(game, snapshot); return snapshot;
}

function armyObstacles(snapshot: ArmySnapshot, view: View): readonly WorldLabelBounds[] {
  const key = `${view.width}:${view.height}:${view.x}:${view.y}:${view.scale}`;
  if (snapshot.obstacleKey === key) return snapshot.obstacles;
  const obstacles: WorldLabelBounds[] = [], radius = Math.max(9, view.scale * .25);
  for (const unit of snapshot.visible) {
    if (unit.hp <= 0) continue;
    const point = screenPoint(view, unit);
    if (point.x + radius < 0 || point.x - radius > view.width || point.y + radius < 0 || point.y - radius - 6 > view.height) continue;
    obstacles.push({ left: point.x - radius, right: point.x + radius, top: point.y - radius - 6, bottom: point.y + radius });
  }
  // Canonical visibility changes after movement, captures, diplomacy and
  // snapshots. Extra display frames can reuse projection without resurveying
  // every neutral formation. Health-dependent totals remain live below.
  snapshot.obstacleKey = key; snapshot.obstacles = obstacles; return obstacles;
}

/** These are national totals, not visible-unit counts or front-sector sums. */
export function worldArmyTotals(game: Pick<WorldGame, "units">): Map<string, number> {
  const totals = new Map<string, number>();
  for (const unit of game.units) if (unit.hp > 0) totals.set(unit.country, (totals.get(unit.country) ?? 0) + soldiersInUnit(unit));
  return totals;
}

function geometry(game: WorldGame, view: View, anchors: readonly WorldArmyAnchor[]): Geometry {
  const viewKey = `${game.id}:${view.width}:${view.height}:${view.x}:${view.y}:${view.scale}`, key = `${viewKey}:${game.revision}`;
  const cached = geometries.get(game);
  if (cached?.key === key && cached.owners === game.territory) return cached;
  // Worldwide battles often change territory far outside this camera. Check
  // only the exact cells used by this layout before allocating and sorting its
  // 1,536 screen samples again. Local ownership and replacement snapshots still
  // rebuild immediately; validation of each final label footprint stays live.
  if (cached?.viewKey === viewKey && cached.owners === game.territory &&
    cached.samples.every(sample => (sample.cell < 0 ? 0 : game.territory[sample.cell] ?? 0) === sample.owner)) {
    cached.key = key; return cached;
  }
  const samples: Geometry["samples"] = [];
  const sampleOwner = (point: Point) => {
    const cell = worldCell(point), owner = cell < 0 ? 0 : game.territory[cell] ?? 0;
    samples.push({ cell, owner }); return owner;
  };
  const points = new Map<string, Point[]>(), sums = new Map<string, Point & { count: number }>();
  // At most 1536 samples, even at global zoom. Never scan the 712,800-cell
  // political raster just to place text, and do no work for offscreen land.
  for (let row = 0; row < 32; row++) for (let col = 0; col < 48; col++) {
    const point = { x: (col + .5) * view.width / 48, y: (row + .5) * view.height / 32 };
    const index = sampleOwner(worldPoint(view, point)), country = countries[index - 1]?.id;
    if (!country) continue;
    let group = points.get(country); if (!group) { group = []; points.set(country, group); }
    group.push(point);
    const sum = sums.get(country) ?? { x: 0, y: 0, count: 0 };
    sum.x += point.x; sum.y += point.y; sum.count++; sums.set(country, sum);
  }
  const addAnchor = (country: string, source: Point | undefined) => {
    if (!source || sampleOwner(source) !== countryIndexById.get(country)) return;
    const point = screenPoint(view, source);
    if (point.x < 0 || point.x > view.width || point.y < 0 || point.y > view.height) return;
    let group = points.get(country); if (!group) { group = []; points.set(country, group); }
    group.push(point);
  };
  for (const anchor of anchors) addAnchor(anchor.country, anchor);
  // Tiny states can fall between screen-grid samples. Their real capital
  // provides a valid owned-land anchor without inventing territory offshore.
  for (const country of countries) addAnchor(country.id, capitals.get(country.id));
  for (const [country, group] of points) {
    const sum = sums.get(country), center = sum ? { x: sum.x / sum.count, y: sum.y / sum.count } : group[0];
    group.sort((a, b) => (a.x - center.x) ** 2 + (a.y - center.y) ** 2 - (b.x - center.x) ** 2 - (b.y - center.y) ** 2 || a.y - b.y || a.x - b.x);
    if (sampleOwner(worldPoint(view, center)) === countryIndexById.get(country)) group.unshift(center);
  }
  const result = { key, viewKey, owners: game.territory, points, samples }; geometries.set(game, result); return result;
}

/** White totals appear only during the viewer's own active wars: the viewer
 * and its surviving direct enemies. Peace, justifications and unrelated wars
 * never expose a neutral country's army total. */
export function worldArmyTotalLabels(game: WorldGame, view: View, viewer: string, selected: string | null,
  anchors: readonly WorldArmyAnchor[] = []): WorldArmyTotalLabel[] {
  if (view.scale <= 0 || view.width < 120 || view.height < 80) return [];
  if (game.countries[viewer]?.capitulated) return [];
  if (!game.wars.some(war => war.a === viewer || war.b === viewer)) return [];
  const visible = visibleWorldUnits(game, viewer);
  const snapshot = armySnapshot(game, visible), candidates = new Set([viewer]);
  for (const war of game.wars) {
    if (ceasefireEndedWar(game, war)) continue;
    const enemy = war.a === viewer ? war.b : war.b === viewer ? war.a : null;
    if (enemy && !game.countries[enemy]?.capitulated) candidates.add(enemy);
  }
  const alive = new Set<string>(), totals = new Map<string, number>();
  for (const country of candidates) {
    if (snapshot.all.get(country)?.some(unit => unit.hp > 0)) alive.add(country);
    for (const unit of snapshot.seen.get(country) ?? []) if (unit.hp > 0)
      totals.set(country, (totals.get(country) ?? 0) + soldiersInUnit(unit));
  }
  for (const city of game.cities) alive.add(city.owner);
  if (!alive.has(viewer)) return [];
  const enemies = new Set<string>();
  for (const war of game.wars) {
    if (ceasefireEndedWar(game, war)) continue;
    if (war.a === viewer && alive.has(war.b) && !game.countries[war.b]?.capitulated) enemies.add(war.b);
    if (war.b === viewer && alive.has(war.a) && !game.countries[war.a]?.capitulated) enemies.add(war.a);
  }
  // Defeated countries may remain in the historical wars array. Once the
  // viewer has no surviving opponent, even its own white number disappears.
  if (!enemies.size) return [];
  const land = geometry(game, view, anchors), selectedEnemy = selected && enemies.has(selected) ? selected : null;
  const area = new Map(anchors.map(anchor => [anchor.country, anchor.area]));
  const priority = (country: string) => country === viewer ? 0 : country === selectedEnemy ? 1 : 2;
  const order = [viewer, ...enemies].filter(country => land.points.has(country) &&
    (country === viewer || !game.options?.fog || totals.has(country))).sort((a, b) =>
    priority(a) - priority(b) || (area.get(b) ?? 0) - (area.get(a) ?? 0) || a.localeCompare(b));
  const key = `${game.id}:${Boolean(game.options?.fog)}:${view.width}:${view.height}:${view.x}:${view.y}:${view.scale}:${viewer}:${selectedEnemy ?? ""}:${order.map(country => `${country}/${formatSoldiers(totals.get(country) ?? 0).length}`).join(",")}`;
  const obstacles = armyObstacles(snapshot, view);
  const cached = layouts.get(game);
  if (cached?.key === key && cached.owners === game.territory && cached.labels.length && game.elapsed >= cached.elapsed &&
    (cached.labels.length === order.length && cached.labels.every(label => label.clearOfUnits) || game.elapsed - cached.elapsed < .5) &&
    cached.labels.every(label => {
      if (label.clearOfUnits && obstacles.some(box => overlaps(label.bounds, box, 3))) return false;
      const owner = countryIndexById.get(label.country);
      if (ownerAt(game.territory, worldPoint(view, label)) !== owner) return false;
      if (!label.ownedFootprint) return true;
      const halfWidth = Math.max(label.text.length * label.fontSize * .63, label.name.length * 5.5) / 2 + 5;
      const halfHeight = (label.fontSize * 1.2 + 17) / 2;
      for (const x of [-halfWidth, 0, halfWidth]) for (const y of [-halfHeight, 0, halfHeight]) {
        if (ownerAt(game.territory, worldPoint(view, { x: label.x + x * COS - y * SIN, y: label.y + x * SIN + y * COS })) !== owner) return false;
      }
      return true;
    })) {
    return cached.labels.map(label => ({ ...label, soldiers: totals.get(label.country) ?? 0, text: formatSoldiers(totals.get(label.country) ?? 0) }));
  }
  const labels: WorldArmyTotalLabel[] = [], limit = view.width < 600 ? 16 : 36;
  for (const country of order) {
    if (labels.length >= limit) break;
    const soldiers = totals.get(country) ?? 0, text = formatSoldiers(soldiers), fullName = countryById.get(country)!.name;
    const seen = Boolean(game.options?.fog && country !== viewer), maximum = seen ? 18 : 24;
    const countryName = fullName.length > maximum ? `${fullName.slice(0, maximum - 1)}…` : fullName;
    const name = seen ? `${countryName} (${worldCopy.seenStrength})` : countryName;
    const preferredFont = Math.min(priority(country) < 2 ? 36 : 30, Math.max(24, view.width / 30));
    let chosen: WorldArmyTotalLabel | undefined;
    // First fit the complete text footprint on owned territory; for a small
    // state, retain its owned anchor and readable name instead of tiny type.
    for (const strict of [true, false]) {
      for (const fontSize of [...new Set([preferredFont, 24, 20])]) {
        const halfWidth = Math.max(text.length * fontSize * .63, name.length * 5.5) / 2 + 5;
        const halfHeight = (fontSize * 1.2 + 17) / 2;
        const dx = halfWidth * COS + halfHeight * SIN, dy = halfWidth * SIN + halfHeight * COS;
        let leastUnits = Infinity;
        for (const point of land.points.get(country)!) {
          const bounds = { left: point.x - dx, right: point.x + dx, top: point.y - dy, bottom: point.y + dy };
          if (bounds.left < 6 || bounds.right > view.width - 6 || bounds.top < 6 || bounds.bottom > view.height - 6 || labels.some(label => overlaps(bounds, label.bounds, 8))) continue;
          if (strict) {
            let owned = true;
            for (const x of [-halfWidth, 0, halfWidth]) for (const y of [-halfHeight, 0, halfHeight]) {
              const sample = worldPoint(view, { x: point.x + x * COS - y * SIN, y: point.y + x * SIN + y * COS });
              if (ownerAt(game.territory, sample) !== countryIndexById.get(country)) owned = false;
            }
            if (!owned) continue;
          }
          const covered = obstacles.reduce((count, box) => count + Number(overlaps(bounds, box, 5)), 0);
          if (covered < leastUnits) {
            chosen = { country, soldiers, text, name, x: point.x, y: point.y, fontSize, angle: ANGLE, bounds, clearOfUnits: covered === 0, ownedFootprint: strict, seen };
            leastUnits = covered;
          }
          if (!covered) break;
        }
        if (chosen) break;
      }
      if (chosen) break;
    }
    if (chosen) labels.push(chosen);
  }
  layouts.set(game, { key, labels, elapsed: game.elapsed, owners: game.territory });
  return labels;
}
