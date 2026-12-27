import { Container, Graphics, Texture, type MeshSimple } from 'pixi.js';
import type { Pose } from '@nightlane/shared';
import { CITY } from './colors.ts';
import { ringMesh, setRing } from './ring.ts';
import { lineLight, RING_LEAD_MM, startFlash, startLight, startRing } from './startSign.ts';

/** The dark area goes to this distance from the start line, in mm. No table is larger. */
const FAR_MM = 5000;
const LIGHT = 0xeaf2ff;
/** Brightness of the light around the line between two flashes. */
const POOL_ALPHA = 0.55;

/**
 * Draws the sign for the start line in world mm (KONZEPT.md, section 8.3): a
 * bar of light across the road, the dark table around it, and the ring of light
 * that closes on it.
 *
 * The dark area is a mesh with a soft inner edge and a mesh without an edge
 * around it. A frame moves only the corners of these meshes and of the ring.
 */
export class StartLayer {
  /** The bar of light. It lies on the road, under the gliders. */
  readonly line = new Container();
  /** The dark area. It lies over the road and under the light of the gliders. */
  readonly night = new Container();
  /** The ring of light. It lies over the dark area. */
  readonly ring: MeshSimple;
  private readonly pool = new Graphics();
  private readonly edge: MeshSimple;
  private readonly rest: MeshSimple;
  private readonly textures: Texture[];

  /** reach: distance from the start line to the farthest corner of the devices. calm: for a device that asks for less motion. */
  constructor(
    private readonly start: Pose,
    private readonly width: number,
    private readonly zoom: number,
    private readonly reach: number,
    private readonly calm: boolean,
  ) {
    this.drawLine();
    this.textures = [Texture.from(shade((u) => u * u * (3 - 2 * u))), Texture.from(shade(() => 1)), Texture.from(glow())];
    this.edge = ringMesh(this.textures[0] as Texture);
    this.rest = ringMesh(this.textures[1] as Texture);
    this.night.addChild(this.edge, this.rest);
    this.ring = ringMesh(this.textures[2] as Texture);
    this.ring.blendMode = 'add';
    this.update(null);
  }

  /**
   * Draw the sign for the seconds until the start, negative after it. null
   * hides the sign. Returns the darkness around the start line, 0 to 1.
   */
  update(startIn: number | null): number {
    const line = startIn === null ? 0 : lineLight(startIn);
    this.line.visible = line > 0;
    this.line.alpha = line;
    this.pool.alpha = POOL_ALPHA + (startIn === null || this.calm ? 0 : (1 - POOL_ALPHA) * startFlash(startIn));
    const ring = startIn === null || this.calm ? null : startRing(startIn, this.reach);
    this.ring.visible = ring !== null;
    if (ring) {
      setRing(this.ring, this.start, Math.max(0, ring.front - RING_LEAD_MM), ring.end);
      this.ring.alpha = ring.light;
    }
    const light = startIn === null ? null : startLight(startIn, this.reach, this.width, this.zoom, this.calm);
    this.night.visible = light !== null;
    if (!light) return 0;
    setRing(this.edge, this.start, light.inner, light.outer);
    setRing(this.rest, this.start, light.outer, FAR_MM);
    this.edge.alpha = light.dark;
    this.rest.alpha = light.dark;
    return light.dark;
  }

  /** Remove the textures. Call this after the app is destroyed, as for the light wave. */
  destroyTextures(): void {
    for (const t of this.textures) t.destroy(true);
  }

  private drawLine(): void {
    const z = this.zoom;
    const half = this.width / 2;
    // The gliders stand on the line. Its ends go past the road, so they are always visible.
    const end = half + 8 * z;
    for (let r = 30; r > 0; r--) this.pool.ellipse(0, 0, r * z, half + r * z).fill({ color: LIGHT, alpha: 0.013 });
    const bar = new Graphics();
    for (let w = 12; w > 2; w--) bar.moveTo(0, -end).lineTo(0, end).stroke({ width: w * z, color: LIGHT, alpha: 0.045, cap: 'round' });
    bar.moveTo(0, -end).lineTo(0, end).stroke({ width: 1.8 * z, color: 0xffffff, cap: 'round' });
    this.pool.blendMode = 'add';
    bar.blendMode = 'add';
    this.line.addChild(this.pool, bar);
    this.line.position.set(this.start.x, this.start.y);
    this.line.rotation = this.start.heading;
  }
}

/** Darkness from the inner to the outer edge of a mesh. The color is a darker tone of the background. */
function shade(alpha: (u: number) => number): HTMLCanvasElement {
  return gradient([16, 8, 0].map((shift) => Math.round(((CITY.background >> shift) & 255) * 0.6)), alpha);
}

/** Light of the ring, from its inner to its outer edge: a short soft edge, a bright front, a long soft tail. */
function glow(): HTMLCanvasElement {
  const front = 0.07;
  return gradient([214, 230, 255], (u) => {
    if (u < front) return 0.9 * (u / front) ** 2;
    const d = (u - front) / (1 - front);
    return 0.52 * Math.exp(-((d / 0.05) ** 2)) + 0.38 * (1 - d) ** 2.2;
  });
}

/** Picture for a mesh: one color, with the opacity from its inner (0) to its outer edge (1). */
function gradient(rgb: readonly number[], alpha: (u: number) => number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 1;
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  const image = ctx.createImageData(canvas.width, 1);
  for (let i = 0; i < canvas.width; i++) {
    rgb.forEach((c, k) => (image.data[i * 4 + k] = c));
    image.data[i * 4 + 3] = Math.round(255 * alpha((i + 0.5) / canvas.width));
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}
