import { count, type Course } from "./courses";

export type Mark = "review" | "done";
export type Progress = {
  current: number;
  drafts: string[];
  marks: (Mark | null)[];
};

export function empty(): Progress {
  return { current: 0, drafts: Array(count).fill(""), marks: Array(count).fill(null) };
}

const key = (id: Course["id"]) => "xarmy:6s:2026-27:1-2:v1:" + id;

export function read(id: Course["id"]): Progress {
  const data = localStorage.getItem(key(id));
  if (!data) return empty();
  const p = JSON.parse(data);
  if (!Number.isInteger(p?.current) || p.current < 0 || p.current >= count ||
      !Array.isArray(p.marks) || p.marks.length !== count ||
      !p.marks.every((x: unknown) => x === "review" || x === "done" || x === null) ||
      !Array.isArray(p.drafts) || p.drafts.length !== count ||
      !p.drafts.every((x: unknown) => typeof x === "string")) {
    throw new Error("Geçersiz kayıt");
  }
  return p;
}

export function save(id: Course["id"], progress: Progress) {
  localStorage.setItem(key(id), JSON.stringify(progress));
}
