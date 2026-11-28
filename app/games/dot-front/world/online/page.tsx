import type { Metadata } from "next";
import WorldOnlineEntry from "../online-entry";

export const metadata: Metadata = {
  title: "Dot Front · Çevrim İçi Dünya Seferi · Xarmy",
  description: "92 ülkeden birini seç ve arkadaşınla oda kodu üzerinden 1936 dünya haritasında iki oyunculu strateji seferine başla.",
};

export default function WorldOnlinePage() { return <WorldOnlineEntry />; }
