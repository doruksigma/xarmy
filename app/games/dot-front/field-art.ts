import type { Point } from "./config";
import type { MapId } from "./terrain";

/** Only the requested battlefield is decoded. The ordinary tile raster is a
 * synchronous fallback for slow networks, unavailable WebP and offline play. */
export function loadPlate(name: MapId | "relief", ready: (plate: HTMLImageElement) => void, thumbnail = false) {
  if (typeof Image === "undefined") return () => {};
  const plate = new Image();
  const compact = window.matchMedia?.("(pointer: coarse), (max-width: 780px)").matches;
  const size = thumbnail ? "-thumb" : compact && name !== "relief" ? "-s" : "";
  plate.decoding = "async";
  plate.onload = () => ready(plate);
  plate.src = `/dot-front/art/${name}${size}.webp`;
  return () => { plate.onload = null; };
}

/** Enamel rim and directional glint. Rotationally symmetric marker shapes
 * remain legible even without colour. Dense views cache these marks in sprites. */
export function enamel(ctx: CanvasRenderingContext2D, at: Point, radius: number) {
  ctx.lineWidth = radius * .24;
  ctx.strokeStyle = "#08162765";
  ctx.beginPath(); ctx.arc(at.x, at.y, radius * .78, .12, 2.64); ctx.stroke();
  ctx.lineWidth = radius * .15;
  ctx.strokeStyle = "#ffffff9c";
  ctx.beginPath(); ctx.arc(at.x, at.y, radius * .71, 3.35, 4.87); ctx.stroke();
}

/** A single reusable impact stamp. It follows the simulation's existing
 * flash lifetime, with no particle list, additional clock or fog state. */
let flare: HTMLCanvasElement | undefined;
export function impact(ctx: CanvasRenderingContext2D, at: Point, radius: number) {
  if (!flare) {
    const sprite = document.createElement("canvas");
    sprite.width = sprite.height = 64;
    const brush = sprite.getContext("2d");
    const heat = brush?.createRadialGradient(32, 32, 0, 32, 32, 31);
    if (!brush || !heat) return;
    heat.addColorStop(0, "#ffffee");
    heat.addColorStop(.18, "#ffe084ef");
    heat.addColorStop(.45, "#ff8c24af");
    heat.addColorStop(1, "#e6490e00");
    brush.fillStyle = heat; brush.fillRect(0, 0, 64, 64);
    brush.strokeStyle = "#fff9c8"; brush.lineWidth = 2;
    for (let i = 0; i < 9; i++) {
      const a = i * 2 * Math.PI / 9, x = Math.cos(a), y = Math.sin(a);
      brush.beginPath(); brush.moveTo(32 + x * 12, 32 + y * 12);
      brush.lineTo(32 + x * (i % 2 ? 19 : 28), 32 + y * (i % 2 ? 19 : 28)); brush.stroke();
    }
    flare = sprite;
  }
  ctx.drawImage(flare, at.x - radius, at.y - radius, radius * 2, radius * 2);
}
