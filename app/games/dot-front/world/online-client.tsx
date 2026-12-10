"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import WorldClient from "./client";
import { CountryPicker } from "./country-picker";
import { countries } from "./geography";
import { clearRoomSession, connectRoom, createRoom, joinRoom, restoreRoomSession } from "./online-session";
import { replaceWorldSnapshot } from "./online-protocol";
import { createWorldOnlineDecoder } from "./online-decoder";
import type { ControlAction, OnlineController } from "./online-session";
import type { WorldCommand } from "./commands";
import type { WorldGame, WorldOptions } from "./types";
import { WorldOptionsControls } from "./strategy-panels";
import type { WorldRoomSession, WorldRoomView } from "./online-types";
import type { WorldOnlineBinding } from "./online-bridge";
import { worldOnlineCopy as copy } from "./online-copy";
import styles from "./world.module.css";

type Connection = "connected" | "reconnecting" | "closed";
const countryById = new Map(countries.map(country => [country.id, country]));
const countryName = (id: string) => countryById.get(id)?.name ?? id;
const countryFlag = (id: string) => countryById.get(id)?.flag ?? "";
const errorMessage = (error: unknown) => error instanceof Error ? error.message : copy.error;

export default function WorldOnlineClient({ onBack }: { onBack: () => void }) {
  const [country, setCountry] = useState("germany"), [code, setCode] = useState("");
  const [options, setOptions] = useState<WorldOptions>({ difficulty: "normal", fog: false });
  const [session, setSession] = useState<WorldRoomSession | null>(null);
  const [room, setRoom] = useState<WorldRoomView | null>(null), [game, setGame] = useState<WorldGame | null>(null);
  const [connection, setConnection] = useState<Connection>("reconnecting"), [connectionMessage, setConnectionMessage] = useState("");
  const [restoring, setRestoring] = useState(true), [pending, setPending] = useState<"create" | "join" | null>(null);
  const [busy, setBusy] = useState(false), [freezing, setFreezing] = useState(false), [leaving, setLeaving] = useState(false);
  const [invalidSnapshot, setInvalidSnapshot] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState("");
  const controller = useRef<OnlineController | null>(null), stableGame = useRef<WorldGame | null>(null);
  const gameId = useRef<string | null>(null), currentRoom = useRef<WorldRoomView | null>(null);
  const codeField = useRef<HTMLInputElement>(null), accessAbort = useRef<AbortController | null>(null);
  const mounted = useRef(false), entering = useRef(false), leavingRoom = useRef(false), invalid = useRef(false);
  const actionCount = useRef(0), freezeCount = useRef(0);

  useEffect(() => {
    mounted.current = true;
    const remembered = restoreRoomSession();
    if (remembered) setSession(remembered);
    setRestoring(false);
    return () => { mounted.current = false; accessAbort.current?.abort(); };
  }, []);

  const control = useCallback(async (action: ControlAction) => {
    const active = controller.current;
    if (!active || leavingRoom.current || invalid.current) {
      const failure = new Error(copy.closed); if (mounted.current) setError(failure.message); throw failure;
    }
    const freeze = action.action === "pause" || action.action === "resign";
    actionCount.current++;
    if (freeze) freezeCount.current++;
    setError(""); setBusy(true); setFreezing(freezeCount.current > 0);
    try { await active.action(action); }
    catch (failure) { if (mounted.current) setError(errorMessage(failure)); throw failure; }
    finally {
      actionCount.current--;
      if (freeze) freezeCount.current--;
      if (mounted.current) { setBusy(actionCount.current > 0); setFreezing(freezeCount.current > 0); }
    }
  }, []);
  const command = useCallback((value: WorldCommand) => {
    if (!leavingRoom.current && !invalid.current) controller.current?.command(value);
  }, []);

  useEffect(() => {
    if (!session) return;
    let disposed = false;
    setConnection("reconnecting");
    const decoder = createWorldOnlineDecoder(typeof Worker === "undefined" ? undefined :
      () => new Worker(new URL("./online-decode.worker.ts", import.meta.url), { type: "module", name: "dot-front-world-decode" }), { fullSnapshots: session.role === "host" });
    const online = connectRoom(session, {
      view(next) {
        if (disposed) return;
        currentRoom.current = next; setRoom(next); setCountry(next.country);
      },
      status(value, detail) {
        if (disposed) return;
        setConnection(value); setConnectionMessage(detail ?? "");
        if (value === "closed" && currentRoom.current?.status !== "finished" && !stableGame.current?.result) {
          clearRoomSession(); setError(detail || copy.closed);
          currentRoom.current = null; stableGame.current = null; gameId.current = null;
          setSession(null); setRoom(null); setGame(null);
        }
      },
      replaceSnapshot(snapshot) {
        if (disposed) return;
        if (gameId.current && gameId.current !== snapshot.id) {
          invalid.current = true; setInvalidSnapshot(true); setError(copy.snapshotError); return;
        }
        if (!stableGame.current) {
          stableGame.current = snapshot; gameId.current = snapshot.id;
          online.attach(snapshot); setGame(snapshot);
        } else if (stableGame.current !== snapshot) {
          replaceWorldSnapshot(stableGame.current, snapshot);
        }
      },
    }, undefined, decoder);
    controller.current = online;
    if (stableGame.current) online.attach(stableGame.current);
    return () => { disposed = true; online.dispose(); if (controller.current === online) controller.current = null; };
  }, [session]);

  async function enter(kind: "create" | "join") {
    if (entering.current || session || restoring) return;
    if (kind === "join" && !/^[1-9][0-9]{5}$/.test(code)) { setError(copy.invalidCode); return; }
    entering.current = true; invalid.current = false; setInvalidSnapshot(false);
    setError(""); setNotice(""); setPending(kind);
    const abort = new AbortController(); accessAbort.current = abort;
    try {
      const access = kind === "create" ? await createRoom(country, abort.signal, undefined, options) : await joinRoom(code, country, abort.signal);
      if (!mounted.current || abort.signal.aborted) return;
      currentRoom.current = access.room; setRoom(access.room); setSession(access.session);
    } catch (failure) { if (mounted.current && !abort.signal.aborted) setError(errorMessage(failure)); }
    finally {
      entering.current = false;
      if (accessAbort.current === abort) accessAbort.current = null;
      if (mounted.current) setPending(null);
    }
  }

  const leave = useCallback(async () => {
    if (leavingRoom.current) return;
    leavingRoom.current = true; setLeaving(true); accessAbort.current?.abort();
    const online = controller.current;
    if (online) {
      let timeout: ReturnType<typeof setTimeout> | undefined;
      // Explicit departure is a forfeit. Returning to the lobby remains possible offline.
      await Promise.race([online.action({ action: "leave" }).catch(() => {}),
        new Promise<void>(resolve => { timeout = setTimeout(resolve, 1500); })]);
      if (timeout !== undefined) clearTimeout(timeout);
      online.dispose();
      if (controller.current === online) controller.current = null;
    }
    clearRoomSession(); stableGame.current = null; gameId.current = null; currentRoom.current = null;
    invalid.current = false; leavingRoom.current = false;
    if (mounted.current) {
      setSession(null); setRoom(null); setGame(null); setLeaving(false); setInvalidSnapshot(false);
      setError(""); setNotice(copy.left); setConnection("reconnecting"); setConnectionMessage("");
    }
  }, []);
  const leaveGame = useCallback(() => { void leave(); }, [leave]);

  async function copyCode() {
    if (!session) return;
    try {
      if (!navigator.clipboard?.writeText) throw new Error(copy.copyFallback);
      await navigator.clipboard.writeText(session.code); setNotice(copy.copied);
    } catch { codeField.current?.focus(); codeField.current?.select(); setNotice(copy.copyFallback); }
  }

  const connected = connection === "connected" && !leaving && !invalidSnapshot;
  const binding = useMemo<WorldOnlineBinding | undefined>(() => game && session && room ? {
    game, country: room.country, role: session.role, room: freezing ? { ...room, paused: true } : room,
    connected, connectionMessage, onCommand: command, onAction: control, onLeave: leaveGame,
  } : undefined, [game, session, room, freezing, connected, connectionMessage, command, control, leaveGame]);

  if (binding) return <>
    {error && <p className={styles.onlineFeedback} role="alert">{error}</p>}
    <WorldClient online={binding} onBack={onBack} />
  </>;

  const bothPresent = Boolean(room?.hostPresent && room.guestPresent);
  const locked = Boolean(pending) || restoring || busy || leaving;
  const unavailable = room ? new Set([session?.role === "host" ? room.guestCountry : room.hostCountry].filter((id): id is string => Boolean(id))) : undefined;
  const connectionLabel = connected ? copy.connected : connection === "closed" ? copy.closed : copy.reconnecting;
  return <section className={styles.shell} aria-labelledby="world-online-title">
    <button className={styles.back} disabled={leaving} onClick={() => { void leave().then(onBack); }}>{copy.back}</button>
    <p className={styles.eyebrow}>{copy.eyebrow}</p><h1 id="world-online-title">{copy.title}</h1>
    <p className={styles.intro}>{copy.description}</p>
    {restoring ? <p role="status">{copy.restoring}</p> : <div className={styles.onlineLobby}>
      <aside className={styles.countrySetup} aria-label={copy.choose}>
        <h2>{session ? copy.changeCountry : copy.choose}</h2>
        <div className={styles.countryIdentity} role="status"><span className={styles.flag} aria-hidden="true">{countryFlag(country)}</span><div><span>{copy.you}</span><strong>{countryName(country)}</strong></div></div>
        <CountryPicker value={country} disabled={locked || Boolean(session && (!connected || room?.status !== "waiting"))}
          unavailable={unavailable} onChange={value => {
            if (session) void control({ action: "country", country: value }).catch(() => {});
            else setCountry(value);
          }} />
        {session && <p>{copy.changeHint}</p>}
      </aside>
      {!session ? <div className={styles.onlineAccess}>
        <div className={styles.onlineCard}>
          <h2>{copy.create}</h2><p>{copy.createHint}</p>
          <WorldOptionsControls value={options} disabled={locked} onChange={setOptions} />
          <button className={styles.primary} disabled={locked} onClick={() => void enter("create")}>{pending === "create" ? copy.loading : `${countryName(country)} · ${copy.create}`}</button>
        </div>
        <form className={styles.onlineCard} onSubmit={event => { event.preventDefault(); void enter("join"); }}>
          <h2>{copy.join}</h2><p>{copy.joinHint}</p>
          <label>{copy.code}<input type="text" value={code} inputMode="numeric" autoComplete="off" spellCheck={false}
            placeholder={copy.codePlaceholder} maxLength={6} pattern="[1-9][0-9]{5}" required disabled={locked}
            onChange={event => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} /></label>
          <button type="submit" disabled={locked}>{pending === "join" ? copy.loading : `${countryName(country)} · ${copy.join}`}</button>
        </form>
      </div> : <div className={styles.onlineCard} aria-label={copy.lobby}>
        <h2>{copy.lobby}</h2>
        <div className={styles.onlineCode}>
          <label>{copy.code}<input ref={codeField} value={session.code} readOnly onFocus={event => event.currentTarget.select()} /></label>
          <button onClick={() => void copyCode()}>{copy.copyCode}</button>
        </div>
        <div className={styles.onlinePlayers} role="group" aria-label={copy.playerCountries}>
          <div><span>{copy.host}{session.role === "host" ? ` · ${copy.you}` : ""}</span><strong>{countryFlag(room?.hostCountry ?? country)} {countryName(room?.hostCountry ?? country)}</strong><small>{room?.hostPresent ? copy.present : copy.absent}</small></div>
          <div><span>{copy.guest}{session.role === "guest" ? ` · ${copy.you}` : ""}</span><strong>{room?.guestCountry ? `${countryFlag(room.guestCountry)} ${countryName(room.guestCountry)}` : copy.empty}</strong><small>{room?.guestCountry ? room.guestPresent ? copy.present : copy.absent : copy.empty}</small></div>
        </div>
        <p role="status">{connectionLabel}{connectionMessage ? ` ${connectionMessage}` : ""}</p>
        {room?.status === "waiting" ? <>
          <WorldOptionsControls value={room.options ?? { difficulty: "normal", fog: false }} disabled={session.role !== "host" || !connected || locked}
            onChange={value => { void control({ action: "options", options: value }).catch(() => {}); }} />
          <p>{!room.guestJoined ? copy.waitingGuest : session.role === "guest" ? copy.waitingHost : bothPresent ? copy.ready : copy.absent}</p>
          {session.role === "host" && <button className={styles.primary} disabled={!connected || !room.guestJoined || !bothPresent || locked}
            onClick={() => { void control({ action: "start" }).catch(() => {}); }}>{busy ? copy.working : copy.start}</button>}
        </> : <p role="status">{room?.status === "finished" ? copy.finished : copy.loading}</p>}
        <button disabled={leaving} onClick={() => void leave()}>{leaving ? copy.leaving : copy.leave}</button>
        <p>{copy.leaveHint}</p>
      </div>}
    </div>}
    {error && <p className={styles.warning} role="alert">{error}</p>}
    {notice && <p className={styles.muted} role="status">{notice}</p>}
    <div className={styles.onlineRules}><p>{copy.rules}</p><p>{copy.connectionRules}</p><p>{copy.recovery}</p></div>
  </section>;
}
