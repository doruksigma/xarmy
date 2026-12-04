import { units } from "../config";
import { countryIndexById, WORLD_WIDTH, WORLD_HEIGHT } from "./geography";
import { validWorldOptions } from "./options";
import { isWorldEmbarked } from "./transport-state";
import type { WorldGame } from "./types";

const finite = (v: unknown, max = Number.MAX_SAFE_INTEGER): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= max;
const integer = (v: unknown, max = Number.MAX_SAFE_INTEGER): v is number => finite(v, max) && Number.isSafeInteger(v);
const object = (v: unknown): v is Record<string, unknown> => Boolean(v && typeof v === "object" && !Array.isArray(v));
const known = (v: unknown): v is string => typeof v === "string" && countryIndexById.has(v);
const point = (v: unknown) => object(v) && finite(v.x, WORLD_WIDTH) && v.x < WORLD_WIDTH && finite(v.y, WORLD_HEIGHT) && v.y < WORLD_HEIGHT;
const pair = (a: string, b: string) => a < b ? `${a}:${b}` : `${b}:${a}`;

/** Optional tactical fields preserve version-one saves; malformed new state is never silently discarded. */
export function validTacticalState(game: WorldGame): boolean {
  if ("options" in game && !validWorldOptions(game.options)) return false;
  for (const unit of game.units) {
    for (const key of ["experience", "morale"] as const) if (key in unit && !finite(unit[key], 100)) return false;
    if ("entrenchment" in unit && !finite(unit.entrenchment, 1) || "lastCombat" in unit && !finite(unit.lastCombat, game.elapsed + 1e-6)) return false;
    for (const key of ["entrenching", "groupPaused"] as const) if (key in unit && typeof unit[key] !== "boolean") return false;
    if (unit.kind === "aircraft" && unit.transport !== undefined) return false;
    if ((unit.kind === "aircraft" || isWorldEmbarked(unit)) && (unit.entrenching || (unit.entrenchment ?? 0) > 0)) return false;
  }
  for (const city of game.cities) if ("recruit" in city && (typeof city.recruit !== "string" || !Object.hasOwn(units, city.recruit))) return false;
  for (const country of Object.values(game.countries)) for (const key of ["capturedCities", "lostCities", "successfulPockets"] as const) {
    if (key in country && !integer(country[key])) return false;
  }
  if ("nextGroupId" in game && (!integer(game.nextGroupId) || !game.nextGroupId)) return false;
  if ("groups" in game) {
    if (!Array.isArray(game.groups) || game.groups.length > 24) return false;
    const ids = new Set<number>(), members = new Set<number>(), perCountry = new Map<string, number>();
    const living = new Map(game.units.map(unit => [unit.id, unit]));
    for (const group of game.groups) {
      if (!object(group) || !integer(group.id) || !group.id || group.id >= (game.nextGroupId ?? 1) || ids.has(group.id) || !known(group.country) ||
        typeof group.name !== "string" || !group.name.trim() || group.name.length > 32 || /[\u0000-\u001f\u007f]/.test(group.name) ||
        typeof group.color !== "string" || !/^#[\da-f]{6}$/i.test(group.color) ||
        !["defend", "advance", "hold", "retreat", "reserve"].includes(group.order as string) ||
        !Array.isArray(group.ids) || group.ids.length > 600 || !Array.isArray(group.line) || group.line.length > 32 || !finite(group.nextUpdate)) return false;
      for (const p of group.line) if (!point(p)) return false;
      for (const id of group.ids) {
        if (!integer(id) || !id || members.has(id) || living.get(id)?.country !== group.country) return false;
        members.add(id);
      }
      ids.add(group.id); perCountry.set(group.country, (perCountry.get(group.country) ?? 0) + 1);
      if (perCountry.get(group.country)! > 12) return false;
    }
  }
  if ("nextOfferId" in game && (!integer(game.nextOfferId) || !game.nextOfferId)) return false;
  if ("treaties" in game) {
    if (!Array.isArray(game.treaties) || game.treaties.length > 512) return false;
    const seen = new Set<string>();
    for (const treaty of game.treaties) {
      if (!object(treaty) || !["alliance", "nonaggression", "access", "ceasefire"].includes(treaty.kind as string) ||
        !known(treaty.a) || !known(treaty.b) || treaty.a === treaty.b || !finite(treaty.at, game.elapsed + 1e-6) ||
        ("until" in treaty && (!finite(treaty.until) || treaty.until <= treaty.at))) return false;
      const key = `${treaty.kind}:${treaty.kind === "access" ? `${treaty.a}:${treaty.b}` : pair(treaty.a, treaty.b)}`;
      if (seen.has(key)) return false; seen.add(key);
    }
  }
  if ("offers" in game) {
    if (!Array.isArray(game.offers) || game.offers.length > 64) return false;
    const seen = new Set<number>(), pairs = new Set<string>();
    for (const offer of game.offers) {
      if (!object(offer) || !integer(offer.id) || !offer.id || offer.id >= (game.nextOfferId ?? 1) || seen.has(offer.id) ||
        !known(offer.from) || !known(offer.to) || offer.from === offer.to || !["alliance", "nonaggression", "access", "ceasefire", "peace"].includes(offer.kind as string) ||
        !finite(offer.at, game.elapsed + 1e-6) || !finite(offer.expires) || offer.expires <= offer.at) return false;
      const key = `${offer.from}:${offer.to}:${offer.kind}`;
      if (pairs.has(key)) return false; pairs.add(key); seen.add(offer.id);
    }
  }
  return true;
}

/** Called after combat, pockets and capitulation so saves never contain dead group memberships. */
export function cleanWorldGroups(game: WorldGame): void {
  if (!game.groups?.length) return;
  const alive = new Map<number, string>();
  for (const unit of game.units) if (unit.hp > 0) alive.set(unit.id, unit.country);
  // This runs every simulation step. Compact only existing arrays rather than
  // allocating replacement memberships when the army has not changed.
  let keptGroups = 0;
  for (const group of game.groups) {
    if (game.countries[group.country].capitulated) continue;
    let keptMembers = 0;
    for (const id of group.ids) if (alive.get(id) === group.country) group.ids[keptMembers++] = id;
    group.ids.length = keptMembers;
    if (keptMembers) game.groups[keptGroups++] = group;
  }
  game.groups.length = keptGroups;
}

export function recordWorldCityChanges(game: WorldGame, before: readonly string[]): void {
  game.cities.forEach((city, index) => {
    const previous = before[index];
    if (!previous || city.owner === previous) return;
    const loser = game.countries[previous], winner = game.countries[city.owner];
    loser.lostCities = (loser.lostCities ?? 0) + 1;
    winner.capturedCities = (winner.capturedCities ?? 0) + 1;
  });
}
