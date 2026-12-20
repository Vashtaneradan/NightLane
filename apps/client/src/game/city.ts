import { Graphics } from 'pixi.js';
import type { Bounds, TrackGeometry } from '@nightlane/shared';
import { CITY } from './colors.ts';
import { mulberry32 } from './random.ts';

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Draw the night city around the track: flat dark blocks, some parks and a few
 * warm window lights (KONZEPT.md, section 8.2). All sizes are in mm.
 */
export function drawCity(geo: TrackGeometry, area: Bounds, seed = 7): Graphics {
  const g = new Graphics();
  const rnd = mulberry32(seed);
  const centerline = geo.sampleOffsetLine(0, 4);
  const clearance = geo.track.width / 2 + 6;

  const isFree = (r: Rect): boolean => {
    for (const p of centerline) {
      const dx = Math.max(r.x - p.x, 0, p.x - (r.x + r.w));
      const dy = Math.max(r.y - p.y, 0, p.y - (r.y + r.h));
      if (dx * dx + dy * dy < clearance * clearance) return false;
    }
    return true;
  };

  const street = 5;
  const blockSize = 34;
  const lights: { x: number; y: number }[] = [];

  const drawBlock = (r: Rect): void => {
    if (r.w < 6 || r.h < 6) return;
    if (rnd() < 0.12) {
      g.roundRect(r.x, r.y, r.w, r.h, 3).fill(CITY.park);
      const trees = Math.floor((r.w * r.h) / 70);
      for (let i = 0; i < trees; i++) {
        g.circle(r.x + 2 + rnd() * (r.w - 4), r.y + 2 + rnd() * (r.h - 4), 1.2 + rnd() * 1.4).fill(CITY.tree);
      }
      return;
    }
    // A block is split into a few houses with slightly different roof colors.
    const split = r.w > r.h ? 'x' : 'y';
    const parts = 1 + Math.floor(rnd() * 3);
    let offset = 0;
    const total = split === 'x' ? r.w : r.h;
    for (let i = 0; i < parts; i++) {
      const size = i === parts - 1 ? total - offset : total * (0.25 + rnd() * 0.4);
      const house: Rect =
        split === 'x' ? { x: r.x + offset, y: r.y, w: size - 0.8, h: r.h } : { x: r.x, y: r.y + offset, w: r.w, h: size - 0.8 };
      offset += size;
      if (house.w <= 1 || house.h <= 1) continue;
      const color = CITY.blocks[Math.floor(rnd() * CITY.blocks.length)] as number;
      g.rect(house.x, house.y, house.w, house.h).fill(color);
      if (rnd() < 0.18) lights.push({ x: house.x + 1.5 + rnd() * (house.w - 3), y: house.y + 1.5 + rnd() * (house.h - 3) });
    }
  };

  for (let x = area.minX; x < area.maxX; x += blockSize + street) {
    for (let y = area.minY; y < area.maxY; y += blockSize + street) {
      const w = blockSize - rnd() * 10;
      const h = blockSize - rnd() * 10;
      const block: Rect = { x, y, w, h };
      if (isFree(block)) {
        drawBlock(block);
        continue;
      }
      // Near the road: try the four quarters of the block.
      const hw = (w - street / 2) / 2;
      const hh = (h - street / 2) / 2;
      for (const q of [
        { x, y, w: hw, h: hh },
        { x: x + hw + street / 2, y, w: hw, h: hh },
        { x, y: y + hh + street / 2, w: hw, h: hh },
        { x: x + hw + street / 2, y: y + hh + street / 2, w: hw, h: hh },
      ]) {
        if (isFree(q)) drawBlock(q);
      }
    }
  }

  for (const l of lights) {
    g.circle(l.x, l.y, 2.2).fill({ color: CITY.window, alpha: 0.08 });
    g.circle(l.x, l.y, 0.7).fill({ color: CITY.window, alpha: 0.75 });
  }
  return g;
}
