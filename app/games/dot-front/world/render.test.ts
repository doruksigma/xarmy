import assert from "node:assert/strict";
import test from "node:test";
import type { TestContext } from "node:test";
import { CAPTURE, units } from "../config";
import { createWorldRenderer, toWorld, viewOf } from "./render";
import type { WorldRenderState } from "./render";
import { cities, countries, initialOwners, countryIndexById, COLS, ROWS, CELL } from "./geography";
import type { WorldGame, WorldUnit } from "./types";
import { invalidateWorldVisibility } from "./visibility";
import { worldUnitStats } from "./combat";

type Paint = { method: string; args: unknown[]; fill: unknown; stroke: unknown; font: unknown };
class Canvas {
  width = 960; height = 600; calls: Paint[] = [];
  state: Record<string, unknown> = {};
  context = new Proxy(this.state, {
    get: (state, key: string) => {
      if (key === "createRadialGradient") return () => ({ addColorStop() {} });
      if (key === "createImageData") return (width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) });
      if (key === "measureText") return (text: string) => ({ width: text.length * Number(String(state.font ?? "12px").match(/[\d.]+(?=px)/)?.[0] ?? 12) * .52 });
      return state[key] ?? ((...args: unknown[]) => this.calls.push({ method: key, args, fill: state.fillStyle, stroke: state.strokeStyle, font: state.font }));
    },
    set: (state, key: string, value) => { state[key] = value; return true; },
  });
  getContext() { return this.context; }
  element() { return this as unknown as HTMLCanvasElement; }
}
class Drawing {
  calls: { method: string; args: number[] }[] = [];
  constructor(public svg = "") {}
  moveTo(...args: number[]) { this.calls.push({ method: "moveTo", args }); }
  lineTo(...args: number[]) { this.calls.push({ method: "lineTo", args }); }
}
function environment(t: TestContext) {
  const canvases: Canvas[] = [], paths: Drawing[] = [];
  const values = {
    document: { createElement() { const canvas = new Canvas(); canvases.push(canvas); return canvas; } },
    Path2D: class extends Drawing { constructor(svg = "") { super(svg); paths.push(this); } },
  };
  const originals = Object.fromEntries(Object.keys(values).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries(values)) Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  t.after(() => { for (const key of Object.keys(values)) {
    if (originals[key]) Object.defineProperty(globalThis, key, originals[key]!); else Reflect.deleteProperty(globalThis, key);
  } });
  return { canvases, paths };
}
function campaign(): WorldGame {
  return { version: 1, id: "world-render", player: "turkey", elapsed: 0, nextId: 1, seed: 1, month: 0, nextAi: 0,
    territory: new Uint16Array(initialOwners), revision: 0, countries: {}, cities: [], units: [], wars: [], justifications: [], events: [], nextEvent: 1, result: null };
}
function army(id: number, country: string, kind: WorldUnit["kind"], x: number, y: number): WorldUnit {
  return { id, country, kind, x, y, hp: worldUnitStats(kind).hp, cooldown: 0, stance: "manual", order: { mode: "hold" },
    path: [], waypoint: 0, replan: 0, nextOrder: 0, pocketed: false };
}

test("embarked ground armies draw colored transport hulls with cargo marks while aircraft remain planes", t => {
  environment(t); const game = campaign(), canvas = new Canvas();
  game.units = ["light", "heavy", "artillery", "aircraft"].map((kind, index) => ({
    ...army(index + 1, "turkey", kind as WorldUnit["kind"], 317 + index, 99),
    transport: { phase: "sea" as const, cityId: "test-city", coast: { x: 317, y: 99 }, berth: { x: 317, y: 99.5 }, target: { x: 317, y: 101 } },
    path: [{ x: 317 + index, y: 101 }], entrenchment: .5,
  }));
  const plane = game.units[3]; plane.hp = worldUnitStats("aircraft").hp / 2;
  const before = structuredClone(game), renderer = createWorldRenderer(canvas.element(), null); t.after(() => renderer.dispose());
  const view = viewOf(960, 600, { x: 319, y: 99, zoom: 20 });
  renderer.paint(game, view, new Set(), null, null, [], []);
  assert.equal(canvas.calls.filter(call => call.method === "moveTo" && call.args[0] === 1.05 && call.args[1] === 0).length, 3,
    "only the three ground types draw a pointed boat hull");
  assert.equal(canvas.calls.filter(call => call.method === "stroke" && call.stroke === "#c5e4ef99").length, 3);
  assert.ok(canvas.calls.some(call => call.method === "strokeRect" && call.args[0] === -.4), "armor cargo has its distinct rectangular mark");
  assert.ok(canvas.calls.some(call => call.method === "moveTo" && call.args[0] === -.4 && call.args[1] === -.17), "artillery cargo has a crossed mark");
  assert.ok(canvas.calls.some(call => call.method === "fill" && call.fill === "#00000040"), "the plane retains its aircraft shadow even with an invalid transport claim");
  assert.equal(canvas.calls.some(call => call.method === "stroke" && call.stroke === "#d9bb81"), false,
    "transported passengers and planes never show ground entrenchment");
  const bar = canvas.calls.find(call => call.method === "fillRect" && call.fill === "#e8ecc6")!;
  assert.equal(bar.args[2], 8 / view.scale, "15/30 aircraft HP renders a half health bar");
  assert.deepEqual(game, before, "boat drawing never changes the passenger's kind, position, HP or orders");
});

test("embark and disembark invalidate dense stationary body and detail caches without moving the formation", t => {
  const env = environment(t), game = campaign(), canvas = new Canvas();
  game.units = Array.from({ length: 1200 }, (_, index) => army(index + 1, "turkey", "light", 319, 99));
  const tracked = game.units[0], renderer = createWorldRenderer(canvas.element(), null); t.after(() => renderer.dispose());
  const view = viewOf(960, 600, { x: 319, y: 99, zoom: 20 }), selected = new Set([tracked.id]);
  const paint = () => { canvas.calls = []; renderer.paint(game, view, selected, null, null, [], [],
    { suppliedIds: new Set(game.units.map(unit => unit.id)) }); };
  const glyph = (boat: boolean) => env.canvases.find(surface => surface.width < 100 && surface.calls.some(call =>
    boat ? call.method === "moveTo" && call.args[0] === 1.05 && call.args[1] === 0
      : call.method === "fill" && call.fill === "#3700ff" && !surface.calls.some(item => item.method === "moveTo" && item.args[0] === 1.05)))!;
  paint(); paint(); const land = glyph(false);
  const layer = env.canvases.find(surface => surface.width === canvas.width && surface.calls.some(call => call.method === "drawImage" && call.args[0] === land))!;
  const details = env.canvases.find(surface => surface.width === canvas.width && surface.calls.some(call => call.method === "stroke" && call.stroke === "#ffffff"))!;
  assert.ok(layer && details && land);
  const oldDraws = layer.calls.length, oldDetails = details.calls.length;
  tracked.transport = { phase: "afloat", cityId: "test-city", coast: { x: 319, y: 98.5 }, berth: { x: 319, y: 99 }, target: { x: 319, y: 99 } };
  paint(); const boat = glyph(true); assert.ok(boat);
  assert.ok(layer.calls.slice(oldDraws).some(call => call.method === "drawImage" && call.args[0] === boat), "a mode-only change replaces the cached land sprite");
  assert.ok(details.calls.length > oldDetails, "the selected hull's larger marker updates in the same paint");
  const bodyCalls = layer.calls.length, detailCalls = details.calls.length;
  paint(); assert.equal(layer.calls.length, bodyCalls); assert.equal(details.calls.length, detailCalls, "unchanged afloat transport remains cached");
  delete tracked.transport; paint();
  const next = layer.calls.slice(bodyCalls).filter(call => call.method === "drawImage");
  assert.ok(next.length > 0 && next.every(call => call.args[0] === land), "disembarking clears the hull and reuses only ground sprites");
  assert.equal(tracked.kind, "light"); assert.equal(tracked.x, 319); assert.equal(tracked.y, 99);
});

test("dense armies reuse exact colored 2D glyphs while selection, health, direction and presentation remain live", t => {
  const env = environment(t), game = campaign(), canvas = new Canvas();
  const kinds = ["light", "heavy", "artillery", "aircraft"] as const;
  game.wars = [{ a: "turkey", b: "germany", at: 0 }];
  game.units = Array.from({ length: 600 }, (_, index) => army(index + 1, index % 8 < 4 ? "turkey" : "germany",
    kinds[index % 4], 317 + index % 30 * .12, 97 + Math.floor(index / 30) * .12));
  const tracked = game.units[0], heavy = game.units[1], aircraft = game.units[3];
  heavy.hp /= 2; tracked.morale = 40; tracked.entrenchment = .5;
  aircraft.order = { mode: "move", point: { x: 320, y: 102 } }; aircraft.path = [aircraft.order.point];
  const positions = new Map([[tracked.id, { x: tracked.x + .1, y: tracked.y }]]);
  const view = viewOf(960, 600, { x: 319, y: 99, zoom: 20 });
  const renderer = createWorldRenderer(canvas.element(), null); t.after(() => renderer.dispose());
  const paint = () => renderer.paint(game, view, new Set([tracked.id]), null, null, [], [], { unitPositions: positions });
  const before = structuredClone(game); paint();
  const glyphs = env.canvases.slice(5).filter(surface => surface.width < 100 && surface.height < 100);
  assert.equal(glyphs.length, 8, "six hundred armies share only four kinds × two faction colors");
  assert.deepEqual(new Set(glyphs.flatMap(surface => surface.calls.filter(call => call.method === "fill").map(call => call.fill))),
    new Set(["#3700ff", "#ff0000", "#00000040", "#14252a"]));
  const counts = glyphs.map(surface => surface.calls.length);
  const blits = () => canvas.calls.filter(call => call.method === "drawImage" && glyphs.includes(call.args[0] as Canvas));
  assert.equal(blits().length, 600, "every visible army still gets an individual glyph");
  assert.ok(canvas.calls.some(call => call.method === "stroke" && call.stroke === "#ffffff"), "selection stays a live ring");
  assert.ok(canvas.calls.some(call => call.method === "fillRect" && call.fill === "#e8ecc6"), "health bars are not baked into the icon");
  assert.ok(canvas.calls.some(call => call.method === "stroke" && call.stroke === "#d9bb81"));
  assert.ok(canvas.calls.some(call => call.method === "fillRect" && call.fill === "#6ed8c1"));
  const originalX = Number(blits()[0].args[1]);
  canvas.calls = []; positions.set(tracked.id, { x: tracked.x + .2, y: tracked.y }); paint();
  assert.equal(blits().length, 600);
  assert.ok(Math.abs(Number(blits()[0].args[1]) - originalX - .1) < 1e-10, "interpolation still moves each glyph between simulation ticks");
  assert.deepEqual(glyphs.map(surface => surface.calls.length), counts, "a fresh display frame does not rebuild any unit paths");
  assert.deepEqual(game, before, "the glyph cache changes no positions, health, orders or visibility");
  renderer.dispose(); assert.ok(env.canvases.every(surface => surface.width === 1 && surface.height === 1));
});

test("dense cached glyphs honor fog, viewport culling and resolution changes without leaking hidden armies", t => {
  const env = environment(t), game = campaign(), canvas = new Canvas();
  game.options = { difficulty: "normal", fog: true };
  game.wars = [{ a: "turkey", b: "germany", at: 0 }];
  game.units = Array.from({ length: 80 }, (_, index) => army(index + 1, "turkey", "light", 319 + index % 8 * .1, 99 + Math.floor(index / 8) * .1));
  const hidden = army(81, "germany", "heavy", 330, 99), offscreen = army(82, "turkey", "light", 450, 240);
  game.units.push(hidden, offscreen);
  const renderer = createWorldRenderer(canvas.element(), null); t.after(() => renderer.dispose());
  const view = viewOf(960, 600, { x: 319, y: 99, zoom: 20 });
  const paint = () => renderer.paint(game, view, new Set([hidden.id]), null, null, [], []);
  paint();
  const glyphs = env.canvases.filter(surface => surface.calls.some(call => call.method === "fill" && call.fill === "#3700ff") && surface.width < 100);
  assert.equal(glyphs.length, 1);
  assert.equal(canvas.calls.filter(call => call.method === "drawImage" && call.args[0] === glyphs[0]).length, 80);
  assert.ok(!env.canvases.some(surface => surface.width < 100 && surface.calls.some(call => call.method === "fill" && call.fill === "#ff0000")));
  const firstWidth = glyphs[0].width;
  canvas.width *= 1.5; canvas.height *= 1.5; canvas.calls = []; paint();
  const replacement = env.canvases.find(surface => surface.width > firstWidth && surface.width < 100 &&
    surface.calls.some(call => call.method === "fill" && call.fill === "#3700ff"));
  assert.ok(replacement, "new pixel density obtains a crisp backing glyph without changing world coordinates");
  assert.equal(canvas.calls.filter(call => call.method === "drawImage" && call.args[0] === replacement).length, 80);
  game.options.fog = false; canvas.calls = []; paint();
  assert.ok(env.canvases.some(surface => surface.width < 100 && surface.calls.some(call => call.method === "fill" && call.fill === "#ff0000")),
    "only the fog-off positive control creates the hostile glyph");
});

test("stationary support glyphs blit without per-army Canvas state stacks and moving support keeps its exact heading", t => {
  const env = environment(t), game = campaign(), canvas = new Canvas();
  game.units = Array.from({ length: 600 }, (_, index) => army(index + 1, "turkey", index % 2 ? "aircraft" : "artillery", 319, 99));
  const renderer = createWorldRenderer(canvas.element(), null); t.after(() => renderer.dispose());
  const view = viewOf(960, 600, { x: 319, y: 99, zoom: 20 });
  const paint = () => { canvas.calls = []; renderer.paint(game, view, new Set(), null, null, [], []); };
  paint();
  const glyphs = env.canvases.filter(surface => surface.width < 100 && surface.height < 100);
  assert.equal(canvas.calls.filter(call => call.method === "drawImage" && glyphs.includes(call.args[0] as Canvas)).length, 600);
  assert.equal(canvas.calls.filter(call => call.method === "rotate").length, 0);
  assert.equal(canvas.calls.filter(call => call.method === "save").length, 1, "only the map projection needs a state stack");
  assert.equal(canvas.calls.filter(call => call.method === "restore").length, 1);
  game.units[0].path = [{ x: 319, y: 100 }]; paint();
  assert.equal(canvas.calls.filter(call => call.method === "rotate").length, 0);
  assert.equal(canvas.calls.filter(call => call.method === "save").length, 1);
  assert.equal(canvas.calls.filter(call => call.method === "restore").length, 1);
  const angle = Math.PI / 2, scale = view.scale;
  assert.ok(canvas.calls.some(call => call.method === "setTransform" &&
    JSON.stringify(call.args) === JSON.stringify([scale * Math.cos(angle), scale * Math.sin(angle), -scale * Math.sin(angle), scale * Math.cos(angle),
      view.x + scale * 319, view.y + scale * 99])), "the direct matrix retains the exact vertical heading and world position");
  assert.ok(canvas.calls.some(call => call.method === "setTransform" &&
    JSON.stringify(call.args) === JSON.stringify([scale, 0, 0, scale, view.x, view.y])), "the ordinary world matrix is restored after the icon");
});

test("dense army bodies finish before live health, morale and selection overlays without dropping any formation", t => {
  const env = environment(t), game = campaign(), canvas = new Canvas();
  game.units = Array.from({ length: 600 }, (_, index) => army(index + 1, "turkey", index % 4 === 3 ? "aircraft" : "light", 319, 99));
  const tracked = game.units[0]; tracked.hp = units.light.hp / 2; tracked.morale = 60; tracked.entrenchment = .25;
  const renderer = createWorldRenderer(canvas.element(), null); t.after(() => renderer.dispose());
  const view = viewOf(960, 600, { x: 319, y: 99, zoom: 20 });
  const paint = () => { canvas.calls = []; renderer.paint(game, view, new Set([tracked.id]), null, null, [], []); };
  paint(); const glyphs = env.canvases.filter(surface => surface.width < 100 && surface.height < 100);
  const bodyIndexes = canvas.calls.flatMap((call, index) => call.method === "drawImage" && glyphs.includes(call.args[0] as Canvas) ? [index] : []);
  assert.equal(bodyIndexes.length, 600);
  const health = canvas.calls.findIndex(call => call.method === "fillRect" && call.fill === "#e8ecc6");
  const morale = canvas.calls.findIndex(call => call.method === "fillRect" && call.fill === "#6ed8c1");
  const selected = canvas.calls.findIndex(call => call.method === "stroke" && call.stroke === "#ffffff");
  const trench = canvas.calls.findIndex(call => call.method === "stroke" && call.stroke === "#d9bb81");
  assert.ok([health, morale, selected, trench].every(index => index > bodyIndexes.at(-1)!));
  const healthWidth = Number(canvas.calls[health].args[2]), moraleWidth = Number(canvas.calls[morale].args[2]);
  tracked.hp /= 2; tracked.morale = 30; paint();
  assert.equal(Number(canvas.calls.find(call => call.method === "fillRect" && call.fill === "#e8ecc6")!.args[2]), healthWidth / 2);
  assert.equal(Number(canvas.calls.find(call => call.method === "fillRect" && call.fill === "#f18e75")!.args[2]), moraleWidth / 2);
});

test("crowded views simplify only ordinary unselected morale while wounded, selected and critical details remain live", t => {
  const env = environment(t), game = campaign(), canvas = new Canvas();
  game.units = Array.from({ length: 700 }, (_, index) => ({ ...army(index + 1, "turkey", "light", 319, 99), morale: 80 }));
  game.units[1].morale = 25; game.units[2].hp /= 2; game.units[3].entrenchment = .25; game.units[4].pocketed = true;
  const renderer = createWorldRenderer(canvas.element(), null); t.after(() => renderer.dispose());
  const view = viewOf(960, 600, { x: 319, y: 99, zoom: 20 });
  const paint = () => { canvas.calls = []; renderer.paint(game, view, new Set([1]), null, null, [], []); };
  paint(); const glyphs = env.canvases.filter(surface => surface.width < 100 && surface.height < 100);
  assert.equal(canvas.calls.filter(call => call.method === "drawImage" && glyphs.includes(call.args[0] as Canvas)).length, 700);
  assert.equal(canvas.calls.filter(call => call.method === "fillRect" && call.fill === "#6ed8c1").length, 1, "selected normal morale stays visible");
  assert.equal(canvas.calls.filter(call => call.method === "fillRect" && call.fill === "#f18e75").length, 1, "unselected critical morale stays visible");
  assert.equal(canvas.calls.filter(call => call.method === "fillRect" && call.fill === "#e8ecc6").length, 2, "both selected and wounded health stay visible");
  assert.ok(canvas.calls.some(call => call.method === "stroke" && call.stroke === "#d9bb81"));
  assert.ok(canvas.calls.some(call => call.method === "stroke" && call.stroke === "#ffba57"));
  game.units[1].morale = 10; paint();
  assert.equal(Number(canvas.calls.find(call => call.method === "fillRect" && call.fill === "#f18e75")!.args[2]), 16 / view.scale * .1);
  for (const unit of game.units.slice(5)) { unit.x = 450; unit.y = 200; }
  invalidateWorldVisibility(game); paint();
  assert.equal(canvas.calls.filter(call => call.method === "fillRect" && call.fill === "#6ed8c1").length, 4,
    "once fewer armies are on screen, ordinary morale detail returns even with 700 armies in the world");
});

test("world projection preserves picking under arbitrary camera zoom and viewport sizes", () => {
  for (const [width, height, zoom] of [[960, 600, 1], [390, 844, 12], [1200, 760, 30]]) {
    const camera = { x: 319.2, y: 99.1, zoom }, view = viewOf(width, height, camera), point = { x: 322, y: 101 };
    assert.deepEqual(toWorld(view, { x: width / 2, y: height / 2 }), { x: camera.x, y: camera.y });
    const decoded = toWorld(view, { x: point.x * view.scale + view.x, y: point.y * view.scale + view.y });
    assert.ok(Math.hypot(point.x - decoded.x, point.y - decoded.y) < 1e-10);
  }
});

test("dense stationary bodies and tactical details use three bounded viewport layers without stale state", t => {
  const env = environment(t), game = campaign(), canvas = new Canvas();
  game.units = Array.from({ length: 1200 }, (_, index) => army(index + 1, "turkey", index % 4 ? "light" : "aircraft", 319, 99));
  const tracked = game.units[1], moving = game.units[2]; tracked.hp /= 2; tracked.morale = 25; tracked.entrenchment = .5;
  moving.path = [{ x: 320, y: 99 }]; moving.hp /= 2;
  const positions = new Map([[moving.id, { x: 319.25, y: 99 }]]), selected = new Set([tracked.id]);
  let roster = game.units, view = viewOf(960, 600, { x: 319, y: 99, zoom: 20 });
  const renderer = createWorldRenderer(canvas.element(), null); t.after(() => renderer.dispose());
  const paint = () => { canvas.calls = []; renderer.paint(game, view, selected, null, null, [], [],
    { viewportUnits: roster, unitPositions: positions, suppliedIds: new Set(roster.map(unit => unit.id)) }); };
  const glyphs = () => env.canvases.filter(surface => surface.width < 100 && surface.calls.some(call => call.method === "fill" && call.fill === "#3700ff"));
  const layers = () => env.canvases.filter(surface => surface.width === canvas.width && surface.height === canvas.height &&
    surface.calls.some(call => call.method === "clearRect"));
  paint(); const before = env.canvases.length; paint();
  const caches = env.canvases.slice(before), bodyLayers = caches.filter(surface => surface.calls.some(call => call.method === "drawImage"));
  const detailLayer = caches.find(surface => surface.calls.some(call => call.method === "fillRect" && call.fill === "#e8ecc6"))!;
  assert.equal(caches.length, 3); assert.equal(bodyLayers.length, 2); assert.ok(detailLayer);
  assert.equal(bodyLayers.flatMap(surface => surface.calls.filter(call => call.method === "drawImage")).length, 1199);
  assert.equal(canvas.calls.filter(call => call.method === "drawImage" && glyphs().includes(call.args[0] as Canvas)).length, 1);
  const counts = caches.map(surface => surface.calls.length); paint();
  assert.deepEqual(caches.map(surface => surface.calls.length), counts, "unchanged bodies and tactical values are not rerasterized");
  const unselected = game.units[3]; unselected.morale = 60; paint(); unselected.morale = 80; paint();
  assert.deepEqual(caches.map(surface => surface.calls.length), counts, "hidden ordinary morale recovery does not invalidate the HUD");
  unselected.morale = 20; paint();
  assert.ok(detailLayer.calls.length > counts[2], "crossing the critical morale threshold immediately redraws its warning");
  assert.equal(canvas.calls.filter(call => call.method === "fillRect" && call.fill === "#e8ecc6").length, 1,
    "moving health remains a live overlay above stationary details");
  const bodyCounts = bodyLayers.map(surface => surface.calls.length), detailBefore = detailLayer.calls.length;
  tracked.hp /= 2; tracked.morale = 10; selected.clear(); tracked.pocketed = true; paint();
  assert.deepEqual(bodyLayers.map(surface => surface.calls.length), bodyCounts);
  const updates = detailLayer.calls.slice(detailBefore);
  assert.ok(updates.some(call => call.method === "fillRect" && call.fill === "#f18e75" && call.args[2] === 16 / view.scale * .1));
  assert.ok(updates.some(call => call.method === "stroke" && call.stroke === "#ffba57"));
  assert.ok(updates.some(call => call.method === "fillRect" && call.fill === "#ffba57" && call.args[2] === 4 / view.scale));
  const allocated = env.canvases.length; tracked.x += .01; paint();
  assert.equal(env.canvases.length, allocated, "pose changes reuse the viewport backing surfaces");
  const ground = bodyLayers[0], previous = ground.calls.length; roster = roster.filter(unit => unit.id !== tracked.id); paint();
  assert.equal(ground.calls.slice(previous).filter(call => call.method === "drawImage").length, 898,
    "fog roster changes repaint exactly the remaining stationary ground formations");
  positions.set(moving.id, { x: 319.5, y: 99 }); paint();
  assert.ok(canvas.calls.some(call => call.method === "fillRect" && call.fill === "#e8ecc6" &&
    call.args[0] === 319.5 - 8 / view.scale), "interpolated moving HUD uses the same presented coordinates as the body");
  assert.equal(layers().filter(surface => caches.includes(surface)).length, 3);
  assert.ok(caches.reduce((sum, surface) => sum + surface.width * surface.height, 0) <= 8 * 1024 * 1024);
  view = viewOf(960, 600, { x: 319.01, y: 99, zoom: 20 }); paint();
  assert.ok(caches.every(surface => surface.width === 1), "camera changes retire every cached physical-pixel layer");
  paint(); const densityLayers = env.canvases.slice(allocated).filter(surface => surface.width === canvas.width);
  canvas.width = 1440; canvas.height = 900; paint();
  assert.ok(densityLayers.every(surface => surface.width === 1));
  renderer.dispose(); assert.ok(env.canvases.every(surface => surface.width === 1 && surface.height === 1));
});

test("dense viewport layers fall back without allocating an oversized backing store", t => {
  const env = environment(t), game = campaign(), canvas = new Canvas(); canvas.width = 3840; canvas.height = 2160;
  game.units = Array.from({ length: 1200 }, (_, index) => army(index + 1, "turkey", "light", 319, 99));
  const renderer = createWorldRenderer(canvas.element(), null); t.after(() => renderer.dispose());
  const view = viewOf(960, 600, { x: 319, y: 99, zoom: 20 });
  renderer.paint(game, view, new Set(), null, null, [], []); const count = env.canvases.length;
  canvas.calls = []; renderer.paint(game, view, new Set(), null, null, [], []);
  assert.equal(env.canvases.length, count);
  const glyph = env.canvases.find(surface => surface.width < 100 && surface.calls.some(call => call.method === "fill" && call.fill === "#3700ff"))!;
  assert.equal(canvas.calls.filter(call => call.method === "drawImage" && call.args[0] === glyph).length, 1200);
});

test("dirty body tiles clear old positions and deaths while preserving edge-crossing neighbors and distant pixels", t => {
  const env = environment(t), game = campaign(), canvas = new Canvas();
  const view = viewOf(960, 600, { x: 319, y: 99, zoom: 20 });
  const near = toWorld(view, { x: 128, y: 128 }), far = toWorld(view, { x: 700, y: 500 });
  game.units = Array.from({ length: 1200 }, (_, index) => army(index + 1, "turkey", "light", far.x, far.y));
  for (const unit of game.units.slice(0, 3)) { unit.x = near.x; unit.y = near.y; }
  const renderer = createWorldRenderer(canvas.element(), null); t.after(() => renderer.dispose());
  const paint = () => renderer.paint(game, view, new Set(), null, null, [], [], { viewportUnits: game.units });
  paint(); const before = env.canvases.length; paint();
  const layer = env.canvases.slice(before).find(surface => surface.calls.some(call => call.method === "drawImage"))!;
  const tracked = game.units[0], destination = toWorld(view, { x: 390, y: 390 }), count = layer.calls.length;
  tracked.x = destination.x; tracked.y = destination.y; paint();
  const updates = layer.calls.slice(count);
  assert.equal(updates.filter(call => call.method === "drawImage").length, 3,
    "only the moved body and two neighbors touching its old dirty tiles redraw; 1,197 distant bodies remain cached");
  assert.equal(updates.filter(call => call.method === "clip").length, 1,
    "one combined clip draws each crossing icon once, avoiding seams or double alpha");
  const rectangles = updates.filter(call => call.method === "rect").map(call => call.args);
  for (const [x, y] of [[0, 0], [128, 0], [0, 128], [128, 128]])
    assert.ok(rectangles.some(args => args[0] === x && args[1] === y), "both sides of each old tile boundary are included");
  assert.ok(rectangles.every(args => args.every(value => Number.isInteger(value))));
  const deathCount = layer.calls.length; game.units = game.units.filter(unit => unit.id !== tracked.id); paint();
  const death = layer.calls.slice(deathCount);
  assert.ok(death.some(call => call.method === "clearRect"));
  assert.ok(death.some(call => call.method === "rect" && call.args[0] === 384 && call.args[1] === 384));
  assert.equal(death.filter(call => call.method === "drawImage").length, 0, "a dead formation clears its old pixels without redrawing distant survivors");
});

test("dirty HUD tiles react immediately to health, selection and supply without repainting distant tactical marks", t => {
  const env = environment(t), game = campaign(), canvas = new Canvas();
  const view = viewOf(960, 600, { x: 319, y: 99, zoom: 20 });
  const near = toWorld(view, { x: 128, y: 128 }), far = toWorld(view, { x: 700, y: 500 });
  game.units = Array.from({ length: 1200 }, (_, index) => ({ ...army(index + 1, "turkey", "light", far.x, far.y), hp: units.light.hp / 2 }));
  const tracked = game.units[0]; tracked.x = near.x; tracked.y = near.y;
  const selected = new Set<number>(); let supplied = new Set(game.units.map(unit => unit.id));
  const renderer = createWorldRenderer(canvas.element(), null); t.after(() => renderer.dispose());
  const paint = () => renderer.paint(game, view, selected, null, null, [], [], { viewportUnits: game.units, suppliedIds: supplied });
  paint(); const before = env.canvases.length; paint();
  const layer = env.canvases.slice(before).find(surface => surface.calls.some(call => call.method === "fillRect"))!;
  const count = layer.calls.length; tracked.hp /= 2; selected.add(tracked.id);
  supplied = new Set([...supplied].filter(id => id !== tracked.id)); paint();
  const updates = layer.calls.slice(count);
  assert.equal(updates.filter(call => call.method === "fillRect" && call.fill === "#e8ecc6").length, 1,
    "one changed health bar updates while 1,199 distant bars remain cached");
  assert.ok(updates.some(call => call.method === "fillRect" && call.fill === "#e8ecc6" && call.args[2] === 4 / view.scale));
  assert.ok(updates.some(call => call.method === "stroke" && call.stroke === "#ffffff"));
  assert.ok(updates.some(call => call.method === "fill" && call.fill === "#ffba57"), "new supply isolation appears in the same paint");
});

test("1936 renders white national army totals on the map for bot and online viewers, including offscreen reserves", t => {
  environment(t);
  const game = campaign(); game.player = "germany";
  game.wars = [{ a: "germany", b: "france", at: 0 }];
  game.units = [army(1, "germany", "light", 289, 72), army(2, "germany", "light", 291, 74),
    { ...army(3, "germany", "light", 290, 73), hp: units.light.hp / 2 }, army(4, "germany", "light", 450, 175),
    army(5, "france", "light", 274, 80), { ...army(6, "france", "light", 275, 81), hp: units.light.hp * .75 }];
  const before = structuredClone(game);
  for (const viewer of [undefined, "france"]) for (const [width, height] of [[960, 600], [390, 500], [834, 640]]) {
    const canvas = new Canvas(), renderer = createWorldRenderer(canvas.element(), null, viewer);
    const view = viewOf(width, height, { x: 283, y: 77, zoom: 14 });
    renderer.paint(game, view, new Set(), "germany", null, [], []);
    const labels = canvas.calls.filter(call => call.method === "fillText" && call.fill === "#ffffff" && String(call.font).startsWith("700 "));
    assert.deepEqual(labels.map(call => call.args[0]).sort(), ["17.500", "35.000"], `${viewer ?? "bot"}: ${width}×${height}`);
    for (const label of labels) {
      assert.equal(label.fill, "#ffffff");
      const size = Number(String(label.font).match(/[\d.]+(?=px)/)![0]);
      assert.ok(size * view.scale >= 20 && size * view.scale <= 36);
    }
    const captions = canvas.calls.filter(call => call.method === "fillText" && call.fill === "#ffffff" && String(call.font).startsWith("600 "));
    assert.deepEqual(captions.map(call => call.args[0]).sort(), ["Almanya", "Fransa"]);
    renderer.dispose();
  }
  assert.deepEqual(game, before, "viewers and labels cannot change the campaign or authoritative host player");
});

test("fog hides unseen sprites, selection rings, enemy routes, effects and minimap markers without last-seen traces", t => {
  const env = environment(t), game = campaign(), canvas = new Canvas(), mini = new Canvas();
  game.options = { difficulty: "normal", fog: true }; game.wars = [{ a: "turkey", b: "germany", at: 0 }];
  const hidden = army(3, "germany", "heavy", 330, 99);
  hidden.order = { mode: "route", points: [{ x: 330, y: 99 }, { x: 335, y: 105 }], next: 0 };
  hidden.hp /= 2; hidden.morale = 20; hidden.entrenchment = .8;
  game.units = [army(1, "turkey", "light", 319, 99), army(2, "germany", "light", 323, 99), hidden];
  const renderer = createWorldRenderer(canvas.element(), mini.element()); t.after(() => renderer.dispose());
  const view = viewOf(960, 600, { x: 325, y: 99, zoom: 12 });
  const flashes = [
    { kind: "light" as const, country: "germany", from: { x: 323, y: 99 }, to: { x: 319, y: 99 }, expires: .18 },
    { kind: "artillery" as const, country: "germany", from: { x: 330, y: 99 }, to: { x: 319, y: 99 }, expires: .8 },
  ];
  renderer.paint(game, view, new Set([hidden.id]), "germany", null, [], flashes);
  assert.deepEqual(canvas.calls.filter(call => call.method === "fill" && call.fill !== "#ffba57").map(call => call.fill), ["#3700ff", "#ff0000"]);
  assert.equal(canvas.calls.some(call => call.method === "arc" && call.args[0] === hidden.x), false);
  assert.equal(canvas.calls.some(call => call.method === "fill" && call.fill === "#f2da90"), false, "a hostile selected ID never reveals its plan");
  assert.equal(canvas.calls.some(call => call.method === "stroke" && ["#ffd27a", "#d9bb81"].includes(String(call.stroke))), false);
  assert.deepEqual(mini.calls.filter(call => call.method === "fillRect").map(call => call.fill), ["#3700ff", "#ff0000"]);
  assert.ok(env.canvases.some(surface => surface.calls.some(call => call.method === "fillRect" && call.fill === "#08162270")), "unseen map areas receive a bounded fog layer");
  const before = mini.calls.length; hidden.x++; invalidateWorldVisibility(game);
  canvas.calls = []; renderer.paint(game, view, new Set([hidden.id]), "germany", null, [], []);
  assert.equal(mini.calls.length, before, "hidden movement cannot move a minimap marker or invalidate its visible-unit hash");
  game.units[1].x = 332; invalidateWorldVisibility(game);
  canvas.calls = []; renderer.paint(game, view, new Set(), null, null, [], []);
  assert.deepEqual(canvas.calls.filter(call => call.method === "fill" && call.fill !== "#ffba57").map(call => call.fill), ["#3700ff"], "an enemy leaving sight leaves no last-seen sprite");
  game.options.fog = false;
  canvas.calls = []; renderer.paint(game, view, new Set(), null, null, [], []);
  assert.deepEqual(canvas.calls.filter(call => call.method === "fill" && call.fill !== "#ffba57").map(call => call.fill), ["#3700ff", "#ff0000", "#ff0000"]);
});

test("map layers change actual terrain and supply painting, reuse supply rasters and clean up optional layers", t => {
  const env = environment(t), game = campaign(), canvas = new Canvas();
  game.cities = cities.filter(city => city.country === "turkey").map(city => ({ ...city, home: city.country, owner: city.controller,
    capturing: null, progress: 0, production: 0 }));
  game.units = [army(1, "turkey", "light", 319, 99)];
  const foreign = initialOwners.indexOf(countryIndexById.get("germany")!);
  game.territory[foreign] = countryIndexById.get("turkey")!; game.revision++;
  const renderer = createWorldRenderer(canvas.element(), null), view = viewOf(960, 600, { x: 319, y: 99, zoom: 12 });
  renderer.paint(game, view, new Set(), null, null, [], [], { layer: "political" });
  renderer.paint(game, view, new Set(), null, null, [], [], { layer: "military" });
  assert.ok(env.canvases[0].calls.some(call => call.method === "fill" && call.fill === "#527cab"));
  renderer.paint(game, view, new Set(), null, null, [], [], { layer: "terrain" });
  assert.ok(env.canvases[0].calls.some(call => call.method === "fillRect" && call.fill === "#cfb479"));
  renderer.paint(game, view, new Set(), null, null, [], [], { layer: "supply" });
  const supply = env.canvases.find(surface => surface.calls.some(call => call.method === "fillRect" && call.fill === "#50bc7c70"))!;
  assert.ok(supply); assert.ok(supply.calls.some(call => call.method === "fillRect" && call.fill === "#e860548a"), "an isolated captured cell receives the disconnected color");
  const calls = supply.calls.length;
  game.units[0].x += .1; game.elapsed += .1;
  renderer.paint(game, view, new Set(), null, null, [], [], { layer: "supply" });
  assert.equal(supply.calls.length, calls, "army movement does not rebuild the topology raster");
  renderer.dispose(); assert.ok(env.canvases.every(surface => surface.width === 1 && surface.height === 1));
});

test("own army groups draw colored orders and aggregate badges while close zoom shows morale and entrenchment", t => {
  environment(t);
  const game = campaign(), canvas = new Canvas();
  const own = army(1, "turkey", "light", 319, 99); own.morale = 30; own.entrenchment = .75;
  game.units = [own, army(2, "turkey", "light", 450, 240), army(3, "germany", "light", 320, 100)];
  game.groups = [
    { id: 1, country: "turkey", name: "Anadolu", color: "#39c89a", ids: [1, 2], order: "defend", line: [{ x: 316, y: 97 }, { x: 322, y: 100 }], nextUpdate: 0 },
    { id: 2, country: "germany", name: "SECRET", color: "#fa00ff", ids: [3], order: "advance", line: [{ x: 320, y: 100 }, { x: 323, y: 103 }], nextUpdate: 0 },
  ];
  const renderer = createWorldRenderer(canvas.element(), null); t.after(() => renderer.dispose());
  renderer.paint(game, viewOf(960, 600, { x: 319, y: 99, zoom: 3 }), new Set(), null, null, [], [], { layer: "military" });
  assert.ok(canvas.calls.some(call => call.method === "fillText" && call.args[0] === "Anadolu · 20.000"));
  assert.ok(canvas.calls.some(call => call.method === "stroke" && call.stroke === "#39c89a"));
  assert.equal(canvas.calls.some(call => call.args[0] === "SECRET" || call.stroke === "#fa00ff"), false, "enemy group intentions are private even without fog");
  assert.equal(canvas.calls.some(call => call.method === "stroke" && call.stroke === "#d9bb81"), false);
  canvas.calls = [];
  renderer.paint(game, viewOf(960, 600, { x: 319, y: 99, zoom: 20 }), new Set([1]), null, null, [], [], { selectedGroup: 1 });
  assert.ok(canvas.calls.some(call => call.method === "stroke" && call.stroke === "#d9bb81"));
  assert.ok(canvas.calls.some(call => call.method === "fillRect" && call.fill === "#f18e75"));
  canvas.calls = []; game.groups = [];
  renderer.paint(game, viewOf(960, 600, { x: 319, y: 99, zoom: 20 }), new Set([1]), null, null,
    [{ x: 317, y: 97 }, { x: 322, y: 101 }], [], { previewKind: "defend" });
  assert.ok(canvas.calls.some(call => call.method === "stroke" && call.stroke === "#8fe4c0"));
  assert.equal(canvas.calls.some(call => call.method === "fill" && call.fill === "#ffe49a"), false, "a defense preview is the actual held line, not an offensive arrow");
});

test("presentation positions animate glyphs, readiness and group anchors without changing orders or exposing a hidden army", t => {
  const env = environment(t), game = campaign(), canvas = new Canvas();
  game.options = { difficulty: "normal", fog: true };
  const light = army(1, "turkey", "light", 319, 99);
  light.morale = 40; light.entrenchment = .5;
  light.order = { mode: "route", points: [{ x: 322, y: 99 }], next: 0,
    plan: { axis: [{ x: 319, y: 99 }, { x: 322, y: 99 }], width: 6, offset: 0, depth: 0 } };
  game.units = [light, army(2, "turkey", "aircraft", 330, 100), army(3, "germany", "light", 450, 240), army(4, "turkey", "light", 440, 230)];
  game.groups = [{ id: 1, country: "turkey", name: "Anadolu", color: "#39c89a", ids: [1, 2], order: "defend", line: [], nextUpdate: 0 }];
  const before = structuredClone(game), renderer = createWorldRenderer(canvas.element(), null); t.after(() => renderer.dispose());
  const positions = new Map([[1, { x: 318.5, y: 99 }], [2, { x: 319.5, y: 100 }], [3, { x: 320, y: 99 }], [4, { x: 317, y: 98 }]]);
  const view = viewOf(960, 600, { x: 319, y: 99, zoom: 20 });
  const paint = () => renderer.paint(game, view, new Set([1]), null, null, [], [], { selectedGroup: 1, unitPositions: positions });
  paint();
  assert.ok(canvas.calls.some(call => call.method === "arc" && call.args[0] === 318.5 && call.args[1] === 99));
  assert.ok(canvas.calls.some(call => call.method === "translate" && call.args[0] === 319.5 && call.args[1] === 100));
  assert.ok(canvas.calls.some(call => call.method === "arc" && call.args[0] === 317 && call.args[1] === 98), "viewport culling follows the rendered position");
  assert.equal(canvas.calls.some(call => call.method === "fill" && call.fill === "#ff0000"), false);
  assert.equal(canvas.calls.some(call => call.method === "arc" && call.args[0] === 320 && call.args[1] === 99), false,
    "an interpolated point never makes an unseen enemy visible");
  const badge = canvas.calls.find(call => call.method === "fillText" && call.args[0] === "Anadolu · 20.000")!;
  assert.ok(badge); assert.equal(badge.args[1], 319, "the group card follows its two displayed members");
  assert.ok(env.paths.some(path => path.calls.some(call => call.method === "moveTo" && call.args[0] === 319 && call.args[1] === 99)),
    "issued route geometry stays anchored to the commanded map locations");
  canvas.calls = []; positions.set(1, { x: 318.6, y: 99 }); paint();
  assert.ok(canvas.calls.some(call => call.method === "arc" && call.args[0] === 318.6 && call.args[1] === 99),
    "a new presentation frame moves the glyph even while the fixed-step simulation clock is unchanged");
  assert.ok(canvas.calls.some(call => call.method === "stroke" && call.stroke === "#d9bb81"));
  assert.ok(canvas.calls.some(call => call.method === "fillRect" && call.fill === "#6ed8c1"));
  assert.deepEqual(game, before, "rendering cannot mutate authoritative units, sight, groups or orders");
});

test("the capture overlay skips fog queries for inactive and offscreen cities", t => {
  environment(t);
  const game = campaign(), canvas = new Canvas(); game.options = { difficulty: "normal", fog: true };
  game.units = [army(1, "turkey", "light", 319, 99)];
  const source = cities.find(city => city.id === "germany-0")!;
  let reads = 0;
  game.cities = [{ id: source.id, name: source.name, home: source.country, owner: "germany", terrain: source.terrain, port: source.port,
    get x() { reads++; return source.x; }, y: source.y, capturing: null, progress: 0, production: 0 }];
  const renderer = createWorldRenderer(canvas.element(), null); t.after(() => renderer.dispose());
  const paint = () => renderer.paint(game, viewOf(960, 600, { x: 319, y: 99, zoom: 20 }), new Set(), null, null, [], []);
  paint(); reads = 0; paint();
  assert.equal(reads, 0, "an unchanged frame does not inspect an idle city's sight or position");
  game.cities[0].progress = 1; game.cities[0].capturing = "turkey"; reads = 0; paint();
  assert.equal(reads, 1, "offscreen progress is rejected by the viewport before any sight calculation");
  assert.equal(canvas.calls.some(call => call.method === "stroke" && call.stroke === "#ffe49a"), false);
});

test("city capture rings paint the real fraction and visibly contest only with known eligible troops", t => {
  environment(t); const game = campaign(), canvas = new Canvas();
  game.wars = [{ a: "turkey", b: "germany", at: 0 }];
  game.units = [army(1, "turkey", "light", 319, 99), army(2, "germany", "light", 330, 99)];
  game.cities = [{ id: "progress-test", name: "Şehir", home: "germany", owner: "germany", x: 319, y: 99,
    terrain: "plain", port: false, capturing: "turkey", progress: CAPTURE / 4, production: 0 }];
  const renderer = createWorldRenderer(canvas.element(), null); t.after(() => renderer.dispose());
  const view = viewOf(960, 600, { x: 319, y: 99, zoom: 20 });
  const paint = () => { canvas.calls = []; renderer.paint(game, view, new Set(), null, null, [], []); };
  const progressArc = () => canvas.calls.find(call => call.method === "arc" && call.args[0] === 319 && call.args[1] === 99 && call.args[3] === -Math.PI / 2);
  for (const fraction of [.25, .5, 1.2]) {
    game.cities[0].progress = CAPTURE * fraction; paint();
    assert.equal(progressArc()?.args[4], -Math.PI / 2 + Math.PI * 2 * Math.min(1, fraction));
    const arc = canvas.calls.indexOf(progressArc()!);
    assert.equal(canvas.calls.slice(arc).find(call => call.method === "stroke")?.stroke, "#3700ff");
  }
  game.units[1].x = 319.5; invalidateWorldVisibility(game); paint();
  assert.ok(canvas.calls.some(call => call.method === "setLineDash" && JSON.stringify(call.args[0]) === JSON.stringify([2.5 / view.scale, 1.5 / view.scale])), "a known defender stalls capture with a dashed orange ring");
  const arc = canvas.calls.indexOf(progressArc()!);
  assert.equal(canvas.calls.slice(arc).find(call => call.method === "stroke")?.stroke, "#ffba57");
  game.units[1].kind = "artillery"; invalidateWorldVisibility(game); paint();
  assert.equal(canvas.calls.slice(canvas.calls.indexOf(progressArc()!)).find(call => call.method === "stroke")?.stroke, "#3700ff", "support weapons cannot contest a city");
  game.cities[0].progress = 0; game.cities[0].capturing = null; paint(); assert.equal(progressArc(), undefined);
});

test("capture progress never reveals an unseen defender or an unsighted city's activity", t => {
  environment(t); const game = campaign(), canvas = new Canvas(); game.options = { fog: true, difficulty: "normal" };
  game.wars = [{ a: "france", b: "germany", at: 0 }];
  game.units = [army(1, "turkey", "light", 100, 100), army(2, "france", "light", 106.4, 100), army(3, "germany", "light", 106, 100)];
  game.cities = [{ id: "fog-capture", name: "Şehir", home: "france", owner: "france", x: 105.5, y: 100,
    terrain: "plain", port: false, capturing: "germany", progress: CAPTURE / 2, production: 0 }];
  const renderer = createWorldRenderer(canvas.element(), null); t.after(() => renderer.dispose());
  const view = viewOf(960, 600, { x: 103, y: 100, zoom: 20 });
  const paint = () => { canvas.calls = []; renderer.paint(game, view, new Set(), null, null, [], []); };
  paint(); assert.ok(canvas.calls.some(call => call.method === "stroke" && call.stroke === "#14252ab3"));
  assert.equal(canvas.calls.some(call => call.method === "stroke" && call.stroke === "#ffba57"), false, "a defender outside sight does not disclose contested status");
  game.options.fog = false; paint();
  assert.ok(canvas.calls.some(call => call.method === "stroke" && call.stroke === "#ffba57"), "fog-off positive control sees the defender");
  game.options.fog = true; game.units[0].x = 98; invalidateWorldVisibility(game); paint();
  assert.equal(canvas.calls.some(call => call.method === "stroke" && call.stroke === "#14252ab3"), false, "public city ownership does not disclose hidden capture progress");
});

test("isolated own ground armies warn across layers and group cards, and reconnection removes the warning", t => {
  environment(t); const game = campaign(), canvas = new Canvas();
  game.units = [army(1, "turkey", "light", 319, 99), army(2, "turkey", "aircraft", 319, 100), army(3, "germany", "light", 320, 99)];
  game.groups = [{ id: 1, country: "turkey", name: "Anadolu", color: "#39c89a", ids: [1, 2], order: "hold", line: [], nextUpdate: 0 }];
  const renderer = createWorldRenderer(canvas.element(), null); t.after(() => renderer.dispose());
  const view = viewOf(960, 600, { x: 319, y: 99, zoom: 3 });
  for (const layer of ["political", "military", "terrain", "supply"] as const) {
    canvas.calls = []; renderer.paint(game, view, new Set(), null, null, [], [], { layer });
    assert.equal(canvas.calls.filter(call => call.method === "fill" && call.fill === "#ffba57").length, 1, "aircraft and foreign supply states never produce this own-ground warning");
    assert.ok(canvas.calls.some(call => call.method === "fillText" && call.args[0] === "İkmal kesildi · 1/2"));
  }
  game.cities = cities.filter(city => city.country === "turkey").map(city => ({ ...city, home: city.country, owner: city.controller,
    capturing: null, progress: 0, production: 0 }));
  invalidateWorldVisibility(game); canvas.calls = []; renderer.paint(game, view, new Set(), null, null, [], []);
  assert.equal(canvas.calls.some(call => call.method === "fill" && call.fill === "#ffba57"), false);
  assert.equal(canvas.calls.some(call => call.method === "fillText" && String(call.args[0]).startsWith("İkmal kesildi")), false);
});

test("worker supply snapshots update own ground warnings without treating foreign or airborne units as isolated", t => {
  environment(t); const game = campaign(), canvas = new Canvas();
  game.units = [army(1, "turkey", "light", 319, 99), army(2, "turkey", "heavy", 320, 99),
    army(3, "turkey", "aircraft", 319, 100), army(4, "germany", "light", 320, 100)];
  const renderer = createWorldRenderer(canvas.element(), null); t.after(() => renderer.dispose());
  const view = viewOf(960, 600, { x: 319, y: 99, zoom: 14 });
  const paint = (suppliedIds: ReadonlySet<number>) => {
    canvas.calls = []; renderer.paint(game, view, new Set(), null, null, [], [], { suppliedIds });
    return canvas.calls.filter(call => call.method === "fill" && call.fill === "#ffba57").length;
  };
  const first = new Set([1]);
  assert.equal(paint(first), 1);
  assert.equal(paint(first), 1, "intermediate display frames reuse the same authoritative supply result");
  assert.equal(paint(new Set([1, 2])), 0, "a newly applied connected result clears the isolated warning");
  assert.equal(paint(new Set()), 2, "an empty connected result marks both ground units but neither aircraft nor foreign units");
});

test("group order lines stay below armies while their name and strength cards stay above armies and explosions", t => {
  environment(t);
  const game = campaign(), canvas = new Canvas();
  game.wars = [{ a: "turkey", b: "germany", at: 0 }];
  game.units = [army(1, "turkey", "light", 319, 99), army(2, "turkey", "aircraft", 319.2, 99), army(3, "germany", "heavy", 320, 99)];
  game.groups = [{ id: 1, country: "turkey", name: "Anadolu", color: "#39c89a", ids: [1, 2], order: "defend",
    line: [{ x: 316, y: 97 }, { x: 322, y: 100 }], nextUpdate: 0 }];
  const renderer = createWorldRenderer(canvas.element(), null); t.after(() => renderer.dispose());
  renderer.paint(game, viewOf(960, 600, { x: 319, y: 99, zoom: 3 }), new Set(), null, null, [],
    [{ from: game.units[0], to: game.units[2], kind: "artillery", country: "turkey", expires: .8 }]);
  const line = canvas.calls.findIndex(call => call.method === "stroke" && call.stroke === "#39c89a");
  const ground = canvas.calls.findIndex(call => call.method === "fill" && call.fill === "#3700ff");
  const lastUnit = canvas.calls.reduce((last, call, index) => call.method === "fill" && ["#3700ff", "#ff0000"].includes(String(call.fill)) ? index : last, -1);
  const blast = canvas.calls.reduce((last, call, index) => call.method === "stroke" && call.stroke === "#ffd27a" ? index : last, -1);
  const card = canvas.calls.findIndex(call => call.method === "fillRect" && call.fill === "#14252aee");
  const badge = canvas.calls.findIndex(call => call.method === "fillText" && call.args[0] === "Anadolu · 20.000");
  const total = canvas.calls.findIndex(call => call.method === "fillText" && String(call.font).startsWith("700 "));
  assert.ok(line >= 0 && line < ground);
  assert.ok(lastUnit > ground && blast > lastUnit && card > blast && badge > card,
    "a crowded formation or artillery flash cannot paint over the group card");
  assert.ok(total > badge, "reserved white country totals retain the top information layer");
  assert.equal(canvas.calls.filter(call => call.method === "stroke" && call.stroke === "#39c89a").length, 1,
    "moving cards above formations does not draw or recompute the order line twice");
});

test("an online guest sees its own country in blue and only its own declared enemies in red without mutating the host snapshot", t => {
  const env = environment(t), canvas = new Canvas(), mini = new Canvas(), game = campaign();
  game.player = "germany";
  game.wars = [{ a: "germany", b: "france", at: 0 }];
  game.units = [army(1, "turkey", "light", 319, 99), army(2, "germany", "light", 320, 99), army(3, "france", "light", 319, 100)];
  const turkey = countries.find(country => country.id === "turkey")!, germany = countries.find(country => country.id === "germany")!;
  const france = countries.find(country => country.id === "france")!;
  game.cities = cities.filter(city => city.country === "turkey" && city.id !== turkey.capital).slice(0, 2).map((city, index) => ({
    id: city.id, name: city.name, home: city.country, owner: index ? "germany" : "turkey", x: city.x, y: city.y,
    terrain: city.terrain, port: city.port, capturing: null, progress: 0, production: 0,
  }));
  const foreign = initialOwners.findIndex(owner => owner === countryIndexById.get("france"));
  const secondForeign = initialOwners.indexOf(countryIndexById.get("france")!, foreign + 1);
  assert.ok(foreign >= 0 && secondForeign >= 0);
  game.territory[foreign] = countryIndexById.get("turkey")!;
  game.territory[secondForeign] = countryIndexById.get("germany")!; game.revision++;
  const picked = new Set([1]), view = viewOf(960, 600, { x: 319, y: 99, zoom: 20 });
  const renderer = createWorldRenderer(canvas.element(), mini.element(), "turkey"); t.after(() => renderer.dispose());
  const flash = { kind: "light" as const, country: "turkey", from: { x: 319, y: 99 }, to: { x: 320, y: 99 }, expires: .18 };
  const paint = () => { canvas.calls = []; mini.calls = []; renderer.paint(game, view, picked, "germany", null, [], [flash]); };
  const countryFill = (id: string) => {
    const path = countries.find(country => country.id === id)!.path;
    return env.canvases[0].calls.filter(call => call.method === "fill" && (call.args[0] as Drawing | undefined)?.svg === path).at(-1)?.fill;
  };
  const snapshot = structuredClone(game);
  paint();
  assert.deepEqual(canvas.calls.filter(call => call.method === "fill" && call.fill !== "#ffba57").map(call => call.fill), ["#3700ff", germany.color, france.color]);
  assert.ok(canvas.calls.some(call => call.method === "stroke" && call.stroke === "#3700ff"), "guest weapon flashes use the same local perspective");
  assert.equal(countryFill("turkey"), "#698eab"); assert.equal(countryFill("germany"), germany.color); assert.equal(countryFill("france"), france.color);
  const markers = mini.calls.filter(call => call.method === "fillRect");
  assert.equal(markers.length, 1, "the host's unrelated war does not reveal extra enemy markers for the guest");
  assert.equal(markers[0].fill, "#3700ff"); assert.equal(markers[0].args[0], 319 - 1.6);
  assert.ok(env.canvases[4].calls.some(call => call.method === "fill" && call.fill === "#3700ff"), "guest city markers are blue as well");
  const upload = env.canvases[1].calls.filter(call => call.method === "putImageData").at(-1)!.args[0] as { data: Uint8ClampedArray };
  assert.deepEqual([...upload.data.slice(foreign * 4, foreign * 4 + 4)], [105, 142, 171, 255]);
  assert.deepEqual([...upload.data.slice(secondForeign * 4, secondForeign * 4 + 4)], [123, 137, 146, 255]);
  const cached = env.canvases.map(surface => surface.calls.length);
  paint(); assert.deepEqual(env.canvases.map(surface => surface.calls.length), cached, "unchanged guest frames retain all performance caches");
  assert.deepEqual(game, snapshot); assert.deepEqual([...picked], [1]); assert.equal(game.player, "germany");
  game.wars.push({ a: "turkey", b: "germany", at: 1 });
  const warSnapshot = structuredClone(game); paint();
  assert.deepEqual(canvas.calls.filter(call => call.method === "fill" && call.fill !== "#ffba57").map(call => call.fill), ["#3700ff", "#ff0000", france.color]);
  assert.equal(countryFill("germany"), "#b16c60"); assert.equal(countryFill("turkey"), "#698eab");
  assert.deepEqual(mini.calls.filter(call => call.method === "fillRect").map(call => call.fill), ["#3700ff", "#ff0000"]);
  assert.deepEqual([...upload.data.slice(secondForeign * 4, secondForeign * 4 + 4)], [177, 108, 96, 255], "captured political cells invalidate to the guest's new hostility palette");
  assert.deepEqual(game, warSnapshot); assert.equal(game.player, "germany");
  renderer.paintSelection(view, "turkey");
  assert.equal(countryFill("turkey"), turkey.color); assert.equal(countryFill("germany"), germany.color,
    "the setup atlas ignores the optional online viewer and returns to neutral country colors");
});

test("omitting the viewer preserves the canonical single-player perspective", t => {
  const env = environment(t), game = campaign(); game.player = "germany";
  game.wars = [{ a: "germany", b: "france", at: 0 }];
  game.units = [army(1, "germany", "light", 319, 99), army(2, "turkey", "heavy", 320, 99), army(3, "france", "light", 319, 100)];
  const implicitCanvas = new Canvas(), explicitCanvas = new Canvas(), implicitMini = new Canvas(), explicitMini = new Canvas();
  const implicit = createWorldRenderer(implicitCanvas.element(), implicitMini.element());
  const explicit = createWorldRenderer(explicitCanvas.element(), explicitMini.element(), "germany");
  t.after(() => { implicit.dispose(); explicit.dispose(); });
  const view = viewOf(960, 600, { x: 319, y: 99, zoom: 20 }), before = structuredClone(game);
  implicit.paint(game, view, new Set(), null, null, [], []);
  explicit.paint(game, view, new Set(), null, null, [], []);
  const fills = (surface: Canvas) => surface.calls.filter(call => call.method === "fill" || call.method === "fillRect").map(call => call.fill);
  assert.deepEqual(fills(implicitCanvas), fills(explicitCanvas));
  assert.deepEqual(fills(implicitMini), fills(explicitMini));
  assert.deepEqual(fills(env.canvases[0]), fills(env.canvases[5]), "the cached political atlas has identical colors with the default viewer");
  assert.deepEqual(game, before);
});

test("expired ceasefires never restore red enemy rendering or white totals without a later declaration", t => {
  environment(t); const game = campaign(), canvas = new Canvas(), mini = new Canvas(); game.player = "germany";
  game.units = [army(1, "germany", "light", 289, 72), army(2, "france", "light", 274, 80)];
  game.wars = [{ a: "germany", b: "france", at: 0 }];
  game.treaties = [{ a: "france", b: "germany", kind: "ceasefire", at: 5, until: 10 }]; game.elapsed = 10;
  const renderer = createWorldRenderer(canvas.element(), mini.element()); t.after(() => renderer.dispose());
  const view = viewOf(960, 600, { x: 283, y: 77, zoom: 14 });
  const paint = () => { canvas.calls = []; mini.calls = []; renderer.paint(game, view, new Set(), null, null, [], []); };
  paint();
  assert.equal(canvas.calls.some(call => call.method === "fill" && call.fill === "#ff0000"), false);
  assert.equal(mini.calls.some(call => call.method === "fillRect" && call.fill === "#ff0000"), false);
  assert.equal(canvas.calls.some(call => call.method === "fillText" && call.fill === "#ffffff" && String(call.font).startsWith("700 ")), false);
  game.wars = [{ a: "germany", b: "france", at: 10 }]; paint();
  assert.ok(canvas.calls.some(call => call.method === "fill" && call.fill === "#ff0000"));
  assert.ok(mini.calls.some(call => call.method === "fillRect" && call.fill === "#ff0000"));
  assert.equal(canvas.calls.filter(call => call.method === "fillText" && call.fill === "#ffffff" && String(call.font).startsWith("700 ")).length, 2);
});

test("the actual dense German–Polish atlas keeps front cards visible on a 390px phone beside national totals", t => {
  environment(t); const game = campaign(), canvas = new Canvas(); game.player = "germany";
  game.options = { difficulty: "normal", fog: true }; game.wars = [{ a: "germany", b: "poland", at: 0 }];
  game.cities = cities.map(city => ({ ...city, home: city.country, owner: city.controller, capturing: null, progress: 0, production: 0 }));
  game.units = [army(1, "germany", "light", 294.25, 69.75), army(2, "germany", "light", 295.25, 73.75),
    army(3, "germany", "light", 281, 73), { ...army(4, "poland", "light", 294.75, 69.75), hp: units.light.hp * .75 }];
  const renderer = createWorldRenderer(canvas.element(), null); t.after(() => renderer.dispose());
  // Captured from the real responsive canvas: previously all six candidates
  // collided with the 290 city rectangles, silently hiding every front card.
  const view = { width: 336, height: 506, scale: 7.4666666984558105, x: -2092.0234375, y: -318.9821397143969 };
  renderer.paint(game, view, new Set(), null, null, [], []);
  const cards = canvas.calls.filter(call => call.method === "fillText" && String(call.args[0]).startsWith("Cephe · "));
  assert.ok(cards.length > 0 && cards.length <= 4, "city crowding must not erase the visible actual front");
  assert.ok(canvas.calls.some(call => call.method === "fillText" && call.args[0] === "7.500 (görülen)"));
  assert.equal(canvas.calls.filter(call => call.method === "fillText" && call.fill === "#ffffff" && String(call.font).startsWith("700 ")).length, 2,
    "both national totals remain present as the separate large white layer");
});

test("the political atlas caches country paths and terrain, bounds labels and highlights a real country", t => {
  const env = environment(t), canvas = new Canvas(), mini = new Canvas(); mini.width = 180; mini.height = 110;
  const renderer = createWorldRenderer(canvas.element(), mini.element()); t.after(() => renderer.dispose());
  const view = viewOf(960, 600, { x: 270, y: 165, zoom: 1 });
  renderer.paintSelection(view, "turkey");
  assert.equal(env.paths.filter(path => path.svg.length > 0).length, countries.length);
  assert.equal(env.canvases.length, 5, "two map rasters and three reusable viewport layers have a fixed allocation count");
  assert.equal(env.canvases[0].width, COLS); assert.equal(env.canvases[0].height, ROWS);
  assert.ok(env.canvases[3].calls.some(call => call.method === "stroke" && call.stroke === "#ffe7a1"));
  assert.ok(env.canvases[4].calls.filter(call => call.method === "fillText").length <= 48);
  const baseCalls = env.canvases[0].calls.length, paths = env.paths.length, miniCalls = mini.calls.length;
  renderer.paintSelection(view, "france");
  assert.equal(env.canvases[0].calls.length, baseCalls); assert.equal(env.paths.length, paths);
  assert.equal(mini.calls.length, miniCalls, "country inspection does not repaint an unchanged minimap");
  assert.ok(env.canvases[2].calls.some(call => call.method === "drawImage" && call.args.length === 9), "only the visible raster region is sampled when the viewport changes");
});

test("viewport layers reuse text and outlines during live combat and invalidate only when their visual inputs change", t => {
  const env = environment(t), canvas = new Canvas(), game = campaign();
  game.cities = cities.filter(city => city.id === "turkey-0" || city.id === "turkey-city-14").map(city => ({
    id: city.id, name: city.name, home: city.country, owner: city.controller, x: city.x, y: city.y,
    terrain: city.terrain, port: city.port, capturing: null, progress: 0, production: 0,
  }));
  assert.equal(game.cities.length, 2);
  game.units = [army(1, "turkey", "light", 319, 99), army(2, "france", "light", 274, 80)];
  game.wars = [{ a: "turkey", b: "france", at: 0 }];
  game.units[0].hp -= 2; // Keep the aggregate number's width unchanged during this cache check.
  const renderer = createWorldRenderer(canvas.element(), null); t.after(() => renderer.dispose());
  let view = viewOf(960, 600, { x: 319, y: 99, zoom: 20 }), country = "turkey";
  const paint = () => { canvas.calls = []; renderer.paint(game, view, new Set([1]), country, null, [], []); };
  const counts = () => env.canvases.slice(2).map(surface => surface.calls.length);
  paint();
  const first = counts();
  assert.ok(env.canvases[4].calls.some(call => call.method === "fillText"));
  game.elapsed += .5; game.units[0].x += .1; game.units[0].hp--;
  game.cities[0].progress = 1; game.cities[0].capturing = "germany";
  paint(); assert.deepEqual(counts(), first, "moving armies, damage and capture progress never rerasterize static map layers");
  const liveLabels = canvas.calls.filter(call => call.method === "fillText");
  assert.deepEqual(liveLabels.map(call => call.args[0]), ["9.375", "Türkiye", "10.000", "Fransa"],
    "live country totals include offscreen French reserves through its visible mandate territory");
  assert.ok(liveLabels.every(call => call.fill === "#ffffff"));
  assert.equal(canvas.calls.filter(call => call.method === "setTransform").length, 1);
  const imageAt = (surface: Canvas) => canvas.calls.findIndex(call => call.method === "drawImage" && call.args[0] === surface);
  const frontier = canvas.calls.findIndex(call => call.method === "stroke" && call.stroke === "#ffb89b");
  const capture = canvas.calls.findIndex(call => call.method === "stroke" && call.stroke === "#14252ab3");
  assert.ok(imageAt(env.canvases[2]) < imageAt(env.canvases[1]));
  assert.ok(imageAt(env.canvases[1]) < imageAt(env.canvases[3]) && imageAt(env.canvases[3]) < frontier);
  assert.ok(frontier < capture && capture < imageAt(env.canvases[4]), "live ownership/front/capture stay beneath cached readable labels");
  assert.ok(canvas.calls.some(call => call.method === "arc" && call.args[0] === game.units[0].x), "units still paint at their current coordinates");
  game.revision++; paint(); assert.deepEqual(counts(), first, "territory revisions do not invalidate static annotations");
  game.cities[1].owner = "germany"; paint();
  const captured = counts(); assert.equal(captured[0], first[0]); assert.equal(captured[1], first[1]); assert.ok(captured[2] > first[2]);
  country = "germany"; paint();
  const inspected = counts(); assert.equal(inspected[0], captured[0]); assert.ok(inspected[1] > captured[1] && inspected[2] > captured[2]);
  game.wars.push({ a: "turkey", b: "germany", at: game.elapsed }); paint();
  const war = counts(); assert.ok(war.every((value, index) => value > inspected[index]));
  assert.ok(env.canvases[4].calls.some(call => call.method === "fill" && call.fill === "#ff0000"), "a newly hostile city's cached marker becomes red");
  view = { ...view, x: view.x + 20 }; paint();
  const panned = counts(); assert.ok(panned.every((value, index) => value > war[index]));
  canvas.width *= 1.5; canvas.height *= 1.5; paint();
  const density = counts(); assert.ok(density.every((value, index) => value > panned[index]));
  assert.ok(env.canvases.slice(2).every(surface => surface.width === canvas.width && surface.height === canvas.height));
  view = { ...view, width: view.width - 20, scale: view.scale * 1.1 }; paint();
  assert.ok(counts().every((value, index) => value > density[index]), "viewport resize and zoom regenerate all screen-space layers");
  assert.equal(env.canvases.length, 5, "invalidation reuses existing surfaces instead of allocating more canvases");
  renderer.dispose(); assert.ok(env.canvases.every(surface => surface.width === 1 && surface.height === 1));
});

test("ownership changes update only the dirty raster rectangle and restored land clears the capture overlay", t => {
  const env = environment(t), canvas = new Canvas(), game = campaign();
  const renderer = createWorldRenderer(canvas.element(), null); t.after(() => renderer.dispose());
  const view = viewOf(960, 600, { x: 310, y: 100, zoom: 7 });
  const paint = () => renderer.paint(game, view, new Set(), null, null, [], []);
  paint();
  const overlay = env.canvases[1], index = initialOwners.findIndex(owner => owner === countryIndexById.get("germany"));
  assert.ok(index >= 0);
  overlay.calls = [];
  game.territory[index] = countryIndexById.get("turkey")!; game.revision++;
  paint();
  const update = overlay.calls.find(call => call.method === "putImageData")!;
  assert.ok(update);
  assert.deepEqual(update.args.slice(3), [index % COLS, Math.floor(index / COLS), 1, 1]);
  const image = update.args[0] as { data: Uint8ClampedArray };
  assert.deepEqual([...image.data.slice(index * 4, index * 4 + 4)], [105, 142, 171, 255]);
  const calls = overlay.calls.length; paint(); assert.equal(overlay.calls.length, calls, "the same revision never rescans or uploads territory");
  game.territory[index] = initialOwners[index]; game.revision++; paint();
  assert.equal(image.data[index * 4 + 3], 0, "recaptured baseline territory reveals its original political fill again");
  overlay.calls = [];
  game.territory = new Uint16Array(game.territory);
  game.territory[index] = countryIndexById.get("turkey")!;
  paint();
  assert.ok(overlay.calls.some(call => call.method === "putImageData"),
    "an online ownership-array replacement refreshes even when game ID, time and revision are unchanged");
  assert.deepEqual([...image.data.slice(index * 4, index * 4 + 4)], [105, 142, 171, 255]);
});

test("worker territory deltas repaint current captures and safely rescan missed or replaced baselines", t => {
  const env = environment(t), canvas = new Canvas(), game = campaign();
  const renderer = createWorldRenderer(canvas.element(), null); t.after(() => renderer.dispose());
  const view = viewOf(960, 600, { x: 310, y: 100, zoom: 7 });
  let changes: WorldRenderState["territoryChanges"];
  const paint = () => renderer.paint(game, view, new Set(), null, null, [], [], { territoryChanges: changes });
  paint(); const overlay = env.canvases[1];
  const index = initialOwners.findIndex(owner => owner === countryIndexById.get("germany"));
  const own = countryIndexById.get("turkey")!;
  game.territory[index] = own; game.revision++;
  changes = { previousRevision: game.revision - 1, revision: game.revision, indices: Uint32Array.of(index) };
  overlay.calls = []; paint();
  const update = overlay.calls.find(call => call.method === "putImageData")!;
  assert.deepEqual(update.args.slice(3), [index % COLS, Math.floor(index / COLS), 1, 1]);
  const image = update.args[0] as { data: Uint8ClampedArray };
  assert.deepEqual([...image.data.slice(index * 4, index * 4 + 4)], [105, 142, 171, 255]);
  // Two packets arrived before the next frame. The last empty hint is not a
  // complete delta from the renderer's baseline, so it must not hide recapture.
  game.territory[index] = initialOwners[index]; game.revision += 2;
  changes = { previousRevision: game.revision - 1, revision: game.revision, indices: new Uint32Array() };
  paint(); assert.equal(image.data[index * 4 + 3], 0);
  game.territory = game.territory.slice(); game.territory[index] = own;
  changes = { previousRevision: game.revision, revision: game.revision, indices: new Uint32Array() };
  paint(); assert.equal(image.data[index * 4 + 3], 255, "replaced array cannot reuse a stale empty hint");
  renderer.paint(game, view, new Set(), null, null, [], [], { layer: "military", territoryChanges: changes });
  assert.deepEqual([...image.data.slice(index * 4, index * 4 + 3)], [82, 124, 171],
    "palette changes recolor occupied land even without ownership changes");
});

test("war fronts and blue/red support symbols are live, aircraft paint last, and distant armies are culled", t => {
  const env = environment(t), canvas = new Canvas(), game = campaign();
  game.wars.push({ a: "turkey", b: "germany", at: 0 });
  game.units = [army(1, "turkey", "aircraft", 319, 99), army(2, "germany", "artillery", 319, 99), army(3, "turkey", "heavy", 318, 99),
    army(4, "germany", "aircraft", 10, 250)];
  const index = Math.floor(99 / CELL) * COLS + Math.floor(319 / CELL);
  game.territory[index] = countryIndexById.get("turkey")!; game.territory[index + 1] = countryIndexById.get("germany")!;
  const renderer = createWorldRenderer(canvas.element(), null); t.after(() => renderer.dispose());
  renderer.paint(game, viewOf(960, 600, { x: 319, y: 99, zoom: 20 }), new Set([1]), null, null, [], []);
  assert.ok(env.paths.some(path => !path.svg && path.calls.length > 0), "actual hostile cell boundaries create the live front");
  assert.ok(canvas.calls.some(call => call.method === "fill" && call.fill === "#3700ff"));
  assert.ok(canvas.calls.some(call => call.method === "fill" && call.fill === "#ff0000"));
  const colors = canvas.calls.filter(call => call.method === "fill" && ["#3700ff", "#ff0000"].includes(String(call.fill))).map(call => call.fill);
  assert.equal(colors.at(-1), "#3700ff", "the blue aircraft stays above the red ground weapon");
  assert.equal(canvas.calls.some(call => call.method === "translate" && call.args[0] === 10 && call.args[1] === 250), false);
});

test("cached hostility preserves exact frontier geometry across unchanged revisions, ownership edits and diplomacy changes", t => {
  const env = environment(t), canvas = new Canvas(), game = campaign();
  const blue = countryIndexById.get("turkey")!, red = countryIndexById.get("germany")!, neutral = countryIndexById.get("france")!;
  game.wars = [{ a: "turkey", b: "germany", at: 0 }];
  // These countries are alive; empty military/city fixtures now correctly
  // represent ended wars and no longer render an active hostile frontier.
  game.units = ["turkey", "germany", "france"].map((country, index) => {
    const capital = cities.find(city => city.id === countries.find(item => item.id === country)!.capital)!;
    return army(index + 1, country, "light", capital.x, capital.y);
  });
  // A compact front includes same-owner interiors, neutral land and sea.
  for (let y = 200; y <= 204; y++) for (let x = 500; x <= 506; x++) {
    game.territory[y * COLS + x] = y === 204 ? neutral : x < 503 ? blue : red;
  }
  // Adjacent array entries across a row seam are not adjacent map cells.
  game.territory[10 * COLS - 1] = blue; game.territory[10 * COLS] = red;
  game.territory[(ROWS - 1) * COLS + 3] = blue; game.territory[(ROWS - 1) * COLS + 4] = red;
  const renderer = createWorldRenderer(canvas.element(), null); t.after(() => renderer.dispose());
  const view = viewOf(960, 600, { x: 270, y: 165, zoom: 1 });
  const paint = () => renderer.paint(game, view, new Set(), null, null, [], []);
  const expected = () => {
    const pairs = new Set(game.wars.flatMap(war => {
      const a = countryIndexById.get(war.a)!, b = countryIndexById.get(war.b)!; return [`${a}:${b}`, `${b}:${a}`];
    }));
    const lines: Drawing["calls"] = [];
    const atWar = (a: number, b: number) => a && b && a !== b && pairs.has(`${a}:${b}`);
    const edge = (x1: number, y1: number, x2: number, y2: number) =>
      lines.push({ method: "moveTo", args: [x1, y1] }, { method: "lineTo", args: [x2, y2] });
    for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
      const at = y * COLS + x, owner = game.territory[at];
      if (x + 1 < COLS && atWar(owner, game.territory[at + 1])) edge((x + 1) * CELL, y * CELL, (x + 1) * CELL, (y + 1) * CELL);
      if (y + 1 < ROWS && atWar(owner, game.territory[at + COLS])) edge(x * CELL, (y + 1) * CELL, (x + 1) * CELL, (y + 1) * CELL);
    }
    return lines;
  };
  const canonicalEdges = (calls: Drawing["calls"]) => Array.from({ length: calls.length / 2 }, (_, index) =>
    [calls[index * 2].args, calls[index * 2 + 1].args]).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  const actual = () => canonicalEdges(env.paths.filter(path => !path.svg).at(-1)!.calls);
  paint(); assert.deepEqual(actual(), canonicalEdges(expected()));
  const geometry = structuredClone(actual()), paths = env.paths.length, writes = env.canvases[1].calls.length;
  paint();
  assert.equal(env.paths.length, paths, "an unchanged revision reuses frontier geometry");
  assert.equal(env.canvases[1].calls.length, writes);
  game.revision++; paint();
  assert.deepEqual(actual(), geometry, "a new revision without cell edits cannot introduce extra war edges");
  assert.equal(env.canvases[1].calls.length, writes, "unchanged owners do not upload the raster again");
  game.territory[202 * COLS + 503] = blue; game.revision++; paint();
  assert.deepEqual(actual(), canonicalEdges(expected()), "a captured cell updates precisely its hostile boundary");
  game.wars.push({ a: "turkey", b: "france", at: 1 }); paint();
  assert.deepEqual(actual(), canonicalEdges(expected()), "new war pairs refresh the lookup even without an ownership revision");
  game.wars = []; paint();
  assert.deepEqual(actual(), [], "removing all wars cannot leave stale cached hostility");
});

test("world plans merge cloned unit orders and keep a perpendicular objective without changing campaign state", t => {
  const env = environment(t), canvas = new Canvas(), game = campaign(), axis = [{ x: 315, y: 99 }, { x: 325, y: 99 }];
  game.units = Array.from({ length: 40 }, (_, index) => ({ ...army(index + 1, "turkey", "light", 315, 97 + index * .1),
    order: { mode: "route" as const, points: [{ x: 325, y: 95 + index * .2 }], next: 0,
      plan: { axis: structuredClone(axis), width: 8, offset: -4 + index * .2, depth: 0 } } }));
  const before = structuredClone(game), renderer = createWorldRenderer(canvas.element(), null); t.after(() => renderer.dispose());
  const selected = new Set(game.units.map(unit => unit.id)), view = viewOf(960, 600, { x: 320, y: 99, zoom: 12 });
  renderer.paint(game, view, selected, null, null, [], []);
  assert.equal(canvas.calls.filter(call => call.method === "fill" && call.fill === "#f2da90").length, 1);
  const pathCount = env.paths.length; canvas.calls = [];
  renderer.paint(game, view, selected, null, null, [], []);
  assert.equal(env.paths.length, pathCount, "unchanged selected plans reuse their Canvas path");
  assert.deepEqual(game, before);
  canvas.calls = [];
  renderer.paint(game, view, selected, null, null, axis, []);
  assert.equal(canvas.calls.filter(call => call.method === "fill" && call.fill === "#ffe49a").length, 1);
  assert.ok(canvas.calls.some(call => call.method === "lineTo" && call.args[0] === 325 && Number(call.args[1]) !== 99),
    "the preview has lateral destination positions rather than a shared point");
});

test("world city labels, effects and disposal remain bounded and do not advance simulation", t => {
  const env = environment(t);
  const canvas = new Canvas(), game = campaign();
  game.cities = cities.map(city => ({ id: city.id, name: city.name, home: city.country, owner: city.controller,
    x: city.x, y: city.y, terrain: city.terrain, port: city.port, capturing: null, progress: 0, production: 0 }));
  const renderer = createWorldRenderer(canvas.element(), null), view = viewOf(960, 600, { x: 319, y: 99, zoom: 20 });
  const flash = { from: { x: 318, y: 99 }, to: { x: 319, y: 99 }, kind: "artillery" as const, country: "turkey", expires: .8 };
  renderer.paint(game, view, new Set(), null, null, [], [flash]);
  const texts = env.canvases[4].calls.filter(call => call.method === "fillText");
  assert.ok(texts.length > 0 && texts.length <= 93, "909 cities never produce 909 labels in one viewport");
  assert.ok(canvas.calls.some(call => call.method === "quadraticCurveTo"));
  const impacts = () => canvas.calls.filter(call => call.method === "drawImage" && (call.args[0] as Canvas).width === 64);
  assert.equal(impacts().length, 1, "one cached hit sprite is painted during the flash");
  game.elapsed = .8; canvas.calls = [];
  renderer.paint(game, view, new Set(), null, null, [], [flash]);
  assert.equal(canvas.calls.some(call => call.method === "quadraticCurveTo"), false);
  assert.equal(canvas.state.globalAlpha, 1);
  assert.equal(impacts().length, 0, "expired impacts leave no persistent trace");
  renderer.dispose(); const count = canvas.calls.length;
  renderer.paint(game, view, new Set(), null, null, [], []); renderer.paintSelection(view, "turkey");
  assert.equal(canvas.calls.length, count);
});

test("phone capital labels leave space for the country names on a crowded European map", t => {
  const env = environment(t), canvas = new Canvas();
  const renderer = createWorldRenderer(canvas.element(), null);
  t.after(() => renderer.dispose());
  const view = viewOf(336, 460, { x: 290.1, y: 71.46, zoom: 12 });
  renderer.paintSelection(view, "germany");
  const labels = env.canvases[4].calls.filter(call => call.method === "fillText").map(call => {
    const size = Number(String(call.font).match(/[\d.]+(?=px)/)![0]) * view.scale;
    const width = String(call.args[0]).length * size * .52;
    const city = call.fill === "#f6f0dc";
    const left = Number(call.args[1]) * view.scale + view.x - (city ? 0 : width / 2);
    const y = Number(call.args[2]) * view.scale + view.y;
    return { city, left, right: left + width, top: y - size / 2, bottom: y + size / 2 };
  });
  assert.ok(labels.some(label => label.city) && labels.some(label => !label.city));
  for (const label of labels.filter(label => label.city)) {
    for (const other of labels) if (label !== other) {
      assert.ok(label.right < other.left || label.left > other.right || label.top > other.bottom || label.bottom < other.top);
    }
  }
});
