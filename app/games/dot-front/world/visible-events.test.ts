import assert from "node:assert/strict";
import test from "node:test";
import type { WorldGame } from "./types";
import { worldVisibleEvents } from "./visible-events";

test("fogged history keeps real own capture/loss events without revealing third-party or legacy captures", () => {
  const game = { options: { difficulty: "normal", fog: true }, events: [
    { id: 1, at: 1, kind: "capture", text: "Şehir el değiştirdi.", countries: ["germany", "france"] },
    { id: 2, at: 2, kind: "capture", text: "Bir kuşatma çözüldü.", countries: ["ussr", "poland"] },
    { id: 3, at: 3, kind: "war", text: "Savaş ilan edildi." },
    { id: 4, at: 4, kind: "capture", text: "Almanya eski bir şehri ele geçirdi." },
    { id: 5, at: 5, kind: "info", text: "Barış kabul edildi." },
  ] } as WorldGame;
  const before = structuredClone(game);
  assert.deepEqual(worldVisibleEvents(game, "germany").map(event => event.id), [1, 3, 5]);
  assert.deepEqual(worldVisibleEvents(game, "france").map(event => event.id), [1, 3, 5]);
  assert.deepEqual(worldVisibleEvents(game, "poland").map(event => event.id), [2, 3, 5]);
  assert.deepEqual(worldVisibleEvents(game, "uk").map(event => event.id), [3, 5]);
  assert.deepEqual(game, before);
  game.options!.fog = false;
  assert.equal(worldVisibleEvents(game, "germany"), game.events);
});
