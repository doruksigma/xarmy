import type { Kind, Point } from "../config";
import type { Order } from "../engine";

/** Ground formations embark through an owned coastal city. At sea they are
 * unarmed transports; the original unit kind is retained for disembarkation. */
export type WorldTransport = {
  phase: "city" | "coast" | "sea" | "land" | "afloat";
  cityId: string; coast: Point; berth: Point; target: Point;
  landing?: Point; landingBerth?: Point;
};

export type WorldUnit = Point & {
  id: number; country: string; kind: Kind; hp: number; cooldown: number;
  stance: "manual" | "attack" | "defend"; order: Order; path: Point[];
  waypoint: number; replan: number; nextOrder: number; pocketed: boolean;
  experience?: number; morale?: number; entrenchment?: number; lastCombat?: number;
  entrenching?: boolean; groupPaused?: boolean;
  transport?: WorldTransport;
};
export type WorldCity = Point & {
  id: string; name: string; home: string; owner: string; terrain: string; port: boolean;
  capturing: string | null; progress: number; production: number;
  recruit?: Kind;
};
export type WorldCountry = {
  id: string; money: number; shortage: number; artillery: number; aircraft: number; losses: number;
  /** Optional so campaigns and room snapshots from before capitulation remain readable. */
  capitulated?: boolean;
  /** Next atlas-city/support recruitment slot; absent in older campaigns. */
  productionCursor?: number;
  /** First deployed reinforcements: bit1 ground, bit2 artillery; absent in older campaigns. */
  recruitmentMilestones?: number;
  capturedCities?: number; lostCities?: number; successfulPockets?: number;
};
export type WorldDifficulty = "easy" | "normal" | "hard";
export type WorldOptions = { difficulty: WorldDifficulty; fog: boolean };
export type WorldGroupOrder = "defend" | "advance" | "hold" | "retreat" | "reserve";
export type WorldArmyGroup = {
  id: number; country: string; name: string; color: string; ids: number[];
  order: WorldGroupOrder; line: Point[]; nextUpdate: number;
};
export type WorldTreatyKind = "alliance" | "nonaggression" | "access" | "ceasefire";
/** Access is directional: a grants passage to b. Other treaties are bilateral. */
export type WorldTreaty = { kind: WorldTreatyKind; a: string; b: string; at: number; until?: number };
export type WorldOfferKind = WorldTreatyKind | "peace";
export type WorldOffer = { id: number; from: string; to: string; kind: WorldOfferKind; at: number; expires: number };
export type WorldMapLayer = "political" | "military" | "supply" | "terrain";
export type WorldWar = { a: string; b: string; at: number };
export type WorldJustification = { from: string; to: string; started: number; readyAt: number };
export type WorldEvent = { id: number; at: number; text: string; kind: "war" | "capture" | "info";
  /** Parties that know this event even outside sight. Absent in legacy saves. */
  countries?: string[];
};
export type WorldFlash = { from: Point; to: Point; kind: Kind; country: string; expires: number };
export type WorldGame = {
  version: 1; id: string; player: string; elapsed: number; nextId: number; seed: number;
  /** Absent in legacy solo saves; player always remains the canonical host. */
  humanCountries?: string[];
  month: number; nextAi: number; territory: Uint16Array; revision: number;
  countries: Record<string, WorldCountry>; cities: WorldCity[]; units: WorldUnit[];
  wars: WorldWar[]; justifications: WorldJustification[]; events: WorldEvent[]; nextEvent: number;
  result: "won" | "lost" | "draw" | null;
  /** Next country checked by the scheduler; army limits are per country. */
  productionCursor?: number;
  options?: WorldOptions;
  /** Aircraft HP was rescaled once from the legacy 100-HP balance. */
  aircraftBalance?: 1;
  groups?: WorldArmyGroup[]; nextGroupId?: number;
  treaties?: WorldTreaty[]; offers?: WorldOffer[]; nextOfferId?: number;
};
