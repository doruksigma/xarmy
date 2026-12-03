import type { Point } from "../config";
import { CELL, COLS, ROWS, countries, countryIndexById } from "./geography";
import type { WorldGame } from "./types";
import { ceasefireEndedWar } from "./treaties";

/** Long fronts are divided into sectors, so one distant army does not assign
 * every formation to the same nearest border point. */
export const WORLD_FRONT_SECTOR_SIZE = 8;
const SECTOR_CELLS = WORLD_FRONT_SECTOR_SIZE / CELL;
const SECTOR_COLS = Math.ceil(COLS / SECTOR_CELLS);
const SIZE = COLS * ROWS;

export type WorldFrontPoint = Point & { cell: number; nx: number; ny: number };
export type WorldFrontSection = {
  id: string; a: string; b: string; anchor: Point; normalA: Point;
  pointsA: readonly WorldFrontPoint[]; pointsB: readonly WorldFrontPoint[];
  edges: readonly { a: Point; b: Point }[];
};
type PoliticalEdge = { key: number; cell: number; next: number; owner: number; other: number; vertical: boolean };
type FrontIndex = {
  territory: Uint16Array; revision: number; edges: Map<number, PoliticalEdge>;
  sections: readonly WorldFrontSection[] | null; signature: string;
};
const indexes = new WeakMap<WorldGame, FrontIndex>();
const EMPTY: readonly WorldFrontSection[] = [];

function edgeAt(territory: Uint16Array, cell: number, vertical: boolean): PoliticalEdge | undefined {
  const owner = territory[cell];
  if (!owner || vertical && cell % COLS + 1 >= COLS || !vertical && cell + COLS >= SIZE) return;
  const next = cell + (vertical ? 1 : COLS), other = territory[next];
  if (!other || other === owner) return;
  return { key: cell * 2 + Number(!vertical), cell, next, owner, other, vertical };
}

function indexFor(game: WorldGame): FrontIndex {
  const previous = indexes.get(game);
  if (previous?.territory === game.territory && previous.revision === game.revision) return previous;
  const current: FrontIndex = { territory: game.territory, revision: game.revision, edges: new Map(), sections: null, signature: "" };
  // One initial (or unannounced-revision) pass for the entire world. Ordinary
  // occupation uses updateWorldFrontCells below, shared by groups and drawing.
  for (let cell = 0; cell < Math.min(SIZE, game.territory.length); cell++) {
    if (!game.territory[cell]) continue;
    const right = edgeAt(game.territory, cell, true), down = edgeAt(game.territory, cell, false);
    if (right) current.edges.set(right.key, right);
    if (down) current.edges.set(down.key, down);
  }
  indexes.set(game, current); return current;
}

/** Call after incrementing revision for physical occupation. No index is built
 * just to receive this hint. Replacements, pockets, capitulations and missed
 * revisions safely rebuild on the next query instead of retaining stale edges. */
export function updateWorldFrontCells(game: WorldGame, changedCells: Iterable<number>): void {
  updateWorldFrontCellsSince(game, changedCells, game.revision - 1);
}

/** A worker snapshot may batch several political revisions. Its delta must
 * include every final cell difference since baseRevision. Reuse a matching
 * edge index without rescanning the world; missed/replaced bases still rebuild.
 */
export function updateWorldFrontCellsSince(game: WorldGame, changedCells: Iterable<number>, baseRevision: number): void {
  const current = indexes.get(game);
  if (!current) return;
  if (current.territory !== game.territory || current.revision !== baseRevision || game.revision <= baseRevision) {
    if (current.territory !== game.territory || game.revision !== current.revision) indexes.delete(game);
    return;
  }
  const dirty = new Set<number>();
  for (const cell of changedCells) {
    if (!Number.isInteger(cell) || cell < 0 || cell >= SIZE) continue;
    dirty.add(cell);
    if (cell % COLS) dirty.add(cell - 1);
    if (cell % COLS + 1 < COLS) dirty.add(cell + 1);
    if (cell >= COLS) dirty.add(cell - COLS);
    if (cell + COLS < SIZE) dirty.add(cell + COLS);
  }
  let changed = false;
  for (const cell of dirty) for (const vertical of [true, false]) {
    const key = cell * 2 + Number(!vertical), previous = current.edges.get(key), next = edgeAt(game.territory, cell, vertical);
    if (previous?.owner === next?.owner && previous?.other === next?.other) continue;
    if (next) current.edges.set(key, next); else current.edges.delete(key);
    changed = true;
  }
  current.revision = game.revision;
  if (changed) current.sections = null;
}

function hostilePairs(game: WorldGame): Set<string> {
  const pairs = new Set<string>();
  for (const war of game.wars) {
    if (game.countries[war.a]?.capitulated || game.countries[war.b]?.capitulated) continue;
    if (ceasefireEndedWar(game, war)) continue;
    const a = countryIndexById.get(war.a), b = countryIndexById.get(war.b);
    if (a && b && a !== b) pairs.add(a < b ? `${a}:${b}` : `${b}:${a}`);
  }
  return pairs;
}

type SectionBuilder = { a: number; b: number; sector: number; edges: PoliticalEdge[] };
function buildSection(builder: SectionBuilder): WorldFrontSection {
  builder.edges.sort((a, b) => a.key - b.key);
  const sideA = new Map<number, WorldFrontPoint>(), sideB = new Map<number, WorldFrontPoint>();
  let x = 0, y = 0, nx = 0, ny = 0;
  const add = (side: Map<number, WorldFrontPoint>, cell: number, dx: number, dy: number) => {
    const existing = side.get(cell);
    if (existing) { existing.nx += dx; existing.ny += dy; }
    else side.set(cell, { cell, x: (cell % COLS + .5) * CELL, y: (Math.floor(cell / COLS) + .5) * CELL, nx: dx, ny: dy });
  };
  const edges = builder.edges.map(edge => {
    const col = edge.cell % COLS, row = Math.floor(edge.cell / COLS), sign = edge.owner === builder.a ? 1 : -1;
    const dx = edge.vertical ? sign : 0, dy = edge.vertical ? 0 : sign;
    add(sideA, edge.owner === builder.a ? edge.cell : edge.next, dx, dy);
    add(sideB, edge.owner === builder.a ? edge.next : edge.cell, -dx, -dy);
    nx += dx; ny += dy;
    const a = edge.vertical ? { x: (col + 1) * CELL, y: row * CELL } : { x: col * CELL, y: (row + 1) * CELL };
    const b = edge.vertical ? { x: a.x, y: a.y + CELL } : { x: a.x + CELL, y: a.y };
    x += (a.x + b.x) / 2; y += (a.y + b.y) / 2;
    return { a, b };
  });
  const normalize = (points: Map<number, WorldFrontPoint>) => [...points.values()].sort((a, b) => a.cell - b.cell).map(point => {
    const length = Math.hypot(point.nx, point.ny);
    if (length) { point.nx /= length; point.ny /= length; }
    return point;
  });
  const pointsA = normalize(sideA), pointsB = normalize(sideB), length = Math.hypot(nx, ny);
  return { id: `${builder.a}:${builder.b}:${builder.sector}`, a: countries[builder.a - 1].id, b: countries[builder.b - 1].id,
    anchor: { x: x / edges.length, y: y / edges.length }, normalA: length ? { x: nx / length, y: ny / length } : { x: pointsA[0].nx, y: pointsA[0].ny },
    pointsA, pointsB, edges };
}

/** Public political geometry only: no soldier positions, hidden or visible,
 * participate in discovery. Diplomacy refilters the maintained edge index. */
export function worldFrontSections(game: WorldGame): readonly WorldFrontSection[] {
  const pairs = hostilePairs(game);
  if (!pairs.size) return EMPTY;
  const signature = [...pairs].sort().join("|"), index = indexFor(game);
  if (index.sections && index.signature === signature) return index.sections;
  const builders = new Map<string, SectionBuilder>();
  for (const edge of index.edges.values()) {
    const a = Math.min(edge.owner, edge.other), b = Math.max(edge.owner, edge.other), pair = `${a}:${b}`;
    if (!pairs.has(pair)) continue;
    const col = edge.cell % COLS, row = Math.floor(edge.cell / COLS);
    const sector = Math.floor(row / SECTOR_CELLS) * SECTOR_COLS + Math.floor(col / SECTOR_CELLS);
    const key = `${pair}:${sector}`;
    let builder = builders.get(key);
    if (!builder) { builder = { a, b, sector, edges: [] }; builders.set(key, builder); }
    builder.edges.push(edge);
  }
  index.sections = [...builders.values()].sort((a, b) => a.a - b.a || a.b - b.b || a.sector - b.sector).map(buildSection);
  index.signature = signature;
  return index.sections;
}
