import type { Point } from "../config";
import { MAX_ROUTE_POINTS } from "../config";
import { countryIndexById, WORLD_HEIGHT, WORLD_WIDTH } from "./geography";
import { declareWar, isHumanCountry, issueWorldMove, issueWorldPlan, justifyWar, MAX_WORLD_UNITS, setWorldStance } from "./engine";
import type { WorldGame } from "./types";

/** The authenticated room role supplies the actor; payloads contain intent only. */
export type WorldCommand =
  | { kind: "move"; ids: number[]; point: Point }
  | { kind: "plan"; ids: number[]; axis: Point[] }
  | { kind: "stance"; ids: number[]; stance: "attack" | "defend" | "hold" }
  | { kind: "justify"; target: string }
  | { kind: "declare"; target: string };

const record = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const keys = (value: Record<string, unknown>, names: readonly string[]) => {
  const actual = Object.keys(value);
  return actual.length === names.length && names.every(name => Object.hasOwn(value, name));
};
const point = (value: unknown): value is Point => record(value) && keys(value, ["x", "y"]) &&
  typeof value.x === "number" && Number.isFinite(value.x) && value.x >= 0 && value.x < WORLD_WIDTH &&
  typeof value.y === "number" && Number.isFinite(value.y) && value.y >= 0 && value.y < WORLD_HEIGHT;
const ids = (value: unknown): value is number[] => Array.isArray(value) && value.length > 0 && value.length <= MAX_WORLD_UNITS &&
  Array.from(value).every(id => Number.isSafeInteger(id) && id > 0) && new Set(value).size === value.length;

export function isWorldCommand(value: unknown): value is WorldCommand {
  if (!record(value)) return false;
  if (value.kind === "justify" || value.kind === "declare") return keys(value, ["kind", "target"]) &&
    typeof value.target === "string" && countryIndexById.has(value.target);
  if (!ids(value.ids)) return false;
  if (value.kind === "move") return keys(value, ["kind", "ids", "point"]) && point(value.point);
  if (value.kind === "plan") return keys(value, ["kind", "ids", "axis"]) && Array.isArray(value.axis) &&
    value.axis.length > 0 && value.axis.length <= MAX_ROUTE_POINTS && Array.from(value.axis).every(point);
  return value.kind === "stance" && keys(value, ["kind", "ids", "stance"]) && ["attack", "defend", "hold"].includes(value.stance as string);
}

/** Authorize all live selections atomically; missing/dead IDs are stale intents. */
export function canApplyWorldCommand(game: WorldGame, country: string, command: WorldCommand): boolean {
  if (!isHumanCountry(game, country) || !isWorldCommand(command)) return false;
  if (command.kind === "justify" || command.kind === "declare") return command.target !== country;
  const selected = new Set(command.ids);
  return !game.units.some(unit => unit.hp > 0 && selected.has(unit.id) && unit.country !== country);
}

/** True acknowledges an authorized intent, including harmless stale no-ops.
 * Current simulation rules still guard readiness, borders and completed games. */
export function applyWorldCommand(game: WorldGame, country: string, command: WorldCommand): boolean {
  if (!canApplyWorldCommand(game, country, command)) return false;
  if (game.result) return true;
  if (command.kind === "justify") justifyWar(game, command.target, country);
  else if (command.kind === "declare") declareWar(game, command.target, country);
  else {
    const selected = new Set(command.ids);
    const live = game.units.filter(unit => unit.hp > 0 && unit.country === country && selected.has(unit.id)).map(unit => unit.id);
    if (!live.length) return true;
    if (command.kind === "move") issueWorldMove(game, live, command.point, country);
    else if (command.kind === "plan") issueWorldPlan(game, live, command.axis, country);
    else setWorldStance(game, live, command.stance, country);
  }
  return true;
}
