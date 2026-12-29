import type { Metadata } from "next";
import styles from "./game.module.css";

const title = "Ballfront 1936 – World Conquest";
const description =
  "1936’da Avrupa veya Dünya seferini seç. 1945’e uzanan tarihsel olaylarda karar al, ittifaklar kur, kara, hava ve deniz kuvvetlerini yönet.";

export const metadata: Metadata = {
  title: title + " · XARMY",
  description,
};

export default function BallfrontPage() {
  return (
    <section className={styles.stage} data-ballfront-stage="" aria-labelledby="ballfront-title">
      <h1 className="sr-only" id="ballfront-title">{title}</h1>
      <p className="sr-only" id="ballfront-controls">
        Haritayı sağ fare tuşuyla veya tek parmakla sürükle.
        Fare tekerleğiyle ya da iki parmakla yakınlaştır. Birliğini seç ve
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
