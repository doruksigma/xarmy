import type { WorldOptions } from "./types";
import type { WorldCommand } from "./commands";
import type { PackedWorld } from "./online-protocol";

export const WORLD_ONLINE_SESSION_KEY = "xarmy:dot-front:world-online-session-v1";

export type WorldOnlineRole = "host" | "guest";
export type WorldOnlineSpeed = 0.5 | 1 | 2 | 3;
/** The current country comes from the authenticated room, never a saved client claim. */
export type WorldRoomSession = { code: string; token: string; role: WorldOnlineRole };
export type WorldQueuedCommand = { seq: number; command: WorldCommand };
export type WorldRoomView = {
  mode: "world-1936";
  options?: WorldOptions;
  code: string; role: WorldOnlineRole; country: string;
  hostCountry: string; guestCountry: string | null;
  status: "waiting" | "playing" | "finished";
  revision: number; controlVersion: number; paused: boolean; speed: WorldOnlineSpeed;
  hostPresent: boolean; guestPresent: boolean; guestJoined: boolean;
  snapshot: PackedWorld | null; snapshotSeq: number;
  commands: WorldQueuedCommand[]; guestSeq: number; ack: number;
  expiresAt: number;
};
export type WorldRoomAccess = { room: WorldRoomView; token: string };
export type WorldRoomAction =
  | { action: "sync"; present: boolean; commands?: WorldQueuedCommand[];
      snapshot?: PackedWorld; snapshotSeq?: number; ack?: number; controlVersion?: number }
  | { action: "country"; country: string }
  | { action: "options"; options: WorldOptions }
  | { action: "start" | "pause" | "resume" | "leave" | "resign" }
  | { action: "speed"; speed: WorldOnlineSpeed };
