import type { WorldOptions } from "./types";

export const DEFAULT_WORLD_OPTIONS: WorldOptions = { difficulty: "normal", fog: false };
export function validWorldOptions(value: unknown): value is WorldOptions {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const options = value as Record<string, unknown>;
  return Object.keys(options).length === 2 && Object.hasOwn(options, "difficulty") && Object.hasOwn(options, "fog") &&
    ["easy", "normal", "hard"].includes(options.difficulty as string) && typeof options.fog === "boolean";
}
