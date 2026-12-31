import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import {
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  RepeatWrapping,
  TextureLoader,
  Vector2,
  type Texture,
} from 'three'
import { width, height, world } from '../atlas'
import { effectiveZoom } from './walk'

// The field mask supplies furrows and shaded rock relief.
const pastureUrl = new URL('./countryside.webp', import.meta.url).href
const landUrl = world
  ? new URL('./world-relief.jpg', import.meta.url).href
  : new URL('./relief.jpg', import.meta.url).href
const coastUrl = world
  ? new URL('./world-shelf.png', import.meta.url).href
  : new URL('./shelf.png', import.meta.url).href

// Small seamless noise atlas shared by ocean and terrain. Generate once on
// mount, not in fragment loops. Mips remove grain and glitter on zoom out.
function makePaper() {
  const size = 256
  const pixels = new Uint8Array(size * size * 4)
  const field = new Float32Array(size * size)
  let state = 1936
  const random = () => ((state = Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296
  const ease = (v: number) => v * v * (3 - 2 * v)
  for (let n = 4, amp = 0.46; n <= size; n *= 2, amp *= 0.58) {
    const grid = Float32Array.from({ length: n * n }, () => random() - 0.5)
    for (let y = 0; y < size; y++) {
      const v = (y * n) / size,
        row = Math.floor(v)
      const fy = ease(v - row),
        a = row * n,
        b = ((row + 1) % n) * n
      for (let x = 0; x < size; x++) {
        const u = (x * n) / size,
          left = Math.floor(u),
          right = (left + 1) % n
        const fx = ease(u - left)
        const top = grid[a + left] * (1 - fx) + grid[a + right] * fx
        const bottom = grid[b + left] * (1 - fx) + grid[b + right] * fx
        field[y * size + x] += amp * (top + (bottom - top) * fy)
      }
    }
  }
  for (let i = 0; i < field.length; i++) {
    // Seamless gradients across both axes for the short wind waves.
    const east = (i & ~255) + ((i + 1) & 255)
    const south = (i + size) % field.length
    const byte = (n: number) => Math.min(255, Math.max(0, Math.round(n)))
    pixels[4 * i] = byte(255 * (0.5 + field[i] * 0.9))
    pixels[4 * i + 1] = random() * 255
    pixels[4 * i + 2] = byte(128 + 3000 * (field[i] - field[south]))
    pixels[4 * i + 3] = byte(128 + 3000 * (field[i] - field[east]))
  }
  const tex = new DataTexture(pixels, size, size)
  tex.wrapS = tex.wrapT = RepeatWrapping
  tex.generateMipmaps = true
  tex.minFilter = LinearMipmapLinearFilter
  tex.magFilter = LinearFilter
  tex.needsUpdate = true
  return tex
}

export type Surface = ReturnType<typeof useSurface>
export function useSurface(quality: number, menu: boolean) {
  // Never wait for textures to start the game. Neutral multipliers let
  // the board keep working if a request is interrupted or a map is absent.
  const detailed = quality > 0
  const uniforms = useMemo(
    () => ({
      paper: { value: makePaper() },
      span: { value: new Vector2(width, height) },
      pixel: { value: 0.1 },
      strokeFloor: { value: 0 },
      pastureMap: { value: null as Texture | null },
      pastureReady: { value: 0 },
      reliefMap: { value: null as Texture | null },
      coastMap: { value: null as Texture | null },
      reliefReady: { value: 0 },
      coastReady: { value: 0 },
      drift: { value: 0 },
      detailLevel: { value: 0 },
      page: { value: 0 },
    }),
    [],
  )
  useEffect(() => {
    let active = true
    const loader = new TextureLoader()
    const coast = loader.load(coastUrl, (t) => {
      if (!active) return
      uniforms.coastMap.value = t
      uniforms.coastReady.value = 1
    })
    // Oblique views need better filtering for the thin field boundaries.
    // The lowest tier skips both detail maps and keeps the procedural base.
    const pasture = detailed
      ? loader.load(pastureUrl, (t) => {
          if (!active) return
          t.wrapS = t.wrapT = RepeatWrapping
          t.anisotropy = quality > 1 ? 4 : 1
          uniforms.pastureMap.value = t
          uniforms.pastureReady.value = 1
        })
      : undefined
    const relief = detailed
      ? loader.load(landUrl, (t) => {
          if (!active) return
          uniforms.reliefMap.value = t
          uniforms.reliefReady.value = 1
        })
      : undefined
    return () => {
      active = false
      uniforms.coastMap.value = uniforms.reliefMap.value = null
      uniforms.coastReady.value = uniforms.reliefReady.value = 0
      uniforms.pastureMap.value = null
      uniforms.pastureReady.value = 0
      pasture?.dispose()
      coast.dispose()
      relief?.dispose()
    }
  }, [uniforms, detailed, quality])
  useEffect(() => () => uniforms.paper.value.dispose(), [uniforms])
  const still = useMemo(() => window.matchMedia('(prefers-reduced-motion: reduce)'), [])
  useFrame(({ clock, camera, size, gl }) => {
    const zoom = effectiveZoom(camera, size.height)
    // No MSAA in the two mobile tiers. A thin edge should fade in
    // opacity before it can drop below one pixel on the actual buffer.
    uniforms.strokeFloor.value =
      quality < 2 ? 1.65 / Math.max(1, zoom * gl.getPixelRatio()) : 0
    uniforms.pixel.value = 1 / zoom
    uniforms.drift.value = still.matches ? 0 : clock.elapsedTime
    uniforms.detailLevel.value = quality === 0 ? 0 : Math.min(1, Math.max(0, (zoom - 9) / 16))
    uniforms.page.value = +menu
  })
  return uniforms
}

export const terrainVertex = `
  attribute float biome;
  varying float vBiome;
  varying vec2 vPoint;
  varying vec3 vTint;
  varying vec2 vClip;
  varying vec3 vWorldPos;
  void main() {
    vBiome = biome;
    vPoint = position.xz;
    vTint = color;
    vec4 wp = modelMatrix * vec4(position, 1.);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
    vClip = gl_Position.xy;
  }
`

export const surfaceCommon = `
  uniform float drift, detailLevel, coastReady, page;
  uniform sampler2D paper, coastMap;
  uniform vec2 span;
  vec2 atlasUV(vec2 p) {
    return vec2(p.x / span.x, 1. - p.y / span.y);
  }
  float coastDistance(vec2 p) {
    return mix(1., texture2D(coastMap, atlasUV(p)).r, coastReady);
  }
  vec3 daylight(vec3 col, vec2 p, vec2 clip) {
    vec2 wind = vec2(drift * .0017, drift * .00075);
    float clouds = texture2D(paper, p / 46. - wind).r;
    float sun = 1. - smoothstep(.30, .72, clouds - .08 * clip.y * gl_FragCoord.w);
    vec3 shade = vec3(.90, .935, .995);
    vec3 light = vec3(1.12, 1.075, 1.01);
    col *= mix(shade, light, sun);
    // Small shafts of warm, raking light and a cool horizon on the title.
    float haze = page * smoothstep(.12, 1., clip.y * gl_FragCoord.w);
    return mix(col, vec3(.78, .86, .94), haze * .24);
  }
  vec3 aerialHaze(vec3 col, vec3 worldPos) {
    float dist = length(cameraPosition - worldPos);
    // Soft luminous sky-azure aerial perspective in 3D perspective views (camera sits low compared to 2D ortho).
    float lowCam = 1. - smoothstep(135., 210., cameraPosition.y);
    float fog = smoothstep(26., 118., dist) * lowCam * .46;
    vec3 viewDir = normalize(worldPos - cameraPosition);
    float sunAlign = max(0., dot(viewDir, normalize(vec3(-.56, .52, .65))));
    vec3 hazeCol = mix(vec3(.68, .84, .95), vec3(.98, .92, .79), pow(sunAlign, 4.) * .38);
    return mix(col, hazeCol, fog);
  }
`

export const terrainFragment =
  surfaceCommon +
  `
  varying vec2 vPoint, vClip;
  varying vec3 vTint;
  varying float vBiome;
  varying vec3 vWorldPos;
  uniform sampler2D reliefMap, pastureMap;
  uniform float reliefReady, pastureReady;
  void main() {
    vec2 uvMap = atlasUV(vPoint);
    float hC = texture2D(reliefMap, uvMap).r;
    float hill = hC - .808;
    // Directional 3D hill-shading derived from the relief heightmap gradient.
    vec2 stepUV = vec2(.0011, .0016);
    float hE = texture2D(reliefMap, uvMap + vec2(stepUV.x, 0.)).r;
    float hW = texture2D(reliefMap, uvMap - vec2(stepUV.x, 0.)).r;
    float hN = texture2D(reliefMap, uvMap + vec2(0., stepUV.y)).r;
    float hS = texture2D(reliefMap, uvMap - vec2(0., stepUV.y)).r;
    vec3 nHill = normalize(vec3((hW - hE) * 9.5 * reliefReady, 1., (hN - hS) * 9.5 * reliefReady));
    vec3 sunDir = normalize(vec3(-.56, .62, .55));
    float slopeLight = clamp(dot(nHill, sunDir), .42, 1.38);

    float coast = coastDistance(vPoint);
    float shore = 1. - smoothstep(.0, .062, coast);
    float beach = 1. - smoothstep(.0, .016, coast);
    float hills = clamp(hill * 2.15, -.46, .48) * reliefReady;
    vec2 uv = mat2(.91, .41, -.41, .91) * vPoint;
    vec3 grain = texture2D(paper, uv / 5.8).rgb - .5;
    float flecks = dot(grain, vec3(.34, .09, .085)) * (.36 + .48 * detailLevel);
    // Keep political colours vivid while letting sculpted 3D mountain relief and sunlit ridges shine through.
    float ink = 1. - step(.5, vBiome);
    float reliefWeight = ink > .5 ? (.68 - detailLevel * .10) : 1.;
    vec3 col = vTint * 1.07 * (1. + hills * reliefWeight + flecks * (ink > .5 ? .24 : .48));
    col *= mix(1., slopeLight, reliefReady * (ink > .5 ? .58 : .86));
    if (ink > .5) {
      float fibre = texture2D(paper, uv / 3.0).g - .5;
      col *= 1. + detailLevel * (fibre * .045);
      col = mix(col, vec3(.96, .93, .85), .045);
    }
    if (vBiome > .5 && detailLevel > 0.) {
      float forest = 1. - step(.5, abs(vBiome - 2.));
      float rock = 1. - step(.5, abs(vBiome - 3.));
      float desert = step(3.5, vBiome);
      vec3 farmland = vec3(.5 + grain.r, .5 + grain.b, .5);
      float stone = grain.b;
      if (pastureReady > .5) {
        farmland = texture2D(pastureMap, uv / 8.5 + grain.r * .012).rgb;
        stone = texture2D(pastureMap, vPoint * .52).b - .5;
      }
      float meadow = texture2D(paper, vPoint / 11.).r;
      float planted = smoothstep(.18, .64, meadow + grain.r * .39) * (1. - .81 * forest);
      float furrows = (farmland.g - .5) * planted * (1. - .78 * rock - .92 * desert);
      float bumps = (farmland.b - .5) * (.64 + .56 * rock) + stone * .60;
      col *= 1. + detailLevel * (.20 * bumps + .38 * furrows);
    }
    // Subtle sunlit sandy coastal bevel and crisp golden mountain ridge catchlight.
    col *= 1. - .07 * shore;
    col = mix(col, col * vec3(1.09, 1.04, .92) + vec3(.06, .048, .025), beach * .42 * detailLevel);
    col += max(0., hills) * vec3(.14, .115, .072) * (ink > .5 ? .82 : 1.05);
    vec3 lit = daylight(col, vPoint, vClip);
    gl_FragColor = vec4(aerialHaze(lit, vWorldPos), 1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`
