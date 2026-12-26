"""Bake a seamless mask for fields, scrub, meadow relief. No external imagery.

Run from ballfront/ with Python 3, numpy, scipy and Pillow. All three channels
are linear data, not display colours. R = crop age. G = furrows + hedgerows.
B = slope-shaded rocks and grass, used separately on the mountain and mud.
"""
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates
from scipy.spatial import cKDTree

rng = np.random.default_rng(1936)
size = 768
y, x = np.indices((size, size), dtype=float) / size


def noise(n):
    grid = rng.standard_normal((n, n))
    return map_coordinates(grid, [y * n, x * n], order=3, mode="grid-wrap")


def clamp(v):
    return np.clip(v, 0, 1)


def light(v):
    # Warm, left-lit relief. Centered difference wraps at the tile boundaries.
    a = np.roll(v, 1, axis=1) - np.roll(v, -1, axis=1)
    b = np.roll(v, 1, axis=0) - np.roll(v, -1, axis=0)
    l = -.82 * a + .56 * b
    return l / l.std()


rough = .32 * noise(92) + .27 * noise(216) + .21 * noise(374) + .17 * noise(size)
warp = (.012 * noise(4) + .0039 * noise(11) + .0012 * noise(24))
uv = np.stack((x + warp, y + warp.T), axis=2) % 1
# The first partition groups strips into field systems, each with its own axis.
anchors = rng.random((17, 2))
d, cell = cKDTree(anchors, boxsize=1).query(uv, k=2)
lane = (d[:, :, 1] - d[:, :, 0]) * size
index = cell[:, :, 0]
angle = rng.uniform(0, np.pi, len(anchors))[index]
cos, sin = np.cos(angle), np.sin(angle)
u, v = np.moveaxis((uv - anchors[index] + .5) % 1 - .5, -1, 0)
u, v = cos * u + sin * v, cos * v - sin * u
w, h = rng.uniform(.042, .093, len(anchors))[index], rng.uniform(.082, .192, len(anchors))[index]
a, b = np.floor(u / w), np.floor(v / h)
fields = (900 * index + 30 * a + b + 460).astype(int)
rand = rng.random((fields.max() + 1, 3))[fields]
dx = np.minimum(u % w, w - u % w) * size
dy = np.minimum(v % h, h - v % h) * size
hedge = np.minimum(np.minimum(dx, dy), .55 * lane)
# Taper ridges to the verges, break up hedges and add narrow sandy tracks.
grain = np.cos((u + .001 * rough) * size * (1 + rand[:, :, 1]))
strips = .5 + grain * .12 + .09 * rough
foliage = clamp(1.3 - .78 * hedge + rough * .41)
crop = rand[:, :, 0] * .82 + .09 + rough * .032
crop = crop * (1 - .8 * foliage)
rows = (strips + .15 * light(foliage) * clamp(2 - hedge)) * (1 - foliage * .72)
road = clamp(2 - lane - .42 * rough)
crop += (1 - crop) * road
rows += (.77 - rows) * road
# Multiscale ridged relief, no screen-space derivatives needed at runtime.
hills = .65 * noise(5) + .43 * noise(11) + .19 * noise(20)
ridges = .27 * noise(44) + .14 * rough
rock = -np.abs(hills + .4 * ridges) + .19 * ridges
meadow = .49 + .16 * light(gaussian_filter(rock, .85, mode='wrap')) + .17 * rough + .07 * hills
atlas = np.stack((crop, rows, meadow), axis=2)
data = np.round(clamp(atlas) * 255).astype(np.uint8)
target = Path('src/scene/countryside.webp')
Image.fromarray(data).save(target, quality=89, method=6)
print(target, target.stat().st_size)
