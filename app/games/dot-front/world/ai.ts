import type { Point } from "../config";
import { worldUnitStats } from "./combat";
import { isWorldEmbarked, isWorldTransporting } from "./transport-state";
import { CELL, WORLD_HEIGHT, WORLD_WIDTH, cellPoint, countries, countryIndexById, ownerAt, worldCell } from "./geography";
import { worldUnitVisible } from "./visibility";
import { automaticWorldFrontSlots } from "./army-groups";
import { createTacticalNearby, withinTacticalRange } from "./tactical-nearby";
import type { WorldCity, WorldDifficulty, WorldGame, WorldUnit } from "./types";

export type WorldAIContext = {
  move(unit: WorldUnit, point: Point): boolean;
  allowed(country: string): Set<number>;
  visible(country: string, unit: WorldUnit): boolean;
  supplied(unit: WorldUnit): boolean;
  managed(unit: WorldUnit): boolean;
  /** Shared with army-group planning; omitted by legacy callers. */
  remainingPlans?(): number;
};
const profiles = {
  easy: { slices: 40, period: 12, airPeriod: 5, reserve: .3, targets: 1, risk: 1.5 },
  normal: { slices: 30, period: 9, airPeriod: 3, reserve: .2, targets: 3, risk: 1.8 },
  hard: { slices: 20, period: 6, airPeriod: 2, reserve: .15, targets: 3, risk: 1.6 },
} satisfies Record<WorldDifficulty, object>;
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const ground = (unit: WorldUnit) => !isWorldEmbarked(unit) && (unit.kind === "light" || unit.kind === "heavy");
const healthy = (unit: WorldUnit) => Math.max(0, Math.min(1, unit.hp / worldUnitStats(unit.kind).hp));
const unitPower = (unit: WorldUnit) =>
  (isWorldEmbarked(unit) ? 0 : unit.kind === "artillery" ? 3 : unit.kind === "heavy" ? 2 : 1) *
  (.25 + .75 * healthy(unit)) * (.5 + .5 * (unit.morale ?? 100) / 100);
const power = (army: readonly WorldUnit[]) => army.reduce((sum, unit) => sum + unitPower(unit), 0);
const human = (game: WorldGame, country: string) => (game.humanCountries ?? [game.player]).includes(country);
const bounded = (point: Point): Point => ({ x: Math.max(.001, Math.min(WORLD_WIDTH - .001, point.x)),
  y: Math.max(.001, Math.min(WORLD_HEIGHT - .001, point.y)) });
const stableUnits = (a: WorldUnit, b: WorldUnit) => a.y - b.y || a.x - b.x || a.kind.localeCompare(b.kind) || a.id - b.id;
const capitals = new Map(countries.map(country => [country.id, country.capital]));

/** The first result of the tactical distance/stable-unit sort, without sorting
 * or repeatedly measuring every candidate. Keep the exact tie rule: geography,
 * then kind and ID, rather than the input order or a rounded squared distance. */
export function nearestWorldAIUnit(army: readonly WorldUnit[], origin: Point): WorldUnit | undefined {
  let nearest: WorldUnit | undefined, shortest = Infinity;
  for (const unit of army) {
    const length = distance(origin, unit);
    if (!nearest || length < shortest || length === shortest && stableUnits(unit, nearest) < 0) {
      nearest = unit; shortest = length;
    }
  }
  return nearest;
}

/** Flank planning only needs the closest distance within its ten-unit search
 * radius. Shrink the cheap bounding box whenever a nearer soldier is found;
 * a coincident contact is already the exact minimum and ends the search. */
function nearestWithinDistance(army: readonly WorldUnit[], origin: Point, range: number): number {
  let shortest = Infinity, bound = range + 1e-10;
  for (const unit of army) {
    const dx = unit.x - origin.x, dy = unit.y - origin.y;
    if (Math.abs(dx) > bound || Math.abs(dy) > bound) continue;
    const length = Math.hypot(dx, dy);
    if (length <= range && length < shortest) { shortest = length; if (!shortest) break; bound = shortest + 1e-10; }
  }
  return shortest;
}

/** Snap only a small local footprint. nearestLand can scan the entire atlas;
 * tactical candidates must never turn a coastal marker into a remote order. */
function localLand(game: WorldGame, point: Point, owners: ReadonlySet<number>, radius = 2): Point | null {
  const origin = bounded(point);
  if (owners.has(ownerAt(game.territory, origin))) return origin;
  for (let ring = CELL; ring <= radius; ring += CELL) {
    for (let direction = 0; direction < 8; direction++) {
      const candidate = bounded({ x: origin.x + Math.cos(direction * Math.PI / 4) * ring,
        y: origin.y + Math.sin(direction * Math.PI / 4) * ring });
      if (owners.has(ownerAt(game.territory, candidate))) return cellPoint(worldCell(candidate));
    }
  }
  return null;
}

type Situation = {
  army: WorldUnit[]; troops: WorldUnit[]; enemies: WorldUnit[]; enemyGround: WorldUnit[]; enemyTroops: WorldUnit[];
  home: WorldCity[]; targets: WorldCity[]; duties: Map<number, Point>; goals: Map<number, Point>; groundPlanned: boolean;
  gathering: Map<number, { target: Point; guards: readonly WorldUnit[]; index: number }>;
  airClusters?: Map<number, number>; airOrder?: Map<number, number>;
  frontSlots?: Map<number, { point: Point; facing: Point }>; hostileOwners: Set<number>;
  nearby: ReturnType<typeof createTacticalNearby>;
};

function situation(game: WorldGame, country: string, foes: ReadonlySet<string>, context: WorldAIContext): Situation {
  const army = game.units.filter(unit => unit.hp > 0 && unit.country === country && !isWorldTransporting(unit));
  const enemies = game.units.filter(unit => unit.hp > 0 && foes.has(unit.country) && context.visible(country, unit));
  const home = game.cities.filter(city => city.owner === country);
  const targets = game.cities.filter(city => foes.has(city.owner) || game.countries[city.owner]?.capitulated);
  return { army, troops: [], enemies, enemyGround: enemies.filter(unit => unit.kind !== "aircraft" && !isWorldEmbarked(unit)), enemyTroops: enemies.filter(ground),
    home, targets, duties: new Map(), goals: new Map(), gathering: new Map(), groundPlanned: false,
    hostileOwners: new Set([...foes].map(id => countryIndexById.get(id)!)), nearby: createTacticalNearby() };
}

/** Support can make several decisions before infantry needs a new order. Build
 * the whole-country ground assignment only when a ground decision consumes it. */
function planGround(game: WorldGame, country: string, state: Situation, context: WorldAIContext): void {
  if (state.groundPlanned) return;
  state.groundPlanned = true;
  // Human stances remain explicit: a defensive human army is never assigned
  // an invasion just because the same planner also serves computer countries.
  if (human(game, country)) return;
  const { army, enemies, enemyGround, enemyTroops, home, targets, duties, goals, nearby } = state;
  const troops = army.filter(unit => ground(unit) && unit.stance !== "manual" && !unit.groupPaused && !context.managed(unit)).sort(stableUnits);
  state.troops = troops;
  const profile = profiles[game.options?.difficulty ?? "normal"];
  const capital = home.find(city => capitals.get(country) === city.id);
  const threats: { point: Point; enemies: WorldUnit[]; priority: number }[] = home.map(city => ({
    point: city, enemies: nearby(enemyGround, city, 9),
    priority: (city === capital ? 30 : 0) + city.progress,
  })).filter(item => item.enemies.length).sort((a, b) => b.priority - a.priority);
  // A battery under direct pressure gets an infantry screen, not more guns
  // marching into the same exposed position.
  for (const battery of army.filter(unit => unit.kind === "artillery")) {
    const pressure = nearby(enemyTroops, battery, 8);
    if (pressure.length) threats.push({ point: battery, enemies: pressure, priority: 5 });
  }
  const defenseLimit = Math.max(1, Math.ceil(troops.length * (threats.some(item => item.priority >= 30) ? .75 : .45)));
  for (const threat of threats) {
    if (duties.size >= defenseLimit) break;
    const available = troops.filter(unit => !duties.has(unit.id)).map(unit => ({ unit, distance: distance(unit, threat.point) }))
      .filter(candidate => candidate.distance <= 24)
      .sort((a, b) => a.distance - b.distance || stableUnits(a.unit, b.unit));
    let gathered = 0;
    const required = power(threat.enemies) * 1.2;
    for (const { unit } of available) {
      if (duties.size >= defenseLimit || gathered >= required) break;
      const nearest = nearestWorldAIUnit(threat.enemies, unit);
      duties.set(unit.id, nearest ?? threat.point); gathered += unitPower(unit);
    }
  }
  const reserveCount = troops.length >= 4 ? Math.max(1, Math.floor(troops.length * profile.reserve)) : 0;
  const anchor = capital ?? home[0];
  if (anchor) {
    const reserves = troops.filter(unit => !duties.has(unit.id)).map(unit => ({ unit, distance: distance(unit, anchor) }))
      .sort((a, b) => a.distance - b.distance || stableUnits(a.unit, b.unit)).slice(0, reserveCount);
    reserves.forEach(({ unit }, index) => duties.set(unit.id, { x: anchor.x + Math.cos(index * 2.39996) * 1.1,
      y: anchor.y + Math.sin(index * 2.39996) * 1.1 }));
  }
  if (game.options?.difficulty !== "easy") planFlanks(game, state, context);
  const attackers = troops.filter(unit => !duties.has(unit.id));
  if (!attackers.length || !targets.length) return;
  const center = attackers.reduce((sum, unit) => ({ x: sum.x + unit.x / attackers.length, y: sum.y + unit.y / attackers.length }), { x: 0, y: 0 });
  const supplied = new Map<number, boolean>();
  const available = (unit: WorldUnit) => {
    if (healthy(unit) < .3 || (unit.morale ?? 100) < 30) return false;
    if (!supplied.has(unit.id)) supplied.set(unit.id, context.supplied(unit));
    return supplied.get(unit.id)!;
  };
  let ranked = targets.map(city => ({ city, score: distance(center, city) + power(nearby(enemies, city, 9)) * 4 -
    (city.capturing === country ? city.progress * .8 + 5 : 0) })).sort((a, b) => a.score - b.score || a.city.id.localeCompare(b.city.id))
    .slice(0, Math.min(profile.targets, Math.max(1, Math.ceil(attackers.length / 3))))
    .map(candidate => {
      const guards = nearby(enemies, candidate.city, 8), threat = power(guards);
      if (!guards.length) return { ...candidate, guards, threat, gather: false };
      // Reserves, remote armies and human-controlled formations cannot promise
      // help to this assault. Only nearby attackers and support already close
      // enough to fire count toward committing the city attack.
      const ready = power(nearby(attackers, candidate.city, 12).filter(available)) + power(army.filter(unit =>
        !ground(unit) && distance(unit, candidate.city) <= worldUnitStats(unit.kind).range + 2 && available(unit)));
      return { ...candidate, guards, threat, gather: ready < threat };
    });
  const feasible = ranked.filter(candidate => !candidate.gather);
  if (feasible.length) ranked = feasible;
  const allocations = new Map<string, number>();
  for (const unit of attackers) {
    const rankedGoals = ranked.map(candidate => {
      const { city, threat } = candidate;
      const committed = unit.order.mode === "move" && distance(unit.order.point, city) <= 1.5;
      return { ...candidate, score: distance(unit, city) + threat * 3 + (allocations.get(city.id) ?? 0) * 4 -
        (committed ? 8 : 0) - (city.capturing === country ? city.progress * .7 : 0) };
    }).sort((a, b) => a.score - b.score || a.city.id.localeCompare(b.city.id));
    const candidate = rankedGoals[0], goal = candidate.city, count = allocations.get(goal.id) ?? 0;
    allocations.set(goal.id, count + 1);
    if (candidate.gather) {
      // Only the few units actually due in this slice need a supplied slot
      // search; do not scan safe positions for every waiting formation.
      state.gathering.set(unit.id, { target: goal, guards: candidate.guards, index: count });
      continue;
    }
    // Stable geographic assignment survives nonsemantic spawn-ID changes and
    // keeps the final positions inside the city's ordinary capture radius.
    const angle = count * 2.39996, radius = count ? .65 : 0;
    goals.set(unit.id, { x: goal.x + Math.cos(angle) * radius, y: goal.y + Math.sin(angle) * radius });
  }
}

/** A small, supplied rear line for an assault that currently lacks strength.
 * Reconsider on the normal saved decision clock: real reinforcements or an
 * exposed alternative can release it, without spawning or buffing anything. */
function gatheringPoint(game: WorldGame, unit: WorldUnit, target: Point, guards: readonly WorldUnit[],
  index: number, state: Situation, context: WorldAIContext): Point | null {
  const rear = [...state.home].sort((a, b) => distance(target, a) - distance(target, b))[0] ?? unit;
  const length = distance(rear, target) || 1, dx = (rear.x - target.x) / length, dy = (rear.y - target.y) / length;
  const gap = Math.max(10, ...guards.map(enemy => distance(target, enemy) + worldUnitStats(enemy.kind).range + 2));
  const column = index % 5, side = (column % 2 ? 1 : -1) * Math.ceil(column / 2) * .9;
  const depth = Math.min(4, Math.floor(index / 5)) * .7, own = new Set([countryIndexById.get(unit.country)!]);
  const safe = (point: Point) => own.has(ownerAt(game.territory, point)) && context.supplied({ ...unit, ...point }) &&
    state.enemies.every(enemy => distance(point, enemy) > worldUnitStats(enemy.kind).range + 1);
  const center = { x: target.x + dx * gap, y: target.y + dy * gap };
  // Arrival changes the geographic sort order; keep a still-safe assigned slot
  // rather than shuffling the waiting line on every subsequent decision.
  if (unit.order.mode === "move" && distance(unit.order.point, center) < 4 && safe(unit.order.point)) return unit.order.point;
  for (const back of [0, 3, 6]) {
    const point = localLand(game, { x: target.x + dx * (gap + depth + back) - dy * side,
      y: target.y + dy * (gap + depth + back) + dx * side }, own, 1);
    if (point && safe(point)) return point;
  }
  return retreat(game, unit, state, context);
}

/** Inspect only a few visible contacts and eight nearby cells per contact.
 * Closing a sampled weak gap is a physical troop order, never a territory edit.
 */
function planFlanks(game: WorldGame, state: Situation, context: WorldAIContext): void {
  const nearby = state.nearby;
  const available = state.troops.filter(unit => !state.duties.has(unit.id) && healthy(unit) >= .5 &&
    (unit.morale ?? 100) >= 50 && context.supplied(unit));
  if (available.length < 2) return;
  const country = available[0].country, own = countryIndexById.get(country)!;
  const budget = Math.min(2, Math.max(1, Math.floor(state.troops.length / 5)), available.length - 1);
  const contacts = state.enemyTroops.map(unit => ({ unit, distance: nearestWithinDistance(available, unit, 10) })).filter(item => item.distance <= 10)
    .sort((a, b) => a.distance - b.distance || stableUnits(a.unit, b.unit)).slice(0, 6);
  let assigned = 0;
  const used = new Set<string>();
  for (const { unit: enemy } of contacts) {
    if (assigned >= budget) break;
    if (power(nearby(state.army, enemy, 9)) < power(nearby(state.enemies, enemy, 6)) * 1.2) continue;
    const ring = Array.from({ length: 8 }, (_, direction) => {
      const point = bounded({ x: enemy.x + Math.cos(direction * Math.PI / 4) * 2.5,
        y: enemy.y + Math.sin(direction * Math.PI / 4) * 2.5 });
      return { point, owner: ownerAt(game.territory, point) };
    });
    const friendly = ring.filter(sample => sample.owner === own).length;
    if (friendly < 5 || friendly === 8) continue;
    const gaps = ring.filter((sample, index) => sample.owner === countryIndexById.get(enemy.country) &&
      (ring[(index + 1) % 8].owner === own || ring[(index + 7) % 8].owner === own) &&
      power(nearby(state.enemies, sample.point, 2)) < power(nearby(state.army, sample.point, 6)));
    for (const gap of gaps.sort((a, b) => power(nearby(state.enemies, a.point, 3)) - power(nearby(state.enemies, b.point, 3)))) {
      const key = `${worldCell(gap.point)}`;
      if (used.has(key)) continue;
      const flank = nearestWorldAIUnit(available.filter(unit => !state.duties.has(unit.id) && distance(unit, gap.point) <= 8), gap.point);
      if (!flank) continue;
      state.duties.set(flank.id, gap.point); used.add(key); assigned++; break;
    }
  }
}

function retreat(game: WorldGame, unit: WorldUnit, state: Situation, context: WorldAIContext): Point | null {
  const nearby = state.nearby;
  const own = new Set([countryIndexById.get(unit.country)!]);
  const candidates: Point[] = [];
  for (const radius of [2, 4, 7]) for (let direction = 0; direction < 8; direction++) {
    const point = localLand(game, { x: unit.x + Math.cos(direction * Math.PI / 4) * radius,
      y: unit.y + Math.sin(direction * Math.PI / 4) * radius }, own, .5);
    if (point && context.supplied({ ...unit, ...point })) candidates.push(point);
  }
  for (const city of [...state.home].sort((a, b) => distance(unit, a) - distance(unit, b)).slice(0, 3)) {
    const point = localLand(game, city, own, 1);
    if (point && context.supplied({ ...unit, ...point })) candidates.push(point);
  }
  return candidates.map(point => ({ point, threat: power(nearby(state.enemies, point, 8)), distance: distance(unit, point) }))
    .sort((a, b) => a.threat * 10 + a.distance - b.threat * 10 - b.distance)[0]?.point ?? null;
}

/** Exact local cluster counts shared by every aircraft in this decision step.
 * A two-unit spatial bin avoids comparing every enemy with every other enemy. */
function airClusters(enemies: readonly WorldUnit[]): Map<number, number> {
  const size = 2, cols = Math.ceil(WORLD_WIDTH / size) + 2, buckets = new Map<number, WorldUnit[]>();
  for (const enemy of enemies) {
    const key = Math.floor(enemy.y / size) * cols + Math.floor(enemy.x / size);
    let bucket = buckets.get(key); if (!bucket) buckets.set(key, bucket = []); bucket.push(enemy);
  }
  const counts = new Map<number, number>();
  for (const enemy of enemies) {
    const x = Math.floor(enemy.x / size), y = Math.floor(enemy.y / size);
    let count = 0;
    for (let by = Math.max(0, y - 1); by <= y + 1; by++) for (let bx = Math.max(0, x - 1); bx <= x + 1; bx++) {
      for (const other of buckets.get(by * cols + bx) ?? []) if (withinTacticalRange(enemy, other, size)) count++;
    }
    counts.set(enemy.id, count);
  }
  return counts;
}

function objective(game: WorldGame, unit: WorldUnit, state: Situation, context: WorldAIContext): Point | null {
  const nearby = state.nearby;
  const profile = profiles[game.options?.difficulty ?? "normal"], own = new Set([countryIndexById.get(unit.country)!]);
  const enemies = state.enemyGround;
  if (unit.kind !== "aircraft") {
    const pressure = nearby(state.enemies, unit, unit.kind === "artillery" ? 8 : 6);
    if (!context.supplied(unit) || (unit.morale ?? 100) < 30 ||
        pressure.length && (healthy(unit) < .3 || power(pressure) > power(nearby(state.army, unit, 9)) * profile.risk)) {
      const safe = retreat(game, unit, state, context); if (safe) return safe;
    }
  }
  if (human(game, unit.country)) {
    // A soldier already finishing a city keeps its capture instead of being
    // pulled along the advancing front before the capture timer completes.
    if (ground(unit)) {
      const capturing = state.targets.find(city => city.capturing === unit.country && distance(unit, city) <= 1.45);
      if (capturing) return localLand(game, capturing, context.allowed(unit.country));
    }
    state.frontSlots ??= automaticWorldFrontSlots(game, unit.country, context.allowed(unit.country));
    const slot = state.frontSlots.get(unit.id);
    if (slot) {
      if (unit.kind === "aircraft") {
        // Planes support their assigned front instead of every squadron
        // flying to the globally nearest visible cluster.
        const target = nearestWorldAIUnit(nearby(enemies, slot.point, 12), slot.point);
        if (target) {
          const phase = Math.floor(game.elapsed / 6) + unit.id;
          return bounded({ x: target.x + Math.cos(phase) * 1.5, y: target.y + Math.sin(phase) * 1.5 });
        }
      }
      const rear = unit.kind === "artillery" ? 3 : unit.kind === "aircraft" ? 1 : 0;
      const advance = unit.stance === "attack" ? 2 : -1;
      const owners = unit.stance === "attack" && !rear ? context.allowed(unit.country)
        : new Set([...context.allowed(unit.country)].filter(owner => !state.hostileOwners.has(owner)));
      const desired = { x: slot.point.x + slot.facing.x * (advance - rear), y: slot.point.y + slot.facing.y * (advance - rear) };
      return localLand(game, desired, owners) ?? localLand(game, slot.point, owners);
    }
  }
  if (unit.kind === "aircraft") {
    state.airClusters ??= airClusters(enemies);
    state.airOrder ??= new Map(state.army.filter(other => other.kind === "aircraft").sort(stableUnits).map((plane, index) => [plane.id, index]));
    let target: WorldUnit | undefined, bestScore = Infinity;
    for (const other of enemies) {
      const score = distance(unit, other) - state.airClusters.get(other.id)! * 2 - (other.kind === "artillery" ? 5 : 0);
      if (!target || score < bestScore || score === bestScore && stableUnits(other, target) < 0) { target = other; bestScore = score; }
    }
    if (!target) return null;
    const phase = Math.floor(game.elapsed / 6) + state.airOrder.get(unit.id)!;
    return bounded({ x: target.x + Math.cos(phase) * 1.5, y: target.y + Math.sin(phase) * 1.5 });
  }
  if (unit.kind === "artillery") {
    const target = nearestWorldAIUnit(enemies, unit);
    if (!target) return null;
    const rear = [...state.home].sort((a, b) => distance(target, a) - distance(target, b))[0] ?? unit;
    const length = distance(rear, target) || 1;
    return localLand(game, { x: target.x + (rear.x - target.x) * 10 / length,
      y: target.y + (rear.y - target.y) * 10 / length }, own) ?? retreat(game, unit, state, context);
  }
  // Hold an arrived capture through its 24-second timer rather than chasing a
  // newly spotted distant dot or another target's slightly better score.
  const capturing = state.targets.find(city => city.capturing === unit.country && distance(unit, city) <= 1.45);
  if (capturing) return localLand(game, capturing, context.allowed(unit.country));
  planGround(game, unit.country, state, context);
  const duty = state.duties.get(unit.id);
  if (duty) return localLand(game, duty, context.allowed(unit.country));
  const gathering = state.gathering.get(unit.id);
  if (gathering) return gatheringPoint(game, unit, gathering.target, gathering.guards, gathering.index, state, context) ?? { x: unit.x, y: unit.y };
  if (human(game, unit.country) && unit.stance !== "attack") {
    const target = nearestWorldAIUnit(enemies.filter(other => distance(unit, other) < 8 || distance(unit, other) < 12 &&
      ownerAt(game.territory, other) === countryIndexById.get(unit.country)), unit);
    return target ? localLand(game, target, context.allowed(unit.country)) : null;
  }
  const planned = state.goals.get(unit.id);
  if (planned) return localLand(game, planned, context.allowed(unit.country));
  let target: Point | undefined, shortest = Infinity;
  // Only the first stable distance-sorted item is used. Cities retain priority
  // over equally distant soldiers, matching the previous concatenation order.
  for (const candidates of [state.targets, enemies]) for (const candidate of candidates) {
    const length = distance(unit, candidate);
    if (length < shortest) { shortest = length; target = candidate; }
  }
  return target ? localLand(game, target, context.allowed(unit.country)) : null;
}

/** Bounded planning only; the injected engine mover remains the single owner
 * of pathfinding, diplomatic traversal and persistent order application. */
export function runWorldAI(game: WorldGame, context: WorldAIContext): void {
  if (game.result || game.elapsed + 1e-6 < game.nextAi || (context.remainingPlans?.() ?? 4) <= 0) return;
  game.nextAi = game.elapsed + .1;
  const foes = new Map<string, Set<string>>();
  for (const war of game.wars) {
    if (game.countries[war.a]?.capitulated || game.countries[war.b]?.capitulated) continue;
    for (const [from, to] of [[war.a, war.b], [war.b, war.a]]) {
      let list = foes.get(from); if (!list) foes.set(from, list = new Set()); list.add(to);
    }
  }
  const fallen = Object.values(game.countries).some(country => country.capitulated);
  if (!foes.size && !fallen) return;
  const profile = profiles[game.options?.difficulty ?? "normal"];
  const phase = Math.floor((game.elapsed + 1e-6) / .1) % profile.slices;
  const humanOrder = game.humanCountries ?? [game.player];
  const turn = Math.floor((game.elapsed + 1e-6) / .1);
  const rank = (country: string) => (humanOrder.indexOf(country) - turn % humanOrder.length + humanOrder.length) % humanOrder.length;
  const due = game.units.filter(unit => unit.hp > 0 && unit.stance !== "manual" && !isWorldTransporting(unit) &&
    (!unit.groupPaused || human(game, unit.country)) && unit.nextOrder <= game.elapsed + 1e-8 &&
    (human(game, unit.country) || unit.id % profile.slices === phase) &&
    !game.countries[unit.country]?.capitulated && !context.managed(unit));
  // Explicit human stances are not modulo-sliced behind every computer army.
  // Oldest saved deadlines drain the entire selection before serviced armies
  // can retry. Equal host/guest deadlines rotate fairly without hidden state.
  const humans = due.filter(unit => human(game, unit.country))
    .sort((a, b) => a.nextOrder - b.nextOrder || rank(a.country) - rank(b.country) || stableUnits(a, b));
  const computers = due.filter(unit => !human(game, unit.country))
    .sort((a, b) => a.nextOrder - b.nextOrder || stableUnits(a, b));
  const situations = new Map<string, Situation>();
  let paths = 0;
  const plan = (unit: WorldUnit): boolean => {
    const enemies = foes.get(unit.country) ?? new Set<string>();
    if (!enemies.size && !fallen) return false;
    let state = situations.get(unit.country);
    if (!state) { state = situation(game, unit.country, enemies, context); situations.set(unit.country, state); }
    const period = human(game, unit.country) ? 3 : unit.kind === "aircraft" ? profile.airPeriod : profile.period;
    const goal = objective(game, unit, state, context);
    if (!goal) {
      if (human(game, unit.country)) unit.nextOrder = game.elapsed + period;
      return false;
    }
    const walkingAway = unit.waypoint < unit.path.length && distance(unit.path[unit.path.length - 1], goal) >= .8;
    if (distance(unit, goal) < .45 && !walkingAway || (unit.order.mode === "move" && unit.waypoint < unit.path.length && distance(unit.order.point, goal) < .8)) {
      unit.nextOrder = game.elapsed + period; return false;
    }
    paths++;
    const moved = context.move(unit, goal);
    // Failed searches consume the same global budget, then retry later. An A*
    // expansion limit is not evidence that a city is permanently unreachable.
    unit.nextOrder = game.elapsed + (moved ? period : Math.min(period, 3));
    return true;
  };
  const available = Math.min(4, context.remainingPlans?.() ?? 4);
  const humanBudget = computers.length ? Math.max(1, available - 1) : available;
  let cursor = 0;
  while (cursor < humans.length && paths < humanBudget && (context.remainingPlans?.() ?? 4) > 0) plan(humans[cursor++]);
  // At least one available path remains for computer countries. Harmless
  // no-objective decisions do not waste it or block a pending human command.
  for (const unit of computers) {
    if (paths >= 4 || (context.remainingPlans?.() ?? 4) <= 0) break;
    plan(unit);
  }
  while (cursor < humans.length && paths < 4 && (context.remainingPlans?.() ?? 4) > 0) plan(humans[cursor++]);
}

/** Diplomacy applies treaty/alive eligibility; this score only orders otherwise
 * legal candidates. There is no grant of stats, resources or additional wars. */
export function createWorldWarScorer(game: WorldGame): (attacker: string, target: string, neighboring: boolean) => number {
  const strength = new Map<string, number>(), fronts = new Map<string, number>(), threatened = new Set<string>(), capitalThreats = new Set<string>();
  const observed = new Map<string, Map<string, number>>(), incursions = new Map<string, Set<string>>();
  for (const unit of game.units) if (unit.hp > 0) strength.set(unit.country, (strength.get(unit.country) ?? 0) + unitPower(unit));
  for (const war of game.wars) if (!game.countries[war.a]?.capitulated && !game.countries[war.b]?.capitulated) {
    for (const country of [war.a, war.b]) fronts.set(country, (fronts.get(country) ?? 0) + 1);
  }
  for (const city of game.cities) if (city.capturing && city.capturing !== city.owner) {
    threatened.add(city.owner);
    if (city.progress > 0 && city.id === capitals.get(city.owner)) capitalThreats.add(city.owner);
  }
  if (game.options?.fog) for (const { id: viewer } of countries) {
    if (human(game, viewer) || game.countries[viewer]?.capitulated) continue;
    const seen = new Map<string, number>(), intruders = new Set<string>();
    for (const unit of game.units) if (unit.hp > 0 && unit.country !== viewer && worldUnitVisible(game, viewer, unit)) {
      seen.set(unit.country, (seen.get(unit.country) ?? 0) + unitPower(unit));
      if (ground(unit) && ownerAt(game.territory, unit) === countryIndexById.get(viewer)) intruders.add(unit.country);
    }
    observed.set(viewer, seen); incursions.set(viewer, intruders);
  }
  else for (const unit of game.units) if (unit.hp > 0 && ground(unit)) {
    const viewer = countries[ownerAt(game.territory, unit) - 1]?.id;
    if (!viewer || viewer === unit.country) continue;
    let intruders = incursions.get(viewer); if (!intruders) incursions.set(viewer, intruders = new Set());
    intruders.add(unit.country);
  }
  return (attacker, target, neighboring) => {
    if (attacker === target || human(game, attacker) || game.countries[attacker]?.capitulated || game.countries[target]?.capitulated) return -Infinity;
    if ((fronts.get(attacker) ?? 0) >= 3 || capitalThreats.has(attacker) || !neighboring && !incursions.get(attacker)?.has(target)) return -Infinity;
    const enemy = game.options?.fog ? observed.get(attacker)?.get(target) ?? 0 : strength.get(target) ?? 0;
    const ratio = ((strength.get(attacker) ?? 0) + 1) / (enemy + 1);
    if (ratio < .4) return -Infinity;
    return (neighboring ? 5 : -4) + Math.max(-3, Math.min(2, Math.log2(ratio))) - (fronts.get(attacker) ?? 0) * 2 - (threatened.has(attacker) ? 4 : 0);
  };
}

export function worldWarDesirability(game: WorldGame, attacker: string, target: string, neighboring: boolean): number {
  return createWorldWarScorer(game)(attacker, target, neighboring);
}
