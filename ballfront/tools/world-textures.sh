#!/bin/sh
# Global 1936. Run node tools/world-runtime.mjs first. Offline GIS processing only. Pass the extracted Natural Earth SR_HR.tif.
# Run from the ballfront directory with GDAL and npm dependencies installed.
set -eu
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
gdal_translate -q -projwin -180 85 180 -65 -r average -outsize 3600 1500 -of JPEG \
  -co QUALITY=88 "$1" "$work/relief.jpg"
# Rasterize actual, simplified playable shores so the water and map never
# disagree, even along the altered 1936 borders and the smaller islands.
node --import tsx --input-type=module > "$work/shore.geojson" <<'JS'
import { borders, regions, world } from './.world-runtime/src/atlas.ts'
if (!world) throw new Error('Expected world atlas')
const sea = i => regions[i].terrain === 'sea'
console.log(JSON.stringify({
  type: 'MultiLineString',
  coordinates: borders.filter(e => sea(e.a) !== sea(e.b))
    .map(e => e.points.map(p => [p.x, -p.y])),
}))
JS
gdal_rasterize -q -a_srs EPSG:3857 -burn 1 -init 0 -te 0 -150 360 0 -ts 2880 1200 \
  -ot Byte "$work/shore.geojson" "$work/shore.tif"
gdal_proximity.py -q "$work/shore.tif" "$work/distance.tif" -ot Float32 -distunits PIXEL
gdal_translate -q -ot Byte -scale 0 46 0 255 -of PNG "$work/distance.tif" "$work/shelf.png"
cp "$work/relief.jpg" src/scene/world-relief.jpg
cp "$work/shelf.png" src/scene/world-shelf.png
