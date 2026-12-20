import * as THREE from "three";
import manifest from "./map-assets.json";
import type { GraphicsQuality } from "./map3d-visuals";

/** One mip chain serves both terrain and water. The base shaders stay usable
 * while the atlas decodes, and when the decoration is unavailable offline. */
export function createReliefSheet(markDirty: () => void) {
  const atlas = { value: null as THREE.Texture | null };
  const strength = { value: 0 };
  let requested = 0;
  let disposed = false;

  return {
    uniforms: { reliefSheet: atlas, reliefStrength: strength },
    setQuality(quality: GraphicsQuality, maxSize: number) {
      const width = Math.min(
        maxSize,
        quality === "low"
          ? 1024
          : quality === "medium"
            ? 2048
            : manifest.terrain.width,
      );
      if (disposed || requested === width) return;
      requested = width;
      new THREE.ImageLoader().load(manifest.terrain.url, (image) => {
        if (disposed || requested !== width) return;
        let source: HTMLImageElement | HTMLCanvasElement = image;
        if (width < image.width) {
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = Math.round((width * image.height) / image.width);
          const ctx = canvas.getContext("2d");
          if (!ctx) return;
          ctx.drawImage(image, 0, 0, width, canvas.height);
          source = canvas;
        }
        // Scalar relief mask. Never apply an sRGB conversion to this data.
        const sheet = new THREE.Texture(source);
        sheet.name = "europa-hillshade-and-shelf";
        sheet.needsUpdate = true;
        atlas.value?.dispose();
        atlas.value = sheet;
        strength.value = 1;
        markDirty();
      });
    },
    dispose() {
      disposed = true;
      atlas.value?.dispose();
      atlas.value = null;
      strength.value = 0;
    },
  };
}
