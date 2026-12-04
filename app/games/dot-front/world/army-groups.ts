import type { Point } from "../config";
import { CELL, COLS, ROWS, WORLD_HEIGHT, WORLD_WIDTH, cellPoint, countryIndexById, ownerAt, worldCell } from "./geography";
import { worldGroundConnections } from "./logistics";
import { isWorldTransporting } from "./transport-state";
import { worldFrontSections } from "./fronts";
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
  // A group remains assigned, but cannot replace a voyage with a land path.
  if (isWorldTransporting(unit)) { unit.groupPaused = true; return; }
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

export type FrontSlot = { point: Point; facing: Point };
type Sector = { id: string; component: number; enemy: number; points: WorldFrontPoint[]; anchor: Point; normal: Point; count: number };

/** Both ordinary Attack/Defend and automatic army groups share one national
 * layout. Cover each physically separate front before giving the longer fronts
 * extra ranks; filling the nearest sector first abandoned opposite borders. */
export function automaticWorldFrontSlots(game: WorldGame, countryId: string, allowedOwners: ReadonlySet<number>): Map<number, FrontSlot> {
  const slots = new Map<number, FrontSlot>(), foes = new Set([...enemies(game, countryId)].map(id => countryIndexById.get(id)!));
  const friends = new Set([...allowedOwners].filter(owner => !foes.has(owner)));
  const fronts = worldFrontSections(game);
  if (!fronts.length) return slots;
  const connections = worldGroundConnections(game, allowedOwners), sectors: Sector[] = [];
  for (const front of fronts) {
    const a = countryIndexById.get(front.a)!, b = countryIndexById.get(front.b)!;
    const side = friends.has(a) && foes.has(b) ? front.pointsA : friends.has(b) && foes.has(a) ? front.pointsB : undefined;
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
      sectors.push({ id: `${front.id}:${component}`, component, enemy: side === front.pointsA ? b : a,
        points, anchor: average(points), normal, count: 0 });
    }
  }
  if (!sectors.length) return slots;
  const memberships = new Map<number, WorldArmyGroup>();
  for (const group of game.groups ?? []) if (group.country === countryId) for (const id of group.ids) memberships.set(id, group);
  const human = (game.humanCountries ?? [game.player]).includes(countryId);
  const cohorts = new Map<number, WorldUnit[]>();
  for (const unit of game.units) {
    if (unit.hp <= 0 || unit.country !== countryId || isWorldTransporting(unit)) continue;
    const group = memberships.get(unit.id), managed = group && !unit.groupPaused;
    if (managed ? group.line.length || !["defend", "advance"].includes(group.order)
      : !human || unit.stance === "manual") continue;
    let component = connections.componentAt(unit);
    if (!component && unit.kind === "aircraft") {
      let nearest: Sector | undefined, best = Infinity;
      for (const sector of sectors) { const d = distance(unit, sector.anchor); if (d < best) { nearest = sector; best = d; } }
      component = nearest?.component ?? 0;
    }
    if (!component) continue;
    let cohort = cohorts.get(component); if (!cohort) cohorts.set(component, cohort = []);
    cohort.push(unit);
  }
  // Connect neighboring friendly border cells, preserving separate enemies and
  // reachable land components. This distinguishes east/west fronts even when
  // one enemy owns both, without consulting any hidden unit positions.
  const parent = sectors.map((_, index) => index);
  const root = (index: number): number => { while (parent[index] !== index) { parent[index] = parent[parent[index]]; index = parent[index]; } return index; };
  const boundaries = new Map<number, Map<number, number>>();
  sectors.forEach((sector, index) => {
    const boundary = sector.component * (countryIndexById.size + 1) + sector.enemy;
    let cells = boundaries.get(boundary);
    if (!cells) { cells = new Map(); boundaries.set(boundary, cells); }
    for (const point of sector.points) {
      const col = point.cell % COLS, row = Math.floor(point.cell / COLS);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (col + dx < 0 || col + dx >= COLS || row + dy < 0 || row + dy >= ROWS) continue;
        const other = cells.get(point.cell + dy * COLS + dx);
        if (other !== undefined) parent[root(index)] = root(other);
      }
      cells.set(point.cell, index);
    }
  });
  for (const [component, cohort] of cohorts) {
    cohort.sort((a, b) => a.id - b.id);
    const center = average(cohort), families = new Map<number, { sectors: Sector[]; size: number; count: number; anchor: Point }>();
    sectors.forEach((sector, index) => {
      if (sector.component !== component) return;
      const key = root(index);
      let family = families.get(key); if (!family) families.set(key, family = { sectors: [], size: 0, count: 0, anchor: sector.anchor });
      family.sectors.push(sector); family.size += sector.points.length;
    });
    const ranked = [...families.values()].map(family => ({ ...family, anchor: average(family.sectors.map(sector => sector.anchor)) }))
      .sort((a, b) => distance(center, a.anchor) - distance(center, b.anchor) || a.sectors[0].id.localeCompare(b.sectors[0].id));
    if (!ranked.length) continue;
    let remaining = cohort.length;
    for (const family of ranked) { if (!remaining) break; family.count++; remaining--; }
    while (remaining-- > 0) {
      let best = ranked[0];
      for (const family of ranked) if (family.size / (family.count + 1) > best.size / (best.count + 1)) best = family;
      best.count++;
    }
    const destinations: FrontSlot[] = [], occupied = new Set<number>();
    for (const family of ranked) {
      // Sparse formations still cover a long front from end to end. Choose the
      // next uncovered sector farthest from existing assignments, then allocate
      // extra ranks by section length once every section has representation.
      const chosen: Sector[] = [];
      for (let count = 0; count < family.count; count++) {
        let best: Sector | undefined, score = -Infinity;
        for (const sector of family.sectors) {
          const value = !chosen.length ? -distance(center, sector.anchor) : !sector.count
            ? 1e6 + Math.min(...chosen.map(other => distance(other.anchor, sector.anchor)))
            : sector.points.length / (sector.count + 1);
          if (value > score || value === score && sector.id < best!.id) { best = sector; score = value; }
        }
        best!.count++; if (!chosen.includes(best!)) chosen.push(best!);
      }
      for (const sector of family.sectors) for (let index = 0; index < sector.count; index++) {
        const point = sector.points[Math.min(sector.points.length - 1, Math.floor((index + .5) * sector.points.length / sector.count))];
        let facing = point.nx || point.ny ? { x: point.nx, y: point.ny } : sector.normal;
        if (!facing.x && !facing.y) {
          const neighbor = [{ x: 1, y: 0 }, { x: -1, y: 0 }, { x: 0, y: 1 }, { x: 0, y: -1 }]
            .find(at => foes.has(ownerAt(game.territory, { x: point.x + at.x * CELL, y: point.y + at.y * CELL })));
          facing = neighbor ?? { x: 1, y: 0 };
        }
        let position: Point = { x: point.x, y: point.y };
        if (occupied.has(worldCell(position))) {
          search: for (let rank = 1; rank <= 12; rank++) for (const lateral of [0, -.75, .75, -1.5, 1.5]) {
            const candidate = { x: point.x - facing.x * rank * .75 - facing.y * lateral,
              y: point.y - facing.y * rank * .75 + facing.x * lateral };
            const cell = worldCell(candidate);
            if (cell >= 0 && friends.has(game.territory[cell]) && !occupied.has(cell)) { position = cellPoint(cell); break search; }
          }
        }
        occupied.add(worldCell(position)); destinations.push({ point: position, facing });
      }
    }
    // Use an existing march destination as the assignment anchor: moving along
    // that route must not reshuffle the army every planning tick. The nearest
    // compatible slot keeps small front changes local and deterministic.
    const available = new Set(cohort), remainingSlots = new Set(destinations);
    const squared = (a: Point, b: Point) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
    // Reserve already-issued destinations first. Otherwise the next four-path
    // batch can steal a previous batch's slots and send its units back again.
    const retained: { unit: WorldUnit; destination: FrontSlot; distance: number }[] = [];
    for (const unit of cohort) {
      if (unit.order.mode !== "move") continue;
      const group = memberships.get(unit.id), advance = group && !unit.groupPaused ? group.order === "advance" : unit.stance === "attack";
      const offset = (advance ? 2 : -.75) - (unit.kind === "artillery" ? 3 : unit.kind === "aircraft" ? 1 : 0);
      let destination: FrontSlot | undefined, shortest = Infinity;
      for (const slot of destinations) {
        // Six hundred retained orders can inspect 360,000 slots. Keep exactly
        // the same arithmetic without allocating a temporary point each time.
        const dx = unit.order.point.x - (slot.point.x + slot.facing.x * offset);
        const dy = unit.order.point.y - (slot.point.y + slot.facing.y * offset);
        const d = dx ** 2 + dy ** 2;
        if (d < shortest) { shortest = d; destination = slot; }
      }
      if (destination && shortest < 1) retained.push({ unit, destination, distance: shortest });
    }
    retained.sort((a, b) => a.distance - b.distance || a.unit.id - b.unit.id);
    for (const entry of retained) if (remainingSlots.delete(entry.destination)) { slots.set(entry.unit.id, entry.destination); available.delete(entry.unit); }
    for (const destination of remainingSlots) {
      let nearest: WorldUnit | undefined, shortest = Infinity;
      for (const unit of available) {
        const at = unit.order.mode === "move" ? unit.order.point : unit, d = squared(at, destination.point);
        if (d < shortest || d === shortest && unit.id < nearest!.id) { nearest = unit; shortest = d; }
      }
      if (nearest) { slots.set(nearest.id, destination); available.delete(nearest); }
    }
  }
  return slots;
}

function automaticFrontSlots(game: WorldGame, countryId: string, country: CountryGeometry): Map<number, FrontSlot> {
  return country.automatic ??= automaticWorldFrontSlots(game, countryId, country.access);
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
    const members = group.ids.map(id => units!.get(id)).filter((unit): unit is WorldUnit => Boolean(unit) && !unit!.groupPaused && !isWorldTransporting(unit!))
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
      else if (group.order === "defend" && !group.line.length) desired = { x: base.x - facing.x * .75, y: base.y - facing.y * .75 };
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
