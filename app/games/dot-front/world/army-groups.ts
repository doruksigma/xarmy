import type { Point } from "../config";
import { CELL, COLS, ROWS, WORLD_HEIGHT, WORLD_WIDTH, cellPoint, countryIndexById, ownerAt, worldCell } from "./geography";
import type { WorldArmyGroup, WorldGame, WorldGroupOrder, WorldUnit } from "./types";

export const MAX_ARMY_GROUPS_PER_COUNTRY = 12;
export const MAX_WORLD_ARMY_GROUPS = 24;
export const MAX_GROUP_LINE_POINTS = 32;
export const GROUP_UPDATE_INTERVAL = 3;
export const GROUP_REPLAN_DISTANCE = 1;
export const GROUP_PATH_BUDGET = 4;
export const ARMY_GROUP_COLORS = ["#60a5fa", "#f59e0b", "#a78bfa", "#34d399", "#f472b6", "#22d3ee"] as const;
const orders: readonly WorldGroupOrder[] = ["defend", "advance", "hold", "retreat", "reserve"];
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const point = (value: Point) => value && Number.isFinite(value.x) && Number.isFinite(value.y) &&
  value.x >= 0 && value.y >= 0 && value.x < WORLD_WIDTH && value.y < WORLD_HEIGHT;
const nameValue = (name: string) => typeof name === "string" && name.trim().length > 0 && name.trim().length <= 32 && !/[\u0000-\u001f\u007f]/.test(name);
const colorValue = (color: string) => typeof color === "string" && /^#[\da-f]{6}$/i.test(color);
const activeCountry = (game: WorldGame, country: string) => !game.result && countryIndexById.has(country) &&
  Boolean(game.countries[country]) && !game.countries[country].capitulated;

export type ArmyGroupHooks = {
  move: (unit: WorldUnit, point: Point) => boolean;
  allowed: (country: string) => Set<number>;
  visible: (country: string, unit: WorldUnit) => boolean;
  supplied: (unit: WorldUnit) => boolean;
};

function selected(game: WorldGame, country: string, ids: readonly number[]): WorldUnit[] | null {
  if (!Array.isArray(ids) || !ids.length || ids.length > 600 || ids.some(id => !Number.isSafeInteger(id) || id <= 0) || new Set(ids).size !== ids.length) return null;
  const byId = new Map(game.units.filter(unit => unit.hp > 0).map(unit => [unit.id, unit]));
  const members: WorldUnit[] = [];
  for (const id of ids) {
    const unit = byId.get(id);
    if (!unit || unit.country !== country) return null;
    members.push(unit);
  }
  return members;
}

/** Membership survives manual suspension so neither group nor ordinary AI can
 * overwrite a soldier's explicit order. Callers can inspect groupPaused too. */
export function groupForUnit(game: WorldGame, id: number): WorldArmyGroup | undefined {
  return game.groups?.find(group => group.ids.includes(id));
}

function removeMembership(game: WorldGame, ids: readonly number[], keep?: number) {
  const reassigned = new Set(ids);
  for (const group of game.groups ?? []) if (group.id !== keep) group.ids = group.ids.filter(id => !reassigned.has(id));
  game.groups = (game.groups ?? []).filter(group => group.ids.length > 0);
}

function stop(unit: WorldUnit, order: WorldGroupOrder, now: number) {
  unit.order = { mode: "hold" }; unit.path = []; unit.waypoint = 0; unit.replan = 0;
  unit.stance = order === "advance" ? "attack" : order === "hold" ? "manual" : "defend";
  if (order !== "hold") unit.entrenching = false;
  unit.nextOrder = now;
}

export function createArmyGroup(game: WorldGame, country: string, ids: readonly number[], name: string, color: string): number | null {
  if (!activeCountry(game, country) || !nameValue(name) || !colorValue(color)) return null;
  const members = selected(game, country, ids);
  if (!members) return null;
  const reassigned = new Set(ids);
  const survivors = (game.groups ?? []).filter(group => group.ids.some(id => !reassigned.has(id)));
  if (survivors.length >= MAX_WORLD_ARMY_GROUPS || survivors.filter(group => group.country === country).length >= MAX_ARMY_GROUPS_PER_COUNTRY) return null;
  const id = Math.max(game.nextGroupId ?? 1, 1, ...(game.groups ?? []).map(group => group.id + 1));
  if (!Number.isSafeInteger(id) || id >= Number.MAX_SAFE_INTEGER) return null;
  removeMembership(game, ids);
  game.groups ??= [];
  game.groups.push({ id, country, name: name.trim(), color: color.toLowerCase(), ids: [...ids], order: "defend", line: [], nextUpdate: game.elapsed });
  game.nextGroupId = id + 1;
  for (const unit of members) { unit.groupPaused = false; stop(unit, "defend", game.elapsed); }
  return id;
}

export function editArmyGroup(game: WorldGame, country: string, id: number, changes: { name?: string; color?: string; ids?: readonly number[] }): boolean {
  const group = game.groups?.find(item => item.id === id && item.country === country);
  if (!group || !activeCountry(game, country) || !changes || typeof changes !== "object") return false;
  if (changes.name !== undefined && !nameValue(changes.name) || changes.color !== undefined && !colorValue(changes.color)) return false;
  const members = changes.ids === undefined ? null : selected(game, country, changes.ids);
  if (changes.ids !== undefined && !members) return false;
  if (changes.name !== undefined) group.name = changes.name.trim();
  if (changes.color !== undefined) group.color = changes.color.toLowerCase();
  if (changes.ids !== undefined && members) {
    const previous = new Set(group.ids);
    const removed = group.ids.filter(unitId => !changes.ids!.includes(unitId));
    removeMembership(game, changes.ids, id);
    group.ids = [...changes.ids];
    for (const unit of members) if (!previous.has(unit.id)) { unit.groupPaused = false; stop(unit, group.order, game.elapsed); }
    for (const unit of game.units) if (removed.includes(unit.id)) unit.groupPaused = false;
    group.nextUpdate = game.elapsed;
  }
  return true;
}

export function deleteArmyGroup(game: WorldGame, country: string, id: number): boolean {
  const group = game.groups?.find(item => item.id === id && item.country === country);
  if (!group || !activeCountry(game, country)) return false;
  game.groups = game.groups!.filter(item => item.id !== id);
  for (const unit of game.units) if (group.ids.includes(unit.id)) unit.groupPaused = false;
  return true;
}

export function orderArmyGroup(game: WorldGame, country: string, id: number, order: WorldGroupOrder, line?: readonly Point[]): boolean {
  const group = game.groups?.find(item => item.id === id && item.country === country);
  if (!group || !activeCountry(game, country) || !orders.includes(order) ||
    line !== undefined && (!Array.isArray(line) || line.length > MAX_GROUP_LINE_POINTS || !line.every(point))) return false;
  group.order = order;
  if (line !== undefined) group.line = line.map(at => ({ x: at.x, y: at.y }));
  group.nextUpdate = game.elapsed;
  for (const unit of game.units) if (unit.country === country && group.ids.includes(unit.id) && unit.hp > 0) {
    unit.groupPaused = false; stop(unit, order, game.elapsed);
  }
  return true;
}

export function pauseArmyGroupUnits(game: WorldGame, ids: readonly number[]): void {
  const selected = new Set(ids);
  for (const unit of game.units) if (selected.has(unit.id) && groupForUnit(game, unit.id)) unit.groupPaused = true;
}

function cleanup(game: WorldGame) {
  if (!game.groups?.length) return;
  const living = new Map(game.units.filter(unit => unit.hp > 0).map(unit => [unit.id, unit]));
  const assigned = new Set<number>();
  for (const group of game.groups) {
    group.ids = group.ids.filter(id => {
      if (assigned.has(id) || living.get(id)?.country !== group.country || game.countries[group.country]?.capitulated) return false;
      assigned.add(id); return true;
    });
  }
  game.groups = game.groups.filter(group => group.ids.length > 0);
}

function enemies(game: WorldGame, country: string): Set<string> {
  const foes = new Set<string>();
  for (const war of game.wars) {
    const enemy = war.a === country ? war.b : war.b === country ? war.a : null;
    if (!enemy || game.countries[enemy]?.capitulated) continue;
    const ceasefire = game.treaties?.some(treaty => treaty.kind === "ceasefire" &&
      (treaty.until === undefined || treaty.until > game.elapsed) &&
      (treaty.a === country && treaty.b === enemy || treaty.b === country && treaty.a === enemy));
    if (!ceasefire) foes.add(enemy);
  }
  return foes;
}

function average(points: readonly Point[]): Point {
  return { x: points.reduce((sum, at) => sum + at.x, 0) / Math.max(1, points.length),
    y: points.reduce((sum, at) => sum + at.y, 0) / Math.max(1, points.length) };
}

function direction(from: Point, to?: Point): Point {
  const length = to ? distance(from, to) : 0;
  return length > 1e-8 ? { x: (to!.x - from.x) / length, y: (to!.y - from.y) / length } : { x: 1, y: 0 };
}

/** Like a stable distance sort's first element, including input-order ties,
 * without recomputing the same distance in every sort comparison. */
function nearestPoint(points: readonly Point[], from: Point): Point | undefined {
  let nearest: Point | undefined, nearestDistance = Infinity;
  for (const at of points) {
    const current = distance(at, from);
    if (current < nearestDistance) { nearest = at; nearestDistance = current; }
  }
  return nearest;
}

/** A small neighborhood search around the group's troops and relevant city.
 * The 712,800-cell atlas is never scanned once per group or per country. */
function borderPoints(game: WorldGame, country: string, members: readonly WorldUnit[], target?: Point): Point[] {
  const own = countryIndexById.get(country)!;
  const anchors: Point[] = Array.from({ length: Math.min(4, members.length) }, (_, index) => members[Math.floor(index * members.length / Math.min(4, members.length))]);
  const home = nearestPoint(game.cities.filter(city => city.owner === country), target ?? members[0]);
  if (home) anchors.push(home);
  const found = new Set<number>();
  for (const anchor of anchors) {
    const col = Math.floor(anchor.x / CELL), row = Math.floor(anchor.y / CELL), radius = 16;
    for (let y = Math.max(0, row - radius); y <= Math.min(ROWS - 1, row + radius); y++) {
      for (let x = Math.max(0, col - radius); x <= Math.min(COLS - 1, col + radius); x++) {
        const cell = y * COLS + x;
        if (game.territory[cell] !== own) continue;
        const neighbors = [x > 0 ? cell - 1 : -1, x + 1 < COLS ? cell + 1 : -1, y > 0 ? cell - COLS : -1, y + 1 < ROWS ? cell + COLS : -1];
        if (neighbors.some(next => next >= 0 && game.territory[next] > 0 && game.territory[next] !== own)) found.add(cell);
      }
    }
  }
  const center = average(members);
  return [...found].map(cell => {
    const at = cellPoint(cell);
    return { at, score: distance(at, center) * .4 + (target ? distance(at, target) : 0) };
  }).sort((a, b) => a.score - b.score || a.at.y - b.at.y || a.at.x - b.at.x)
    .slice(0, 96).map(entry => entry.at);
}

function sampleLine(line: readonly Point[], count: number, facing: Point): Point[] {
  let length = 0;
  const lengths = line.slice(1).map((point, index) => { const segment = distance(line[index], point); length += segment; return segment; });
  if (length < .1) {
    const center = line[0], spacing = .8;
    return Array.from({ length: count }, (_, index) => ({ x: center.x - facing.y * (index - (count - 1) / 2) * spacing,
      y: center.y + facing.x * (index - (count - 1) / 2) * spacing }));
  }
  return Array.from({ length: count }, (_, index) => {
    let progress = count === 1 ? length / 2 : index * length / (count - 1);
    for (let segment = 0; segment < lengths.length; segment++) {
      if (progress > lengths[segment] && segment + 1 < lengths.length) { progress -= lengths[segment]; continue; }
      const fraction = lengths[segment] ? progress / lengths[segment] : 0;
      return { x: line[segment].x + (line[segment + 1].x - line[segment].x) * fraction,
        y: line[segment].y + (line[segment + 1].y - line[segment].y) * fraction };
    }
    return { ...line[line.length - 1] };
  });
}

type Geometry = { slots: Point[]; facing: Point; rear: Point; friends: Set<number>; access: Set<number> };
function geometry(game: WorldGame, group: WorldArmyGroup, members: readonly WorldUnit[], hooks: ArmyGroupHooks): Geometry {
  const center = average(members), foes = enemies(game, group.country);
  const visible = game.units.filter(unit => unit.hp > 0 && foes.has(unit.country) && hooks.visible(group.country, unit));
  const targets = visible.length ? visible : game.cities.filter(city => foes.has(city.owner));
  const target = nearestPoint(targets, center);
  const facing = direction(center, target), access = new Set(hooks.allowed(group.country));
  const foeOwners = new Set([...foes].map(country => countryIndexById.get(country)!));
  const friends = new Set([...access].filter(owner => !foeOwners.has(owner)));
  const safeCities = game.cities.filter(city => city.owner === group.country).map(city => ({
    city, distance: distance(city, center),
    danger: visible.reduce((sum, foe) => sum + Math.max(0, 10 - distance(city, foe)) * 8, 0),
  })).sort((a, b) =>
    // Preserve the original arithmetic order and ID tie-break, while scoring
    // each city/enemy pair once rather than twice per sort comparison.
    a.distance + a.danger - b.distance - b.danger || a.city.id.localeCompare(b.city.id));
  const rear = safeCities[0]?.city ?? { x: center.x - facing.x * 6, y: center.y - facing.y * 6 };
  let slots: Point[];
  if (group.order === "retreat" || group.order === "reserve") {
    const columns = Math.ceil(Math.sqrt(members.length));
    slots = members.map((_, index) => ({ x: rear.x + (index % columns - (columns - 1) / 2) * .8,
      y: rear.y + (Math.floor(index / columns) - (Math.ceil(members.length / columns) - 1) / 2) * .8 }));
  } else if (group.line.length) slots = sampleLine(group.line, members.length, facing);
  else {
    const border = borderPoints(game, group.country, members, target);
    border.sort((a, b) => (-a.x * facing.y + a.y * facing.x) - (-b.x * facing.y + b.y * facing.x) || a.x - b.x || a.y - b.y);
    slots = border.length ? members.map((_, index) => ({ ...border[Math.min(border.length - 1, Math.floor((index + .5) * border.length / members.length))] }))
      : sampleLine([center], members.length, facing);
  }
  return { slots, facing, rear, friends, access };
}

class Reservations {
  private cells = new Map<number, Set<number>>();
  private locations = new Map<number, number[]>();
  constructor(units: readonly WorldUnit[]) {
    for (const unit of units) if (unit.hp > 0) this.claim(unit.id, unit.order.mode === "move" ? unit.order.point : unit);
  }
  release(id: number) {
    for (const cell of this.locations.get(id) ?? []) { this.cells.get(cell)?.delete(id); if (!this.cells.get(cell)?.size) this.cells.delete(cell); }
    this.locations.delete(id);
  }
  free(point: Point) { return !this.cells.has(worldCell(point)); }
  claim(id: number, point: Point) {
    const cell = worldCell(point); if (cell < 0) return;
    if (!this.cells.has(cell)) this.cells.set(cell, new Set());
    this.cells.get(cell)!.add(id);
    const locations = this.locations.get(id) ?? []; locations.push(cell); this.locations.set(id, locations);
  }
}

function legalSlot(game: WorldGame, desired: Point, owners: ReadonlySet<number>, reserved: Reservations): Point | null {
  if (!Number.isFinite(desired.x) || !Number.isFinite(desired.y) || !owners.size) return null;
  const col = Math.max(0, Math.min(COLS - 1, Math.floor(desired.x / CELL)));
  const row = Math.max(0, Math.min(ROWS - 1, Math.floor(desired.y / CELL)));
  for (let ring = 0; ring <= 12; ring++) {
    let best: Point | null = null, bestDistance = Infinity;
    for (let y = -ring; y <= ring; y++) for (let x = -ring; x <= ring; x++) {
      if (Math.max(Math.abs(x), Math.abs(y)) !== ring) continue;
      const cx = col + x, cy = row + y;
      if (cx < 0 || cy < 0 || cx >= COLS || cy >= ROWS) continue;
      const cell = cy * COLS + cx;
      if (!owners.has(game.territory[cell]) || !game.territory[cell]) continue;
      const at = cellPoint(cell), d = distance(at, desired);
      if (reserved.free(at) && d < bestDistance) { best = at; bestDistance = d; }
    }
    if (best) return best;
  }
  return null;
}

// A second caller in the same simulation step shares the budget. Geometry and
// work queues are otherwise derived entirely from saved game/unit deadlines.
const budgets = new WeakMap<WorldGame, { elapsed: number; used: number }>();

export function updateArmyGroups(game: WorldGame, hooks: ArmyGroupHooks): void {
  cleanup(game);
  if (game.result || !game.groups?.length) return;
  let budget = budgets.get(game);
  if (!budget || budget.elapsed !== game.elapsed) { budget = { elapsed: game.elapsed, used: 0 }; budgets.set(game, budget); }
  const units = new Map(game.units.filter(unit => unit.hp > 0).map(unit => [unit.id, unit]));
  const reserved = new Reservations(game.units);
  const due = game.groups.filter(group => group.nextUpdate <= game.elapsed + 1e-8).sort((a, b) => a.nextUpdate - b.nextUpdate || a.id - b.id);
  for (const group of due) {
    const members = group.ids.map(id => units.get(id)).filter((unit): unit is WorldUnit => Boolean(unit) && !unit!.groupPaused)
      .sort((a, b) => a.id - b.id);
    if (!members.length) { group.nextUpdate = game.elapsed + GROUP_UPDATE_INTERVAL; continue; }
    if (group.order === "hold") {
      for (const unit of members) stop(unit, "hold", game.elapsed + GROUP_UPDATE_INTERVAL);
      group.nextUpdate = game.elapsed + GROUP_UPDATE_INTERVAL; continue;
    }
    const ready = members.filter(unit => unit.nextOrder <= game.elapsed + 1e-8).sort((a, b) => a.nextOrder - b.nextOrder || a.id - b.id);
    if (!ready.length) { group.nextUpdate = Math.min(...members.map(unit => unit.nextOrder)); continue; }
    if (budget.used >= GROUP_PATH_BUDGET) continue;
    const layout = geometry(game, group, members, hooks);
    for (const unit of ready) {
      if (budget.used >= GROUP_PATH_BUDGET) break;
      const index = members.indexOf(unit), base = layout.slots[index];
      let desired = base, owners = group.order === "advance" ? layout.access : layout.friends;
      const supplied = hooks.supplied(unit);
      if (!supplied && group.order === "advance") { desired = layout.rear; owners = layout.friends; }
      else if (group.order === "advance") desired = { x: base.x + layout.facing.x * 2, y: base.y + layout.facing.y * 2 };
      const supportRear = unit.kind === "artillery" ? 3 : unit.kind === "aircraft" ? 1 : 0;
      if (supportRear && group.order !== "retreat" && group.order !== "reserve") desired = { x: desired.x - layout.facing.x * supportRear, y: desired.y - layout.facing.y * supportRear };
      reserved.release(unit.id);
      const goal = legalSlot(game, desired, owners, reserved);
      unit.nextOrder = game.elapsed + GROUP_UPDATE_INTERVAL;
      const previous = unit.order.mode === "move" ? unit.order.point : unit;
      unit.stance = group.order === "advance" && supplied ? "attack" : "defend";
      const previousLegal = owners.has(ownerAt(game.territory, previous));
      if (!goal || previousLegal && (distance(previous, goal) < GROUP_REPLAN_DISTANCE || distance(unit, goal) < GROUP_REPLAN_DISTANCE)) {
        if (!goal && !supplied && group.order === "advance") stop(unit, "hold", game.elapsed + GROUP_UPDATE_INTERVAL);
        reserved.claim(unit.id, previous); continue;
      }
      budget.used++;
      if (hooks.move(unit, goal)) reserved.claim(unit.id, goal);
      else reserved.claim(unit.id, previous);
    }
    const unfinished = members.some(unit => unit.nextOrder <= game.elapsed + 1e-8);
    group.nextUpdate = unfinished ? game.elapsed + .001 : Math.min(...members.map(unit => unit.nextOrder));
  }
}
