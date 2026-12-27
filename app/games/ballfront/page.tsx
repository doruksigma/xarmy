import type { Metadata } from "next";
import styles from "./game.module.css";

const title = "Ballfront 1936 – World Conquest";
const description =
  "1936 Avrupa’sında 35 ülkeden birini seç ve 9.365 kara bölgesi için mücadele et. Kara, hava ve deniz kuvvetlerini yönet, sınırlarını koru ve ittifaklar kur.";

export const metadata: Metadata = {
  title: title + " · XARMY",
  description,
};

export default function BallfrontPage() {
  return (
    <section className={styles.stage} data-ballfront-stage="" aria-labelledby="ballfront-title">
      <h1 className="sr-only" id="ballfront-title">{title}</h1>
      <p className="sr-only" id="ballfront-controls">
        Karakteri WASD veya hareket koluyla yürüt. Sağ fare tuşunu basılı
        tutup sürükleyerek etrafa bak. Shift ile koş, boşlukla zıpla.
        M ile taktik haritayı aç veya karaktere dön.
        Haritayı sağ fare tuşuyla veya dokunarak sürükle. Birliğini seç ve
        hareket edeceği yere dokun. Sarı oklar yürüyüş rotasını gösterir.
        Seçim yokken toprağa dokunarak diplomasiyi aç. Mobilde yatay oyna. Tam ekran düğmesi
        oyun çubuğunda ve ana menüde bulunur.
      </p>
      <iframe
        className={styles.frame}
        title={title}
        src="/ballfront/index.html"
        aria-describedby="ballfront-controls"
        allow="autoplay; clipboard-write; fullscreen"
        allowFullScreen
      />
    </section>
  );
}
