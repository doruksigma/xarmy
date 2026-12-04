import type { Point } from "../config";
import { formatSoldiers } from "../manpower";
import { worldSoldiersInUnit as soldiersInUnit } from "./manpower";
import { countries } from "./geography";
import { worldFrontSections } from "./fronts";
import type { WorldFrontSection } from "./fronts";
import { visibleWorldUnits } from "./visibility";
import type { WorldGame, WorldUnit } from "./types";
import type { View } from "./render";
import type { WorldLabelBounds } from "./army-total-labels";
import { worldCopy } from "./copy";

export type WorldFrontStrength = { section: WorldFrontSection; enemy: string; own: number; hostile: number; seen: boolean };
export type WorldFrontLabel = WorldFrontStrength & { title: string; ownText: string; enemyText: string; bounds: WorldLabelBounds };
export type WorldFrontAvoidance = WorldLabelBounds & { weight?: number };
type FrontPoint = Point & { section: number };
type FrontAssignment = { unit: WorldUnit; section: number; own: boolean };
type FrontCache = { sections: readonly WorldFrontSection[]; viewer: string; alive: string;
  relevant: readonly WorldFrontSection[]; participants: Set<string>; bins: Map<string, FrontPoint[]>;
  visible: readonly WorldUnit[] | null; assignments: FrontAssignment[] };
const caches = new WeakMap<WorldGame, FrontCache>(), countryNames = new Map(countries.map(country => [country.id, country.name]));
const BIN = 8;
const overlaps = (a: WorldLabelBounds, b: WorldLabelBounds) => a.left < b.right + 5 && a.right > b.left - 5 && a.top < b.bottom + 5 && a.bottom > b.top - 5;

/** Each living formation belongs to at most one nearby real border sector.
 * Rear reserves are not front strength. Enemy positions come exclusively from
 * the canonical visibility list; hidden movement cannot move cards or totals. */
export function worldFrontStrengths(game: WorldGame, viewer: string): WorldFrontStrength[] {
  if (game.countries[viewer]?.capitulated || !game.wars.some(war => war.a === viewer || war.b === viewer)) return [];
  // Only countries on this viewer's wars can contribute a card. Cities usually
  // establish all of them without reading every neutral army on the planet.
  const candidates = new Set([viewer]);
  for (const war of game.wars) {
    const other = war.a === viewer ? war.b : war.b === viewer ? war.a : null;
    if (other && !game.countries[other]?.capitulated) candidates.add(other);
  }
  const alive = new Set<string>();
  for (const city of game.cities) {
    if (candidates.has(city.owner)) alive.add(city.owner);
    if (alive.size === candidates.size) break;
  }
  if (alive.size < candidates.size) for (const unit of game.units) {
    if (unit.hp > 0 && candidates.has(unit.country)) alive.add(unit.country);
    if (alive.size === candidates.size) break;
  }
  if (!alive.has(viewer)) return [];
  const signature = [...alive].sort().join(","), sections = worldFrontSections(game), visible = visibleWorldUnits(game, viewer);
  let cache = caches.get(game);
  if (!cache || cache.sections !== sections || cache.viewer !== viewer || cache.alive !== signature) {
    const relevant = sections.filter(section => (section.a === viewer || section.b === viewer) && alive.has(section.a) && alive.has(section.b));
    const bins = new Map<string, FrontPoint[]>();
    relevant.forEach((section, index) => {
      for (const [country, points] of [[section.a, section.pointsA], [section.b, section.pointsB]] as const) for (const point of points) {
        const key = `${country}:${Math.floor(point.x / BIN)}:${Math.floor(point.y / BIN)}`;
        let bucket = bins.get(key); if (!bucket) { bucket = []; bins.set(key, bucket); }
        bucket.push({ x: point.x, y: point.y, section: index });
      }
    });
    cache = { sections, viewer, alive: signature, relevant, participants: new Set(relevant.flatMap(section => [section.a, section.b])), bins, visible: null, assignments: [] }; caches.set(game, cache);
  }
  if (cache.visible !== visible) {
    cache.visible = visible; cache.assignments = [];
    for (const unit of visible) {
      if (!cache.participants.has(unit.country)) continue;
      const reach = unit.kind === "aircraft" || unit.kind === "artillery" ? 10 : 6;
      let distance = reach * reach, chosen = -1;
      const left = Math.floor((unit.x - reach) / BIN), right = Math.floor((unit.x + reach) / BIN);
      const top = Math.floor((unit.y - reach) / BIN), bottom = Math.floor((unit.y + reach) / BIN);
      for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) {
        for (const point of cache.bins.get(`${unit.country}:${x}:${y}`) ?? []) {
          const d = (unit.x - point.x) ** 2 + (unit.y - point.y) ** 2;
          if (d < distance || d === distance && (chosen < 0 || point.section < chosen)) { distance = d; chosen = point.section; }
        }
      }
      if (chosen >= 0) cache.assignments.push({ unit, section: chosen, own: unit.country === viewer });
    }
  }
  const strengths = cache.relevant.map(section => ({ section, enemy: section.a === viewer ? section.b : section.a,
    own: 0, hostile: 0, seen: Boolean(game.options?.fog) }));
  for (const { unit, section, own } of cache.assignments) {
    if (own) strengths[section].own += soldiersInUnit(unit); else strengths[section].hostile += soldiersInUnit(unit);
  }
  return strengths.filter(strength => strength.own > 0 || strength.hostile > 0);
}

/** Small screen-space cards stay tied to actual nearby front geometry. The
 * fixed candidate/label limits bound layout cost independently of army count. */
export function worldFrontLabels(game: WorldGame, view: View, viewer: string,
  reserved: readonly WorldLabelBounds[] = [], avoid: readonly WorldFrontAvoidance[] = []): WorldFrontLabel[] {
  if (view.scale >= 12 || view.scale <= 0 || view.width < 180 || view.height < 100) return [];
  const labels: WorldFrontLabel[] = [], occupied = [...reserved], width = view.width < 600 ? 156 : 174, height = 42;
  const strengths = worldFrontStrengths(game, viewer).map(strength => ({ ...strength,
    x: strength.section.anchor.x * view.scale + view.x, y: strength.section.anchor.y * view.scale + view.y }))
    .filter(strength => strength.x >= 0 && strength.x <= view.width && strength.y >= 0 && strength.y <= view.height)
    .sort((a, b) => b.own + b.hostile - a.own - a.hostile || a.section.id.localeCompare(b.section.id));
  for (const strength of strengths) {
    let bounds: WorldLabelBounds | undefined, bestCost = Infinity;
    for (const [dx, dy] of [[0, -37], [0, 37], [-width / 2 - 12, 0], [width / 2 + 12, 0], [0, -80], [0, 80]]) {
      const left = Math.max(5, Math.min(view.width - width - 5, strength.x + dx - width / 2));
      const top = Math.max(5, Math.min(view.height - height - 5, strength.y + dy - height / 2));
      const candidate = { left, top, right: left + width, bottom: top + height };
      if (occupied.some(other => overlaps(candidate, other))) continue;
      // Dense European towns must not erase every front card. UI and other
      // cards remain hard exclusions; city marks are best-effort avoidance.
      // Capital captions carry more weight than tiny unnamed settlements.
      let cost = 0;
      for (const other of avoid) {
        const width = Math.max(0, Math.min(candidate.right + 3, other.right) - Math.max(candidate.left - 3, other.left));
        const height = Math.max(0, Math.min(candidate.bottom + 3, other.bottom) - Math.max(candidate.top - 3, other.top));
        cost += width * height * (other.weight ?? 1);
      }
      if (cost < bestCost) { bounds = candidate; bestCost = cost; }
      if (cost === 0) break;
    }
    if (!bounds) continue;
    const name = countryNames.get(strength.enemy) ?? strength.enemy;
    const title = `${worldCopy.frontLabel} · ${name.length > 18 ? `${name.slice(0, 17)}…` : name}`;
    labels.push({ ...strength, title, ownText: formatSoldiers(strength.own), enemyText: formatSoldiers(strength.hostile), bounds }); occupied.push(bounds);
    if (labels.length >= (view.width < 600 ? 4 : 8)) break;
  }
  return labels;
}
