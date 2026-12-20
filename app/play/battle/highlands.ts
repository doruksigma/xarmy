import * as THREE from "three";

type Field = (x: number, z: number) => number;
const { smoothstep } = THREE.MathUtils;

// Extrude the four actual edges into the distance. Re-using the terrain
// vertices exactly at the seam prevents slivers of sky between the two meshes.
export function highlands(
  terrain: THREE.PlaneGeometry,
  edge: number,
  noise: Field,
  height: Field,
  seed: number,
) {
  const segments = terrain.parameters.widthSegments;
  const stride = segments + 1;
  const perimeter: number[] = [];
  for (let i = 0; i < segments; i++) perimeter.push(i);
  for (let i = 0; i < segments; i++) perimeter.push(i * stride + segments);
  for (let i = 0; i < segments; i++) perimeter.push(stride * stride - 1 - i);
  for (let i = 0; i < segments; i++) perimeter.push((segments - i) * stride);
  const rows = segments < 175 ? 23 : 36;
  const cols = perimeter.length;
  const positions = new Float32Array((rows + 1) * cols * 3);
  const colors = new Float32Array(positions.length);
  const uvs = new Float32Array((rows + 1) * cols * 2);
  const indices: number[] = [];
  const terrainPos = terrain.attributes.position;
  const terrainColor = terrain.attributes.color;
  const tint = new THREE.Color();
  const rock = new THREE.Color(0x778198);
  const snow = new THREE.Color(0xfffaff);
  const trees = new THREE.Color(0x203f40);
  const ridged = (x: number, z: number) => 1 - Math.abs(2 * noise(x, z) - 1);

  for (let j = 0; j <= rows; j++) {
    const radius = edge + 791 * (j / rows) ** 1.24;
    const mountain = smoothstep(radius, edge + 42, edge + 430);
    for (let i = 0; i < cols; i++) {
      const source = perimeter[i];
      const k = j * cols + i;
      const x = terrainPos.getX(source) * (radius / edge);
      const z = terrainPos.getZ(source) * (radius / edge);
      const ridge = ridged(x * 0.0035, z * 0.0035);
      const crags =
        ridged(x * 0.012, z * 0.012) + 0.47 * ridged(x * 0.031, z * 0.031);
      const y =
        j === 0
          ? terrainPos.getY(source)
          : height(x, z) + mountain * (22 + ridge ** 2 * 152 + crags * 67);
      positions.set([x, y, z], k * 3);
      uvs.set([x / (2 * edge) + 0.5, 0.5 - z / (2 * edge)], k * 2);
      if (!j) {
        tint.fromBufferAttribute(terrainColor, source);
      } else {
        tint
          .copy(trees)
          .lerp(rock, smoothstep(y, 42, 138))
          .lerp(snow, smoothstep(y + crags * 56, 196, 246));
        tint.multiplyScalar(0.55 + crags * 0.6);
        const n = j * cols + ((i + 1) % cols);
        indices.push(k - cols, n, k, k - cols, n - cols, n);
      }
      tint.toArray(colors, k * 3);
    }
  }
  const mountains = new THREE.BufferGeometry();
  mountains.setIndex(indices);
  mountains.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  mountains.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  mountains.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  mountains.computeVertexNormals();

  // Layer larch silhouettes into the foothills. One unlit, fog-aware batch,
  // outside the playable map, independent of the spawn and loot sequence.
  const forest = new THREE.BufferGeometry();
  const firs: number[] = [],
    hues: number[] = [];
  let state = (seed ^ 0x33a8e) >>> 0;
  function roll() {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  }
  for (let i = 0; i < (segments < 175 ? 3000 : 6200); i++) {
    const x = roll() * 2 - 1,
      z = roll() * 2 - 1;
    const r =
      (edge + 4 + 161 * roll()) / Math.max(0.00001, Math.abs(x), Math.abs(z));
    const X = r * x,
      Z = r * z;
    if (noise(X * 0.019, Z * 0.019) < 0.3) continue;
    const y = height(X, Z) - 4;
    const h = 10 + roll() * 23;
    const dx = Math.sign(z) * h * 0.145,
      dz = -Math.sign(x) * h * 0.145;
    const light = 0.52 + roll() * 0.8;
    for (const layer of [0, 0.29]) {
      const w = 1 - layer;
      firs.push(
        X - dx * w,
        y + layer * h,
        Z - dz * w,
        X + dx * w,
        y + layer * h,
        Z + dz * w,
        X,
        y + h * (0.75 + layer),
        Z,
      );
      for (const l of [0.42, 0.65, 1.5])
        hues.push(0.012 * light * l, 0.038 * light * l, 0.04 * light * l);
    }
  }
  forest.setAttribute("position", new THREE.Float32BufferAttribute(firs, 3));
  forest.setAttribute("color", new THREE.Float32BufferAttribute(hues, 3));
  return { mountains, forest };
}
