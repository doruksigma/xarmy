import { createWorldSimulationRuntime } from "./simulation-runtime";
import type { WorldSimulationResponse } from "./simulation-runtime";

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<unknown>) => void) | null;
  postMessage(message: WorldSimulationResponse, transfer: Transferable[]): void;
};
const runtime = createWorldSimulationRuntime();
scope.onmessage = event => {
  const reply = runtime.handle(event.data);
  scope.postMessage(reply.message, reply.transfer);
  if (reply.completion) void reply.completion.then(message => scope.postMessage(message, []));
};
