import { applyWorldCommand, isWorldCommand } from "./commands";
import type { WorldCommand } from "./commands";
import { stepWorld, summaryWorld, WORLD_STEP } from "./engine";
import { migrateWorldAircraftHealth } from "./combat";
import { countryIndexById } from "./geography";
import { createWorldSupplyReader } from "./logistics";
import { packWorld } from "./online-protocol";
import type { PackedWorld } from "./online-protocol";
import { createWorldSnapshotEncoder } from "./simulation-snapshot";
import type { WorldSimulationSnapshot } from "./simulation-snapshot";
import { saveWorld, validWorld } from "./storage";
import type { WorldFlash, WorldGame } from "./types";
import { visibleWorldUnits } from "./visibility";

export type WorldSimulationCommand = { id: number; actor: string; command: WorldCommand };
type Envelope = { generation: number; requestId: number };
type Controls = { paused?: boolean; commands?: WorldSimulationCommand[] };
export type WorldSimulationRequest = Envelope & (
  | { kind: "init"; game: WorldGame; paused?: boolean; viewer?: string }
  | ({ kind: "step"; steps: number } & Controls)
  | ({ kind: "barrier" } & Controls)
  | ({ kind: "save" } & Controls)
  | { kind: "pack" }
);
export type WorldSimulationResponse = Envelope & (
  | { kind: "state"; packet: WorldSimulationSnapshot; shots: WorldFlash[];
      commands: { id: number; applied: boolean }[]; steps: number; paused: boolean;
      visibleIds: number[]; suppliedIds: number[]; summary: ReturnType<typeof summaryWorld> }
  | { kind: "packed"; snapshot: PackedWorld }
  | { kind: "saved"; error?: string }
  | { kind: "error"; error: "uninitialized" | "stale-generation" | "stale-request" | "invalid-request" | "simulation-error";
      message: string; fatal: boolean }
);
export type WorldSimulationReply = {
  message: WorldSimulationResponse; transfer: Transferable[];
  /** Storage completion is independent from the simulation FIFO. */
  completion?: Promise<WorldSimulationResponse>;
};

const integer = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const record = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);

function validControls(request: Record<string, unknown>): boolean {
  if (request.paused !== undefined && typeof request.paused !== "boolean") return false;
  if (request.commands === undefined) return true;
  if (!Array.isArray(request.commands)) return false;
  const ids = new Set<number>();
  for (const item of request.commands) {
    if (!record(item) || !integer(item.id) || ids.has(item.id) || typeof item.actor !== "string" || !isWorldCommand(item.command)) return false;
    ids.add(item.id);
  }
  return true;
}

/** Synchronous worker-owned authority. There is deliberately no timer here:
 * the visible page requests bounded fixed steps, one message at a time. A
 * barrier applies every earlier command and returns an exact save/pause state.
 * The worker message queue provides FIFO ordering; request IDs reject replays.
 */
export function createWorldSimulationRuntime(persist: (game: WorldGame) => Promise<void> = saveWorld) {
  let game: WorldGame | undefined, generation = -1, requestId = -1, paused = true, failed = false, viewer = "";
  let encoder = createWorldSnapshotEncoder();

  function handle(value: unknown): WorldSimulationReply {
    const request = record(value) ? value : {};
    const envelope = { generation: integer(request.generation) ? request.generation : 0,
      requestId: integer(request.requestId) ? request.requestId : 0 };
    const error = (code: Extract<WorldSimulationResponse, { kind: "error" }>["error"], message: string, fatal = false): WorldSimulationReply =>
      ({ message: { ...envelope, kind: "error", error: code, message, fatal }, transfer: [] });
    if (!integer(request.generation) || !integer(request.requestId) || !["init", "step", "barrier", "save", "pack"].includes(request.kind as string))
      return error("invalid-request", "Invalid simulation request.");

    if (request.kind === "init") {
      if (request.generation <= generation) return error("stale-generation", "A newer simulation generation is already active.");
      if (request.paused !== undefined && typeof request.paused !== "boolean" || request.commands !== undefined ||
        request.viewer !== undefined && (typeof request.viewer !== "string" || !countryIndexById.has(request.viewer)) || !validWorld(request.game))
        return error("invalid-request", "Invalid initial campaign.");
      game = request.game; generation = request.generation; requestId = request.requestId;
      migrateWorldAircraftHealth(game);
      viewer = request.viewer as string | undefined ?? game.player;
      paused = request.paused !== false || Boolean(game.result); failed = false;
      encoder = createWorldSnapshotEncoder();
    } else {
      if (!game) return error("uninitialized", "The simulation has not been initialized.");
      if (request.generation !== generation) return error("stale-generation", "The request belongs to another simulation generation.");
      if (request.requestId <= requestId) return error("stale-request", "This simulation request has already been processed.");
      if (failed) return error("simulation-error", "The simulation must be reinitialized after an error.", true);
      if (request.kind === "step" && (!integer(request.steps) || request.steps > 8) ||
        request.kind !== "pack" && !validControls(request) || request.kind === "pack" && (request.commands !== undefined || request.paused !== undefined))
        return error("invalid-request", "Invalid simulation steps or commands.");
      requestId = request.requestId;
    }

    try {
      if (request.kind === "pack") return { message: { ...envelope, kind: "packed", snapshot: packWorld(game!) }, transfer: [] };
      if (request.paused !== undefined) paused = request.paused as boolean;
      const commands: { id: number; applied: boolean }[] = [];
      // A pause/save barrier must still acknowledge commands issued before it.
      for (const item of (request.commands as WorldSimulationCommand[] | undefined) ?? [])
        commands.push({ id: item.id, applied: applyWorldCommand(game!, item.actor, item.command) });
      const shots: WorldFlash[] = [];
      let steps = 0;
      if (request.kind === "step" && !paused) for (let index = 0; index < (request.steps as number) && !game!.result; index++) {
        stepWorld(game!, WORLD_STEP, shots); steps++;
      }
      if (game!.result) paused = true;
      const encoded = encoder.encode(game!, request.kind === "init");
      const visibleIds = visibleWorldUnits(game!, viewer).map(unit => unit.id), supplied = createWorldSupplyReader(game!);
      const suppliedIds = game!.units.filter(unit => unit.country === viewer && unit.hp > 0 && supplied(unit)).map(unit => unit.id);
      const summary = summaryWorld(game!, new Set(), viewer);
      let completion: Promise<WorldSimulationResponse> | undefined;
      if (request.kind === "save") {
        // saveWorld validates and captures an immutable snapshot synchronously
        // on this worker, then serializes IndexedDB writes. The state reply
        // releases the simulation queue while the disk operation is pending.
        const failedSave = (reason: unknown): WorldSimulationResponse => ({ ...envelope, kind: "saved",
          error: reason instanceof Error ? reason.message : "Dünya seferi kaydedilemedi." });
        try {
          completion = persist(game!).then(() => ({ ...envelope, kind: "saved" } as const), failedSave);
        } catch (reason) { completion = Promise.resolve(failedSave(reason)); }
      }
      return { message: { ...envelope, kind: "state", packet: encoded.packet, shots, commands, steps, paused,
        visibleIds, suppliedIds, summary }, transfer: encoded.transfer, ...(completion ? { completion } : {}) };
    } catch {
      // Partial mutation is never presented as a successful acknowledgement.
      // Stop this generation; the UI can pause and explicitly recover a save.
      failed = true; paused = true;
      return error("simulation-error", "The simulation stopped before a complete state could be returned.", true);
    }
  }
  return { handle };
}
