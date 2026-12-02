"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AudioControls } from "../audio-controls";
import { unlockAudio } from "../audio";
import { DEFAULT_SOUND_MIX } from "../audio-types";
import { CITY_PRODUCTION } from "../config";
import type { SoundMix } from "../audio-types";
import { readSettings, saveSettings } from "../storage";
import { countries, cities } from "./geography";
import { countryAlive, createWorldGame, summaryWorld, warBetween, worldProductionSummary, worldRecruitmentPoint } from "./engine";
import { loadWorld, saveWorld } from "./storage";
import type { WorldGame } from "./types";
import { startWorldBattle, startWorldPreview } from "./battle";
import type { WorldHud } from "./battle";
import type { WorldOnlineBinding } from "./online-bridge";
import type { WorldRoomAction } from "./online-types";
import { worldCopy as copy } from "./copy";
import { CountryPicker } from "./country-picker";
import styles from "./world.module.css";

const number = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 });
const countryById = new Map(countries.map(country => [country.id, country]));
const nameOf = (id: string) => countryById.get(id)?.name ?? id;
const flagOf = (id: string) => countryById.get(id)?.flag ?? "";
const countdown = (seconds: number) => seconds > 0 ? `${Math.ceil(seconds)} ${copy.seconds}` : copy.readySupport;

function ProductionStatus({ value }: { value: ReturnType<typeof worldProductionSummary> }) {
  return <div aria-label={copy.production}>
    <p><strong>{copy.production}</strong> · {copy.readyCities}: {value.readyCities} · {copy.worldArmies}: {value.worldUsed}/{value.worldLimit}</p>
    <p role="status">{copy.productionReasons[value.reason as keyof typeof copy.productionReasons]}{value.reason === "supply" && <> {copy.nextRecruit}: {value.nextKind && copy[value.nextKind]} · {copy.requiredSupply}: {value.neededSupply} ({Math.max(0, value.capacity - value.used)}).</>}</p>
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
    try { await saveWorld(state); setSaved(state); setStorageMessage(copy.saved); }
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
    setHud(null); setPaused(document.hidden); setSpeed(1); setMulti(false); setMessage(""); setGame(state);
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
  function leave(returnToDotFront: boolean) {
    if (online) { battle.current?.setPaused(true); online.onLeave(); return; }
    if (game) { battle.current?.setPaused(true); void persist(game); }
    if (returnToDotFront) onBack();
    else { setGame(null); setHud(null); setPaused(false); setWide(false); }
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
          <button className={styles.primary} onClick={() => launch(createWorldGame(country))}>{selected.name} · {copy.start}</button>
          {saved && <div className={styles.savedCampaign}><p>{copy.savedCountry}: <strong>{nameOf(saved.player)}</strong></p><button onClick={() => { setCountry(saved.player); launch(saved); }}>{copy.continue} · {nameOf(saved.player)}</button></div>}
          <p>{copy.opening}</p><p>{copy.calendar}</p>
          <p className={styles.muted} role="status">{loaded ? storageMessage : copy.loading}</p>
        </aside>
        <div className={styles.setupMap}><CountryPreview country={country} onSelect={setCountry} /><p className={styles.muted}>{copy.peaceIntro}</p><p className={styles.muted}>{copy.aiIntro}</p></div>
      </div>
      <p className={styles.muted}>{copy.history} <a href="/dot-front/WORLD-MAP-SOURCES.md" target="_blank" rel="noreferrer">{copy.sources}</a></p>
      <details className={styles.help}><summary>{copy.help}</summary><p>{copy.controls}</p><p>{copy.manpowerRules}</p><p>{copy.drawHelp}</p><p>{copy.supportRules}</p><p>{copy.capitulationRules}</p></details>
    </section>;
  }

  const live: WorldHud = hud ?? { ...summaryWorld(game, new Set(), viewer), selectedCountry: viewer, selectedCity: null, drawing: false,
    selectedKinds: { light: 0, heavy: 0, artillery: 0, aircraft: 0 } };
  const targetId = live.selectedCountry ?? viewer, target = countryById.get(targetId)!;
  const justification = game.justifications.find(item => item.from === viewer && item.to === targetId);
  const atWar = targetId !== viewer && warBetween(game, viewer, targetId);
  const targetFallen = !countryAlive(game, targetId);
  const remaining = justification ? Math.max(0, justification.readyAt - game.elapsed) : 0;
  const own = targetId === viewer, canCommand = !paused && !onlinePaused && !live.result, hasSelected = live.selectedCount > 0;
  const selectedCity = game.cities.find(city => city.id === live.selectedCity);
  return <section className={styles.shell} aria-labelledby="world-title">
    <div className={styles.navigation}><button className={styles.back} onClick={() => leave(true)}>{online ? copy.onlineLeave : copy.back}</button>{!online && <button onClick={() => leave(false)}>{copy.newCampaign}</button>}</div>
    {online && <p role="status">{copy.onlineMode} · {copy.onlineRoom} {online.room.code} · {online.connected ? copy.onlineConnected : online.connectionMessage || copy.onlineReconnecting}</p>}
    <div className={styles.titleRow}><div><p className={styles.eyebrow}>{copy.eyebrow}</p><h1 id="world-title">{flagOf(viewer)} {nameOf(viewer)}</h1></div><p>{copy.calendar}</p></div>
    <section ref={arena} className={`${styles.arena}${wide ? ` ${styles.wide}` : ""}`} aria-label={copy.title}>
      <header className={styles.hud}>
        <div className={styles.forces} role="group" aria-label={copy.forces}>
          <span>{copy.cities}: <b>{live.cityCount}</b></span><span>{copy.armies}: <b>{live.armyCount}</b></span><span>{copy.supply}: <b>{live.used}/{live.capacity}</b></span>
        </div>
        <div className={styles.date}><strong aria-label={copy.date}>{String(live.date)}</strong><span>{copy.nextMonth}: {countdown(live.monthIn)}</span></div>
        <table className={styles.scoreboard} aria-label={`${copy.total} / ${copy.dead}`}><thead><tr><th>{copy.total}</th><th>{copy.dead}</th></tr></thead><tbody><tr><td>{number.format(live.soldiers)}</td><td>{number.format(live.fallen)}</td></tr></tbody></table>
      </header>
      <div className={styles.commandBar}>
        <button disabled={!canCommand} onClick={() => battle.current?.selectAll()}>{copy.selectAll}</button>
        <button disabled={!canCommand || !hasSelected} onClick={() => battle.current?.deselect()}>{copy.clear}</button>
        <button disabled={!canCommand || !hasSelected} aria-pressed={live.drawing} onClick={() => battle.current?.draw(!live.drawing)}>{copy.draw}</button>
        <button disabled={!canCommand || !hasSelected} onClick={() => battle.current?.stance("attack")}>{copy.attack}</button>
        <button disabled={!canCommand || !hasSelected} onClick={() => battle.current?.stance("defend")}>{copy.defend}</button>
        <button disabled={!canCommand || !hasSelected} onClick={() => battle.current?.stance("hold")}>{copy.hold}</button>
        <button disabled={!canCommand} aria-pressed={multi} onClick={() => setMulti(value => !value)}>{copy.multi}</button>
      </div>
      {live.drawing && <p className={styles.planHint} role="status">{copy.drawing}</p>}
      <div className={styles.board}>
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
                const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"));
                if (event.shiftKey && (document.activeElement === buttons[0] || document.activeElement === event.currentTarget)) { event.preventDefault(); buttons.at(-1)?.focus(); }
                else if (!event.shiftKey && document.activeElement === buttons.at(-1)) { event.preventDefault(); buttons[0]?.focus(); }
              }
            }}>
            <h2 id="world-dialog">{live.result ? live.result === "draw" ? copy.drawResult : copy[live.result] : copy.paused}</h2>
            {live.result ? <p>{copy.cities}: {live.cityCount} · {copy.total}: {number.format(live.soldiers)} · {copy.dead}: {number.format(live.fallen)}</p>
              : online && role === "guest" ? <p>{copy.onlineWaitHost}</p>
                : <button className={styles.primary} disabled={Boolean(online && (!online.connected || !online.room.guestPresent || !online.room.hostPresent))} onClick={() => { if (sound) unlockAudio(); pause(false); }}>{copy.resume}</button>}
            <button onClick={() => leave(false)}>{online ? copy.onlineLeave : copy.menu}</button>
          </div></div>}
        </div>
        <aside className={styles.diplomacy} aria-label={copy.diplomacy}>
          <h2>{copy.diplomacy}</h2>
          <label>{copy.diplomacyCountry}<select value={targetId} onChange={event => battle.current?.chooseCountry(event.target.value)}>{countries.map(item => <option key={item.id} value={item.id}>{item.flag} {item.name}</option>)}</select></label>
          <div className={styles.countryIdentity}><span className={styles.flag} aria-hidden="true">{target.flag}</span><div><strong>{target.name}</strong><span className={atWar ? styles.war : undefined}>{targetFallen ? copy.fallenCountry : own ? copy.ownCountry : atWar ? copy.atWar : copy.peace}</span></div></div>
          <button onClick={() => battle.current?.focusCountry(targetId)}>{copy.focus}</button>
          {target.subjectOf && <p>{copy.subject}: {nameOf(target.subjectOf)}</p>}
          {!own && !atWar && !targetFallen && <div className={styles.warActions}>
            {!justification ? <button disabled={!canCommand} onClick={() => battle.current?.justify(targetId)}>{copy.justify}</button>
              : remaining > 0 ? <><p role="status">{copy.justifying}: {countdown(remaining)}</p><progress aria-label={copy.justifying} max={30} value={30 - remaining} /></>
                : <><p>{copy.ready}</p><button className={styles.danger} disabled={!canCommand} onClick={() => battle.current?.declare(targetId)}>{copy.declare}</button></>}
          </div>}
          {selectedCity && <div className={styles.cityInfo}><strong>{selectedCity.name}</strong><span>{copy.ownedBy}: {nameOf(selectedCity.owner)}</span><span>{copy.production}: {countdown(CITY_PRODUCTION - selectedCity.production)}</span>{!worldRecruitmentPoint(game, selectedCity.owner, selectedCity) && <p>{copy.cityGroundLost}</p>}<button disabled={!canCommand || !hasSelected} onClick={() => battle.current?.sendToCity()}>{copy.sendHere}</button></div>}
          {!own && <ProductionStatus value={worldProductionSummary(game, targetId)} />}
          <h3>{copy.wars}</h3>{live.wars.length ? <ul className={styles.warList}>{live.wars.map(id => <li key={id}><button onClick={() => battle.current?.focusCountry(id)}>{flagOf(id)} {nameOf(id)}</button></li>)}</ul> : <p>{copy.noWars}</p>}
        </aside>
      </div>
      <div className={styles.toolbar}>
        <button disabled={!canCommand} onClick={() => pause(true)}>{copy.pause}</button>
        <label>{copy.speed}<select aria-label={copy.speed} value={speed} disabled={Boolean(online && (role !== "host" || !online.connected))} onChange={event => {
          const value = Number(event.target.value) as .5 | 1 | 2 | 3;
          if (online) void requestOnline({ action: "speed", speed: value }); else setSpeed(value);
        }}>{[.5, 1, 2, 3].map(value => <option value={value} key={value}>{value}×</option>)}</select></label>
        {!online && <button onClick={() => { setStorageMessage(copy.saving); void battle.current?.save(); }}>{copy.save}</button>}
        <AudioControls compact sound={sound} mix={mix} onSoundChange={changeSound} onMixChange={changeMix} />
        <button onClick={() => void fullscreen()}>{wide ? copy.exitFull : copy.full}</button>
      </div>
      <div className={styles.inspector} aria-label={copy.selected}>
        <span>{copy.selected}: <b>{live.selectedCount}</b></span><span>{copy.selectedStrength}: <b>{number.format(live.selectedSoldiers)}</b></span>
        <span>{copy.light} {live.selectedKinds.light} · {copy.heavy} {live.selectedKinds.heavy} · {copy.artillery} {live.selectedKinds.artillery} · {copy.aircraft} {live.selectedKinds.aircraft}</span>
      </div>
      <div className={styles.support} aria-label={copy.support}><strong>{copy.support}</strong><span>{copy.artillery}: <b>{live.artillery}</b> · {copy.next}: {countdown(live.artilleryIn)}</span><span>{copy.aircraft}: <b>{live.aircraft}</b> · {copy.next}: {countdown(live.aircraftIn)}</span></div>
      <ProductionStatus value={live.production} />
      {message && <p className={styles.message} role="status">{message}</p>}
    </section>
    <div className={styles.bottomRow}><p className={styles.muted} role="status">{online ? copy.onlinePersistence : storageMessage || copy.autoSave}</p><p className={styles.muted}>{copy.history} <a href="/dot-front/WORLD-MAP-SOURCES.md" target="_blank" rel="noreferrer">{copy.sources}</a></p></div>
    <details className={styles.help}><summary>{copy.events}</summary>{game.events.length ? <ol>{game.events.slice(0, 10).map(event => <li key={event.id}>{event.text}</li>)}</ol> : <p>{copy.noEvents}</p>}</details>
    <details className={styles.help}><summary>{copy.help}</summary><p>{copy.controls}</p><p>{copy.manpowerRules}</p><p>{copy.drawHelp}</p><p>{copy.peaceIntro}</p><p>{copy.supportRules}</p><p>{copy.capitulationRules}</p><p>{copy.aiIntro}</p></details>
  </section>;
}
