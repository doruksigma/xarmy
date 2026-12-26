import type { Metadata } from "next";
import Game from "./Game";

export const metadata: Metadata = {
  title: "Yörünge · Son Sinyal | XARMY",
  description:
    "Kestrel 07 ile beş gezegende kayıp Atlas mürettebatını ara. Yirmi görevi tamamla, gemini geliştir ve istasyonu savun.",
};
export default function OrbitPage() {
  return <Game />;
}
