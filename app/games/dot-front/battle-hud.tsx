import { timeLabel } from "./battle";
import type { Summary } from "./battle";
import { CITY_PRODUCTION } from "./config";
import { copy } from "./copy";
import { formatSoldiers } from "./manpower";
import styles from "./game.module.css";

type ScoreboardProps = { hud: Summary; markLocalTeam?: boolean; result?: boolean };

export function ManpowerScoreboard({ hud, markLocalTeam = false, result = false }: ScoreboardProps) {
  return <table className={`${styles.scoreboard}${result ? ` ${styles.resultScoreboard}` : ""}`}
    aria-label={result ? copy.resultManpower : copy.manpowerScoreboard}>
    <thead><tr>
      <th scope="col">{copy.side}</th>
      <th scope="col">{copy.soldiers}</th>
      <th scope="col">{copy.deadSoldiers}</th>
    </tr></thead>
    <tbody>{([1, 2] as const).map(team => {
      const strength = team === 1 ? hud.manpower.blue : hud.manpower.red;
      return <tr key={team}>
        <th scope="row"><span className={styles.sideLabel}>
          <span className={team === 1 ? styles.blueMarker : styles.redMarker} aria-hidden="true" />
          {team === 1 ? copy.player : copy.enemy}
          {markLocalTeam && hud.localTeam === team ? <small className={styles.youMarker}>{copy.you}</small> : null}
        </span></th>
        <td>{formatSoldiers(strength.soldiers)}</td>
        <td>{formatSoldiers(strength.fallen)}</td>
      </tr>;
    })}</tbody>
  </table>;
}

export function BattleHud({ hud, markLocalTeam = false }: Omit<ScoreboardProps, "result">) {
  return <header className={styles.hud}>
    <div className={styles.hudDetails}>
      <span>{copy.player}: <b>{hud.blueCities}</b> {copy.cities}</span>
      <span>{copy.enemy}: <b>{hud.redCities}</b> {copy.cities}</span>
      <span>{copy.supply}: <b>{hud.logistics.used}/{hud.logistics.capacity}</b></span>
      <time aria-label={`${copy.time}: ${timeLabel(hud.time)}`}>{timeLabel(hud.time)}</time>
    </div>
    <ManpowerScoreboard hud={hud} markLocalTeam={markLocalTeam} />
  </header>;
}

function productionReason(hud: Summary, reason: Summary["support"]["artilleryReason"] | Summary["production"]["reason"] | Summary["cityProductionReason"]) {
  if (reason === "no-city") return copy.productionNoCities;
  if (reason === "isolated") return copy.isolatedProduction;
  if (reason === "unsafe") return copy.supportNoSource;
  if (reason === "limit") return `${copy.productionLimit}: ${hud.production.units}/${hud.production.limit}`;
  if (reason === "supply") return `${copy.supplyWarning} (${hud.logistics.used}/${hud.logistics.capacity})`;
  return "";
}

function queueStatus(hud: Summary) {
  const waiting = hud.production.waitingKind;
  const cause = productionReason(hud, hud.production.reason);
  return [waiting ? `${copy.productionQueue}: ${copy[waiting]}` : "", cause].filter(Boolean).join(" · ") || copy.productionReadyQueue;
}

export function ProductionStatus({ hud }: Pick<ScoreboardProps, "hud">) {
  const ready = hud.production.readyCities > 0 || hud.production.waitingKind !== null;
  const waiting = hud.production.reason !== null || ready;
  const status = ready ? (hud.production.waitingKind || hud.production.reason ? queueStatus(hud) : copy.isolatedProduction)
    : hud.production.reason ? productionReason(hud, hud.production.reason)
      : hud.nextProductionIn !== null && hud.nextProductionIn > 0 ? `${copy.nextReinforcement}: ${hud.nextProductionIn} ${copy.seconds}`
        : copy.productionStarting;
  return <div className={styles.recruitmentBar} role="group" aria-label={copy.productionStatus}>
    <span>{copy.producingCities}: <b>{hud.producingCities}/{hud.playerCities}</b></span>
    {hud.production.readyCities > 0 && <span>{copy.productionReadyCities}: <b>{hud.production.readyCities}</b></span>}
    <span role="status">{status}</span>
    {waiting && <span>{copy.productionAutoResume}</span>}
    <span>{copy.productionEvery}</span>
  </div>;
}

export function CityProductionStatus({ hud }: Pick<ScoreboardProps, "hud">) {
  const city = hud.city;
  if (!city || city.owner !== hud.localTeam) return null;
  const reason = hud.cityProductionReason === "queue" ? queueStatus(hud) : productionReason(hud, hud.cityProductionReason);
  return <>
    <label className={styles.field}>{copy.production}
      <progress aria-label={copy.cityProductionTimer} value={city.build?.elapsed ?? 0} max={CITY_PRODUCTION} />
      <span>{hud.cityReady ? copy.productionReady : `${Math.floor(city.build?.elapsed ?? 0)}/${CITY_PRODUCTION} ${copy.seconds}`}</span>
    </label>
    {reason && <span className={styles.warning} role="status">{reason} {copy.productionAutoResume}</span>}
  </>;
}

export function SupportHud({ hud, onSourceClick, canPan = false }: Pick<ScoreboardProps, "hud"> & {
  onSourceClick?(): void; canPan?: boolean;
}) {
  const next = (kind: "artillery" | "aircraft") => {
    const reason = hud.support[`${kind}Reason`], seconds = hud.support[`${kind}In`];
    if (reason === "queue") return queueStatus(hud);
    if (reason) return productionReason(hud, reason);
    return seconds > 0 ? `${Math.ceil(seconds)} ${copy.seconds}` : copy.productionReadyQueue;
  };
  return <section className={styles.supportBar} aria-label={copy.support}>
    <div className={styles.supportCounts} role="group" aria-label={copy.supportCounts}>
      <strong>{copy.support}</strong>
      <span>{copy.artillery}: <b>{hud.armyKinds.artillery}</b> · {copy.nextSupport}: <b>{next("artillery")}</b></span>
      <span>{copy.aircraft}: <b>{hud.armyKinds.aircraft}</b> · {copy.nextSupport}: <b>{next("aircraft")}</b></span>
      <span>{copy.supportCity}: <b>{hud.support.cityId === null ? copy.supportNoCity : copy.placeNames[hud.support.cityId]}</b></span>
      {onSourceClick && <button type="button" disabled={!canPan || hud.support.cityId === null}
        onClick={onSourceClick}>{copy.supportLocate}</button>}
    </div>
    <p>{hud.support.blocked ? copy.productionAutoResume : copy.supportRate}</p>
    <details className={styles.supportInfo}>
      <summary>{copy.supportDetails}</summary>
      <p>{copy.artilleryRules}</p><p>{copy.aircraftRules}</p><p>{copy.supportRules}</p>
    </details>
  </section>;
}
