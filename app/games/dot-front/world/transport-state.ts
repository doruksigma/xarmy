import type { WorldUnit } from "./types";

/** A transport keeps its original ground kind. Aircraft never embark. */
export function isWorldEmbarked(unit: WorldUnit): boolean {
  return unit.kind !== "aircraft" && Boolean(unit.transport &&
    (unit.transport.phase === "sea" || unit.transport.phase === "land" || unit.transport.phase === "afloat"));
}

/** Approaching the launch city is part of the explicit naval order too. */
export function isWorldTransporting(unit: WorldUnit): boolean {
  return unit.kind !== "aircraft" && unit.transport !== undefined;
}
