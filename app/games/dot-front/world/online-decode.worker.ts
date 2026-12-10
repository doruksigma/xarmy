import { createWorldDecodeRuntime } from "./online-decode-runtime";
import type { WorldDecodeRequest, WorldDecodeResponse } from "./online-decode-runtime";

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<WorldDecodeRequest>) => void) | null;
  postMessage(message: WorldDecodeResponse, transfer: Transferable[]): void;
};
const runtime = createWorldDecodeRuntime();
scope.onmessage = event => {
  const reply = runtime.handle(event.data);
  scope.postMessage(reply.message, reply.transfer);
};
