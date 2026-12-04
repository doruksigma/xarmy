import { units } from "../config";
import type { Kind } from "../config";
import { terrainAt } from "./geography";
import type { WorldGame, WorldUnit } from "./types";
import { isWorldEmbarked } from "./transport-state";

export const WORLD_ARTILLERY_TARGET_LIMIT = 5;
export const WORLD_ENTRENCH_SECONDS = 20;
export const WORLD_ENTRENCH_REDUCTION = .25;
export const WORLD_EXPERIENCE_BONUS = .15;
export const WORLD_COMBAT_RECOVERY_DELAY = 8;
/** Fragile combat support, with the same full-health natural flight lifetime. */
export const WORLD_AIRCRAFT_DECAY = .03;
export const WORLD_GROUND_AIR_DAMAGE = .8;
const WORLD_MORALE_RECOVERY = .8;
const WORLD_COMBAT_FATIGUE = .35;
const WORLD_UNSUPPLIED_FATIGUE = 2;
const artillery = Object.freeze({ ...units.artillery, damage: 18, cooldown: 12 });
const aircraft = Object.freeze({ ...units.aircraft, hp: 30, damage: 6, range: 2.6, cooldown: 16 });

/** World-only balance; the classic maps retain their published unit rules. */
export function worldUnitStats(kind: Kind) { return kind === "artillery" ? artillery : kind === "aircraft" ? aircraft : units[kind]; }

/** Version-one campaigns used the classic 100-HP aircraft scale. Preserve
 * every surviving plane's health fraction exactly once; loading never heals
 * losses or grants older campaigns tougher planes than new campaigns. */
export function migrateWorldAircraftHealth(game: WorldGame): void {
  if (game.aircraftBalance === 1) return;
  for (const unit of game.units) if (unit.kind === "aircraft") unit.hp *= aircraft.hp / units.aircraft.hp;
  game.aircraftBalance = 1;
}

export const WORLD_UNIT_ROLES: Readonly<Record<Kind, string>> = Object.freeze({
  light: "Hafif piyade: hızlı ilerler, şehir ele geçirir ve ormanda zırhlılardan daha rahat savaşır.",
  heavy: "Zırhlı: açık arazide güçlü ve dayanıklıdır; orman, dağ ve bataklıkta hareketi ve saldırısı zayıflar.",
  artillery: "Topçu: geriden, 12 saniyede bir en fazla 5 kara ordusuna 18 temel hasar verir. Canı azdır; tam güçlü bir orduyu tek salvoda yok edemez.",
  aircraft: "Uçak: 30 canı vardır; 16 saniyede bir en fazla 2 kara ordusuna 6 temel hasar verir. Kara ateşine karşı kırılgandır. Uçuşta gücü yavaşça azalır; bağlı bir dost üsse ihtiyaç duyar.",
});

const bounded = (value: number | undefined, fallback: number, max: number) =>
  Number.isFinite(value) ? Math.max(0, Math.min(max, value!)) : fallback;

/** Extra armor difficulty is applied on top of the map's ordinary movement
 * cost. Morale affects firepower, never the deterministic path geometry. */
export function worldTerrainMovementFactor(unit: WorldUnit, terrain = terrainAt(unit)): number {
  if (unit.kind !== "heavy") return 1;
  return terrain === "forest" ? .75 : terrain === "mountain" ? .7 : terrain === "marsh" ? .65 : terrain === "urban" ? .9 : 1;
}

/** Damage of one valid hit. Target acquisition, line of sight and simultaneous
 * HP application stay in the engine; this function cannot modify either army. */
export function worldAttackDamage(attacker: WorldUnit, victim: WorldUnit, terrain: string = terrainAt(victim)): number {
  if (attacker.hp <= 0 || victim.hp <= 0 || attacker.country === victim.country || isWorldEmbarked(attacker)) return 0;
  if ((attacker.kind === "artillery" || attacker.kind === "aircraft") && victim.kind === "aircraft") return 0;
  const experience = bounded(attacker.experience, 0, 100), morale = bounded(attacker.morale, 100, 100);
  let terrainFactor = 1;
  if (attacker.kind === "heavy" && victim.kind !== "aircraft") {
    terrainFactor = terrain === "forest" ? .7 : terrain === "mountain" ? .55 : terrain === "marsh" ? .6 : terrain === "urban" ? .8 : 1;
  } else if (attacker.kind === "light" && victim.kind !== "aircraft") terrainFactor = terrain === "mountain" ? .9 : terrain === "marsh" ? .95 : 1;
  else if (attacker.kind === "artillery") terrainFactor = terrain === "forest" ? .9 : terrain === "mountain" ? .85 : 1;
  const fortification = victim.kind === "aircraft" ? 0 : bounded(victim.entrenchment, 0, 1) * WORLD_ENTRENCH_REDUCTION;
  const antiAir = victim.kind === "aircraft" ? WORLD_GROUND_AIR_DAMAGE : 1;
  return worldUnitStats(attacker.kind).damage * (1 + experience / 100 * WORLD_EXPERIENCE_BONUS) *
    (.7 + morale / 100 * .3) * terrainFactor * (1 - fortification) * antiAir;
}

const hitCredits = new WeakMap<WorldGame, { at: number; units: WorldUnit[]; damage: Map<number, number> }>();

/** Call once per victim before the engine applies its combined HP damage.
 * Overkill from simultaneous volleys cannot award repeated full-kill experience.
 * The function records readiness only; it never heals or subtracts HP. */
export function recordWorldHit(game: WorldGame, attacker: WorldUnit, victim: WorldUnit, damage: number): void {
  if (game.result || attacker.country === victim.country || attacker.hp <= 0 || victim.hp <= 0 ||
    !Number.isFinite(damage) || damage <= 0 || !Number.isFinite(game.elapsed)) return;
  let credits = hitCredits.get(game);
  if (!credits || credits.at !== game.elapsed || credits.units !== game.units) {
    credits = { at: game.elapsed, units: game.units, damage: new Map() }; hitCredits.set(game, credits);
  }
  const previous = credits.damage.get(victim.id) ?? 0;
  const effective = Math.max(0, Math.min(damage, victim.hp - previous));
  credits.damage.set(victim.id, previous + effective);
  attacker.lastCombat = victim.lastCombat = Math.max(0, game.elapsed);
  const fraction = effective / worldUnitStats(victim.kind).hp;
  attacker.experience = Math.min(100, bounded(attacker.experience, 0, 100) + fraction * 4);
  victim.experience = Math.min(100, bounded(victim.experience, 0, 100) + fraction);
  victim.morale = Math.max(0, bounded(victim.morale, 100, 100) - fraction * 30);
}

/** Readiness uses simulation seconds. Rest restores morale only; all combat
 * casualties and natural aircraft HP loss remain permanent. */
export function updateWorldReadiness(game: WorldGame, dt: number, supplied: (unit: WorldUnit) => boolean): void {
  if (game.result || !Number.isFinite(dt) || dt <= 0 || !Number.isFinite(game.elapsed)) return;
  const start = game.elapsed - dt;
  for (const unit of game.units) {
    if (unit.hp <= 0) continue;
    const connected = supplied(unit), lastCombat = unit.lastCombat;
    const combatStart = Math.max(start, lastCombat ?? game.elapsed), combatEnd = Math.min(game.elapsed,
      (lastCombat ?? start - WORLD_COMBAT_RECOVERY_DELAY) + WORLD_COMBAT_RECOVERY_DELAY);
    const fighting = Number.isFinite(combatStart + combatEnd) ? Math.max(0, combatEnd - combatStart) : 0;
    const morale = bounded(unit.morale, 100, 100);
    if (!connected) unit.morale = Math.max(0, morale - fighting * WORLD_COMBAT_FATIGUE - dt * WORLD_UNSUPPLIED_FATIGUE);
    else {
      // Apply the time segments in order: recovery that reaches 100 before
      // combat cannot cancel later fatigue. This also keeps larger valid
      // simulation steps equivalent to their fixed-step subdivisions.
      const before = fighting ? Math.max(0, combatStart - start) : dt;
      const after = Math.max(0, dt - before - fighting);
      const rested = Math.min(100, morale + before * WORLD_MORALE_RECOVERY);
      unit.morale = Math.min(100, Math.max(0, rested - fighting * WORLD_COMBAT_FATIGUE) + after * WORLD_MORALE_RECOVERY);
    }
    if (unit.kind === "aircraft" || isWorldEmbarked(unit)) { unit.entrenchment = 0; unit.entrenching = false; continue; }
    if (unit.entrenching && unit.waypoint >= unit.path.length) {
      unit.entrenchment = Math.min(1, bounded(unit.entrenchment, 0, 1) + dt / WORLD_ENTRENCH_SECONDS);
    }
  }
}

/** Entrenchment is an explicit independent order and cannot partially apply a
 * mixed enemy/aircraft selection or override another online player's armies. */
export function setWorldEntrenchment(game: WorldGame, ids: readonly number[], country: string, enabled: boolean): boolean {
  if (game.result || typeof enabled !== "boolean" || !game.countries[country] || game.countries[country].capitulated ||
    !(game.humanCountries ? game.humanCountries.includes(country) : game.player === country) || !Array.isArray(ids) || !ids.length || ids.length > 600 ||
    !ids.every(id => Number.isSafeInteger(id) && id > 0)) return false;
  const wanted = new Set(ids), chosen = game.units.filter(unit => wanted.has(unit.id));
  if (chosen.length !== wanted.size || chosen.some(unit => unit.country !== country || unit.hp <= 0 || unit.kind === "aircraft" || isWorldEmbarked(unit))) return false;
  for (const unit of chosen) {
    unit.entrenching = enabled;
    if (enabled) {
      delete unit.transport;
      unit.stance = "manual"; unit.groupPaused = true; unit.order = { mode: "hold" };
      unit.path = []; unit.waypoint = 0; unit.replan = 0; unit.nextOrder = game.elapsed;
    } else unit.entrenchment = 0;
  }
  return true;
}
