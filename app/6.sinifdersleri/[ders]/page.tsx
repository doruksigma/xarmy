import { notFound } from "next/navigation";
import { courses, type Course } from "../courses";
import type { Question } from "../questions/types";
import Study from "../Study";

const banks: Record<Course["id"], () => Promise<Question[]>> = {
  matematik: () => import("../questions/matematik").then(m => m.matematik),
  fen: () => import("../questions/fen").then(m => m.fen),
  sosyal: () => import("../questions/sosyal").then(m => m.sosyal),
  turkce: () => import("../questions/turkce").then(m => m.turkce),
  din: () => import("../questions/din").then(m => m.din),
};

export function generateStaticParams() {
  return courses.map(course => ({ ders: course.id }));
}

type Params = { params: Promise<{ ders: string }> };

async function getCourse({ params }: Params) {
  const { ders } = await params;
  return courses.find(course => course.id === ders) ?? notFound();
}

export async function generateMetadata(props: Params) {
  const course = await getCourse(props);
  return { title: "6. Sınıf " + course.title + " · 1. Dönem 2. Yazılı | XARMY" };
}

export default async function CoursePage(props: Params) {
  const course = await getCourse(props);
  const questions = await banks[course.id]();
  return <Study key={course.id} course={course} questions={questions} />;
}
