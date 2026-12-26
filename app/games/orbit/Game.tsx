"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  briefing,
  deep,
  fresh,
  improve,
  loadPilot,
  maxLevel,
  missions,
  Pilot,
  price,
  Result,
  reward,
  savePilot,
  sectors,
  survival,
  systems,
  taskNames,
  upgrades,
} from "./campaign";
import type { Engine } from "./engine";
import css from "./orbit.module.css";

const two = (n: number) => String(n).padStart(2, "0");
const duration = (seconds: number) => two(Math.floor(seconds / 60)) + ":" + two(Math.floor(seconds % 60));
type Mode = "title" | "map" | "bay" | "guide" | "flight" | "pause" | "report" | "error";
type Report = Result & { credits: number; stars: number; reason: string };
const art = {
  exit: "M11 5 4 12l7 7M4 12h16",
  next: "M13 5l7 7-7 7M4 12h16",
  start: "M4 4l15 8-15 8z",
  expand: "M3 9V3h6M15 3h6v6M21 15v6h-6M9 21H3v-6",
  settings: "M3 6h6m4 0h8M3 12h11m4 0h3M3 18h3m4 0h11M9 4v4m9 2v4M6 16v4",
  bay: "m12 2 3 9 7 6v3l-8-3-2 5-2-5-8 3v-3l7-6z",
  map: "M4 17 10 7l9 5m-15 7a2 2 0 1 1 .1 0m6-10a2 2 0 1 1 .1 0m9 5a2 2 0 1 1 .1 0",
  pause: "M8 4v16M16 4v16",
  medal: "m12 2 3 6.6 7 .9-5.2 5 1.3 7-6.1-3.3-6.1 3.3 1.3-7-5.2-5 7-.9z",
  sound: "M11 4 5 9H2v6h3l6 5z M15 9q3 3 0 6m3-10q7 7 0 14",
  quiet: "M11 4 5 9H2v6h3l6 5z M16 9l6 6m0-6-6 6",
  lock: "M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3",
  wave: "M1 12h5l3-9 4 18 4-12 2 3h4",
};
function Icon({ name }: { name: keyof typeof art }) {
  return (
    <svg
      aria-hidden
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill={name === "start" ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={art[name]} />
    </svg>
  );
}
function Rating({ n }: { n: number }) {
  return (
    <span className={css.stars} aria-label={n + " yıldız"}>
      {[1, 2, 3].map((i) => (
        <i key={i} data-on={i <= n}>
          <Icon name="medal" />
        </i>
      ))}
    </span>
  );
}
function read(key: string) {
  try {
    return localStorage.getItem("xarmy:orbit:" + key);
  } catch {
    return null;
  }
}
function preference(key: string, value: string) {
  try {
    localStorage.setItem("xarmy:orbit:" + key, value);
  } catch {}
}
export default function Game() {
  const root = useRef<HTMLDivElement>(null);
  const engine = useRef<Engine | null>(null);
  const [load, setLoad] = useState(0);
  const [version, retry] = useState(0);
  const [mode, view] = useState<Mode>("title");
  const [pilot, update] = useState<Pilot>(fresh);
  const profile = useRef(pilot);
  const [mission, select] = useState(0);
  const [report, result] = useState<Report>();
  const [sound, setSound] = useState(true);
  const [quality, setQuality] = useState(1);
  const [warning, warn] = useState(false);
  const [wide, expand] = useState(false);
  const [origin, backTo] = useState<Mode>("title");
  const id = Math.min(missions.length - 1, pilot.log.length);
  const unlocked = pilot.log.length;
  const total = pilot.log.reduce((n, r) => n + r.stars, 0);
  const route = pilot.route - Number(mission === deep && mode === "report" && report?.win);
  const chapter = sectors(mission, route);
  const details = briefing(mission, route);
  const full = load >= 100;
  const inFlight = mode === "flight";
  function store(p: Pilot) {
    profile.current = p;
    update(p);
    warn(!savePilot(p));
  }
  useEffect(() => {
    let valid = true;
    const e = (profile.current = loadPilot());
    update(e);
    const pref = read("audio") !== "off";
    const q = Number(read("graphics") ?? 1);
    const level = [0, 1, 2].includes(q) ? q : 1;
    setSound(pref);
    setQuality(level);
    const fail = () => {
      if (valid) {
        engine.current?.destroy();
        engine.current = null;
        view("error");
      }
    };
    import("./engine")
      .then(async ({ Engine }) => {
        if (!valid || !root.current) return;
        const instance = (engine.current = new Engine(
          root.current,
          (game) => {
            const gains = reward(profile.current, game.result);
            store(gains.pilot);
            result({ ...game.result, reason: game.reason, stars: gains.stars, credits: gains.credits });
            view("report");
          },
          () => view("pause"),
          fail,
          level,
        ));
        instance.quality = level;
        instance.sound = pref;
        await instance.init((t) => {
          if (valid) setLoad(Math.floor(99 * t));
        });
        if (valid) setLoad(100);
      })
      .catch((error) => {
        console.error(error);
        fail();
      });
    return () => {
      valid = false;
      engine.current?.destroy();
      engine.current = null;
    };
  }, [version]);
  function toggle() {
    const newValue = !sound;
    setSound(newValue);
    preference("audio", newValue ? "on" : "off");
    if (engine.current) {
      engine.current.sound = newValue;
      if (newValue) engine.current.unlock();
    }
  }
  function home() {
    engine.current?.home();
    view("title");
  }
  function map(num = id) {
    engine.current?.home(sectors(num, pilot.route));
    select(num);
    view("map");
  }
  function guide() {
    backTo(mode);
    view("guide");
  }
  function pause(on: boolean) {
    engine.current?.pause(on);
    view(on ? "pause" : "flight");
  }
  function launch(num: number) {
    if (
      !full ||
      !engine.current ||
      num < 0 ||
      num > deep ||
      (num < survival && num > unlocked) ||
      (num === deep && !unlocked)
    )
      return;
    select(num);
    engine.current.launch(num, profile.current);
    view("flight");
  }
  async function fullscreen() {
    if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => {});
      return;
    }
    if (wide) {
      expand(false);
      return;
    }
    try {
      await root.current!.requestFullscreen();
    } catch {
      expand(true);
    }
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.repeat) return;
      if (inFlight) pause(true);
      else if (mode === "pause") pause(false);
      else if (mode === "guide") view(origin);
      else if (mode !== "error") home();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [mode, inFlight, origin]);
  const title = mode === "title";
  const aux = (name: keyof typeof art, label: string, click: () => void) => (
    <button aria-label={label} title={label} onClick={click} className={css.tool}>
      <Icon name={name} />
    </button>
  );
  const primary = (label: string, onClick: () => void) => (
    <button className={css.primary} onClick={onClick} disabled={!full}>
      <Icon name="start" />
      {label}
      <Icon name="next" />
    </button>
  );
  return (
    <div className={css.root} ref={root} data-page={mode} data-large={wide} data-loading={!full}>
      <canvas key={version} className={css.sky} data-orbit="space" aria-hidden />
      <canvas className={css.hud} data-orbit="hud" data-press="stage" aria-hidden />
      {title && <div className={css.shade} />}
      {!inFlight && mode !== "pause" && mode !== "report" && (
        <div className={css.top}>
          {title || mode === "error" ? (
            <Link href="/" prefetch={false} className={css.back}>
              <Icon name="exit" /> XARMY
            </Link>
          ) : (
            <button className={css.back} onClick={() => (mode === "guide" ? view(origin) : home())}>
              <Icon name="exit" /> Geri
            </button>
          )}
          <div>
            {aux(sound ? "sound" : "quiet", sound ? "Sesi kapat" : "Sesi aç", toggle)}
            {mode !== "guide" && mode !== "error" && aux("settings", "Kontroller ve ayarlar", guide)}
            {aux("expand", "Tam ekran", fullscreen)}
          </div>
        </div>
      )}
      {title && (
        <>
          <main className={css.title}>
            <div className={css.kicker}>
              <b /> YILDIZLARARASI KURTARMA <b />
            </div>
            <h1>YÖRÜNGE</h1>
            <div className={css.sub}>SON SİNYAL</div>
            <div className={css.options}>
              {primary(
                full
                  ? unlocked === missions.length
                    ? "Finali tekrar oyna"
                    : unlocked
                      ? "Sefere devam et"
                      : "Sefere başla"
                  : "Yükleniyor  %" + load,
                () => map(id),
              )}
              <div className={css.pair}>
                <button disabled={!full} onClick={() => map(0)}>
                  <Icon name="map" />
                  Görevler
                </button>
                <button disabled={!full} onClick={() => view("bay")}>
                  <Icon name="bay" />
                  Hangar
                </button>
              </div>
              <div className={css.pair}>
                <button disabled={!full} onClick={() => map(survival)}>
                  <Icon name="wave" /> Sonsuz nöbet
                </button>
                <button disabled={!full} onClick={() => map(deep)}>
                  <Icon name="medal" />
                  Keşif
                </button>
              </div>
            </div>
          </main>
          <footer className={css.footer}>
            <span>
              <i />
              {unlocked} / {missions.length} GÖREV
            </span>
            <span>
              KESTREL <em>07</em> &nbsp; ╱ &nbsp; DÜNYA
            </span>
          </footer>
        </>
      )}
      {mode === "error" && (
        <div className={css.layer}>
          <article className={css.sheet}>
            <h2>Uçuş ekranı açılamadı</h2>
            <p>
              Bağlantını ve tarayıcının WebGL 2 desteğini kontrol et. Tamamlanan görevler cihazında kalır.
            </p>
            <button
              className={css.primary}
              onClick={() => {
                view("title");
                setLoad(0);
                retry((v) => v + 1);
              }}
            >
              Yeniden dene
            </button>
          </article>
        </div>
      )}
      {mode === "map" && (
        <div className={css.chart}>
          <section className={css.brief}>
            {mission < survival ? (
              <>
                <div className={css.sectors}>
                  {systems.map((s, i) => (
                    <button
                      key={s.name}
                      aria-label={s.name}
                      data-on={chapter === i}
                      onClick={() => map(i * 4)}
                    >
                      <span>{two(i + 1)}</span>
                      {s.name}
                    </button>
                  ))}
                </div>
                <div className={css.rows}>
                  {missions.slice(chapter * 4, chapter * 4 + 4).map((m, i) => {
                    const num = chapter * 4 + i;
                    return (
                      <button key={num} data-on={num === mission} onClick={() => select(num)}>
                        {two(num + 1)} <strong>{m.title}</strong>
                        {num > unlocked ? <Icon name="lock" /> : <Rating n={pilot.log[num]?.stars ?? 0} />}
                      </button>
                    );
                  })}
                </div>
              </>
            ) : (
              <div className={css.kicker}>
                {mission === deep
                  ? "DERİN UZAY   /   " + pilot.route + " UÇUŞ TAMAM"
                  : "SAVUNMA   /   REKOR " + pilot.wave + " DALGA"}
              </div>
            )}
          </section>
          <article className={css.brief}>
            <div className={css.kicker}>
              {systems[chapter].name} &nbsp; / &nbsp; {systems[chapter].loc}
            </div>
            <h2>{details.title}</h2>
            <p>{details.text}</p>
            <div className={css.sequence}>
              {details.steps.map(([type, n], i) => (
                <span key={i}>
                  {taskNames[type]} {mission === survival ? "∞" : n > 1 ? "× " + n : ""}
                </span>
              ))}
            </div>
            {mission !== survival && (
              <p className={css.hint}>
                ★ Görevi bitir &nbsp; ★ {duration(details.par)} içinde dön &nbsp; ★ Gövdeyi en az %70 koru
              </p>
            )}
            {pilot.log[mission] && (
              <div className={css.hint}>En iyi süre &nbsp;{duration(pilot.log[mission].time)}</div>
            )}
            {mission <= unlocked || mission === survival || (mission === deep && unlocked > 0) ? (
              primary("Uçuşa geç", () => launch(mission))
            ) : (
              <button className={css.secondary} onClick={() => map(id)}>
                <Icon name="lock" /> Önce {missions[id].title}
              </button>
            )}
            {mission === 0 && (
              <p className={css.hint}>
                Gemi rotayı izler. Kapsüle yaklaşınca boşluk tuşunu veya ateş düğmesini basılı tut.
              </p>
            )}
          </article>
        </div>
      )}
      {mode === "bay" && (
        <div className={css.bay}>
          <article className={css.brief}>
            <div className={css.kicker}>KESTREL 07 &nbsp; / &nbsp; {pilot.credits} KREDİ</div>
            <h2>Hangar</h2>
            <p>Görevleri tamamla, yıldızlarla ek kredi kazan. İncelemek için gemiyi sürükle.</p>
            <div className={css.rows}>
              {upgrades.map(([name, desc], i) => {
                const n = pilot.levels[i];
                return (
                  <button
                    key={name}
                    disabled={n === maxLevel || pilot.credits < price(n)}
                    onClick={() => store(improve(pilot, i))}
                  >
                    <strong>
                      {name} · {n}/{maxLevel}
                      <small>{desc}</small>
                    </strong>
                    <span>{n === maxLevel ? "Tam" : "+ " + price(n)}</span>
                  </button>
                );
              })}
            </div>
            <p className={css.hint}>
              ★ {total} / 60 &nbsp; · &nbsp; {pilot.rescued} kurtarma &nbsp; · &nbsp; {pilot.kills} düşman
            </p>
            <button className={css.secondary} onClick={() => map()}>
              Görevlere dön <Icon name="next" />
            </button>
          </article>
        </div>
      )}
      {mode === "guide" && (
        <div className={css.layer}>
          <article className={css.sheet}>
            <h2>Uçuş ayarları</h2>
            <p>
              İlk hedef otomatik seçilir. Ok tuşlarıyla veya sürükleyerek rotadan ayrıl. Hedefe dokunarak
              yeniden kilitlen.
            </p>
            <dl className={css.guide}>
              <dt>W / Shift · S</dt>
              <dd>Turbo · Fren</dd>
              <dt>A D / Oklar</dt>
              <dd>Elle yön ver</dd>
              <dt>E · R</dt>
              <dd>Rotaya kilitlen · Hedef değiştir</dd>
              <dt>Boşluk / Sağ tık</dt>
              <dd>Ateş et. Kapsül veya yük 62 m içindeyse bağlantı için basılı tut.</dd>
              <dt>Q · Esc</dt>
              <dd>İyon darbesiyle mermileri temizle · Duraklat</dd>
            </dl>
            <div className={css.sectors}>
              {["Ekonomik", "Otomatik", "Yüksek"].map((s, i) => (
                <button
                  key={s}
                  data-on={quality === i}
                  onClick={() => {
                    setQuality(i);
                    preference("graphics", String(i));
                    if (engine.current) engine.current.quality = i;
                  }}
                >
                  {s}
                </button>
              ))}
            </div>
            <p className={css.hint}>
              Görev sonuçları ve gemi yükseltmeleri bu tarayıcıda saklanır.{" "}
              <a target="_blank" rel="noreferrer" href="/orbit/space/credits.txt">
                Görsel kaynaklar ↗
              </a>
            </p>
            <button className={css.secondary} onClick={() => view(origin)}>
              Geri dön
            </button>
          </article>
        </div>
      )}
      {inFlight && (
        <>
          <div className={css.pause}>{aux("pause", "Duraklat", () => pause(true))}</div>
          <div className={css.touch}>
            <button className={css.stick} aria-label="Yön" data-press="stick">
              <b />
            </button>
            <div className={css.touchKeys}>
              <button onClick={() => engine.current?.action("cycle")}>HEDEF</button>
              <button onClick={() => engine.current?.action("lock")}>ROTA</button>
              <button data-orbit="pulse" onClick={() => engine.current?.action("pulse")}>
                İYON
              </button>
              <button data-press="brake">FREN</button>
              <button data-press="boost">TURBO</button>
              <button data-press="fire" data-orbit="trigger">
                ATEŞ
              </button>
            </div>
          </div>
        </>
      )}
      {mode === "pause" && (
        <div className={css.layer}>
          <article className={css.sheet}>
            <div className={css.kicker}>{details.title}</div>
            <h2>Duraklatıldı</h2>
            {primary("Devam et", () => pause(false))}
            <button className={css.secondary} onClick={guide}>
              Kontroller ve ayarlar
            </button>
            <button className={css.secondary} onClick={fullscreen}>
              Tam ekran
            </button>
            <button className={css.secondary} onClick={() => launch(mission)}>
              Görevi yeniden başlat
            </button>
            <button className={css.secondary} onClick={home}>
              Görevi bırak ve menüye dön
            </button>
          </article>
        </div>
      )}
      {mode === "report" && report && (
        <div className={css.layer}>
          <article className={css.sheet}>
            <div className={css.kicker}>
              {details.title} &nbsp; / &nbsp; {duration(report.time)}
            </div>
            <h2>
              {report.win
                ? mission === survival - 1
                  ? "Atlas eve döndü"
                  : "Görev tamamlandı"
                : report.reason}
            </h2>
            {report.win ? (
              <Rating n={report.stars} />
            ) : mission === survival ? (
              <p>{report.wave} dalga püskürtüldü</p>
            ) : (
              <p>İyon darbesi yakındaki avcıları sersemletir. Hangarda gemini güçlendirebilirsin.</p>
            )}
            <p>
              {report.rescued} kurtarma &nbsp; · &nbsp; {report.kills} düşman &nbsp; · &nbsp; +
              {report.credits} kredi
            </p>
            {report.win && mission === deep
              ? primary("Sonraki keşif", () => map(deep))
              : report.win && mission < survival - 1
                ? primary("Sonraki görev", () => map(mission + 1))
                : primary("Tekrar uç", () => launch(mission))}
            <button
              className={css.secondary}
              onClick={() => {
                engine.current?.home();
                view("bay");
              }}
            >
              Hangar
            </button>
            <button className={css.secondary} onClick={home}>
              Ana menü
            </button>
          </article>
        </div>
      )}
      {wide && !inFlight && (
        <div className={css.notice} role="status">
          Tam ekran izni yok. Oyun pencereye uyarlandı.
        </div>
      )}
      {warning && !inFlight && (
        <div className={css.warning} role="status">
          Bu tarayıcıda ilerleme kaydedilemedi.
        </div>
      )}
    </div>
  );
}
