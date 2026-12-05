import type { Kind, Point } from "../config";
import { MAX_ROUTE_POINTS, units } from "../config";
import { countryIndexById, WORLD_HEIGHT, WORLD_WIDTH } from "./geography";
import { declareWar, isHumanCountry, issueWorldMove, issueWorldPlan, justifyWar, setWorldStance, setWorldProduction } from "./engine";
import { worldWarNeighborKind } from "./war-neighbors";
import { MAX_COUNTRY_UNITS } from "./limits";
import { createArmyGroup, editArmyGroup, deleteArmyGroup, orderArmyGroup } from "./army-groups";
import { offerTreaty, respondTreaty, leaveAlliance } from "./treaties";
import { setWorldEntrenchment } from "./combat";
import { validWorldOptions } from "./options";
import { invalidateWorldVisibility } from "./visibility";
import type { WorldGame, WorldGroupOrder, WorldOfferKind, WorldOptions } from "./types";

/** The authenticated room role supplies the actor; payloads contain intent only. */
export type WorldCommand =
  | { kind: "move"; ids: number[]; point: Point }
  | { kind: "plan"; ids: number[]; axis: Point[] }
  | { kind: "stance"; ids: number[]; stance: "attack" | "defend" | "hold" }
  | { kind: "justify" | "declare" | "leave-alliance"; target: string }
  | { kind: "group-create"; ids: number[]; name: string; color: string }
  | { kind: "group-edit"; groupId: number; name: string; color: string }
  | { kind: "group-assign"; groupId: number; ids: number[] }
  | { kind: "group-delete"; groupId: number }
  | { kind: "group-order"; groupId: number; order: WorldGroupOrder; line?: Point[] }
  | { kind: "entrench"; ids: number[]; enabled: boolean }
  | { kind: "production"; cityId: string; recruit: Kind | "auto" }
  | { kind: "offer"; target: string; treaty: WorldOfferKind }
  | { kind: "respond"; offerId: number; accept: boolean }
  | { kind: "configure"; options: WorldOptions };

const record = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const keys = (value: Record<string, unknown>, names: readonly string[]) => {
  const actual = Object.keys(value);
  return actual.length === names.length && names.every(name => Object.hasOwn(value, name));
};
const point = (value: unknown): value is Point => record(value) && keys(value, ["x", "y"]) &&
  typeof value.x === "number" && Number.isFinite(value.x) && value.x >= 0 && value.x < WORLD_WIDTH &&
  typeof value.y === "number" && Number.isFinite(value.y) && value.y >= 0 && value.y < WORLD_HEIGHT;
const ids = (value: unknown): value is number[] => Array.isArray(value) && value.length > 0 && value.length <= MAX_COUNTRY_UNITS &&
  Array.from(value).every(id => Number.isSafeInteger(id) && id > 0) && new Set(value).size === value.length;
const positive = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0;
const name = (value: unknown) => typeof value === "string" && value.trim().length > 0 && value.length <= 32 && !/[\u0000-\u001f\u007f]/.test(value);
const color = (value: unknown) => typeof value === "string" && /^#[\da-f]{6}$/i.test(value);
const target = (value: unknown) => typeof value === "string" && countryIndexById.has(value);

export function isWorldCommand(value: unknown): value is WorldCommand {
  if (!record(value)) return false;
  if (value.kind === "justify" || value.kind === "declare" || value.kind === "leave-alliance") return keys(value, ["kind", "target"]) && target(value.target);
  if (value.kind === "offer") return keys(value, ["kind", "target", "treaty"]) && target(value.target) &&
    ["alliance", "nonaggression", "access", "ceasefire", "peace"].includes(value.treaty as string);
  if (value.kind === "respond") return keys(value, ["kind", "offerId", "accept"]) && positive(value.offerId) && typeof value.accept === "boolean";
  if (value.kind === "configure") return keys(value, ["kind", "options"]) && validWorldOptions(value.options);
  if (value.kind === "production") return keys(value, ["kind", "cityId", "recruit"]) && typeof value.cityId === "string" && value.cityId.length <= 80 &&
    (value.recruit === "auto" || typeof value.recruit === "string" && Object.hasOwn(units, value.recruit));
  if (value.kind === "group-edit") return keys(value, ["kind", "groupId", "name", "color"]) && positive(value.groupId) && name(value.name) && color(value.color);
  if (value.kind === "group-delete") return keys(value, ["kind", "groupId"]) && positive(value.groupId);
  if (value.kind === "group-order") return keys(value, "line" in value ? ["kind", "groupId", "order", "line"] : ["kind", "groupId", "order"]) && positive(value.groupId) &&
    ["defend", "advance", "hold", "retreat", "reserve"].includes(value.order as string) &&
    (!("line" in value) || Array.isArray(value.line) && value.line.length <= 32 && Array.from(value.line).every(point));
  if (!ids(value.ids)) return false;
  if (value.kind === "group-create") return keys(value, ["kind", "ids", "name", "color"]) && name(value.name) && color(value.color);
  if (value.kind === "group-assign") return keys(value, ["kind", "groupId", "ids"]) && positive(value.groupId);
  if (value.kind === "entrench") return keys(value, ["kind", "ids", "enabled"]) && typeof value.enabled === "boolean";
  if (value.kind === "move") return keys(value, ["kind", "ids", "point"]) && point(value.point);
  if (value.kind === "plan") return keys(value, ["kind", "ids", "axis"]) && Array.isArray(value.axis) &&
    value.axis.length > 0 && value.axis.length <= MAX_ROUTE_POINTS && Array.from(value.axis).every(point);
  return value.kind === "stance" && keys(value, ["kind", "ids", "stance"]) && ["attack", "defend", "hold"].includes(value.stance as string);
}

/** Authorize live ownership atomically. Stale IDs safely acknowledge no-ops. */
export function canApplyWorldCommand(game: WorldGame, country: string, command: WorldCommand): boolean {
  if (!isHumanCountry(game, country) || !isWorldCommand(command)) return false;
  if ("target" in command) return command.target !== country;
  if (command.kind === "configure") return country === game.player && game.elapsed === 0;
  if (command.kind === "respond") return !game.offers?.some(offer => offer.id === command.offerId && offer.to !== country);
  if (command.kind === "production") return !game.cities.some(city => city.id === command.cityId && city.owner !== country);
  if ("groupId" in command && game.groups?.some(group => group.id === command.groupId && group.country !== country)) return false;
  if ("ids" in command) {
    const selected = new Set(command.ids);
    if (game.units.some(unit => unit.hp > 0 && selected.has(unit.id) && unit.country !== country)) return false;
  }
  return true;
}

export function applyWorldCommand(game: WorldGame, country: string, command: WorldCommand): boolean {
  if (!canApplyWorldCommand(game, country, command)) return false;
  if (game.result) return true;
  if ((command.kind === "justify" || command.kind === "declare") && !worldWarNeighborKind(game, country, command.target)) return false;
  if (command.kind === "justify") justifyWar(game, command.target, country);
  else if (command.kind === "declare") declareWar(game, command.target, country);
  else if (command.kind === "offer") offerTreaty(game, country, command.target, command.treaty);
  else if (command.kind === "respond") respondTreaty(game, country, command.offerId, command.accept);
  else if (command.kind === "leave-alliance") leaveAlliance(game, country, command.target);
  else if (command.kind === "configure") { game.options = { ...command.options }; invalidateWorldVisibility(game); }
  else if (command.kind === "production") setWorldProduction(game, country, command.cityId, command.recruit);
  else if (command.kind === "group-edit") editArmyGroup(game, country, command.groupId, { name: command.name, color: command.color });
  else if (command.kind === "group-delete") deleteArmyGroup(game, country, command.groupId);
  else if (command.kind === "group-order") orderArmyGroup(game, country, command.groupId, command.order, command.line);
  else if ("ids" in command) {
    const selected = new Set(command.ids);
    const live = game.units.filter(unit => unit.hp > 0 && unit.country === country && selected.has(unit.id)).map(unit => unit.id);
    if (!live.length) return true;
    if (command.kind === "move") return issueWorldMove(game, live, command.point, country);
    else if (command.kind === "plan") return issueWorldPlan(game, live, command.axis, country);
    else if (command.kind === "stance") setWorldStance(game, live, command.stance, country);
    else if (command.kind === "entrench") setWorldEntrenchment(game, live, country, command.enabled);
    else if (command.kind === "group-create") createArmyGroup(game, country, live, command.name, command.color);
    else if (command.kind === "group-assign") {
      const group = game.groups?.find(item => item.id === command.groupId && item.country === country);
      if (group) editArmyGroup(game, country, command.groupId, { ids: Array.from(new Set([...group.ids, ...live])) });
    }
  }
  return true;
}
