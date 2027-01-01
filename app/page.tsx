import Link from "next/link";
import styles from "./home.module.css";

const games = [
  {
    id: "dragon" as const,
    href: "/games/bogaz-ejderhasi",
    eyebrow: "3D EJDERHA & İSTANBUL SAVAŞI · YENİ",
    name: "Boğaz Ejderhası",
    description:
      "İstanbul Boğazı’nda Blender 3B ejderhanla istediğin irtifaya yüksel. Mavi vs Kırmızı A–G bayrak savaşında tank, jet ve uçaksavar ordularını alevinle yak; 🔨 çekiçle savaşı durdurup yeni birlikler ekle.",
    tags: ["Blender 3B & HDR Bloom", "Mavi vs Kırmızı A–G", "🔨 Birlik Ekleme"],
    action: "Boğaza havalan",
  },
  {
    id: "orbit" as const,
    href: "/games/orbit",
    eyebrow: "UZAY MACERASI · TEK OYUNCULU",
    name: "Yörünge · Son Sinyal",
    description:
      "Kayıp Atlas mürettebatını bul. Beş gezegende kurtarma uçuşlarına çık, avcıları atlat ve gemini geliştir.",
    tags: ["3D uçuş", "20 görev", "Sonsuz savunma"],
    action: "Yörüngeye çık",
  },
  {
    id: "battle" as const,
    href: "/play",
    eyebrow: "AKSİYON · TEK OYUNCULU",
    name: "Battle Royale",
    description:
      "Paraşütle in, ekipmanını topla. Daralan alanda botlara karşı hayatta kalan son kişi ol.",
    tags: ["3D dünya", "23 bot", "Dokunmatik kontrol"],
    action: "Arenaya atla",
  },
  {
    id: "hide" as const,
    href: "/games/color-hide",
    eyebrow: "SAKLAMBAÇ · 2–5 ARKADAŞ",
    name: "Color Hide 3D",
    description:
      "Rengini çevrene uydur, gözden kaybol. Arkadaşlarınla aynı odaya gir; yakalanırsan ebe ol.",
    tags: ["Online odalar", "3 harita", "Telefon & bilgisayar"],
    action: "Odaya katıl",
  },
  {
    id: "europa" as const,
    href: "/games/europa-war",
    eyebrow: "BÜYÜK STRATEJİ · TEK OYUNCULU",
    name: "Europa War",
    description:
      "1936’da ülkenin başına geç. Ordunu, ekonomini ve diplomasini yönet; tarihin yönünü değiştir.",
    tags: ["Ülke yönetimi", "Yerel kayıt", "Dokunmatik harita"],
    action: "Ülkeni seç",
  },
  {
    id: "chess" as const,
    href: "/games/chess",
    eyebrow: "SATRANÇ · BOT & ONLINE",
    name: "Satranç Arenası",
    description:
      "Arkadaşınla karşılaş veya bota meydan oku. Eğitmenle çalış, maçtan sonra hamlelerini incele.",
    tags: ["Oda koduyla oyna", "Yapay zekâ eğitmeni", "Maç analizi"],
    action: "Tahtaya geç",
  },
  {
    id: "front" as const,
    href: "/games/dot-front",
    eyebrow: "STRATEJİ · BOT & ONLINE",
    name: "Dot Front",
    description:
      "50 şehirli cephede 10.000 kişilik ordularını yönet. Her şehirden yeni ordular çıkar; botla veya oda koduyla arkadaşınla savaş.",
    tags: ["Her şehirde üretim", "Oda koduyla oyna", "Yerel kayıt"],
    action: "Cepheye git",
  },
  {
    id: "ballfront" as const,
    href: "/games/ballfront",
    eyebrow: "COUNTRYBALL STRATEJİ · 3D",
    name: "Ballfront 1936",
    description:
      "Avrupa (35 ülke) veya Dünya (93 ülke) haritasında sefere çık. Countryball ordularını yönet, düşmanı kuşat ve WASD beyaz karakterinle dünyayı gez.",
    tags: ["Avrupa & Dünya haritası", "Otomatik asker & Diplomasi", "WASD beyaz karakter"],
    action: "Sefere başla",
  },
];

export default function HomePage() {
  return (
    <div className={styles.home}>
      <section className={styles.hero} aria-labelledby="home-title">
        <div>
          <p className={styles.eyebrow}>
            <span /> XARMY OYUN KOLEKSİYONU
          </p>
          <h1 id="home-title">
            Bir dünya seç.
            <br />
            <span>Oyuna kendini kat.</span>
          </h1>
          <p className={styles.intro}>
            Bir sonraki hamlen, son saklanma yerin ya da yeni cephen.
            <br className={styles.desktopBreak} /> Tarayıcından aç, kendi
            tarzında oyna.
          </p>
          <div className={styles.actions}>
            <a className={styles.heroAction} href="#oyunlar">
              Oyunları keşfet <span aria-hidden="true">↓</span>
            </a>
            <Link href="/6.sinifdersleri" className={styles.lessonLink} prefetch={false}>
              <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
                <path d="M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5Q17 3 12 6Zm0 0v14"/>
              </svg>
              6. Sınıf Dersleri
            </Link>
          </div>
        </div>
        <div className={styles.heroNote}>
          <span className={styles.heroMark} aria-hidden="true">
            X
          </span>
          <span>
            Sekiz farklı deneyim.
            <br />
            <strong>Tek bir arena.</strong>
          </span>
        </div>
      </section>
      <section
        id="oyunlar"
        className={styles.collection}
        aria-labelledby="collection-title"
      >
        <div className={styles.collectionHeading}>
          <h2 id="collection-title">Oyunlar</h2>
          <span>01 — {String(games.length).padStart(2, "0")}</span>
        </div>
        <div className={styles.grid}>
          {games.map((game) => (
            <Link
              prefetch={game.id === "dragon" || game.id === "orbit" || game.id === "front" || game.id === "ballfront" ? false : undefined}
              key={game.id}
              href={game.href}
              className={`${styles.card} ${styles[game.id]}`}
            >
              <div className={styles.artwork}>
                <span className={styles.artworkArrow} aria-hidden="true">
                  ↗
                </span>
              </div>
              <div className={styles.cardBody}>
                <p className={styles.cardEyebrow}>{game.eyebrow}</p>
                <h3>{game.name}</h3>
                <p className={styles.description}>{game.description}</p>
                <ul className={styles.tags}>
                  {game.tags.map((tag) => (
                    <li key={tag}>{tag}</li>
                  ))}
                </ul>
                <span className={styles.cardAction}>
                  {game.action} <span aria-hidden="true">→</span>
                </span>
              </div>
            </Link>
          ))}
        </div>
      </section>
      <aside className={styles.bottomNote}>
        <div>
          <strong>Arkadaşlarınla aynı arenada.</strong>
          <p>
            Satranç ve Color Hide’da oda kodunu paylaşarak birlikte
            oynayabilirsin.
          </p>
        </div>
        <Link href="/games/color-hide">
          Bir oda oluştur <span aria-hidden="true">↗</span>
        </Link>
      </aside>
    </div>
  );
}
