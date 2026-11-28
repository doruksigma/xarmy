"""Derive Dot Front's offline Canvas atlas without modifying Europa War.

Run with Python 3: python3 scripts/dot-front/generate-world-map.py
Only the standard library and checked-in source data are required.
"""
from array import array
from collections import Counter
import hashlib
import json
import math
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / "app/games/europa-war/strategy/map-data.json"
DEST = ROOT / "app/games/dot-front/world/world-data.json"
WIDTH, HEIGHT, CELL = 540, 330, .5
COLS, ROWS = int(WIDTH / CELL), int(HEIGHT / CELL)
NUMBER = re.compile(r"-?(?:\d*\.\d+|\d+\.?\d*)")
atlas = json.loads(SOURCE.read_text())


def scaled_path(path):
    return NUMBER.sub(lambda match: f"{float(match[0]) / 10:.3f}".rstrip("0").rstrip("."), path)


def raster(path, value, grid):
    """Even-odd scanlines preserve holes and disconnected island polygons."""
    crossings = [[] for _ in range(ROWS)]
    for ring in path.split("Z"):
        values = [float(number) for number in NUMBER.findall(ring)]
        points = list(zip(values[::2], values[1::2]))
        if len(points) < 3:
            continue
        for (ax, ay), (bx, by) in zip(points, points[1:] + points[:1]):
            if ay == by:
                continue
            low, high = sorted((ay, by))
            start = max(0, math.ceil(low / CELL - .5))
            end = min(ROWS, math.ceil(high / CELL - .5))
            for row in range(start, end):
                y = (row + .5) * CELL
                crossings[row].append(ax + (y - ay) * (bx - ax) / (by - ay))
    for row, intersections in enumerate(crossings):
        intersections.sort()
        for left, right in zip(intersections[::2], intersections[1::2]):
            start = max(0, math.ceil(left / CELL - .5))
            end = min(COLS, math.ceil(right / CELL - .5))
            if end > start:
                offset = row * COLS
                grid[offset + start:offset + end] = array(grid.typecode, [value]) * (end - start)


def rle(grid):
    result = []
    for value in grid:
        if result and result[-2] == value:
            result[-1] += 1
        else:
            result.extend((value, 1))
    return result


countries = [{"id": country["id"], "name": country["name"], "flag": country["flag"],
              "color": country["color"], "capital": country["capital"],
              "subjectOf": country.get("initialSubjectOf"), "path": scaled_path(country["path"])}
             for country in atlas["countries"]]
cities = [{"id": province["id"], "name": province["name"], "country": province["country"],
           "controller": province.get("initialController") or province["country"],
           "x": round(province["x"] / 10, 3), "y": round(province["y"] / 10, 3),
           "terrain": province["terrain"], "port": province["port"]}
          for province in atlas["provinces"]]
indices = {country["id"]: index + 1 for index, country in enumerate(countries)}
owners = array("H", [0]) * (COLS * ROWS)
for country in countries:
    raster(country["path"], indices[country["id"]], owners)
# Initial administration overrides (e.g. British control of the Suez region)
# affect occupation, while the vector and city metadata retain legal ownership.
for province in atlas["provinces"]:
    if province.get("initialController"):
        raster(scaled_path(province["path"]), indices[province["initialController"]], owners)

terrain_codes = {"plains": 0, "urban": 1, "forest": 2, "mountain": 3, "desert": 4, "marsh": 5}
terrain = array("B", [0]) * (COLS * ROWS)
for province in atlas["provinces"]:
    code = terrain_codes[province["terrain"]]
    if code:
        raster(scaled_path(province["path"]), code, terrain)

city_by_id = {city["id"]: city for city in cities}
markers = []
present = Counter(owners)
for country in countries:
    index = indices[country["id"]]
    if present[index]:
        continue
    capital = city_by_id[country["capital"]]
    col = min(COLS - 1, max(0, math.floor(capital["x"] / CELL)))
    row = min(ROWS - 1, max(0, math.floor(capital["y"] / CELL)))
    cell = row * COLS + col
    previous = owners[cell]
    assert present[previous] > 1, "A microstate marker cannot erase another country"
    owners[cell] = index
    present[previous] -= 1
    present[index] += 1
    markers.append({"country": country["id"], "cell": cell, "previousOwner": previous})


def nearby_cells(city):
    """Candidates inside the documented .75-unit city anchoring tolerance."""
    candidates = []
    col, row = math.floor(city["x"] / CELL), math.floor(city["y"] / CELL)
    for y in range(max(0, row - 2), min(ROWS, row + 3)):
        for x in range(max(0, col - 2), min(COLS, col + 3)):
            distance = ((x + .5) * CELL - city["x"]) ** 2 + ((y + .5) * CELL - city["y"]) ** 2
            if distance <= .75 ** 2 + 1e-10:
                candidates.append((distance, y * COLS + x))
    return [cell for _, cell in sorted(candidates)]


# Reserve existing city/capital footholds before adding any island anchors.
# Later cities cannot steal another city's only nearby spawn cell. Sorted IDs
# and distance/index tie-breaking make overlapping candidates deterministic.
protected = {marker["cell"] for marker in markers}
for city in sorted(cities, key=lambda item: item["id"]):
    controller = indices[city["controller"]]
    existing = next((cell for cell in nearby_cells(city) if owners[cell] == controller), None)
    if existing is not None:
        protected.add(existing)
anchors = []
for city in sorted(cities, key=lambda item: item["id"]):
    controller = indices[city["controller"]]
    candidates = nearby_cells(city)
    if any(owners[cell] == controller for cell in candidates):
        continue
    cell = next((cell for cell in candidates if cell not in protected and present[owners[cell]] > 1), None)
    assert cell is not None, f"No non-conflicting city anchor available: {city['id']}"
    previous = owners[cell]
    owners[cell] = controller
    present[previous] -= 1
    present[controller] += 1
    protected.add(cell)
    anchors.append({"city": city["id"], "controller": city["controller"], "cell": cell, "previousOwner": previous})

assert len(countries) == 92 and len(cities) == 909
assert all(present[index] for index in indices.values())
assert all(city["country"] in indices and city["controller"] in indices for city in cities)
assert all(any(owners[cell] == indices[city["controller"]] for cell in nearby_cells(city)) for city in cities)
output = {"version": 1, "scenario": "world-1936-v1", "width": WIDTH, "height": HEIGHT,
          "cell": CELL, "cols": COLS, "rows": ROWS,
          "sourceSha256": hashlib.sha256(SOURCE.read_bytes()).hexdigest(),
          "projection": {"kind": "equirectangular", "longitudeOrigin": -180,
                         "latitudeOrigin": 85, "xScale": 1.5, "yScale": 2.2},
          "countries": countries, "cities": cities, "ownerRuns": rle(owners),
          "terrainRuns": rle(terrain), "minimumMarkers": markers, "cityAnchors": anchors}
DEST.parent.mkdir(parents=True, exist_ok=True)
DEST.write_text(json.dumps(output, ensure_ascii=False, separators=(",", ":")) + "\n")
print(json.dumps({"countries": len(countries), "cities": len(cities), "cells": len(owners),
                  "landCells": len(owners) - present[0], "minimumMarkers": markers, "cityAnchors": len(anchors),
                  "bytes": DEST.stat().st_size}, ensure_ascii=False))
