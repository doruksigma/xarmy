import type { Metadata } from "next";
import BallfrontFrame from "./BallfrontFrame";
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
        3D haritada sol fare tuşuyla sürükleyerek gez, sağ fare tuşuyla 3D açıyı döndür,
        fare tekerleğiyle yakınlaştır. Klavyede WASD veya ok tuşlarıyla ya da ekrandaki
        yön düğmeleriyle hareket et. Üst çubuktan beyaz karakteri açıp kapatabilir veya
        M ile 2D haritaya geçebilirsin. Asker kutusundan manuel, artı düğmesiyle otomatik
        asker üretimi başlatabilirsin.
      </p>
      <BallfrontFrame
        className={styles.frame}
        title={title}
        describedBy="ballfront-controls"
      />
    </section>
  );
}
