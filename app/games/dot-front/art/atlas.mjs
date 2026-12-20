// Local asset build only. See public/dot-front/WORLD-MAP-SOURCES.md.
import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import atlas from '../world/world-data.json' with {type: 'json'}
const out = path.resolve(import.meta.dirname, '../../../../public/dot-front/art/relief.webp')
async function main() {
  const width = 2160, height = 1320
  // SR_50M uses 30 samples per degree, 90 N to 90 S. The game runs from 85 N to 65 S.
  const shade = await sharp(process.argv[2]).extract({ left: 0, top: 150, width: 10800, height: 4500 })
    .resize(width, height, { fit: 'fill' }).greyscale().raw().toBuffer()
  const land = new Uint8Array(1080 * 660)
  let k = 0
  for (let i = 0; i < atlas.ownerRuns.length; i += 2) {
    land.fill(atlas.ownerRuns[i], k, k + atlas.ownerRuns[i + 1])
    k += atlas.ownerRuns[i + 1]
  }
  // Approximate the continental shelf from the same mask used for navigation.
  const dist = new Float32Array(width * height)
  for (let pos = 0; pos < dist.length; pos++) {
    const x = pos % width, y = Math.floor(pos / width)
    if (!land[(y >> 1) * 1080 + (x >> 1)]) dist[pos] = 200
  }
  for (const step of [1, -1]) {
    for (let pos = step > 0 ? 0 : dist.length - 1; pos >= 0 && pos < dist.length; pos += step) {
      const x = pos % width
      if (dist[pos] && x !== 0 && x < width - 1 && pos >= width && pos < dist.length - width) {
        const next = pos - step * width
        dist[pos] = Math.min(dist[pos], dist[pos-step]+1, dist[next]+1, dist[next+1]+1.41, dist[next-1]+1.41)
      }
    }
  }
  for (let pos = 0; pos < dist.length; pos++) {
    const x = pos % width, y = Math.floor(pos / width), d = dist[pos]
    const wave = 8 * Math.sin(y * .041 + Math.sin(x * .014)) + 5 * Math.sin(x * .029 - y * .034)
    const light = d ? 85 + 108 * Math.exp(-d / 18) + 39 * Math.exp(-d / 3) + wave
      : 136 + (shade[pos] - 207) * 3.65
    shade[pos] = Math.round(Math.max(18, Math.min(248, light)))
  }
  await sharp(shade, { raw: { width, height, channels: 1 } }).webp({quality: 84}).toFile(out)
  console.log(out, fs.statSync(out).size)
}
main().catch(error => { console.error(error); process.exitCode = 1 })
