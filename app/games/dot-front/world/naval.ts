import type { Point } from "../config";
import { CELL, countryIndexById, isWorldLand, ownerAt, worldLineClear, worldMovementCost, worldPath } from "./geography";
import { coastalAccess, isWorldSea, landingAccess, waterLineClear, waterPath } from "./naval-geography";
import { worldTerrainMovementFactor, worldUnitStats } from "./combat";
import { isWorldEmbarked } from "./transport-state";
import type { WorldGame, WorldTransport, WorldUnit } from "./types";

export const WORLD_TRANSPORT_SPEED = .32;
export const WORLD_COASTAL_CITY_REACH = 3;
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
type NavalPlan = { transport: WorldTransport; path: Point[] };

function seaDestination(game: WorldGame, target: Point, from: Point, legal: ReadonlySet<number>) {
  if (isWorldSea(target, game.territory)) return { goal: { ...target } };
  if (!isWorldLand(target, game.territory, legal)) return null;
  // A coastal landing is followed by an ordinary land march. The local search
  // cannot choose a shore across another country or a different lake/ocean.
  const landing = landingAccess(target, game.territory, legal, 16, from);
  return landing ? { goal: landing.water, landing: landing.land, landingBerth: landing.water } : null;
}

/** Only an explicit movement order starts a voyage. No teleportation, spawn
 * purchase or new unit is involved: the same formation first visits its city. */
export function planWorldTransport(game: WorldGame, unit: WorldUnit, target: Point, legal: ReadonlySet<number>): NavalPlan | null {
  if (unit.kind === "aircraft") return null;
  if (!isWorldSea(target, game.territory) && !isWorldLand(target, game.territory, legal)) return null;
  if (isWorldEmbarked(unit)) {
    const old = unit.transport!, onWater = isWorldSea(unit, game.territory);
    if (!onWater && old.phase === "land") return null;
    const from = onWater ? unit : old.berth;
    const destination = seaDestination(game, target, from, legal); if (!destination) return null;
    const route = waterPath(from, destination.goal, game.territory); if (!route.length) return null;
    const transport: WorldTransport = { ...old, phase: "sea", target: { ...target } };
    delete transport.landing; delete transport.landingBerth;
    if (destination.landing && destination.landingBerth) {
      transport.landing = destination.landing; transport.landingBerth = destination.landingBerth;
    }
    return { transport, path: onWater ? route : [{ ...old.berth }, ...route] };
  }
  const own = countryIndexById.get(unit.country); if (!own) return null;
  const ownLand = new Set([own]);
  const candidates = game.cities.filter(city => city.owner === unit.country)
    .sort((a, b) => distance(unit, a) - distance(unit, b) || a.id.localeCompare(b.id));
  for (const city of candidates) {
    const access = coastalAccess(city, game.territory, ownLand, WORLD_COASTAL_CITY_REACH);
    if (!access) continue;
    const destination = seaDestination(game, target, access.water, legal);
    if (!destination || !waterPath(access.water, destination.goal, game.territory).length) continue;
    const anchor = access.landPath[0] ?? access.land;
    const approach = worldLineClear(unit, anchor, game.territory, legal) ? [{ x: anchor.x, y: anchor.y }] : worldPath(unit, anchor, game.territory, legal);
    if (!approach.length && distance(unit, anchor) > .1) continue;
    return { transport: { phase: "city", cityId: city.id, coast: access.land, berth: access.water,
      target: { ...target }, ...(destination.landing ? { landing: destination.landing, landingBerth: destination.landingBerth } : {}) },
      path: approach.length ? approach : [{ ...anchor }] };
  }
  return null;
}

export function startWorldTransport(unit: WorldUnit, plan: NavalPlan, now: number): void {
  unit.transport = plan.transport; unit.path = plan.path; unit.waypoint = 0;
  unit.order = { mode: "move", point: { ...plan.transport.target } };
  unit.stance = "manual"; unit.entrenching = false; unit.entrenchment = 0; unit.groupPaused = true;
  unit.replan = now + 3;
}

/** Holding on water keeps the boat, and never changes its side or its kind. */
export function holdWorldTransport(game: WorldGame, unit: WorldUnit): void {
  if (!unit.transport) return;
  if (isWorldSea(unit, game.territory)) {
    unit.transport.phase = "afloat"; unit.transport.target = { x: unit.x, y: unit.y };
    delete unit.transport.landing; delete unit.transport.landingBerth;
  } else delete unit.transport;
  unit.order = { mode: "hold" }; unit.path = []; unit.waypoint = 0;
  unit.stance = "manual"; unit.entrenching = false; unit.entrenchment = 0;
}

function transitionClear(from: Point, to: Point, a: Point, b: Point): boolean {
  // The only permitted land/water crossing is this exact adjacent shoreline
  // segment, even for a saved fractional position halfway through boarding.
  const length = distance(a, b);
  const on = (point: Point) => Math.abs(distance(a, point) + distance(point, b) - length) <= 1e-7;
  return length <= CELL + 1e-7 && on(from) && on(to);
}

function nextPhase(game: WorldGame, unit: WorldUnit, legal: ReadonlySet<number>): Point | null {
  const trip = unit.transport!;
  if (trip.phase === "city") {
    const city = game.cities.find(city => city.id === trip.cityId);
    if (city?.owner !== unit.country) { holdWorldTransport(game, unit); return null; }
    const route = worldPath(unit, trip.coast, game.territory, legal);
    if (!route.length && distance(unit, trip.coast) > .1) { holdWorldTransport(game, unit); return null; }
    trip.phase = "coast"; unit.path = route.length ? route : [{ ...trip.coast }]; unit.waypoint = 0;
  } else if (trip.phase === "coast") {
    const city = game.cities.find(city => city.id === trip.cityId);
    if (city?.owner !== unit.country || ownerAt(game.territory, trip.coast) !== countryIndexById.get(unit.country)) {
      holdWorldTransport(game, unit); return null;
    }
    if (trip.landing && !isWorldLand(trip.landing, game.territory, legal)) { holdWorldTransport(game, unit); return null; }
    const route = waterPath(trip.berth, trip.landingBerth ?? trip.target, game.territory);
    if (!route.length) { holdWorldTransport(game, unit); return null; }
    trip.phase = "sea"; unit.path = [{ ...trip.berth }, ...route]; unit.waypoint = 0;
  } else if (trip.phase === "sea") {
    if (trip.landing && trip.landingBerth) {
      if (!isWorldLand(trip.landing, game.territory, legal)) { holdWorldTransport(game, unit); return null; }
      trip.phase = "land"; unit.path = [{ ...trip.landing }]; unit.waypoint = 0;
    } else holdWorldTransport(game, unit);
  } else if (trip.phase === "land") {
    const destination = { ...trip.target }; delete unit.transport;
    unit.path = []; unit.waypoint = 0; unit.order = { mode: "hold" }; unit.pocketed = false;
    return destination;
  }
  return null;
}

/** Returns the inland destination only after physically completing landing. */
export function walkWorldTransport(game: WorldGame, unit: WorldUnit, dt: number, legal: ReadonlySet<number>): Point | null {
  if (!unit.transport || unit.transport.phase === "afloat") return null;
  const embarked = isWorldEmbarked(unit);
  let budget = (embarked ? WORLD_TRANSPORT_SPEED : worldUnitStats(unit.kind).speed * worldTerrainMovementFactor(unit) / worldMovementCost(unit)) * dt;
  for (let count = 0; count < 12 && budget > 1e-9 && unit.transport; count++) {
    const trip = unit.transport;
    if ((trip.phase === "city" || trip.phase === "coast") && game.cities.find(city => city.id === trip.cityId)?.owner !== unit.country) {
      holdWorldTransport(game, unit); break;
    }
    const next = unit.path[unit.waypoint];
    if (!next) {
      const landed = nextPhase(game, unit, legal); if (landed) return landed;
      if (!unit.transport || !unit.path.length) break;
      continue;
    }
    const length = distance(unit, next), take = Math.min(length, budget);
    const point = length ? { x: unit.x + (next.x - unit.x) * take / length, y: unit.y + (next.y - unit.y) * take / length } : next;
    const clear = trip.phase === "sea" ? waterLineClear(unit, point, game.territory) ||
      unit.waypoint === 0 && transitionClear(unit, point, trip.coast, trip.berth)
      : trip.phase === "land" ? Boolean(trip.landing && trip.landingBerth && isWorldLand(trip.landing, game.territory, legal) &&
        transitionClear(unit, point, trip.landingBerth, trip.landing))
        : worldLineClear(unit, point, game.territory, legal);
    if (!clear) { holdWorldTransport(game, unit); break; }
    unit.x = point.x; unit.y = point.y; unit.entrenchment = 0; unit.pocketed = false; budget -= take;
    if (length <= take + 1e-8) unit.waypoint++; else break;
  }
  return null;
}
