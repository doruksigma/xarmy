import { HEIGHT, WIDTH } from "./config";
import type { Point, Team } from "./config";
import type { Match } from "./engine";
import { formatSoldiers, manpower } from "./manpower";
import type { View } from "./render";
import { TERRITORY_COLS, TERRITORY_SPACING, territoryOwner } from "./territory";

export type LabelBounds = { left: number; top: number; right: number; bottom: number };
export type ArmyTotalLabel = {
  team: Team; soldiers: number; text: string; x: number; y: number;
  fontSize: number; angle: number; bounds: LabelBounds; anchor: Point; fallback: boolean;
};
const ANGLE = .24, COS = Math.cos(ANGLE), SIN = Math.sin(ANGLE);
type Samples = { key: string; owners: number[]; points: [Point[], Point[]] };
const samples = new WeakMap<Match, Samples>();
const layouts = new WeakMap<Match, { key: string; owners: number[]; labels: ArmyTotalLabel[]; retryAt: number }>();
const screenPoint = (view: View, point: Point): Point => ({ x: point.x * view.scale + view.x, y: point.y * view.scale + view.y });
const worldPoint = (view: View, point: Point): Point => ({ x: (point.x - view.x) / view.scale, y: (point.y - view.y) / view.scale });
const overlaps = (a: LabelBounds, b: LabelBounds, padding = 0) =>
  a.left < b.right + padding && a.right > b.left - padding && a.top < b.bottom + padding && a.bottom > b.top - padding;

/** A small screen-space sampling grid is independent of world size and DPR.
 * Reuse its ordered land candidates until the camera or ownership changes. */
function landCandidates(match: Match, view: View): [Point[], Point[]] {
  const key = `${match.map}:${match.territory.revision}:${view.width}:${view.height}:${view.scale}:${view.x}:${view.y}`;
  const cached = samples.get(match);
  if (cached?.key === key && cached.owners === match.territory.owners) return cached.points;
  const points: [Point[], Point[]] = [[], []];
  const sums = [{ x: 0, y: 0 }, { x: 0, y: 0 }];
  for (let row = 0; row < 22; row++) for (let col = 0; col < 34; col++) {
    const point = { x: (col + .5) * view.width / 34, y: (row + .5) * view.height / 22 };
    const owner = territoryOwner(match, worldPoint(view, point));
    if (!owner) continue;
    points[owner - 1].push(point); sums[owner - 1].x += point.x; sums[owner - 1].y += point.y;
  }
  // A thin visible border sliver can fall between every screen sample. Only
  // for a missed side, inspect the bounded visible ownership cells until a
  // real land anchor is found. Never anchor a country total to an army dot.
  if (!points[0].length || !points[1].length) {
    const start = worldPoint(view, { x: 0, y: 0 }), end = worldPoint(view, { x: view.width, y: view.height });
    const left = Math.max(0, Math.floor(start.x / TERRITORY_SPACING)), right = Math.min(WIDTH / TERRITORY_SPACING, Math.ceil(end.x / TERRITORY_SPACING));
    const top = Math.max(0, Math.floor(start.y / TERRITORY_SPACING)), bottom = Math.min(HEIGHT / TERRITORY_SPACING, Math.ceil(end.y / TERRITORY_SPACING));
    const missing = [!points[0].length, !points[1].length];
    const middleRow = Math.floor((top + bottom) / 2);
    for (let row = 0; row < (bottom - top) * 2 && missing.some(Boolean); row++) {
      const y = middleRow + (row % 2 ? Math.ceil(row / 2) : -row / 2);
      if (y < top || y >= bottom) continue;
      for (let x = left; x < right; x++) {
        const owner = match.territory.owners[y * TERRITORY_COLS + x];
        if (!owner || !missing[owner - 1]) continue;
        const point = screenPoint(view, { x: (Math.max(x * TERRITORY_SPACING, start.x) + Math.min((x + 1) * TERRITORY_SPACING, end.x)) / 2,
          y: (Math.max(y * TERRITORY_SPACING, start.y) + Math.min((y + 1) * TERRITORY_SPACING, end.y)) / 2 });
        if (point.x < 0 || point.y < 0 || point.x > view.width || point.y > view.height) continue;
        points[owner - 1].push(point); sums[owner - 1] = { ...point }; missing[owner - 1] = false;
        if (!missing.some(Boolean)) break;
      }
    }
  }
  for (const index of [0, 1]) {
    const group = points[index];
    if (!group.length) continue;
    const center = { x: sums[index].x / group.length, y: sums[index].y / group.length };
    group.sort((a, b) => (a.x - center.x) ** 2 + (a.y - center.y) ** 2 - (b.x - center.x) ** 2 - (b.y - center.y) ** 2 || a.y - b.y || a.x - b.x);
    if (territoryOwner(match, worldPoint(view, center)) === index + 1) group.unshift(center);
  }
  samples.set(match, { key, owners: match.territory.owners, points });
  return points;
}

/** Whole-army totals are separate from local front strength. Each side gets
 * at most one label, on visible land it actually owns, including rear armies.
 * Nothing here mutates or advances the authoritative simulation. */
export function armyTotalLabels(match: Match, view: View, reserved: readonly LabelBounds[] = []): ArmyTotalLabel[] {
  if (view.scale <= 0 || view.width < 120 || view.height < 80) return [];
  const candidates = landCandidates(match, view), total = manpower(match), labels: ArmyTotalLabel[] = [];
  const obstacles: LabelBounds[] = [];
  const active = [total.blue.soldiers > 0 || match.cities.some(city => city.owner === 1),
    total.red.soldiers > 0 || match.cities.some(city => city.owner === 2)];
  let key = `${match.map}:${view.width}:${view.height}:${view.scale}:${view.x}:${view.y}:${formatSoldiers(total.blue.soldiers).length}:${formatSoldiers(total.red.soldiers).length}:${active.join(":")}`;
  for (const unit of match.units) {
    if (unit.hp <= 0) continue;
    const point = screenPoint(view, unit), radius = Math.max(10, view.scale * .9);
    if (point.x + radius < 0 || point.x - radius > view.width || point.y + radius < 0 || point.y - radius - 8 > view.height) continue;
    obstacles.push({ left: point.x - radius, right: point.x + radius, top: point.y - radius - 8, bottom: point.y + radius });
  }
  const cityMarkers: LabelBounds[] = [];
  for (const city of match.cities) {
    const point = screenPoint(view, city), radius = Math.max(9, view.scale * .9);
    if (point.x + radius < 0 || point.x - radius > view.width || point.y + radius < 0 || point.y - radius > view.height) continue;
    key += `c${point.x},${point.y};`;
    cityMarkers.push({ left: point.x - radius, right: point.x + radius, top: point.y - radius, bottom: point.y + radius });
  }
  const cached = layouts.get(match);
  const ownedFootprint = (label: ArmyTotalLabel): boolean => {
    const halfWidth = Math.max(76, label.text.length * label.fontSize * .63) / 2 + 5;
    const halfHeight = (label.fontSize * 1.2 + 17) / 2;
    for (const dx of [-halfWidth, 0, halfWidth]) for (const dy of [-halfHeight, 0, halfHeight]) {
      if (territoryOwner(match, worldPoint(view, { x: label.x + dx * COS - dy * SIN,
        y: label.y + dx * SIN + dy * COS })) !== label.team) return false;
    }
    return true;
  };
  const wanted = Number(active[0] && candidates[0].length > 0) + Number(active[1] && candidates[1].length > 0);
  // Movement elsewhere on a busy front must not restart the placement search.
  // Recheck the actual label footprints instead. Missing labels are retried so
  // a formation moving away can reveal a previously blocked territory total.
  if (cached?.key === key && cached.owners === match.territory.owners && cached.labels.length === wanted &&
    cached.labels.every(label => territoryOwner(match, worldPoint(view, label.anchor)) === label.team &&
      !reserved.some(other => overlaps(label.bounds, other, 8)) &&
      (label.fallback ? match.elapsed < cached.retryAt : ownedFootprint(label) && !obstacles.some(other => overlaps(label.bounds, other, 5))))) return cached.labels.map(label => {
    const soldiers = (label.team === 1 ? total.blue : total.red).soldiers;
    return { ...label, soldiers, text: formatSoldiers(soldiers) };
  });
  const preferredFont = Math.min(40, Math.max(24, view.width / 28));
  for (const team of [1, 2] as const) {
    const soldiers = (team === 1 ? total.blue : total.red).soldiers;
    if (!active[team - 1] || !candidates[team - 1].length) continue;
    const text = formatSoldiers(soldiers);
    let chosen: ArmyTotalLabel | undefined;
    // Prefer the original clear, completely owned footprint. A dense front or
    // narrow territory must degrade placement, never erase the army total.
    for (const mode of ["clear", "land", "callout"] as const) {
      for (const fontSize of [...new Set([preferredFont, Math.max(22, preferredFont * .8), 20])]) {
        let leastCost = Infinity;
        const halfWidth = Math.max(76, text.length * fontSize * .63) / 2 + 5;
        const halfHeight = (fontSize * 1.2 + 17) / 2;
        const width = halfWidth * COS + halfHeight * SIN, height = halfWidth * SIN + halfHeight * COS;
        const source = mode === "callout" ? candidates[team - 1].slice(0, 32) : candidates[team - 1];
        for (const anchor of source) {
          const positions = mode === "callout" ? [
            { x: anchor.x, y: anchor.y }, { x: anchor.x, y: anchor.y - height * 2 - 12 }, { x: anchor.x, y: anchor.y + height * 2 + 12 },
            { x: anchor.x - width * 2 - 12, y: anchor.y }, { x: anchor.x + width * 2 + 12, y: anchor.y },
            { x: width + 8, y: height + 8 }, { x: view.width - width - 8, y: view.height - height - 8 },
          ].map(point => ({ x: Math.max(width + 8, Math.min(view.width - width - 8, point.x)),
            y: Math.max(height + 8, Math.min(view.height - height - 8, point.y)) })) : [anchor];
          for (const point of positions) {
            const bounds = { left: point.x - width, right: point.x + width, top: point.y - height, bottom: point.y + height };
            if (bounds.left < 8 || bounds.right > view.width - 8 || bounds.top < 8 || bounds.bottom > view.height - 8) continue;
            if (reserved.some(other => overlaps(bounds, other, 8)) || labels.some(other => overlaps(bounds, other.bounds, 8))) continue;
            if (mode === "clear" && obstacles.some(other => overlaps(bounds, other, 5))) continue;
            // Prefer the whole rotated footprint on owned land. Fallback labels
            // retain an owned land anchor even when readable text must spill over.
            let owned = true;
            if (mode === "clear") for (const dx of [-halfWidth, 0, halfWidth]) for (const dy of [-halfHeight, 0, halfHeight]) {
              const sample = { x: point.x + dx * COS - dy * SIN, y: point.y + dx * SIN + dy * COS };
              if (territoryOwner(match, worldPoint(view, sample)) !== team) owned = false;
            }
            if (!owned) continue;
            // On a whole-map phone overview, every city marker has a minimum touch
            // size. Prefer clear land, but never hide army totals just because those
            // small markers densely fill the reduced territory view.
            const coveredCities = cityMarkers.reduce((count, other) => count + Number(overlaps(bounds, other, 2)), 0);
            const coveredUnits = mode === "clear" ? 0 : obstacles.reduce((count, other) => count + Number(overlaps(bounds, other, 5)), 0);
            const cost = coveredUnits * 30 + coveredCities * 2 + Math.hypot(point.x - anchor.x, point.y - anchor.y) * .05;
            if (cost < leastCost) {
              chosen = { team, soldiers, text, x: point.x, y: point.y, fontSize, angle: ANGLE, bounds, anchor, fallback: mode !== "clear" };
              leastCost = cost;
            }
            if (!cost) break;
          }
          if (!leastCost) break;
        }
        if (chosen) break;
      }
      if (chosen) break;
    }
    if (chosen) labels.push(chosen);
  }
  if (wanted === 2 && labels.length < 2) {
    // Greedy placement can let the first number fill the only middle gap on
    // a resized phone. Retry both together at a readable 20px, testing at most
    // ten screen positions per side and a hundred pairs around DOM overlays.
    const options = ([1, 2] as const).map(team => {
      const soldiers = (team === 1 ? total.blue : total.red).soldiers, text = formatSoldiers(soldiers), fontSize = 20;
      const halfWidth = Math.max(76, text.length * fontSize * .63) / 2 + 5, halfHeight = (fontSize * 1.2 + 17) / 2;
      const width = halfWidth * COS + halfHeight * SIN, height = halfWidth * SIN + halfHeight * COS;
      const result: Array<{ label: ArmyTotalLabel; cost: number }> = [];
      const previous = labels.find(label => label.team === team);
      const positions = [width + 8, view.width / 2, view.width - width - 8].flatMap(x =>
        [height + 8, view.height / 2, view.height - height - 8].map(y => ({ x, y })));
      if (previous) positions.unshift({ x: previous.x, y: previous.y });
      for (const point of positions) {
        const bounds = { left: point.x - width, right: point.x + width, top: point.y - height, bottom: point.y + height };
        if (bounds.left < 8 || bounds.right > view.width - 8 || bounds.top < 8 || bounds.bottom > view.height - 8 ||
          reserved.some(other => overlaps(bounds, other, 8))) continue;
        let anchor = point, distance = 0;
        if (territoryOwner(match, worldPoint(view, point)) !== team) {
          distance = Infinity;
          for (const candidate of candidates[team - 1]) {
            const next = Math.hypot(candidate.x - point.x, candidate.y - point.y);
            if (next < distance) { anchor = candidate; distance = next; }
          }
        }
        const covered = obstacles.reduce((count, other) => count + Number(overlaps(bounds, other, 5)), 0);
        const cities = cityMarkers.reduce((count, other) => count + Number(overlaps(bounds, other, 2)), 0);
        result.push({ label: { team, soldiers, text, ...point, fontSize, angle: ANGLE, bounds, anchor, fallback: true },
          cost: distance * .2 + covered * 4 + cities * .1 });
      }
      return result;
    });
    let pair: ArmyTotalLabel[] | undefined, cost = Infinity;
    for (const blue of options[0]) for (const red of options[1]) {
      if (overlaps(blue.label.bounds, red.label.bounds, 8) || blue.cost + red.cost >= cost) continue;
      pair = [blue.label, red.label]; cost = blue.cost + red.cost;
    }
    if (pair) labels.splice(0, labels.length, ...pair);
  }
  layouts.set(match, { key, owners: match.territory.owners, labels, retryAt: match.elapsed + .5 });
  return labels;
}
