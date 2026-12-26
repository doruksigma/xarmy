// Story order is also the save-file order. Append chapters without renumbering.
export const systems = [
  { name: "Dünya", title: "Sessizlik", color: "#73e6fa", loc: "Alçak yörünge" },
  { name: "Mars", title: "Kül ve demir", color: "#ffab83", loc: "Deimos hattı" },
  { name: "Nivalis", title: "Buzun altında", color: "#a3daff", loc: "Güney kutbu" },
  { name: "Aurelia", title: "Halkanın gölgesi", color: "#f2c992", loc: "Cassini geçidi" },
  { name: "Umbra", title: "Son sinyal", color: "#cbafff", loc: "Tutulma kuşağı" },
] as const;

export type Action = "rescue" | "collect" | "protect" | "clear" | "scan" | "boss" | "return";
export const taskNames: Record<Action, string> = {
  rescue: "Kapsülleri kurtar",
  collect: "Yükleri topla",
  protect: "İstasyonu savun",
  clear: "Avcıları durdur",
  scan: "Veri aktarımı",
  boss: "Komuta gemisini durdur",
  return: "İstasyona dön",
};
type Stage = [Action, number];
function mission(title: string, text: string, par: number, ...steps: Stage[]) {
  return { title, text, par, steps };
}
export const missions = [
  mission(
    "İlk temas",
    "Atlas araştırma gemisi sessizliğe gömüldü. Dünya üzerindeki iki kurtarma kapsülünden hâlâ sinyal alıyoruz. Onları eve getir.",
    70,
    ["rescue", 2],
    ["return", 1],
  ),
  mission(
    "Kara kutu",
    "Kapsüller boştu. Atlas’ın kayıt cihazlarını enkazdan çıkar ve şifreli yayını çöz.",
    90,
    ["collect", 3],
    ["scan", 1],
    ["return", 1],
  ),
  mission(
    "İzinsiz giriş",
    "Kimlik sinyallerimizi kopyalayan insansız uçaklar sahaya girdi. Buluşma noktasını temizle.",
    95,
    ["clear", 3],
    ["rescue", 1],
    ["return", 1],
  ),
  mission(
    "Gece nöbeti",
    "Yüklerin içinde bir yıldız haritası bulduk. Mars geçidine güç verirken istasyonu koru.",
    120,
    ["protect", 4],
    ["collect", 2],
    ["return", 1],
  ),
  mission(
    "Pas fırtınası",
    "Kızıl tozun içinde Atlas’ın kopmuş bir anteni dönüyor. İki aktarıcıyı tara, avcıları atlat.",
    135,
    ["scan", 2],
    ["clear", 4],
    ["return", 1],
  ),
  mission(
    "Kayıp vardiya",
    "Madencilerden biri Atlas’ı gördüğünü söylüyor. Maden yüklerini ve mahsur kalan ekibi kurtar.",
    155,
    ["collect", 3],
    ["rescue", 3],
    ["return", 1],
  ),
  mission(
    "Demir yağmuru",
    "Avcılar istasyonu izliyor. İlk dalgayı durdur ve kalan vericiyi yeniden başlat.",
    150,
    ["protect", 5],
    ["scan", 1],
    ["return", 1],
  ),
  mission(
    "Bekçi",
    "Sinyal tek bir zırhlı gemiden dağılıyor. Savunmayı yar, denetleyiciyi vur ve frekans kayıtlarını kurtar.",
    170,
    ["clear", 3],
    ["boss", 1],
    ["scan", 2],
    ["collect", 2],
    ["return", 1],
  ),
  mission(
    "Beyaz iz",
    "Sinyal bir kurtarma çağrısıymış. Buz dünyasındaki üç vericiyi eşleştir.",
    160,
    ["scan", 3],
    ["collect", 2],
    ["return", 1],
  ),
  mission(
    "Kırılma",
    "Buzun ardında Atlas’ın tahliye filosu var. Kaçış yolunu aç ve herkesi istasyona taşı.",
    185,
    ["clear", 5],
    ["rescue", 4],
    ["return", 1],
  ),
  mission(
    "Soğuk depo",
    "Yolcuların oksijeni tükeniyor. Depoları boşalt ve yaşam destek birimini koru.",
    195,
    ["collect", 4],
    ["protect", 6],
    ["return", 1],
  ),
  mission(
    "Yankı",
    "Atlas’ın kaptanı kendi sesinin taklit edildiğini söylüyor. Sahte yayını bul ve kaynağını sustur.",
    205,
    ["scan", 2],
    ["boss", 1],
    ["rescue", 2],
    ["return", 1],
  ),
  mission(
    "Halkanın içi",
    "Uzun süredir kayıp olan bir kargo dizisi Aurelia’nın halkalarına sürüklenmiş. Geçiş anahtarlarını al.",
    180,
    ["collect", 5],
    ["clear", 6],
    ["return", 1],
  ),
  mission(
    "Dar geçit",
    "Atlas’a ulaşmak için önce aktarıcıları çalıştır. Enerji dalgası avcıları istasyona çekecek.",
    215,
    ["scan", 3],
    ["protect", 7],
    ["return", 1],
  ),
  mission(
    "Sessiz konvoy",
    "Mürettebatın ikinci yarısı burada. Çevreyi temizle, kapsülleri topla ve ekibi güvenli yere taşı.",
    230,
    ["clear", 6],
    ["rescue", 5],
    ["return", 1],
  ),
  mission(
    "İkiz muhafız",
    "Halkanın çıkışında iki denetleyici var. Uçuş kayıtlarını al ve her ikisini de devre dışı bırak.",
    240,
    ["collect", 2],
    ["boss", 2],
    ["return", 1],
  ),
  mission(
    "Gölge sınırı",
    "Atlas’ın izi Umbra’da son buluyor. Tutulma boyunca hareket eden yayın kaynaklarını bul.",
    235,
    ["scan", 3],
    ["clear", 8],
    ["return", 1],
  ),
  mission(
    "Karartma",
    "İstasyonun gücü kesildi. Yedek hücreleri topla ve onarım sonuna kadar savun.",
    255,
    ["collect", 5],
    ["protect", 9],
    ["return", 1],
  ),
  mission(
    "Yaşam belirtisi",
    "Kaptanın kapsülü sinyalin tam ortasında. Koruma filosunu dağıt ve son yolcuları al.",
    280,
    ["clear", 6],
    ["boss", 1],
    ["rescue", 4],
    ["return", 1],
  ),
  mission(
    "Şafak",
    "Kurtarma ağını ele geçiren iki çekirdeği sustur. Atlas’ın son yayınını Dünya’ya taşı.",
    320,
    ["protect", 6],
    ["scan", 2],
    ["boss", 2],
    ["return", 1],
  ),
];
export const survival = missions.length;
export const endless = mission(
  "Sonsuz nöbet",
  "Her dalgada daha fazla avcı gelir. İstasyonu ve gemini koru. Dalgalar arasında kısmi onarım yapılır.",
  0,
  ["protect", 4],
);
export const deep = survival + 1;
// A long-range sortie is stable across retries. Only a successful docking
// advances its index. No wall clock, server or second save is required.
export function sectors(id: number, route = 0) {
  return id === deep ? (route * 3 + 1) % systems.length : Math.floor(Math.min(id, missions.length - 1) / 4);
}
export function briefing(id: number, route = 0) {
  if (id !== deep) return missions[id] ?? endless;
  const stages: Stage[] = [];
  const variants: Action[][] = [
    ["collect", "clear", "scan"],
    ["scan", "protect", "rescue"],
    ["rescue", "collect", "clear", "scan"],
    ["protect", "collect", "boss", "rescue"],
    ["scan", "clear", "rescue", "protect", "collect"],
  ];
  const plan = variants[route % variants.length];
  const tier = Math.min(4, Math.floor(route / 5));
  for (let i = 0; i < plan.length; i++) {
    const task = plan[i];
    const count = (Math.imul(route + 1, 2654435761) >>> (i * 3)) % 3;
    const amount =
      task === "boss"
        ? 1
        : task === "scan"
          ? 2 + count
          : task === "protect" || task === "clear"
            ? 4 + count + tier
            : 3 + count;
    stages.push([task, amount]);
  }
  const text = [
    "Güneş fırtınası kalkanın dolmasını yavaşlatıyor.",
    "Soğuk hat boyunca turbo iki kat enerji harcıyor.",
    "Sinyal kesintisi iyon darbesinin bekleme süresini uzatıyor.",
  ][route % 3];
  return mission(
    "Keşif uçuşu " + (route + 1),
    text + " Her yeni hedef için E veya Rota ile kilitlen. Dönüşte sonraki uçuş açılır.",
    plan.length * 64,
    ...stages,
    ["return", 1],
  );
}
export const upgrades = [
  ["Gövde", "Her kademede 25 gövde puanı"],
  ["Kalkan", "Her kademede 15 kalkan puanı"],
  ["Darbe topu", "Atış başına 4 ek hasar"],
  ["İtki", "Daha yüksek hız ve daha uzun turbo"],
  ["İyon dalgası", "Daha kısa bekleme ve daha geniş etki"],
] as const;
export const maxLevel = 5;
export const price = (level: number) => 100 + level * 55;
export type RecordEntry = { stars: number; time: number };
export type Pilot = {
  levels: number[];
  credits: number;
  log: RecordEntry[];
  wave: number;
  kills: number;
  rescued: number;
  route: number;
};
export const fresh = (): Pilot => ({
  levels: upgrades.map(() => 0),
  credits: 0,
  log: [],
  wave: 0,
  kills: 0,
  rescued: 0,
  route: 0,
});
const key = "xarmy:orbit:v1";
const count = (n: unknown) => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
export function loadPilot(): Pilot {
  try {
    const pilot: Pilot = JSON.parse(localStorage.getItem(key) ?? "{}");
    pilot.route ??= 0;
    if (
      [pilot.route, pilot.credits, pilot.wave, pilot.kills, pilot.rescued].every(count) &&
      Array.isArray(pilot.levels) &&
      pilot.levels.length === upgrades.length &&
      pilot.levels.every((v) => count(v) && v <= maxLevel) &&
      Array.isArray(pilot.log) &&
      pilot.log.length <= missions.length &&
      pilot.log.every((r) => count(r.stars) && r.stars >= 1 && r.stars <= 3 && count(r.time))
    )
      return pilot;
  } catch {}
  return fresh();
}
export function savePilot(pilot: Pilot) {
  try {
    localStorage.setItem(key, JSON.stringify(pilot));
    return true;
  } catch {
    return false;
  }
}
export function improve(p: Pilot, slot: number) {
  const level = p.levels[slot];
  if (!count(level) || level >= maxLevel || p.credits < price(level)) return p;
  return { ...p, credits: p.credits - price(level), levels: p.levels.map((l, i) => l + Number(i === slot)) };
}
export type Result = {
  id: number;
  win: boolean;
  time: number;
  hull: number;
  kills: number;
  rescued: number;
  wave: number;
};
export function reward(p: Pilot, result: Result) {
  const { id, win, hull, kills, rescued, wave } = result;
  const time = Math.ceil(result.time);
  const stars = win ? 1 + Number(time <= briefing(id, p.route).par) + Number(hull >= 0.7) : 0;
  const log = p.log.slice();
  const old = log[id];
  if (win && id <= log.length && id < survival)
    log[id] = { stars: Math.max(old?.stars ?? 0, stars), time: Math.min(old?.time ?? Infinity, time) };
  const credits = win ? (old ? 50 : 155 + sectors(id) * 21) + 30 * stars : id === survival ? wave * 50 : 0;
  return {
    credits,
    stars,
    pilot: {
      ...p,
      log,
      route: p.route + Number(id === deep && win),
      wave: Math.max(wave, p.wave),
      credits: p.credits + credits,
      kills: p.kills + kills,
      rescued: p.rescued + rescued,
    },
  };
}
