import type { Metadata } from "next";
import styles from "./game.module.css";

const title = "Ballfront 1936 – World Conquest";
const description =
  "1936 Avrupa’sında 35 ülkeden birini seç. Kara, hava ve deniz kuvvetlerini yönet, sınırlarını koru ve ittifaklar kur.";

export const metadata: Metadata = {
  title: title + " · XARMY",
  description,
};

export default function BallfrontPage() {
  return (
    <section aria-labelledby="ballfront-title">
      <h1 className="sr-only" id="ballfront-title">{title}</h1>
      <p className="sr-only" id="ballfront-controls">
        Haritayı WASD tuşlarıyla veya sürükleyerek kaydır. Fare tekerleğiyle
        ya da iki parmakla yakınlaştır. Birliğini seç ve hareket edeceği yere dokun.
        Karakter düğmesi veya V ile yürüyüşe geç. WASD veya hareket koluyla
        yürü, kamerayı sürükleyerek döndür. Esc ile haritaya dön.
      </p>
      <iframe
        className={styles.frame}
        title={title}
        src="/ballfront/index.html"
        aria-describedby="ballfront-controls"
        allow="autoplay; clipboard-write"
        allowFullScreen
      />
    </section>
  );
}
