// Offline, deterministic, no runtime map service. See WORLD-MAP-SOURCES.md.
// Encode hillshade and shelf light around neutral grey. Both the SVG overlay
// and the 3D shaders then modulate live ownership colours with this one atlas.
const sharp = require("sharp");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const map = require("../../app/games/europa-war/strategy/map-data.json");
const root = path.resolve(__dirname, "../..");
const width = 4096;
const height = Math.round(width * map.height / map.width);
const clamp = value => Math.max(0, Math.min(255, Math.round(value)));

async function engrave(source) {
  if (!source) throw new Error("Supply the Natural Earth SR_HR.tif file");
  const sheet = sharp(source);
  const dimensions = await sheet.metadata();
  if (dimensions.width !== 21600 || dimensions.height !== 10800 ||
      map.projection.latitudeOrigin !== 85 || map.height / map.projection.yScale !== 150)
    throw new Error("Expected the 1 arc-minute relief and a +85 to −65° atlas");
  const shade = await sheet.extract({ left: 0, top: 300, width: 21600, height: 9000 })
    .resize(width, height, { fit: "fill" }).greyscale().raw().toBuffer();
  const mask = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${map.width} ${map.height}"><rect width="100%" height="100%"/><g fill="#fff" fill-rule="evenodd">` +
      map.countries.map(c => `<path d="${c.path}"/>`).join("") + "</g></svg>",
  );
  const land = await sharp(mask).removeAlpha().greyscale().raw().toBuffer();
  // A two-pass chamfer field gives even connected shelf contours along coasts,
  // narrow straits and islands without beveling inland province boundaries.
  const distance = Float32Array.from(land, value => value > 85 ? 0 : 1000);
  for (const step of [1, -1]) {
    for (let i = step > 0 ? 0 : land.length - 1; i >= 0 && i < land.length; i += step) {
      if (!distance[i]) continue;
      const north = i - step * width;
      distance[i] = Math.min(distance[i],
        (distance[i - step] ?? 1000) + 1, (distance[north] ?? 1000) + 1,
        (distance[north + 1] ?? 1000) + Math.SQRT2,
        (distance[north - 1] ?? 1000) + Math.SQRT2);
    }
  }
  let seed = 1936;
  const out = Buffer.alloc(width * height * 3);
  for (let i = 0; i < land.length; i++) {
    const x = i % width, y = Math.floor(i / width);
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const grain = seed / 4294967296 - 0.5;
    const d = distance[i];
    // SR_HR has a level base of 206. Roll off highlights in high relief.
    const hill = 127 + 108 * Math.tanh((shade[i] - 206) * 0.045) + grain * 22;
    const wave = Math.sin(x * 0.06 + 1.7 * Math.cos(y * 0.04));
    const swell = wave * Math.sin(y * 0.121 - x * 0.027);
    const shoal = 86 * Math.exp(-d / 11) + 15 * Math.exp(-d / 53);
    const contour = Math.exp(-(((d - 8 - wave) / 0.93) ** 2)) * 19 +
      Math.exp(-(((d - 17 - wave) / 1.2) ** 2)) * 12;
    const sea = 119 + swell * 11 + grain * 9 + contour;
    const cover = land[i] / 255;
    const base = hill * cover + sea * (1 - cover);
    out[i * 3] = clamp(base + shoal * 0.27 * (1 - cover));
    out[i * 3 + 1] = clamp(base + shoal * 1.22 * (1 - cover));
    out[i * 3 + 2] = clamp(base + shoal * 0.86 * (1 - cover));
  }
  const hash = createHash("sha256").update(out).digest("hex").slice(0, 12);
  const url = `/games/europa-war/terrain-${hash}.webp`;
  const output = path.join(root, "public", url);
  const meta = await sharp(out, { raw: { width, height, channels: 3 } })
    .webp({ quality: 87, effort: 5 }).toFile(output);
  fs.writeFileSync(path.join(root, "app/games/europa-war/strategy/map-assets.json"),
    JSON.stringify({terrain:{url,width,height,sourceHash:hash}}, null, 2)+"\n");
  console.log(url, meta.size);
}
engrave(process.argv[2]).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
