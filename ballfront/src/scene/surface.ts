import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import {
  type Camera,
  DataTexture,
  Fog,
  LinearFilter,
  LinearMipmapLinearFilter,
  RepeatWrapping,
  OrthographicCamera,
  PerspectiveCamera,
  TextureLoader,
  Vector2,
  type Texture,
} from 'three'
import { width, height } from '../atlas'
import { viewDepth } from './walk'

// Screen-space scale at the avatar keeps LOD thresholds consistent across
// both cameras, including narrow mobile screens and very wide fields of view.
export function pixelsPerUnit(camera: Camera, viewportHeight: number) {
  return camera instanceof PerspectiveCamera
    ? (viewportHeight * camera.projectionMatrix.elements[5]) / (2 * viewDepth(camera))
    : camera instanceof OrthographicCamera
      ? camera.zoom
      : 1
}

// Linear mask atlas. Channels are field age, furrows and shaded rock relief.
const pastureUrl = new URL('./countryside.webp', import.meta.url).href
const landUrl = new URL('./relief.jpg', import.meta.url).href
const coastUrl = new URL('./shelf.png', import.meta.url).href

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
      fogRange: { value: new Vector2(7, 35) },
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
  useFrame(({ clock, camera, scene, size, gl }) => {
    const zoom = Math.max(0.1, pixelsPerUnit(camera, size.height))
    const { fog } = scene
    if (fog instanceof Fog) uniforms.fogRange.value.set(fog.near, fog.far)
    else uniforms.fogRange.value.set(7, 35)
    // No MSAA in the two mobile tiers. A thin edge should fade in
    // opacity before it can drop below one pixel on the actual buffer.
    uniforms.strokeFloor.value =
      quality < 2
        ? 1.65 / Math.max(1, size.height * gl.getPixelRatio() * camera.projectionMatrix.elements[5] * 0.5)
        : 0
    uniforms.pixel.value =
      camera instanceof PerspectiveCamera ? Math.min(0.65, Math.max(0.023, 0.77 / zoom)) : 0.77 / zoom + 0.023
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
  void main() {
    vBiome = biome;
    vPoint = position.xz;
    vTint = color;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
    vClip = gl_Position.xy * projectionMatrix[3][3];
  }
`

// Same world-space key as Scene's directional light. Ocean reflections,
// ground cloud shadows and the sky use one linear-light colour convention.
export const atmosphere = `
  const vec3 sunDirection = normalize(vec3(-6.,8.,4.));
  const vec3 horizon = vec3(.584,.761,.847);
  vec3 clearSky(float altitude, float sun) {
    float blue = 1. - exp(-4.7 * altitude);
    vec3 scattering = mix(vec3(.655,.807,.921),vec3(.016,.151,.402),blue);
    float glow = .31 * pow(sun,7.) + .66 * pow(sun,43.);
    return scattering + vec3(1.,.82,.56) * glow;
  }
`
export const surfaceCommon = atmosphere + `
  uniform float drift, detailLevel, coastReady, page;
  uniform sampler2D paper, coastMap;
  uniform vec2 span, fogRange;
  vec2 atlasUV(vec2 p) {
    return vec2(p.x / span.x, 1. - p.y / span.y);
  }
  float coastDistance(vec2 p) {
    return mix(1., texture2D(coastMap, atlasUV(p)).r, coastReady);
  }
  vec3 daylight(vec3 col, vec2 p, vec2 clip) {
    vec2 wind = vec2(drift * .0016, drift * .0007);
    float clouds = texture2D(paper, p / 47. - wind).r;
    float sun = 1. - smoothstep(.32,.72, clouds - .09 * clip.y);
    vec3 shade = vec3(.69,.795,.96);
    vec3 light = vec3(1.23,1.13,1.015);
    col *= mix(shade, light, sun);
    // Small shafts of warm, raking light and a cool horizon on the title.
    float haze = page * smoothstep(.12,1.,clip.y);
    col = mix(col,vec3(.78,.846,.9),haze * .24);
    // Orthographic clip w is 1. In perspective, soften the map into the horizon.
    return mix(col, horizon, smoothstep(fogRange.x,fogRange.y,1. / gl_FragCoord.w));
  }
`

export const terrainFragment =
  surfaceCommon +
  `
  varying vec2 vPoint, vClip;
  varying vec3 vTint;
  varying float vBiome;
  uniform sampler2D reliefMap, pastureMap;
  uniform float reliefReady, pastureReady;
  void main() {
    float depth = 1. / gl_FragCoord.w;
    float nearGround = (1. - smoothstep(9., 26., depth)) * float(!isOrthographic);
    float hill = texture2D(reliefMap, atlasUV(vPoint)).r - .808;
    float shore = 1. - smoothstep(.0, .065, coastDistance(vPoint));
    float hills = clamp(hill * 1.94,-.49,.41) * reliefReady;
    vec2 uv = mat2(.91,.41,-.41,.91) * vPoint;
    vec3 grain = texture2D(paper, uv / 6.).rgb - .5;
    float flecks = dot(grain,vec3(.33,.085,.083)) * (.4 + .6 * detailLevel);
    vec3 col = vTint * (1. + hills + flecks);
    if (vBiome > .5 && (nearGround > 0. || detailLevel > 0.)) {
      float hidden = step(4.5, vBiome);
      float biome = vBiome - hidden * 4.;
      float forest = 1. - step(.5, abs(biome - 2.));
      float rock = 1. - step(.5, abs(biome - 3.));
      float desert = step(3.5, biome);
      // One local mask, sampled twice. Stretch the field systems with
      // broad noise and rotate the close detail to break repetition.
      vec3 farmland = vec3(.5 + grain.r, .5 + grain.b, .5);
      float stone = grain.b;
      if (pastureReady > .5) {
        farmland = texture2D(pastureMap, uv/9. + grain.r*.012).rgb;
        stone = texture2D(pastureMap, vPoint * .52).b - .5;
      }
      float meadow = texture2D(paper, vPoint / 11.).r;
      float planted = smoothstep(.18,.64, meadow + grain.r*.39) * (1.-.81*forest);
      float age = mix(meadow, farmland.r, planted);
      float dry = smoothstep(.47,.96,age + .19 * grain.r);
      vec3 grass = mix(vec3(.038,.099,.026),vec3(.25,.336,.067),smoothstep(.0,.6,age));
      vec3 earth = mix(grass, vec3(.62,.418,.121), dry);
      earth = mix(earth,vec3(.029,.119,.051),forest * .57);
      earth = mix(earth,vec3(.215,.192,.148),rock * smoothstep(.25,.71,meadow - grain.r));
      earth = mix(earth,vec3(.631,.418,.187),desert * .92);
      float furrows = (farmland.g - .5) * planted * (1.-.78*rock-.92*desert);
      float bumps = (farmland.b - .5) * (.61 + .54*rock) + stone * .58;
      earth *= max(.16,1. + furrows*.79 + bumps + hills*.54 + flecks);
      // Pull back into the existing political map. Geographic relief is
      // visible on the ink without ever displacing units or click targets.
      col *= 1. + detailLevel * (.17 * bumps + .34 * furrows);
      col = mix(col, earth * (1. - .47*hidden), nearGround*.929);
    }
    col = mix(col, vec3(.71,.554,.278), .24 * shore);
    col += max(0.,hills) * vec3(.125,.109,.072);
    gl_FragColor = vec4(daylight(col, vPoint, vClip), 1.);
    #include <colorspace_fragment>
  }
`
