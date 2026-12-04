import type { Point, Kind } from "../config";
import { dist } from "../config";
import { soundEffects, unlockAudio } from "../audio";
import type { SoundMix } from "../audio-types";
import { bindWorldInput, clampCamera, MAX_ZOOM } from "./input";
import { createWorldRenderer, viewOf } from "./render";
import type { Box, Camera, View } from "./render";
import { cities, countries, initialOwners, ownerAt, WORLD_HEIGHT, WORLD_WIDTH } from "./geography";
import { stepWorld, summaryWorld, warBetween } from "./engine";
import { applyWorldCommand } from "./commands";
import type { WorldCommand } from "./commands";
import type { WorldFlash, WorldGame, WorldMapLayer, WorldUnit } from "./types";
import { visibleWorldUnits, worldPointVisible, worldUnitVisible, primeWorldVisibility } from "./visibility";
import { passageAllowed } from "./treaties";
import { MAX_ARMY_GROUPS_PER_COUNTRY, MAX_WORLD_ARMY_GROUPS } from "./army-groups";
import { worldCopy as copy } from "./copy";
import { WorldPresentationIndex } from "./presentation";
import { createWorldSimulationClient } from "./simulation-client";
import type { WorldSimulationPort } from "./simulation-client";
import { registerWorldSimulationAuthority } from "./authority-registry";
import { worldSoldiersInUnit as soldiersInUnit } from "./manpower";
import { migrateWorldAircraftHealth, worldUnitStats } from "./combat";
import { isWorldEmbarked } from "./transport-state";
import { WORLD_TRANSPORT_SPEED } from "./naval";
import { isWorldSea } from "./naval-geography";

const STEP = .1;
const FRAME = 1000 / 120;
/** Keep the deadline's phase instead of resetting it to a jittery RAF timestamp.
 * Both 60Hz and 120Hz displays use their available frames; faster displays are
 * bounded at 120Hz. Missed frames never create a drawing backlog. */
function frameDeadline() {
  let next = 0;
  return (now: number) => {
    if (next && now + 1 < next) return false;
    next = !next || now - next > FRAME * 2 ? now + FRAME : next + FRAME;
    if (next <= now) next += (Math.floor((now - next) / FRAME) + 1) * FRAME;
    return true;
  };
}
type Pose = Point & { country: string; kind: Kind; visible: boolean };
const countryById = new Map(countries.map(country => [country.id, country]));
const capitalOf = (id: string) => cities.find(city => city.id === countryById.get(id)?.capital) ?? cities.find(city => city.country === id);
const countryAt = (owners: ArrayLike<number>, point: Point) => countries[ownerAt(owners, point) - 1]?.id ?? null;
export type WorldHud = ReturnType<typeof summaryWorld> & {
  selectedCountry: string | null; selectedCity: string | null; drawing: boolean;
  selectedKinds: Record<Kind, number>;
  selectedGroupId: number | null; drawMode: "plan" | "defend" | "advance" | null; layer: WorldMapLayer;
  selectedMorale: number; selectedExperience: number; selectedEntrenchment: number;
  selectedEntrenching: boolean; selectedGroundCount: number; groupPausedCount: number; groupCreationBlocked: boolean;
};

function size(canvas: HTMLCanvasElement, dimensions?: Pick<View, "width" | "height">, dense = false) {
  const rect = dimensions ?? canvas.getBoundingClientRect(), width = Math.max(1, rect.width), height = Math.max(1, rect.height);
  // Keep large political-map canvases at CSS resolution on touch devices;
  // doubling pixel density multiplies the browser's raster/compositing work.
  const touch = navigator.maxTouchPoints > 0 || window.matchMedia?.("(pointer: coarse)").matches;
  // Only the battlefield backing store changes; camera, input and HTML text
  // retain CSS coordinates. Dense views recover their normal detail on zoom-in.
  const ratio = Math.min(dense ? touch ? .75 : 1 : touch ? 1 : 1.5, window.devicePixelRatio || 1);
  const pixelWidth = Math.round(width * ratio), pixelHeight = Math.round(height * ratio);
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) { canvas.width = pixelWidth; canvas.height = pixelHeight; }
  return { width, height };
}

/** Layout changes are observed; camera movement and sound only need CSS dimensions.
 * Input can supply its fresh client rect before ResizeObserver has delivered it. */
function canvasViewport(canvas: HTMLCanvasElement, camera: Camera, changed: () => void) {
  let width = 1, height = 1, stale = true, disposed = false;
  const controller = new AbortController(), events = { signal: controller.signal };
  const invalidate = () => { if (!disposed) { stale = true; changed(); } };
  const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(invalidate);
  observer?.observe(canvas);
  for (const name of ["resize", "orientationchange", "pageshow"]) window.addEventListener(name, invalidate, events);
  window.visualViewport?.addEventListener("resize", invalidate, events);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) invalidate(); }, events);
  return {
    view(dimensions?: Pick<View, "width" | "height">) {
      if (dimensions || stale) {
        const rect = dimensions ?? canvas.getBoundingClientRect();
        const nextWidth = Math.max(1, rect.width), nextHeight = Math.max(1, rect.height);
        if (nextWidth !== width || nextHeight !== height) changed();
        width = nextWidth; height = nextHeight; stale = false;
      }
      return viewOf(width, height, camera);
    },
    dispose() { if (disposed) return; disposed = true; controller.abort(); observer?.disconnect(); },
  };
}

/** Preview owns a separate disposable input/render loop, never a simulation. */
export function startWorldPreview(canvas: HTMLCanvasElement, selected: string, onSelect: (country: string) => void) {
  const camera: Camera = { x: WORLD_WIDTH / 2, y: WORLD_HEIGHT / 2, zoom: 1 };
  const renderer = createWorldRenderer(canvas, null);
  let disposed = false, frame = 0, previous = 0, country = selected, lastView = "";
  const paintDue = frameDeadline();
  const viewport = canvasViewport(canvas, camera, () => { lastView = ""; }), view = viewport.view;
  const input = bindWorldInput(canvas, {
    camera, view, active: () => !disposed && !document.hidden, multi: () => false, pause() {}, select() {}, drag() {},
    tap(point) { const target = countryAt(initialOwners, point); if (target) { country = target; onSelect(target); } },
  });
  function tick(now: number) {
    if (disposed) return;
    input.moveCamera(previous ? (now - previous) / 1000 : 0); previous = now;
    if (!document.hidden && paintDue(now)) {
      const current = view(), signature = `${current.width}:${current.height}:${camera.x}:${camera.y}:${camera.zoom}:${country}`;
      if (signature !== lastView) { size(canvas, current); renderer.paintSelection(current, country); lastView = signature; }
    }
    frame = requestAnimationFrame(tick);
  }
  frame = requestAnimationFrame(tick);
  return {
    select(value: string, focus = false) { country = value; if (focus) { const capital = capitalOf(value); if (capital) { camera.x = capital.x; camera.y = capital.y; camera.zoom = 9; clampCamera(camera, view()); } } },
    world() { camera.x = WORLD_WIDTH / 2; camera.y = WORLD_HEIGHT / 2; camera.zoom = 1; },
    zoom(factor: number) { camera.zoom = Math.max(1, Math.min(MAX_ZOOM, camera.zoom * factor)); clampCamera(camera, view()); },
    dispose() { if (disposed) return; disposed = true; cancelAnimationFrame(frame); viewport.dispose(); input.dispose(); renderer.dispose(); },
  };
}

export type WorldBattleOptions = {
  country?: string;
  simulate?: boolean;
  initiallyPaused?: boolean;
  command?(command: WorldCommand): void;
  worker?(): WorldSimulationPort;
};

export function startWorldBattle(game: WorldGame, canvas: HTMLCanvasElement, mini: HTMLCanvasElement,
  notify: (hud: WorldHud) => void, onPause: () => void, onSave: (game: WorldGame) => Promise<void>,
  onMessage: (message: string) => void, initialSound: boolean, mix: SoundMix, options: WorldBattleOptions = {}) {
  const player = options.country ?? game.player, simulate = options.simulate !== false;
  if (simulate) migrateWorldAircraftHealth(game);
  const capital = capitalOf(player);
  const camera: Camera = { x: capital?.x ?? WORLD_WIDTH / 2, y: capital?.y ?? WORLD_HEIGHT / 2, zoom: 12 };
  const renderer = createWorldRenderer(canvas, mini, player), audio = soundEffects(); audio.configure(mix);
  const picked = new Set<number>();
  let selectedCountry: string | null = player, selectedCity: string | null = null;
  let paused = Boolean(options.initiallyPaused) || document.hidden, hidden = document.hidden, disposed = false, speed = 1, sound = initialSound;
  let multi = false, drawMode: WorldHud["drawMode"] = null, box: Box | null = null, preview: Point[] = [], flashes: WorldFlash[] = [];
  let selectedGroupId: number | null = null, layer: WorldMapLayer = "political";
  let frame = 0, previous = 0, accumulator = 0, published = 0, lastSave = performance.now(), dirty = true;
  const paintDue = frameDeadline();
  const unitPositions = new Map<number, Point>(), fromPositions = new Map<number, Pose>(), authorityPositions = new Map<number, Pose>();
  const presentation = new WorldPresentationIndex();
  const capturedIds = new Set<number>(), presentedIds = new Set<number>();
  let knownUnits = game.units, knownElapsed = game.elapsed, fromElapsed = game.elapsed;
  let snapshotAt = 0, snapshotDuration = 0, lastSnapshotAt = 0;
  let simulation: ReturnType<typeof createWorldSimulationClient> | undefined;
  let unregisterSimulation: (() => void) | undefined;
  let workerSummary: ReturnType<typeof summaryWorld> | undefined, suppliedIds: ReadonlySet<number> | undefined;
  let territoryChanges: { previousRevision: number; revision: number; indices: Uint32Array } | undefined;
  let denseRendering = false;
  const viewport = canvasViewport(canvas, camera, () => { dirty = true; }), view = viewport.view;
  const active = () => !disposed && !paused && !hidden && !document.hidden && !game.result;
  const presentationUnits = () => presentation.query(visibleWorldUnits(game, player), view());
  function capture(target: Map<number, Pose>) {
    const alive = capturedIds; alive.clear();
    for (const unit of presentationUnits()) if (unit.hp > 0) {
      alive.add(unit.id);
      const pose = target.get(unit.id);
      if (pose) { pose.x = unit.x; pose.y = unit.y; pose.country = unit.country; pose.kind = unit.kind; pose.visible = true; }
      else target.set(unit.id, { x: unit.x, y: unit.y, country: unit.country, kind: unit.kind, visible: true });
    }
    for (const id of target.keys()) if (!alive.has(id)) target.delete(id);
  }
  function resetPresentation() {
    fromPositions.clear(); unitPositions.clear(); authorityPositions.clear(); presentation.clear();
    for (const unit of presentationUnits()) if (unit.hp > 0) unitPositions.set(unit.id, { x: unit.x, y: unit.y });
    capture(authorityPositions); knownUnits = game.units; knownElapsed = game.elapsed; fromElapsed = game.elapsed;
    snapshotAt = snapshotDuration = lastSnapshotAt = 0;
  }
  function observeSnapshot(now: number) {
    if (knownUnits === game.units && knownElapsed === game.elapsed) return;
    const elapsed = game.elapsed - knownElapsed;
    if (simulate && !simulation || !active() || elapsed <= 0 || elapsed > 4 || lastSnapshotAt && now - lastSnapshotAt > 1200) {
      resetPresentation(); return;
    }
    fromPositions.clear(); fromElapsed = knownElapsed;
    for (const unit of presentationUnits()) {
      const prior = authorityPositions.get(unit.id), displayed = unitPositions.get(unit.id);
      if (unit.hp > 0 && prior && displayed && prior.country === unit.country && prior.kind === unit.kind) {
        fromPositions.set(unit.id, { ...prior, x: displayed.x, y: displayed.y });
      }
    }
    snapshotDuration = Math.max(50, Math.min(1200, lastSnapshotAt ? now - lastSnapshotAt : elapsed / speed * 1000));
    snapshotAt = lastSnapshotAt = now;
    capture(authorityPositions); knownUnits = game.units; knownElapsed = game.elapsed;
  }
  function present(now: number) {
    const alpha = Math.max(0, Math.min(1, simulate && !simulation ? accumulator / STEP : snapshotDuration ? (now - snapshotAt) / snapshotDuration : 1));
    const alive = presentedIds; alive.clear();
    for (const unit of presentationUnits()) if (unit.hp > 0) {
      alive.add(unit.id);
      const before = fromPositions.get(unit.id);
      let x = unit.x, y = unit.y;
      // New/revealed armies and corrections snap to known coordinates. No
      // extrapolation, stale faction positions, or unseen movement is drawn.
      // The viewport roster already passed current fog visibility. Only a
      // genuinely intermediate position needs another sight query; unchanged
      // formations otherwise repeat thousands of identical queries per frame.
      if (alpha < 1 && before && (before.x !== unit.x || before.y !== unit.y) &&
        before.country === unit.country && before.kind === unit.kind && before.visible &&
        dist(before, unit) <= (isWorldEmbarked(unit) ? WORLD_TRANSPORT_SPEED : worldUnitStats(unit.kind).speed) * Math.max(STEP, game.elapsed - fromElapsed) * 1.5 + .25) {
        x = before.x + (unit.x - before.x) * alpha; y = before.y + (unit.y - before.y) * alpha;
        if (unit.country !== player && game.options?.fog && !worldPointVisible(game, player, { x, y })) { x = unit.x; y = unit.y; }
      }
      const at = unitPositions.get(unit.id);
      if (at) { at.x = x; at.y = y; } else unitPositions.set(unit.id, { x, y });
    }
    for (const id of unitPositions.keys()) if (!alive.has(id)) unitPositions.delete(id);
  }
  const displayed = (unit: WorldUnit) => unitPositions.get(unit.id) ?? unit;
  resetPresentation();
  const focus = () => canvas.focus({ preventScroll: true });
  const save = async () => {
    lastSave = performance.now();
    try { if (simulation) await simulation.flush(); if (!disposed) await onSave(game); } catch { /* Storage and worker errors have their own visible feedback. */ }
  };
  const send = (command: WorldCommand): boolean => {
    if (options.command) { options.command(command); return true; }
    if (simulation) {
      void simulation.command(player, command).then(applied => {
        if (disposed) return;
        if (!applied) onMessage(copy.refused); update();
      }, () => { if (!disposed) onMessage(copy.refused); });
      return true;
    }
    return applyWorldCommand(game, player, command);
  };
  function update() {
    dirty = true;
    const alive = new Set(game.units.filter(unit => unit.country === player && unit.hp > 0).map(unit => unit.id));
    for (const id of picked) if (!alive.has(id)) picked.delete(id);
    if (!picked.size) drawMode = null;
    if (selectedGroupId !== null && !(game.groups ?? []).some(group => group.id === selectedGroupId && group.country === player)) { selectedGroupId = null; if (drawMode !== "plan") { drawMode = null; preview = []; } }
    if (selectedCity && !game.cities.some(city => city.id === selectedCity && (city.owner === player || worldPointVisible(game, player, city)))) selectedCity = null;
    const selectedKinds: Record<Kind, number> = { light: 0, heavy: 0, artillery: 0, aircraft: 0 };
    let morale = 0, experience = 0, entrenchment = 0, entrenching = 0, selectedGroundCount = 0, groupPausedCount = 0;
    for (const unit of game.units) if (picked.has(unit.id)) {
      selectedKinds[unit.kind]++; morale += unit.morale ?? 100; experience += unit.experience ?? 0;
      entrenchment += unit.entrenchment ?? 0;
      if (unit.kind !== "aircraft" && !isWorldEmbarked(unit)) { selectedGroundCount++; entrenching += Number(Boolean(unit.entrenching)); }
      groupPausedCount += Number(Boolean(unit.groupPaused));
    }
    const count = Math.max(1, picked.size);
    const survivingGroups = (game.groups ?? []).filter(group => group.ids.some(id => !picked.has(id)));
    const groupCreationBlocked = picked.size > 0 && (survivingGroups.length >= MAX_WORLD_ARMY_GROUPS ||
      survivingGroups.filter(group => group.country === player).length >= MAX_ARMY_GROUPS_PER_COUNTRY);
    const summary = workerSummary ? { ...workerSummary, selectedCount: picked.size,
      selectedSoldiers: game.units.reduce((total, unit) => total + (picked.has(unit.id) ? soldiersInUnit(unit) : 0), 0) } : summaryWorld(game, picked, player);
    notify({ ...summary, selectedCountry, selectedCity, drawing: drawMode !== null, drawMode, selectedKinds,
      selectedGroupId, layer, selectedMorale: morale / count, selectedExperience: experience / count,
      selectedEntrenchment: entrenchment * 100 / count, selectedEntrenching: selectedGroundCount > 0 && entrenching === selectedGroundCount, selectedGroundCount, groupPausedCount, groupCreationBlocked });
  }
  function select(ids: number[], add: boolean, group: number | null = null) { if (!add) picked.clear(); for (const id of ids) picked.add(id); selectedGroupId = group; selectedCity = null; drawMode = null; preview = []; input?.reset(); update(); }
  function move(point: Point) {
    if (!picked.size) return;
    if (!send({ kind: "move", ids: [...picked], point })) onMessage(copy.refused);
    drawMode = null; preview = []; update();
  }
  const input = bindWorldInput(canvas, {
    camera, view, active, multi: () => multi, pause: () => { setPaused(true); onPause(); },
    planMode: () => drawMode !== null && picked.size > 0,
    planLimit: () => drawMode === "plan" ? 128 : 32,
    preview(points) { preview = points; dirty = true; }, drag(value) { box = value; dirty = true; },
    plan(points) {
      if (!active() || !picked.size || !drawMode) return;
      const command: WorldCommand | null = drawMode === "plan" ? { kind: "plan", ids: [...picked], axis: points } :
        selectedGroupId !== null && points.length >= 2 ? { kind: "group-order", groupId: selectedGroupId, order: drawMode, line: points } : null;
      if (!command || !send(command)) onMessage(copy.refused);
      drawMode = null; preview = []; update();
    },
    select(from, to, add) {
      const selected = game.units.filter(unit => {
        const at = displayed(unit);
        return unit.country === player && unit.hp > 0 && unitPositions.has(unit.id) && at.x >= Math.min(from.x, to.x) && at.x <= Math.max(from.x, to.x) &&
          at.y >= Math.min(from.y, to.y) && at.y <= Math.max(from.y, to.y);
      });
      select(selected.map(unit => unit.id), add);
    },
    tap(point, command, touch, add, radius) {
      if (!active()) return;
      if (command) { move(point); return; }
      const own = game.units.filter(unit => unit.country === player && unit.hp > 0 && unitPositions.has(unit.id) && dist(displayed(unit), point) <= Math.max(radius, unit.kind === "aircraft" ? .7 : .45))
        .sort((a, b) => dist(displayed(a), point) - dist(displayed(b), point))[0];
      const city = game.cities.filter(item => (item.owner === player || worldPointVisible(game, player, item)) && dist(item, point) < Math.max(.55, 10 / view().scale)).sort((a, b) => dist(a, point) - dist(b, point))[0];
      if (own && (!city || dist(displayed(own), point) < dist(city, point) || dist(displayed(own), point) < .35)) { select([own.id], add); return; }
      if (city) { selectedCity = city.id; selectedCountry = city.owner; update(); return; }
      // Political ownership remains public under fog; only tactical intel is hidden.
      const target = countryAt(game.territory, point);
      if (touch && picked.size && (isWorldSea(point, game.territory) || target && (passageAllowed(game, player, target) || warBetween(game, player, target)))) move(point);
      else if (target) { selectedCountry = target; selectedCity = null; update(); }
      else if (!touch && !add) select([], false);
    },
  });
  function setPaused(value: boolean) {
    if (disposed) return;
    const next = value || document.hidden || hidden || Boolean(game.result), changed = paused !== next;
    if (!changed) return;
    paused = next; accumulator = 0; previous = 0; input.reset(); box = null; preview = []; drawMode = null;
    simulation?.setPaused(paused);
    resetPresentation();
    if (paused) { audio.stop(); if (changed) void save(); }
    else if (sound) void audio.enable();
    update();
  }
  const controller = new AbortController(), events = { signal: controller.signal };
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
    observeSnapshot(now);
    const delta = previous ? Math.min(.2, Math.max(0, (now - previous) / 1000)) : 0; previous = now;
    input.moveCamera(delta);
    if (active() && simulate) {
      accumulator += delta * speed;
      if (simulation) {
        const steps = Math.min(8, Math.floor((accumulator + 1e-9) / STEP));
        if (steps && simulation.advance(steps)) accumulator = Math.max(0, accumulator - steps * STEP);
      } else {
        let steps = 0;
        while (accumulator >= STEP && steps++ < 8 && active()) {
          capture(fromPositions); fromElapsed = game.elapsed;
          const shots: WorldFlash[] = []; stepWorld(game, STEP, shots); accumulator -= STEP;
          knownUnits = game.units; knownElapsed = game.elapsed;
          flashes.push(...shots);
          playShots(shots);
        }
      }
      if (game.result) { setPaused(true); onPause(); }
      if (now - lastSave >= 15000) void save();
    }
    if (active() && now - published >= 250) { update(); published = now; }
    if ((active() || dirty) && paintDue(now)) {
      const dimensions = view();
      const visibleCount = presentationUnits().length;
      // Hysteresis avoids reallocating canvases as armies cross a view edge.
      denseRendering = visibleCount > (denseRendering ? 1800 : 2400);
      size(canvas, dimensions, denseRendering); clampCamera(camera, dimensions);
      present(now);
      flashes = flashes.filter(flash => flash.expires > game.elapsed).slice(-80);
      renderer.paint(game, viewOf(dimensions.width, dimensions.height, camera), picked, selectedCountry, box, preview, flashes,
        { layer, activeGroupId: selectedGroupId, previewKind: drawMode ?? "plan", unitPositions,
          viewportUnits: presentationUnits(), suppliedIds, territoryChanges }); dirty = false;
    }
    frame = requestAnimationFrame(tick);
  }
  function playShots(shots: readonly WorldFlash[]) {
    if (!sound || !active()) return;
    const viewport = view(), reach = Math.max(viewport.width, viewport.height) / viewport.scale;
    for (const shot of shots) {
      if (!worldPointVisible(game, player, shot.from) || !worldPointVisible(game, player, shot.to)) continue;
      const distance = Math.min(1, dist(camera, shot.from) / Math.max(1, reach));
      const position = { pan: Math.max(-1, Math.min(1, (shot.from.x - camera.x) * 2 / Math.max(1, reach))), distance };
      audio.shot({ ...position, kind: shot.kind }); audio.impact(position);
    }
  }
  let observedTime = game.elapsed;
  let cooldowns = new Map(game.units.map(unit => [unit.id, unit.cooldown]));
  function refresh() {
    if (disposed) return;
    presentation.clear();
    observeSnapshot(performance.now());
    // Guests visualize acknowledged firing without running combat or changing
    // authoritative health. A restored/paused snapshot never replays old sound.
    if (!simulate && active() && game.elapsed > observedTime && game.elapsed - observedTime <= 4) {
      const shots: WorldFlash[] = [];
      for (const unit of game.units) {
        if (!worldUnitVisible(game, player, unit)) continue;
        const previousCooldown = cooldowns.get(unit.id);
        if (previousCooldown === undefined || unit.cooldown <= previousCooldown + 1e-6) continue;
        const target = game.units.filter(other => other.hp > 0 && worldUnitVisible(game, player, other) && warBetween(game, unit.country, other.country) &&
          (!(unit.kind === "aircraft" || unit.kind === "artillery") || other.kind !== "aircraft") && !isWorldEmbarked(unit) && dist(unit, other) <= worldUnitStats(unit.kind).range)
          .sort((a, b) => dist(unit, a) - dist(unit, b) || a.id - b.id)[0];
        if (target) shots.push({ from: { x: unit.x, y: unit.y }, to: { x: target.x, y: target.y }, kind: unit.kind,
          country: unit.country, expires: game.elapsed + .8 });
      }
      flashes.push(...shots); playShots(shots);
    }
    observedTime = game.elapsed; cooldowns = new Map(game.units.map(unit => [unit.id, unit.cooldown])); update();
  }
  if (simulate && options.worker) {
    try {
      simulation = createWorldSimulationClient(game, player, options.worker(), state => {
        workerSummary = state.summary; suppliedIds = new Set(state.suppliedIds);
        const delta = state.packet.territory;
        territoryChanges = delta.full ? undefined : { previousRevision: delta.previousRevision,
          revision: game.revision, indices: delta.indices ?? new Uint32Array() };
        primeWorldVisibility(game, player, state.visibleIds);
        observeSnapshot(performance.now()); dirty = true;
        if (active()) { flashes.push(...state.shots); playShots(state.shots); }
        if (game.result) { setPaused(true); onPause(); }
        if (!active()) update();
      }, () => {
        // Preserve the last acknowledged state and explicitly pause. A failed
        // worker must neither freeze the UI forever nor silently replay intent.
        queueMicrotask(() => {
          if (disposed) return;
          const alreadyPaused = paused;
          unregisterSimulation?.(); unregisterSimulation = undefined;
          simulation?.dispose(); simulation = undefined; workerSummary = undefined; suppliedIds = undefined; territoryChanges = undefined;
          setPaused(true);
          // A pause/menu save may be the request that failed. Once the worker
          // is detached, persist its last acknowledged mirror even though the
          // existing pause state makes setPaused a no-op.
          if (alreadyPaused) void save();
          onPause(); onMessage(copy.workerFallback);
        });
      }, paused);
      const worker = simulation;
      unregisterSimulation = registerWorldSimulationAuthority(game, { ...worker, replace() {
        workerSummary = undefined; suppliedIds = undefined; territoryChanges = undefined; resetPresentation(); worker.replace();
      } });
    } catch { onMessage(copy.workerUnavailable); }
  }
  const initialView = view(); size(canvas, initialView); clampCamera(camera, initialView); update(); frame = requestAnimationFrame(tick);
  if (sound && !paused) void audio.enable();
  return {
    setPaused,
    refresh,
    setSpeed(value: number) { if ([.5, 1, 2, 3].includes(value)) speed = value; },
    setSound(value: boolean) { sound = value; if (sound && active()) { unlockAudio(); void audio.enable(); } else audio.stop(); },
    configureSound(value: SoundMix) { audio.configure(value); },
    setMulti(value: boolean) { multi = value; input.reset(); },
    draw(value: boolean) { if (active() && (picked.size || !value)) { input.reset(); drawMode = value ? "plan" : null; preview = []; update(); focus(); } },
    drawGroupLine(order: "defend" | "advance") { if (active() && picked.size && selectedGroupId !== null) { input.reset(); drawMode = drawMode === order ? null : order; preview = []; update(); focus(); } },
    selectedIds() { return [...picked]; },
    selectGroup(id: number | null) {
      if (!active()) return;
      const group = (game.groups ?? []).find(item => item.id === id && item.country === player);
      const ids = new Set(group?.ids ?? []);
      select(game.units.filter(unit => unit.country === player && ids.has(unit.id)).map(unit => unit.id), false, group?.id ?? null); focus();
    },
    setLayer(value: WorldMapLayer) { layer = value; dirty = true; update(); },
    command(command: WorldCommand) {
      if (!active()) return false;
      input.reset(); drawMode = null; preview = [];
      const applied = send(command); if (!applied) onMessage(copy.refused); update(); return applied;
    },
    selectAll() { if (active()) { select(game.units.filter(unit => unit.country === player).map(unit => unit.id), false); focus(); } },
    deselect() { if (active()) { select([], false); focus(); } },
    stance(value: "attack" | "defend" | "hold") {
      if (!active() || !picked.size) return;
      if (value !== "hold" && game.units.filter(unit => picked.has(unit.id)).every(isWorldEmbarked)) {
        onMessage(copy.navalCombat); return;
      }
      input.reset(); drawMode = null; preview = [];
      const applied = send({ kind: "stance", ids: [...picked], stance: value });
      if (!applied) onMessage(copy.refused);
      else if (options.command) onMessage(`${copy[value]}: ${copy.orderSent}`);
      else onMessage(value === "hold" ? copy.holdOrdered : value === "defend" ? copy.defendOrdered :
        game.wars.some(war => war.a === player || war.b === player) ? copy.attackOrdered : copy.peacefulAttackOrdered);
      update(); focus();
    },
    pan(point: Point) { camera.x = Math.max(0, Math.min(WORLD_WIDTH, point.x * WORLD_WIDTH)); camera.y = Math.max(0, Math.min(WORLD_HEIGHT, point.y * WORLD_HEIGHT)); clampCamera(camera, view()); dirty = true; focus(); },
    focusCountry(id: string) { const capital = capitalOf(id); if (capital) { camera.x = capital.x; camera.y = capital.y; camera.zoom = 12; clampCamera(camera, view()); } selectedCountry = id; update(); focus(); },
    chooseCountry(id: string) { if (countryById.has(id)) { selectedCountry = id; selectedCity = null; update(); } },
    world() { camera.x = WORLD_WIDTH / 2; camera.y = WORLD_HEIGHT / 2; camera.zoom = 1; dirty = true; focus(); },
    zoom(factor: number) { camera.zoom = Math.max(1, Math.min(MAX_ZOOM, camera.zoom * factor)); clampCamera(camera, view()); dirty = true; focus(); },
    justify(id: string) { if (active() && send({ kind: "justify", target: id })) { onMessage(copy.justificationStarted); update(); } },
    declare(id: string) { if (active() && send({ kind: "declare", target: id })) { onMessage(copy.warDeclared); update(); } },
    sendToCity() { const city = game.cities.find(item => item.id === selectedCity); if (active() && city) move(city); },
    save,
    dispose() { if (disposed) return; disposed = true; unregisterSimulation?.(); simulation?.dispose(); cancelAnimationFrame(frame); controller.abort(); viewport.dispose(); input.dispose(); audio.dispose(); renderer.dispose(); picked.clear(); unitPositions.clear(); fromPositions.clear(); authorityPositions.clear(); presentation.clear(); capturedIds.clear(); presentedIds.clear(); flashes = []; preview = []; },
  };
}
