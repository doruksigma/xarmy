"use client";

import { useState } from "react";
import { CITY_PRODUCTION, SOLDIERS_PER_ARMY } from "../config";
import type { Kind } from "../config";
import type { WorldCommand } from "./commands";
import type { WorldArmyGroup, WorldCity, WorldGame, WorldOptions, WorldOfferKind, WorldOffer, WorldUnit } from "./types";
import { countries } from "./geography";
import { countryAlive, warBetween, worldRecruitmentPoint } from "./engine";
import { MAX_COUNTRY_UNITS } from "./limits";
import { allied, passageAllowed, treatyBlocksWar, treatyDecision } from "./treaties";
import { worldPointVisible } from "./visibility";
import { worldPositionSupplied } from "./logistics";
import { worldWarNeighborKind } from "./war-neighbors";
import { formatSoldiers } from "../manpower";
import { worldSoldiersInUnit as soldiersInUnit } from "./manpower";
import { worldCopy as copy } from "./copy";
import styles from "./world.module.css";

const countryById = new Map(countries.map(country => [country.id, country]));
const nameOf = (id: string) => countryById.get(id)?.name ?? id;
const remaining = (seconds: number) => `${Math.max(0, Math.ceil(seconds))} ${copy.seconds}`;

export function WorldOptionsControls({ value, disabled = false, onChange }: {
  value: WorldOptions; disabled?: boolean; onChange(value: WorldOptions): void;
}) {
  return <fieldset className={styles.campaignOptions} disabled={disabled}>
    <legend>{copy.campaignOptions}</legend>
    <label>{copy.difficulty}<select value={value.difficulty} onChange={event => onChange({ ...value, difficulty: event.target.value as WorldOptions["difficulty"] })}>
      {(["easy", "normal", "hard"] as const).map(item => <option key={item} value={item}>{copy.difficulties[item]}</option>)}
    </select></label>
    <label className={styles.checkLabel}><input type="checkbox" checked={value.fog} onChange={event => onChange({ ...value, fog: event.target.checked })} />{copy.fog}</label>
    <p>{copy.difficultyHint}</p><p>{copy.fogHint}</p>
  </fieldset>;
}

function GroupIdentityForm({ group, disabled, command }: { group: WorldArmyGroup; disabled: boolean; command(command: WorldCommand): void }) {
  const [name, setName] = useState(group.name), [color, setColor] = useState(group.color);
  return <form className={styles.groupFields} onSubmit={event => { event.preventDefault(); command({ kind: "group-edit", groupId: group.id, name: name.trim(), color }); }}>
    <label>{copy.groupName}<input value={name} maxLength={32} required disabled={disabled} onChange={event => setName(event.target.value)} /></label>
    <label>{copy.groupColor}<input type="color" value={color} disabled={disabled} onChange={event => setColor(event.target.value)} /></label>
    <button disabled={disabled || !name.trim()}>{copy.groupEdit}</button>
  </form>;
}

export function GroupControls({ units, groups, selectedGroupId, selectedCount, canCommand, creationBlocked, selectedIds, command, onSelect, onDraw }: {
  units: readonly WorldUnit[]; groups: WorldArmyGroup[]; selectedGroupId: number | null; selectedCount: number; canCommand: boolean; creationBlocked: boolean;
  selectedIds(): number[]; command(command: WorldCommand): void; onSelect(id: number | null): void; onDraw(order: "defend" | "advance"): void;
}) {
  const [name, setName] = useState(""), [color, setColor] = useState("#76b5ff"), [destination, setDestination] = useState<number | null>(null);
  const group = groups.find(item => item.id === selectedGroupId);
  const target = groups.some(item => item.id === destination) ? destination : group?.id ?? groups[0]?.id ?? null;
  const memberIds = new Set(group?.ids ?? []);
  const members = group ? units.filter(unit => unit.hp > 0 && unit.country === group.country && memberIds.has(unit.id)) : [];
  const ground = members.filter(unit => unit.kind !== "aircraft");
  const soldiers = members.reduce((sum, unit) => sum + soldiersInUnit(unit), 0);
  const strength = members.length ? Math.round(soldiers * 100 / (members.length * SOLDIERS_PER_ARMY)) : 0;
  const average = (key: "morale" | "experience" | "entrenchment") => {
    const relevant = key === "entrenchment" ? ground : members;
    return relevant.length ? relevant.reduce((sum, unit) => sum + (unit[key] ?? (key === "morale" ? 100 : 0)), 0) / relevant.length : 0;
  };
  const manual = members.filter(unit => unit.groupPaused).length;
  return <section className={styles.groupPanel} aria-label={copy.groups}>
    {groups.length > 0 && <div className={styles.groupSelector}>
      <label>{copy.group}<select value={group?.id ?? ""} disabled={!canCommand} onChange={event => onSelect(event.target.value ? Number(event.target.value) : null)}>
        <option value="">{copy.noGroup}</option>{groups.map(item => <option value={item.id} key={item.id}>{item.name} · {item.ids.length} {copy.armies} · {copy.groupOrders[item.order]}</option>)}
      </select></label>
    </div>}
    {group && <div className={styles.groupContent} aria-label={copy.groupReadiness}>
      <div className={styles.groupHeading}><span className={styles.groupSwatch} style={{ backgroundColor: group.color }} aria-hidden="true" /><strong>{group.name}</strong><span>{copy.groupOrders[group.order]} · {group.line.length ? copy.groupLineDefined : group.order === "defend" || group.order === "advance" ? copy.groupAutomaticLine : copy.groupNoLine}</span></div>
      <div className={styles.groupReadiness}>
        <span>{copy.armies}: <b>{members.length}</b> · {copy.total}: <b>{formatSoldiers(soldiers)}</b></span>
        <span title={copy.groupStrengthHelp}>{copy.groupStrength}: <b>{strength}%</b></span>
        <span>{copy.morale}: <b>{Math.round(average("morale"))}%</b></span>
        <span>{copy.experience}: <b>{Math.round(average("experience"))}/100</b></span>
        {ground.length > 0 && <span>{copy.entrenchment}: <b>{Math.round(average("entrenchment") * 100)}%</b></span>}
      </div>
      <div className={styles.groupActions} aria-label={copy.tacticalOrders}>
        <button disabled={!canCommand || !members.length} onClick={() => onDraw("defend")}>{copy.groupLine}</button>
        <button disabled={!canCommand || !members.length} onClick={() => onDraw("advance")}>{copy.groupAdvance}</button>
        {(["hold", "retreat", "reserve"] as const).map(order => <button key={order} disabled={!canCommand || !members.length} aria-pressed={group.order === order} title={copy.groupOrderHelp[order]} onClick={() => command({ kind: "group-order", groupId: group.id, order })}>{copy.groupOrders[order]}</button>)}
        <button disabled={!canCommand || !members.length} onClick={() => command({ kind: "group-order", groupId: group.id, order: group.order, ...(group.line.length ? { line: group.line } : {}) })}>{copy.groupResume}</button>
      </div>
      <p>{copy.groupOrderHelp[group.order]}</p>
      {manual > 0 && <p role="status">{copy.groupManual}: {manual}. {copy.groupManualHelp}</p>}
    </div>}
    <details className={styles.groupManager}>
      <summary>{copy.groups} · {groups.length}<span>{copy.groupManagement}</span></summary>
      <div className={styles.groupContent}>
        <form className={styles.groupFields} onSubmit={event => { event.preventDefault(); if (!canCommand || !selectedCount || creationBlocked) return; command({ kind: "group-create", ids: selectedIds(), name: name.trim() || `${groups.length + 1}. ${copy.groupDefault}`, color }); setName(""); }}>
          <label>{copy.groupName}<input value={name} maxLength={32} placeholder={`${groups.length + 1}. ${copy.groupDefault}`} disabled={!canCommand} onChange={event => setName(event.target.value)} /></label>
          <label>{copy.groupColor}<input type="color" value={color} disabled={!canCommand} onChange={event => setColor(event.target.value)} /></label>
          <button disabled={!canCommand || !selectedCount || creationBlocked}>{copy.groupCreate}</button>
        </form>
        {creationBlocked && <p role="status">{copy.groupLimit}</p>}
        {target !== null && <div className={styles.groupFields}>
          <label>{copy.groupDestination}<select value={target} disabled={!canCommand} onChange={event => setDestination(Number(event.target.value))}>{groups.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label>
          <button disabled={!canCommand || !selectedCount} onClick={() => command({ kind: "group-assign", groupId: target, ids: selectedIds() })}>{copy.groupAssign}</button>
        </div>}
        {group ? <><GroupIdentityForm key={`${group.id}:${group.name}:${group.color}`} group={group} disabled={!canCommand} command={command} />
          <button className={styles.groupDelete} disabled={!canCommand} onClick={() => command({ kind: "group-delete", groupId: group.id })}>{copy.groupDelete}</button></> : !groups.length ? <p>{copy.groupEmpty}</p> : null}
        <p>{copy.groupHelp}</p>
        <details className={styles.tacticsHelp}><summary>{copy.tacticalOrders}</summary><p>{copy.orderHelp}</p>{Object.entries(copy.groupOrderHelp).map(([order, description]) => <p key={order}><strong>{copy.groupOrders[order as keyof typeof copy.groupOrders]}:</strong> {description}</p>)}</details>
      </div>
    </details>
  </section>;
}

function IncomingOffer({ game, offer, canCommand, command }: {
  game: WorldGame; offer: WorldOffer; canCommand: boolean; command(command: WorldCommand): void;
}) {
  // This is the assessment when the offer arrives. Reconsidering every HUD
  // publication would repeatedly scan changing political borders during war.
  const [assessment] = useState(() => treatyDecision(game, offer.from, offer.to, offer.kind).reason);
  return <article className={styles.offer}>
    <strong>{nameOf(offer.from)} · {copy.treatyNames[offer.kind]}</strong><p>{copy.offerExpires}: {remaining(offer.expires - game.elapsed)}</p>
    <p>{copy.treatyAssessment}: {assessment}</p>
    <div className={styles.groupActions}><button disabled={!canCommand} onClick={() => command({ kind: "respond", offerId: offer.id, accept: true })}>{copy.acceptOffer}</button><button disabled={!canCommand} onClick={() => command({ kind: "respond", offerId: offer.id, accept: false })}>{copy.rejectOffer}</button></div>
  </article>;
}

export function DiplomacyPanel({ game, viewer, targetId, selectedCity, canCommand, hasSelected, command, onChoose, onFocus, onSend }: {
  game: WorldGame; viewer: string; targetId: string; selectedCity?: WorldCity; canCommand: boolean; hasSelected: boolean;
  command(command: WorldCommand): void; onChoose(id: string): void; onFocus(id: string): void; onSend(): void;
}) {
  const target = countryById.get(targetId)!;
  const own = viewer === targetId, atWar = warBetween(game, viewer, targetId), fallen = !countryAlive(game, targetId);
  const neighbor = !own && !atWar && !fallen ? worldWarNeighborKind(game, viewer, targetId) : null;
  const justification = game.justifications.find(item => item.from === viewer && item.to === targetId);
  const justificationRemaining = justification ? Math.max(0, justification.readyAt - game.elapsed) : 0;
  const blocked = treatyBlocksWar(game, viewer, targetId);
  const treaties = (game.treaties ?? []).filter(item => (item.a === viewer || item.b === viewer) && (item.until === undefined || item.until > game.elapsed));
  const incoming = (game.offers ?? []).filter(item => item.to === viewer && item.expires > game.elapsed);
  const outgoing = (game.offers ?? []).filter(item => item.from === viewer && item.expires > game.elapsed);
  const visibleCity = selectedCity && (selectedCity.owner === viewer || worldPointVisible(game, viewer, selectedCity));
  const recruitPoint = selectedCity?.owner === viewer ? worldRecruitmentPoint(game, viewer, selectedCity) : null;
  const citySupplied = recruitPoint ? worldPositionSupplied(game, viewer, recruitPoint) : false;
  const countryFull = selectedCity?.owner === viewer && game.units.reduce((count, unit) => count + Number(unit.country === viewer && unit.hp > 0), 0) >= MAX_COUNTRY_UNITS;
  const options: WorldOfferKind[] = atWar ? ["ceasefire", "peace"] : ["alliance", "nonaggression", "access"];
  const wars = game.wars.filter(item => item.a === viewer || item.b === viewer).map(item => item.a === viewer ? item.b : item.a);
  return <aside id="world-diplomacy" className={styles.diplomacy} aria-label={copy.diplomacy}>
    <h2>{copy.diplomacy}</h2>
    <label>{copy.diplomacyCountry}<select value={targetId} onChange={event => onChoose(event.target.value)}>{countries.map(item => <option key={item.id} value={item.id}>{item.flag} {item.name}</option>)}</select></label>
    <div className={styles.countryIdentity}><span className={styles.flag} aria-hidden="true">{target.flag}</span><div><strong>{target.name}</strong><span className={atWar ? styles.war : undefined}>{fallen ? copy.fallenCountry : own ? copy.ownCountry : atWar ? copy.atWar : copy.peace}</span></div></div>
    <button onClick={() => onFocus(targetId)}>{copy.focus}</button>
    {target.subjectOf && <p>{copy.subject}: {nameOf(target.subjectOf)}</p>}
    {!own && !fallen && <div className={styles.warActions}>
      {blocked && <p role="status">{copy.warTreatyBlocked}</p>}
      {!atWar && <p role="status">{neighbor === "land" ? copy.warLandNeighbor : neighbor === "sea" ? copy.warSeaNeighbor : copy.warNeighborBlocked}</p>}
      {!atWar && (!justification ? <button disabled={!canCommand || blocked || !neighbor} onClick={() => command({ kind: "justify", target: targetId })}>{copy.justify}</button>
        : justificationRemaining > 0 ? <><p role="status">{copy.justifying}: {remaining(justificationRemaining)}</p><progress aria-label={copy.justifying} max={30} value={30 - justificationRemaining} /></>
          : <><p>{copy.ready}</p><button className={styles.danger} disabled={!canCommand || blocked || !neighbor} onClick={() => command({ kind: "declare", target: targetId })}>{copy.declare}</button></>)}
      {options.map(treaty => {
        const existing = treaty === "access" ? passageAllowed(game, viewer, targetId) : treaties.some(item => item.kind === treaty &&
          (item.a === viewer && item.b === targetId || item.b === viewer && item.a === targetId));
        const pending = outgoing.some(item => item.to === targetId && item.kind === treaty) ||
          treaty !== "access" && incoming.some(item => item.from === targetId && item.kind === treaty);
        return <button key={treaty} disabled={!canCommand || existing || pending} title={existing ? copy.treatyAlreadyActive : undefined}
          onClick={() => command({ kind: "offer", target: targetId, treaty })}>{copy.treatyNames[treaty]} · {existing ? copy.treatyActive : pending ? copy.treatyPending : copy.offerTreaty}</button>;
      })}
      {allied(game, viewer, targetId) && <button disabled={!canCommand} onClick={() => command({ kind: "leave-alliance", target: targetId })}>{copy.leaveAlliance}</button>}
    </div>}
    {incoming.length > 0 && <div className={styles.treatySection}><h3>{copy.incomingOffers}</h3>{incoming.map(offer => <IncomingOffer key={`${game.id}:${offer.id}`} game={game} offer={offer} canCommand={canCommand} command={command} />)}</div>}
    {outgoing.length > 0 && <div className={styles.treatySection}><h3>{copy.outgoingOffers}</h3>{outgoing.map(offer => <p key={offer.id}>{nameOf(offer.to)} · {copy.treatyNames[offer.kind]} · {remaining(offer.expires - game.elapsed)}</p>)}</div>}
    <div className={styles.treatySection}><h3>{copy.treaties}</h3>{treaties.length ? treaties.map(treaty => <p key={`${treaty.kind}:${treaty.a}:${treaty.b}`}>
      <strong>{copy.treatyNames[treaty.kind]}</strong> · {nameOf(treaty.a === viewer ? treaty.b : treaty.a)}<br />
      {treaty.kind === "access" && <>{copy.grantsAccess}: {nameOf(treaty.a)} → {nameOf(treaty.b)}<br /></>}
      {treaty.until === undefined ? copy.permanentTreaty : `${copy.treatyUntil}: ${remaining(treaty.until - game.elapsed)}`}
    </p>) : <p>{copy.noTreaties}</p>}</div>
    {selectedCity && <div className={styles.cityInfo}><strong>{selectedCity.name}</strong>{visibleCity ? <>
      <span>{copy.ownedBy}: {nameOf(selectedCity.owner)}</span>
      {selectedCity.owner === viewer && <>
        <span>{selectedCity.production + 1e-6 >= CITY_PRODUCTION ? copy.productionReady : `${copy.productionCountdown}: ${remaining(CITY_PRODUCTION - selectedCity.production)}`}</span>
        <progress aria-label={copy.production} max={CITY_PRODUCTION} value={selectedCity.production} />
        <label>{copy.recruitmentChoice}<select value={selectedCity.recruit ?? "auto"} disabled={!canCommand} onChange={event => command({ kind: "production", cityId: selectedCity.id, recruit: event.target.value as Kind | "auto" })}>
          <option value="auto">{copy.automaticRecruit}</option>{(["light", "heavy", "artillery", "aircraft"] as const).map(kind => <option key={kind} value={kind}>{copy[kind]}</option>)}
        </select></label><p>{copy.recruitmentHelp}</p>
        {!recruitPoint ? <p>{copy.cityGroundLost}</p> : countryFull ? <p role="status">{copy.productionReasons["country-limit"]}</p> : null}
        {recruitPoint && !citySupplied && <p>{copy.citySupplyLost}</p>}
      </>}
      <button disabled={!canCommand || !hasSelected} onClick={onSend}>{copy.sendHere}</button>
    </> : <p>{copy.hiddenIntel}</p>}</div>}
    <h3>{copy.wars}</h3>{wars.length ? <ul className={styles.warList}>{wars.map(id => <li key={id}><button onClick={() => onFocus(id)}>{countryById.get(id)?.flag} {nameOf(id)}</button></li>)}</ul> : <p>{copy.noWars}</p>}
  </aside>;
}
