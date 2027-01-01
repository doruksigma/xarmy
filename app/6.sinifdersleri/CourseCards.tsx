"use client";

import Link from "next/link";
import { useEffect, useState, type CSSProperties } from "react";
import { count, courses, root } from "./courses";
import { read } from "./progress";
import Art from "./Art";
import styles from "./lessons.module.css";

export default function CourseCards() {
  const [progress, setProgress] = useState<number[]>([]);
  useEffect(() => {
    function sync() {
      setProgress(courses.map(c => {
        try { return read(c.id).marks.filter(Boolean).length; }
        catch { return 0; }
      }));
    }
    sync();
    window.addEventListener("pageshow", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("pageshow", sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  return (
    <nav aria-label="Ders seçimi" className={styles.cards}>
      {courses.map((c, i) => (
        <Link href={root + "/" + c.id} prefetch={false} key={c.id} className={styles.card}
          style={{ "--accent": c.color } as CSSProperties}>
          <div className={styles.art}><Art id={c.id}/></div>
          <div className={styles.content}>
            <p className={styles.scenario}>{c.scenario}. Senaryo</p>
            <h2>{c.title}</h2>
            <p className={styles.amount}>{count} soru{c.illustrated ? " · 20 şekilli" : " · Metinli"}</p>
            <span className={styles.track}><span style={{ width: ((progress[i] || 0) / count * 100) + "%" }}/></span>
            <span className={styles.enter}>
              {progress[i] ? (progress[i] === count ? "Tekrar et" : "Devam et · " + progress[i] + "/" + count) : "Başla"}
              <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4 12h16m-7-7 7 7-7 7"/>
              </svg>
            </span>
          </div>
        </Link>
      ))}
    </nav>
  );
}
