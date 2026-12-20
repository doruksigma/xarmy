import { enamel, impact, loadPlate } from "../field-art";
import { CAPTURE } from "../config";
import type { Point } from "../config";
import { battlePlanGeometry, battlePlanWidth } from "../battle-plan";
import { countries, cities as atlasCities, countryIndexById, data, initialOwners, CELL, COLS, ROWS, WORLD_WIDTH, WORLD_HEIGHT } from "./geography";
import type { WorldGame, WorldUnit, WorldCity, WorldFlash, WorldMapLayer } from "./types";
import { worldArmyTotalLabels } from "./army-total-labels";
import type { WorldArmyTotalLabel } from "./army-total-labels";
import { visibleWorldUnits, worldPointVisible, worldUnitVisible } from "./visibility";
import { formatSoldiers } from "../manpower";
import { worldSoldiersInUnit as soldiersInUnit } from "./manpower";
import { createWorldSupplyReader, worldSupplyMap } from "./logistics";
import { worldCopy } from "./copy";
import { worldFrontSections } from "./fronts";
import type { WorldFrontSection } from "./fronts";
import { worldFrontLabels } from "./front-labels";
import type { WorldFrontLabel, WorldFrontAvoidance } from "./front-labels";
import { ceasefireEndedWar } from "./treaties";
import { worldUnitStats } from "./combat";
import { isWorldEmbarked as isBoat } from "./transport-state";

export type Camera = Point & { zoom: number };
export type View = { width: number; height: number; scale: number; x: number; y: number };
export type Box = { from: Point; to: Point };
export type WorldRenderState = { layer?: WorldMapLayer; selectedGroup?: number | null; activeGroupId?: number | null;
  previewKind?: "plan" | "defend" | "advance"; unitPositions?: ReadonlyMap<number, Point>;
  /** Canonical-order subset from the controller's fog-aware viewport index. */
  viewportUnits?: readonly WorldUnit[];
  /** Authoritative local-worker supply results for this applied snapshot. */
  suppliedIds?: ReadonlySet<number>;
  /** Trusted local-worker delta; a missed baseline always falls back to a scan. */
  territoryChanges?: { previousRevision: number; revision: number; indices: Uint32Array } };
export function viewOf(width: number, height: number, camera: Camera): View {
  const scale = Math.min(width / WORLD_WIDTH, height / WORLD_HEIGHT) * camera.zoom;
  return { width, height, scale, x: width / 2 - camera.x * scale, y: height / 2 - camera.y * scale };
}
export const toWorld = (view: View, point: Point): Point => ({ x: (point.x - view.x) / view.scale, y: (point.y - view.y) / view.scale });
type Bounds = { left: number; top: number; right: number; bottom: number };
type GroupBadge = { text: string; color: string; x: number; y: number; width: number; height: number; warning?: string };
const WORLD = { width: WORLD_WIDTH, height: WORLD_HEIGHT };
const OCEAN = "#234c5d", BLUE = "#3700ff", RED = "#ff0000", INK = "#14252a", PAPER = "#f3e8c8";
const FULL_MORALE_DETAIL_LIMIT = 600;
const countryById = new Map(countries.map(country => [country.id, country]));
const capitalIds = new Set(countries.map(country => country.capital));
const atlasCityById = new Map(atlasCities.map(city => [city.id, city]));
const selectionCities = atlasCities.map(city => ({ ...city, owner: city.controller, capturing: null, progress: 0 }));
const inside = (point: Point, bounds: Bounds, padding = 0) => point.x >= bounds.left - padding && point.x <= bounds.right + padding &&
  point.y >= bounds.top - padding && point.y <= bounds.bottom + padding;
const overlaps = (a: Bounds, b: Bounds) => a.right >= b.left && a.left <= b.right && a.bottom >= b.top && a.top <= b.bottom;
function boundsOf(view: View): Bounds {
  return { left: Math.max(0, -view.x / view.scale), top: Math.max(0, -view.y / view.scale),
    right: Math.min(WORLD_WIDTH, (view.width - view.x) / view.scale), bottom: Math.min(WORLD_HEIGHT, (view.height - view.y) / view.scale) };
}
function circle(ctx: CanvasRenderingContext2D, point: Point, radius: number) {
  ctx.beginPath(); ctx.arc(point.x, point.y, radius, 0, Math.PI * 2);
}
function pathLine(path: CanvasRenderingContext2D | Path2D, points: readonly Point[]) {
  if (!points.length) return;
  path.moveTo(points[0].x, points[0].y);
  for (let index = 1; index < points.length; index++) path.lineTo(points[index].x, points[index].y);
}
type CountryDrawing = { id: string; path: Path2D | null; rings: Point[][]; anchor: Point; bounds: Bounds; area: number };
function countryDrawing(country: (typeof countries)[number]): CountryDrawing {
  const rings: Point[][] = [], bounds = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  let anchor = { x: 0, y: 0 }, largest = 0;
  for (const part of country.path.split("M")) {
    const values = part.match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [], ring: Point[] = [];
    for (let index = 0; index + 1 < values.length; index += 2) {
      const point = { x: values[index], y: values[index + 1] }; ring.push(point);
      bounds.left = Math.min(bounds.left, point.x); bounds.right = Math.max(bounds.right, point.x);
      bounds.top = Math.min(bounds.top, point.y); bounds.bottom = Math.max(bounds.bottom, point.y);
    }
    if (ring.length < 3) continue;
    let area = 0, x = 0, y = 0;
    for (let index = 0; index < ring.length; index++) {
      const a = ring[index], b = ring[(index + 1) % ring.length], cross = a.x * b.y - b.x * a.y;
      area += cross; x += (a.x + b.x) * cross; y += (a.y + b.y) * cross;
    }
    if (Math.abs(area) > largest) { largest = Math.abs(area); anchor = { x: x / (3 * area), y: y / (3 * area) }; }
    if (typeof Path2D === "undefined") rings.push(ring);
  }
  const capital = atlasCityById.get(country.capital);
  if (!largest && capital) anchor = capital;
  return { id: country.id, path: typeof Path2D === "undefined" ? null : new Path2D(country.path), rings, anchor, bounds, area: largest / 2 };
}
function countryShape(ctx: CanvasRenderingContext2D, drawing: CountryDrawing, fill: boolean) {
  if (drawing.path) { if (fill) ctx.fill(drawing.path); else ctx.stroke(drawing.path); return; }
  ctx.beginPath();
  for (const ring of drawing.rings) { pathLine(ctx, ring); ctx.closePath(); }
  if (fill) ctx.fill(); else ctx.stroke();
}
function activeWars(game: WorldGame) {
  const wars = game.wars.filter(war => !game.countries[war.a]?.capitulated &&
    !game.countries[war.b]?.capitulated && !ceasefireEndedWar(game, war));
  if (!wars.length) return wars;
  const candidates = new Set(wars.flatMap(war => [war.a, war.b])), alive = new Set<string>();
  // Almost every surviving country has cities. Only consult armies for an
  // otherwise absent participant, such as a surviving force without land.
  for (const city of game.cities) if (candidates.has(city.owner)) {
    alive.add(city.owner); if (alive.size === candidates.size) break;
  }
  if (alive.size < candidates.size) for (const unit of game.units) if (unit.hp > 0 && candidates.has(unit.country)) {
    alive.add(unit.country); if (alive.size === candidates.size) break;
  }
  return wars.filter(war => alive.has(war.a) && alive.has(war.b));
}
function enemyIds(game: WorldGame | null, viewer: string | undefined): Set<string> {
  const enemies = new Set<string>();
  if (game) for (const war of activeWars(game)) {
    if (war.a === viewer) enemies.add(war.b);
    if (war.b === viewer) enemies.add(war.a);
  }
  return enemies;
}
function unitColor(country: string, viewer: string | undefined, enemies: ReadonlySet<string>) {
  return country === viewer ? BLUE : enemies.has(country) ? RED : countryById.get(country)?.color ?? "#bbb5a0";
}
function politicalColor(country: string, viewer: string | undefined, enemies: ReadonlySet<string>) {
  return country === viewer ? "#698eab" : enemies.has(country) ? "#b16c60" : countryById.get(country)?.color ?? "#8f9877";
}
const hexRgb = (hex: string) => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];

type Plan = ReturnType<typeof battlePlanGeometry> & { path: Path2D | null; slots: Point[]; bounds: Bounds };
function makePlan(axis: readonly Point[], width: number, slots: Point[] = []): Plan {
  const geometry = battlePlanGeometry(axis, width, WORLD), path = typeof Path2D === "undefined" ? null : new Path2D();
  if (path) pathLine(path, geometry.axis);
  const points = [...geometry.axis, ...geometry.front, ...slots];
  return { ...geometry, path, slots, bounds: { left: Math.min(...points.map(point => point.x)), right: Math.max(...points.map(point => point.x)),
    top: Math.min(...points.map(point => point.y)), bottom: Math.max(...points.map(point => point.y)) } };
}
function drawPlan(ctx: CanvasRenderingContext2D, plan: Plan, scale: number, preview: boolean, colorOverride?: string) {
  if (plan.axis.length < 2) return;
  const color = colorOverride ?? (preview ? "#ffe49a" : "#f2da90"), end = plan.axis.at(-1)!, { tangent, normal } = plan;
  const stroke = () => { if (plan.path) ctx.stroke(plan.path); else { ctx.beginPath(); pathLine(ctx, plan.axis); ctx.stroke(); } };
  ctx.lineJoin = "round"; ctx.lineCap = "round"; ctx.setLineDash([]);
  ctx.strokeStyle = "#302617d9"; ctx.lineWidth = Math.max(.12, 5 / scale); stroke();
  ctx.strokeStyle = color; ctx.lineWidth = Math.max(.06, 2.5 / scale); stroke();
  const length = Math.max(.35, 14 / scale), wing = length * .45;
  ctx.beginPath(); ctx.moveTo(end.x, end.y);
  ctx.lineTo(end.x - tangent.x * length + normal.x * wing, end.y - tangent.y * length + normal.y * wing);
  ctx.lineTo(end.x - tangent.x * length - normal.x * wing, end.y - tangent.y * length - normal.y * wing); ctx.closePath();
  ctx.fillStyle = color; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1 / scale; ctx.stroke();
  ctx.beginPath(); pathLine(ctx, plan.front); ctx.strokeStyle = INK; ctx.lineWidth = 5 / scale; ctx.stroke();
  ctx.strokeStyle = color; ctx.lineWidth = 3 / scale; ctx.stroke();
  ctx.beginPath();
  const tick = 4 / scale;
  for (const slot of plan.slots) { ctx.moveTo(slot.x - tangent.x * tick, slot.y - tangent.y * tick); ctx.lineTo(slot.x + tangent.x * tick, slot.y + tangent.y * tick); }
  ctx.strokeStyle = PAPER; ctx.lineWidth = 1.5 / scale; ctx.stroke();
}
function plane(ctx: CanvasRenderingContext2D) {
  ctx.beginPath(); ctx.moveTo(1, 0); ctx.lineTo(.2, -.17); ctx.lineTo(-.12, -.9); ctx.lineTo(-.4, -.9);
  ctx.lineTo(-.25, -.16); ctx.lineTo(-.7, -.12); ctx.lineTo(-1, -.4); ctx.lineTo(-.86, 0);
  ctx.lineTo(-1, .4); ctx.lineTo(-.7, .12); ctx.lineTo(-.25, .16); ctx.lineTo(-.4, .9);
  ctx.lineTo(-.12, .9); ctx.lineTo(.2, .17); ctx.closePath();
}
function presentedPosition(unit: WorldUnit, state: WorldRenderState): Point {
  const point = state.unitPositions?.get(unit.id);
  return point && Number.isFinite(point.x) && Number.isFinite(point.y) && point.x >= 0 && point.y >= 0 &&
    point.x < WORLD_WIDTH && point.y < WORLD_HEIGHT ? point : unit;
}
function unitRadius(kind: WorldUnit["kind"], scale: number, boat = false): number {
  if (boat) return Math.max(kind === "heavy" ? .24 : .21, (kind === "heavy" ? 7 : 6) / scale);
  return Math.max(kind === "aircraft" ? .22 : kind === "heavy" ? .18 : .13,
    (kind === "aircraft" ? 8 : kind === "heavy" ? 5.5 : 4.3) / scale);
}
function unitAngle(unit: WorldUnit, position: Point): number {
  if (unit.kind !== "aircraft" && unit.kind !== "artillery" && !isBoat(unit)) return 0;
  const target = unit.path[unit.waypoint] ?? (unit.order.mode === "move" ? unit.order.point : null);
  return target ? Math.atan2(target.y - position.y, target.x - position.x) : 0;
}
function drawUnitIcon(ctx: CanvasRenderingContext2D, kind: WorldUnit["kind"], color: string,
  scale: number, radius: number, position: Point, angle: number, boat = false) {
  ctx.fillStyle = color; ctx.strokeStyle = INK; ctx.lineWidth = 1.2 / scale;
  if (boat && kind !== "aircraft") {
    ctx.save(); ctx.translate(position.x, position.y); ctx.rotate(angle); ctx.scale(radius, radius);
    ctx.lineWidth = 1.2 / (scale * radius);
    // A compact top-down transport hull retains its cargo's light/armor/gun
    // mark. Water transport is a presentation state, never a new army kind.
    ctx.beginPath(); ctx.moveTo(-1.25, -.42); ctx.lineTo(-.85, -.25);
    ctx.moveTo(-1.25, .42); ctx.lineTo(-.85, .25);
    ctx.strokeStyle = "#c5e4ef99"; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(1.05, 0); ctx.lineTo(.4, -.55); ctx.lineTo(-.8, -.55);
    ctx.lineTo(-1, -.28); ctx.lineTo(-1, .28); ctx.lineTo(-.8, .55); ctx.lineTo(.4, .55); ctx.closePath();
    ctx.fillStyle = color; ctx.strokeStyle = INK; ctx.fill(); ctx.stroke();
    ctx.fillStyle = PAPER; ctx.fillRect(-.55, -.27, .8, .54);
    ctx.strokeStyle = INK; ctx.lineWidth = 1.1 / (scale * radius);
    if (kind === "heavy") ctx.strokeRect(-.4, -.18, .48, .36);
    else if (kind === "artillery") {
      ctx.beginPath(); ctx.moveTo(-.4, -.17); ctx.lineTo(.08, .17); ctx.moveTo(-.4, .17); ctx.lineTo(.08, -.17); ctx.stroke();
    } else { ctx.fillStyle = INK; circle(ctx, { x: -.16, y: 0 }, .13); ctx.fill(); }
    ctx.restore();
  } else if (kind === "aircraft" || kind === "artillery") {
    ctx.save(); ctx.translate(position.x, position.y); ctx.rotate(angle); ctx.scale(radius, radius); ctx.lineWidth = 1.2 / (scale * radius);
    if (kind === "aircraft") {
      ctx.save(); ctx.translate(.2, .3); plane(ctx); ctx.fillStyle = "#00000040"; ctx.fill(); ctx.restore();
      plane(ctx); ctx.fillStyle = color; ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(.2, 0); ctx.lineTo(.55, 0); ctx.strokeStyle = "#ffffff"; ctx.lineWidth = .12; ctx.stroke();
    } else {
      ctx.beginPath(); ctx.moveTo(.2, 0); ctx.lineTo(-.7, -.7); ctx.lineTo(-.7, .7); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillRect(-.2, -.17, 1.4, .34); ctx.strokeRect(-.2, -.17, 1.4, .34);
      ctx.fillStyle = INK; circle(ctx, { x: -.45, y: -.6 }, .22); ctx.fill(); circle(ctx, { x: -.45, y: .6 }, .22); ctx.fill();
    }
    ctx.restore();
  } else {
    circle(ctx, position, radius); ctx.fill(); ctx.stroke();
    enamel(ctx, position, radius);
    if (kind === "heavy") { ctx.strokeStyle = INK; circle(ctx, position, radius + 2 / scale); ctx.lineWidth = 1.5 / scale; ctx.stroke(); }
  }
}
type UnitSprite = { canvas: HTMLCanvasElement; half: number; size: number };
type UnitProjection = { a: number; d: number; e: number; f: number };
/** Cache the unchanged 2D glyph, not its health, selection or tactical state.
 * Each distinct visual has a bounded tiny surface; no army disappears at low
 * zoom and no game/picking coordinates are quantized. */
class UnitSprites {
  private sprites = new Map<string, UnitSprite>();
  paint(ctx: CanvasRenderingContext2D, unit: WorldUnit, color: string, scale: number,
    ratio: number, position: Point, projection: UnitProjection): void {
    const boat = isBoat(unit), radius = unitRadius(unit.kind, scale, boat) * scale;
    const key = `${unit.kind}:${Number(boat)}:${color}:${radius}:${ratio}`;
    let sprite = this.sprites.get(key);
    if (!sprite) {
      // Include the aircraft shadow, artillery barrel and heavy outer ring.
      const half = Math.ceil(radius * 1.5 + 4), size = half * 2;
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = Math.ceil(size * ratio);
      const paint = canvas.getContext("2d")!;
      paint.setTransform(ratio, 0, 0, ratio, half * ratio, half * ratio);
      drawUnitIcon(paint, unit.kind, color, 1, radius, { x: 0, y: 0 }, 0, boat);
      sprite = { canvas, half, size: canvas.width / ratio };
      if (this.sprites.size >= 512) {
        const oldest = this.sprites.keys().next().value!;
        const retired = this.sprites.get(oldest)!;
        retired.canvas.width = retired.canvas.height = 1; this.sprites.delete(oldest);
      }
      this.sprites.set(key, sprite);
    }
    const half = sprite.half / scale, size = sprite.size / scale;
    const angle = unitAngle(unit, position);
    if (angle !== 0) {
      const cosine = Math.cos(angle), sine = Math.sin(angle);
      // Only the transform changes here. Avoid copying/restoring the complete
      // native Canvas state for every gun/plane; the two matrices are exactly
      // the former world × translation × rotation and unchanged world matrix.
      ctx.setTransform(projection.a * cosine, projection.d * sine, -projection.a * sine, projection.d * cosine,
        projection.e + projection.a * position.x, projection.f + projection.d * position.y);
      ctx.drawImage(sprite.canvas, -half, -half, size, size);
      ctx.setTransform(projection.a, 0, 0, projection.d, projection.e, projection.f);
    } else ctx.drawImage(sprite.canvas, position.x - half, position.y - half, size, size);
  }
  dispose() {
    for (const sprite of this.sprites.values()) sprite.canvas.width = sprite.canvas.height = 1;
    this.sprites.clear();
  }
}
type Body = { unit: WorldUnit; point: Point; color: string; stationary: boolean };
function stationaryBody(unit: WorldUnit, point: Point): boolean {
  if (point.x !== unit.x || point.y !== unit.y || unit.path[unit.waypoint]) return false;
  // Ground formations may retain a move/attack order after consuming a path.
  if (unit.kind !== "aircraft") return true;
  return unit.order.mode === "hold" || unit.order.mode === "move" &&
    Math.abs(unit.order.point.x - unit.x) <= 1e-8 && Math.abs(unit.order.point.y - unit.y) <= 1e-8;
}
function visibleMorale(unit: WorldUnit, selected: boolean, scale: number): number | undefined {
  // The cache only runs for crowded views, where ordinary unselected morale
  // is hidden. Only values that actually change pixels invalidate this layer.
  return scale >= 12 && unit.morale !== undefined && (selected || unit.morale < 35)
    ? Math.max(0, Math.min(100, unit.morale)) : undefined;
}
function visibleEntrenchment(unit: WorldUnit, scale: number): number | undefined {
  return scale >= 12 && unit.kind !== "aircraft" && !isBoat(unit) && (unit.entrenchment ?? 0) > 0 ? Math.min(1, unit.entrenchment!) : undefined;
}
type BodyStamp = { id: number; kind: WorldUnit["kind"]; boat: boolean; x: number; y: number; angle: number; color: string };
type BodyLayer = { canvas: HTMLCanvasElement; members: BodyStamp[] };
type DetailStamp = { id: number; kind: WorldUnit["kind"]; boat: boolean; x: number; y: number; hp: number;
  morale: number | undefined; entrenchment: number | undefined; selected: boolean; pocketed: boolean; disconnected: boolean };
const BODY_CACHE_MINIMUM = 1000, BODY_CACHE_PIXELS = 8 * 1024 * 1024;


type LayerBounds = { left: number; top: number; right: number; bottom: number };
const RASTER_TILE = 128;
function layerBounds(kind: WorldUnit["kind"], x: number, y: number, angle: number, scale: number,
  projection: UnitProjection, detail = false, boat = false): LayerBounds {
  const radius = unitRadius(kind, scale, boat);
  const reach = detail ? Math.max(radius + 8 / scale, 12 / scale)
    : Math.ceil(radius * scale * 1.5 + 4) / scale * (Math.abs(Math.cos(angle)) + Math.abs(Math.sin(angle)));
  const centerX = projection.e + projection.a * x, centerY = projection.f + projection.d * y;
  return { left: Math.floor(centerX - projection.a * reach - 2), top: Math.floor(centerY - projection.d * reach - 2),
    right: Math.ceil(centerX + projection.a * reach + 2), bottom: Math.ceil(centerY + projection.d * reach + 2) };
}
/** Dirty tiles share one pixel-aligned clip. Edge-crossing icons draw once, in
 * original static order, and old bounds clear deaths and departed formations. */
function repaintLayer<T extends { id: number }>(ctx: CanvasRenderingContext2D, previous: readonly T[],
  bodies: readonly Body[], first: number, end: number, width: number, height: number, projection: UnitProjection,
  matches: (old: T, body: Body) => boolean, oldBounds: (old: T) => LayerBounds,
  newBounds: (body: Body) => LayerBounds, draw: (body: Body) => void) {
  const columns = Math.ceil(width / RASTER_TILE), rows = Math.ceil(height / RASTER_TILE), dirty = new Set<number>();
  const visit = (box: LayerBounds, visitor: (key: number) => boolean): boolean => {
    if (box.right <= 0 || box.bottom <= 0 || box.left >= width || box.top >= height) return false;
    const left = Math.max(0, Math.floor(box.left / RASTER_TILE)), top = Math.max(0, Math.floor(box.top / RASTER_TILE));
    const right = Math.min(columns - 1, Math.floor((box.right - 1) / RASTER_TILE));
    const bottom = Math.min(rows - 1, Math.floor((box.bottom - 1) / RASTER_TILE));
    for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) if (visitor(y * columns + x)) return true;
    return false;
  };
  const mark = (box: LayerBounds) => visit(box, key => { dirty.add(key); return false; });
  let full = previous.length === 0;
  if (!full) {
    const old = new Map(previous.map(stamp => [stamp.id, stamp]));
    for (let index = first; index < end; index++) {
      const body = bodies[index]; if (!body.stationary) continue;
      const stamp = old.get(body.unit.id);
      if (!stamp || !matches(stamp, body)) { if (stamp) mark(oldBounds(stamp)); mark(newBounds(body)); }
      old.delete(body.unit.id);
    }
    for (const stamp of old.values()) mark(oldBounds(stamp));
    if (dirty.size === 0) return;
    full = dirty.size >= columns * rows * .6;
  }
  if (!full) ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (!full) {
    ctx.beginPath();
    for (const key of dirty) {
      const x = key % columns * RASTER_TILE, y = Math.floor(key / columns) * RASTER_TILE;
      ctx.rect(x, y, Math.min(RASTER_TILE, width - x), Math.min(RASTER_TILE, height - y));
    }
    ctx.clip();
  }
  ctx.clearRect(0, 0, width, height);
  ctx.setTransform(projection.a, 0, 0, projection.d, projection.e, projection.f);
  for (let index = first; index < end; index++) {
    const body = bodies[index];
    if (body.stationary && (full || visit(newBounds(body), key => dirty.has(key)))) draw(body);
  }
  if (!full) ctx.restore();
}

/** Two viewport-sized body layers replace thousands of unchanged sprite blits.
 * Moving formations paint above stationary formations within their ground/air
 * class. Health, morale, selection and all tactical marks always remain live. */
class StationaryBodies {
  private layers: (BodyLayer | undefined)[] = [];
  private details: { canvas: HTMLCanvasElement; members: DetailStamp[]; supply: boolean } | undefined;
  private view = "";
  private cacheAllowed = false;
  paint(ctx: CanvasRenderingContext2D, bodies: readonly Body[], sprites: UnitSprites, scale: number, ratio: number,
    projection: UnitProjection, width: number, height: number) {
    const direct = (body: Body, context = ctx) => sprites.paint(context, body.unit, body.color, scale, ratio, body.point, projection);
    const view = `${projection.a}:${projection.d}:${projection.e}:${projection.f}:${width}:${height}:${ratio}`;
    this.cacheAllowed = bodies.length > BODY_CACHE_MINIMUM && view === this.view && width * height * 3 <= BODY_CACHE_PIXELS;
    if (!this.cacheAllowed) {
      this.dispose(); this.view = view; for (const body of bodies) direct(body); return;
    }
    let first = 0;
    for (let pass = 0; pass < 2; pass++) {
      let end = first;
      while (end < bodies.length && Number(bodies[end].unit.kind === "aircraft") === pass) end++;
      let layer = this.layers[pass], count = 0, current = Boolean(layer);
      for (let index = first; index < end; index++) {
        const body = bodies[index]; if (!body.stationary) continue;
        const old = layer?.members[count]; count++;
        if (!old || old.id !== body.unit.id || old.kind !== body.unit.kind || old.boat !== isBoat(body.unit) || old.color !== body.color ||
          old.x !== body.point.x || old.y !== body.point.y || old.angle !== unitAngle(body.unit, body.point)) current = false;
      }
      if (layer?.members.length !== count) current = false;
      if (count === 0) {
        if (layer) { layer.canvas.width = layer.canvas.height = 1; this.layers[pass] = undefined; }
      } else {
        if (!layer) {
          const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height;
          layer = { canvas, members: [] }; this.layers[pass] = layer;
        }
        if (!current) {
          const paint = layer.canvas.getContext("2d")!;
          repaintLayer(paint, layer.members, bodies, first, end, width, height, projection,
            (old, body) => old.kind === body.unit.kind && old.boat === isBoat(body.unit) && old.color === body.color && old.x === body.point.x &&
              old.y === body.point.y && old.angle === unitAngle(body.unit, body.point),
            old => layerBounds(old.kind, old.x, old.y, old.angle, scale, projection, false, old.boat),
            body => layerBounds(body.unit.kind, body.point.x, body.point.y, unitAngle(body.unit, body.point), scale, projection, false, isBoat(body.unit)),
            body => direct(body, paint));
          let member = 0;
          for (let index = first; index < end; index++) {
            const body = bodies[index]; if (!body.stationary) continue;
            const stamp = layer.members[member] ?? (layer.members[member] = {} as BodyStamp);
            stamp.id = body.unit.id; stamp.kind = body.unit.kind; stamp.boat = isBoat(body.unit); stamp.color = body.color;
            stamp.x = body.point.x; stamp.y = body.point.y; stamp.angle = unitAngle(body.unit, body.point); member++;
          }
          layer.members.length = member;
        }
        ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(layer.canvas, 0, 0);
        ctx.setTransform(projection.a, 0, 0, projection.d, projection.e, projection.f);
      }
      for (let index = first; index < end; index++) if (!bodies[index].stationary) direct(bodies[index]);
      first = end;
    }
  }
  paintDetails(ctx: CanvasRenderingContext2D, bodies: readonly Body[], selected: ReadonlySet<number>, viewer: string,
    disconnected: ReadonlySet<number>, supply: boolean, scale: number, projection: UnitProjection, width: number, height: number,
    draw: (context: CanvasRenderingContext2D, body: Body) => void) {
    if (!this.cacheAllowed) { for (const body of bodies) draw(ctx, body); return; }
    let layer = this.details, count = 0, current = Boolean(layer && layer.supply === supply);
    for (const body of bodies) {
      if (!body.stationary) continue;
      const { unit, point } = body, old = layer?.members[count]; count++;
      if (!old || old.id !== unit.id || old.kind !== unit.kind || old.boat !== isBoat(unit) || old.x !== point.x || old.y !== point.y || old.hp !== unit.hp ||
        old.morale !== visibleMorale(unit, unit.country === viewer && selected.has(unit.id), scale) ||
        old.entrenchment !== visibleEntrenchment(unit, scale) || old.pocketed !== unit.pocketed ||
        old.selected !== (unit.country === viewer && selected.has(unit.id)) || old.disconnected !== disconnected.has(unit.id)) current = false;
    }
    if (layer?.members.length !== count) current = false;
    if (count) {
      if (!layer) {
        const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height;
        layer = { canvas, members: [], supply }; this.details = layer;
      }
      if (!current) {
        const paint = layer.canvas.getContext("2d")!;
        repaintLayer(paint, layer.members, bodies, 0, bodies.length, width, height, projection,
          (old, body) => layer!.supply === supply && old.kind === body.unit.kind && old.boat === isBoat(body.unit) && old.x === body.point.x && old.y === body.point.y &&
            old.hp === body.unit.hp && old.morale === visibleMorale(body.unit, body.unit.country === viewer && selected.has(body.unit.id), scale) &&
            old.entrenchment === visibleEntrenchment(body.unit, scale) && old.pocketed === body.unit.pocketed &&
            old.selected === (body.unit.country === viewer && selected.has(body.unit.id)) && old.disconnected === disconnected.has(body.unit.id),
          old => layerBounds(old.kind, old.x, old.y, 0, scale, projection, true, old.boat),
          body => layerBounds(body.unit.kind, body.point.x, body.point.y, 0, scale, projection, true, isBoat(body.unit)), body => draw(paint, body));
        let member = 0;
        for (const body of bodies) {
          if (!body.stationary) continue;
          const { unit, point } = body, stamp = layer.members[member] ?? (layer.members[member] = {} as DetailStamp);
          stamp.id = unit.id; stamp.kind = unit.kind; stamp.boat = isBoat(unit); stamp.x = point.x; stamp.y = point.y; stamp.hp = unit.hp;
          stamp.morale = visibleMorale(unit, unit.country === viewer && selected.has(unit.id), scale);
          stamp.entrenchment = visibleEntrenchment(unit, scale); stamp.pocketed = unit.pocketed;
          stamp.selected = unit.country === viewer && selected.has(unit.id); stamp.disconnected = disconnected.has(unit.id); member++;
        }
        layer.members.length = member; layer.supply = supply;
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(layer.canvas, 0, 0);
      ctx.setTransform(projection.a, 0, 0, projection.d, projection.e, projection.f);
    } else if (layer) { layer.canvas.width = layer.canvas.height = 1; this.details = undefined; }
    for (const body of bodies) if (!body.stationary) draw(ctx, body);
  }
  dispose() {
    for (const layer of this.layers) if (layer) layer.canvas.width = layer.canvas.height = 1;
    if (this.details) this.details.canvas.width = this.details.canvas.height = 1;
    this.details = undefined; this.layers.length = 0; this.view = ""; this.cacheAllowed = false;
  }
}
function drawUnitDetails(ctx: CanvasRenderingContext2D, unit: WorldUnit, scale: number, selected: boolean, position: Point = unit,
  normalMorale = true) {
  const boat = isBoat(unit), radius = unitRadius(unit.kind, scale, boat), maxHp = worldUnitStats(unit.kind).hp;
  if (selected || unit.pocketed) {
    circle(ctx, position, radius + 3 / scale); ctx.strokeStyle = unit.pocketed ? "#ffba57" : "#ffffff";
    ctx.lineWidth = 1.7 / scale; ctx.stroke();
  }
  if (selected || unit.hp < maxHp) {
    const width = 16 / scale, y = position.y - radius - 5 / scale;
    ctx.fillStyle = INK; ctx.fillRect(position.x - width / 2, y, width, 2 / scale);
    ctx.fillStyle = unit.pocketed ? "#ffba57" : "#e8ecc6";
    ctx.fillRect(position.x - width / 2, y, width * Math.max(0, Math.min(1, unit.hp / maxHp)), 2 / scale);
  }
  if (scale >= 12) {
    if ((unit.entrenchment ?? 0) > 0 && unit.kind !== "aircraft" && !boat) {
      ctx.beginPath(); ctx.arc(position.x, position.y, radius + 5 / scale, -Math.PI / 2,
        -Math.PI / 2 + Math.PI * 2 * Math.max(0, Math.min(1, unit.entrenchment!)));
      ctx.strokeStyle = "#d9bb81"; ctx.lineWidth = 2 / scale; ctx.setLineDash([3 / scale, 2 / scale]); ctx.stroke(); ctx.setLineDash([]);
    }
    if (unit.morale !== undefined && (selected || unit.morale < 35 || normalMorale && unit.morale < 99)) {
      const width = 16 / scale, y = position.y + radius + 4 / scale, fraction = Math.max(0, Math.min(1, unit.morale / 100));
      ctx.fillStyle = INK; ctx.fillRect(position.x - width / 2, y, width, 2 / scale);
      ctx.fillStyle = fraction < .35 ? "#f18e75" : "#6ed8c1"; ctx.fillRect(position.x - width / 2, y, width * fraction, 2 / scale);
    }
  }
}

/** All large geography work is revision-cached. Paint never runs simulation. */
export function createWorldRenderer(canvas: HTMLCanvasElement, mini: HTMLCanvasElement | null, viewCountry?: string, invalidate?: () => void) {
  const ctx = canvas.getContext("2d", { alpha: false })!, base = document.createElement("canvas"), overlay = document.createElement("canvas");
  base.width = COLS; base.height = ROWS; overlay.width = COLS; overlay.height = ROWS;
  const baseContext = base.getContext("2d", { alpha: false })!, overlayContext = overlay.getContext("2d")!;
  // Viewport-sized layers avoid rerasterizing outlines and stroked text while
  // only armies move. Separate alpha layers preserve the live-front order.
  const backdrop = document.createElement("canvas"), decoration = document.createElement("canvas"), labels = document.createElement("canvas");
  const backdropContext = backdrop.getContext("2d", { alpha: false })!;
  const decorationContext = decoration.getContext("2d")!, labelContext = labels.getContext("2d")!;
  let backdropKey = "", decorationKey = "", labelKey = "", cityStamp = 0;
  const labelCityIds: string[] = [], labelCityOwners: string[] = [];
  const drawings = countries.map(countryDrawing), drawingById = new Map(drawings.map(drawing => [drawing.id, drawing]));
  const armyAnchors = drawings.map(drawing => ({ ...drawing.anchor, country: drawing.id, area: drawing.area }));
  const orderedLabels = [...drawings].sort((a, b) => b.area - a.area);
  const overlayImage = overlayContext.createImageData(COLS, ROWS);
  const previousOwners = new Uint16Array(initialOwners.length);
  let paletteKey = "", palette: number[][] = [];
  let frontierSections: readonly WorldFrontSection[] | null = null, frontierEnemies = "";
  let baseKey = "", overlayKey = "", miniKey = "", frontier: Path2D | null = null, fallbackFront: Point[][] = [], disposed = false;
  let relief: HTMLImageElement | undefined;
  const cancelRelief = loadPlate("relief", image => {
    if (disposed) return;
    relief = image;
    backdropKey = "";
    invalidate?.();
  });
  let overlayOwners: Uint16Array | null = null, overlayRevision = -1;
  let cachedPlanSignature = "", cachedPlans: Plan[] = [], nextOrderId = 0;
  const unitSprites = new UnitSprites();
  const stationaryBodies = new StationaryBodies(), bodies: Body[] = [];
  const orderIds = new WeakMap<object, number>(), orderKeys = new WeakMap<object, string>();
  const groupPlans = new WeakMap<object, { line: readonly Point[]; count: number; plan: Plan }>();
  let previewPoints: readonly Point[] | null = null, previewCount = -1, previewPlan: Plan | null = null;
  let mapLayer: WorldMapLayer = "political";
  let supplyRaster: HTMLCanvasElement | null = null, supplyKey = "", suppliedMap: Uint8Array | null = null;
  let fogRaster: HTMLCanvasElement | null = null, fogKey = "", fogUnits: readonly WorldUnit[] | null = null;
  let captureUnits: readonly WorldUnit[] | null = null;
  const captureBins = new Map<number, WorldUnit[]>(), captureColumns = Math.ceil(WORLD_WIDTH / 2) + 2;
  let isolatedVisible: readonly WorldUnit[] | null = null, isolatedOwners: Uint16Array | null = null, isolatedRevision = -1;
  let isolatedTreaties: WorldGame["treaties"], isolated = new Set<number>();
  let isolatedSupply: ReadonlySet<number> | undefined;
  let overlayBoundsKey = "", minimapBounds: Bounds | null = null;
  let miniVisible: readonly WorldUnit[] | null = null, miniPalette = "", miniHash = 0;
  // Online snapshots retain their canonical host player. Perspective is a
  // renderer concern, and the country-selection atlas remains neutral.
  const viewerFor = (game: WorldGame | null) => game ? viewCountry ?? game.player : undefined;
  const enemiesFor = (game: WorldGame | null) => enemyIds(game, viewerFor(game));
  const layerColor = (country: string, viewer: string | undefined, enemies: ReadonlySet<string>) =>
    mapLayer === "terrain" ? "#a8b57e" : mapLayer === "military" ? country === viewer ? "#527cab" : enemies.has(country) ? "#b36b65" : "#69766f"
      : mapLayer === "supply" ? country === viewer ? "#607b6a" : "#778376" : politicalColor(country, viewer, enemies);
  function updateBase(game: WorldGame | null, enemies: ReadonlySet<string>) {
    const key = `${mapLayer}:${viewerFor(game) ?? ""}:${[...enemies].sort().join(",")}`;
    if (baseKey === key && baseKey) return;
    baseKey = key; overlayKey = ""; miniKey = "";
    baseContext.setTransform(1 / CELL, 0, 0, 1 / CELL, 0, 0);
    baseContext.fillStyle = OCEAN; baseContext.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
    baseContext.strokeStyle = "#c5d5cf12"; baseContext.lineWidth = .2;
    baseContext.beginPath();
    for (let x = 0; x < WORLD_WIDTH; x += 45) { baseContext.moveTo(x, 0); baseContext.lineTo(x, WORLD_HEIGHT); }
    for (let y = 11; y < WORLD_HEIGHT; y += 33) { baseContext.moveTo(0, y); baseContext.lineTo(WORLD_WIDTH, y); }
    baseContext.stroke();
    for (const drawing of drawings) {
      baseContext.fillStyle = layerColor(drawing.id, viewerFor(game), enemies); countryShape(baseContext, drawing, true);
    }
    // A cached low-resolution terrain wash adds readable forests, deserts and
    // mountain belts without per-frame trees, textures or 3D geometry.
    let position = 0;
    const washes = mapLayer === "terrain" ? ["", "#a8b57e", "#668352", "#8b8474", "#cfb479", "#668f83"]
      : ["", "#26302712", "#263e2630", "#352f2930", "#e9cd8630", "#26474722"];
    for (let index = 0; index < data.terrainRuns.length; index += 2) {
      const kind = data.terrainRuns[index], end = position + data.terrainRuns[index + 1];
      if (!kind) { position = end; continue; }
      baseContext.fillStyle = washes[kind];
      while (position < end) {
        const x = position % COLS, width = Math.min(end - position, COLS - x);
        baseContext.fillRect(x * CELL, Math.floor(position / COLS) * CELL, width * CELL, CELL); position += width;
      }
    }
    baseContext.strokeStyle = "#263c35b5"; baseContext.lineWidth = .34;
    for (const drawing of drawings) countryShape(baseContext, drawing, false);
  }
  function updateTerritory(game: WorldGame, enemies: ReadonlySet<string>, changes?: WorldRenderState["territoryChanges"]) {
    const sections = worldFrontSections(game), enemyKey = [...enemies].sort().join(",");
    if (frontierSections !== sections || frontierEnemies !== enemyKey) {
      frontierSections = sections; frontierEnemies = enemyKey;
      frontier = typeof Path2D === "undefined" ? null : new Path2D(); fallbackFront = [];
      const viewer = viewerFor(game);
      for (const section of sections) if (section.a === viewer && enemies.has(section.b) || section.b === viewer && enemies.has(section.a)) {
        for (const { a, b } of section.edges) {
          if (frontier) { frontier.moveTo(a.x, a.y); frontier.lineTo(b.x, b.y); } else fallbackFront.push([a, b]);
        }
      }
    }
    const key = `${game.id}:${game.revision}:${baseKey}`;
    if (overlayKey === key && overlayOwners === game.territory) return;
    const reset = !overlayKey || !overlayKey.startsWith(`${game.id}:`) || paletteKey !== baseKey;
    if (paletteKey !== baseKey) {
      paletteKey = baseKey;
      palette = countries.map(country => hexRgb(layerColor(country.id, viewerFor(game), enemies)));
    }
    let left = COLS, top = ROWS, right = 0, bottom = 0;
    const owners = game.territory;
    const indices = !reset && overlayOwners === owners && changes?.previousRevision === overlayRevision &&
      changes.revision === game.revision ? changes.indices : undefined;
    for (let offset = 0, length = indices ? indices.length : owners.length; offset < length; offset++) {
      const index = indices ? indices[offset] : offset;
      const owner = owners[index], changed = reset || previousOwners[index] !== owner;
      if (!changed) continue;
      const x = index % COLS, y = (index / COLS) | 0;
      if (changed) {
        previousOwners[index] = owner;
        const pixel = index * 4;
        if (owner && owner !== initialOwners[index]) {
          const color = palette[owner - 1] ?? [143, 152, 119];
          overlayImage.data[pixel] = color[0]; overlayImage.data[pixel + 1] = color[1]; overlayImage.data[pixel + 2] = color[2]; overlayImage.data[pixel + 3] = 255;
        } else overlayImage.data[pixel + 3] = 0;
        left = Math.min(left, x); top = Math.min(top, y); right = Math.max(right, x + 1); bottom = Math.max(bottom, y + 1);
      }
    }
    if (right > left && bottom > top) overlayContext.putImageData(overlayImage, 0, 0, left, top, right - left, bottom - top);
    overlayKey = key; overlayOwners = game.territory; overlayRevision = game.revision;
  }
  function drawRaster(ctx: CanvasRenderingContext2D, source: HTMLCanvasElement, bounds: Bounds) {
    const width = bounds.right - bounds.left, height = bounds.bottom - bounds.top;
    if (width > 0 && height > 0) ctx.drawImage(source, bounds.left / CELL, bounds.top / CELL, width / CELL, height / CELL,
      bounds.left, bounds.top, width, height);
  }
  function drawSupply(game: WorldGame, bounds: Bounds) {
    const viewer = viewerFor(game)!, supplied = worldSupplyMap(game, viewer);
    const key = `${game.id}:${game.revision}:${viewer}`;
    if (!supplyRaster) {
      supplyRaster = document.createElement("canvas"); supplyRaster.width = COLS; supplyRaster.height = ROWS;
    }
    if (supplyKey !== key || suppliedMap !== supplied) {
      const map = supplyRaster.getContext("2d")!, own = countryIndexById.get(viewer);
      map.setTransform(1, 0, 0, 1, 0, 0); map.clearRect(0, 0, COLS, ROWS);
      for (let y = 0; y < ROWS; y++) {
        let x = 0;
        while (x < COLS) {
          const cell = y * COLS + x;
          if (game.territory[cell] !== own) { x++; continue; }
          const connected = supplied[cell]; let end = x + 1;
          while (end < COLS && game.territory[y * COLS + end] === own && supplied[y * COLS + end] === connected) end++;
          map.fillStyle = connected ? "#50bc7c70" : "#e860548a"; map.fillRect(x, y, end - x, 1); x = end;
        }
      }
      supplyKey = key; suppliedMap = supplied;
    }
    drawRaster(ctx, supplyRaster, bounds);
  }
  function drawFog(game: WorldGame, view: View) {
    if (!game.options?.fog) return;
    const visible = visibleWorldUnits(game, viewerFor(game)!);
    const key = `${viewerFor(game)}:${view.width}:${view.height}:${view.x}:${view.y}:${view.scale}`;
    const columns = Math.max(1, Math.ceil(view.width / 24)), rows = Math.max(1, Math.ceil(view.height / 24));
    if (!fogRaster) fogRaster = document.createElement("canvas");
    if (fogKey !== key || fogUnits !== visible) {
      if (fogRaster.width !== columns) fogRaster.width = columns;
      if (fogRaster.height !== rows) fogRaster.height = rows;
      const fog = fogRaster.getContext("2d")!;
      fog.setTransform(1, 0, 0, 1, 0, 0); fog.clearRect(0, 0, columns, rows); fog.fillStyle = "#08162270";
      for (let row = 0; row < rows; row++) {
        let start = -1;
        for (let col = 0; col <= columns; col++) {
          const hidden = col < columns && !worldPointVisible(game, viewerFor(game)!, toWorld(view,
            { x: (col + .5) * view.width / columns, y: (row + .5) * view.height / rows }));
          if (hidden && start < 0) start = col;
          if (!hidden && start >= 0) { fog.fillRect(start, row, col - start, 1); start = -1; }
        }
      }
      fogKey = key; fogUnits = visible;
    }
    ctx.drawImage(fogRaster, 0, 0, fogRaster.width, fogRaster.height,
      -view.x / view.scale, -view.y / view.scale, view.width / view.scale, view.height / view.scale);
  }
  function drawLabels(ctx: CanvasRenderingContext2D, view: View, bounds: Bounds, selectedCountry: string | null, armyLabels: readonly WorldArmyTotalLabel[]) {
    const occupied: Bounds[] = [];
    const totalCountries = new Set(armyLabels.map(label => label.country));
    for (const drawing of orderedLabels) {
      if (totalCountries.has(drawing.id)) continue;
      const country = countryById.get(drawing.id)!;
      let anchor = drawing.anchor;
      if (!inside(anchor, bounds)) {
        const capital = atlasCityById.get(country.capital);
        if (!capital || !inside(capital, bounds) || view.scale < 4) continue;
        anchor = { x: capital.x, y: capital.y - 2 };
      }
      const size = Math.max(10, Math.min(19, 9 + Math.sqrt(drawing.area) * view.scale * .07));
      if (drawing.area * view.scale * view.scale < 650 && selectedCountry !== country.id) continue;
      const label = country.name.toLocaleUpperCase("tr-TR");
      ctx.font = `600 ${size / view.scale}px Georgia, serif`;
      const width = ctx.measureText(label).width * view.scale;
      const px = anchor.x * view.scale + view.x, py = anchor.y * view.scale + view.y;
      const box = { left: px - width / 2 - 6, right: px + width / 2 + 6, top: py - size, bottom: py + size / 2 };
      if (box.left < 4 || box.right > view.width - 4 || box.top < 4 || box.bottom > view.height - 4 || occupied.some(other => overlaps(box, other)) ||
        armyLabels.some(total => overlaps(box, total.bounds))) continue;
      occupied.push(box); ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.strokeStyle = "#24382dcc"; ctx.lineWidth = 2.6 / view.scale; ctx.strokeText(label, anchor.x, anchor.y);
      ctx.fillStyle = PAPER; ctx.fillText(label, anchor.x, anchor.y);
      if (occupied.length >= 48) break;
    }
    for (const label of armyLabels) occupied.push(label.bounds);
    return occupied;
  }
  function drawCities(ctx: CanvasRenderingContext2D, game: WorldGame | null, view: View, bounds: Bounds,
    enemies: ReadonlySet<string>, reserved: Bounds[]) {
    const source = game?.cities ?? selectionCities;
    const occupied = new Set<string>(); let labels = 0;
    for (const city of source) {
      if (!inside(city, bounds, 1)) continue;
      const capital = capitalIds.has(city.id);
      if (!capital && view.scale < 4) continue;
      const radius = (capital ? 3.2 : 2) / view.scale;
      ctx.fillStyle = unitColor(city.owner, viewerFor(game), enemies); ctx.strokeStyle = INK; ctx.lineWidth = 1 / view.scale;
      if (capital) {
        ctx.beginPath();
        for (let i = 0; i < 10; i++) { const angle = -Math.PI / 2 + i * Math.PI / 5, r = radius * (i % 2 ? .45 : 1.35);
          if (i) ctx.lineTo(city.x + Math.cos(angle) * r, city.y + Math.sin(angle) * r); else ctx.moveTo(city.x + Math.cos(angle) * r, city.y + Math.sin(angle) * r); }
        ctx.closePath(); ctx.fillStyle = "#ffe56d"; ctx.fill(); ctx.stroke();
      } else { circle(ctx, city, radius); ctx.fill(); ctx.stroke(); }
      if (view.scale < (capital ? 7 : 16) || labels >= 45) continue;
      const screenX = city.x * view.scale + view.x, screenY = city.y * view.scale + view.y;
      const cell = `${Math.floor(screenX / 100)}:${Math.floor(screenY / 26)}`;
      if (occupied.has(cell)) continue;
      const label = capital ? `${countryById.get(city.owner)?.flag ?? ""} ${city.name}` : city.name;
      ctx.font = `${capital ? "600" : "400"} ${11 / view.scale}px system-ui, sans-serif`; ctx.textAlign = "left"; ctx.textBaseline = "middle";
      // All reservations use CSS pixels. Try the opposite side on crowded
      // borders, leaving the city icon alone if neither position fits.
      const width = ctx.measureText(label).width * view.scale;
      for (const left of [screenX + 6, screenX - 6 - width]) {
        const box = { left: left - 3, right: left + width + 3, top: screenY - 9, bottom: screenY + 9 };
        if (box.left < 2 || box.right > view.width - 2 || box.top < 2 || box.bottom > view.height - 2 ||
          reserved.some(other => overlaps(box, other))) continue;
        reserved.push(box); occupied.add(cell); labels++;
        const x = (left - view.x) / view.scale;
        ctx.strokeStyle = "#203b33"; ctx.lineWidth = 3 / view.scale; ctx.strokeText(label, x, city.y);
        ctx.fillStyle = "#f6f0dc"; ctx.fillText(label, x, city.y);
        break;
      }
    }
  }
  function captureContested(game: WorldGame, city: WorldCity): boolean {
    if (!city.capturing) return false;
    const visible = visibleWorldUnits(game, viewerFor(game)!);
    if (captureUnits !== visible) {
      captureBins.clear(); captureUnits = visible;
      for (const unit of visible) if (unit.kind === "light" || unit.kind === "heavy") {
        const key = Math.floor(unit.y / 2) * captureColumns + Math.floor(unit.x / 2);
        let bucket = captureBins.get(key); if (!bucket) { bucket = []; captureBins.set(key, bucket); }
        bucket.push(unit);
      }
    }
    const x = Math.floor(city.x / 2), y = Math.floor(city.y / 2);
    for (let row = y - 1; row <= y + 1; row++) for (let col = x - 1; col <= x + 1; col++) {
      for (const unit of captureBins.get(row * captureColumns + col) ?? []) {
        if (unit.country === city.capturing || (unit.x - city.x) ** 2 + (unit.y - city.y) ** 2 > 1 + 1e-9) continue;
        if (unit.country === city.owner || game.countries[city.owner]?.capitulated || game.wars.some(war =>
          war.a === unit.country && war.b === city.owner || war.b === unit.country && war.a === city.owner)) return true;
      }
    }
    return false;
  }
  function ownIsolation(game: WorldGame, visible: readonly WorldUnit[], suppliedIds?: ReadonlySet<number>): ReadonlySet<number> {
    if (isolatedVisible === visible && isolatedOwners === game.territory && isolatedRevision === game.revision && isolatedTreaties === game.treaties && isolatedSupply === suppliedIds) return isolated;
    isolated = new Set<number>();
    // One paint observes one authoritative state. Share its connection graph
    // and country reach instead of revalidating every city for every soldier.
    const supplied = suppliedIds ? (unit: WorldUnit) => suppliedIds.has(unit.id) : createWorldSupplyReader(game);
    for (const unit of visible) if (unit.country === viewerFor(game) && unit.kind !== "aircraft" && !supplied(unit)) isolated.add(unit.id);
    isolatedVisible = visible; isolatedOwners = game.territory; isolatedRevision = game.revision; isolatedTreaties = game.treaties;
    isolatedSupply = suppliedIds;
    return isolated;
  }
  function drawCaptureProgress(game: WorldGame, view: View, bounds: Bounds, enemies: ReadonlySet<string>) {
    for (const city of game.cities) {
      if (city.progress <= 0 || !inside(city, bounds, 1)) continue;
      if (game.options?.fog && !worldPointVisible(game, viewerFor(game)!, city)) continue;
      const capital = capitalIds.has(city.id);
      if (!capital && view.scale < 4) continue;
      const radius = ((capital ? 3.2 : 2) + 4) / view.scale;
      circle(ctx, city, radius); ctx.strokeStyle = "#14252ab3"; ctx.lineWidth = 3.5 / view.scale; ctx.stroke();
      const contested = captureContested(game, city), progress = Math.max(0, Math.min(1, city.progress / CAPTURE));
      ctx.beginPath(); ctx.arc(city.x, city.y, radius, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress);
      ctx.strokeStyle = contested ? "#ffba57" : city.capturing ? unitColor(city.capturing, viewerFor(game), enemies) : "#ffe49a";
      ctx.lineWidth = 2.5 / view.scale; ctx.setLineDash(contested ? [2.5 / view.scale, 1.5 / view.scale] : []);
      ctx.stroke(); ctx.setLineDash([]);
    }
  }
  function prepareViewport(surface: HTMLCanvasElement, context: CanvasRenderingContext2D, view: View, opaque: boolean) {
    if (surface.width !== canvas.width) surface.width = canvas.width;
    if (surface.height !== canvas.height) surface.height = canvas.height;
    context.setTransform(canvas.width / Math.max(1, view.width), 0, 0, canvas.height / Math.max(1, view.height), 0, 0);
    context.globalAlpha = 1; context.imageSmoothingEnabled = true;
    if (opaque) { context.fillStyle = OCEAN; context.fillRect(0, 0, view.width, view.height); }
    else context.clearRect(0, 0, view.width, view.height);
    context.save(); context.translate(view.x, view.y); context.scale(view.scale, view.scale);
  }
  function updateViewports(game: WorldGame | null, view: View, bounds: Bounds, countryId: string | null, enemies: ReadonlySet<string>, armyLabels: readonly WorldArmyTotalLabel[]) {
    const cameraKey = `${canvas.width}:${canvas.height}:${view.width}:${view.height}:${view.x}:${view.y}:${view.scale}:${baseKey}`;
    if (backdropKey !== cameraKey) {
      prepareViewport(backdrop, backdropContext, view, true);
      drawRaster(backdropContext, base, bounds);
      // Blend hillshade into the opaque viewport only when its camera or layer changes.
      // It lies beneath occupation, fog, fronts, labels and units. The tactical colours
      // and the screen-space hit areas are independent from these geographic details.
      if (relief && bounds.right > bounds.left && bounds.bottom > bounds.top) {
        backdropContext.globalCompositeOperation = "overlay";
        backdropContext.globalAlpha = mapLayer === "terrain" ? .87 : mapLayer === "political" ? .67 : .4;
        const width = bounds.right - bounds.left, height = bounds.bottom - bounds.top;
        const sx = relief.naturalWidth / WORLD_WIDTH, sy = relief.naturalHeight / WORLD_HEIGHT;
        backdropContext.drawImage(relief, bounds.left * sx, bounds.top * sy, width * sx, height * sy,
          bounds.left, bounds.top, width, height);
      }
      backdropContext.restore(); backdropKey = cameraKey;
    }
    const selectedKey = `${cameraKey}:${countryId ?? ""}`;
    if (decorationKey !== selectedKey) {
      prepareViewport(decoration, decorationContext, view, false);
      if (view.scale >= 5) {
        decorationContext.strokeStyle = "#ffeec367"; decorationContext.lineWidth = 2.6 / view.scale;
        for (const drawing of drawings) if (overlaps(drawing.bounds, bounds)) countryShape(decorationContext, drawing, false);
        decorationContext.strokeStyle = "#223834b0"; decorationContext.lineWidth = .95 / view.scale;
        for (const drawing of drawings) if (overlaps(drawing.bounds, bounds)) countryShape(decorationContext, drawing, false);
      }
      if (countryId) {
        const drawing = drawingById.get(countryId);
        if (drawing && overlaps(drawing.bounds, bounds)) {
          decorationContext.fillStyle = "#fff2a921"; countryShape(decorationContext, drawing, true);
          decorationContext.strokeStyle = "#ffe7a1"; decorationContext.lineWidth = 2 / view.scale; countryShape(decorationContext, drawing, false);
        }
      }
      decorationContext.restore(); decorationKey = selectedKey;
    }
    const source = game?.cities ?? selectionCities;
    let citiesChanged = source.length !== labelCityIds.length;
    labelCityIds.length = labelCityOwners.length = source.length;
    // IDs/coordinates/names are validated immutable atlas metadata. Ownership
    // alone changes a city's marker and flag; progress remains a live layer.
    for (let index = 0; index < source.length; index++) {
      const city = source[index];
      if (labelCityIds[index] !== city.id || labelCityOwners[index] !== city.owner) {
        labelCityIds[index] = city.id; labelCityOwners[index] = city.owner; citiesChanged = true;
      }
    }
    if (citiesChanged) cityStamp++;
    const totalKey = armyLabels.map(label => `${label.country}:${label.x}:${label.y}:${label.fontSize}:${label.text.length}`).join(";");
    const nextLabelKey = `${selectedKey}:${game?.id ?? "setup"}:${cityStamp}:${totalKey}`;
    if (labelKey !== nextLabelKey) {
      prepareViewport(labels, labelContext, view, false);
      const reserved = drawLabels(labelContext, view, bounds, countryId, armyLabels);
      drawCities(labelContext, game, view, bounds, enemies, reserved);
      labelContext.restore(); labelKey = nextLabelKey;
    }
  }
  function drawViewport(surface: HTMLCanvasElement, view: View) {
    // Undo the world projection in the destination rectangle, yielding a
    // one-to-one backing-pixel blit without changing the active world matrix.
    ctx.drawImage(surface, 0, 0, surface.width, surface.height,
      -view.x / view.scale, -view.y / view.scale, view.width / view.scale, view.height / view.scale);
  }
  function plansFor(game: WorldGame, selected: ReadonlySet<number>) {
    if (!selected.size) { cachedPlanSignature = ""; cachedPlans = []; return cachedPlans; }
    let signature = ""; const orders: Extract<WorldUnit["order"], { mode: "route" }>[] = [];
    for (const unit of game.units) if (unit.country === viewerFor(game) && selected.has(unit.id) && unit.order.mode === "route" &&
      worldUnitVisible(game, viewerFor(game)!, unit)) {
      let id = orderIds.get(unit.order); if (!id) { id = ++nextOrderId; orderIds.set(unit.order, id); }
      signature += `${unit.id}:${id};`; orders.push(unit.order);
    }
    if (signature === cachedPlanSignature) return cachedPlans;
    cachedPlanSignature = signature;
    const groups = new Map<string, { order: typeof orders[number]; slots: Point[] }>();
    for (const order of orders) {
      let key = orderKeys.get(order);
      if (!key) { key = JSON.stringify([order.plan?.axis ?? order.points, order.plan?.width ?? 0]); orderKeys.set(order, key); }
      let group = groups.get(key); if (!group) { group = { order, slots: [] }; groups.set(key, group); }
      const slot = order.points.at(-1); if (slot) group.slots.push(slot);
    }
    cachedPlans = [...groups.values()].map(({ order, slots }) => makePlan(order.plan?.axis ?? order.points,
      order.plan?.width ?? battlePlanWidth(slots.length), slots.length <= 32 ? slots : Array.from({ length: 32 }, (_, index) => slots[Math.round(index * (slots.length - 1) / 31)])));
    return cachedPlans;
  }
  function drawGroups(game: WorldGame, view: View, bounds: Bounds, visible: readonly WorldUnit[], state: WorldRenderState,
    totals: readonly WorldArmyTotalLabel[], isolated: ReadonlySet<number>): GroupBadge[] {
    const badges: GroupBadge[] = [];
    if (!game.groups?.length) return badges;
    const viewer = viewerFor(game), byId = new Map(visible.filter(unit => unit.country === viewer).map(unit => [unit.id, unit]));
    const active = state.selectedGroup ?? state.activeGroupId;
    const groups = (game.groups ?? []).filter(group => group.country === viewer)
      .sort((a, b) => Number(b.id === active) - Number(a.id === active) || a.id - b.id);
    const occupied: Bounds[] = totals.map(label => label.bounds); let drawn = 0;
    for (const group of groups) {
      const members = group.ids.map(id => byId.get(id)).filter((unit): unit is WorldUnit => Boolean(unit));
      if (!members.length) continue;
      const inView = members.filter(unit => inside(presentedPosition(unit, state), bounds, 2));
      const lineVisible = group.line.some(point => inside(point, bounds, 2));
      if (!inView.length && !lineVisible) continue;
      const color = /^#[0-9a-f]{6}$/i.test(group.color) ? group.color : "#8bd4df";
      if (group.line.length > 1 && drawn < 12) {
        if (group.order === "advance") {
          let cached = groupPlans.get(group);
          if (!cached || cached.line !== group.line || cached.count !== members.length) {
            cached = { line: group.line, count: members.length, plan: makePlan(group.line, battlePlanWidth(members.length)) };
            groupPlans.set(group, cached);
          }
          drawPlan(ctx, cached.plan, view.scale, false, color);
        } else {
          ctx.beginPath(); pathLine(ctx, group.line); ctx.strokeStyle = "#152c2a"; ctx.lineWidth = 5 / view.scale; ctx.stroke();
          ctx.strokeStyle = color; ctx.lineWidth = 2.8 / view.scale; ctx.stroke();
        }
      }
      if (++drawn > 12 || view.scale >= 12 && group.id !== active || !inView.length) continue;
      const anchor = { x: 0, y: 0 };
      for (const unit of inView) {
        const point = presentedPosition(unit, state); anchor.x += point.x / inView.length; anchor.y += point.y / inView.length;
      }
      const soldiers = members.reduce((sum, unit) => sum + soldiersInUnit(unit), 0);
      const name = group.name.length > 20 ? `${group.name.slice(0, 19)}…` : group.name;
      const disconnected = members.reduce((count, unit) => count + Number(isolated.has(unit.id)), 0);
      const warning = disconnected ? `${worldCopy.isolated} · ${disconnected}/${members.length}` : undefined;
      const text = `${name} · ${formatSoldiers(soldiers)}`, width = Math.min(230, Math.max(90, text.length * 6.5 + 16, (warning?.length ?? 0) * 5.7 + 16)), height = warning ? 41 : 25;
      const px = anchor.x * view.scale + view.x, py = anchor.y * view.scale + view.y;
      const left = Math.max(6, Math.min(view.width - width - 6, px - width / 2));
      let box: Bounds | undefined;
      for (const y of [py - height - 12, py + 12, py - height - 50, py + 50]) {
        const top = Math.max(6, Math.min(view.height - height - 6, y));
        const candidate = { left, top, right: left + width, bottom: top + height };
        if (candidate.left < 0 || occupied.some(other => overlaps(candidate, other))) continue;
        box = candidate; break;
      }
      if (!box) continue;
      occupied.push(box);
      const x = (box.left - view.x) / view.scale, y = (box.top - view.y) / view.scale;
      badges.push({ text, color, x, y, width, height, warning });
    }
    return badges;
  }
  function drawGroupBadges(badges: readonly GroupBadge[], scale: number) {
    // Lines stay below formations, but names and counts must remain readable
    // when moving soldiers and explosion strokes cross their reserved cards.
    for (const { text, color, x, y, width, height, warning } of badges) {
      ctx.fillStyle = "#14252aee"; ctx.fillRect(x, y, width / scale, height / scale);
      ctx.strokeStyle = color; ctx.lineWidth = 2 / scale; ctx.strokeRect(x, y, width / scale, height / scale);
      ctx.fillStyle = "#ffffff"; ctx.font = `600 ${11 / scale}px sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(text, x + width / scale / 2, y + 12.5 / scale, (width - 12) / scale);
      if (warning) {
        ctx.fillStyle = "#ffba57"; ctx.font = `600 ${10 / scale}px sans-serif`;
        ctx.fillText(warning, x + width / scale / 2, y + 29 / scale, (width - 12) / scale);
      }
    }
  }
  function frontCards(game: WorldGame, view: View, totals: readonly WorldArmyTotalLabel[], groups: readonly GroupBadge[]): WorldFrontLabel[] {
    if (view.scale >= 12) return [];
    const reserved: Bounds[] = totals.map(label => label.bounds);
    for (const group of groups) reserved.push({ left: group.x * view.scale + view.x, top: group.y * view.scale + view.y,
      right: group.x * view.scale + view.x + group.width, bottom: group.y * view.scale + view.y + group.height });
    const key = `${view.width}:${view.height}:${canvas.width}:${canvas.height}`;
    if (key !== overlayBoundsKey) {
      overlayBoundsKey = key; minimapBounds = null;
      if (mini && typeof mini.getBoundingClientRect === "function" && typeof canvas.getBoundingClientRect === "function") {
        const map = mini.getBoundingClientRect(), field = canvas.getBoundingClientRect();
        if (map.width > 0 && field.width > 0 && field.height > 0) {
          const sx = view.width / field.width, sy = view.height / field.height;
          minimapBounds = { left: (map.left - field.left) * sx - 4, right: (map.right - field.left) * sx + 4,
            top: (map.top - field.top) * sy - 4, bottom: (map.bottom - field.top) * sy + 4 };
        }
      }
    }
    if (minimapBounds) reserved.push(minimapBounds);
    // Prefer clear land and protect capital captions more strongly, but do
    // not let hundreds of dense town marks suppress every real front card.
    const cityAvoidance: WorldFrontAvoidance[] = [];
    for (const city of game.cities) {
      if (view.scale < 4 && !capitalIds.has(city.id)) continue;
      const x = city.x * view.scale + view.x, y = city.y * view.scale + view.y;
      if (x < 0 || y < 0 || x > view.width || y > view.height) continue;
      const capital = capitalIds.has(city.id);
      cityAvoidance.push({ left: x - 5, right: x + (capital && view.scale >= 7 ? Math.min(110, city.name.length * 6 + 24) : 5), top: y - 7, bottom: y + 7,
        weight: capital ? 8 : 1 });
    }
    return worldFrontLabels(game, view, viewerFor(game)!, reserved, cityAvoidance);
  }
  function drawFrontCards(cards: readonly WorldFrontLabel[], view: View) {
    for (const card of cards) {
      const x = (card.bounds.left - view.x) / view.scale, y = (card.bounds.top - view.y) / view.scale;
      const width = (card.bounds.right - card.bounds.left) / view.scale, height = (card.bounds.bottom - card.bounds.top) / view.scale;
      // A leader preserves the association when a nearby city or group card
      // shifts the small card away from its actual political border sector.
      ctx.beginPath(); ctx.moveTo(card.section.anchor.x, card.section.anchor.y); ctx.lineTo(x + width / 2, y + height / 2);
      ctx.strokeStyle = "#f3e8c899"; ctx.lineWidth = 1 / view.scale; ctx.stroke();
      ctx.fillStyle = "#14252aee"; ctx.fillRect(x, y, width, height); ctx.strokeStyle = "#d6cba18c"; ctx.lineWidth = 1 / view.scale; ctx.strokeRect(x, y, width, height);
      ctx.font = `600 ${10 / view.scale}px sans-serif`; ctx.fillStyle = PAPER; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(card.title, x + width / 2, y + 10 / view.scale, width - 12 / view.scale);
      ctx.font = `700 ${11 / view.scale}px sans-serif`; ctx.fillStyle = "#a5c6ff"; ctx.textAlign = "left";
      ctx.fillText(card.ownText, x + 8 / view.scale, y + 28 / view.scale);
      ctx.fillStyle = "#ffb2a5"; ctx.textAlign = "right";
      ctx.fillText(`${card.enemyText}${card.seen ? ` (${worldCopy.seenStrength})` : ""}`, x + width - 8 / view.scale, y + 28 / view.scale, width * .58);
    }
  }
  function minimap(game: WorldGame | null, view: View, enemies: ReadonlySet<string>) {
    if (!mini) return;
    const visible = game ? visibleWorldUnits(game, viewerFor(game)!) : null;
    if (miniVisible !== visible || miniPalette !== baseKey) {
      miniVisible = visible; miniPalette = baseKey; miniHash = 0;
      for (const unit of visible ?? []) if (unit.country === viewerFor(game) || enemies.has(unit.country))
        miniHash = Math.imul(miniHash ^ unit.id ^ Math.round(unit.x * 2) ^ (Math.round(unit.y * 2) << 10), 16777619);
    }
    const key = `${baseKey}:${Boolean(game?.options?.fog)}:${game?.id ?? "setup"}:${game?.revision ?? -1}:${miniHash}:${view.x.toFixed(1)}:${view.y.toFixed(1)}:${view.scale.toFixed(3)}:${view.width}:${view.height}`;
    if (miniKey === key) return;
    miniKey = key;
    const map = mini.getContext("2d", { alpha: false })!;
    map.setTransform(mini.width / WORLD_WIDTH, 0, 0, mini.height / WORLD_HEIGHT, 0, 0);
    map.drawImage(base, 0, 0, WORLD_WIDTH, WORLD_HEIGHT);
    if (game) {
      map.drawImage(overlay, 0, 0, WORLD_WIDTH, WORLD_HEIGHT);
      for (const unit of visible ?? []) if (unit.country === viewerFor(game) || enemies.has(unit.country)) {
        map.fillStyle = unitColor(unit.country, viewerFor(game), enemies); map.fillRect(unit.x - 1.6, unit.y - 1.6, 3.2, 3.2);
      }
    }
    map.strokeStyle = "#fff2bf"; map.lineWidth = WORLD_WIDTH / mini.width;
    map.strokeRect(-view.x / view.scale, -view.y / view.scale, view.width / view.scale, view.height / view.scale);
  }
  function paintMap(game: WorldGame | null, view: View, countryId: string | null, armyLabels: readonly WorldArmyTotalLabel[] = [],
    changes?: WorldRenderState["territoryChanges"]) {
    const enemies = enemiesFor(game), bounds = boundsOf(view);
    updateBase(game, enemies); if (game) updateTerritory(game, enemies, changes);
    updateViewports(game, view, bounds, countryId, enemies, armyLabels);
    ctx.setTransform(canvas.width / Math.max(1, view.width), 0, 0, canvas.height / Math.max(1, view.height), 0, 0);
    ctx.globalAlpha = 1; ctx.imageSmoothingEnabled = true;
    ctx.drawImage(backdrop, 0, 0, backdrop.width, backdrop.height, 0, 0, view.width, view.height);
    ctx.save(); ctx.translate(view.x, view.y); ctx.scale(view.scale, view.scale);
    if (game) { ctx.imageSmoothingEnabled = false; drawRaster(ctx, overlay, bounds); ctx.imageSmoothingEnabled = true; }
    if (game && mapLayer === "supply") drawSupply(game, bounds);
    if (game) drawFog(game, view);
    drawViewport(decoration, view);
    if (game) {
      ctx.strokeStyle = "#ffb89b"; ctx.lineWidth = Math.max(.12, 2 / view.scale);
      if (frontier) ctx.stroke(frontier); else { ctx.beginPath(); for (const line of fallbackFront) pathLine(ctx, line); ctx.stroke(); }
      drawCaptureProgress(game, view, bounds, enemies);
    }
    drawViewport(labels, view);
    return { enemies, bounds };
  }
  return {
    paint(game: WorldGame, view: View, selected: ReadonlySet<number>, countryId: string | null, box: Box | null,
      preview: readonly Point[], flashes: readonly WorldFlash[], state: WorldRenderState = {}) {
      if (disposed) return;
      mapLayer = state.layer ?? "political";
      const armyLabels = worldArmyTotalLabels(game, view, viewerFor(game)!, countryId, armyAnchors);
      const { enemies, bounds } = paintMap(game, view, countryId, armyLabels, state.territoryChanges);
      const visible = visibleWorldUnits(game, viewerFor(game)!);
      const disconnected = ownIsolation(game, visible, state.suppliedIds);
      const groupBadges = drawGroups(game, view, bounds, visible, state, armyLabels, disconnected);
      const cards = frontCards(game, view, armyLabels, groupBadges);
      let painted = 0;
      for (const plan of plansFor(game, selected)) if (overlaps(plan.bounds, bounds)) { drawPlan(ctx, plan, view.scale, false); if (++painted >= 8) break; }
      const viewportUnits = state.viewportUnits ?? visible;
      const sprites = visible.length >= 64, ratio = Math.max(1, Math.min(2, canvas.width / Math.max(1, view.width)));
      const projection: UnitProjection = { a: canvas.width / Math.max(1, view.width) * view.scale,
        d: canvas.height / Math.max(1, view.height) * view.scale, e: canvas.width / Math.max(1, view.width) * view.x,
        f: canvas.height / Math.max(1, view.height) * view.y };
      let onScreenArmies = 0;
      for (let layer = 0; layer < 2; layer++) for (const unit of viewportUnits) {
        if ((unit.kind === "aircraft") !== Boolean(layer)) continue;
        const point = presentedPosition(unit, state);
        if (!inside(point, bounds, 2)) continue;
        const color = unitColor(unit.country, viewerFor(game), enemies);
        const body = bodies[onScreenArmies];
        if (body) { body.unit = unit; body.point = point; body.color = color; body.stationary = stationaryBody(unit, point); }
        else bodies.push({ unit, point, color, stationary: stationaryBody(unit, point) });
        onScreenArmies++;
      }
      bodies.length = onScreenArmies;
      if (sprites) stationaryBodies.paint(ctx, bodies, unitSprites, view.scale, ratio, projection, canvas.width, canvas.height);
      else {
        stationaryBodies.dispose();
        for (const body of bodies) drawUnitIcon(ctx, body.unit.kind, body.color, view.scale,
          unitRadius(body.unit.kind, view.scale, isBoat(body.unit)), body.point, unitAngle(body.unit, body.point), isBoat(body.unit));
      }
      // Keep textures in one pass and live tactical marks in the next. Alternating
      // drawImage/fillRect for thousands of armies repeatedly flushes Canvas's
      // native pipeline. Every formation remains represented; tactical indicators
      // stay current and readable above neighboring bodies.
      stationaryBodies.paintDetails(ctx, bodies, selected, viewerFor(game)!, disconnected, mapLayer === "supply",
        view.scale, projection, canvas.width, canvas.height, (detailsContext, { unit, point }) => {
        // Thousands of ordinary morale bars obscure the battlefield and force
        // costly solid fills. Crowded views retain every formation, selected
        // detail, wounded health bar and critical warning; ordinary morale is
        // still available immediately by selecting that army or zooming in.
        drawUnitDetails(detailsContext, unit, view.scale, unit.country === viewerFor(game) && selected.has(unit.id), point,
          onScreenArmies <= FULL_MORALE_DETAIL_LIMIT);
        if (disconnected.has(unit.id)) {
          const x = point.x + 7 / view.scale, y = point.y - 7 / view.scale;
          detailsContext.beginPath(); detailsContext.moveTo(x, y - 3 / view.scale); detailsContext.lineTo(x + 3 / view.scale, y + 3 / view.scale);
          detailsContext.lineTo(x - 3 / view.scale, y + 3 / view.scale); detailsContext.closePath();
          detailsContext.fillStyle = "#ffba57"; detailsContext.strokeStyle = INK; detailsContext.lineWidth = 1 / view.scale;
          detailsContext.fill(); detailsContext.stroke();
          if (mapLayer === "supply") {
            detailsContext.strokeStyle = "#ffba57"; detailsContext.lineWidth = 2 / view.scale;
            detailsContext.strokeRect(point.x - 8 / view.scale, point.y - 8 / view.scale, 16 / view.scale, 16 / view.scale);
          }
        }
      });
      for (const flash of flashes) {
        if (flash.expires <= game.elapsed || !inside(flash.from, bounds, 2) && !inside(flash.to, bounds, 2)) continue;
        if (game.options?.fog && (!worldPointVisible(game, viewerFor(game)!, flash.from) || !worldPointVisible(game, viewerFor(game)!, flash.to))) continue;
        const support = flash.kind === "artillery" || flash.kind === "aircraft", duration = support ? .8 : .18;
        const remaining = Math.min(1, (flash.expires - game.elapsed) / duration);
        ctx.globalAlpha = remaining; ctx.strokeStyle = support ? "#ffd27a" : unitColor(flash.country, viewerFor(game), enemies); ctx.lineWidth = (support ? 2 : 1.3) / view.scale;
        ctx.beginPath(); ctx.moveTo(flash.from.x, flash.from.y);
        if (support) ctx.quadraticCurveTo((flash.from.x + flash.to.x) / 2, (flash.from.y + flash.to.y) / 2 - 1, flash.to.x, flash.to.y);
        else ctx.lineTo(flash.to.x, flash.to.y);
        ctx.stroke(); impact(ctx, flash.to, (support ? 10 + (1 - remaining) * 9 : 6) / view.scale);
        circle(ctx, flash.to, (support ? 4 + (1 - remaining) * 7 : 2) / view.scale); ctx.stroke();
      }
      ctx.globalAlpha = 1;
      drawFrontCards(cards, view);
      drawGroupBadges(groupBadges, view.scale);
      for (const label of armyLabels) {
        ctx.save(); ctx.translate((label.x - view.x) / view.scale, (label.y - view.y) / view.scale); ctx.rotate(label.angle);
        ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.lineJoin = "round";
        ctx.font = `700 ${label.fontSize / view.scale}px monospace`;
        ctx.strokeStyle = "#18211bd9"; ctx.lineWidth = 3.5 / view.scale; ctx.strokeText(label.text, 0, 7 / view.scale);
        ctx.fillStyle = "#ffffff"; ctx.fillText(label.text, 0, 7 / view.scale);
        ctx.font = `600 ${10 / view.scale}px sans-serif`; ctx.lineWidth = 2.5 / view.scale;
        const captionY = -(label.fontSize * .5 + 4) / view.scale;
        ctx.strokeText(label.name, 0, captionY); ctx.fillText(label.name, 0, captionY);
        ctx.restore();
      }
      if (preview.length > 1) {
        if (previewPoints !== preview || previewCount !== selected.size) {
          previewPoints = preview; previewCount = selected.size;
          previewPlan = makePlan(preview, battlePlanWidth(selected.size));
          const [a, b] = previewPlan.front, count = Math.max(1, Math.min(32, selected.size));
          previewPlan.slots = Array.from({ length: count }, (_, index) => {
            const at = count === 1 ? .5 : index / (count - 1); return { x: a.x + (b.x - a.x) * at, y: a.y + (b.y - a.y) * at };
          });
        }
        if (state.previewKind === "defend") {
          ctx.beginPath(); pathLine(ctx, preview); ctx.strokeStyle = "#152c2a"; ctx.lineWidth = 5 / view.scale; ctx.stroke();
          ctx.strokeStyle = "#8fe4c0"; ctx.lineWidth = 2.8 / view.scale; ctx.stroke();
        } else if (previewPlan) drawPlan(ctx, previewPlan, view.scale, true);
      }
      ctx.restore();
      if (box) { ctx.fillStyle = "#c9eaff20"; ctx.strokeStyle = "#e4f5ff"; ctx.lineWidth = 1;
        ctx.fillRect(box.from.x, box.from.y, box.to.x - box.from.x, box.to.y - box.from.y); ctx.strokeRect(box.from.x, box.from.y, box.to.x - box.from.x, box.to.y - box.from.y); }
      minimap(game, view, enemies);
    },
    paintSelection(view: View, countryId: string | null) {
      if (disposed) return;
      mapLayer = "political";
      const { enemies } = paintMap(null, view, countryId); ctx.restore(); minimap(null, view, enemies);
    },
    dispose() {
      cancelRelief(); relief = undefined;
      disposed = true; stationaryBodies.dispose(); bodies.length = 0; unitSprites.dispose(); base.width = base.height = overlay.width = overlay.height = 1;
      backdrop.width = backdrop.height = decoration.width = decoration.height = labels.width = labels.height = 1;
      if (supplyRaster) supplyRaster.width = supplyRaster.height = 1;
      if (fogRaster) fogRaster.width = fogRaster.height = 1;
      supplyRaster = null; fogRaster = null; suppliedMap = null; fogUnits = null;
      overlayOwners = null;
      frontierSections = null; minimapBounds = null; miniVisible = null;
      captureUnits = null; captureBins.clear(); isolatedVisible = null; isolatedOwners = null; isolatedSupply = undefined; isolated.clear();
      labelCityIds.length = labelCityOwners.length = 0;
      cachedPlans = []; fallbackFront = []; frontier = null; previewPlan = null; previewPoints = null;
    },
  };
}
