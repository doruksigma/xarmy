import { units } from "../config";
import type { Point } from "../config";
import { battlePlanGeometry, battlePlanWidth } from "../battle-plan";
import { countries, cities as atlasCities, countryIndexById, data, initialOwners, CELL, COLS, ROWS, WORLD_WIDTH, WORLD_HEIGHT } from "./geography";
import type { WorldGame, WorldUnit, WorldFlash } from "./types";
import { worldArmyTotalLabels } from "./army-total-labels";
import type { WorldArmyTotalLabel } from "./army-total-labels";

export type Camera = Point & { zoom: number };
export type View = { width: number; height: number; scale: number; x: number; y: number };
export type Box = { from: Point; to: Point };
export function viewOf(width: number, height: number, camera: Camera): View {
  const scale = Math.min(width / WORLD_WIDTH, height / WORLD_HEIGHT) * camera.zoom;
  return { width, height, scale, x: width / 2 - camera.x * scale, y: height / 2 - camera.y * scale };
}
export const toWorld = (view: View, point: Point): Point => ({ x: (point.x - view.x) / view.scale, y: (point.y - view.y) / view.scale });
type Bounds = { left: number; top: number; right: number; bottom: number };
const WORLD = { width: WORLD_WIDTH, height: WORLD_HEIGHT };
const OCEAN = "#234c5d", BLUE = "#3700ff", RED = "#ff0000", INK = "#14252a", PAPER = "#f3e8c8";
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
  const alive = new Set(game.cities.map(city => city.owner));
  for (const unit of game.units) if (unit.hp > 0) alive.add(unit.country);
  return game.wars.filter(war => alive.has(war.a) && alive.has(war.b) &&
    !game.countries[war.a]?.capitulated && !game.countries[war.b]?.capitulated);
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
function drawPlan(ctx: CanvasRenderingContext2D, plan: Plan, scale: number, preview: boolean) {
  if (plan.axis.length < 2) return;
  const color = preview ? "#ffe49a" : "#f2da90", end = plan.axis.at(-1)!, { tangent, normal } = plan;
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
function drawUnit(ctx: CanvasRenderingContext2D, unit: WorldUnit, color: string, scale: number, selected: boolean) {
  const radius = Math.max(unit.kind === "aircraft" ? .22 : unit.kind === "heavy" ? .18 : .13,
    (unit.kind === "aircraft" ? 8 : unit.kind === "heavy" ? 5.5 : 4.3) / scale);
  if (selected || unit.pocketed) {
    circle(ctx, unit, radius + 3 / scale); ctx.strokeStyle = unit.pocketed ? "#ffba57" : "#ffffff";
    ctx.lineWidth = 1.7 / scale; ctx.stroke();
  }
  ctx.fillStyle = color; ctx.strokeStyle = INK; ctx.lineWidth = 1.2 / scale;
  if (unit.kind === "aircraft" || unit.kind === "artillery") {
    const target = unit.path[unit.waypoint] ?? (unit.order.mode === "move" ? unit.order.point : null);
    const angle = target ? Math.atan2(target.y - unit.y, target.x - unit.x) : 0;
    ctx.save(); ctx.translate(unit.x, unit.y); ctx.rotate(angle); ctx.scale(radius, radius); ctx.lineWidth = 1.2 / (scale * radius);
    if (unit.kind === "aircraft") {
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
    circle(ctx, unit, radius); ctx.fill(); ctx.stroke();
    if (unit.kind === "heavy") { circle(ctx, unit, radius + 2 / scale); ctx.lineWidth = 1.5 / scale; ctx.stroke(); }
  }
  if (selected || unit.hp < units[unit.kind].hp) {
    const width = 16 / scale, y = unit.y - radius - 5 / scale;
    ctx.fillStyle = INK; ctx.fillRect(unit.x - width / 2, y, width, 2 / scale);
    ctx.fillStyle = unit.pocketed ? "#ffba57" : "#e8ecc6";
    ctx.fillRect(unit.x - width / 2, y, width * Math.max(0, unit.hp / units[unit.kind].hp), 2 / scale);
  }
}

/** All large geography work is revision-cached. Paint never runs simulation. */
export function createWorldRenderer(canvas: HTMLCanvasElement, mini: HTMLCanvasElement | null, viewCountry?: string) {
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
  const ownerStride = countries.length + 1;
  const hostileOwners = new Uint8Array(ownerStride), hostility = new Uint8Array(ownerStride * ownerStride);
  let hostilityKey = "", paletteKey = "", palette: number[][] = [];
  let baseKey = "", overlayKey = "", miniKey = "", frontier: Path2D | null = null, fallbackFront: Point[][] = [], disposed = false;
  let cachedPlanSignature = "", cachedPlans: Plan[] = [], nextOrderId = 0;
  const orderIds = new WeakMap<object, number>(), orderKeys = new WeakMap<object, string>();
  let previewPoints: readonly Point[] | null = null, previewCount = -1, previewPlan: Plan | null = null;
  // Online snapshots retain their canonical host player. Perspective is a
  // renderer concern, and the country-selection atlas remains neutral.
  const viewerFor = (game: WorldGame | null) => game ? viewCountry ?? game.player : undefined;
  const enemiesFor = (game: WorldGame | null) => enemyIds(game, viewerFor(game));
  function updateBase(game: WorldGame | null, enemies: ReadonlySet<string>) {
    const key = `${viewerFor(game) ?? ""}:${[...enemies].sort().join(",")}`;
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
      baseContext.fillStyle = politicalColor(drawing.id, viewerFor(game), enemies); countryShape(baseContext, drawing, true);
    }
    // A cached low-resolution terrain wash adds readable forests, deserts and
    // mountain belts without per-frame trees, textures or 3D geometry.
    let position = 0;
    const washes = ["", "#26302712", "#263e2630", "#352f2930", "#e9cd8630", "#26474722"];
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
  function updateTerritory(game: WorldGame, enemies: ReadonlySet<string>) {
    const wars = activeWars(game);
    const warKey = wars.map(war => `${war.a}/${war.b}`).join(",");
    const key = `${game.id}:${game.revision}:${baseKey}:${warKey}`;
    if (overlayKey === key) return;
    const reset = !overlayKey || !overlayKey.startsWith(`${game.id}:`);
    if (paletteKey !== baseKey) {
      paletteKey = baseKey;
      palette = countries.map(country => hexRgb(politicalColor(country.id, viewerFor(game), enemies)));
    }
    if (hostilityKey !== warKey) {
      hostilityKey = warKey; hostileOwners.fill(0); hostility.fill(0);
      for (const war of wars) {
        const a = countryIndexById.get(war.a) ?? 0, b = countryIndexById.get(war.b) ?? 0;
        if (a && b) {
          hostileOwners[a] = hostileOwners[b] = 1;
          hostility[a * ownerStride + b] = hostility[b * ownerStride + a] = 1;
        }
      }
    }
    frontier = typeof Path2D === "undefined" ? null : new Path2D(); fallbackFront = [];
    let left = COLS, top = ROWS, right = 0, bottom = 0;
    const segment = (a: Point, b: Point) => { if (frontier) { frontier.moveTo(a.x, a.y); frontier.lineTo(b.x, b.y); } else fallbackFront.push([a, b]); };
    const owners = game.territory, belowLimit = owners.length - COLS;
    for (let index = 0; index < owners.length; index++) {
      const owner = owners[index], changed = reset || previousOwners[index] !== owner;
      let rightEdge = false, bottomEdge = false;
      if (hostileOwners[owner]) {
        const across = owners[index + 1], below = owners[index + COLS], row = owner * ownerStride;
        // Most land is unchanged interior. Avoid hashing diplomacy pairs and
        // calculating world coordinates until a real hostile edge is found.
        rightEdge = across > 0 && across !== owner && hostility[row + across] === 1 && (index + 1) % COLS !== 0;
        bottomEdge = index < belowLimit && below > 0 && below !== owner && hostility[row + below] === 1;
      }
      if (!changed && !rightEdge && !bottomEdge) continue;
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
      if (rightEdge) segment({ x: (x + 1) * CELL, y: y * CELL }, { x: (x + 1) * CELL, y: (y + 1) * CELL });
      if (bottomEdge) segment({ x: x * CELL, y: (y + 1) * CELL }, { x: (x + 1) * CELL, y: (y + 1) * CELL });
    }
    if (right > left && bottom > top) overlayContext.putImageData(overlayImage, 0, 0, left, top, right - left, bottom - top);
    overlayKey = key;
  }
  function drawRaster(ctx: CanvasRenderingContext2D, source: HTMLCanvasElement, bounds: Bounds) {
    const width = bounds.right - bounds.left, height = bounds.bottom - bounds.top;
    if (width > 0 && height > 0) ctx.drawImage(source, bounds.left / CELL, bounds.top / CELL, width / CELL, height / CELL,
      bounds.left, bounds.top, width, height);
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
  }
  function drawCities(ctx: CanvasRenderingContext2D, game: WorldGame | null, view: View, bounds: Bounds, enemies: ReadonlySet<string>) {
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
      occupied.add(cell); labels++;
      const label = capital ? `${countryById.get(city.owner)?.flag ?? ""} ${city.name}` : city.name;
      ctx.font = `${capital ? "600" : "400"} ${11 / view.scale}px system-ui, sans-serif`; ctx.textAlign = "left"; ctx.textBaseline = "middle";
      ctx.strokeStyle = "#203b33"; ctx.lineWidth = 3 / view.scale; ctx.strokeText(label, city.x + 6 / view.scale, city.y);
      ctx.fillStyle = "#f6f0dc"; ctx.fillText(label, city.x + 6 / view.scale, city.y);
    }
  }
  function drawCaptureProgress(game: WorldGame, view: View, bounds: Bounds) {
    for (const city of game.cities) {
      if (city.progress <= 0 || !inside(city, bounds, 1)) continue;
      const capital = capitalIds.has(city.id);
      if (!capital && view.scale < 4) continue;
      circle(ctx, city, ((capital ? 3.2 : 2) + 3) / view.scale);
      ctx.strokeStyle = "#ffe49a"; ctx.lineWidth = 1.5 / view.scale; ctx.stroke();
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
      drawRaster(backdropContext, base, bounds); backdropContext.restore(); backdropKey = cameraKey;
    }
    const selectedKey = `${cameraKey}:${countryId ?? ""}`;
    if (decorationKey !== selectedKey) {
      prepareViewport(decoration, decorationContext, view, false);
      if (view.scale >= 5) {
        decorationContext.strokeStyle = "#263c3585"; decorationContext.lineWidth = .8 / view.scale;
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
      drawLabels(labelContext, view, bounds, countryId, armyLabels); drawCities(labelContext, game, view, bounds, enemies);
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
    let signature = ""; const orders: Extract<WorldUnit["order"], { mode: "route" }>[] = [];
    for (const unit of game.units) if (selected.has(unit.id) && unit.order.mode === "route") {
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
  function minimap(game: WorldGame | null, view: View, enemies: ReadonlySet<string>) {
    if (!mini) return;
    let hash = 0;
    if (game) for (const unit of game.units) hash = Math.imul(hash ^ unit.id ^ Math.round(unit.x * 2) ^ (Math.round(unit.y * 2) << 10), 16777619);
    const key = `${baseKey}:${game?.id ?? "setup"}:${game?.revision ?? -1}:${hash}:${view.x.toFixed(1)}:${view.y.toFixed(1)}:${view.scale.toFixed(3)}:${view.width}:${view.height}`;
    if (miniKey === key) return;
    miniKey = key;
    const map = mini.getContext("2d", { alpha: false })!;
    map.setTransform(mini.width / WORLD_WIDTH, 0, 0, mini.height / WORLD_HEIGHT, 0, 0);
    map.drawImage(base, 0, 0, WORLD_WIDTH, WORLD_HEIGHT);
    if (game) {
      map.drawImage(overlay, 0, 0, WORLD_WIDTH, WORLD_HEIGHT);
      for (const unit of game.units) if (unit.country === viewerFor(game) || enemies.has(unit.country)) {
        map.fillStyle = unitColor(unit.country, viewerFor(game), enemies); map.fillRect(unit.x - 1.6, unit.y - 1.6, 3.2, 3.2);
      }
    }
    map.strokeStyle = "#fff2bf"; map.lineWidth = WORLD_WIDTH / mini.width;
    map.strokeRect(-view.x / view.scale, -view.y / view.scale, view.width / view.scale, view.height / view.scale);
  }
  function paintMap(game: WorldGame | null, view: View, countryId: string | null, armyLabels: readonly WorldArmyTotalLabel[] = []) {
    const enemies = enemiesFor(game), bounds = boundsOf(view);
    updateBase(game, enemies); if (game) updateTerritory(game, enemies);
    updateViewports(game, view, bounds, countryId, enemies, armyLabels);
    ctx.setTransform(canvas.width / Math.max(1, view.width), 0, 0, canvas.height / Math.max(1, view.height), 0, 0);
    ctx.globalAlpha = 1; ctx.imageSmoothingEnabled = true;
    ctx.drawImage(backdrop, 0, 0, backdrop.width, backdrop.height, 0, 0, view.width, view.height);
    ctx.save(); ctx.translate(view.x, view.y); ctx.scale(view.scale, view.scale);
    if (game) { ctx.imageSmoothingEnabled = false; drawRaster(ctx, overlay, bounds); ctx.imageSmoothingEnabled = true; }
    drawViewport(decoration, view);
    if (game) {
      ctx.strokeStyle = "#ffb89b"; ctx.lineWidth = Math.max(.12, 2 / view.scale);
      if (frontier) ctx.stroke(frontier); else { ctx.beginPath(); for (const line of fallbackFront) pathLine(ctx, line); ctx.stroke(); }
      drawCaptureProgress(game, view, bounds);
    }
    drawViewport(labels, view);
    return { enemies, bounds };
  }
  return {
    paint(game: WorldGame, view: View, selected: ReadonlySet<number>, countryId: string | null, box: Box | null,
      preview: readonly Point[], flashes: readonly WorldFlash[]) {
      if (disposed) return;
      const armyLabels = worldArmyTotalLabels(game, view, viewerFor(game)!, countryId, armyAnchors);
      const { enemies, bounds } = paintMap(game, view, countryId, armyLabels);
      let painted = 0;
      for (const plan of plansFor(game, selected)) if (overlaps(plan.bounds, bounds)) { drawPlan(ctx, plan, view.scale, false); if (++painted >= 8) break; }
      for (let layer = 0; layer < 2; layer++) for (const unit of game.units) {
        if ((unit.kind === "aircraft") !== Boolean(layer) || !inside(unit, bounds, 2)) continue;
        drawUnit(ctx, unit, unitColor(unit.country, viewerFor(game), enemies), view.scale, selected.has(unit.id));
      }
      for (const flash of flashes) {
        if (flash.expires <= game.elapsed || !inside(flash.from, bounds, 2) && !inside(flash.to, bounds, 2)) continue;
        const support = flash.kind === "artillery" || flash.kind === "aircraft", duration = support ? .8 : .18;
        const remaining = Math.min(1, (flash.expires - game.elapsed) / duration);
        ctx.globalAlpha = remaining; ctx.strokeStyle = support ? "#ffd27a" : unitColor(flash.country, viewerFor(game), enemies); ctx.lineWidth = (support ? 2 : 1.3) / view.scale;
        ctx.beginPath(); ctx.moveTo(flash.from.x, flash.from.y);
        if (support) ctx.quadraticCurveTo((flash.from.x + flash.to.x) / 2, (flash.from.y + flash.to.y) / 2 - 1, flash.to.x, flash.to.y);
        else ctx.lineTo(flash.to.x, flash.to.y);
        ctx.stroke(); circle(ctx, flash.to, (support ? 4 + (1 - remaining) * 7 : 2) / view.scale); ctx.stroke();
      }
      ctx.globalAlpha = 1;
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
        if (previewPlan) drawPlan(ctx, previewPlan, view.scale, true);
      }
      ctx.restore();
      if (box) { ctx.fillStyle = "#c9eaff20"; ctx.strokeStyle = "#e4f5ff"; ctx.lineWidth = 1;
        ctx.fillRect(box.from.x, box.from.y, box.to.x - box.from.x, box.to.y - box.from.y); ctx.strokeRect(box.from.x, box.from.y, box.to.x - box.from.x, box.to.y - box.from.y); }
      minimap(game, view, enemies);
    },
    paintSelection(view: View, countryId: string | null) {
      if (disposed) return;
      const { enemies } = paintMap(null, view, countryId); ctx.restore(); minimap(null, view, enemies);
    },
    dispose() {
      disposed = true; base.width = base.height = overlay.width = overlay.height = 1;
      backdrop.width = backdrop.height = decoration.width = decoration.height = labels.width = labels.height = 1;
      labelCityIds.length = labelCityOwners.length = 0;
      cachedPlans = []; fallbackFront = []; frontier = null; previewPlan = null; previewPoints = null;
    },
  };
}
