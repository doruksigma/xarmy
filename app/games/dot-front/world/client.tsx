"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AudioControls } from "../audio-controls";
import { unlockAudio } from "../audio";
import { DEFAULT_SOUND_MIX } from "../audio-types";
import type { SoundMix } from "../audio-types";
import { readSettings, saveSettings } from "../storage";
import { countries, cities } from "./geography";
import { createWorldGame, summaryWorld, worldProductionSummary } from "./engine";
import { loadWorld, saveWorld } from "./storage";
import type { WorldGame, WorldOptions, WorldMapLayer } from "./types";
import type { WorldCommand } from "./commands";
import { DiplomacyPanel, GroupControls, WorldOptionsControls } from "./strategy-panels";
import { startWorldBattle, startWorldPreview } from "./battle";
import type { WorldHud } from "./battle";
import type { WorldOnlineBinding } from "./online-bridge";
import type { WorldRoomAction } from "./online-types";
import { worldCopy as copy } from "./copy";
import { worldVisibleEvents } from "./visible-events";
import { CountryPicker } from "./country-picker";
import { isWorldEmbarked } from "./transport-state";
import { getWorldSimulationAuthority } from "./authority-registry";
import styles from "./world.module.css";

const number = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 });
const countryById = new Map(countries.map(country => [country.id, country]));
const nameOf = (id: string) => countryById.get(id)?.name ?? id;
const flagOf = (id: string) => countryById.get(id)?.flag ?? "";
const countdown = (seconds: number) => seconds > 0 ? `${Math.ceil(seconds)} ${copy.seconds}` : copy.readySupport;

function ProductionStatus({ value }: { value: ReturnType<typeof worldProductionSummary> }) {
  return <div className={styles.productionStatus} aria-label={copy.production}>
    <p><strong>{copy.production}</strong> · {copy.readyCities}: {value.readyCities} · {copy.countryArmyLimit}: {value.countryUsed}/{value.countryLimit}</p>
    <p role="status">{copy.productionReasons[value.reason as keyof typeof copy.productionReasons]}</p>
  </div>;
}

function CountryPreview({ country, onSelect }: { country: string; onSelect: (value: string) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null), preview = useRef<ReturnType<typeof startWorldPreview> | null>(null);
  const initial = useRef(country);
  useEffect(() => {
    if (!canvas.current) return;
    const instance = startWorldPreview(canvas.current, initial.current, onSelect); preview.current = instance;
    return () => { instance.dispose(); preview.current = null; };
  }, [onSelect]);
  useEffect(() => { preview.current?.select(country); }, [country]);
  return <div className={styles.preview}>
    <canvas ref={canvas} tabIndex={0} aria-label={copy.previewLabel} />
    <div className={styles.mapTools}>
      <button type="button" onClick={() => preview.current?.select(country, true)}>{copy.focus}</button>
      <button type="button" onClick={() => preview.current?.world()}>{copy.worldView}</button>
      <button type="button" aria-label={copy.zoomIn} onClick={() => preview.current?.zoom(1.5)}>+</button>
      <button type="button" aria-label={copy.zoomOut} onClick={() => preview.current?.zoom(1 / 1.5)}>−</button>
    </div>
  </div>;
}

export default function WorldClient({ onBack, online }: { onBack: () => void; online?: WorldOnlineBinding }) {
  const [country, setCountry] = useState("germany");
  const [campaignOptions, setCampaignOptions] = useState<WorldOptions>({ difficulty: "normal", fog: false });
  const [diplomacyOpen, setDiplomacyOpen] = useState(false);
  const [soloGame, setGame] = useState<WorldGame | null>(null), [saved, setSaved] = useState<WorldGame | null>(null);
  const game = online?.game ?? soloGame, network = Boolean(online), role = online?.role;
  const viewer = online?.country ?? game?.player ?? country;
  const onlinePaused = Boolean(online && (!online.connected || online.room.paused || online.room.status !== "playing" ||
    !online.room.hostPresent || !online.room.guestPresent));
  const [hud, setHud] = useState<WorldHud | null>(null), [loaded, setLoaded] = useState(false);
  const [paused, setPaused] = useState(false), [speed, setSpeed] = useState(1), [multi, setMulti] = useState(false), [wide, setWide] = useState(false);
  const [sound, setSound] = useState(false), [mix, setMix] = useState<SoundMix>({ ...DEFAULT_SOUND_MIX });
  const [message, setMessage] = useState(""), [storageMessage, setStorageMessage] = useState(copy.loading);
  const arena = useRef<HTMLElement>(null), canvas = useRef<HTMLCanvasElement>(null), mini = useRef<HTMLCanvasElement>(null);
  const battle = useRef<ReturnType<typeof startWorldBattle> | null>(null), dialog = useRef<HTMLDivElement>(null);
  const audioSettings = useRef({ sound, mix });
  const networkRef = useRef(online);
  const leaving = useRef(false);
  useEffect(() => { networkRef.current = online; }, [online]);
  useEffect(() => {
    let cancelled = false, settingsUnavailable = false;
    try {
      const settings = readSettings(); setSound(settings.sound); setMix({ masterVolume: settings.masterVolume, ambienceVolume: settings.ambienceVolume, effectsVolume: settings.effectsVolume });
    } catch { settingsUnavailable = true; setStorageMessage(copy.noSave); }
    if (network) { setLoaded(true); if (!settingsUnavailable) setStorageMessage(""); return () => { cancelled = true; }; }
    void loadWorld().then(value => { if (!cancelled) { setSaved(value); setLoaded(true); setStorageMessage(settingsUnavailable ? copy.noSave : ""); } }, () => {
      if (!cancelled) { setLoaded(true); setStorageMessage(copy.noSave); }
    });
    return () => { cancelled = true; };
  }, [network]);
  useEffect(() => { audioSettings.current = { sound, mix }; battle.current?.setSound(sound); battle.current?.configureSound(mix); }, [sound, mix]);
  const persist = useCallback(async (state: WorldGame) => {
    if (network) return; // Online snapshots never replace the independent solo campaign.
    try {
      const authority = getWorldSimulationAuthority(state);
      if (authority?.save) await authority.save();
      else await saveWorld(state);
      setSaved(state); setStorageMessage(copy.saved);
    }
    catch { setStorageMessage(copy.noSave); }
  }, [network]);
  const requestOnline = useCallback(async (action: Exclude<WorldRoomAction, { action: "sync" }>) => {
    try { await networkRef.current?.onAction(action); }
    catch (error) { setMessage(error instanceof Error ? error.message : copy.onlineError); }
  }, []);
  useEffect(() => {
    if (!game || !canvas.current || !mini.current) return;
    const instance = startWorldBattle(game, canvas.current, mini.current, setHud, () => {
      setPaused(true);
      // A host's final state must reach the relay before any pause action can
      // reject that newer snapshot. Visibility heartbeats also freeze the room.
      if (network && !game.result && !document.hidden) void requestOnline({ action: "pause" });
    }, persist, setMessage, audioSettings.current.sound, audioSettings.current.mix,
    { country: viewer, simulate: role !== "guest", initiallyPaused: network,
      ...(role !== "guest" && typeof Worker !== "undefined" ? {
        worker: () => new Worker(new URL("./simulation.worker.ts", import.meta.url), { type: "module", name: "dot-front-world-simulation" }),
      } : {}),
      ...(network ? { command: command => networkRef.current?.onCommand(command) } : {}) });
    battle.current = instance;
    return () => { instance.dispose(); battle.current = null; };
  }, [game, persist, network, viewer, role, requestOnline]);
  useEffect(() => { if (!network) battle.current?.setSpeed(speed); }, [speed, network]);
  useEffect(() => {
    if (!online) return;
    const freeze = onlinePaused || document.hidden;
    battle.current?.setPaused(freeze); battle.current?.setSpeed(online.room.speed); battle.current?.refresh();
    setPaused(freeze); setSpeed(online.room.speed);
  }, [online, onlinePaused]);
  useEffect(() => { battle.current?.setMulti(multi); }, [multi]);
  useEffect(() => { if (paused || hud?.result) dialog.current?.focus(); }, [paused, hud?.result]);

  function launch(state: WorldGame) {
    if (sound) unlockAudio();
    setHud(null); setPaused(document.hidden); setSpeed(1); setMulti(false); setMessage(""); setGame(state); setDiplomacyOpen(false);
  }
  function command(value: WorldCommand) { battle.current?.command(value); }
  function showMap() {
    canvas.current?.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }
  function pause(value: boolean) {
    if (network) {
      if (value) { battle.current?.setPaused(true); setPaused(true); }
      void requestOnline({ action: value ? "pause" : "resume" }); return;
    }
    battle.current?.setPaused(value); setPaused(value || document.hidden);
  }
  function changeSound(value: boolean) {
    if (value) unlockAudio(); setSound(value);
    try { saveSettings({ ...readSettings(), sound: value, ...mix }); } catch { setStorageMessage(copy.noSave); }
  }
  function changeMix(value: SoundMix) {
    setMix(value);
    try { saveSettings({ ...readSettings(), sound, ...value }); } catch { setStorageMessage(copy.noSave); }
  }
  async function leave(returnToDotFront: boolean) {
    if (leaving.current) return;
    if (online) { battle.current?.setPaused(true); online.onLeave(); return; }
    leaving.current = true;
    try {
      if (game) {
        const current = battle.current;
        if (current) { current.setPaused(true); await current.save(); }
        else await persist(game);
      }
      if (returnToDotFront) onBack();
      else { setGame(null); setHud(null); setPaused(false); setWide(false); }
    } finally { leaving.current = false; }
  }
  async function fullscreen() {
    if (document.fullscreenElement) { try { await document.exitFullscreen(); return; } catch { /* Page expansion remains available. */ } }
    else if (arena.current?.requestFullscreen) { try { await arena.current.requestFullscreen(); return; } catch { /* Unsupported tablet/browser. */ } }
    setWide(value => !value);
  }

  if (!game) {
    const selected = countryById.get(country)!;
    const capital = cities.find(city => city.id === selected.capital);
    return <section className={styles.shell} aria-labelledby="world-title">
      <button className={styles.back} onClick={onBack}>{copy.back}</button>
      <p className={styles.eyebrow}>{copy.eyebrow}</p><h1 id="world-title">{copy.title}</h1><p className={styles.intro}>{copy.description}</p>
      <div className={styles.navigation}><strong>{copy.soloMode}</strong><Link href="/games/dot-front/world/online">{copy.onlineMode} →</Link></div>
      <div className={styles.setup}>
        <aside className={styles.countrySetup} aria-label={copy.choose}>
          <h2>{copy.choose}</h2>
          <CountryPicker value={country} onChange={setCountry} />
          <div className={styles.countryIdentity} role="status" aria-label={copy.chosenCountry}><span className={styles.flag} aria-hidden="true">{selected.flag}</span><div><span>{copy.chosenCountry}</span><strong>{selected.name}</strong><span>{capital?.name}</span></div></div>
          <WorldOptionsControls value={campaignOptions} onChange={setCampaignOptions} />
          <button className={styles.primary} onClick={() => launch(createWorldGame(country, undefined, undefined, campaignOptions))}>{selected.name} · {copy.start}</button>
          {saved && <div className={styles.savedCampaign}><p>{copy.savedCountry}: <strong>{nameOf(saved.player)}</strong></p><button onClick={() => { setCountry(saved.player); launch(saved); }}>{copy.continue} · {nameOf(saved.player)}</button></div>}
          <p>{copy.opening}</p><p>{copy.calendar}</p>
          <p className={styles.muted} role="status">{loaded ? storageMessage : copy.loading}</p>
        </aside>
        <div className={styles.setupMap}><CountryPreview country={country} onSelect={setCountry} /><p className={styles.muted}>{copy.peaceIntro}</p><p className={styles.muted}>{copy.aiIntro}</p></div>
      </div>
      <p className={styles.muted}>{copy.history} <a href="/dot-front/WORLD-MAP-SOURCES.md" target="_blank" rel="noreferrer">{copy.sources}</a></p>
      <details className={styles.help}><summary>{copy.help}</summary><p>{copy.controls}</p><p>{copy.navalHelp}</p><p>{copy.manpowerRules}</p><p>{copy.drawHelp}</p><p>{copy.groupHelp}</p><p>{copy.orderHelp}</p><p>{copy.diplomacyHelp}</p><p>{copy.roleHelp}</p>{Object.entries(copy.unitRoles).map(([kind, text]) => <p key={kind}>{text}</p>)}<p>{copy.supportRules}</p><p>{copy.capitulationRules}</p></details>
    </section>;
  }

  const live: WorldHud = hud ?? { ...summaryWorld(game, new Set(), viewer), selectedCountry: viewer, selectedCity: null, drawing: false,
    drawMode: null, layer: "political", selectedGroupId: null, selectedMorale: 0, selectedExperience: 0, selectedEntrenchment: 0,
    selectedEntrenching: false, selectedGroundCount: 0, groupPausedCount: 0, groupCreationBlocked: false, selectedKinds: { light: 0, heavy: 0, artillery: 0, aircraft: 0 } };
  const targetId = live.selectedCountry ?? viewer;
  const canCommand = !paused && !onlinePaused && !live.result, hasSelected = live.selectedCount > 0;
  const selectedCity = game.cities.find(city => city.id === live.selectedCity);
  const ownGroups = (game.groups ?? []).filter(group => group.country === viewer);
  const ownReport = game.countries[viewer];
  const visibleEvents = worldVisibleEvents(game, viewer);
  return <section className={styles.shell} aria-labelledby="world-title">
    <div className={styles.navigation}><button className={styles.back} onClick={() => leave(true)}>{online ? copy.onlineLeave : copy.back}</button>{!online && <button onClick={() => leave(false)}>{copy.newCampaign}</button>}</div>
    {online && <p role="status">{copy.onlineMode} · {copy.onlineRoom} {online.room.code} · {online.room.status === "finished" || live.result ? copy.onlineFinished : online.connected ? copy.onlineConnected : online.connectionMessage || copy.onlineReconnecting}</p>}
    <div className={styles.titleRow}><div><p className={styles.eyebrow}>{copy.eyebrow}</p><h1 id="world-title">{flagOf(viewer)} {nameOf(viewer)}</h1></div><p>{copy.calendar}</p></div>
    <section ref={arena} className={`${styles.arena}${wide ? ` ${styles.wide}` : ""}`} aria-label={copy.title}>
      <header className={styles.hud}>
        <div className={styles.forces} role="group" aria-label={copy.forces}>
          <strong className={styles.hudCountry}><span aria-hidden="true">{flagOf(viewer)}</span> {nameOf(viewer)}</strong>
          <span>{copy.cities}: <b>{live.cityCount}</b></span><span>{copy.armies}: <b>{live.armyCount}/{live.production.countryLimit}</b></span><span>{copy.connectedArmies}: <b>{live.connectedArmies}/{live.armyCount}</b></span>
        </div>
        <div className={styles.date}><strong aria-label={copy.date}>{String(live.date)}</strong><span>{copy.nextMonth}: {countdown(live.monthIn)}</span></div>
        <table className={styles.scoreboard} aria-label={`${copy.total} / ${copy.dead}`}><thead><tr><th>{copy.total}</th><th>{copy.dead}</th></tr></thead><tbody><tr><td>{number.format(live.soldiers)}</td><td>{number.format(live.fallen)}</td></tr></tbody></table>
        <div className={styles.hudControls} role="group" aria-label={copy.battleControls}>
        <button disabled={!canCommand} onClick={() => pause(true)}>{copy.pause}</button>
        <label>{copy.speed}<select aria-label={copy.speed} value={speed} disabled={Boolean(online && (role !== "host" || !online.connected))} title={role === "guest" ? copy.speedHostOnly : undefined} onChange={event => {
          const value = Number(event.target.value) as .5 | 1 | 2 | 3;
          if (online) void requestOnline({ action: "speed", speed: value }); else setSpeed(value);
        }}>{[.5, 1, 2, 3].map(value => <option value={value} key={value}>{value}×</option>)}</select></label>
          <button aria-expanded={diplomacyOpen} aria-controls="world-diplomacy" onClick={() => setDiplomacyOpen(value => !value)}>{copy.diplomacyToggle}</button>
        </div>
      </header>
      {live.drawing && <div className={styles.planHint} role="status"><p>{live.drawMode === "defend" ? copy.defendDrawing : live.drawMode === "advance" ? copy.advanceDrawing : copy.drawing}</p><button onClick={() => battle.current?.draw(false)}>{copy.cancelDrawing}</button></div>}
      <div className={`${styles.board}${diplomacyOpen ? "" : ` ${styles.boardExpanded}`}`}>
        <div className={styles.stage}>
          <canvas ref={canvas} className={styles.canvas} tabIndex={0} aria-label={copy.mapLabel} />
          <canvas ref={mini} width={180} height={110} className={styles.minimap} aria-label={copy.minimap}
            onPointerDown={event => { const bounds = event.currentTarget.getBoundingClientRect(); battle.current?.pan({ x: (event.clientX - bounds.left) / bounds.width, y: (event.clientY - bounds.top) / bounds.height }); }} />
          <div className={styles.zoomTools}>
            <button aria-label={copy.zoomIn} onClick={() => battle.current?.zoom(1.5)}>+</button><button aria-label={copy.zoomOut} onClick={() => battle.current?.zoom(1 / 1.5)}>−</button>
            <button onClick={() => battle.current?.world()}>{copy.worldView}</button>
          </div>
          {(paused || live.result) && <div className={styles.shade}><div ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="world-dialog" className={styles.dialog}
            onKeyDown={event => {
              if (event.key === "Escape" && !live.result) { event.preventDefault(); event.stopPropagation(); if (role !== "guest") pause(false); }
              if (event.key === "Tab") {
                const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), summary, input:not(:disabled), select:not(:disabled), [tabindex="0"]'));
                if (event.shiftKey && (document.activeElement === buttons[0] || document.activeElement === event.currentTarget)) { event.preventDefault(); buttons.at(-1)?.focus(); }
                else if (!event.shiftKey && document.activeElement === buttons.at(-1)) { event.preventDefault(); buttons[0]?.focus(); }
              }
            }}>
            <h2 id="world-dialog">{live.result ? live.result === "draw" ? copy.drawResult : copy[live.result] : copy.paused}</h2>
            {live.result ? <div className={styles.resultStats}>
              <p>{copy.duration}: {Math.floor(game.elapsed / 60)}:{String(Math.floor(game.elapsed % 60)).padStart(2, "0")}</p>
              <p>{copy.cities}: {live.cityCount} · {copy.total}: {number.format(live.soldiers)} · {copy.dead}: {number.format(live.fallen)}</p>
              <p>{copy.capturedCities}: {ownReport.capturedCities ?? 0} · {copy.lostCities}: {ownReport.lostCities ?? 0} · {copy.successfulPockets}: {ownReport.successfulPockets ?? 0}</p>
              {visibleEvents.length > 0 && <details><summary>{copy.resultHistory}</summary><ol>{visibleEvents.slice(0, 5).map(event => <li key={event.id}>{event.text}</li>)}</ol></details>}
            </div>
              : online && role === "guest" ? <p>{copy.onlineWaitHost}</p>
                : <button className={styles.primary} disabled={Boolean(online && (!online.connected || !online.room.guestPresent || !online.room.hostPresent))} onClick={() => { if (sound) unlockAudio(); pause(false); }}>{copy.resume}</button>}
            <button onClick={() => leave(false)}>{online ? copy.onlineLeave : copy.menu}</button>
          </div></div>}
        </div>
        {diplomacyOpen && <DiplomacyPanel game={game} viewer={viewer} targetId={targetId} selectedCity={selectedCity}
          canCommand={canCommand} hasSelected={hasSelected} command={command} onChoose={id => battle.current?.chooseCountry(id)}
          onFocus={id => battle.current?.focusCountry(id)} onSend={() => battle.current?.sendToCity()} />}
      </div>
      <div className={styles.inspector} aria-label={copy.selected}>
        <span>{copy.selected}: <b>{live.selectedCount}</b></span><span>{copy.selectedStrength}: <b>{number.format(live.selectedSoldiers)}</b></span>
        {hasSelected && <details className={styles.selectionDetails}><summary>{copy.selectionDetails}</summary><div><span>{copy.morale}: <b>{Math.round(live.selectedMorale)}%</b></span><span>{copy.experience}: <b>{Math.round(live.selectedExperience)}/100</b></span><span>{copy.entrenchment}: <b>{Math.round(live.selectedEntrenchment)}%</b></span></div></details>}
        {hasSelected && <span>{copy.light} {live.selectedKinds.light} · {copy.heavy} {live.selectedKinds.heavy} · {copy.artillery} {live.selectedKinds.artillery} · {copy.aircraft} {live.selectedKinds.aircraft}</span>}
      </div>
      <div className={styles.commandBar}>
        <button disabled={!canCommand} onClick={() => battle.current?.selectAll()}>{copy.selectAll}</button>
        <button disabled={!canCommand || !hasSelected} onClick={() => battle.current?.deselect()}>{copy.clear}</button>
        <button disabled={!canCommand || !hasSelected} aria-pressed={live.drawMode === "plan"} onClick={() => { battle.current?.draw(live.drawMode !== "plan"); if (live.drawMode !== "plan") showMap(); }}>{copy.draw}</button>
        <button disabled={!canCommand || !hasSelected} onClick={() => battle.current?.stance("attack")}>{copy.attack}</button>
        <button disabled={!canCommand || !hasSelected} onClick={() => battle.current?.stance("defend")}>{copy.defend}</button>
        <button disabled={!canCommand || !hasSelected} onClick={() => battle.current?.stance("hold")}>{copy.hold}</button>
        <button disabled={!canCommand || !live.selectedGroundCount} aria-pressed={live.selectedEntrenching} onClick={() => { const ids = new Set(battle.current?.selectedIds() ?? []); command({ kind: "entrench", ids: game.units.filter(unit => ids.has(unit.id) && unit.kind !== "aircraft" && !isWorldEmbarked(unit)).map(unit => unit.id), enabled: !live.selectedEntrenching }); }}>{live.selectedEntrenching ? copy.stopEntrench : copy.entrench}</button>
        <button disabled={!canCommand} aria-pressed={multi} onClick={() => { setMulti(value => !value); if (!multi) showMap(); }}>{copy.multi}</button>
      </div>
      <p className={styles.muted}>{copy.navalHint}</p>
      {message && <p className={styles.message} role="status">{message}</p>}
      <GroupControls units={game.units} groups={ownGroups} selectedGroupId={live.selectedGroupId} selectedCount={live.selectedCount}
        canCommand={canCommand} creationBlocked={live.groupCreationBlocked} selectedIds={() => battle.current?.selectedIds() ?? []} command={command}
        onSelect={id => battle.current?.selectGroup(id)} onDraw={order => { battle.current?.drawGroupLine(order); showMap(); }} />
      <div className={styles.toolbar}>
        <label>{copy.mapLayer}<select value={live.layer} onChange={event => battle.current?.setLayer(event.target.value as WorldMapLayer)}>{(["political", "military", "supply", "terrain"] as const).map(layer => <option value={layer} key={layer}>{copy.layers[layer]}</option>)}</select></label>
        {!online && <button onClick={() => { setStorageMessage(copy.saving); void battle.current?.save(); }}>{copy.save}</button>}
        <AudioControls compact sound={sound} mix={mix} onSoundChange={changeSound} onMixChange={changeMix} />
        <button onClick={() => void fullscreen()}>{wide ? copy.exitFull : copy.full}</button>
      </div>
      <div className={styles.support} aria-label={copy.support}><strong>{copy.support}</strong><span>{copy.artillery}: <b>{live.artillery}</b> · {copy.next}: {countdown(live.artilleryIn)}</span><span>{copy.aircraft}: <b>{live.aircraft}</b> · {copy.next}: {countdown(live.aircraftIn)}</span></div>
      <ProductionStatus value={live.production} />
    </section>
    <div className={styles.bottomRow}><p className={styles.muted} role="status">{online ? copy.onlinePersistence : storageMessage || copy.autoSave}</p><p className={styles.muted}>{copy.history} <a href="/dot-front/WORLD-MAP-SOURCES.md" target="_blank" rel="noreferrer">{copy.sources}</a></p></div>
    <details className={styles.help}><summary>{copy.events}</summary>{visibleEvents.length ? <ol>{visibleEvents.slice(0, 10).map(event => <li key={event.id}>{event.text}</li>)}</ol> : <p>{copy.noEvents}</p>}</details>
    <details className={styles.help}><summary>{copy.help}</summary><p>{copy.controls}</p><p>{copy.navalHelp}</p><p>{copy.manpowerRules}</p><p>{copy.drawHelp}</p><p>{copy.groupHelp}</p><p>{copy.orderHelp}</p><p>{copy.conditionHelp}</p><p>{copy.roleHelp}</p>{Object.entries(copy.unitRoles).map(([kind, text]) => <p key={kind}>{text}</p>)}<p>{copy.diplomacyHelp}</p><p>{copy.peaceIntro}</p><p>{copy.supportRules}</p><p>{copy.capitulationRules}</p><p>{copy.aiIntro}</p></details>
  </section>;
}
