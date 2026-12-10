import { dist } from "../config";
import { worldUnitStats } from "./combat";
import { warBetween } from "./engine";
import { WORLD_WIDTH } from "./geography";
import { isWorldEmbarked } from "./transport-state";
import type { WorldFlash, WorldGame, WorldUnit } from "./types";
import { visibleWorldUnits } from "./visibility";

/** The renderer retains at most 80 flashes. Never reconstruct thousands of
 * unseen cosmetic shots on the guest's main thread after a synchronized salvo.
 * This bounds attempted searches, including shots with no remaining target. */
export const MAX_GUEST_SHOT_SEARCHES = 80;
export const MAX_GUEST_TARGET_CHECKS = 8192;
const BIN = 8, COLUMNS = Math.ceil(WORLD_WIDTH / BIN) + 2;

/** Guest presentation only: health, cooldowns and combat remain authoritative.
 * Build local target buckets once, then find the nearest eligible target without
 * sorting the whole world for every firing army. Hidden armies never enter this
 * index, and no old positions or guessed shots mutate the simulation. */
export function guestWorldShots(game: WorldGame, viewer: string,
  previousCooldowns: ReadonlyMap<number, number>): WorldFlash[] {
  const visible = visibleWorldUnits(game, viewer), shooters: WorldUnit[] = [];
  for (const unit of visible) {
    if (isWorldEmbarked(unit)) continue;
    const previous = previousCooldowns.get(unit.id);
    if (previous === undefined || unit.cooldown <= previous + 1e-6) continue;
    shooters.push(unit);
    if (shooters.length === MAX_GUEST_SHOT_SEARCHES) break;
  }
  if (!shooters.length) return [];
  const bins = new Map<string, Map<number, WorldUnit[]>>();
  for (const unit of visible) {
    let country = bins.get(unit.country);
    if (!country) { country = new Map(); bins.set(unit.country, country); }
    const key = Math.floor(unit.y / BIN) * COLUMNS + Math.floor(unit.x / BIN);
    let bucket = country.get(key);
    if (!bucket) { bucket = []; country.set(key, bucket); }
    bucket.push(unit);
  }
  const enemies = new Map<string, Map<number, WorldUnit[]>[]>(), shots: WorldFlash[] = [];
  let checks = 0;
  for (const unit of shooters) {
    let targets = enemies.get(unit.country);
    if (!targets) {
      targets = [...bins].filter(([country]) => warBetween(game, unit.country, country)).map(([, buckets]) => buckets);
      enemies.set(unit.country, targets);
    }
    const range = worldUnitStats(unit.kind).range, support = unit.kind === "aircraft" || unit.kind === "artillery";
    const left = Math.max(0, Math.floor((unit.x - range - 1e-10) / BIN)), right = Math.floor((unit.x + range + 1e-10) / BIN);
    const top = Math.max(0, Math.floor((unit.y - range - 1e-10) / BIN)), bottom = Math.floor((unit.y + range + 1e-10) / BIN);
    let target: WorldUnit | undefined, nearest = Infinity;
    search: for (const country of targets) for (let row = top; row <= bottom; row++) for (let col = left; col <= right; col++) {
      for (const other of country.get(row * COLUMNS + col) ?? []) {
        checks++;
        if (!(support && other.kind === "aircraft")) {
          const distance = dist(unit, other);
          if (distance <= range && (distance < nearest || distance === nearest && (!target || other.id < target.id))) {
            target = other; nearest = distance;
          }
        }
        if (checks === MAX_GUEST_TARGET_CHECKS) break search;
      }
    }
    if (target) shots.push({ from: { x: unit.x, y: unit.y }, to: { x: target.x, y: target.y }, kind: unit.kind,
      country: unit.country, expires: game.elapsed + .8 });
    // A whole-world pileup must not make even 80 local searches quadratic.
    // This cosmetic fallback may choose the nearest inspected visible target;
    // authoritative damage and every army stay untouched.
    if (checks === MAX_GUEST_TARGET_CHECKS) break;
  }
  return shots;
}
