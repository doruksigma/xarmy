import { PerspectiveCamera, Vector3 } from "three";
import { type Body, Flight, clamp, hostile } from "./flight";
import { survival, deep } from "./campaign";

type Mark = { x: number; y: number; body: Body };
export const two = (i: number) => String(i).padStart(2, "0");
export const clock = (sec: number) => two(Math.floor(sec / 60)) + ":" + two(Math.floor(sec % 60));
const markers = { station: "İSTASYON", drone: "AVCI", cargo: "YÜK", beacon: "KAPSÜL", boss: "KOMUTA GEMİSİ" };
const aqua = "#76f5ff",
  white = "#f4faff",
  amber = "#ffbb6b",
  red = "#ff705d";
export function telemetry(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d")!;
  const point = new Vector3();
  const pos = new Vector3();
  let w = 0,
    h = 0;
  let marks: Mark[] = [];
  function text(s: string, x: number, y: number, size = 12, ink = white, align: CanvasTextAlign = "left") {
    ctx.font = "bold " + size + "px Kestrel, sans-serif";
    ctx.textAlign = align;
    ctx.fillStyle = ink;
    ctx.fillText(s, x, y);
  }
  function bar(x: number, y: number, width: number, f: number, ink: string) {
    ctx.fillStyle = "#456072aa";
    ctx.fillRect(x, y, width, 4);
    ctx.fillStyle = ink;
    ctx.fillRect(x, y, width * clamp(f, 0, 1), 4);
  }
  function paint(game: Flight, camera: PerspectiveCamera, touch: boolean) {
    ctx.clearRect(0, 0, w, h);
    marks = [];
    const narrow = w < 620,
      tight = h < 490;
    const pad = tight ? 12 : 20;
    const cx = w / 2,
      cy = h / 2;
    const shadow = ctx.createLinearGradient(0, 0, 0, h);
    shadow.addColorStop(0, "#020b18eb");
    shadow.addColorStop(0.23, "#05112600");
    shadow.addColorStop(0.7, "#04112100");
    shadow.addColorStop(1, "#04121aea");
    ctx.fillStyle = shadow;
    ctx.fillRect(0, 0, w, h);
    if (game.flare > 0) {
      const edge = ctx.createRadialGradient(cx, cy, Math.min(cx, cy) * 0.6, cx, cy, Math.hypot(cx, cy));
      edge.addColorStop(0, "#ff472500");
      edge.addColorStop(1, "rgba(255,50,20," + game.flare + ")");
      ctx.fillStyle = edge;
      ctx.fillRect(0, 0, w, h);
    }
    ctx.shadowColor = "#020617";
    ctx.shadowBlur = 5;
    ctx.shadowOffsetY = 1;
    const aim = game.target;
    const targets = game.bodies.filter((b) => (hostile(b) || b.goal || b === game.station) && b !== aim);
    if (aim) targets.push(aim);
    for (const b of targets) {
      const selected = b === aim,
        enemy = hostile(b);
      const color = enemy ? red : b.kind === "station" ? white : aqua;
      const m = game.p.distanceTo(b.p);
      point.copy(b.p).project(camera);
      const front = point.z < 1 && point.z > -1 && Math.abs(point.x) < 0.92 && Math.abs(point.y) < 0.79;
      if (!front && !selected) continue;
      let x = cx + cx * point.x,
        y = cy - cy * point.y;
      if (!front) {
        pos.copy(b.p).applyMatrix4(camera.matrixWorldInverse);
        const a = Math.atan2(-pos.y, pos.x);
        x = cx + cx * 0.73 * Math.cos(a);
        y = cy + cy * 0.53 * Math.sin(a);
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(a);
        ctx.beginPath();
        ctx.moveTo(8, 0);
        ctx.lineTo(-9, -8);
        ctx.lineTo(-5, 0);
        ctx.lineTo(-9, 8);
        ctx.closePath();
        ctx.fillStyle = color;
        ctx.fill();
        ctx.restore();
      } else {
        const r = selected ? clamp((h * (b.kind === "boss" ? 10 : 3.6)) / (m + 14), 16, tight ? 29 : 44) : 8;
        ctx.beginPath();
        ctx.strokeStyle = color;
        ctx.lineWidth = selected ? 2 : 1.4;
        if (selected) {
          for (let i = 0; i < 4; i++) {
            const a = (Math.PI / 2) * i;
            ctx.moveTo(x + r * Math.cos(a - 0.47), y + r * Math.sin(a - 0.47));
            ctx.arc(x, y, r, a - 0.47, a + 0.47);
          }
        } else {
          ctx.moveTo(x, y - r);
          ctx.lineTo(x + r, y);
          ctx.lineTo(x, y + r);
          ctx.lineTo(x - r, y);
          ctx.closePath();
        }
        ctx.stroke();
        if (enemy) bar(x - r, y - r - 6, r * 2, b.hp / b.max, color);
        if (selected) y -= r + 4;
      }
      marks.push({ x, y: front ? cy - cy * point.y : y, body: b });
      if (selected) {
        const name = game.action === "scan" && b.kind === "beacon" ? "VERİCİ" : markers[b.kind];
        text(
          name + "   " + Math.ceil(m) + " m",
          clamp(x, 74, w - 74),
          Math.max(72, y - 10),
          11,
          color,
          "center",
        );
      }
    }
    ctx.strokeStyle = "#d9ffffb8";
    ctx.lineWidth = 1.4;
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.arc(cx, cy, 10, 0.35 + i * 1.57, 1.21 + i * 1.57);
      ctx.stroke();
    }
    ctx.fillStyle = white;
    ctx.fillRect(cx - 1, cy - 1, 2, 2);
    if (game.heat > 1) bar(cx - 27, cy + 17, 54, game.heat / 100, game.locked ? red : amber);
    const by = pad + 10;
    text(
      game.id === survival
        ? "DALGA  " + two(game.wave + 1)
        : game.id === deep
          ? game.spec.title.toLocaleUpperCase("tr-TR")
          : two(game.id + 1) + "   /   " + game.spec.title.toLocaleUpperCase("tr-TR"),
      pad,
      by,
      11,
      aqua,
    );
    const progress = game.action === "return" ? "" : "   " + game.progress + " / " + game.quota;
    text(game.objective + progress, pad, by + 21, tight || narrow ? 15 : 19);
    if (game.action === "protect") {
      text("İstasyon  %" + Math.ceil((100 * game.station.hp) / game.station.max), pad, by + 40, 12, amber);
      bar(pad, by + 47, 138, game.station.hp / game.station.max, amber);
    }
    const hpW = narrow ? 100 : tight ? 112 : 148;
    const hpX = w - pad - hpW - 55;
    const hpY = narrow ? 90 : by;
    function vital(name: string, y: number, v: number, total: number, ink: string) {
      text(name, hpX, y, 11, ink);
      text("%" + Math.ceil((v * 100) / total), hpX + hpW, y, 11, ink, "right");
      bar(hpX, y + 5, hpW, v / total, ink);
    }
    vital("KALKAN", hpY, game.shield, game.maxShield, aqua);
    vital("GÖVDE", hpY + 22, game.hull, game.maxHull, game.hull < game.maxHull * 0.4 ? red : white);
    if (!narrow) text(clock(game.time), cx, by, 12, white, "center");
    if (!narrow && game.messageTime > 0 && !game.coupling)
      text(game.message, cx, by + 22, 13, amber, "center");
    const tool = game.action === "scan" ? "Tara" : game.action === "collect" ? "Yükü al" : "Kurtar";
    let prompt = "";
    if (game.coupling) prompt = tool + "  ·  " + (touch ? "Tetiği basılı tut" : "Boşluk tuşunu basılı tut");
    else if (!game.assist) prompt = touch ? "Rotaya dönmek için hedefe dokun" : "E   /   Hedefe kilitlen";
    else if (game.guarded) prompt = "Önce kalkan avcılarını vur";
    else if (aim && hostile(aim))
      prompt = game.locked ? "Silah soğuyor" : touch ? "Ateş için tetiği basılı tut" : "BOŞLUK   /   Ateş et";
    else if (game.action === "return") prompt = "İstasyona yaklaşıyorsun";
    else if (game.action !== "protect" && game.action !== "clear" && game.action !== "boss")
      prompt = touch ? "62 metreye yaklaş, tetiği basılı tut" : "62 metreye yaklaş, boşluk tuşunu basılı tut";
    if (game.coupling) bar(cx - 89, cy + 46, 178, game.scan / game.linkTime, aqua);
    const below = touch && w < h ? h - 205 : h - (tight ? 53 : 80);
    if (prompt) {
      if (touch && w > h && w < 680)
        prompt = game.coupling
          ? tool + " · Basılı tut"
          : !game.assist
            ? "Rota ile kilitlen"
            : aim && hostile(aim)
              ? "Ateş et"
              : game.action === "return"
                ? "İstasyona dön"
                : "62 m yaklaş";
      const width = touch && w > h && w < 680 ? 158 : 286;
      ctx.fillStyle = "#06182be0";
      ctx.fillRect(cx - width / 2, below - 18, width, 26);
      text(prompt, cx, below, tight ? 11 : 12, game.coupling ? amber : white, "center");
    }
    const indicator = game.assist ? "ROTA KİLİTLİ" : "ELLE UÇUŞ";
    text(
      indicator + "    /    " + Math.round(Math.abs(game.speed)) + " m/s",
      cx,
      below + 28,
      11,
      aqua,
      "center",
    );
    bar(cx - 66, below + 35, 132, game.energy / 100, amber);
    if (!touch && !tight) {
      text(
        "W / SHIFT   Turbo      S   Fren      A D / Oklar   Yön      E   Rota      R   Hedef      Q   İyon " +
          (game.pulseTime > 0 ? Math.ceil(game.pulseTime) + " sn" : "hazır"),
        cx,
        h - 15,
        12,
        "#e0edf6",
        "center",
      );
    }
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
  }
  return {
    paint,
    pick(x: number, y: number) {
      return marks
        .slice()
        .reverse()
        .find((m) => Math.hypot(x - m.x, y - m.y) < 32)?.body;
    },
    clear() {
      ctx.clearRect(0, 0, w, h);
      marks = [];
    },
    resize(width: number, height: number) {
      w = width;
      h = height;
      const dpr = Math.min(devicePixelRatio, 2);
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    },
  };
}
