import { SOLDIERS_PER_ARMY } from "../config";
import type { Kind } from "../config";
import { worldUnitStats } from "./combat";

/** World balance can have a different HP scale from classic maps. Personnel
 * follow the surviving fraction, so a full 30-HP aircraft still represents
 * one full formation and its last soldier remains until combat HP is zero. */
export function worldSoldiersInUnit(unit: { kind: Kind; hp: number }): number {
  return Math.ceil(Math.max(0, Math.min(1, unit.hp / worldUnitStats(unit.kind).hp)) * SOLDIERS_PER_ARMY);
}
