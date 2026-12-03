import { WORLD_HEIGHT, WORLD_WIDTH } from "./geography";
import type { WorldUnit } from "./types";
import type { View } from "./render";

const BIN = 16, COLUMNS = Math.ceil(WORLD_WIDTH / BIN);

/** Presentation only: simulation and minimap retain every authoritative unit.
 * Visibility provides an immutable list per snapshot/tick. Reuse that identity
 * and the viewport between high-refresh frames instead of rescanning the world.
 */
export class WorldPresentationIndex {
  private source?: readonly WorldUnit[];
  private indexed?: readonly WorldUnit[];
  private bins = new Map<number, WorldUnit[]>();
  private ordinal = new Map<number, number>();
  private view?: View;
  private result: readonly WorldUnit[] = [];

  clear(): void {
    this.source = this.indexed = undefined; this.view = undefined;
    this.result = []; this.bins.clear(); this.ordinal.clear();
  }

  query(visible: readonly WorldUnit[], view: View): readonly WorldUnit[] {
    const previous = this.view;
    if (this.source === visible && previous && previous.width === view.width && previous.height === view.height &&
      previous.scale === view.scale && previous.x === view.x && previous.y === view.y) return this.result;
    this.source = visible; this.view = { ...view };
    // Covers icon edges and the largest allowed four-second guest interpolation
    // correction. Entering/leaving the viewport cannot prematurely clip a dot.
    const padding = 10 + 24 / view.scale;
    const left = Math.max(0, -view.x / view.scale - padding), top = Math.max(0, -view.y / view.scale - padding);
    const right = Math.min(WORLD_WIDTH, (view.width - view.x) / view.scale + padding);
    const bottom = Math.min(WORLD_HEIGHT, (view.height - view.y) / view.scale + padding);
    if (left === 0 && top === 0 && right === WORLD_WIDTH && bottom === WORLD_HEIGHT) {
      if (this.indexed !== visible) { this.indexed = undefined; this.bins.clear(); this.ordinal.clear(); }
      return this.result = visible;
    }
    if (this.indexed !== visible) {
      this.bins.clear(); this.ordinal.clear(); this.indexed = visible;
      let ordinal = 0;
      for (const unit of visible) {
        this.ordinal.set(unit.id, ordinal++);
        const key = Math.floor(unit.y / BIN) * COLUMNS + Math.floor(unit.x / BIN);
        let bucket = this.bins.get(key); if (!bucket) this.bins.set(key, bucket = []);
        bucket.push(unit);
      }
    }
    const buckets: WorldUnit[][] = [];
    let candidates = 0;
    const inside = (unit: WorldUnit) => unit.x >= left && unit.x <= right && unit.y >= top && unit.y <= bottom;
    for (let row = Math.floor(top / BIN); row <= Math.min(Math.ceil(WORLD_HEIGHT / BIN) - 1, Math.floor(bottom / BIN)); row++) {
      for (let col = Math.floor(left / BIN); col <= Math.min(COLUMNS - 1, Math.floor(right / BIN)); col++) {
        const bucket = this.bins.get(row * COLUMNS + col); if (!bucket) continue;
        candidates += bucket.length;
        // A wide or densely packed view is cheaper to filter in canonical order
        // than to gather and sort most of the world's formations.
        if (candidates > visible.length / 2) return this.result = visible.filter(inside);
        buckets.push(bucket);
      }
    }
    const result: WorldUnit[] = [];
    for (const bucket of buckets) for (const unit of bucket) if (inside(unit)) result.push(unit);
    // Preserve canonical draw stacking when the renderer reuses this subset.
    result.sort((a, b) => this.ordinal.get(a.id)! - this.ordinal.get(b.id)!);
    return this.result = result;
  }
}
