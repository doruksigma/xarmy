import * as THREE from "three";
import type { MapDefinition } from "../../../lib/color-hide/types";

// A tiny deterministic painter. Never shares randomness with the simulation.
function sampler(start: number) {
  let state = start;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

/** Paint the entire walkable surface once. World-space brush strokes keep
 * shadows, seams and paths continuous across the arena, even on low quality. */
export function groundMap(def: MapDefinition, compact: boolean) {
  const forest = def.id === "forest";
  const city = def.id === "city";
  const random = sampler(171);
  const canvas = document.createElement("canvas");
  const size = compact ? 1024 : 2048;
  canvas.width = canvas.height = size;
  const pen = canvas.getContext("2d");
  if (!pen) return null;
  const scale = size / 67;
  pen.setTransform(scale, 0, 0, scale, size / 2, size / 2);
  pen.fillStyle = def.ground;
  pen.fillRect(-34, -34, 68, 68);
  const spot = (x: number, z: number, w: number, d: number, tint: string) => {
    pen.save();
    pen.translate(x, z);
    pen.scale(w, d);
    const glow = pen.createRadialGradient(0, 0, 0, 0, 0, 1);
    glow.addColorStop(0, tint);
    glow.addColorStop(1, "transparent");
    pen.fillStyle = glow;
    pen.fillRect(-1, -1, 2, 2);
    pen.restore();
  };
  if (forest) {
    // Broad colour washes followed by dry-brush daubs, then two footpaths.
    for (let i = 0; i < 210; i++) {
      spot(
        random() * 68 - 34,
        random() * 68 - 34,
        1 + random() * 8,
        1 + random() * 6,
        ["#acd95d85", "#1666486b", "#294d3544", "#e3db634d"][i % 4],
      );
    }
    for (const across of [false, true]) {
      for (const [extra, tint] of [
        [1.2, "#a7995655"],
        [0.65, "#b3a36388"],
        [0, "#c19a63"],
      ] as const) {
        pen.lineWidth = (across ? 2.2 : 4.1) + extra;
        pen.strokeStyle = tint;
        pen.beginPath();
        for (let t = -34; t <= 34; t += 0.2) {
          const offset = Math.sin(t * (across ? 0.09 : 0.1)) * 2;
          pen.lineTo(across ? t : offset, across ? 7 + offset : t);
        }
        pen.stroke();
      }
    }
    for (let i = 0; i < 2100; i++) {
      const t = random() * 68 - 34;
      const x = i % 2 ? t : Math.sin(t * 0.1) * 2 + (random() - 0.5) * 4.8;
      const z = i % 2 ? 7 + Math.sin(t * 0.09) * 2 + (random() - 0.5) * 3 : t;
      pen.fillStyle = ["#d7c88966", "#a0724b33", "#836e4233"][i % 3];
      pen.beginPath();
      pen.ellipse(
        x,
        z,
        random() * 0.29,
        random() * 0.12,
        random() * 2,
        0,
        2 * Math.PI,
      );
      pen.fill();
    }
  } else {
    for (let z = -33; z <= 33; z++) {
      for (let x = -33; x <= 33; x++) {
        pen.fillStyle = random() > 0.5 ? "#ffffff12" : "#4236470d";
        pen.fillRect(x, z, 0.99, 0.99);
        pen.strokeStyle = "#68626150";
        pen.lineWidth = 0.025;
        pen.strokeRect(x, z, 1, 1);
      }
    }
    if (city) {
      // The street and painted edges share the same texture as the paving.
      pen.fillStyle = "#46556b";
      pen.fillRect(-6, -33, 12, 66);
      pen.fillRect(-33, -3.5, 66, 7);
      for (const sign of [-1, 1]) {
        pen.fillStyle = "#c0a16b";
        for (const end of [-1, 1]) {
          pen.fillRect(sign * 5.74, end * 3.5, 0.09, end * 29);
          pen.fillRect(sign * 6, end * 3.32, sign * 26, 0.08);
        }
        pen.fillStyle = "#1d28432a";
        for (const offset of [-0.82, 0.82])
          pen.fillRect(sign * 2.8 + offset, -32, 0.29, 64);
      }
    } else {
      pen.fillStyle = "#e7d6b9";
      pen.fillRect(-5.5, -30, 11, 54);
      for (let i = -30; i < 24; i++) {
        pen.fillStyle = i % 2 ? "#a166420a" : "#d1955512";
        pen.fillRect(-5.5, i, 11, 0.98);
        pen.fillStyle = "#99765c55";
        pen.fillRect(-5.5, i, 11, 0.025);
      }
      for (const sign of [-1, 1]) {
        for (let i = -30; i < 24; i++) {
          pen.fillStyle = ["#eec357", "#b17265", "#6fbbad", "#6187ad"][
            (i + 32) % 4
          ];
          pen.fillRect(sign * 4.93 - 0.32, i, 0.64, 0.95);
        }
      }
    }
  }
  // Contact shade at the feet of static props. No information about players
  // is baked into this map or left behind when someone changes hiding spot.
  for (const o of def.objects) {
    if (o.y || o.kind === "roof" || o.kind === "sign") continue;
    const w = o.width * 0.5,
      d = o.depth * 0.5;
    spot(o.x, o.z, w * 1.6 + 0.64, d * 1.6 + 0.64, "#142437a6");
    if (o.kind === "tree") {
      spot(o.x, o.z, 4.6, 4.6, "#123b345e");
      for (let n = 0; n < 9; n++) {
        const a = n * 2.4;
        const x = o.x + Math.cos(a) * random() * 0.8;
        const z = o.z + Math.sin(a) * random() * 0.8;
        spot(x, z, 1.1, 0.95, "#2133236b");
      }
    }
  }
  for (let i = 0; i < 34000; i++) {
    const x = random() * 67 - 33.5,
      z = random() * 67 - 33.5;
    pen.fillStyle = i % 2 ? "#ffedc72e" : "#2f2c481e";
    pen.fillRect(
      x,
      z,
      0.025 + random() * (forest ? 0.21 : 0.075),
      0.03 + random() * 0.06,
    );
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** All skyline detail is beyond the walls. One static mesh with flat normals
 * and vertex colour keeps the entire backdrop to one draw on every device. */
export function skyline(def: MapDefinition) {
  const points: number[] = [];
  const colours: number[] = [];
  type Point = [number, number, number];
  const random = sampler(4158);
  const colour = new THREE.Color();
  function tri(a: Point, b: Point, c: Point, paint: string, light = 1) {
    points.push(...a, ...b, ...c);
    colour.set(paint).multiplyScalar(light);
    for (let i = 0; i < 3; i++) colours.push(colour.r, colour.g, colour.b);
  }
  function quad(
    a: Point,
    b: Point,
    c: Point,
    d: Point,
    paint: string,
    light = 1,
  ) {
    tri(a, b, c, paint, light);
    tri(a, c, d, paint, light);
  }
  // Two overlapping ridgelines with snow faces, shadow planes and foothills.
  const forest = def.id === "forest";
  for (let i = 0; i < 52; i++) {
    const far = i % 2 === 0;
    const a = (i * Math.PI * 2) / 52;
    const r = far ? 77 : 58;
    const height = far ? 13 + random() * 17 : 7 + random() * 8;
    const polar = (angle: number, radius: number, y: number): Point => [
      Math.sin(angle) * radius,
      y,
      Math.cos(angle) * radius,
    ];
    const top = polar(a, r, height),
      left = polar(a - 0.35, r, -2),
      right = polar(a + 0.35, r, -2),
      ridge = polar(a - 0.07, r - 10, -2);
    tri(top, left, ridge, far ? "#507792" : "#375c67");
    tri(top, ridge, right, far ? "#7e9ba8" : "#628478");
    if (far && height > 22) {
      const mid = (b: Point, p: number): Point => [
        (top[0] + (b[0] - top[0]) * p) * 0.999,
        top[1] + (b[1] - top[1]) * p,
        (top[2] + (b[2] - top[2]) * p) * 0.999,
      ];
      const crest = mid(ridge, 0.29);
      tri(top, mid(left, 0.22), crest, "#b5d2df");
      tri(top, crest, mid(right, 0.15), "#fff7db");
    }
  }
  for (let side = 0; side < 4; side++) {
    const point = (x: number, y: number, z: number): Point => {
      const sign = side < 2 ? 1 : -1;
      return side % 2 ? [sign * z, y, -sign * x] : [sign * x, y, sign * z];
    };
    if (!forest) {
      // The school's quieter skyline is framed by conifers. The city features
      // narrow lit windows, roof gardens and antennae among the towers.
      for (let x = -45; x < 45;) {
        const z = 41 + random() * 9;
        const w = 3 + random() * 6;
        const h =
          (def.id === "school" ? 4 : 7) +
          random() * (def.id === "school" ? 7 : 15);
        const face = (
          l: number,
          b: number,
          r: number,
          t: number,
          d: number,
          col: string,
          light = 1,
        ) =>
          quad(
            point(l, b, d),
            point(r, b, d),
            point(r, t, d),
            point(l, t, d),
            col,
            light,
          );
        const tower = (
          l: number,
          b: number,
          r: number,
          t: number,
          col: string,
        ) => {
          face(l, b, r, t, z, col);
          for (const edge of [l, r]) {
            quad(
              point(edge, b, z),
              point(edge, b, z + 6),
              point(edge, t, z + 6),
              point(edge, t, z),
              col,
              edge === l ? 0.68 : 1.34,
            );
          }
        };
        const paint = ["#567589", "#788ea2", "#6c829a", "#dd9f76", "#8397a1"][
          Math.floor(random() * 5)
        ];
        tower(x, -1, x + w, h, paint);
        tower(x + 0.8, h, x + w - 0.8, h + 0.8, "#526477");
        if (random() > 0.6)
          face(x + w * 0.45, h + 0.8, x + w * 0.45 + 0.12, h + 3, z, "#39495e");
        for (let row = 3.5; row < h - 1; row += 1.7) {
          for (let col = x + 0.47; col < x + w - 1; col += 1.3) {
            face(
              col,
              row,
              col + 0.79,
              row + 1,
              z - 0.05,
              random() > 0.81 ? "#ffdb9a" : "#294762",
            );
          }
        }
        x += w + 0.1 + random() * 2;
      }
    }
    const count = forest ? 94 : 36;
    for (let i = 0; i < count; i++) {
      const x = random() * 76 - 38,
        z = random() * 5 + 33.8;
      const h = forest ? 4 + random() * 9 : 3 + random() * 4;
      const tint = ["#21534d", "#305f50", "#2f6d59", "#52784e"][i % 4];
      for (let layer = 0; layer < 3; layer++) {
        const y = h * (0.08 + layer * 0.21);
        const apex = point(x, y + h * 0.49, z);
        const width = h * (0.245 - layer * 0.042);
        const mid = point(x, y, z - width * 0.65);
        tri(apex, point(x - width, y, z), mid, tint, 0.65 + layer * 0.16);
        tri(apex, mid, point(x + width, y, z), tint, 1.05 + layer * 0.2);
      }
    }
  }
  // Bunting hangs above the highest reachable point across the courtyard.
  if (def.id === "school") {
    for (const z of [-15, 0, 12]) {
      const wire = (x: number): Point => [x, 4.46 + 0.009 * x * x, z];
      for (let i = 0; i < 24; i++) {
        const x = i - 12;
        const [l, h, d] = wire(x);
        const [r, k] = wire(x + 1);
        quad(
          [l, h, d],
          [r, k, d],
          [r, k + 0.025, d],
          [l, h + 0.025, d],
          "#693a2b",
        );
        tri(
          wire(x + 0.1),
          wire(x + 0.9),
          [x + 0.5, (h + k) / 2 - 0.84, d + 0.15],
          ["#ff6260", "#ffbb42", "#327eae", "#2fc293"][i % 4],
        );
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(points, 3),
  );
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colours, 3));
  return geometry;
}

// Clumps are modelled once and tinted by the map palette. The low canopy
// stays well above head height. Bushes keep their original smooth silhouette.
export function canopy() {
  const g = new THREE.IcosahedronGeometry(1, 1);
  const p = g.getAttribute("position");
  const color: number[] = [];
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i);
    const w = Math.sin(x * 7 + y * 11 + z * 3);
    const s = 1 + w * 0.12;
    p.setXYZ(i, x * s, y * s, z * s);
    const v = 0.96 + y * 0.34 + w * 0.1;
    color.push(v * (1 + y * 0.17), v, v * (1 - y * 0.26));
  }
  g.computeVertexNormals();
  g.setAttribute("color", new THREE.Float32BufferAttribute(color, 3));
  return g;
}

export function verge() {
  const random = sampler(771);
  const points: number[] = [],
    colors: number[] = [];
  const green = new THREE.Color();
  for (let n = 0; n < 2100; n++) {
    const cx = random() * 63 - 31.5,
      cz = random() * 63 - 31.5;
    if (
      Math.abs(cx - Math.sin(cz * 0.1) * 2) < 2.3 ||
      Math.abs(cz - 7 - Math.sin(cx * 0.09) * 2) < 1.3
    )
      continue;
    green.set(["#54833d", "#74983f", "#b6be50", "#70953b"][n % 4]);
    for (let blade = 0; blade < 6; blade++) {
      const x = cx + random() * 0.5 - 0.25,
        z = cz + random() * 0.4 - 0.2;
      const h = 0.06 + random() * 0.15;
      const w = 0.015 + random() * 0.036;
      points.push(
        x - w,
        0,
        z - w * 0.45,
        x + w,
        0,
        z + w * 0.45,
        x + (random() - 0.5) * 0.21,
        h,
        z + 0.04,
      );
      for (const k of [0.78, 0.78, 2.2])
        colors.push(green.r * k, green.g * k, green.b * k);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  g.computeVertexNormals();
  return g;
}
