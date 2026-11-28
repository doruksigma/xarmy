import type { Point, Kind } from "../config";
import { dist } from "../config";
import { soundEffects, unlockAudio } from "../audio";
import type { SoundMix } from "../audio-types";
import { bindWorldInput, clampCamera, MAX_ZOOM } from "./input";
import { createWorldRenderer, viewOf } from "./render";
import type { Box, Camera } from "./render";
import { cities, countries, initialOwners, ownerAt, WORLD_HEIGHT, WORLD_WIDTH } from "./geography";
import { stepWorld, summaryWorld, warBetween } from "./engine";
import { applyWorldCommand } from "./commands";
import type { WorldCommand } from "./commands";
import { units } from "../config";
import type { WorldFlash, WorldGame } from "./types";
import { worldCopy as copy } from "./copy";

const STEP = .1;
const countryById = new Map(countries.map(country => [country.id, country]));
const capitalOf = (id: string) => cities.find(city => city.id === countryById.get(id)?.capital) ?? cities.find(city => city.country === id);
const countryAt = (owners: ArrayLike<number>, point: Point) => countries[ownerAt(owners, point) - 1]?.id ?? null;
export type WorldHud = ReturnType<typeof summaryWorld> & {
  selectedCountry: string | null; selectedCity: string | null; drawing: boolean;
  selectedKinds: Record<Kind, number>;
};

function size(canvas: HTMLCanvasElement) {
  const rect = canvas.getBoundingClientRect(), width = Math.max(1, rect.width), height = Math.max(1, rect.height);
  // Keep large political-map canvases at CSS resolution on touch devices;
  // doubling pixel density multiplies the browser's raster/compositing work.
  const touch = navigator.maxTouchPoints > 0 || window.matchMedia?.("(pointer: coarse)").matches;
  const ratio = Math.min(touch ? 1 : 1.5, window.devicePixelRatio || 1);
  const pixelWidth = Math.round(width * ratio), pixelHeight = Math.round(height * ratio);
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) { canvas.width = pixelWidth; canvas.height = pixelHeight; }
  return { width, height };
}

/** Preview owns a separate disposable input/render loop, never a simulation. */
export function startWorldPreview(canvas: HTMLCanvasElement, selected: string, onSelect: (country: string) => void) {
  const camera: Camera = { x: WORLD_WIDTH / 2, y: WORLD_HEIGHT / 2, zoom: 1 };
  const renderer = createWorldRenderer(canvas, null);
  let disposed = false, frame = 0, previous = 0, painted = 0, country = selected, lastView = "";
  const view = () => { const rect = canvas.getBoundingClientRect(); return viewOf(Math.max(1, rect.width), Math.max(1, rect.height), camera); };
  const input = bindWorldInput(canvas, {
    camera, view, active: () => !disposed && !document.hidden, multi: () => false, pause() {}, select() {}, drag() {},
    tap(point) { const target = countryAt(initialOwners, point); if (target) { country = target; onSelect(target); } },
  });
  function tick(now: number) {
    if (disposed) return;
    input.moveCamera(previous ? (now - previous) / 1000 : 0); previous = now;
    if (!document.hidden && now - painted >= 33) {
      const current = view(), signature = `${current.width}:${current.height}:${camera.x}:${camera.y}:${camera.zoom}:${country}`;
      if (signature !== lastView) { size(canvas); renderer.paintSelection(current, country); lastView = signature; }
      painted = now;
    }
    frame = requestAnimationFrame(tick);
  }
  frame = requestAnimationFrame(tick);
  return {
    select(value: string, focus = false) { country = value; if (focus) { const capital = capitalOf(value); if (capital) { camera.x = capital.x; camera.y = capital.y; camera.zoom = 9; clampCamera(camera, view()); } } },
    world() { camera.x = WORLD_WIDTH / 2; camera.y = WORLD_HEIGHT / 2; camera.zoom = 1; },
    zoom(factor: number) { camera.zoom = Math.max(1, Math.min(MAX_ZOOM, camera.zoom * factor)); clampCamera(camera, view()); },
    dispose() { if (disposed) return; disposed = true; cancelAnimationFrame(frame); input.dispose(); renderer.dispose(); },
  };
}

export type WorldBattleOptions = {
  country?: string;
  simulate?: boolean;
  initiallyPaused?: boolean;
  command?(command: WorldCommand): void;
};

export function startWorldBattle(game: WorldGame, canvas: HTMLCanvasElement, mini: HTMLCanvasElement,
  notify: (hud: WorldHud) => void, onPause: () => void, onSave: (game: WorldGame) => Promise<void>,
  onMessage: (message: string) => void, initialSound: boolean, mix: SoundMix, options: WorldBattleOptions = {}) {
  const player = options.country ?? game.player, simulate = options.simulate !== false;
  const capital = capitalOf(player);
  const camera: Camera = { x: capital?.x ?? WORLD_WIDTH / 2, y: capital?.y ?? WORLD_HEIGHT / 2, zoom: 12 };
  const renderer = createWorldRenderer(canvas, mini, player), audio = soundEffects(); audio.configure(mix);
  const picked = new Set<number>();
  let selectedCountry: string | null = player, selectedCity: string | null = null;
  let paused = Boolean(options.initiallyPaused) || document.hidden, hidden = document.hidden, disposed = false, speed = 1, sound = initialSound;
  let multi = false, drawing = false, box: Box | null = null, preview: Point[] = [], flashes: WorldFlash[] = [];
  let frame = 0, previous = 0, accumulator = 0, painted = 0, published = 0, lastSave = performance.now(), dirty = true;
  const view = () => { const rect = canvas.getBoundingClientRect(); return viewOf(Math.max(1, rect.width), Math.max(1, rect.height), camera); };
  const active = () => !disposed && !paused && !hidden && !document.hidden && !game.result;
  const focus = () => canvas.focus({ preventScroll: true });
  const save = () => { lastSave = performance.now(); return onSave(game).catch(() => {}); };
  const send = (command: WorldCommand): boolean => {
    if (options.command) { options.command(command); return true; }
    return applyWorldCommand(game, player, command);
  };
  function update() {
    dirty = true;
    const alive = new Set(game.units.filter(unit => unit.country === player && unit.hp > 0).map(unit => unit.id));
    for (const id of picked) if (!alive.has(id)) picked.delete(id);
    if (!picked.size) drawing = false;
    const selectedKinds: Record<Kind, number> = { light: 0, heavy: 0, artillery: 0, aircraft: 0 };
    for (const unit of game.units) if (picked.has(unit.id)) selectedKinds[unit.kind]++;
    notify({ ...summaryWorld(game, picked, player), selectedCountry, selectedCity, drawing, selectedKinds });
  }
  function select(ids: number[], add: boolean) { if (!add) picked.clear(); for (const id of ids) picked.add(id); selectedCity = null; drawing = false; preview = []; update(); }
  function move(point: Point) {
    if (!picked.size) return;
    if (!send({ kind: "move", ids: [...picked], point })) onMessage(copy.refused);
    drawing = false; preview = []; update();
  }
  const input = bindWorldInput(canvas, {
    camera, view, active, multi: () => multi, pause: () => { setPaused(true); onPause(); },
    planMode: () => drawing && picked.size > 0,
    preview(points) { preview = points; dirty = true; }, drag(value) { box = value; dirty = true; },
    plan(points) { if (!active() || !picked.size) return; if (!send({ kind: "plan", ids: [...picked], axis: points })) onMessage(copy.refused); drawing = false; preview = []; update(); },
    select(from, to, add) {
      const selected = game.units.filter(unit => unit.country === player && unit.hp > 0 &&
        unit.x >= Math.min(from.x, to.x) && unit.x <= Math.max(from.x, to.x) && unit.y >= Math.min(from.y, to.y) && unit.y <= Math.max(from.y, to.y));
      select(selected.map(unit => unit.id), add);
    },
    tap(point, command, touch, add, radius) {
      if (!active()) return;
      if (command) { move(point); return; }
      const own = game.units.filter(unit => unit.country === player && dist(unit, point) <= Math.max(radius, unit.kind === "aircraft" ? .7 : .45))
        .sort((a, b) => dist(a, point) - dist(b, point))[0];
      const city = game.cities.filter(item => dist(item, point) < Math.max(.55, 10 / view().scale)).sort((a, b) => dist(a, point) - dist(b, point))[0];
      if (own && (!city || dist(own, point) < dist(city, point) || dist(own, point) < .35)) { select([own.id], add); return; }
      if (city) { selectedCity = city.id; selectedCountry = city.owner; update(); return; }
      const target = countryAt(game.territory, point);
      if (touch && picked.size && target && (target === player || warBetween(game, player, target))) move(point);
      else if (target) { selectedCountry = target; selectedCity = null; update(); }
      else if (!touch && !add) select([], false);
    },
  });
  function setPaused(value: boolean) {
    if (disposed) return;
    const next = value || document.hidden || hidden || Boolean(game.result), changed = paused !== next;
    if (!changed) return;
    paused = next; accumulator = 0; previous = 0; input.reset(); box = null; preview = []; drawing = false;
    if (paused) { audio.stop(); if (changed) void save(); }
    else if (sound) void audio.enable();
    update();
  }
  const controller = new AbortController(), events = { signal: controller.signal };
  const resize = () => { dirty = true; };
  const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(resize);
  observer?.observe(canvas); window.addEventListener("resize", resize, events);
  const unlock = () => { if (sound && active()) { unlockAudio(); void audio.enable(); } };
  canvas.addEventListener("pointerdown", unlock, events); canvas.addEventListener("keydown", unlock, events);
  document.addEventListener("visibilitychange", () => {
    hidden = document.hidden; previous = 0; accumulator = 0;
    if (hidden) { setPaused(true); onPause(); cancelAnimationFrame(frame); frame = 0; }
    else if (!frame && !disposed) frame = requestAnimationFrame(tick);
  }, events);
  window.addEventListener("pagehide", () => { hidden = true; setPaused(true); onPause(); cancelAnimationFrame(frame); frame = 0; }, events);
  window.addEventListener("pageshow", () => { hidden = document.hidden; previous = 0; if (paused) onPause(); if (!frame && !hidden && !disposed) frame = requestAnimationFrame(tick); }, events);
  function tick(now: number) {
    frame = 0; if (disposed || hidden || document.hidden) return;
    const delta = previous ? Math.min(.2, Math.max(0, (now - previous) / 1000)) : 0; previous = now;
    input.moveCamera(delta);
    if (active() && simulate) {
      accumulator += delta * speed;
      let steps = 0;
      while (accumulator >= STEP && steps++ < 8 && active()) {
        const shots: WorldFlash[] = []; stepWorld(game, STEP, shots); accumulator -= STEP;
        flashes.push(...shots);
        playShots(shots);
      }
      if (game.result) { setPaused(true); onPause(); }
      if (now - lastSave >= 15000) void save();
    }
    if (active() && now - published >= 250) { update(); published = now; }
    if ((active() || dirty) && now - painted >= 33) {
      size(canvas); clampCamera(camera, view());
      flashes = flashes.filter(flash => flash.expires > game.elapsed).slice(-80);
      renderer.paint(game, view(), picked, selectedCountry, box, preview, flashes); painted = now; dirty = false;
    }
    frame = requestAnimationFrame(tick);
  }
  function playShots(shots: readonly WorldFlash[]) {
    if (!sound || !active()) return;
    const viewport = view(), reach = Math.max(viewport.width, viewport.height) / viewport.scale;
    for (const shot of shots) {
      const distance = Math.min(1, dist(camera, shot.from) / Math.max(1, reach));
      const position = { pan: Math.max(-1, Math.min(1, (shot.from.x - camera.x) * 2 / Math.max(1, reach))), distance };
      audio.shot({ ...position, kind: shot.kind }); audio.impact(position);
    }
  }
  let observedTime = game.elapsed;
  let cooldowns = new Map(game.units.map(unit => [unit.id, unit.cooldown]));
  function refresh() {
    if (disposed) return;
    // Guests visualize acknowledged firing without running combat or changing
    // authoritative health. A restored/paused snapshot never replays old sound.
    if (!simulate && active() && game.elapsed > observedTime && game.elapsed - observedTime <= 4) {
      const shots: WorldFlash[] = [];
      for (const unit of game.units) {
        const previousCooldown = cooldowns.get(unit.id);
        if (previousCooldown === undefined || unit.cooldown <= previousCooldown + 1e-6) continue;
        const target = game.units.filter(other => other.hp > 0 && warBetween(game, unit.country, other.country) &&
          (!(unit.kind === "aircraft" || unit.kind === "artillery") || other.kind !== "aircraft") && dist(unit, other) <= units[unit.kind].range)
          .sort((a, b) => dist(unit, a) - dist(unit, b) || a.id - b.id)[0];
        if (target) shots.push({ from: { x: unit.x, y: unit.y }, to: { x: target.x, y: target.y }, kind: unit.kind,
          country: unit.country, expires: game.elapsed + .8 });
      }
      flashes.push(...shots); playShots(shots);
    }
    observedTime = game.elapsed; cooldowns = new Map(game.units.map(unit => [unit.id, unit.cooldown])); update();
  }
  size(canvas); clampCamera(camera, view()); update(); frame = requestAnimationFrame(tick);
  if (sound && !paused) void audio.enable();
  return {
    setPaused,
    refresh,
    setSpeed(value: number) { if ([.5, 1, 2, 3].includes(value)) speed = value; },
    setSound(value: boolean) { sound = value; if (sound && active()) { unlockAudio(); void audio.enable(); } else audio.stop(); },
    configureSound(value: SoundMix) { audio.configure(value); },
    setMulti(value: boolean) { multi = value; input.reset(); },
    draw(value: boolean) { if (active() && picked.size) { input.reset(); drawing = value; preview = []; update(); focus(); } },
    selectAll() { if (active()) { select(game.units.filter(unit => unit.country === player).map(unit => unit.id), false); focus(); } },
    deselect() { if (active()) { select([], false); focus(); } },
    stance(value: "attack" | "defend" | "hold") { if (active() && picked.size) { send({ kind: "stance", ids: [...picked], stance: value }); drawing = false; update(); focus(); } },
    pan(point: Point) { camera.x = Math.max(0, Math.min(WORLD_WIDTH, point.x * WORLD_WIDTH)); camera.y = Math.max(0, Math.min(WORLD_HEIGHT, point.y * WORLD_HEIGHT)); clampCamera(camera, view()); dirty = true; focus(); },
    focusCountry(id: string) { const capital = capitalOf(id); if (capital) { camera.x = capital.x; camera.y = capital.y; camera.zoom = 12; clampCamera(camera, view()); } selectedCountry = id; update(); focus(); },
    chooseCountry(id: string) { if (countryById.has(id)) { selectedCountry = id; selectedCity = null; update(); } },
    world() { camera.x = WORLD_WIDTH / 2; camera.y = WORLD_HEIGHT / 2; camera.zoom = 1; dirty = true; focus(); },
    zoom(factor: number) { camera.zoom = Math.max(1, Math.min(MAX_ZOOM, camera.zoom * factor)); clampCamera(camera, view()); dirty = true; focus(); },
    justify(id: string) { if (active() && send({ kind: "justify", target: id })) { onMessage(copy.justificationStarted); update(); } },
    declare(id: string) { if (active() && send({ kind: "declare", target: id })) { onMessage(copy.warDeclared); update(); } },
    sendToCity() { const city = game.cities.find(item => item.id === selectedCity); if (active() && city) move(city); },
    save,
    dispose() { if (disposed) return; disposed = true; cancelAnimationFrame(frame); controller.abort(); observer?.disconnect(); input.dispose(); audio.dispose(); renderer.dispose(); picked.clear(); flashes = []; preview = []; },
  };
}
