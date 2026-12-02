import type { Point, Team } from "./config";
import type { Match } from "./engine";
import { formatSoldiers, manpower } from "./manpower";
import type { View } from "./render";
import { territoryOwner } from "./territory";

export type LabelBounds = { left: number; top: number; right: number; bottom: number };
export type ArmyTotalLabel = {
  team: Team; soldiers: number; text: string; x: number; y: number;
  fontSize: number; angle: number; bounds: LabelBounds;
};
const ANGLE = .24, COS = Math.cos(ANGLE), SIN = Math.sin(ANGLE);
type Samples = { key: string; owners: number[]; points: [Point[], Point[]] };
const samples = new WeakMap<Match, Samples>();
const layouts = new WeakMap<Match, { key: string; owners: number[]; labels: ArmyTotalLabel[] }>();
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
  let key = `${match.map}:${view.width}:${view.height}:${view.scale}:${view.x}:${view.y}:${formatSoldiers(total.blue.soldiers).length}:${formatSoldiers(total.red.soldiers).length}:${Number(total.blue.soldiers > 0)}:${Number(total.red.soldiers > 0)}`;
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
  const wanted = Number(total.blue.soldiers > 0 && candidates[0].length > 0) +
    Number(total.red.soldiers > 0 && candidates[1].length > 0);
  // Movement elsewhere on a busy front must not restart the placement search.
  // Recheck the actual label footprints instead. Missing labels are retried so
  // a formation moving away can reveal a previously blocked territory total.
  if (cached?.key === key && cached.owners === match.territory.owners && cached.labels.length === wanted &&
    cached.labels.every(label => ownedFootprint(label) && !reserved.some(other => overlaps(label.bounds, other, 8)) &&
      !obstacles.some(other => overlaps(label.bounds, other, 5)))) return cached.labels.map(label => {
    const soldiers = (label.team === 1 ? total.blue : total.red).soldiers;
    return { ...label, soldiers, text: formatSoldiers(soldiers) };
  });
  const preferredFont = Math.min(40, Math.max(24, view.width / 28));
  for (const team of [1, 2] as const) {
    const soldiers = (team === 1 ? total.blue : total.red).soldiers;
    if (!soldiers) continue;
    const text = formatSoldiers(soldiers);
    let chosen: ArmyTotalLabel | undefined;
    for (const fontSize of [...new Set([preferredFont, Math.max(22, preferredFont * .8), 20])]) {
      let leastCities = Infinity;
      const halfWidth = Math.max(76, text.length * fontSize * .63) / 2 + 5;
      const halfHeight = (fontSize * 1.2 + 17) / 2;
      const width = halfWidth * COS + halfHeight * SIN, height = halfWidth * SIN + halfHeight * COS;
      for (const point of candidates[team - 1]) {
        const bounds = { left: point.x - width, right: point.x + width, top: point.y - height, bottom: point.y + height };
        if (bounds.left < 8 || bounds.right > view.width - 8 || bounds.top < 8 || bounds.bottom > view.height - 8) continue;
        if (reserved.some(other => overlaps(bounds, other, 8)) || labels.some(other => overlaps(bounds, other.bounds, 8))) continue;
        if (obstacles.some(other => overlaps(bounds, other, 5))) continue;
        // Check the rotated text footprint as well as its center. A total must
        // never sit across the front, over an enemy enclave or out at sea.
        let owned = true;
        for (const dx of [-halfWidth, 0, halfWidth]) for (const dy of [-halfHeight, 0, halfHeight]) {
          const sample = { x: point.x + dx * COS - dy * SIN, y: point.y + dx * SIN + dy * COS };
          if (territoryOwner(match, worldPoint(view, sample)) !== team) owned = false;
        }
        if (!owned) continue;
        // On a whole-map phone overview, every city marker has a minimum touch
        // size. Prefer clear land, but never hide army totals just because those
        // small markers densely fill the reduced territory view.
        const coveredCities = cityMarkers.reduce((count, other) => count + Number(overlaps(bounds, other, 2)), 0);
        if (coveredCities < leastCities) {
          chosen = { team, soldiers, text, x: point.x, y: point.y, fontSize, angle: ANGLE, bounds };
          leastCities = coveredCities;
        }
        if (!coveredCities) break;
      }
      if (chosen) break;
    }
    if (chosen) labels.push(chosen);
  }
  layouts.set(match, { key, owners: match.territory.owners, labels });
  return labels;
}
