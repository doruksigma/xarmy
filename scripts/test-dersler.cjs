/* eslint-disable @typescript-eslint/no-require-imports -- This CommonJS runner loads the temporary CommonJS build. */
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { mkdtempSync, readdirSync, rmSync } = require("node:fs");
const path = require("node:path");
const { renderToStaticMarkup } = require("react-dom/server");

const root = path.resolve(__dirname, "..");
const source = path.join(root, "app", "6.sinifdersleri");

// The six-question distributions repeat five times. Science has eight equally
// weighted outcomes, so 30 questions cover three full rounds and six more.
const expected = {
  matematik: { "MAT.6.1.5": 10, "MAT.6.1.6": 5, "MAT.6.1.7": 10, "MAT.6.1.8": 5 },
  fen: {
    "FB.6.2.1": 4, "FB.6.3.1": 4, "FB.6.3.2": 4, "FB.6.3.3": 4,
    "FB.6.3.4": 4, "FB.6.3.6": 4, "FB.6.3.8": 3, "FB.6.4.1": 3,
  },
  sosyal: { "SB.6.2.1": 5, "SB.6.2.2": 10, "SB.6.2.3": 10, "SB.6.3.1": 5 },
  turkce: { "T.O.6.5": 5, "T.O.6.6": 5, "T.O.6.10": 5, "T.O.6.16": 5, "T.Y.6.7": 5, "T.Y.6.21": 5 },
  din: { "6.1.2": 5, "6.1.4": 5, "6.2.1": 5, "6.2.3": 10, "6.2.4": 5 },
};
const illustrated = new Set(["matematik", "fen", "din"]);
const prompts = new Set();
const descriptions = new Set();

function unique(set, value, message) {
  const key = value.normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase("tr");
  assert(key && !set.has(key), message);
  set.add(key);
}

function checkFigure(element, where) {
  // Render components too, not just literal <svg> elements.
  const svg = renderToStaticMarkup(element);
  const tag = svg.match(/^<svg\b[^>]*>/)?.[0] ?? "";
  assert.match(tag, / role="img"/, where);
  assert.match(tag, / viewBox="0 0 [1-9]\d* [1-9]\d*"/, where);
  assert.match(svg, /<(?:path|line|rect|circle|ellipse|polygon|polyline)\b/, where);
  assert.doesNotMatch(svg, /NaN|Infinity/, where);
  const alt = tag.match(/ aria-label="([^"]+)"/)?.[1] ?? "";
  unique(descriptions, alt, where + " · Eksik veya tekrarlanan şekil açıklaması");
}

function checkCourse(course, questions) {
  const { id, title } = course;
  const figureCount = illustrated.has(id) ? 20 : 0;
  assert.equal(course.scenario, id === "turkce" ? 1 : 4, title);
  assert.equal(course.illustrated, figureCount, title);
  assert.equal(questions.length, 30, title);
  assert.equal(questions.filter(q => q.figure).length, figureCount, title);
  const distribution = {};
  questions.forEach((q, index) => {
    const where = title + " · Soru " + (index + 1);
    assert(q.topic.trim(), where);
    unique(prompts, q.prompt, where + " · Eksik veya tekrarlanan soru");
    assert(q.answer.trim().split(/\s+/).length >= 6 && q.answer.trim() !== q.prompt.trim(),
      where + " · Açıklamalı cevap bekleniyor");
    if (id === "turkce" || q.passage !== undefined) assert(q.passage?.trim(), where);
    if (q.figure) checkFigure(q.figure, where);
    distribution[q.code] = (distribution[q.code] ?? 0) + 1;
  });
  assert.deepEqual(distribution, expected[id], title + " · Kazanım dağılımı");
  console.log(`✓ ${title} · Senaryo ${course.scenario} · 30 soru · ${figureCount} şekil`);
}

const output = mkdtempSync(path.join(root, "node_modules", ".dersler-tests-"));
try {
  const inputs = path.join(source, "questions");
  const sources = readdirSync(inputs)
    .filter(file => /\.tsx?$/.test(file))
    .map(file => path.join(inputs, file));
  execFileSync(process.execPath, [
    require.resolve("typescript/bin/tsc"),
    "--outDir", output, "--rootDir", source,
    "--module", "commonjs", "--target", "ES2022", "--jsx", "react-jsx",
    "--moduleResolution", "node", "--esModuleInterop", "--skipLibCheck", "--strict",
    path.join(source, "courses.ts"), ...sources,
  ], { cwd: root, stdio: "inherit" });

  const { courses, count } = require(path.join(output, "courses.js"));
  assert.equal(count, 30);
  assert.deepEqual(courses.map(c => c.id).sort(), Object.keys(expected).sort());
  for (const course of courses) {
    const data = require(path.join(output, "questions", course.id + ".js"));
    checkCourse(course, data[course.id]);
  }
  assert.equal(prompts.size, 150);
  assert.equal(descriptions.size, 60);
  console.log("✓ 150 farklı soru, 60 farklı şekil açıklaması ve tüm kazanım dağılımları doğrulandı.");
} finally {
  rmSync(output, { recursive: true, force: true });
}
