import type { WorldCommand } from "./commands";
import type { PackedWorld } from "./online-protocol";
import { applyWorldSimulationSnapshot } from "./simulation-snapshot";
import type { WorldSimulationRequest, WorldSimulationResponse } from "./simulation-runtime";
import type { WorldGame } from "./types";

export type WorldSimulationPort = Pick<Worker, "postMessage" | "terminate" | "addEventListener" | "removeEventListener">;
export type WorldSimulationState = Extract<WorldSimulationResponse, { kind: "state" }>;
type RequestBody = WorldSimulationRequest extends infer Request ? Request extends WorldSimulationRequest
  ? Omit<Request, "generation" | "requestId"> : never : never;
type Job = { request: WorldSimulationRequest; resolve(response: WorldSimulationResponse): void; reject(error: Error): void };
type SaveReceipt = { resolve(): void; reject(error: Error): void; timeout?: ReturnType<typeof setTimeout> };

/** Only one simulation request is in flight. Commands and save barriers keep
 * FIFO order, while rendering never waits synchronously for the worker. A
 * canonical online rollback starts a new generation and rejects old receipts.
 */
export function createWorldSimulationClient(game: WorldGame, viewer: string, port: WorldSimulationPort,
  onState: (state: WorldSimulationState) => void, onError: (error: Error) => void, initiallyPaused = false) {
  let generation = 0, requestId = 0, commandId = 0, paused = initiallyPaused, ready = false, disposed = false, failed = false;
  let pending: Job | undefined;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const queue: Job[] = [];
  const saves = new Map<number, SaveReceipt>();
  const cancelled = () => new Error("Simulation generation was replaced or disposed.");
  const rejectAll = (error: Error) => {
    if (timeout !== undefined) clearTimeout(timeout); timeout = undefined;
    pending?.reject(error); pending = undefined;
    for (const job of queue.splice(0)) job.reject(error);
    for (const receipt of saves.values()) { clearTimeout(receipt.timeout); receipt.reject(error); }
    saves.clear();
  };
  function fail(error: Error) {
    if (disposed || failed) return;
    failed = true; ready = false; paused = true; rejectAll(error); onError(error);
  }
  function pump() {
    if (disposed || failed || pending || !queue.length) return;
    pending = queue.shift()!;
    timeout = setTimeout(() => fail(new Error("Simulation worker did not acknowledge its last request.")), 15000);
    try { port.postMessage(pending.request); }
    catch (error) { fail(error instanceof Error ? error : new Error("Simulation worker could not receive a message.")); }
  }
  function send(body: RequestBody): Promise<WorldSimulationResponse> {
    if (disposed || failed) return Promise.reject(cancelled());
    return new Promise((resolve, reject) => {
      queue.push({ request: { ...body, generation, requestId: ++requestId } as WorldSimulationRequest, resolve, reject }); pump();
    });
  }
  function received(event: MessageEvent<WorldSimulationResponse>) {
    const response = event.data;
    if (response.kind === "saved") {
      if (disposed || failed || response.generation !== generation) return;
      const receipt = saves.get(response.requestId);
      if (!receipt) return;
      saves.delete(response.requestId); clearTimeout(receipt.timeout);
      if (response.error !== undefined) receipt.reject(new Error(response.error)); else receipt.resolve();
      return;
    }
    if (disposed || failed || response.generation !== generation || response.requestId !== pending?.request.requestId) return;
    const job = pending;
    if (timeout !== undefined) clearTimeout(timeout); timeout = undefined;
    if (response.kind === "error") { fail(new Error(response.message)); return; }
    try {
      if (response.kind === "state") {
        applyWorldSimulationSnapshot(game, response.packet);
        ready = true; onState(response);
      }
      // onState may dispose or replace this generation (for example a result
      // handler leaving the match); never resolve a stale acknowledgement.
      if (disposed || response.generation !== generation || pending !== job) return;
      const receipt = job.request.kind === "save" && saves.get(response.requestId);
      if (receipt) receipt.timeout = setTimeout(() => {
        saves.delete(response.requestId);
        receipt.reject(new Error("Dünya seferi kaydı zaman aşımına uğradı."));
      }, 15000);
      pending = undefined; job.resolve(response); pump();
    } catch (error) { fail(error instanceof Error ? error : new Error("Simulation snapshot could not be applied.")); }
  }
  const errored = () => fail(new Error("Simulation worker stopped unexpectedly."));
  port.addEventListener("message", received as EventListener);
  port.addEventListener("error", errored);
  port.addEventListener("messageerror", errored);

  function initialize() {
    generation++; ready = false;
    // postMessage clones this initial save; the main mirror is never detached.
    void send({ kind: "init", game, viewer, paused }).catch(() => {});
  }
  initialize();
  return {
    advance(steps: number): boolean {
      if (!ready || paused || disposed || failed || pending || queue.length || !Number.isInteger(steps) || steps < 1 || steps > 8) return false;
      void send({ kind: "step", steps, paused: false }).catch(() => {}); return true;
    },
    command(actor: string, command: WorldCommand): Promise<boolean> {
      const id = ++commandId;
      return send({ kind: "barrier", paused, commands: [{ id, actor, command }] }).then(response =>
        response.kind === "state" && Boolean(response.commands.find(result => result.id === id)?.applied));
    },
    async flush(): Promise<void> { await send({ kind: "barrier", paused }); },
    save(): Promise<void> {
      if (disposed || failed) return Promise.reject(cancelled());
      const id = requestId + 1;
      return new Promise((resolve, reject) => {
        saves.set(id, { resolve, reject });
        void send({ kind: "save", paused }).catch(error => {
          const receipt = saves.get(id);
          if (!receipt) return;
          saves.delete(id); clearTimeout(receipt.timeout); receipt.reject(error);
        });
      });
    },
    async pack(): Promise<PackedWorld> {
      const response = await send({ kind: "pack" });
      if (response.kind !== "packed") throw new Error("Simulation packing did not return a snapshot.");
      return response.snapshot;
    },
    setPaused(value: boolean): void { paused = value; },
    replace(): void {
      if (disposed) return;
      rejectAll(cancelled()); failed = false; initialize();
    },
    dispose(): void {
      if (disposed) return;
      disposed = true; rejectAll(cancelled());
      port.removeEventListener("message", received as EventListener);
      port.removeEventListener("error", errored); port.removeEventListener("messageerror", errored); port.terminate();
    },
  };
}
