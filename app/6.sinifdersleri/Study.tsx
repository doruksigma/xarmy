"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { count, root, type Course } from "./courses";
import { empty, read, save, type Mark, type Progress } from "./progress";
import type { Question } from "./questions/types";
import styles from "./lessons.module.css";

function Prompt({ q }: { q: Question }) {
  return <>
    {q.passage && <blockquote className={styles.passage}>{q.passage}</blockquote>}
    {q.figure && <figure className={styles.figure}>{q.figure}</figure>}
    <p className={styles.prompt}>{q.prompt}</p>
  </>;
}

function Worksheet({ course, questions }: { course: Course; questions: Question[] }) {
  return (
    <div className={styles.print} aria-hidden="true">
      <h1>6. Sınıf {course.title} · 1. Dönem 2. Yazılı</h1>
      <p>{course.scenario}. Senaryo · Açık uçlu çalışma soruları · Ad soyad ____________________</p>
      {questions.map((q, i) => <section key={i}>
        <strong>{i + 1}. soru · {q.topic}</strong>
        <Prompt q={q}/>
        <div className={styles.lines} />
      </section>)}
      <h2>Örnek cevaplar · {course.title}</h2>
      {questions.map((q, i) => <p key={i}><b>{i + 1}.</b> {q.answer}</p>)}
    </div>
  );
}

export default function Study({ course, questions }: { course: Course; questions: Question[] }) {
  const [work, setWork] = useState(empty);
  const [ready, setReady] = useState(false);
  const [warning, setWarning] = useState("");
  const [revealed, reveal] = useState(false);
  const [finished, finish] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const nav = useRef<HTMLHeadingElement>(null);
  const solution = useRef<HTMLElement>(null);

  useEffect(() => {
    try { setWork(read(course.id)); }
    catch { setWarning("Eski çalışma okunamadı. Bu sayfada çalışmaya devam edebilirsin."); }
    setReady(true);
  }, [course.id]);

  function update(next: Progress) {
    setWork(next);
    try { save(course.id, next); setWarning(""); }
    catch { setWarning("Bu tarayıcı yanıtlarını kaydedemedi. Sayfadan ayrılırsan değişikliklerin kaybolabilir."); }
  }

  const index = work.current;
  const q = questions[index];
  const done = work.marks.filter(mark => mark === "done").length;
  const review = work.marks.filter(mark => mark === "review").length;
  const checked = done + review;
  const draft = work.drafts[index];

  function go(next: number) {
    finish(next === count);
    reveal(false);
    if (next < count) update({ ...work, current: next });
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView({ block: "start" });
  }

  function mark(status: Mark) {
    const marks = [...work.marks];
    marks[index] = marks[index] === status ? null : status;
    update({ ...work, marks });
  }

  function write(text: string) {
    const drafts = [...work.drafts];
    drafts[index] = text;
    update({ ...work, drafts });
  }

  return <div style={{ "--accent": course.color } as CSSProperties}>
    <div className={styles.study}>
      <div className={styles.topRow}>
        <Link href={root}>← Tüm dersler</Link>
        <button onClick={() => window.print()}>
          <svg width="17" height="17" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round">
            <path d="M6 8V3h12v5m0 10h3V8H3v10h3m0-4h12v7H6zM16 11h2"/>
          </svg>Yazdır / PDF
        </button>
      </div>
      <header className={styles.studyHead}>
        <h1 tabIndex={-1} ref={heading}>{course.title}</h1>
        <p>6. sınıf · 1. dönem 2. yazılı · {course.scenario}. senaryo</p>
      </header>
      {warning && <p role="alert" className={styles.warning}>{warning}</p>}
      <div className={styles.layout}>
        {!ready ? <p role="status">Çalışman açılıyor…</p> : finished ? (
          <section className={styles.paper}>
            <p className={styles.kicker}>ÇALIŞMA ÖZETİ</p>
            <h2 className={styles.result}>{checked === count ? "Tüm soruları değerlendirdin." : checked + " soruyu değerlendirdin."}</h2>
            <p className={styles.summaryText}>Tamamlanan {done} · Tekrar edilecek {review} · İşaretlenmemiş {count - checked}</p>
            <div className={styles.buttons}>
              {review > 0 && <button className={styles.primary} onClick={() => go(work.marks.indexOf("review"))}>Tekrar edilecekleri aç</button>}
              {checked < count && <button onClick={() => go(work.marks.indexOf(null))}>İşaretlenmemiş soruya git</button>}
              <Link href={root}>Derslere dön</Link>
              <button onClick={() => {
                if (window.confirm(course.title + " için tüm yanıt ve işaretlerin silinecek. Baştan başlamak istiyor musun?")) {
                  update(empty()); finish(false); reveal(false);
                }
              }}>Baştan başla</button>
            </div>
          </section>
        ) : (
          <article className={styles.paper}>
            <div className={styles.paperHead} aria-live="polite">
              <span>Soru {index + 1} / {count}</span>
              <span>{q.topic}</span>
            </div>
            <Prompt q={q}/>
            <label htmlFor="answer" className={styles.label}>Cevabın</label>
            <textarea id="answer" rows={q.code === "T.Y.6.7" ? 6 : 3}
              value={draft} maxLength={5000} onChange={e => write(e.target.value)}
              placeholder="Cevabını buraya yazabilir veya defterinde çözebilirsin." />
            <div className={styles.buttons}>
              <button className={styles.primary} aria-expanded={revealed} aria-controls="solution" onClick={() => {
                reveal(!revealed);
                if (!revealed) requestAnimationFrame(() => solution.current?.scrollIntoView({ block: "nearest" }));
              }}>{revealed ? "Cevabı gizle" : "Cevabı göster"}</button>
              <button aria-pressed={work.marks[index] === "review"} onClick={() => mark("review")}>Tekrar çalışacağım</button>
            </div>
            <section ref={solution} id="solution" hidden={!revealed} className={styles.solution}>
              <h2>Örnek cevap</h2>
              <p>{q.answer}</p>
              <button aria-pressed={work.marks[index] === "done"} onClick={() => mark("done")}>
                {work.marks[index] === "done" ? "✓ Tamamlandı" : "Tamamladım"}
              </button>
            </section>
            <div className={styles.turn}>
              <button disabled={index === 0} onClick={() => go(index - 1)}>← Önceki</button>
              <button className={styles.jump} onClick={() => {
                nav.current?.focus({ preventScroll: true });
                nav.current?.scrollIntoView({ block: "start" });
              }}>Sorular</button>
              <button onClick={() => go(index + 1)}>{index + 1 === count ? "Özeti gör" : "Sonraki"} →</button>
            </div>
          </article>
        )}
        <aside className={styles.navigator}>
          <h2 ref={nav} tabIndex={-1}>Sorular <span>{checked} / {count}</span></h2>
          <div className={styles.track}><span style={{ width: (checked / count * 100) + "%" }}/></div>
          <div className={styles.numbers}>
            {questions.map((question, i) => {
              const status = work.marks[i];
              const description = status === "done" ? "tamamlandı" : status === "review" ? "tekrar" : work.drafts[i] ? "taslak" : "işaretlenmedi";
              return <button key={i} aria-current={i === index && !finished ? "step" : undefined}
                aria-label={`Soru ${i+1}, ${question.topic}, ${description}`} title={question.topic}
                data-status={status || (work.drafts[i] ? "draft" : undefined)}
                disabled={!ready} onClick={() => go(i)}>{i + 1}</button>;
            })}
          </div>
          <div className={styles.legend}>
            <span>Tamamlandı</span><span>Tekrar</span><span>Taslak</span>
          </div>
          {!finished && <button disabled={!ready} className={styles.overview} onClick={() => go(count)}>Çalışma özeti</button>}
          <details className={styles.distribution}>
            <summary>Konu dağılımı</summary>
            {Array.from(new Set(questions.map(item => item.code))).map(code => {
              const items = questions.filter(item => item.code === code);
              return <p key={code}><span>{code} · {items.length} soru</span>{Array.from(new Set(items.map(item => item.topic))).join(", ")}</p>;
            })}
          </details>
        </aside>
      </div>
    </div>
    <Worksheet course={course} questions={questions}/>
  </div>;
}
