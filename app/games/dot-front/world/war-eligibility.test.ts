import assert from "node:assert/strict";
import test from "node:test";
import { createWorldGame, declareWar, justifyWar, JUSTIFY_SECONDS, monthlyWars, warBetween } from "./engine";
import { applyWorldCommand } from "./commands";
import { countryIndexById } from "./geography";
import { worldWarNeighborKind } from "./war-neighbors";
import { packWorld, unpackWorld } from "./online-protocol";
import { createWorldSimulationRuntime } from "./simulation-runtime";
import { applyWorldSimulationSnapshot } from "./simulation-snapshot";
import { validWorld } from "./storage";

test("Oman cannot justify or declare a distant Bulgarian war, including an old ready justification", () => {
  const game = createWorldGame("oman", "distant-declaration"), before = structuredClone(game);
  assert.equal(justifyWar(game, "bulgaria"), false);
  assert.equal(applyWorldCommand(game, "oman", { kind: "justify", target: "bulgaria" }), false);
  assert.deepEqual(game, before);
  game.elapsed = JUSTIFY_SECONDS;
  game.justifications.push({ from: "oman", to: "bulgaria", started: 0, readyAt: JUSTIFY_SECONDS });
  const ready = structuredClone(game);
  assert.equal(declareWar(game, "bulgaria"), false);
  assert.equal(applyWorldCommand(game, "oman", { kind: "declare", target: "bulgaria" }), false);
  assert.deepEqual(game, ready);
});

test("land and short-sea neighbors use the same thirty-second declaration rule", () => {
  for (const [from, to, kind] of [["germany", "poland", "land"], ["uk", "germany", "sea"]] as const) {
    const game = createWorldGame(from, `${kind}-declaration`);
    assert.equal(worldWarNeighborKind(game, from, to), kind);
    assert.ok(justifyWar(game, to)); assert.equal(declareWar(game, to), false);
    game.elapsed = JUSTIFY_SECONDS; assert.ok(declareWar(game, to));
    assert.ok(warBetween(game, from, to));
  }
});

test("a ready declaration rechecks current territory, while an existing war is not automatically erased", () => {
  const game = createWorldGame("germany", "moving-war-borders"), own = countryIndexById.get("germany")!;
  assert.ok(justifyWar(game, "poland")); game.elapsed = JUSTIFY_SECONDS;
  const territory = game.territory.slice();
  for (let cell = 0; cell < game.territory.length; cell++) if (game.territory[cell] === own) game.territory[cell] = countryIndexById.get("france")!;
  game.revision++;
  assert.equal(declareWar(game, "poland"), false);
  assert.equal(game.justifications.length, 1);
  game.territory = territory; game.revision++;
  assert.ok(declareWar(game, "poland"));
  for (let cell = 0; cell < game.territory.length; cell++) if (game.territory[cell] === own) game.territory[cell] = countryIndexById.get("france")!;
  game.revision++;
  assert.equal(worldWarNeighborKind(game, "germany", "poland"), null);
  assert.ok(warBetween(game, "germany", "poland"), "changing geography alone is not a peace agreement");
});

test("monthly AI waves never pad a shortage with distant wars or use a visiting army as adjacency", () => {
  const game = createWorldGame("germany", "distant-ai-wave");
  const visitor = structuredClone(game.units.find(unit => unit.country === "oman")!);
  const sofia = game.cities.find(city => city.id === "bulgaria-0")!;
  visitor.x = sofia.x; visitor.y = sofia.y;
  game.units = [visitor]; game.cities = game.cities.filter(city => ["oman", "bulgaria"].includes(city.owner));
  assert.deepEqual(monthlyWars(game), []); assert.deepEqual(game.wars, []);
  assert.match(game.events[0].text, /0 ayrı ülke çifti/);
  const sea = createWorldGame("france", "sea-ai-wave");
  sea.units = []; sea.cities = sea.cities.filter(city => ["uk", "germany"].includes(city.owner));
  const wave = monthlyWars(sea);
  assert.equal(wave.length, 1); assert.equal(worldWarNeighborKind(sea, wave[0].a, wave[0].b), "sea");
});

test("every new monthly pair remains geographically eligible across repeated waves", () => {
  const game = createWorldGame("germany", "geographic-months"); game.units = [];
  const repeat = structuredClone(game);
  for (let month = 1; month <= 4; month++) {
    game.elapsed = repeat.elapsed = month * 120; game.month = repeat.month = month;
    const wave = monthlyWars(game);
    assert.deepEqual(monthlyWars(repeat), wave);
    assert.ok(wave.length <= 10);
    assert.equal(new Set(wave.flatMap(war => [war.a, war.b])).size, wave.length * 2);
    for (const war of wave) assert.ok(worldWarNeighborKind(game, war.a, war.b), `${war.a}/${war.b} must share a nearby border`);
  }
});

test("remote defensive allies cannot bypass geography but a neighboring ally still joins", () => {
  const game = createWorldGame("germany", "geographic-alliance");
  game.treaties = [{ kind: "alliance", a: "poland", b: "oman", at: 0 },
    { kind: "alliance", a: "poland", b: "france", at: 0 }];
  assert.ok(justifyWar(game, "poland")); game.elapsed = JUSTIFY_SECONDS;
  assert.ok(declareWar(game, "poland"));
  assert.ok(warBetween(game, "germany", "france"));
  assert.equal(warBetween(game, "germany", "oman"), false);
  assert.equal(game.treaties.length, 2, "the political alliance itself remains intact");
});

test("loaded online guest commands and the authoritative worker enforce the same geography", () => {
  const game = createWorldGame("germany", "guest-war-geography", ["germany", "oman"]);
  game.elapsed = JUSTIFY_SECONDS;
  game.justifications = [{ from: "oman", to: "bulgaria", started: 0, readyAt: JUSTIFY_SECONDS }];
  assert.ok(validWorld(game), "older pending justifications stay loadable");
  const mirror = unpackWorld(packWorld(game)); assert.ok(mirror);
  const runtime = createWorldSimulationRuntime();
  const initial = runtime.handle({ kind: "init", generation: 1, requestId: 0, game: structuredClone(mirror), paused: true }).message;
  if (initial.kind !== "state") assert.fail("worker must accept the old saved campaign");
  applyWorldSimulationSnapshot(mirror, initial.packet);
  const reply = runtime.handle({ kind: "barrier", generation: 1, requestId: 1, paused: true, commands: [
    { id: 1, actor: "oman", command: { kind: "declare", target: "bulgaria" } },
    { id: 2, actor: "germany", command: { kind: "justify", target: "poland" } },
  ] }).message;
  if (reply.kind !== "state") assert.fail("rejected geography must not break the worker command queue");
  assert.deepEqual(reply.commands, [{ id: 1, applied: false }, { id: 2, applied: true }]);
  applyWorldSimulationSnapshot(mirror, reply.packet);
  assert.deepEqual(mirror.wars, []); assert.equal(mirror.elapsed, JUSTIFY_SECONDS);
  assert.ok(mirror.justifications.some(item => item.from === "germany" && item.to === "poland"));
  assert.deepEqual(unpackWorld(packWorld(mirror)), mirror);
});
