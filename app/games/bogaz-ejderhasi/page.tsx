import type { Metadata } from "next";
import styles from "./game.module.css";

const title = "Boğaz Ejderhası – İstanbul Savaşı";
const description =
  "İstanbul Boğazı’nda Blender 3B ejderhanla uç, Mavi vs Kırmızı A–G bayrak savaşında orduları ejderha ateşinle yak, çekiç menüsüyle savaşı durdurup yeni birlikler ekle.";

export const metadata: Metadata = {
  title: title + " · XARMY",
  description,
};

export default function BogazEjderhasiPage() {
  return (
    <section className={styles.stage} aria-labelledby="dragon-title">
      <h1 className="sr-only" id="dragon-title">{title}</h1>
      <iframe
        src="/bogaz-ejderhasi.html"
        className={styles.frame}
        title={title}
        allow="autoplay; fullscreen"
        allowFullScreen
      />
    </section>
  );
}
