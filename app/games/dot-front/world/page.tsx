import type { Metadata } from "next";
import WorldEntry from "./entry";

export const metadata: Metadata = {
  title: "Dot Front · Dünya Seferi 1936 · Xarmy",
  description: "1936 dünya haritasında ülkeni seç, diplomasiyle savaş ilan et ve ordularını taarruz planlarıyla yönet.",
};

export default function WorldPage() { return <WorldEntry />; }
