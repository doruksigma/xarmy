import { CELL, COLS, ROWS, cellPoint, cities, countries, countryIndexById, initialOwners, worldCell } from "./geography";
import type { WorldGame } from "./types";
import type { Point } from "../config";

const SIZE = COLS * ROWS;
const STRIDE = countries.length + 1;
const countryIds = ["", ...countries.map(country => country.id)];
const countryNames = ["", ...countries.map(country => country.name)];
// Shared synchronous scratch buffers avoid allocating a full world grid for
// each country, each component, or each simulation step.
const labels = new Uint32Array(SIZE);
const queue = new Uint32Array(SIZE);
const captures = new Uint16Array(SIZE);
let anchorOwners: Uint16Array | undefined;
const cityCells = new Map<string, number>();
const checks = new WeakMap<WorldGame, { territory: Uint16Array; revision: number; at: number }>();

function neighbor(cell: number, direction: number): number {
  if (direction === 0) return cell % COLS ? cell - 1 : -1;
  if (direction === 1) return cell % COLS + 1 < COLS ? cell + 1 : -1;
  if (direction === 2) return cell >= COLS ? cell - COLS : -1;
  return cell + COLS < SIZE ? cell + COLS : -1;
}

/** Coastal atlas labels can sit just offshore; only consider their local land. */
function localCell(point: Point, owners: ArrayLike<number>, desired?: number, radius = .75): number {
  const direct = worldCell(point);
  if (direct >= 0 && owners[direct] && (desired === undefined || owners[direct] === desired)) return direct;
  const col = Math.floor(point.x / CELL), row = Math.floor(point.y / CELL), reach = Math.ceil(radius / CELL) + 1;
  let best = -1, distance = radius * radius + 1e-9;
  for (let y = Math.max(0, row - reach); y <= Math.min(ROWS - 1, row + reach); y++) {
    for (let x = Math.max(0, col - reach); x <= Math.min(COLS - 1, col + reach); x++) {
      const cell = y * COLS + x;
      if (!owners[cell] || desired !== undefined && owners[cell] !== desired) continue;
      const dx = (x + .5) * CELL - point.x, dy = (y + .5) * CELL - point.y, squared = dx * dx + dy * dy;
      if (squared < distance || squared === distance && cell < best) { best = cell; distance = squared; }
    }
  }
  return best;
}

function initialAnchors(): Uint16Array {
  if (anchorOwners) return anchorOwners;
  const anchors = new Uint16Array(SIZE), priorities = new Map<number, number>();
  const capitals = new Set(countries.map(country => country.capital));
  for (const city of cities) {
    const owner = countryIndexById.get(city.controller)!;
    const cell = localCell(city, initialOwners, owner);
    if (cell < 0) continue;
    cityCells.set(city.id, cell);
    const priority = capitals.has(city.id) && city.country === city.controller ? 3 : city.port ? 2 : 1;
    priorities.set(cell, Math.max(priority, priorities.get(cell) ?? 0));
  }
  labels.fill(0);
  for (let start = 0; start < SIZE; start++) {
    const owner = initialOwners[start];
    if (!owner || labels[start]) continue;
    let head = 0, tail = 1, anchor = start, priority = priorities.get(start) ?? 0;
    queue[0] = start; labels[start] = 1;
    while (head < tail) {
      const cell = queue[head++], score = priorities.get(cell) ?? 0;
      if (score > priority || score === priority && cell < anchor) { anchor = cell; priority = score; }
      for (let direction = 0; direction < 4; direction++) {
        const next = neighbor(cell, direction);
        if (next < 0 || labels[next] || initialOwners[next] !== owner) continue;
        labels[next] = 1; queue[tail++] = next;
      }
    }
    // Every disconnected original component receives its own anchor, including
    // overseas colonies, East Prussia and one-cell atlas island markers.
    anchors[anchor] = owner;
  }
  anchorOwners = anchors;
  return anchors;
}

type Candidate = { owner: number; captor: number; cells: Uint32Array };

/** Initial disconnected homelands/colonies each keep their historical supply anchor. */
export const worldInitialSupplyAnchors = initialAnchors;

/** Resolve physical enclosures at most once per second after occupation changes.
 * Returns the number of transferred land cells, never annexes neutral countries,
 * and leaves original disconnected territories supplied by their own anchors. */
export function resolveWorldPockets(game: WorldGame): number {
  if (game.result || !game.wars.length || game.territory.length !== SIZE || !Number.isFinite(game.elapsed)) return 0;
  const previous = checks.get(game);
  if (previous && previous.territory === game.territory) {
    if (previous.revision === game.revision) return 0;
    if (game.elapsed >= previous.at && game.elapsed < previous.at + 1 - 1e-8) return 0;
  }
  // Remember the analyzed revision, not a new revision produced by this call.
  // A resulting supply reconnection may legitimately resolve another pocket on
  // the following second, without order-dependent same-frame chain reactions.
  checks.set(game, { territory: game.territory, revision: game.revision, at: game.elapsed });
  const anchors = initialAnchors(), atWar = new Uint8Array(STRIDE * STRIDE);
  for (const war of game.wars) {
    const a = countryIndexById.get(war.a), b = countryIndexById.get(war.b);
    if (!a || !b) continue;
    atWar[a * STRIDE + b] = atWar[b * STRIDE + a] = 1;
  }
  labels.fill(0); captures.fill(0);
  const supplied: boolean[] = [false], candidates: Candidate[] = [];
  let component = 0;
  for (let start = 0; start < SIZE; start++) {
    const owner = game.territory[start];
    if (!owner || labels[start]) continue;
    component++;
    let head = 0, tail = 1, anchored = false, changed = false, boundary = 0, mixedBoundary = false;
    queue[0] = start; labels[start] = component;
    while (head < tail) {
      const cell = queue[head++];
      if (anchors[cell] === owner) anchored = true;
      if (initialOwners[cell] !== owner) changed = true;
      for (let direction = 0; direction < 4; direction++) {
        const next = neighbor(cell, direction);
        if (next < 0) continue;
        const other = game.territory[next];
        if (other === owner) {
          if (!labels[next]) { labels[next] = component; queue[tail++] = next; }
        } else if (other) {
          if (!boundary) boundary = other;
          else if (boundary !== other) mixedBoundary = true;
          if (initialOwners[next] !== other) changed = true;
        }
      }
    }
    supplied[component] = anchored;
    if (!anchored && changed && boundary && !mixedBoundary && atWar[owner * STRIDE + boundary]) {
      candidates.push({ owner, captor: boundary, cells: queue.slice(0, tail) });
    }
  }
  let captured = 0;
  const approved = new Set<Candidate>();
  for (const candidate of candidates) {
    let grounded = false;
    for (const cell of candidate.cells) {
      for (let direction = 0; direction < 4; direction++) {
        const next = neighbor(cell, direction);
        if (next >= 0 && game.territory[next] === candidate.captor && supplied[labels[next]]) { grounded = true; break; }
      }
      if (grounded) break;
    }
    // An isolated attacker painted inside the pocket must not capture the real
    // surrounding side, or swap ownership with its outer pocket simultaneously.
    if (!grounded) continue;
    const code = candidate.captor * STRIDE + candidate.owner;
    for (const cell of candidate.cells) captures[cell] = code;
    approved.add(candidate);
    captured += candidate.cells.length;
  }
  if (!captured) return 0;
  for (const candidate of candidates) {
    if (approved.has(candidate)) continue;
    let interior = true, affected = false;
    for (const cell of candidate.cells) {
      for (let direction = 0; direction < 4; direction++) {
        const next = neighbor(cell, direction);
        if (next < 0 || !game.territory[next] || game.territory[next] === candidate.owner) continue;
        if (Math.floor(captures[next] / STRIDE) !== candidate.owner) { interior = false; break; }
        affected = true;
      }
      if (!interior) break;
    }
    if (interior && affected) {
      // Captor-painted islands inside the newly closed pocket keep their color,
      // but enemy ground troops and stale city ownership there are still inside
      // the enclosure. Aircraft and the capturing side remain unaffected.
      const code = candidate.owner * STRIDE + candidate.owner;
      for (const cell of candidate.cells) captures[cell] = code;
    }
  }
  for (const candidate of approved) {
    const winner = game.countries[countryIds[candidate.captor]];
    winner.successfulPockets = (winner.successfulPockets ?? 0) + 1;
    for (const cell of candidate.cells) game.territory[cell] = candidate.captor;
  }
  game.revision++;
  game.units = game.units.filter(unit => {
    if (unit.kind === "aircraft" || unit.hp <= 0) return true;
    const cell = worldCell(unit), code = cell < 0 ? 0 : captures[cell];
    if (!code) return true;
    const captor = Math.floor(code / STRIDE), owner = countryIndexById.get(unit.country)!;
    if (!atWar[owner * STRIDE + captor]) return true;
    unit.hp = 0; unit.pocketed = true;
    if (game.countries[unit.country]) game.countries[unit.country].losses++;
    return false;
  });
  for (const city of game.cities) {
    const owner = countryIndexById.get(city.owner)!;
    const anchor = cityCells.get(city.id) ?? localCell(city, game.territory);
    if (anchor < 0) continue;
    let captor = Math.floor(captures[anchor] / STRIDE);
    if (!captor) {
      // Occupying troops may already have painted the city center before the
      // surrounding enclosure closes. Associate nearby newly enclosed land,
      // and require its complete local city footprint to belong to that captor.
      const current = game.territory[anchor];
      if (!current || current === owner || !atWar[owner * STRIDE + current]) continue;
      const col = Math.floor(city.x / CELL), row = Math.floor(city.y / CELL);
      let affected = false, same = true;
      for (let y = Math.max(0, row - 3); y <= Math.min(ROWS - 1, row + 3); y++) {
        for (let x = Math.max(0, col - 3); x <= Math.min(COLS - 1, col + 3); x++) {
          const cell = y * COLS + x, point = cellPoint(cell), squared = (point.x - city.x) ** 2 + (point.y - city.y) ** 2;
          if (squared <= .75 ** 2 && game.territory[cell] && game.territory[cell] !== current) same = false;
          const code = captures[cell];
          if (squared <= 1.25 ** 2 && code % STRIDE === owner && Math.floor(code / STRIDE) === current) affected = true;
        }
      }
      if (same && affected) captor = current;
    }
    if (!captor || captor === owner || !atWar[owner * STRIDE + captor]) continue;
    delete city.recruit;
    city.owner = countryIds[captor]; city.capturing = null; city.progress = 0; city.production = 0;
    game.events.unshift({ id: game.nextEvent++, at: game.elapsed, kind: "capture",
      text: `${countryNames[captor]}, ${city.name} şehrini kuşatmayla ele geçirdi.` });
    game.events.length = Math.min(80, game.events.length);
  }
  return captured;
}
