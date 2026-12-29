// Deployment platforms may invoke `next build` directly, skipping npm's
// prebuild hook. Ensure the chess worker's generated JS/WASM pair is present
// whenever Next loads this configuration (build, development, or start).
require("./scripts/prepare-stockfish.cjs").prepareStockfish();

/** @type {import('next').NextConfig} */
const nextConfig = {
  webpack(config) {
    if (config.name === "server") {
      // Direct Next builds bypass the npm hook. Materialize the second,
      // immutable atlas before webpack resolves the world API import.
      require("node:child_process").execFileSync(process.execPath, [
        require("node:path").join(__dirname, "ballfront/tools/world-runtime.mjs"),
      ]);
    }
    config.module.rules.push({
      test: /[/\\]europa-war[/\\]strategy[/\\]useSimulation\.ts$/,
      parser: {
        // Compile the worker entry URL while our factory places its bootstrap
        // inside Europa's service worker scope. Other games keep native workers.
        worker: ["...", "*simulationWorker.create()"],
      },
    });
    return config;
  },
};

module.exports = nextConfig;
