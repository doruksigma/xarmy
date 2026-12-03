import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
import test from "node:test";
import type { TestContext } from "node:test";
import { DEFAULT_SOUND_MIX } from "../audio-types";
import { units } from "../config";
import type { Point } from "../config";
import { startWorldBattle, startWorldPreview } from "./battle";
import type { WorldBattleOptions, WorldHud } from "./battle";
import type { WorldCommand } from "./commands";
import { worldCopy as copy } from "./copy";
import { cities, countries, countryIndexById, initialOwners, worldCell } from "./geography";
import type { WorldGame, WorldUnit } from "./types";
import { applyWorldCommand } from "./commands";
import { stepWorld, summaryWorld, WORLD_STEP } from "./engine";
import { worldSupplied } from "./logistics";
import { createWorldSnapshotEncoder } from "./simulation-snapshot";
import type { WorldSimulationPort } from "./simulation-client";
import type { WorldSimulationRequest, WorldSimulationResponse } from "./simulation-runtime";
import { visibleWorldUnits } from "./visibility";

// Controlled DOM/RAF integration checks. These do not replace browser or device QA.
class Surface extends EventTarget {
  emit(type: string, values: Record<string, unknown> = {}) {
    const event = new Event(type, { cancelable: true });
    Object.assign(event, { button: 0, pointerId: 1, pointerType: "mouse", clientX: 0, clientY: 0, ...values });
    this.dispatchEvent(event); return event;
  }
  listenerCount(...types: string[]) { return types.reduce((sum, type) => sum + getEventListeners(this, type).length, 0); }
}
class Canvas extends Surface {
  width = 960; height = 600; clientWidth = 960; clientHeight = 600;
  left = 100; top = 50;
  style = { touchAction: "pan-y" }; captures = new Set<number>(); paints = 0; depth = 0;
  rectangles = 0; arcs: Array<Point & { radius: number }> = [];
  drawnView = { x: 0, y: 0, scale: 1 };
  state: Record<string, unknown> = {};
  context = new Proxy(this.state, {
    get: (state, key: string) => {
      if (key === "createImageData") return (width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) });
      if (key === "measureText") return (text: string) => ({ width: text.length * Number(String(state.font ?? "12px").match(/[\d.]+(?=px)/)?.[0] ?? 12) * .52 });
      if (key === "setTransform") return () => { this.paints++; this.depth = 0; this.arcs = []; };
      if (key === "arc") return (x: number, y: number, radius: number) => { this.arcs.push({ x, y, radius }); };
      if (key === "save") return () => { this.depth++; };
      if (key === "restore") return () => { this.depth--; };
      if (key === "translate") return (x: number, y: number) => { if (this.depth === 1) { this.drawnView.x = x; this.drawnView.y = y; } };
      if (key === "scale") return (scale: number) => { if (this.depth === 1) this.drawnView.scale = scale; };
      return state[key] ?? (() => {});
    },
    set: (state, key: string, value) => { state[key] = value; return true; },
  });
  getContext() { return this.context; }
  getBoundingClientRect() { this.rectangles++; return { left: this.left, top: this.top, width: this.clientWidth, height: this.clientHeight }; }
  focus() { (document as unknown as DocumentSurface).activeElement = this; }
  setPointerCapture(id: number) { this.captures.add(id); }
  hasPointerCapture(id: number) { return this.captures.has(id); }
  releasePointerCapture(id: number) { this.captures.delete(id); this.emit("lostpointercapture", { pointerId: id }); }
  element() { return this as unknown as HTMLCanvasElement; }
  point(point: Point) { return { clientX: this.left + this.drawnView.x + point.x * this.drawnView.scale, clientY: this.top + this.drawnView.y + point.y * this.drawnView.scale }; }
}
class DocumentSurface extends Surface {
  hidden = false; activeElement: Canvas | null = null; canvases: Canvas[] = [];
  createElement() { const canvas = new Canvas(); this.canvases.push(canvas); return canvas; }
}
function environment(t: TestContext) {
  const document = new DocumentSurface(), window = Object.assign(new Surface(), { devicePixelRatio: 2, matchMedia: () => ({ matches: false }) });
  const frames = new Map<number, FrameRequestCallback>(), observers: Array<{ disconnected: boolean; notify(): void }> = [], cleanups: Array<() => void> = [];
  let nextFrame = 1, clock = 0;
  const values: Record<string, unknown> = {
    document, window, navigator: { maxTouchPoints: 0 }, performance: { now: () => clock },
    Path2D: class { moveTo() {} lineTo() {} },
    ResizeObserver: class {
      disconnected = false;
      constructor(private callback: () => void) { observers.push(this); }
      notify() { if (!this.disconnected) this.callback(); }
      observe() {} disconnect() { this.disconnected = true; }
    },
    requestAnimationFrame(callback: FrameRequestCallback) { const id = nextFrame++; frames.set(id, callback); return id; },
    cancelAnimationFrame(id: number) { frames.delete(id); },
  };
  const originals = Object.fromEntries(Object.keys(values).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries(values)) Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  t.after(() => {
    for (const cleanup of cleanups.reverse()) cleanup();
    for (const key of Object.keys(values)) {
      if (originals[key]) Object.defineProperty(globalThis, key, originals[key]!); else Reflect.deleteProperty(globalThis, key);
    }
  });
  return { document, window, frames, observers, cleanup(callback: () => void) { cleanups.push(callback); },
    runFrame(now: number) {
      clock = now;
      assert.equal(frames.size, 1, "exactly one animation loop is scheduled");
      const [id, callback] = frames.entries().next().value!; frames.delete(id); callback(now);
    } };
}
const turkeyCapital = cities.find(city => city.id === countries.find(country => country.id === "turkey")!.capital)!;
function army(id: number, country: string, kind: WorldUnit["kind"], offset: number): WorldUnit {
  return { id, country, kind, x: turkeyCapital.x + offset, y: turkeyCapital.y + .8,
    hp: units[kind].hp, cooldown: .5, stance: "manual", order: { mode: "hold" }, path: [],
    waypoint: 0, replan: 0, nextOrder: 1e6, pocketed: false };
}
function campaign(): WorldGame {
  const cityIds = new Set(countries.filter(country => ["germany", "turkey", "france"].includes(country.id)).map(country => country.capital));
  return { version: 1, id: "online-world-runtime", player: "germany", humanCountries: ["germany", "turkey"],
    elapsed: 0, nextId: 4, seed: 1936, month: 0, nextAi: 1e6, territory: initialOwners.slice(), revision: 0,
    countries: Object.fromEntries(countries.map(country => [country.id, { id: country.id, money: country.id === "turkey" ? 4321 : 8765,
      shortage: 0, artillery: 2, aircraft: 3, losses: country.id === "turkey" ? 2 : 5 }])),
    cities: cities.filter(city => cityIds.has(city.id)).map(city => ({ id: city.id, name: city.name, home: city.country,
      owner: city.controller, x: city.x, y: city.y, terrain: city.terrain, port: city.port, capturing: null, progress: 0, production: 59.8 })),
    units: [army(1, "turkey", "light", 1), army(2, "turkey", "aircraft", 2.5), army(3, "germany", "heavy", 4)],
    wars: [], justifications: [], events: [], nextEvent: 1, result: null };
}
function battle(t: TestContext, options: WorldBattleOptions = {}) {
  const env = environment(t), canvas = new Canvas(), mini = new Canvas(), game = campaign();
  const hud: WorldHud[] = [], commands: WorldCommand[] = [], saves: WorldGame[] = [], messages: string[] = [];
  let pauses = 0;
  const controller = startWorldBattle(game, canvas.element(), mini.element(), value => hud.push(value), () => { pauses++; },
    async value => { saves.push(value); }, message => messages.push(message), false, DEFAULT_SOUND_MIX,
    { country: "turkey", simulate: false, command: command => commands.push(structuredClone(command)), ...options });
  env.cleanup(() => controller.dispose());
  const pointer = (type: string, point: Point, extra: Record<string, unknown> = {}) => canvas.emit(type, { ...canvas.point(point), ...extra });
  return { ...env, canvas, mini, game, hud, commands, saves, messages, controller, pointer,
    latest: () => hud.at(-1)!, pauses: () => pauses,
    tap(point: Point, extra: Record<string, unknown> = {}) { pointer("pointerdown", point, extra); pointer("pointerup", point, extra); } };
}
const close = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} differs from ${expected}`);

test("dense touch views reduce backing pixels without changing picking and restore detail with hysteresis", t => {
  const f = battle(t);
  Object.assign(navigator, { maxTouchPoints: 5 });
  const selected = f.game.units[0], start = { x: selected.x, y: selected.y };
  f.game.units = [selected, ...Array.from({ length: 2500 }, (_, index) =>
    army(index + 10, ["germany", "france", "uk", "italy", "ussr"][index % 5], "light", -2))];
  f.runFrame(100);
  assert.equal(f.canvas.width, Math.round(f.canvas.clientWidth * .75));
  assert.equal(f.canvas.height, Math.round(f.canvas.clientHeight * .75));
  f.tap(start, { pointerType: "touch" }); assert.equal(f.latest().selectedCount, 1);
  f.game.units = f.game.units.slice(0, 2100); f.controller.refresh(); f.runFrame(200);
  assert.equal(f.canvas.width, Math.round(f.canvas.clientWidth * .75), "edge fluctuations retain the current quality level");
  f.game.units = f.game.units.slice(0, 1700); f.controller.refresh(); f.runFrame(300);
  assert.equal(f.canvas.width, f.canvas.clientWidth, "less crowded views recover normal touch resolution");
  f.tap(start, { pointerType: "touch" }); assert.equal(f.latest().selectedCount, 1);
  assert.deepEqual({ x: selected.x, y: selected.y }, start); assert.equal(f.game.elapsed, 0);
});

test("world guest RAF renders and pans but never advances authoritative time, recruitment or aircraft health", t => {
  const f = battle(t), before = structuredClone(f.game);
  f.controller.setSpeed(3); f.runFrame(100); const initialView = { ...f.canvas.drawnView };
  f.canvas.focus(); f.canvas.emit("keydown", { key: "d" });
  for (const now of [200, 400, 800, 1200, 16000, 30000]) f.runFrame(now);
  f.window.emit("keyup", { key: "d" });
  assert.notEqual(f.canvas.drawnView.x, initialView.x, "the guest retains local camera controls");
  assert.ok(f.canvas.paints >= 6); assert.equal(f.frames.size, 1);
  assert.deepEqual(f.game, before, "only received host snapshots may advance a guest's game");
  assert.equal(f.saves.length, 0, "the guest renderer does not run host periodic simulation saves");
  assert.equal("money" in f.latest(), false); assert.equal(f.latest().armyCount, 2); assert.equal(f.latest().selectedCountry, "turkey");
});

test("world guest pointer selection and all order controls relay only the guest armies without optimistic engine mutations", t => {
  const f = battle(t), before = structuredClone(f.game); f.runFrame(100);
  f.tap(f.game.units[0]); assert.equal(f.latest().selectedCount, 1); assert.equal(f.latest().selectedKinds.light, 1);
  const goal = { x: f.game.units[0].x + 1.5, y: f.game.units[0].y + .5 };
  f.pointer("pointerdown", goal, { button: 2 });
  assert.equal(f.commands[0]?.kind, "move");
  const move = f.commands[0]; assert.equal(move.kind, "move");
  if (move.kind === "move") { assert.deepEqual(move.ids, [1]); close(move.point.x, goal.x); close(move.point.y, goal.y); }
  f.controller.deselect(); f.tap(f.game.units[1], { pointerType: "touch" });
  assert.equal(f.latest().selectedKinds.aircraft, 1);
  f.controller.stance("defend"); assert.deepEqual(f.commands.at(-1), { kind: "stance", ids: [2], stance: "defend" });
  f.controller.selectAll(); assert.equal(f.latest().selectedCount, 2);
  f.controller.stance("attack"); assert.deepEqual(f.commands.at(-1), { kind: "stance", ids: [1, 2], stance: "attack" });
  f.controller.deselect(); f.tap(f.game.units[2]); assert.equal(f.latest().selectedCount, 0, "the canonical host's armies are not selectable by the guest");
  f.controller.justify("germany"); f.controller.declare("germany");
  assert.deepEqual(f.commands.slice(-2), [{ kind: "justify", target: "germany" }, { kind: "declare", target: "germany" }]);
  assert.deepEqual(f.game, before); assert.equal(f.game.player, "germany");
});

test("stance buttons cancel an active touch arrow and report the relayed order without pretending it already moved armies", t => {
  const f = battle(t); f.runFrame(100); f.controller.selectAll(); f.controller.draw(true);
  const first = { x: turkeyCapital.x, y: turkeyCapital.y + 2 }, last = { x: first.x + 3, y: first.y + 1 };
  f.pointer("pointerdown", first, { pointerType: "touch", pointerId: 8 });
  f.pointer("pointermove", last, { pointerType: "touch", pointerId: 8 });
  assert.equal(f.canvas.captures.has(8), true);
  const before = structuredClone(f.game);
  f.controller.stance("attack");
  assert.equal(f.latest().drawMode, null); assert.equal(f.canvas.captures.size, 0);
  assert.deepEqual(f.commands, [{ kind: "stance", ids: [1, 2], stance: "attack" }]);
  assert.equal(f.messages.at(-1), `${copy.attack}: ${copy.orderSent}`);
  f.pointer("pointerup", last, { pointerType: "touch", pointerId: 8 });
  assert.equal(f.commands.length, 1, "finishing the cancelled gesture cannot replace the new stance with its old route");
  assert.deepEqual(f.game, before, "the guest waits for authoritative application");
});

test("local stance feedback distinguishes wartime deployment, peace, defense and holding", t => {
  const f = battle(t, { command: undefined }); f.controller.selectAll();
  f.controller.stance("attack"); assert.equal(f.messages.at(-1), copy.peacefulAttackOrdered);
  f.game.wars.push({ a: "turkey", b: "germany", at: 0 });
  f.controller.stance("attack"); assert.equal(f.messages.at(-1), copy.attackOrdered);
  f.controller.stance("defend"); assert.equal(f.messages.at(-1), copy.defendOrdered);
  f.controller.stance("hold"); assert.equal(f.messages.at(-1), copy.holdOrdered);
  f.controller.setPaused(true);
  const messages = f.messages.length; f.controller.stance("attack");
  assert.equal(f.messages.length, messages, "a disabled order must not claim to have been applied");
});

test("world pause polling preserves an in-progress guest offensive arrow and its pointer capture", t => {
  const f = battle(t, { initiallyPaused: true }); f.runFrame(100);
  f.controller.selectAll(); assert.equal(f.latest().selectedCount, 0, "initial online pause blocks input until the room resumes");
  f.controller.setPaused(false); f.controller.selectAll(); f.controller.draw(true);
  const axis = [{ x: turkeyCapital.x + .5, y: turkeyCapital.y + 2 }, { x: turkeyCapital.x + 2, y: turkeyCapital.y + 3 }, { x: turkeyCapital.x + 4, y: turkeyCapital.y + 2 }];
  f.pointer("pointerdown", axis[0], { pointerType: "touch", pointerId: 8 });
  f.pointer("pointermove", axis[1], { pointerType: "touch", pointerId: 8 });
  for (const now of [200, 350, 500]) { f.controller.setPaused(false); f.runFrame(now); assert.equal(f.latest().drawing, true); assert.ok(f.canvas.captures.has(8)); }
  f.pointer("pointerup", axis[2], { pointerType: "touch", pointerId: 8 });
  assert.equal(f.commands.length, 1); const plan = f.commands[0]; assert.equal(plan.kind, "plan");
  if (plan.kind === "plan") {
    assert.deepEqual(plan.ids, [1, 2]); assert.equal(plan.axis.length, 3);
    plan.axis.forEach((point, index) => { close(point.x, axis[index].x); close(point.y, axis[index].y); });
  }
  assert.equal(f.latest().drawing, false); assert.equal(f.canvas.captures.size, 0);
  assert.equal(f.game.units[0].order.mode, "hold", "the drawn arrow is submitted, not simulated locally");
});

test("unchanged room pause polling retains the host's partial fixed-step accumulator", t => {
  const f = battle(t, { country: "germany", simulate: true });
  f.runFrame(100); f.runFrame(160); close(f.game.elapsed, 0);
  f.controller.setPaused(false); f.runFrame(210); close(f.game.elapsed, .1);
  f.controller.setPaused(false); f.runFrame(260); f.controller.setPaused(false); f.runFrame(310);
  close(f.game.elapsed, .2); assert.equal(f.frames.size, 1); assert.equal(f.pauses(), 0); assert.equal(f.saves.length, 0);
});

test("snapshot refresh preserves the attached game and canonical host while refreshing guest HUD, selection and result perspective", t => {
  const f = battle(t), attached = f.game; f.runFrame(100); f.controller.selectAll();
  const snapshot = structuredClone(f.game); snapshot.elapsed = 2; snapshot.units = snapshot.units.filter(unit => unit.id !== 1);
  snapshot.countries.turkey.money = 123; snapshot.countries.germany.money = 999;
  snapshot.countries.turkey.losses = 7; snapshot.cities.find(city => city.owner === "turkey")!.owner = "germany";
  Object.assign(f.game, snapshot); const beforeRefresh = structuredClone(f.game);
  f.controller.refresh(); f.controller.refresh(); f.runFrame(400);
  assert.equal(f.game, attached); assert.equal(f.game.player, "germany"); assert.deepEqual(f.game.humanCountries, ["germany", "turkey"]);
  assert.deepEqual(f.game, beforeRefresh, "refresh is a read-only presentation update, including duplicate snapshots");
  assert.equal("money" in f.latest(), false); assert.equal(f.latest().cityCount, 0); assert.equal(f.latest().armyCount, 1);
  assert.equal(f.latest().selectedCount, 1); assert.equal(f.latest().selectedKinds.light, 0); assert.equal(f.latest().selectedKinds.aircraft, 1);
  f.controller.stance("hold"); assert.deepEqual(f.commands.at(-1), { kind: "stance", ids: [2], stance: "hold" });
  f.game.result = "won"; f.controller.refresh(); assert.equal(f.latest().result, "lost");
  f.game.result = "draw"; f.controller.refresh(); assert.equal(f.latest().result, "draw");
  assert.equal(f.game.player, "germany");
});

for (const simulate of [true, false]) test(`hidden ${simulate ? "host" : "guest"} battles cancel RAF, persist once and require explicit resume without catch-up`, t => {
  const f = battle(t, { simulate, country: simulate ? "germany" : "turkey" }); f.runFrame(100); f.runFrame(250);
  f.controller.selectAll(); f.controller.draw(true);
  const point = f.game.units.find(unit => unit.country === (simulate ? "germany" : "turkey"))!;
  f.pointer("pointerdown", point); assert.equal(f.canvas.captures.size, 1);
  const staleFrame = f.frames.values().next().value!, before = structuredClone(f.game);
  f.document.hidden = true; f.document.emit("visibilitychange");
  assert.equal(f.frames.size, 0); assert.equal(f.canvas.captures.size, 0); assert.equal(f.saves.length, 1); assert.equal(f.saves[0], f.game);
  assert.equal(f.pauses(), 1); f.controller.setPaused(false); staleFrame(10000);
  assert.equal(f.frames.size, 0); assert.deepEqual(f.game, before); assert.equal(f.saves.length, 1);
  f.document.hidden = false; f.document.emit("visibilitychange"); f.runFrame(20000); f.runFrame(21000);
  assert.deepEqual(f.game, before, "returning to the tab leaves the game paused");
  f.controller.setPaused(false); f.runFrame(30000); assert.deepEqual(f.game, before, "the first resumed frame discards background time");
  f.runFrame(30120); close(f.game.elapsed, before.elapsed + (simulate ? .1 : 0));
  if (!simulate) assert.deepEqual(f.game, before);
  assert.equal(f.frames.size, 1);
});

test("disposing an online world battle releases RAF, pointer capture, cached canvases, resize observation and all lifecycle listeners", t => {
  const f = battle(t); f.runFrame(100); f.controller.selectAll(); f.controller.draw(true); f.pointer("pointerdown", f.game.units[0]);
  const canvasEvents = ["pointerdown", "pointermove", "pointerup", "pointercancel", "lostpointercapture", "contextmenu", "wheel", "keydown", "blur"];
  const windowEvents = ["resize", "keyup", "blur", "pagehide", "pageshow"];
  assert.ok(f.canvas.listenerCount(...canvasEvents) > 0); assert.ok(f.document.listenerCount("visibilitychange") > 0); assert.ok(f.window.listenerCount(...windowEvents) > 0);
  const staleFrame = f.frames.values().next().value!; f.controller.dispose(); f.controller.dispose();
  assert.equal(f.frames.size, 0); assert.equal(f.canvas.captures.size, 0); assert.equal(f.canvas.style.touchAction, "pan-y");
  assert.equal(f.canvas.listenerCount(...canvasEvents), 0); assert.equal(f.document.listenerCount("visibilitychange"), 0); assert.equal(f.window.listenerCount(...windowEvents), 0);
  assert.ok(f.observers.length > 0 && f.observers.every(observer => observer.disconnected));
  assert.ok(f.document.canvases.length > 0 && f.document.canvases.every(canvas => canvas.width === 1 && canvas.height === 1));
  const hudCount = f.hud.length, paints = f.canvas.paints, before = structuredClone(f.game);
  staleFrame(2000); f.window.emit("resize"); f.window.emit("pageshow"); f.document.hidden = true; f.document.emit("visibilitychange");
  f.controller.refresh(); f.controller.setPaused(false); f.controller.selectAll(); f.pointer("pointerdown", f.game.units[0], { button: 2 });
  assert.equal(f.canvas.emit("contextmenu").defaultPrevented, false); assert.equal(f.frames.size, 0);
  assert.equal(f.hud.length, hudCount); assert.equal(f.canvas.paints, paints); assert.equal(f.saves.length, 0); assert.equal(f.pauses(), 0);
  assert.deepEqual(f.commands, []); assert.deepEqual(f.game, before);
});

test("world group selection is country-owned and touch defense lines relay a bounded polyline without mutating a guest", t => {
  const f = battle(t);
  f.game.groups = [
    { id: 11, country: "turkey", name: "Kuzey", color: "#76b5ff", ids: [1, 2], order: "hold", line: [], nextUpdate: 0 },
    { id: 12, country: "germany", name: "Batı", color: "#ff7070", ids: [3], order: "hold", line: [], nextUpdate: 0 },
  ];
  f.controller.selectGroup(12); assert.deepEqual(f.controller.selectedIds(), []);
  f.controller.selectGroup(11); assert.deepEqual(f.controller.selectedIds(), [1, 2]); assert.equal(f.latest().selectedGroupId, 11);
  f.controller.setLayer("military"); assert.equal(f.latest().layer, "military"); f.runFrame(100);
  const before = structuredClone(f.game);
  const points = Array.from({ length: 90 }, (_, index) => ({ x: turkeyCapital.x + index * .6, y: turkeyCapital.y + 2 + index % 2 }));
  f.controller.drawGroupLine("defend"); assert.equal(f.latest().drawMode, "defend");
  f.pointer("pointerdown", points[0], { pointerType: "touch", pointerId: 17 });
  for (const point of points.slice(1, -1)) f.pointer("pointermove", point, { pointerType: "touch", pointerId: 17 });
  f.pointer("pointerup", points.at(-1)!, { pointerType: "touch", pointerId: 17 });
  assert.equal(f.commands.length, 1); const command = f.commands[0]; assert.equal(command.kind, "group-order");
  if (command.kind === "group-order") {
    assert.equal(command.groupId, 11); assert.equal(command.order, "defend"); assert.equal(command.line!.length, 32);
    close(command.line![0].x, points[0].x); close(command.line!.at(-1)!.x, points.at(-1)!.x);
  }
  assert.equal(f.latest().drawing, false); assert.equal(f.canvas.captures.size, 0); assert.deepEqual(f.game, before);
});

test("pinch, a changed selection and hidden-tab pause cannot accidentally commit a group defense line", t => {
  const f = battle(t); f.game.groups = [{ id: 11, country: "turkey", name: "Kuzey", color: "#76b5ff", ids: [1, 2], order: "defend", line: [], nextUpdate: 0 }];
  f.controller.selectGroup(11); f.runFrame(100); f.controller.drawGroupLine("defend");
  const first = { x: turkeyCapital.x, y: turkeyCapital.y + 2 }, second = { x: first.x + 3, y: first.y + 1 };
  f.pointer("pointerdown", first, { pointerType: "touch", pointerId: 6 });
  f.pointer("pointermove", second, { pointerType: "touch", pointerId: 6 });
  f.pointer("pointerdown", second, { pointerType: "touch", pointerId: 7 });
  f.pointer("pointerup", first, { pointerType: "touch", pointerId: 6 });
  f.pointer("pointerup", second, { pointerType: "touch", pointerId: 7 });
  assert.deepEqual(f.commands, []);
  f.controller.selectAll(); assert.equal(f.latest().drawMode, null); assert.equal(f.latest().selectedGroupId, null);
  f.controller.selectGroup(11); f.controller.drawGroupLine("defend");
  f.pointer("pointerdown", first, { pointerType: "touch", pointerId: 8 });
  f.document.hidden = true; f.document.emit("visibilitychange");
  f.pointer("pointerup", second, { pointerType: "touch", pointerId: 8 });
  assert.deepEqual(f.commands, []); assert.equal(f.latest().drawMode, null); assert.equal(f.canvas.captures.size, 0); assert.equal(f.frames.size, 0);
});

test("a direct order still controls one army and pauses only that army's group automation", t => {
  const f = battle(t, { command: undefined });
  f.game.groups = [{ id: 11, country: "turkey", name: "Kuzey", color: "#76b5ff", ids: [1, 2], order: "defend", line: [], nextUpdate: 0 }];
  f.runFrame(100); f.tap(f.game.units[1], { pointerType: "touch" });
  assert.deepEqual(f.controller.selectedIds(), [2]);
  f.pointer("pointerdown", { x: f.game.units[1].x + 3, y: f.game.units[1].y + 2 }, { button: 2 });
  assert.equal(f.game.units[1].order.mode, "move"); assert.equal(f.game.units[1].groupPaused, true);
  assert.equal(Boolean(f.game.units[0].groupPaused), false); assert.equal(f.game.units[0].order.mode, "hold");
  assert.equal(f.latest().groupPausedCount, 1);
});

test("selected condition averages are perspective-safe and hidden foreign cities cannot be opened", t => {
  const f = battle(t); f.game.options = { difficulty: "normal", fog: true };
  Object.assign(f.game.units[0], { morale: 60, experience: 20, entrenchment: .5, entrenching: true });
  Object.assign(f.game.units[1], { morale: 80, experience: 40, entrenchment: .1, entrenching: false });
  f.controller.selectAll(); close(f.latest().selectedMorale, 70); close(f.latest().selectedExperience, 30); close(f.latest().selectedEntrenchment, 30);
  assert.equal(f.latest().selectedEntrenching, true, "aircraft do not affect the ground entrench toggle"); assert.equal(f.latest().selectedGroundCount, 1);
  const hiddenCity = f.game.cities.find(city => city.owner === "germany")!;
  f.controller.focusCountry("germany"); f.runFrame(100); f.tap(hiddenCity);
  assert.equal(f.latest().selectedCity, null);
  const ownCity = f.game.cities.find(city => city.owner === "turkey")!;
  f.controller.focusCountry("turkey"); f.runFrame(200); f.tap(ownCity); assert.equal(f.latest().selectedCity, ownCity.id);
});

test("group capacity presentation blocks only a new surviving group and permits full-group replacement", t => {
  const f = battle(t);
  f.game.units = Array.from({ length: 13 }, (_, index) => army(index + 1, "turkey", "light", index * 2 + 1));
  f.game.groups = f.game.units.slice(0, 12).map(unit => ({ id: unit.id, country: "turkey", name: `Grup ${unit.id}`,
    color: "#76b5ff", ids: [unit.id], order: "hold", line: [], nextUpdate: 0 }));
  f.runFrame(100); f.tap(f.game.units[12]); assert.equal(f.latest().groupCreationBlocked, true);
  f.controller.selectGroup(1); assert.equal(f.latest().groupCreationBlocked, false, "moving every member replaces an existing group");
  f.controller.selectAll(); assert.equal(f.latest().groupCreationBlocked, false, "merging all groups frees their former slots");
});

test("global group capacity reaches the UI as a boolean without publishing foreign group counts or names", t => {
  const f = battle(t);
  f.game.groups = [{ id: 1, country: "turkey", name: "Bizim grup", color: "#76b5ff", ids: [1], order: "hold", line: [], nextUpdate: 0 }];
  for (let index = 0; index < 23; index++) {
    const unit = army(index + 20, index < 12 ? "france" : "germany", "light", index + 30);
    f.game.units.push(unit); f.game.groups.push({ id: index + 2, country: unit.country, name: `Gizli grup ${index}`, color: "#ff7070", ids: [unit.id], order: "hold", line: [], nextUpdate: 0 });
  }
  f.runFrame(100); f.tap(f.game.units[1]); assert.equal(f.latest().groupCreationBlocked, true);
  assert.equal(JSON.stringify(f.latest()).includes("Gizli grup"), false);
  f.controller.selectGroup(1); assert.equal(f.latest().groupCreationBlocked, false);
});

test("fogged conquered land selects its current political owner without revealing foreign troops or city details", t => {
  const f = battle(t); f.game.options = { difficulty: "normal", fog: true };
  const city = f.game.cities.find(item => item.owner === "germany")!;
  city.owner = "france";
  f.game.territory[worldCell(city)] = countryIndexById.get("france")!; f.game.revision++;
  const foreign = army(20, "france", "light", 0); foreign.x = city.x; foreign.y = city.y; f.game.units.push(foreign);
  f.controller.focusCountry("germany"); f.runFrame(100); f.tap(city);
  assert.equal(f.latest().selectedCountry, "france", "public borders determine diplomacy selection even outside sight");
  assert.equal(f.latest().selectedCity, null, "hidden city dynamics remain unavailable");
  assert.equal(f.latest().selectedCount, 0, "political selection does not select an unseen foreign army");
  assert.deepEqual(f.commands, []);
});

for (const hz of [60, 120, 144]) test(`world drawing uses up to 120Hz on a jittery ${hz}Hz RAF without a second loop`, t => {
  const f = battle(t); f.runFrame(100); const painted = f.canvas.paints;
  for (let index = 1; index <= hz; index++) f.runFrame(100 + index * 1000 / hz + (index % 2 ? -.35 : .35));
  const target = Math.min(hz, 120);
  assert.ok(f.canvas.paints - painted >= target - 1 && f.canvas.paints - painted <= target + 1, `painted ${f.canvas.paints - painted} frames`);
  assert.equal(f.game.elapsed, 0, "guest drawing does not simulate"); assert.equal(f.frames.size, 1);
});

test("120Hz rendering preserves the fixed simulation clock and production rate", t => {
  const f = battle(t, { simulate: true });
  for (const city of f.game.cities) city.production = 0;
  f.runFrame(100);
  for (let index = 1; index <= 120; index++) f.runFrame(100 + index * 1000 / 120);
  close(f.game.elapsed, 1);
  assert.ok(f.game.cities.every(city => Math.abs(city.production - 1) < 1e-8));
  assert.equal(f.frames.size, 1);
});

test("country preview camera draws each 60Hz frame and stops painting when stationary", t => {
  const env = environment(t), canvas = new Canvas();
  const preview = startWorldPreview(canvas.element(), "turkey", () => {}); env.cleanup(() => preview.dispose());
  preview.zoom(4); canvas.focus(); canvas.emit("keydown", { key: "d" }); env.runFrame(100);
  const initial = canvas.paints;
  for (let index = 1; index <= 60; index++) env.runFrame(100 + index * 1000 / 60 + (index % 2 ? -.3 : .3));
  assert.ok(canvas.paints - initial >= 59);
  env.window.emit("keyup", { key: "d" }); const stopped = canvas.paints;
  env.runFrame(1200); env.runFrame(1300); assert.equal(canvas.paints, stopped);
});

const nearestArc = (canvas: Canvas, point: Point) => [...canvas.arcs].sort((a, b) =>
  Math.hypot(a.x - point.x, a.y - point.y) - Math.hypot(b.x - point.x, b.y - point.y))[0];

test("host drawing interpolates fixed-step movement between simulation ticks without changing authoritative positions", t => {
  const f = battle(t, { simulate: true }), unit = f.game.units[0], start = { x: unit.x, y: unit.y };
  const target = { x: unit.x + 3, y: unit.y };
  unit.order = { mode: "move", point: target }; unit.path = [target]; unit.waypoint = 0;
  f.runFrame(100); f.runFrame(200); const end = { x: unit.x, y: unit.y };
  assert.ok(end.x > start.x); close(f.game.elapsed, .1);
  close(nearestArc(f.canvas, start).x, start.x);
  f.runFrame(250); close(nearestArc(f.canvas, start).x, start.x + (end.x - start.x) * .5);
  close(unit.x, end.x); close(f.game.elapsed, .1);
  f.runFrame(275); close(nearestArc(f.canvas, start).x, start.x + (end.x - start.x) * .75);
  close(unit.x, end.x);
});

test("guest interpolation, zoomed tap and box selection use displayed coordinates; duplicate refresh does not restart motion", t => {
  const f = battle(t), unit = f.game.units[0], start = { x: unit.x, y: unit.y };
  f.game.units[1].x = start.x + .5; f.game.units[1].y = start.y + .05;
  f.runFrame(100); unit.x += .8; f.game.elapsed = 2; f.controller.refresh(); f.runFrame(150);
  const displayed = nearestArc(f.canvas, start); close(displayed.x, start.x + .8 * 50 / 1200); close(unit.x, start.x + .8);
  f.tap(displayed); assert.deepEqual(f.controller.selectedIds(), [unit.id], "the nearer canonical neighbor must not steal the visible dot's hit");
  f.controller.deselect(); f.controller.zoom(1.2); f.runFrame(166);
  const at = nearestArc(f.canvas, start);
  f.pointer("pointerdown", { x: at.x - .2, y: at.y - .2 });
  f.pointer("pointermove", { x: at.x + .2, y: at.y + .2 }); f.pointer("pointerup", { x: at.x + .2, y: at.y + .2 });
  assert.deepEqual(f.controller.selectedIds(), [unit.id]);
  f.controller.refresh(); f.runFrame(200); close(nearestArc(f.canvas, start).x, start.x + .8 * 100 / 1200);
  f.controller.setPaused(true); f.runFrame(216); close(nearestArc(f.canvas, unit).x, unit.x);
  f.controller.setPaused(false); f.runFrame(250); f.game.elapsed = 1; unit.x = start.x + .2; f.controller.refresh(); f.runFrame(300);
  close(nearestArc(f.canvas, unit).x, unit.x);
  f.game.units = f.game.units.filter(item => item.id !== unit.id); f.game.elapsed = 1.1; f.controller.refresh(); f.runFrame(350);
  assert.equal(f.latest().selectedCount, 0); assert.equal(f.canvas.arcs.some(arc => Math.abs(arc.x - unit.x) < 1e-8 && Math.abs(arc.y - unit.y) < 1e-8), false);
});

test("a newly revealed enemy snaps to its visible location instead of animating through unseen ground", t => {
  const f = battle(t); f.game.options = { difficulty: "normal", fog: true };
  f.game.units = f.game.units.filter(unit => unit.id !== 2);
  const own = f.game.units[0], enemy = f.game.units[1]; enemy.x = own.x + 6.5; enemy.y = own.y;
  f.runFrame(100); assert.equal(f.canvas.arcs.some(arc => Math.abs(arc.x - enemy.x) < 1e-8), false);
  const oldX = enemy.x; enemy.x = own.x + 5.8; f.game.elapsed = 2; f.controller.refresh(); f.runFrame(150);
  assert.ok(f.canvas.arcs.some(arc => Math.abs(arc.x - enemy.x) < 1e-8 && Math.abs(arc.y - enemy.y) < 1e-8));
  assert.equal(f.canvas.arcs.some(arc => arc.x > enemy.x + 1e-8 && arc.x <= oldX), false);
});

test("guest presentation never extrapolates while waiting and snaps large authoritative corrections", t => {
  const f = battle(t), unit = f.game.units[0], start = unit.x;
  f.runFrame(100); unit.x += .4; f.game.elapsed = 1; f.controller.refresh(); f.runFrame(1100);
  close(nearestArc(f.canvas, unit).x, start + .4);
  f.runFrame(1250); close(nearestArc(f.canvas, unit).x, start + .4); close(unit.x, start + .4);
  unit.x += 8; f.game.elapsed = 1.1; f.controller.refresh(); f.runFrame(1300);
  close(nearestArc(f.canvas, unit).x, unit.x);
  f.document.hidden = true; f.document.emit("visibilitychange"); unit.x += 3; f.game.elapsed = 3; f.controller.refresh();
  f.document.hidden = false; f.document.emit("visibilitychange"); f.runFrame(2000);
  close(nearestArc(f.canvas, unit).x, unit.x); assert.equal(f.game.elapsed, 3);
});

test("guest movement stays continuous throughout consecutive one-second snapshot intervals and stops at the known endpoint", t => {
  const f = battle(t), unit = f.game.units[0], start = { x: unit.x, y: unit.y };
  f.runFrame(100);
  for (let snapshot = 1; snapshot <= 2; snapshot++) {
    unit.x = start.x + snapshot * .4; f.game.elapsed = snapshot; f.controller.refresh();
    for (const fraction of [.25, .5, .75, 1]) {
      f.runFrame(100 + (snapshot - 1 + fraction) * 1000);
      close(nearestArc(f.canvas, start).x, start.x + (snapshot - 1 + fraction) * .4);
      close(unit.x, start.x + snapshot * .4);
    }
  }
  f.runFrame(2350); f.runFrame(3100);
  close(nearestArc(f.canvas, start).x, start.x + .8); close(f.game.elapsed, 2);
});

test("a coalesced touch drawing event reads layout once per projection, not once per path sample", t => {
  const f = battle(t); f.runFrame(100); f.controller.selectAll(); f.controller.draw(true);
  const start = f.game.units[0]; f.pointer("pointerdown", start, { pointerType: "touch" });
  const samples = Array.from({ length: 32 }, (_, index) => f.canvas.point({ x: start.x + index * .12, y: start.y + index % 2 * .1 }));
  const before = f.canvas.rectangles;
  f.pointer("pointermove", { x: start.x + 4, y: start.y }, { pointerType: "touch", getCoalescedEvents: () => samples });
  assert.ok(f.canvas.rectangles - before <= 3, `layout reads: ${f.canvas.rectangles - before}`);
  f.pointer("pointerup", { x: start.x + 4, y: start.y }, { pointerType: "touch" });
  assert.equal(f.commands.at(-1)?.kind, "plan");
});

test("camera frames reuse canvas dimensions while orientation, DPR and observer changes refresh rendering and selection", t => {
  const f = battle(t); f.runFrame(100); const measured = f.canvas.rectangles;
  f.canvas.focus(); f.canvas.emit("keydown", { key: "d" });
  for (let index = 1; index <= 30; index++) f.runFrame(100 + index * 1000 / 60);
  f.window.emit("keyup", { key: "d" });
  assert.equal(f.canvas.rectangles, measured, "painting and keyboard camera motion do not force layout");
  f.canvas.clientWidth = 390; f.canvas.clientHeight = 520; f.window.devicePixelRatio = 1;
  f.window.emit("orientationchange"); f.controller.focusCountry("turkey"); f.runFrame(650);
  assert.equal(f.canvas.width, 390); assert.equal(f.canvas.height, 520);
  f.tap(f.game.units[0], { pointerType: "touch" }); assert.deepEqual(f.controller.selectedIds(), [1]);
  f.controller.deselect(); f.canvas.clientWidth = 834; f.canvas.clientHeight = 420; f.window.devicePixelRatio = 3;
  for (const observer of f.observers) observer.notify(); f.runFrame(700);
  assert.equal(f.canvas.width, 1251); assert.equal(f.canvas.height, 630, "DPR remains capped at 1.5 on desktop");
  f.controller.zoom(1.2); f.runFrame(750);
  f.canvas.left = 17; f.canvas.top = 340; // Scrolling moves the canvas without resizing it.
  f.tap(f.game.units[0], { pointerType: "touch" }); assert.deepEqual(f.controller.selectedIds(), [1]);
  f.controller.setPaused(true); f.runFrame(800); f.canvas.clientWidth = 600; f.window.devicePixelRatio = 1;
  f.window.emit("pageshow"); f.runFrame(850); assert.equal(f.canvas.width, 600);
});

test("fresh pointer dimensions update the cached viewport before ResizeObserver delivers a resize", t => {
  const f = battle(t); f.runFrame(100);
  f.canvas.clientWidth = 390; f.canvas.clientHeight = 520;
  f.canvas.emit("pointerdown", { clientX: f.canvas.left + 195, clientY: f.canvas.top + 260, pointerType: "touch" });
  f.canvas.emit("pointercancel", { pointerType: "touch" }); f.runFrame(150);
  assert.equal(f.canvas.width, 585); assert.equal(f.canvas.height, 780);
  f.tap(f.game.units[0], { pointerType: "touch" }); assert.deepEqual(f.controller.selectedIds(), [1]);
});

test("stationary country preview remeasures only after resize and repaints a DPR-only change", t => {
  const env = environment(t), canvas = new Canvas(), preview = startWorldPreview(canvas.element(), "turkey", () => {});
  env.cleanup(() => preview.dispose()); env.runFrame(100); const measured = canvas.rectangles, painted = canvas.paints;
  env.runFrame(150); env.runFrame(200); assert.equal(canvas.rectangles, measured); assert.equal(canvas.paints, painted);
  env.window.devicePixelRatio = 1; env.window.emit("resize"); env.runFrame(250);
  assert.equal(canvas.width, 960); assert.equal(canvas.height, 600); assert.equal(canvas.paints, painted + 1);
  canvas.clientWidth = 390; canvas.clientHeight = 520;
  for (const observer of env.observers) observer.notify(); env.runFrame(300);
  assert.equal(canvas.width, 390); assert.equal(canvas.height, 520);
});

/** Keep the existing compact campaign fixture: the real worker initialization
 * validator is covered by simulation-runtime.test. Here the real step, command
 * and snapshot implementations run behind an asynchronous browser-like port. */
class BattleWorker extends Surface implements WorldSimulationPort {
  readonly requests: WorldSimulationRequest[] = [];
  readonly waiting: WorldSimulationRequest[] = [];
  private authority?: WorldGame;
  private encoder = createWorldSnapshotEncoder();
  private paused = true;
  private viewer = "";
  terminated = 0;
  postMessage(value: unknown) { const request = structuredClone(value) as WorldSimulationRequest; this.requests.push(request); this.waiting.push(request); }
  terminate() { this.terminated++; }
  process(): WorldSimulationResponse {
    const request = this.waiting.shift(); assert.ok(request);
    assert.notEqual(request.kind, "pack");
    if (request.kind === "init") {
      this.authority = request.game; this.encoder = createWorldSnapshotEncoder(); this.viewer = request.viewer ?? request.game.player;
      this.paused = request.paused !== false;
    }
    const game = this.authority!; assert.ok(game);
    if ("paused" in request && request.paused !== undefined) this.paused = request.paused;
    const commands = "commands" in request ? (request.commands ?? []).map(item => ({ id: item.id, applied: applyWorldCommand(game, item.actor, item.command) })) : [];
    const shots: Parameters<typeof stepWorld>[2] = [];
    let steps = 0;
    if (request.kind === "step" && !this.paused) for (; steps < request.steps && !game.result; steps++) stepWorld(game, WORLD_STEP, shots);
    const encoded = this.encoder.encode(game, request.kind === "init");
    return structuredClone({ kind: "state", generation: request.generation, requestId: request.requestId,
      packet: encoded.packet, shots, commands, steps, paused: this.paused,
      visibleIds: visibleWorldUnits(game, this.viewer).map(unit => unit.id),
      suppliedIds: game.units.filter(unit => unit.country === this.viewer && unit.hp > 0 && worldSupplied(game, unit)).map(unit => unit.id),
      summary: summaryWorld(game, new Set(), this.viewer) }, { transfer: encoded.transfer });
  }
  async deliver(response: WorldSimulationResponse) { await Promise.resolve(); this.emit("message", { data: response }); await Promise.resolve(); }
  async next() { await this.deliver(this.process()); }
}

test("an in-flight worker step cannot block 120 camera frames or cause main-thread simulation", async t => {
  const worker = new BattleWorker(), f = battle(t, { simulate: true, command: undefined, worker: () => worker });
  await worker.next(); f.runFrame(100); f.runFrame(200);
  assert.equal(worker.waiting.length, 1); assert.equal(worker.waiting[0].kind, "step");
  const before = structuredClone(f.game), painted = f.canvas.paints, view = { ...f.canvas.drawnView };
  f.canvas.focus(); f.canvas.emit("keydown", { key: "d" });
  for (let frame = 1; frame <= 120; frame++) f.runFrame(200 + frame * 1000 / 120);
  f.window.emit("keyup", { key: "d" });
  assert.ok(f.canvas.paints - painted >= 119, "drawing remains independent of the blocked worker");
  assert.notEqual(f.canvas.drawnView.x, view.x, "camera input still responds while simulation is busy");
  assert.deepEqual(f.game, before, "render frames must not secretly run a second simulation");
  assert.equal(worker.requests.filter(request => request.kind === "step").length, 1);
  assert.equal(f.frames.size, 1);
});

test("hiding a worker battle saves after its pause barrier and resumes without background catch-up", async t => {
  const worker = new BattleWorker(), f = battle(t, { simulate: true, command: undefined, worker: () => worker });
  await worker.next(); f.runFrame(100); f.runFrame(210);
  const inFlight = worker.process(); close(f.game.elapsed, 0);
  f.document.hidden = true; f.document.emit("visibilitychange");
  assert.equal(f.frames.size, 0); assert.equal(f.saves.length, 0, "save must await authoritative in-flight work");
  await worker.deliver(inFlight); close(f.game.elapsed, .1);
  assert.equal(worker.waiting[0]?.kind, "barrier");
  await worker.next(); await Promise.resolve(); await Promise.resolve();
  assert.equal(f.saves.length, 1); close(f.saves[0].elapsed, .1);
  assert.equal(worker.waiting.length, 0); assert.equal(f.frames.size, 0);
  f.document.hidden = false; f.document.emit("visibilitychange"); f.runFrame(100000);
  close(f.game.elapsed, .1); assert.equal(worker.waiting.length, 0, "returning to the tab still requires explicit resume");
  f.controller.setPaused(false); f.runFrame(100020);
  // Real wall time makes the normal autosave due, but its barrier must not
  // turn the hidden interval into simulation time.
  assert.equal(worker.waiting.at(0)?.kind, "barrier"); await worker.next(); close(f.game.elapsed, .1);
  f.runFrame(100130);
  assert.equal(worker.waiting.length, 1);
  const request = worker.waiting.at(0)!; assert.equal(request.kind, "step"); if (request.kind === "step") assert.equal(request.steps, 1);
  await worker.next(); close(f.game.elapsed, .2);
});

test("disposing a worker battle terminates once and late replies cannot repaint or mutate its campaign", async t => {
  const worker = new BattleWorker(); let starts = 0;
  const f = battle(t, { simulate: true, command: undefined, worker: () => { starts++; return worker; } });
  await worker.next(); f.runFrame(100); f.runFrame(210);
  const late = worker.process(), before = structuredClone(f.game), notified = f.hud.length, paints = f.canvas.paints;
  f.controller.dispose(); f.controller.dispose();
  assert.equal(starts, 1); assert.equal(worker.terminated, 1); assert.equal(f.frames.size, 0);
  assert.equal(worker.listenerCount("message", "error", "messageerror"), 0);
  await worker.deliver(late); worker.emit("error");
  assert.deepEqual(f.game, before); assert.equal(f.hud.length, notified); assert.equal(f.canvas.paints, paints);
});

test("a worker failure during pause/menu barriers saves its last acknowledged state once", async t => {
  const worker = new BattleWorker(), f = battle(t, { simulate: true, command: undefined, worker: () => worker });
  await worker.next(); f.runFrame(100); f.runFrame(210); await worker.next();
  close(f.game.elapsed, .1);
  const confirmed = structuredClone(f.game);
  f.controller.setPaused(true);
  assert.equal(worker.waiting[0]?.kind, "barrier");
  const late = worker.process(), menuSave = f.controller.save();
  assert.equal(f.saves.length, 0, "pause and menu are still waiting for worker barriers");
  worker.emit("error");
  await menuSave; await Promise.resolve(); await Promise.resolve();
  assert.equal(f.saves.length, 1, "fallback persists the confirmed mirror despite the existing pause");
  assert.deepEqual(f.saves[0], confirmed);
  assert.equal(worker.terminated, 1); assert.ok(f.messages.includes(copy.workerFallback));
  await worker.deliver(late); f.runFrame(1000); f.runFrame(2000);
  assert.deepEqual(f.game, confirmed, "failure recovery stays paused and rejects late worker state");
  assert.equal(f.saves.length, 1);
  assert.equal(worker.requests.filter(request => request.kind === "step").length, 1);
});
