const { spawnSync } = require("node:child_process");
const { mkdtempSync, rmSync, readdirSync } = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const output = mkdtempSync(path.join(root, "node_modules", ".dot-front-tests-"));
function testFiles(directory) {
  return readdirSync(path.join(root, directory), { withFileTypes: true }).flatMap(entry =>
    entry.isDirectory() ? testFiles(directory + "/" + entry.name)
      : entry.name.endsWith(".test.ts") ? [directory + "/" + entry.name] : []);
}
const sources = testFiles("app/games/dot-front").sort();
try {
  const compilation = spawnSync(
    process.execPath,
    [
      require.resolve("typescript/bin/tsc"),
      "--outDir",
      output,
      "--rootDir",
      root,
      "--module",
      "commonjs",
      "--target",
      "ES2022",
      "--moduleResolution",
      "node",
      "--esModuleInterop",
      "--resolveJsonModule",
      "--skipLibCheck",
      "--strict",
      ...sources,
    ],
    { cwd: root, stdio: "inherit" },
  );
  if (compilation.status !== 0) process.exitCode = compilation.status || 1;
  else {
    const tests = spawnSync(
      process.execPath,
      [
        "--test",
        "--test-isolation=none",
        ...sources.map((source) =>
          path.join(output, source.replace(/\.ts$/, ".js")),
        ),
      ],
      { cwd: root, stdio: "inherit" },
    );
    process.exitCode = tests.status ?? 1;
  }
} finally {
  rmSync(output, { recursive: true, force: true });
}
