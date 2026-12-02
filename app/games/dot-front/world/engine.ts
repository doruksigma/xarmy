import { AIRCRAFT_DECAY, ARTILLERY_BLAST_RADIUS, ARTILLERY_TARGET_LIMIT, AIRCRAFT_BLAST_RADIUS,
  AIRCRAFT_TARGET_LIMIT, CAPTURE as CAPTURE_SECONDS, CITY_PRODUCTION, SOLDIERS_PER_ARMY,
  SUPPORT_INTERVALS, units } from "../config";
import type { Kind, Point } from "../config";
import { createBattlePlan } from "../battle-plan";
import { countries, cities, countryIndexById, initialOwners, WORLD_WIDTH, WORLD_HEIGHT,
  CELL, COLS, ROWS, cellPoint, ownerAt, nearestLand, worldPath, worldLineClear, worldMovementCost, registerWorldCoastline } from "./geography";
import type { WorldGame, WorldUnit, WorldCity, WorldFlash, WorldWar, WorldOptions } from "./types";
import { selectMonthlyPairs } from "./monthly-matching";
import { resolveWorldPockets } from "./pockets";
import { resolveWorldCapitulations } from "./capitulation";
import { validWorldOptions } from "./options";
import { runWorldAI, createWorldWarScorer } from "./ai";
import { updateArmyGroups, groupForUnit, pauseArmyGroupUnits } from "./army-groups";
import { allied, ceasefireEndedWar, passageAllowed, treatyBlocksWar, tickTreaties } from "./treaties";
import { worldUnitVisible, invalidateWorldVisibility } from "./visibility";
import { worldUnitStats, worldAttackDamage, recordWorldHit, updateWorldReadiness, worldTerrainMovementFactor } from "./combat";
import { worldSupplied, worldPositionSupplied } from "./logistics";
import { cleanWorldGroups, recordWorldCityChanges } from "./tactical-state";
import { updateWorldFrontCells } from "./fronts";

export const WORLD_STEP = .1;
export const MONTH_SECONDS = 120;
export const JUSTIFY_SECONDS = 30;
export const MAX_WORLD_UNITS = 600;
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
// Almost every range check is far from its exact boundary. Keep the previous
// hypot comparison at floating-point ties, without taking square roots for all
// other nearby soldiers and every occupation cell.
const withinRange = (dx: number, dy: number, radius: number, squaredRadius: number): boolean => {
  const squared = dx * dx + dy * dy;
  return squared < squaredRadius - 1e-10 || squared <= squaredRadius + 1e-10 && Math.hypot(dx, dy) <= radius;
};
const metadata = new Map(countries.map(country => [country.id, country]));
const cityIndices = new Map(cities.map((city, index) => [city.id, index]));
const idAt = (owner: number) => countries[owner - 1]?.id;
const bounded = (p: Point): Point => ({ x: Math.max(.001, Math.min(WORLD_WIDTH - .001, p.x)), y: Math.max(.001, Math.min(WORLD_HEIGHT - .001, p.y)) });
const finitePoint = (p: Point) => Boolean(p) && Number.isFinite(p.x) && Number.isFinite(p.y) && p.x >= 0 && p.y >= 0 && p.x < WORLD_WIDTH && p.y < WORLD_HEIGHT;

function random(game: WorldGame) {
  game.seed = (Math.imul(game.seed, 1664525) + 1013904223) >>> 0;
  return game.seed / 4294967296;
}
function event(game: WorldGame, text: string, kind: "war" | "capture" | "info" = "info", participants?: string[]) {
  game.events.unshift({ id: game.nextEvent++, at: game.elapsed, text, kind,
    ...(participants ? { countries: [...new Set(participants)] } : {}) });
  game.events.length = Math.min(80, game.events.length);
}
const relations = new WeakMap<WorldGame, { wars: WorldWar[]; countries: WorldGame["countries"]; length: number; treaties: WorldGame["treaties"]; foes: Map<string, Set<string>>; access: Map<string, Set<number>> }>();
function diplomacy(game: WorldGame) {
  let cached = relations.get(game);
  if (!cached || cached.wars !== game.wars || cached.length !== game.wars.length || cached.countries !== game.countries || cached.treaties !== game.treaties) {
    const foes = new Map(countries.map(country => [country.id, new Set<string>()]));
    const living = new Set(game.cities.map(city => city.owner));
    for (const unit of game.units) if (unit.hp > 0) living.add(unit.country);
    for (const country of countries) if (game.countries[country.id].capitulated) living.delete(country.id);
    for (const war of game.wars) if (living.has(war.a) && living.has(war.b) && !ceasefireEndedWar(game, war)) { foes.get(war.a)?.add(war.b); foes.get(war.b)?.add(war.a); }
    const fallen = countries.filter(country => game.countries[country.id].capitulated).map(country => countryIndexById.get(country.id)!);
    cached = { wars: game.wars, countries: game.countries, length: game.wars.length, treaties: game.treaties, foes, access: new Map(countries.map(country =>
      [country.id, new Set([countryIndexById.get(country.id)!, ...fallen, ...countries.filter(other => passageAllowed(game, country.id, other.id)).map(other => countryIndexById.get(other.id)!), ...Array.from(foes.get(country.id)!, enemy => countryIndexById.get(enemy)!)])])) };
    relations.set(game, cached);
  }
  return cached;
}
export function warBetween(game: WorldGame, a: string, b: string): boolean {
  return a !== b && Boolean(diplomacy(game).foes.get(a)?.has(b));
}
export function countryAlive(game: WorldGame, id: string): boolean {
  return !game.countries[id]?.capitulated && (game.cities.some(city => city.owner === id) || game.units.some(unit => unit.country === id && unit.hp > 0));
}
const canOccupy = (game: WorldGame, country: string, owner: string): boolean => country !== owner &&
  !game.countries[country].capitulated && (Boolean(game.countries[owner].capitulated) || warBetween(game, country, owner));
export function isHumanCountry(game: WorldGame, country: string): boolean {
  return game.humanCountries ? game.humanCountries.includes(country) : country === game.player;
}
export function worldHumanCountries(game: WorldGame): readonly string[] {
  return game.humanCountries ?? [game.player];
}
const allowed = (game: WorldGame, country: string): Set<number> => diplomacy(game).access.get(country)!;

/** Recruitment is local. Never search a whole continent for a city that has
 * already lost its surrounding ground only to reject that distant result. */
export function worldRecruitmentPoint(game: WorldGame, country: string, origin: Point): Point | null {
  const own = countryIndexById.get(country)!;
  if (ownerAt(game.territory, origin) === own) return { x: origin.x, y: origin.y };
  let best: Point | null = null, squared = Infinity;
  const minX = Math.max(0, Math.floor((origin.x - 1) / CELL)), maxX = Math.min(COLS - 1, Math.floor((origin.x + 1) / CELL));
  const minY = Math.max(0, Math.floor((origin.y - 1) / CELL)), maxY = Math.min(ROWS - 1, Math.floor((origin.y + 1) / CELL));
  for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) {
    const cell = y * COLS + x;
    if (game.territory[cell] !== own) continue;
    const point = cellPoint(cell), d = (point.x - origin.x) ** 2 + (point.y - origin.y) ** 2;
    if (d <= 1 && d < squared) { best = point; squared = d; }
  }
  return best;
}

function spawn(game: WorldGame, country: string, kind: Kind, origin: Point): WorldUnit | null {
  if (game.countries[country].capitulated || game.units.length >= MAX_WORLD_UNITS) return null;
  let point = worldRecruitmentPoint(game, country, origin);
  // A city whose local ground has fallen must wait; a distant colony is not
  // a valid fallback spawn while its city capture timer is still running.
  if (!point) return null;
  for (let ring = 1; ring <= 4 && game.units.some(unit => distance(unit, point!) < .4); ring++) {
    for (let i = 0; i < 8; i++) {
      const candidate = bounded({ x: origin.x + Math.cos(i * Math.PI / 4) * ring * .55,
        y: origin.y + Math.sin(i * Math.PI / 4) * ring * .55 });
      if (ownerAt(game.territory, candidate) === countryIndexById.get(country) &&
        !game.units.some(unit => distance(unit, candidate) < .4)) { point = candidate; break; }
    }
  }
  const unit: WorldUnit = { ...point, id: game.nextId++, country, kind, hp: units[kind].hp, cooldown: 0,
    stance: "defend", order: { mode: "hold" }, path: [], waypoint: 0, replan: 0, nextOrder: game.elapsed, pocketed: false };
  game.units.push(unit); return unit;
}

export function createWorldGame(player: string, id = `world-${Date.now()}`, humanCountries?: readonly string[], options?: WorldOptions): WorldGame {
  if (!metadata.has(player)) throw new Error("Geçersiz ülke");
  if (options !== undefined && !validWorldOptions(options)) throw new Error("Geçersiz sefer ayarları");
  if (humanCountries !== undefined && (!Array.isArray(humanCountries) || humanCountries.length < 1 || humanCountries.length > 2 ||
    !Array.from(humanCountries).every(country => metadata.has(country)) || new Set(humanCountries).size !== humanCountries.length ||
    !humanCountries.includes(player))) throw new Error("Geçersiz oyuncu ülkeleri");
  const game: WorldGame = { ...(options ? { options: { ...options } } : {}), version: 1, id, player, elapsed: 0, nextId: 1, seed: 19360101,
    ...(humanCountries ? { humanCountries: [player, ...humanCountries.filter(country => country !== player)] } : {}),
    month: 0, nextAi: 0, territory: initialOwners.slice(), revision: 0,
    countries: Object.fromEntries(countries.map(country => [country.id, { id: country.id, money: 0,
      shortage: 0, artillery: 0, aircraft: 0, losses: 0 }])),
    cities: cities.map(city => ({ id: city.id, name: city.name, x: city.x, y: city.y, home: city.country,
      owner: city.controller, terrain: city.terrain, port: Boolean(city.port), capturing: null, progress: 0, production: 0 })),
    units: [], wars: [], justifications: [], events: [], nextEvent: 1, result: null };
  registerWorldCoastline(game.territory);
  const borders = new Map<number, Point[]>();
  for (let cell = 0; cell < game.territory.length; cell++) {
    const owner = game.territory[cell]; if (!owner) continue;
    const x = cell % COLS;
    if ((x > 0 && game.territory[cell - 1] !== owner) || (x + 1 < COLS && game.territory[cell + 1] !== owner) ||
      (cell >= COLS && game.territory[cell - COLS] !== owner) || (cell + COLS < game.territory.length && game.territory[cell + COLS] !== owner)) {
      let list = borders.get(owner); if (!list) borders.set(owner, list = []); list.push(cellPoint(cell));
    }
  }
  for (const country of countries) {
    const ownCities = game.cities.filter(city => city.owner === country.id);
    const border = borders.get(countryIndexById.get(country.id)!) ?? ownCities;
    let count = isHumanCountry(game, country.id) ? Math.min(25, Math.max(3, ownCities.length * 3)) : Math.min(7, Math.max(2, Math.ceil(ownCities.length / 7) + 2));
    if (game.humanCountries?.length === 2 && isHumanCountry(game, country.id)) {
      count = 25;
      while (count > 0 && count + Math.floor(count / 5) > ownCities.length * 5) count--;
    }
    for (let i = 0; i < count && border.length; i++) {
      spawn(game, country.id, i % 5 === 4 ? "heavy" : "light", border[Math.floor((i + .5) * border.length / count)]);
    }
  }
  event(game, "1 Ocak 1936 · Bütün ülkeler barışta. Bir ülke seçip savaş gerekçesi hazırlayabilirsin.");
  return game;
}

export function justifyWar(game: WorldGame, target: string, actingCountry = game.player): boolean {
  if (game.result || !isHumanCountry(game, actingCountry) || !countryAlive(game, actingCountry) || target === actingCountry || !metadata.has(target) || !countryAlive(game, target) ||
    warBetween(game, actingCountry, target) || treatyBlocksWar(game, actingCountry, target) || game.justifications.some(item => item.from === actingCountry && item.to === target)) return false;
  game.justifications.push({ from: actingCountry, to: target, started: game.elapsed, readyAt: game.elapsed + JUSTIFY_SECONDS });
  event(game, `${metadata.get(target)!.name} için savaş gerekçesi hazırlanıyor: ${JUSTIFY_SECONDS} oyun saniyesi.`);
  return true;
}
function beginWar(game: WorldGame, a: string, b: string): WorldWar | null {
  if (a === b || !metadata.has(a) || !metadata.has(b) || !countryAlive(game, a) || !countryAlive(game, b) || warBetween(game, a, b) || treatyBlocksWar(game, a, b)) return null;
  const war = { a, b, at: game.elapsed }; game.wars.push(war);
  game.justifications = game.justifications.filter(item => !(item.from === a && item.to === b));
  game.nextAi = Math.min(game.nextAi, game.elapsed);
  event(game, `${metadata.get(a)!.name}, ${metadata.get(b)!.name} ülkesine savaş ilan etti.`, "war");
  for (const country of countries) {
    if (country.id === a || country.id === b || !countryAlive(game, country.id) || !allied(game, country.id, b) ||
      treatyBlocksWar(game, country.id, a) || warBetween(game, country.id, a)) continue;
    game.wars.push({ a, b: country.id, at: game.elapsed });
    game.justifications = game.justifications.filter(item => !([a, country.id].includes(item.from) && [a, country.id].includes(item.to)));
    event(game, `${country.name}, müttefiki ${metadata.get(b)!.name} savunmasına katıldı.`, "war");
  }
  return war;
}
export function declareWar(game: WorldGame, target: string, actingCountry = game.player): boolean {
  if (game.result || !isHumanCountry(game, actingCountry) || !game.justifications.some(item => item.from === actingCountry && item.to === target && item.readyAt <= game.elapsed + 1e-6)) return false;
  return Boolean(beginWar(game, actingCountry, target));
}

/** One monthly wave has twenty distinct participants; no player orders are forged. */
export function monthlyWars(game: WorldGame): WorldWar[] {
  const alive = countries.filter(country => countryAlive(game, country.id)).map(country => country.id);
  const neighbors = new Set<string>();
  for (let cell = 0; cell < game.territory.length; cell++) {
    const a = game.territory[cell]; if (!a) continue;
    for (const next of [cell % COLS + 1 < COLS ? cell + 1 : -1, cell + COLS < game.territory.length ? cell + COLS : -1]) {
      const b = next < 0 ? 0 : game.territory[next];
      if (b && a !== b) neighbors.add(a < b ? `${a}:${b}` : `${b}:${a}`);
    }
  }
  const candidates: { a: string; b: string; score: number }[] = [];
  const scoreWar = createWorldWarScorer(game);
  for (const a of alive) if (!isHumanCountry(game, a)) for (const b of alive) {
    if (a === b || warBetween(game, a, b) || treatyBlocksWar(game, a, b)) continue;
    const ai = countryIndexById.get(a)!, bi = countryIndexById.get(b)!;
    const neighboring = neighbors.has(ai < bi ? `${ai}:${bi}` : `${bi}:${ai}`);
    const strategy = scoreWar(a, b, neighboring);
    if (Number.isFinite(strategy)) candidates.push({ a, b, score: strategy + random(game) * .25 });
  }
  candidates.sort((a, b) => b.score - a.score || a.a.localeCompare(b.a) || a.b.localeCompare(b.b));
  const started: WorldWar[] = [];
  for (const candidate of selectMonthlyPairs(candidates, 10)) {
    const war = beginWar(game, candidate.a, candidate.b); if (!war) continue;
    started.push(war);
  }
  event(game, `Yeni ay: ${started.length} ayrı ülke çifti arasında savaş başladı.${started.length < 10 ? " Uygun barıştaki ülke çifti kalmadı." : ""}`);
  return started;
}

function routeTo(game: WorldGame, unit: WorldUnit, point: Point): Point[] {
  if (!finitePoint(point)) return [];
  if (unit.kind === "aircraft") return [bounded(point)];
  const legal = allowed(game, unit.country), goal = nearestLand(point, legal, game.territory);
  // Peace can strand a formation abroad. It may cross its current host's land
  // while withdrawing to a legal destination, never issue a new neutral attack.
  const current = ownerAt(game.territory, unit);
  const enter = current && !legal.has(current) ? new Set([...legal, current]) : legal;
  if (!goal || distance(goal, point) > 2) return [];
  const route = worldPath(unit, goal, game.territory, enter);
  // Collapse only exactly collinear steps: turns and corner checks remain
  // unchanged while long marches stay within the persistent path budget.
  const path = route.filter((point, index) => {
    if (!index || index === route.length - 1) return true;
    const before = route[index - 1], after = route[index + 1];
    return Math.abs((point.x - before.x) * (after.y - point.y) - (point.y - before.y) * (after.x - point.x)) > 1e-8;
  });
  return path.length <= 4096 ? path : [];
}
function moveOrder(game: WorldGame, unit: WorldUnit, point: Point, manual = false): boolean {
  const path = routeTo(game, unit, point); if (!path.length) return false;
  unit.path = path; unit.waypoint = 0; unit.order = { mode: "move", point: { ...path[path.length - 1] } };
  if (manual) { unit.stance = "manual"; unit.entrenching = false; }
  unit.replan = game.elapsed + 3; return true;
}
function selected(game: WorldGame, ids: readonly number[], actingCountry: string): WorldUnit[] | null {
  const unique = new Set(ids);
  if (!isHumanCountry(game, actingCountry) || game.countries[actingCountry].capitulated || !unique.size || unique.size > MAX_WORLD_UNITS || game.result) return null;
  const result = game.units.filter(unit => unit.country === actingCountry && unit.hp > 0 && unique.has(unit.id));
  return result.length === unique.size ? result : null;
}
export function issueWorldMove(game: WorldGame, ids: readonly number[], point: Point, actingCountry = game.player): boolean {
  const army = selected(game, ids, actingCountry); if (!army || !finitePoint(point)) return false;
  const columns = Math.ceil(Math.sqrt(army.length)), moved: number[] = [];
  army.forEach((unit, index) => {
    if (moveOrder(game, unit, bounded({ x: point.x + (index % columns - (columns - 1) / 2) * .7,
      y: point.y + (Math.floor(index / columns) - (Math.ceil(army.length / columns) - 1) / 2) * .7 }), true)) moved.push(unit.id);
  });
  // An unreachable click must not silently cancel the formation's old task.
  if (moved.length) pauseArmyGroupUnits(game, moved);
  return moved.length > 0;
}
export function issueWorldPlan(game: WorldGame, ids: readonly number[], axis: readonly Point[], actingCountry = game.player): boolean {
  const army = selected(game, ids, actingCountry); if (!army || axis.length < 1 || axis.length > 128 || !Array.from(axis).every(finitePoint)) return false;
  const plan = createBattlePlan(army, axis, { width: WORLD_WIDTH, height: WORLD_HEIGHT }), moved: number[] = [];
  const byId = new Map(army.map(unit => [unit.id, unit]));
  const reachableAxes = new Map<string, boolean>();
  for (const lane of plan.lanes) {
    const unit = byId.get(lane.id)!;
    const candidate: WorldUnit = { ...unit, order: { mode: "route", points: lane.points, next: 0,
      plan: { axis: plan.axis, width: plan.width, offset: lane.offset, depth: lane.depth } }, path: [], waypoint: 0 };
    const started = nextPlanSegment(game, candidate);
    if (!started && candidate.order.mode === "route" && candidate.order.next < candidate.order.points.length) {
      if (!lane.offset && !lane.depth) continue;
      // A valid shared axis can have flank/rear lanes temporarily outside
      // accessible ground. Preserve those actual formation routes in their
      // existing wait/retry state, but never replace an old task when the
      // player's axis itself is unreachable. Coincident armies share the probe.
      const key = `${unit.kind}:${unit.x}:${unit.y}`;
      let reachable = reachableAxes.get(key);
      if (reachable === undefined) {
        const center = createBattlePlan([unit], plan.axis, { width: WORLD_WIDTH, height: WORLD_HEIGHT }).lanes[0];
        const probe: WorldUnit = { ...unit, order: { mode: "route", points: center.points, next: 0 }, path: [], waypoint: 0 };
        const started = nextPlanSegment(game, probe);
        reachable = started || probe.order.mode === "route" && probe.order.next >= probe.order.points.length;
        reachableAxes.set(key, reachable);
      }
      if (!reachable) continue;
    }
    unit.order = candidate.order; unit.path = candidate.path; unit.waypoint = candidate.waypoint; unit.replan = candidate.replan;
    unit.stance = "manual"; unit.entrenching = false; moved.push(unit.id);
  }
  if (moved.length) pauseArmyGroupUnits(game, moved);
  return moved.length > 0;
}
function nextPlanSegment(game: WorldGame, unit: WorldUnit): boolean {
  if (unit.order.mode !== "route") return false;
  unit.replan = game.elapsed + 3;
  while (unit.order.next < unit.order.points.length) {
    const point = unit.order.points[unit.order.next];
    if (distance(unit, point) < .18) { unit.order.next++; continue; }
    const path = routeTo(game, unit, point);
    if (!path.length) { unit.path = []; unit.waypoint = 0; return false; }
    unit.path = path; unit.waypoint = 0; return true;
  }
  unit.path = []; unit.waypoint = 0; return false;
}
export function setWorldStance(game: WorldGame, ids: readonly number[], stance: "attack" | "defend" | "hold", actingCountry = game.player): boolean {
  const army = selected(game, ids, actingCountry); if (!army || !["attack", "defend", "hold"].includes(stance)) return false;
  pauseArmyGroupUnits(game, ids);
  for (const unit of army) {
    unit.entrenching = false;
    unit.stance = stance === "hold" ? "manual" : stance;
    unit.order = { mode: "hold" }; unit.path = []; unit.waypoint = 0; unit.nextOrder = game.elapsed;
  }
  game.nextAi = Math.min(game.nextAi, game.elapsed); return true;
}

function walk(game: WorldGame, unit: WorldUnit, dt: number) {
  let budget = worldUnitStats(unit.kind).speed * worldTerrainMovementFactor(unit) * dt / (unit.kind === "aircraft" ? 1 : worldMovementCost(unit));
  for (let count = 0; count < 8 && budget > 1e-8; count++) {
    const next = unit.path[unit.waypoint];
    if (!next) {
      if (unit.order.mode === "route") {
        const arrived = unit.path.length > 0 && unit.waypoint >= unit.path.length;
        if (arrived && unit.order.next < unit.order.points.length) unit.order.next++;
        unit.path = []; unit.waypoint = 0;
        if (unit.order.next < unit.order.points.length && (arrived || unit.replan <= game.elapsed) && nextPlanSegment(game, unit)) continue;
      }
      else unit.order = { mode: "hold" };
      return;
    }
    const length = distance(unit, next), take = Math.min(length, budget);
    const point = length ? { x: unit.x + (next.x - unit.x) * take / length, y: unit.y + (next.y - unit.y) * take / length } : next;
    const legal = allowed(game, unit.country), current = ownerAt(game.territory, unit);
    const destination = unit.order.mode === "move" ? unit.order.point : unit.order.mode === "route" ? unit.order.points.at(-1) : undefined;
    if (unit.kind !== "aircraft" && current && !legal.has(current) && destination && !legal.has(ownerAt(game.territory, destination))) {
      unit.order = { mode: "hold" }; unit.path = []; unit.waypoint = 0; return;
    }
    const enter = current && !legal.has(current) ? new Set([...legal, current]) : legal;
    if (unit.kind !== "aircraft" && !worldLineClear(unit, point, game.territory, enter)) {
      unit.path = []; unit.waypoint = 0; unit.replan = game.elapsed + 3; return;
    }
    if (take > 1e-8) unit.entrenchment = 0;
    unit.x = point.x; unit.y = point.y; budget -= take;
    if (length <= take + 1e-8) unit.waypoint++; else break;
  }
}

const NEARBY_SIZE = 4, NEARBY_COLS = Math.ceil(WORLD_WIDTH / NEARBY_SIZE), NEARBY_ROWS = Math.ceil(WORLD_HEIGHT / NEARBY_SIZE);
class Nearby {
  private cells = new Map<number, WorldUnit[]>();
  constructor(army: readonly WorldUnit[]) {
    for (const unit of army) if (unit.hp > 0) {
      const key = Math.floor(unit.y / NEARBY_SIZE) * NEARBY_COLS + Math.floor(unit.x / NEARBY_SIZE);
      let items = this.cells.get(key); if (!items) this.cells.set(key, items = []); items.push(unit);
    }
  }
  around(point: Point, radius: number, foes?: ReadonlySet<string>, kind?: "ground" | "troops"): WorldUnit[] {
    const result: WorldUnit[] = [], squaredRadius = radius * radius;
    const left = Math.max(0, Math.floor((point.x - radius) / NEARBY_SIZE));
    const right = Math.min(NEARBY_COLS - 1, Math.floor((point.x + radius) / NEARBY_SIZE));
    const top = Math.max(0, Math.floor((point.y - radius) / NEARBY_SIZE));
    const bottom = Math.min(NEARBY_ROWS - 1, Math.floor((point.y + radius) / NEARBY_SIZE));
    for (let y = top; y <= bottom; y++)
      for (let x = left; x <= right; x++) {
        const items = this.cells.get(y * NEARBY_COLS + x);
        if (items) for (const unit of items) {
          // Reused after combat: dead defenders must not contest occupation.
          if (unit.hp <= 0 || foes && !foes.has(unit.country) || kind === "ground" && unit.kind === "aircraft" ||
            kind === "troops" && unit.kind !== "light" && unit.kind !== "heavy") continue;
          if (withinRange(point.x - unit.x, point.y - unit.y, radius, squaredRadius)) result.push(unit);
        }
      }
    return result;
  }
}
function shoot(game: WorldGame, dt: number, flashes: WorldFlash[], nearby?: Nearby) {
  const damage = new Map<number, number>(), relations = diplomacy(game).foes;
  const hits: { attacker: WorldUnit; victim: WorldUnit; damage: number }[] = [];
  for (const unit of game.units) {
    unit.cooldown = Math.max(0, unit.cooldown - dt);
    if (unit.cooldown > 0 || unit.hp <= 0) continue;
    const foes = relations.get(unit.country);
    if (!nearby || !foes?.size) continue;
    const stats = worldUnitStats(unit.kind), support = unit.kind === "aircraft" || unit.kind === "artillery";
    const enemies = nearby.around(unit, stats.range, foes, support ? "ground" : undefined).filter(other => worldUnitVisible(game, unit.country, other));
    if (!enemies.length) continue;
    enemies.sort((a, b) => distance(unit, a) - distance(unit, b) || a.id - b.id);
    let target = enemies[0];
    const radius = unit.kind === "artillery" ? ARTILLERY_BLAST_RADIUS : AIRCRAFT_BLAST_RADIUS;
    if (support) {
      let best = -1;
      for (const candidate of enemies) { const score = enemies.filter(other => distance(candidate, other) <= radius).length;
        if (score > best) { best = score; target = candidate; } }
    }
    const victims = support ? enemies.filter(other => distance(target, other) <= radius)
      .sort((a, b) => distance(target, a) - distance(target, b) || a.id - b.id)
      .slice(0, unit.kind === "artillery" ? ARTILLERY_TARGET_LIMIT : AIRCRAFT_TARGET_LIMIT) : [target];
    unit.cooldown = stats.cooldown;
    for (const victim of victims) {
      const amount = worldAttackDamage(unit, victim);
      hits.push({ attacker: unit, victim, damage: amount });
      damage.set(victim.id, (damage.get(victim.id) ?? 0) + amount);
      flashes.push({ from: { x: unit.x, y: unit.y }, to: { x: victim.x, y: victim.y }, kind: unit.kind, country: unit.country,
        expires: game.elapsed + (support ? .8 : .18) });
    }
  }
  // Every volley uses readiness at the start of this combat step.
  hits.sort((a, b) => a.victim.id - b.victim.id || a.attacker.id - b.attacker.id);
  for (const hit of hits) recordWorldHit(game, hit.attacker, hit.victim, hit.damage);
  for (const unit of game.units) unit.hp -= damage.get(unit.id) ?? 0;
}
function removeDead(game: WorldGame) {
  game.units = game.units.filter(unit => {
    if (unit.hp > 1e-8) return true;
    game.countries[unit.country].losses++; return false;
  });
}
function occupation(game: WorldGame, dt: number, near?: Nearby) {
  const relations = diplomacy(game).foes;
  if (!near) {
    for (const city of game.cities) { city.capturing = null; city.progress = 0; }
    return;
  }
  const changedCells: number[] = [];
  const activeOwners = new Set<number>();
  for (const [country, foes] of relations) if (foes.size) activeOwners.add(countryIndexById.get(country)!);
  for (const country of countries) if (game.countries[country.id].capitulated) activeOwners.add(countryIndexById.get(country.id)!);
  const claims = new Map<number, number>();
  for (const unit of game.units) {
    if (unit.kind === "aircraft" || unit.hp <= 0) continue;
    const col = Math.floor(unit.x / CELL), row = Math.floor(unit.y / CELL), own = countryIndexById.get(unit.country)!;
    for (let y = row - 1; y <= row + 1; y++) for (let x = col - 1; x <= col + 1; x++) {
      if (x < 0 || y < 0 || x >= COLS || y >= ROWS) continue;
      const cell = y * COLS + x, owner = game.territory[cell];
      // No country can occupy a peaceful owner's cell. Preserve neutral units'
      // contesting presence on active owners' land, however.
      if (!owner || !activeOwners.has(owner) || !withinRange(unit.x - (x + .5) * CELL, unit.y - (y + .5) * CELL, .65, .65 * .65)) continue;
      const previous = claims.get(cell);
      claims.set(cell, previous === undefined || previous === own ? own : -1);
    }
  }
  // Presence is evaluated simultaneously, including defending units. Array
  // order cannot decide which side owns contested ground.
  for (const [cell, claim] of claims) {
    const owner = game.territory[cell];
    if (claim > 0 && owner !== claim && canOccupy(game, idAt(claim)!, idAt(owner)!)) {
      game.territory[cell] = claim; changedCells.push(cell);
    }
  }
  if (changedCells.length) {
    game.revision++;
    updateWorldFrontCells(game, changedCells);
  }
  for (const city of game.cities) {
    const foes = relations.get(city.owner);
    if (!foes?.size && !game.countries[city.owner].capitulated) { city.capturing = null; city.progress = 0; continue; }
    let invader: string | undefined, contested = false, defenders = false;
    for (const unit of near.around(city, 1, undefined, "troops")) {
      if (unit.country === city.owner) defenders = true;
      else if (canOccupy(game, unit.country, city.owner)) {
        if (invader && invader !== unit.country) contested = true;
        else invader = unit.country;
      }
    }
    if (!invader) { city.capturing = null; city.progress = 0; continue; }
    if (contested || defenders) continue;
    if (city.capturing !== invader) { city.capturing = invader; city.progress = 0; }
    city.progress += dt;
    if (city.progress + 1e-6 < CAPTURE_SECONDS) continue;
    const previousOwner = city.owner;
    delete city.recruit;
    city.owner = invader; city.progress = 0; city.capturing = null; city.production = 0;
    event(game, `${metadata.get(city.owner)!.name}, ${city.name} şehrini ele geçirdi.`, "capture", [previousOwner, invader]);
  }
}

type WorldGroups = { army: Map<string, WorldUnit[]>; cities: Map<string, WorldCity[]> };
function countryGroups(game: WorldGame): WorldGroups {
  const army = new Map<string, WorldUnit[]>(), cities = new Map<string, WorldCity[]>();
  for (const unit of game.units) { let list = army.get(unit.country); if (!list) army.set(unit.country, list = []); list.push(unit); }
  for (const city of game.cities) { let list = cities.get(city.owner); if (!list) cities.set(city.owner, list = []); list.push(city); }
  return { army, cities };
}


export function worldLogistics(game: WorldGame, country: string) {
  return { used: game.units.reduce((sum, unit) => sum + (unit.country === country ? units[unit.kind].supply : 0), 0),
    capacity: game.cities.filter(city => city.owner === country).length * 5 };
}
export function setWorldProduction(game: WorldGame, country: string, cityId: string, recruit: Kind | "auto"): boolean {
  if (game.result || !isHumanCountry(game, country) || (recruit !== "auto" && !Object.hasOwn(units, recruit))) return false;
  const city = game.cities.find(city => city.id === cityId && city.owner === country);
  if (!city) return false;
  if (recruit === "auto") delete city.recruit; else city.recruit = recruit;
  return true;
}
const cityRecruitKind = (city: WorldCity): Kind => city.recruit ?? (cityIndices.get(city.id)! % 5 === 0 ? "heavy" : "light");
const recruitableCity = (game: WorldGame, country: string, city: WorldCity): boolean => {
  const point = worldRecruitmentPoint(game, country, city);
  return Boolean(point && worldPositionSupplied(game, country, point));
};
type RecruitmentRequest = { slot: number; kind: Kind; source: WorldCity; city?: WorldCity };
const RECRUITMENT_SLOTS = cities.length + 2;

function recruitmentRequests(game: WorldGame, country: string, land: readonly WorldCity[], rankRear = true): RecruitmentRequest[] {
  const state = game.countries[country], requests: RecruitmentRequest[] = [];
  const local = land.filter(city => recruitableCity(game, country, city));
  for (const city of local) if (city.production + 1e-6 >= CITY_PRODUCTION) {
    const slot = cityIndices.get(city.id)!;
    requests.push({ slot, kind: cityRecruitKind(city), source: city, city });
  }
  const support = (["artillery", "aircraft"] as const).filter(kind => state[kind] + 1e-6 >= SUPPORT_INTERVALS[kind]);
  if (local.length && support.length) {
    const enemies = rankRear ? game.units.filter(unit => unit.hp > 0 && warBetween(game, country, unit.country) && worldUnitVisible(game, country, unit)) : [];
    let rear: WorldCity | undefined;
    if (!enemies.length) rear = local.find(city => city.id === metadata.get(country)!.capital) ?? local[0];
    else {
      const scored = local.map(city => ({ city, depth: enemies.reduce((best, unit) => Math.min(best, distance(city, unit)), Infinity) }));
      const safe = scored.filter(item => item.depth >= 8).sort((a, b) => a.depth - b.depth || a.city.id.localeCompare(b.city.id));
      rear = safe[0]?.city ?? scored.sort((a, b) => b.depth - a.depth || a.city.id.localeCompare(b.city.id))[0].city;
    }
    for (const kind of support) requests.push({ slot: cities.length + (kind === "aircraft" ? 1 : 0), kind, source: rear });
  }
  const cursor = state.productionCursor ?? 0;
  return requests.sort((a, b) => (a.slot - cursor + RECRUITMENT_SLOTS) % RECRUITMENT_SLOTS -
    (b.slot - cursor + RECRUITMENT_SLOTS) % RECRUITMENT_SLOTS);
}

type RecruitmentProtection = { ground: WorldCity | undefined; groundCost: number; artillery: boolean; supply: number; slots: number };

/** Keep the first feasible city recruit and artillery battery reachable before
 * ten-second aircraft fill the shared world. This reserves capacity, not troops
 * or money: captured/blocked cities and newly insufficient supply release it. */
function recruitmentProtection(game: WorldGame, country: string, local: readonly WorldCity[], used: number, capacity: number): RecruitmentProtection {
  const state = game.countries[country], milestones = state.recruitmentMilestones ?? 0;
  let ground: WorldCity | undefined, groundCost = 0;
  if (!state.capitulated && !(milestones & 1)) for (const city of local) {
    const kind = cityRecruitKind(city);
    if (kind !== "light" && kind !== "heavy") continue;
    const cost = units[kind].supply;
    if (used + cost <= capacity && (!ground || cost < groundCost || cost === groundCost && city.id < ground.id)) {
      ground = city; groundCost = cost;
    }
  }
  const artillery = !state.capitulated && local.length > 0 && !(milestones & 2) && used + groundCost + units.artillery.supply <= capacity;
  return { ground, groundCost, artillery, supply: groundCost + (artillery ? units.artillery.supply : 0),
    slots: Number(Boolean(ground)) + Number(artillery) };
}

function preferredRequest(requests: readonly RecruitmentRequest[], protection: RecruitmentProtection): RecruitmentRequest | undefined {
  return requests.find(request => request.city) ||
    (protection.artillery && requests.find(request => request.kind === "artillery")) || requests[0];
}

function recruitmentWait(game: WorldGame, request: RecruitmentRequest, used: number, capacity: number,
  protection: RecruitmentProtection, reservedSlots: number): "world-limit" | "supply" | "reserved" | null {
  if (game.units.length >= MAX_WORLD_UNITS) return "world-limit";
  const cost = units[request.kind].supply;
  if (used + cost > capacity) return "supply";
  // A ready city's actual capacity is sufficient. Opening support reservations
  // must never take its place or block a different affordable city.
  if (request.city) return null;
  const artillery = request.kind === "artillery" && protection.artillery;
  const remainingSupply = protection.supply - (artillery ? units.artillery.supply : 0);
  if (used + cost + remainingSupply > capacity) return "reserved";
  // Protected requests still take scarce real vacancies in legacy full worlds;
  // unfulfilled reservations cannot deadlock one another when space is tight.
  if (!artillery && MAX_WORLD_UNITS - game.units.length <= reservedSlots) return "reserved";
  return null;
}

function feasibleRequest(game: WorldGame, requests: readonly RecruitmentRequest[], used: number, capacity: number,
  protection: RecruitmentProtection, reservedSlots: number, citiesOnly?: boolean): RecruitmentRequest | undefined {
  return preferredRequest(requests.filter(request => (citiesOnly === undefined || Boolean(request.city) === citiesOnly) &&
    !recruitmentWait(game, request, used, capacity, protection, reservedSlots)), protection);
}

export function worldProductionSummary(game: WorldGame, country: string) {
  const state = game.countries[country], land = game.cities.filter(city => city.owner === country);
  const logistics = worldLogistics(game, country);
  const readyCities = land.filter(city => city.production + 1e-6 >= CITY_PRODUCTION).length;
  const requests = recruitmentRequests(game, country, land, false);
  const local = land.filter(city => recruitableCity(game, country, city));
  const protection = recruitmentProtection(game, country, local, logistics.used, logistics.capacity);
  const possible = requests.filter(request => units[request.kind].supply <= logistics.capacity);
  let reservedSlots = 0;
  if (possible.length) {
    const groups = countryGroups(game);
    for (const other of countries) {
      const owned = groups.cities.get(other.id) ?? [], local = owned.filter(city => recruitableCity(game, other.id, city));
      const used = (groups.army.get(other.id) ?? []).reduce((sum, unit) => sum + units[unit.kind].supply, 0);
      reservedSlots += recruitmentProtection(game, other.id, local, used, owned.length * 5).slots;
    }
  }
  const next = feasibleRequest(game, possible, logistics.used, logistics.capacity, protection, reservedSlots) ?? preferredRequest(possible, protection);
  const ready = readyCities > 0 || state.artillery + 1e-6 >= SUPPORT_INTERVALS.artillery || state.aircraft + 1e-6 >= SUPPORT_INTERVALS.aircraft;
  const reason = state.capitulated ? "capitulated" : !land.length ? "no-cities" : !ready ? "recruiting"
    : !next ? land.some(city => worldRecruitmentPoint(game, country, city)) ? "supply-link" : "occupied" : recruitmentWait(game, next, logistics.used, logistics.capacity, protection, reservedSlots) ?? "ready";
  return { reason, readyCities, worldUsed: game.units.length, worldLimit: MAX_WORLD_UNITS,
    nextKind: next?.kind ?? null, neededSupply: next ? units[next.kind].supply : 0,
    cityIn: land.length ? Math.max(0, Math.ceil(CITY_PRODUCTION - Math.max(...land.map(city => city.production)))) : 0,
    ...logistics };
}

function production(game: WorldGame, dt: number, groups: WorldGroups) {
  const active = new Map<number, { id: string; land: WorldCity[]; local: WorldCity[]; capacity: number; used: number;
    requests: RecruitmentRequest[]; protection: RecruitmentProtection }>();
  let reservedSlots = 0;
  for (let index = 0; index < countries.length; index++) {
    const id = countries[index].id, state = game.countries[id], land = groups.cities.get(id) ?? [];
    // Legacy budget data stays inert. All ready clocks remain full while waiting.
    state.shortage = 0;
    if (state.capitulated || !land.length) continue;
    for (const kind of ["artillery", "aircraft"] as const) state[kind] = Math.min(SUPPORT_INTERVALS[kind], state[kind] + dt);
    for (const city of land) city.production = Math.min(CITY_PRODUCTION, city.production + dt);
    if (game.units.length >= MAX_WORLD_UNITS) continue;
    const capacity = land.length * 5, used = (groups.army.get(id) ?? []).reduce((sum, unit) => sum + units[unit.kind].supply, 0);
    const local = land.filter(city => recruitableCity(game, id, city));
    const protection = recruitmentProtection(game, id, local, used, capacity); reservedSlots += protection.slots;
    active.set(index, { id, land, local, capacity, used, protection,
      requests: recruitmentRequests(game, id, local, false).filter(request => units[request.kind].supply <= capacity) });
  }
  // Every country gets a chance at ready city recruitment before any national
  // support. Saved country/city cursors keep scarce vacancies rotating fairly.
  while (game.units.length < MAX_WORLD_UNITS) {
    let recruited = false;
    const start = game.productionCursor ?? 0;
    for (const citiesOnly of [true, false]) {
      for (let offset = 0; offset < countries.length; offset++) {
        const index = (start + offset) % countries.length, queue = active.get(index);
        const request = queue && feasibleRequest(game, queue.requests, queue.used, queue.capacity, queue.protection, reservedSlots, citiesOnly);
        if (!queue || !request) continue;
        // Tactical rear-city ranking is only needed when a support army can
        // actually spawn, not every step while supply or the world limit is full.
        const source = request.city ?? recruitmentRequests(game, queue.id, queue.land).find(item => item.slot === request.slot)?.source;
        const requestIndex = queue.requests.indexOf(request);
        if (!source) { queue.requests.splice(requestIndex, 1); continue; }
        const unit = spawn(game, queue.id, request.kind, source);
        if (!unit) { queue.requests.splice(requestIndex, 1); continue; }
        queue.requests.splice(requestIndex, 1); queue.used += units[request.kind].supply;
        if (request.city) request.city.production = 0;
        else if (request.kind === "artillery" || request.kind === "aircraft") game.countries[queue.id][request.kind] = 0;
        const milestone = request.kind === "light" || request.kind === "heavy" ? 1 : request.kind === "artillery" ? 2 : 0;
        if (milestone) game.countries[queue.id].recruitmentMilestones = (game.countries[queue.id].recruitmentMilestones ?? 0) | milestone;
        const before = queue.protection.slots;
        queue.protection = recruitmentProtection(game, queue.id, queue.local, queue.used, queue.capacity);
        reservedSlots += queue.protection.slots - before;
        game.countries[queue.id].productionCursor = (request.slot + 1) % RECRUITMENT_SLOTS;
        game.productionCursor = (index + 1) % countries.length;
        recruited = true;
        break;
      }
      if (recruited) break;
    }
    if (!recruited) break;
  }
}

export function stepWorld(game: WorldGame, dt: number, flashes: WorldFlash[] = []): void {
  if (game.result || !Number.isFinite(dt) || dt <= 0 || dt > .25) return;
  const previousCities = game.cities.map(city => city.owner);
  if (resolveWorldCapitulations(game).length || worldHumanCountries(game).some(id => game.countries[id].capitulated)) finishWorld(game);
  if (game.result) { recordWorldCityChanges(game, previousCities); cleanWorldGroups(game); return; }
  game.elapsed += dt;
  tickTreaties(game);
  const month = Math.floor((game.elapsed + 1e-6) / MONTH_SECONDS);
  if (month > game.month) { game.month = month; monthlyWars(game); }
  const groups = countryGroups(game);
  invalidateWorldVisibility(game);
  let plans = 0;
  const hooks = { move: (unit: WorldUnit, point: Point) => {
    if (plans >= 4) return false;
    plans++; return moveOrder(game, unit, point);
  }, remainingPlans: () => 4 - plans,
    allowed: (country: string) => allowed(game, country),
    visible: (country: string, unit: WorldUnit) => worldUnitVisible(game, country, unit),
    supplied: (unit: WorldUnit) => worldSupplied(game, unit) };
  const ai = () => runWorldAI(game, { ...hooks, managed: (unit: WorldUnit) => Boolean(groupForUnit(game, unit.id)) });
  // Group retries and normal AI slices both repeat every three seconds.
  // Alternate whole blocks, not steps: even-length AI slices can otherwise
  // repeatedly lose the same phase. Elapsed time also preserves save parity.
  if (Math.floor((game.elapsed + 1e-6) / 3) % 2) { ai(); updateArmyGroups(game, hooks); }
  else { updateArmyGroups(game, hooks); ai(); }
  production(game, dt, groups);
  for (const unit of game.units) {
    if (unit.kind === "aircraft") unit.hp -= AIRCRAFT_DECAY * dt;
    if (unit.hp > 0) walk(game, unit, dt);
  }
  removeDead(game);
  invalidateWorldVisibility(game);
  updateWorldReadiness(game, dt, unit => worldSupplied(game, unit));
  // Shooting does not move armies. Reuse this index for surviving occupiers and
  // city capture instead of rebuilding 600 buckets a second time every step.
  const nearby = game.wars.length || countries.some(country => game.countries[country.id].capitulated) ? new Nearby(game.units) : undefined;
  shoot(game, dt, flashes, nearby); removeDead(game); occupation(game, dt, nearby);
  if (Math.floor(game.elapsed - dt + 1e-6) < Math.floor(game.elapsed + 1e-6)) resolveWorldPockets(game);
  resolveWorldCapitulations(game);
  cleanWorldGroups(game);
  recordWorldCityChanges(game, previousCities);
  finishWorld(game);
}

function finishWorld(game: WorldGame): void {
  const hostAlive = countryAlive(game, game.player);
  if (game.humanCountries?.length === 2) {
    const guest = game.humanCountries.find(country => country !== game.player)!;
    const guestAlive = countryAlive(game, guest);
    if (!hostAlive || !guestAlive) game.result = hostAlive ? "won" : guestAlive ? "lost" : "draw";
  } else if (!hostAlive) game.result = "lost";
  else if (game.cities.every(city => city.owner === game.player)) game.result = "won";
}

const dateFormat = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
export function summaryWorld(game: WorldGame, selection: ReadonlySet<number> = new Set(), viewCountry = game.player) {
  if (!metadata.has(viewCountry)) throw new Error("Geçersiz ülke");
  const army = game.units.filter(unit => unit.country === viewCountry), chosen = army.filter(unit => selection.has(unit.id));
  const state = game.countries[viewCountry], ownCities = game.cities.filter(city => city.owner === viewCountry);
  const people = (unit: WorldUnit) => Math.max(0, Math.min(SOLDIERS_PER_ARMY, Math.ceil(unit.hp / units[unit.kind].hp * SOLDIERS_PER_ARMY)));
  const month = game.month, days = new Date(Date.UTC(1936, month + 1, 0)).getUTCDate();
  const monthProgress = Math.max(0, game.elapsed - month * MONTH_SECONDS);
  const day = 1 + Math.min(days - 1, Math.floor(monthProgress / MONTH_SECONDS * days));
  return { time: Math.floor(game.elapsed), date: dateFormat.format(new Date(Date.UTC(1936, month, day))), month,
    monthIn: Math.max(0, Math.ceil(MONTH_SECONDS - monthProgress)),
    ...worldLogistics(game, viewCountry), cityCount: ownCities.length, armyCount: army.length, selectedCount: chosen.length,
    selectedSoldiers: chosen.reduce((sum, unit) => sum + people(unit), 0), soldiers: army.reduce((sum, unit) => sum + people(unit), 0),
    fallen: state.losses * SOLDIERS_PER_ARMY + army.reduce((sum, unit) => sum + SOLDIERS_PER_ARMY - people(unit), 0),
    artillery: army.filter(unit => unit.kind === "artillery").length, aircraft: army.filter(unit => unit.kind === "aircraft").length,
    aircraftIn: Math.ceil(SUPPORT_INTERVALS.aircraft - state.aircraft), artilleryIn: Math.ceil(SUPPORT_INTERVALS.artillery - state.artillery),
    production: worldProductionSummary(game, viewCountry),
    capturedCities: state.capturedCities ?? 0, lostCities: state.lostCities ?? 0, successfulPockets: state.successfulPockets ?? 0,
    wars: Array.from(diplomacy(game).foes.get(viewCountry)!),
    result: game.humanCountries?.length === 2 && viewCountry !== game.player && isHumanCountry(game, viewCountry)
      ? game.result === "won" ? "lost" as const : game.result === "lost" ? "won" as const : game.result : game.result };
}
