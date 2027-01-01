export const courses = [
  { id: "matematik", title: "Matematik", scenario: 4, illustrated: 20, color: "#c0a4ff" },
  { id: "fen", title: "Fen Bilimleri", scenario: 4, illustrated: 20, color: "#65e6cf" },
  { id: "sosyal", title: "Sosyal Bilgiler", scenario: 4, illustrated: 0, color: "#80caff" },
  { id: "turkce", title: "Türkçe", scenario: 1, illustrated: 0, color: "#ff9685" },
  { id: "din", title: "Din Kültürü ve Ahlak Bilgisi", scenario: 4, illustrated: 20, color: "#ffce72" },
] as const;

export type Course = (typeof courses)[number];
export const root = "/6.sinifdersleri";
export const count = 30;
