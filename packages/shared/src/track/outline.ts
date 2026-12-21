import type { Box } from '../layout/layout.ts';
import type { Area, Bridge, Road } from './area.ts';
import type { Corners } from './course.ts';

/**
 * Outline of a tree of devices, as a start for a free circuit (KONZEPT.md,
 * section 7.7). A random tree connects all devices over their edges. The road
 * goes once around the tree: over each edge of the tree there and back, and
 * with a U-turn at each end. Each tree gives another kind of track, for
 * example a C, an S or a T on the same devices. The lanes there and back do
 * not need a grid, so they also fit over short edges.
 *
 * The corners are only a start: they can break the road rules a little.
 */

/** One edge of the tree, seen from a device: the way out over it. */
interface Way {
  bridge: Bridge;
  to: number;
  /** Direction out of the device. */
  dx: number;
  dy: number;
  /** Middle of the two lanes on the edge between the devices. */
  x: number;
  y: number;
  /** Half the distance of the two lanes. */
  half: number;
}

/** Order of the directions from a point, counterclockwise, without inexact functions: 0 to 4. */
function around(dx: number, dy: number): number {
  const sum = Math.abs(dx) + Math.abs(dy) + 1e-12;
  const v = dx / sum;
  if (dy >= 0) return 1 - v;
  return 3 + v;
}

/** The corners of the way around a random tree, counterclockwise, or null when the devices have no tree with room for two lanes. */
export function treeOutline(area: Area, road: Road, rand: () => number): Corners | null {
  const n = area.bands.length;
  const ways: Way[][] = area.bands.map(() => []);
  const wide = area.bridges
    .map((bridge) => ({ bridge, along: bridge.acrossX ? bridge.box.maxY - bridge.box.minY : bridge.box.maxX - bridge.box.minX, key: rand() }))
    .filter((e) => e.along >= road.clear)
    .sort((p, q) => p.key - q.key);
  // Random tree: edges in a random order, each one that connects two groups.
  const group = area.bands.map((_, i) => i);
  let parts = n;
  for (const { bridge, along } of wide) {
    const { a, b, box, acrossX } = bridge;
    const ga = group[a] as number;
    const gb = group[b] as number;
    if (ga === gb) continue;
    group.forEach((g, i) => {
      if (g === gb) group[i] = ga;
    });
    parts--;
    const most = Math.min(along, 1.3 * road.pitch);
    const gap = road.clear + (most - road.clear) * rand();
    const free = along - gap;
    const mid = (acrossX ? box.minY : box.minX) + gap / 2 + free * rand();
    const x = acrossX ? (box.minX + box.maxX) / 2 : mid;
    const y = acrossX ? mid : (box.minY + box.maxY) / 2;
    const pa = area.bands[a] as Box;
    const pb = area.bands[b] as Box;
    const sign = acrossX ? (pb.minX + pb.maxX > pa.minX + pa.maxX ? 1 : -1) : pb.minY + pb.maxY > pa.minY + pa.maxY ? 1 : -1;
    const dx = acrossX ? sign : 0;
    const dy = acrossX ? 0 : sign;
    (ways[a] as Way[]).push({ bridge, to: b, dx, dy, x, y, half: gap / 2 });
    (ways[b] as Way[]).push({ bridge, to: a, dx: -dx, dy: -dy, x, y, half: gap / 2 });
  }
  if (parts > 1 || n < 2) return null;
  ways.forEach((list, d) => {
    const band = area.bands[d] as Box;
    const cx = (band.minX + band.maxX) / 2;
    const cy = (band.minY + band.maxY) / 2;
    list.sort((p, q) => around(p.x - cx, p.y - cy) - around(q.x - cx, q.y - cy));
  });
  const px: number[] = [];
  const py: number[] = [];
  const add = (x: number, y: number): void => {
    px.push(x);
    py.push(y);
  };
  // Walk around the tree on the right side, until the first way comes again.
  let device = 0;
  let out = 0;
  for (let k = 0; k < 2 * (n - 1); k++) {
    const way = (ways[device] as Way[])[out] as Way;
    const next = way.to;
    const list = ways[next] as Way[];
    const into = list.findIndex((w) => w.bridge === way.bridge);
    const from = (into + 1) % list.length;
    const leave = list[from] as Way;
    const band = area.bands[next] as Box;
    // Lane into the device and lane out of it, each on the right side of its direction.
    const ix = way.x + way.dy * way.half;
    const iy = way.y - way.dx * way.half;
    const ox = leave.x + leave.dy * leave.half;
    const oy = leave.y - leave.dx * leave.half;
    if (from === into) {
      // The end of a branch: a U-turn near the far edge, as wide as the device allows.
      const depth = 0.55 + 0.45 * rand();
      const w = Math.max(way.half, road.rMin * (1 + 0.4 * rand()));
      if (way.dx !== 0) {
        const x = way.dx > 0 ? way.x + (band.maxX - way.x) * depth : way.x + (band.minX - way.x) * depth;
        const mid = Math.max(band.minY + w, Math.min(band.maxY - w, way.y));
        add(x, mid - way.dx * w);
        add(x, mid + way.dx * w);
      } else {
        const y = way.dy > 0 ? way.y + (band.maxY - way.y) * depth : way.y + (band.minY - way.y) * depth;
        const mid = Math.max(band.minX + w, Math.min(band.maxX - w, way.x));
        add(mid + way.dy * w, y);
        add(mid - way.dy * w, y);
      }
    } else if (way.dx * leave.dx + way.dy * leave.dy === 0) {
      // Around a corner: where the two lanes meet.
      if (way.dx !== 0) add(ox, iy);
      else add(ix, oy);
    } else if (way.dx === leave.dx && way.dy === leave.dy) {
      // Straight on. The lanes are not in one line when the devices are not.
      if (way.dx !== 0 ? Math.abs(iy - oy) > 2 : Math.abs(ix - ox) > 2) {
        add(ix, iy);
        add(ox, oy);
      }
    } else {
      // Back over another edge on the same side.
      const depth = 0.3 + 0.6 * rand();
      if (way.dx !== 0) {
        const x = way.x + ((way.dx > 0 ? band.maxX : band.minX) - way.x) * depth;
        add(x, iy);
        add(x, oy);
      } else {
        const y = way.y + ((way.dy > 0 ? band.maxY : band.minY) - way.y) * depth;
        add(ix, y);
        add(ox, y);
      }
    }
    device = next;
    out = from;
  }
  return { x: px, y: py };
}
