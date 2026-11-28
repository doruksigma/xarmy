import type { WorldCommand } from "./commands";
import type { WorldOnlineRole, WorldRoomAction, WorldRoomView } from "./online-types";
import type { WorldGame } from "./types";

/** A stable simulation object with separately changing network controls. */
export type WorldOnlineBinding = {
  game: WorldGame;
  country: string;
  role: WorldOnlineRole;
  room: WorldRoomView;
  connected: boolean;
  connectionMessage: string;
  onCommand(command: WorldCommand): void;
  onAction(action: Exclude<WorldRoomAction, { action: "sync" }>): Promise<void>;
  onLeave(): void;
};
