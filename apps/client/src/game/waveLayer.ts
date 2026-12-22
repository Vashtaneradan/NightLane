import { Graphics, MeshSimple, Texture, type Container } from 'pixi.js';
import type { Bounds } from '@nightlane/shared';
import { WAVE_LEAD_MM, WAVE_TAIL_MM, waveCalm, waveFront, type WinWave } from './winWave.ts';

/** Corners of the ring. With 160 corners, a ring with a radius of 1 m is still round to 0.2 mm. */
const CORNERS = 160;
const BAND = WAVE_TAIL_MM + WAVE_LEAD_MM;
/** Largest opacity of the calm version. */
const CALM_ALPHA = 0.2;

/**
 * Draws the light wave of the winner in world mm (KONZEPT.md, section 8.3).
 *
 * The ring is one mesh with a color gradient across it. A frame moves only its
 * corners, and the GPU draws it in one call, so it also runs on older phones.
 */
export class WaveLayer {
  readonly view: Container;
  private readonly ring: MeshSimple | null = null;
  private readonly texture: Texture | null = null;

  /**
   * calm: for a device that asks for less motion. Then the area, which must be
   * larger than the screen, gets the color softly, and nothing moves.
   */
  constructor(
    private readonly plan: WinWave,
    color: string,
    area: Bounds,
    calm: boolean,
  ) {
    if (calm) {
      this.view = new Graphics().rect(area.minX, area.minY, area.maxX - area.minX, area.maxY - area.minY).fill(color);
    } else {
      this.texture = Texture.from(gradient(color));
      this.ring = ringMesh(this.texture);
      this.view = this.ring;
    }
    this.view.blendMode = 'add';
    this.view.visible = false;
  }

  /** Draw the wave for a server time in ms. Returns the radius of the front in mm, or null when no front is there. */
  update(now: number): number | null {
    if (!this.ring) {
      this.view.alpha = waveCalm(this.plan, now) * CALM_ALPHA;
      this.view.visible = this.view.alpha > 0;
      return null;
    }
    const front = waveFront(this.plan, now);
    // Before the start, the ring has no size. The GPU gets its shader then, so the first frame of the wave is not late.
    this.ring.visible = front !== null || now < this.plan.startAt;
    if (front !== null) this.moveRing(this.ring, front);
    return front;
  }

  /**
   * Remove the color gradient. Call this after the app is destroyed: the mesh
   * shader of Pixi holds the last texture until then. The view goes with the app.
   */
  destroyTexture(): void {
    this.texture?.destroy(true);
  }

  private moveRing(ring: MeshSimple, front: number): void {
    const { x, y } = this.plan;
    const outer = front + WAVE_LEAD_MM;
    // Near the center there is not enough room for the whole tail.
    const inner = Math.max(0, front - WAVE_TAIL_MM);
    const u = (inner - (front - WAVE_TAIL_MM)) / BAND;
    const vertices = ring.vertices;
    const uvs = ring.geometry.uvs;
    for (let i = 0; i <= CORNERS; i++) {
      const angle = (i / CORNERS) * 2 * Math.PI;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const k = i * 4;
      vertices[k] = x + cos * inner;
      vertices[k + 1] = y + sin * inner;
      vertices[k + 2] = x + cos * outer;
      vertices[k + 3] = y + sin * outer;
      uvs[k] = u;
    }
    // The mesh sends the vertices to the GPU on its own, but not the uvs.
    ring.geometry.getBuffer('aUV').update();
  }
}

/** Ring with an inner and an outer corner at each angle. The texture goes from the inner to the outer edge. */
function ringMesh(texture: Texture): MeshSimple {
  const uvs = new Float32Array((CORNERS + 1) * 4);
  const indices = new Uint32Array(CORNERS * 6);
  for (let i = 0; i <= CORNERS; i++) uvs.set([0, 0.5, 1, 0.5], i * 4);
  for (let i = 0; i < CORNERS; i++) {
    const a = i * 2;
    indices.set([a, a + 1, a + 2, a + 1, a + 3, a + 2], i * 6);
  }
  return new MeshSimple({ texture, vertices: new Float32Array(uvs.length), uvs, indices });
}

/** Light across the ring, from the end of the tail to the lead: a soft tail, a bright front, a short soft edge. */
function gradient(color: string): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 1;
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  const n = Number.parseInt(color.slice(1), 16);
  const rgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  const image = ctx.createImageData(canvas.width, 1);
  for (let i = 0; i < canvas.width; i++) {
    // Distance from the front in mm. Negative: behind it.
    const d = ((i + 0.5) / canvas.width) * BAND - WAVE_TAIL_MM;
    const tail = d <= 0 ? 0.5 * (1 + d / WAVE_TAIL_MM) ** 2.2 : 0.5 * (1 - d / WAVE_LEAD_MM) ** 2;
    const crest = Math.exp(-((d / 2.4) ** 2));
    // The front is nearly white, like the core of a light trail.
    const white = 0.45 * crest;
    rgb.forEach((c, k) => (image.data[i * 4 + k] = Math.round(c + (255 - c) * white)));
    image.data[i * 4 + 3] = Math.round(255 * Math.min(1, tail + 0.45 * crest));
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}
