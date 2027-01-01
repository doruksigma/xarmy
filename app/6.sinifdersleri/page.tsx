import type { Metadata } from "next";
import { courses, count } from "./courses";
import CourseCards from "./CourseCards";
import styles from "./lessons.module.css";

export const metadata: Metadata = {
  title: "6. Sınıf Dersleri · 1. Dönem 2. Yazılı | XARMY",
  description: "Matematik, Fen Bilimleri, Türkçe, Sosyal Bilgiler ve Din Kültürü ve Ahlak Bilgisi için 150 özgün açık uçlu soru ve açıklamalı örnek cevaplar.",
};

export default function Lessons() {
  return (
    <section className={styles.hub}>
      <div className={styles.hero}>
        <p className={styles.kicker}>1. DÖNEM <span>/</span> 2. YAZILI</p>
        <h1>6. Sınıf <span>Dersleri
          <svg aria-hidden="true" viewBox="0 0 234 17" fill="none">
            <path d="M3 14Q77 -1 230 7Q143 7 79 14" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span></h1>
        <p className={styles.lead}>Dersini seç, cevabını yaz ve örnek çözümle karşılaştır.</p>
        <div className={styles.summary}>
          <strong>{courses.length} ders</strong><span>{courses.length * count} soru</span>
          <span>{courses.reduce((total, c) => total + c.illustrated, 0)} şekilli soru</span><span>Orta-üst düzey</span>
        </div>
      </div>
      <CourseCards />
      <div className={styles.note}>
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="1.8">
          <circle cx="12" cy="12" r="9"/><path d="M12 10v7M12 7v1"/>
        </svg>
        <p>Bu özgün çalışma soruları, yazılı senaryolarındaki konu dağılımına göre hazırlandı. Yanıtların ve işaretlerin yalnızca bu tarayıcıda saklanır.</p>
      </div>
    </section>
  );
}
