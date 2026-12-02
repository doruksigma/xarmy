import type { Point } from "../config";
import { CELL, COLS, ROWS, WORLD_HEIGHT, WORLD_WIDTH, cellPoint, countryIndexById, ownerAt, worldCell } from "./geography";
import { worldGroundConnections } from "./logistics";
import { worldFrontSections, WORLD_FRONT_SECTOR_SIZE } from "./fronts";
import type { WorldFrontPoint } from "./fronts";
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
  remainingPlans?: () => number;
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

function cleanup(game: WorldGame): Map<number, WorldUnit> | undefined {
  if (!game.groups?.length) return;
  const living = new Map<number, WorldUnit>();
  for (const unit of game.units) if (unit.hp > 0) living.set(unit.id, unit);
  const assigned = new Set<number>();
  for (const group of game.groups) {
    let kept = 0;
    for (const id of group.ids) {
      if (assigned.has(id) || living.get(id)?.country !== group.country || game.countries[group.country]?.capitulated) continue;
      assigned.add(id); group.ids[kept++] = id;
    }
    group.ids.length = kept;
  }
  if (game.groups.some(group => !group.ids.length)) game.groups = game.groups.filter(group => group.ids.length > 0);
  return living;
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

type CountryGeometry = {
  targets: readonly Point[]; visible: WorldUnit[]; ownCities: WorldGame["cities"];
  friends: Set<number>; foes: Set<number>; access: Set<number>; danger: Map<string, number>;
  automatic?: Map<number, FrontSlot>;
};
function countryGeometry(game: WorldGame, country: string, hooks: ArmyGroupHooks): CountryGeometry {
  const foes = enemies(game, country);
  const visible = game.units.filter(unit => unit.hp > 0 && foes.has(unit.country) && hooks.visible(country, unit));
  const targets = visible.length ? visible : game.cities.filter(city => foes.has(city.owner));
  const access = new Set(hooks.allowed(country));
  const foeOwners = new Set([...foes].map(country => countryIndexById.get(country)!));
  const friends = new Set([...access].filter(owner => !foeOwners.has(owner)));
  return { targets, visible, ownCities: game.cities.filter(city => city.owner === country), friends, foes: foeOwners, access, danger: new Map() };
}

type FrontSlot = { point: Point; facing: Point };
type Sector = { id: string; component: number; points: WorldFrontPoint[]; anchor: Point; normal: Point; members: WorldUnit[]; groups: number };

/** Allocate all automatic groups together, including groups whose saved
 * deadline is not due yet. Stable group/member order and current public border
 * geometry make a restored campaign choose the same sectors without save-only
 * cache state. Explicit lines, reserves and manually suspended soldiers do not
 * enter this allocation. */
function automaticFrontSlots(game: WorldGame, countryId: string, country: CountryGeometry): Map<number, FrontSlot> {
  if (country.automatic) return country.automatic;
  const slots = country.automatic = new Map<number, FrontSlot>();
  const fronts = worldFrontSections(game);
  if (!fronts.length) return slots;
  const connections = worldGroundConnections(game, country.access), sectors: Sector[] = [];
  for (const front of fronts) {
    const a = countryIndexById.get(front.a)!, b = countryIndexById.get(front.b)!;
    const side = country.friends.has(a) && country.foes.has(b) ? front.pointsA
      : country.friends.has(b) && country.foes.has(a) ? front.pointsB : undefined;
    if (!side) continue;
    const partitions = new Map<number, WorldFrontPoint[]>();
    for (const point of side) {
      const component = connections.componentAt(point); if (!component) continue;
      let points = partitions.get(component); if (!points) partitions.set(component, points = []);
      points.push(point);
    }
    for (const [component, points] of partitions) {
      const sign = side === front.pointsA ? 1 : -1, normal = { x: front.normalA.x * sign, y: front.normalA.y * sign };
      points.sort((a, b) => (-a.x * normal.y + a.y * normal.x) - (-b.x * normal.y + b.y * normal.x) || a.cell - b.cell);
      sectors.push({ id: `${front.id}:${component}`, component, points, anchor: average(points), normal, members: [], groups: 0 });
    }
  }
  const units = new Map(game.units.filter(unit => unit.hp > 0 && unit.country === countryId && !unit.groupPaused).map(unit => [unit.id, unit]));
  const groups = (game.groups ?? []).filter(group => group.country === countryId && !group.line.length &&
    (group.order === "defend" || group.order === "advance")).sort((a, b) => a.id - b.id);
  for (const group of groups) {
    const members = group.ids.map(id => units.get(id)).filter((unit): unit is WorldUnit => Boolean(unit)).sort((a, b) => a.id - b.id);
    const cohorts = new Map<number, WorldUnit[]>();
    for (const unit of members) {
      let component = connections.componentAt(unit);
      // Air groups may currently be over water. They can fly to the nearest
      // eligible friendly front; ground formations never cross sea or neutral
      // barriers merely because another front is geographically closer.
      if (!component && unit.kind === "aircraft") {
        let nearest: Sector | undefined, best = Infinity;
        for (const sector of sectors) { const d = distance(unit, sector.anchor); if (d < best) { nearest = sector; best = d; } }
        component = nearest?.component ?? 0;
      }
      if (!component) continue;
      let cohort = cohorts.get(component); if (!cohort) cohorts.set(component, cohort = []);
      cohort.push(unit);
    }
    for (const [component, cohort] of cohorts) {
      const center = average(cohort), selected: Sector[] = [];
      const available = sectors.filter(sector => sector.component === component).map(sector => ({ sector,
        score: distance(center, sector.anchor) + sector.members.length * 1.5 + sector.groups * WORLD_FRONT_SECTOR_SIZE,
      })).sort((a, b) => a.score - b.score || a.sector.id.localeCompare(b.sector.id)).map(entry => entry.sector);
      let cursor = 0, section = 0;
      while (cursor < cohort.length && section < available.length) {
        const sector = available[section++], count = Math.min(cohort.length - cursor, Math.max(1, Math.floor(sector.points.length / 2)));
        sector.members.push(...cohort.slice(cursor, cursor + count)); sector.groups++; selected.push(sector); cursor += count;
      }
      // Very short fronts may have more soldiers than distinct border cells.
      // The existing bounded reservation search distributes the extra ranks
      // on nearby allowed land instead of stacking their final destinations.
      while (cursor < cohort.length && selected.length) {
        for (const sector of selected) { if (cursor >= cohort.length) break; sector.members.push(cohort[cursor++]); }
      }
    }
  }
  for (const sector of sectors) sector.members.forEach((unit, index) => {
    const point = sector.points[Math.min(sector.points.length - 1, Math.floor((index + .5) * sector.points.length / sector.members.length))];
    slots.set(unit.id, { point: { x: point.x, y: point.y }, facing: point.nx || point.ny ? { x: point.nx, y: point.ny } : sector.normal });
  });
  return slots;
}

type Geometry = { slots: Point[]; facing: Point; directions?: Point[]; readonly rear: Point; friends: Set<number>; access: Set<number> };
function geometry(game: WorldGame, group: WorldArmyGroup, members: readonly WorldUnit[], country: CountryGeometry): Geometry {
  const center = average(members), target = nearestPoint(country.targets, center), facing = direction(center, target);
  let rear: Point | undefined;
  const rearPoint = () => {
    if (rear) return rear;
    // Defenders and supplied advances never use a rear destination. Evaluate
    // it only on demand, and share city threat values between same-country
    // groups in this one update; nothing survives movement or a fog change.
    const safeCities = country.ownCities.map(city => {
      let danger = country.danger.get(city.id);
      if (danger === undefined) {
        danger = country.visible.reduce((sum, foe) => sum + Math.max(0, 10 - distance(city, foe)) * 8, 0);
        country.danger.set(city.id, danger);
      }
      return { city, distance: distance(city, center), danger };
    }).sort((a, b) =>
      // Keep the original arithmetic order and lexical tie-break exactly.
      a.distance + a.danger - b.distance - b.danger || a.city.id.localeCompare(b.city.id));
    return rear = safeCities[0]?.city ?? { x: center.x - facing.x * 6, y: center.y - facing.y * 6 };
  };
  let slots: Point[], directions: Point[] | undefined;
  if (group.order === "retreat" || group.order === "reserve") {
    const rear = rearPoint();
    const columns = Math.ceil(Math.sqrt(members.length));
    slots = members.map((_, index) => ({ x: rear.x + (index % columns - (columns - 1) / 2) * .8,
      y: rear.y + (Math.floor(index / columns) - (Math.ceil(members.length / columns) - 1) / 2) * .8 }));
  } else if (group.line.length) slots = sampleLine(group.line, members.length, facing);
  else {
    const assigned = automaticFrontSlots(game, group.country, country), fallback = sampleLine([center], members.length, facing);
    slots = members.map((unit, index) => assigned.get(unit.id)?.point ?? fallback[index]);
    directions = members.map(unit => assigned.get(unit.id)?.facing ?? facing);
  }
  return { slots, facing, directions, get rear() { return rearPoint(); }, friends: country.friends, access: country.access };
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
  const units = cleanup(game);
  if (game.result || !game.groups?.length) return;
  const due = game.groups.filter(group => group.nextUpdate <= game.elapsed + 1e-8).sort((a, b) => a.nextUpdate - b.nextUpdate || a.id - b.id);
  if (!due.length) return;
  let budget = budgets.get(game);
  if (!budget || budget.elapsed !== game.elapsed) { budget = { elapsed: game.elapsed, used: 0 }; budgets.set(game, budget); }
  const reservations = new Map<string, Reservations>();
  const countries = new Map<string, CountryGeometry>();
  for (const group of due) {
    const members = group.ids.map(id => units!.get(id)).filter((unit): unit is WorldUnit => Boolean(unit) && !unit!.groupPaused)
      .sort((a, b) => a.id - b.id);
    if (!members.length) { group.nextUpdate = game.elapsed + GROUP_UPDATE_INTERVAL; continue; }
    if (group.order === "hold") {
      for (const unit of members) stop(unit, "hold", game.elapsed + GROUP_UPDATE_INTERVAL);
      group.nextUpdate = game.elapsed + GROUP_UPDATE_INTERVAL; continue;
    }
    const ready = members.map((_, index) => index).filter(index => members[index].nextOrder <= game.elapsed + 1e-8)
      .sort((a, b) => members[a].nextOrder - members[b].nextOrder || members[a].id - members[b].id);
    if (!ready.length) { group.nextUpdate = Math.min(...members.map(unit => unit.nextOrder)); continue; }
    if (budget.used >= GROUP_PATH_BUDGET || (hooks.remainingPlans?.() ?? Infinity) <= 0) continue;
    let country = countries.get(group.country);
    if (!country) { country = countryGeometry(game, group.country, hooks); countries.set(group.country, country); }
    const layout = geometry(game, group, members, country);
    let reserved = reservations.get(group.country);
    if (!reserved) {
      // Separate our own destinations without allowing an unseen foreign
      // soldier's position to influence orders through reservation avoidance.
      reserved = new Reservations(game.units.filter(unit => unit.country === group.country));
      reservations.set(group.country, reserved);
    }
    for (const index of ready) {
      if (budget.used >= GROUP_PATH_BUDGET || (hooks.remainingPlans?.() ?? Infinity) <= 0) break;
      const unit = members[index], base = layout.slots[index], facing = layout.directions?.[index] ?? layout.facing;
      let desired = base, owners = group.order === "advance" ? layout.access : layout.friends;
      const supplied = hooks.supplied(unit);
      if (!supplied && group.order === "advance") { desired = layout.rear; owners = layout.friends; }
      else if (group.order === "advance") desired = { x: base.x + facing.x * 2, y: base.y + facing.y * 2 };
      const supportRear = unit.kind === "artillery" ? 3 : unit.kind === "aircraft" ? 1 : 0;
      if (supportRear && group.order !== "retreat" && group.order !== "reserve") desired = { x: desired.x - facing.x * supportRear, y: desired.y - facing.y * supportRear };
      reserved.release(unit.id);
      const goal = legalSlot(game, desired, owners, reserved);
      unit.nextOrder = game.elapsed + GROUP_UPDATE_INTERVAL;
      const previous = unit.order.mode === "move" ? unit.order.point : unit;
      unit.stance = group.order === "advance" && supplied ? "attack" : "defend";
      const previousLegal = owners.has(ownerAt(game.territory, previous));
      const unchangedGoal = goal && previousLegal && distance(previous, goal) < GROUP_REPLAN_DISTANCE;
      const alreadyThere = goal && !unchangedGoal && owners.has(ownerAt(game.territory, unit)) && distance(unit, goal) < GROUP_REPLAN_DISTANCE;
      if (!goal || unchangedGoal || alreadyThere) {
        if (!goal && !supplied && group.order === "advance") {
          stop(unit, "hold", game.elapsed + GROUP_UPDATE_INTERVAL); reserved.claim(unit.id, unit);
        } else if (alreadyThere && !unchangedGoal) {
          // A moving border can reach a soldier before its old destination.
          // Holding that new slot must not retain an obsolete march away.
          stop(unit, group.order === "advance" && !supplied ? "defend" : group.order, game.elapsed + GROUP_UPDATE_INTERVAL);
          reserved.claim(unit.id, unit);
        } else reserved.claim(unit.id, previous);
        continue;
      }
      budget.used++;
      if (hooks.move(unit, goal)) reserved.claim(unit.id, goal);
      else reserved.claim(unit.id, previous);
    }
    const unfinished = members.some(unit => unit.nextOrder <= game.elapsed + 1e-8);
    group.nextUpdate = unfinished ? game.elapsed + .001 : Math.min(...members.map(unit => unit.nextOrder));
  }
}
