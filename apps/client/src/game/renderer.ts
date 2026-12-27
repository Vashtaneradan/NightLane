import { Application, BlurFilter, Container, Graphics, GraphicsPath, Rectangle, Text } from 'pixi.js';
import type { Bounds, Lane, Pose, TileRect, TrackCrossing, TrackGeometry } from '@nightlane/shared';
import { seamsOf, trackScale } from '@nightlane/shared';
import { drawCity } from './city.ts';
import { CITY, playerColor, seamColor } from './colors.ts';
import { mulberry32 } from './random.ts';
import { StartLayer } from './startLayer.ts';
import { LANE_LINE_MM, VEHICLE_UNIT, vehicle, WING_SHADE } from './vehicles.ts';
import { WaveLayer } from './waveLayer.ts';
import { farthest, type WinWave } from './winWave.ts';

/** What the renderer needs to know about one car in one frame. */
export interface CarVisual {
  /** Pose of the car, or null when it is not visible. */
  pose: Pose | null;
  /** True when the car is on the lower diagonal of a bridge. Under the bridge it is not visible. */
  under?: boolean;
  alpha: number;
  /** 0 to 1. Makes the car shake and the light trail fray. */
  slip: number;
  gas: boolean;
  braking: boolean;
  /** False when the car leaves no light trail in this frame (blinking before the respawn). */
  trail: boolean;
  /** New points of the light trail since the last frame, oldest first. */
  trailPoints: readonly { x: number; y: number; under?: boolean }[];
  /** Spark burst in this frame, at this position. */
  sparks?: { x: number; y: number } | undefined;
  /** Damaged glider (KONZEPT.md, section 8.9): smoke and flickering engines. */
  damaged?: boolean | undefined;
}

interface TrailPoint {
  x: number;
  y: number;
  t: number;
  gas: boolean;
  /** True when this point does not connect to the point before it. */
  gap: boolean;
}

interface CarSprite {
  color: number;
  body: Container;
  /** Soft shadow on the road. It hides the lane line around the glider. */
  shadow: Graphics;
  /** Engines of the glider. They light up when the player gives gas. */
  tail: Graphics;
  beam: Graphics;
  halo: Container;
  trail: TrailPoint[];
  trailOpen: boolean;
}

interface CurveDot {
  x: number;
  y: number;
  g: Graphics;
  glow: number;
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  age: number;
}

/**
 * Soft edge of the shadow under a glider: strokes around its shape, from wide
 * to narrow. Width in path units (0.1 mm) and opacity.
 */
const SHADOW_EDGE = [
  [30, 0.12],
  [26, 0.14],
  [22, 0.18],
  [18, 0.22],
  [14, 0.3],
  [10, 0.4],
] as const;

/** Smoke puffs per second behind a damaged glider. */
const SMOKE_RATE = 18;
const SMOKE_LIFE = 0.9;
/** Distance from the glider center to the engines, in mm. */
const ENGINE_REAR = 4.5;

const TRAIL_LIFE_GAS = 0.6;
const TRAIL_LIFE_IDLE = 0.35;
/** Trail points in one stroke call. Fewer calls keep the frame rate up on phones. */
const TRAIL_RUN = 6;

/**
 * Typical size of a CSS pixel on a phone (KONZEPT.md, section 6.3).
 * Used for ?scale=mm, to see the track in real size.
 */
export const MM_PER_CSS_PX = 0.16;

/**
 * fit: the whole track fits into the screen.
 * follow: real mm, the camera follows car 1.
 * tile: real mm, the screen shows its own tile of the device layout (setTileView).
 */
export type ViewMode = 'fit' | 'follow' | 'tile';

export interface RendererOptions {
  view: ViewMode;
  /** Player color index of each car. Default: the car index. */
  colors?: readonly number[] | undefined;
  /** Glider of each car (index into VEHICLES). Default: the color index. */
  vehicles?: readonly number[] | undefined;
  /** Car whose lane this device shows brighter, with a glow. */
  own?: number | undefined;
  /** Device tiles to draw as outlines above the track (debug view). */
  devices?: readonly TileRect[] | undefined;
}

/** Area of the world that one device shows (KONZEPT.md, section 7.4). */
export interface TileView {
  /** Center of the tile in world mm. */
  cx: number;
  cy: number;
  /** Screen direction of world north, in clockwise quarter turns (see Rotation in the layout). */
  rotation: number;
  mmPerPx: number;
}

function hex(color: string): number {
  return Number.parseInt(color.slice(1), 16);
}

/** Mix a color with the night background. k = 0 keeps the color, k = 1 gives the background. */
function darken(color: number, k: number): number {
  const bg = CITY.background;
  let out = 0;
  for (const shift of [16, 8, 0]) {
    const c = (color >> shift) & 255;
    const b = (bg >> shift) & 255;
    out |= Math.round(c * (1 - k) + b * k) << shift;
  }
  return out;
}

export class Renderer {
  readonly app = new Application();
  private readonly root = new Container();
  private readonly trailLayer = new Graphics();
  private readonly glowLayer = new Container();
  private readonly glowTrail = new Graphics();
  private readonly carLayer = new Container();
  /** Shadows of the gliders: above the road and its lines, below the light trails. */
  private readonly shadowLayer = new Container();
  /** Gliders on the lower diagonal of a bridge. This layer is below the bridge. */
  private readonly underLayer = new Container();
  /** Area of the bridge deck: middle, direction of the upper diagonal, half width and half length in mm. */
  private deck: { x: number; y: number; dx: number; dy: number; half: number; span: number } | null = null;
  private readonly fxLayer = new Graphics();
  private readonly blur = new BlurFilter({ strength: 8, quality: 3 });
  private readonly cars: CarSprite[] = [];
  private readonly dots: CurveDot[] = [];
  private readonly sparks: Spark[] = [];
  /** Smoke behind damaged gliders. Normal blend, so it darkens the light trails a little. */
  private readonly smokeLayer = new Graphics();
  private readonly smoke: Spark[] = [];
  /** Smoke puffs that are due for each car, with fraction. */
  private smokeDue: number[] = [];
  private readonly rnd = mulberry32(99);
  private readonly bounds: Bounds;
  private scale = 1;
  /**
   * Zoom of the track (KONZEPT.md, section 7.6). The gliders and the details
   * of the road are smaller by the same factor on a smaller track.
   */
  private readonly zoom: number;
  private camera: { x: number; y: number } | null = null;
  private tileView: TileView | null = null;
  private readonly labelLayer = new Container();
  private readonly labels: (Text | null)[] = [];
  private labelTexts: (string | null)[] = [];
  /** Sign for the start line before the start. */
  private startLayer: StartLayer | null = null;
  /** Seconds until the start, negative after it. null: no sign. */
  private startIn: number | null = null;
  /** Glow of the own lane. */
  private ownGlow: Graphics | null = null;
  /** Light wave of the winner at the end of the race, with the radius of its front in the last frame. */
  private wave: { plan: WinWave; layer: WaveLayer; front: number } | null = null;

  constructor(
    private readonly geo: TrackGeometry,
    private readonly lanes: readonly Lane[],
    private readonly options: RendererOptions = { view: 'fit' },
  ) {
    const b = geo.bounds(12);
    for (const t of options.devices ?? []) {
      b.minX = Math.min(b.minX, t.x - 4);
      b.minY = Math.min(b.minY, t.y - 4);
      b.maxX = Math.max(b.maxX, t.x + t.w + 4);
      b.maxY = Math.max(b.maxY, t.y + t.h + 4);
    }
    this.bounds = b;
    this.zoom = trackScale(geo.track);
    // The glow does not need full resolution.
    this.blur.resolution = 0.5;
  }

  async init(host: HTMLElement): Promise<void> {
    await this.app.init({
      background: CITY.background,
      resizeTo: host,
      antialias: true,
      autoDensity: true,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
    });
    host.appendChild(this.app.canvas);

    const cityArea: Bounds = {
      minX: this.bounds.minX - 600,
      minY: this.bounds.minY - 600,
      maxX: this.bounds.maxX + 600,
      maxY: this.bounds.maxY + 600,
    };
    this.root.addChild(drawCity(this.geo, cityArea));
    this.root.addChild(this.drawRoad());
    // A bridge covers the gliders under it (KONZEPT.md, section 7.5).
    const crossing = this.geo.track.crossing;
    if (crossing?.bridge) {
      this.root.addChild(this.underLayer);
      const deck = new Graphics();
      this.drawCrossing(deck, crossing);
      this.root.addChild(deck);
    }

    this.root.addChild(this.shadowLayer);

    const lamps = this.drawLamps();
    lamps.blendMode = 'add';
    this.root.addChild(lamps);

    const dotLayer = new Container();
    dotLayer.blendMode = 'add';
    this.createCurveDots(dotLayer);
    this.root.addChild(dotLayer);

    this.trailLayer.blendMode = 'add';
    this.root.addChild(this.trailLayer);

    this.glowLayer.blendMode = 'add';
    this.glowLayer.filters = [this.blur];
    this.glowLayer.addChild(this.glowTrail);
    const own = this.options.own;
    const ownLane = own === undefined ? undefined : this.lanes[own];
    if (own !== undefined && ownLane) {
      const color = hex(playerColor(this.options.colors?.[own] ?? own));
      const pts = this.geo.sampleOffsetLine(ownLane.offset, 2, true).flatMap((p) => [p.x, p.y]);
      this.ownGlow = new Graphics().poly(pts, true).stroke({ width: 2.4, color, alpha: 0.22 });
      this.glowLayer.addChild(this.ownGlow);
    }
    this.root.addChild(this.glowLayer);

    this.root.addChild(this.smokeLayer);
    this.root.addChild(this.carLayer);
    this.fxLayer.blendMode = 'add';
    this.root.addChild(this.fxLayer);
    this.root.addChild(this.labelLayer);
    if (this.options.devices) this.root.addChild(this.drawDevices(this.options.devices));

    this.lanes.forEach((_, i) => this.cars.push(this.createCar(i)));
    this.app.stage.addChild(this.root);

    this.layout();
    this.app.renderer.on('resize', () => this.layout());
  }

  /** Show the tile of this device. Call again when the screen turns. */
  setTileView(view: TileView): void {
    this.tileView = view;
    if (this.app.renderer) this.layout();
  }

  /** CSS px on the screen for 1 mm in the world, with the current view. */
  get pxPerMm(): number {
    return this.scale;
  }

  /** Screen points in CSS px of world points in mm, with the current view. */
  toScreen(points: readonly { x: number; y: number }[]): { x: number; y: number }[] {
    this.root.updateLocalTransform();
    const m = this.root.localTransform;
    return points.map((p) => ({ x: m.a * p.x + m.c * p.y + m.tx, y: m.b * p.x + m.d * p.y + m.ty }));
  }

  /** Remove light trails and sparks, for example after a restart. */
  reset(): void {
    for (const car of this.cars) {
      car.trail = [];
      car.trailOpen = false;
    }
    this.sparks.length = 0;
    this.smoke.length = 0;
    this.camera = null;
  }

  /**
   * Small picture of the screen as a JPEG data URL, for the background of the
   * result. scale is in image px for each CSS px. Null before init.
   */
  picture(scale = 0.5): string | null {
    if (!this.app.renderer) return null;
    const { width, height } = this.app.screen;
    const canvas = this.app.renderer.extract.canvas({
      target: this.app.stage,
      frame: new Rectangle(0, 0, width, height),
      resolution: scale,
      clearColor: CITY.background,
    });
    return canvas.toDataURL?.('image/jpeg', 0.8) ?? null;
  }

  destroy(): void {
    this.app.destroy(true, { children: true });
    this.wave?.layer.destroyTexture();
    this.wave = null;
    this.startLayer?.destroyTextures();
    this.startLayer = null;
  }

  /**
   * Fit the track into the screen. On a portrait screen the world turns by 90°
   * when the track gets bigger that way.
   */
  private layout(): void {
    const w = this.app.screen.width;
    const h = this.app.screen.height;
    this.root.position.set(w / 2, h / 2);
    if (this.options.view === 'tile') {
      const v = this.tileView ?? { cx: 0, cy: 0, rotation: 0, mmPerPx: MM_PER_CSS_PX };
      this.scale = 1 / v.mmPerPx;
      this.root.pivot.set(v.cx, v.cy);
      // y up in the world: north is the top edge of the screen at rotation 0.
      // Each quarter turn turns the world clockwise on the screen.
      this.root.scale.set(this.scale, -this.scale);
      this.root.rotation = (v.rotation * Math.PI) / 2;
      this.blur.strength = Math.max(2, this.scale * 1.6);
      return;
    }
    if (this.options.view === 'follow') {
      this.scale = 1 / MM_PER_CSS_PX;
      this.root.scale.set(this.scale, -this.scale);
      this.root.rotation = 0;
      this.blur.strength = Math.max(2, this.scale * 1.6);
      return;
    }
    const bw = this.bounds.maxX - this.bounds.minX;
    const bh = this.bounds.maxY - this.bounds.minY;
    const flat = Math.min(w / bw, h / bh);
    const turned = Math.min(w / bh, h / bw);
    const rotate = turned > flat * 1.05;
    this.scale = rotate ? turned : flat;
    this.root.pivot.set((this.bounds.minX + this.bounds.maxX) / 2, (this.bounds.minY + this.bounds.maxY) / 2);
    // The world uses y up (math convention). The screen uses y down.
    this.root.scale.set(this.scale, -this.scale);
    this.root.rotation = rotate ? -Math.PI / 2 : 0;
    this.blur.strength = Math.max(2, this.scale * 1.6);
  }

  private drawRoad(): Graphics {
    const g = new Graphics();
    const half = this.geo.track.width / 2;
    const center = this.geo.sampleOffsetLine(0, 2);
    const flat = (pts: Pose[]): number[] => pts.flatMap((p) => [p.x, p.y]);

    g.poly(flat(center), true).stroke({ width: this.geo.track.width + 6 * this.zoom, color: CITY.sidewalk, join: 'round' });
    g.poly(flat(center), true).stroke({ width: this.geo.track.width, color: CITY.road, join: 'round' });

    // Edges as thin bright lines.
    for (const off of [-half, half]) {
      g.poly(flat(this.geo.sampleOffsetLine(off, 2)), true).stroke({ width: 0.5, color: CITY.edge, alpha: 0.6 });
    }

    // Lane crossings: a lighter part of the road with a few cross lines, so the
    // crossing is clear before the cars reach it (KONZEPT.md, section 7.5).
    for (const zone of this.geo.swapZones) {
      const pts: Pose[] = [];
      for (let i = zone.from; i <= zone.to; i++) {
        const seg = this.geo.track.segments[i];
        if (!seg) continue;
        const n = Math.max(1, Math.ceil(seg.length / 2));
        for (let k = 0; k <= n; k++) pts.push(this.geo.offsetPoseAt(i, (seg.length * k) / n, 0, false));
      }
      g.poly(flat(pts), false).stroke({ width: this.geo.track.width, color: 0xffffff, alpha: 0.05 });
      for (const end of [pts[0], pts[pts.length - 1]]) {
        if (!end) continue;
        const nx = -Math.sin(end.heading);
        const ny = Math.cos(end.heading);
        g.moveTo(end.x - nx * half, end.y - ny * half)
          .lineTo(end.x + nx * half, end.y + ny * half)
          .stroke({ width: 0.5, color: CITY.edge, alpha: 0.5 });
      }
    }

    this.drawElements(g);

    // Each lane as a thin line in the color of its car. The lanes cross only in
    // the crossings. The own lane is brighter.
    this.lanes.forEach((lane, i) => {
      const color = hex(playerColor(this.options.colors?.[i] ?? i));
      const own = this.options.own === i;
      const pts = flat(this.geo.sampleOffsetLine(lane.offset, 1.5, true));
      g.poly(pts, true).stroke({ width: this.laneLine(own), color, alpha: own ? 0.8 : 0.3 });
    });

    const crossing = this.geo.track.crossing;
    if (crossing && !crossing.bridge) this.drawCrossing(g, crossing);

    // Start and finish line as a small checker pattern across the road.
    const start = this.geo.segStartPose[0] as Pose;
    const sq = 2.5 * this.zoom;
    const nx = -Math.sin(start.heading);
    const ny = Math.cos(start.heading);
    const tx = Math.cos(start.heading);
    const ty = Math.sin(start.heading);
    const count = Math.round(this.geo.track.width / sq);
    for (let row = 0; row < 2; row++) {
      for (let i = 0; i < count; i++) {
        if ((i + row) % 2 === 1) continue;
        const o = -half + i * sq;
        const a = row * sq - sq;
        const x0 = start.x + nx * o + tx * a;
        const y0 = start.y + ny * o + ty * a;
        g.poly([x0, y0, x0 + nx * sq, y0 + ny * sq, x0 + nx * sq + tx * sq, y0 + ny * sq + ty * sq, x0 + tx * sq, y0 + ty * sq]).fill({
          color: 0xe8eefc,
          alpha: 0.55,
        });
      }
    }
    return g;
  }

  /** Width of a lane line in mm. It gets smaller with the track, like the gliders. */
  private laneLine(own: boolean): number {
    return (own ? LANE_LINE_MM.own : LANE_LINE_MM.other) * this.zoom;
  }

  /**
   * The X of a figure eight (KONZEPT.md, section 7.5). A crossing is a lighter
   * part of both diagonals. A bridge draws diagonal b again over diagonal a,
   * with a shadow, rails and its lanes, so diagonal a is hidden under it.
   */
  private drawCrossing(g: Graphics, crossing: TrackCrossing): void {
    const half = this.geo.track.width / 2;
    const span = half / Math.max(0.3, crossing.sin) + 8 * this.zoom;
    const part = (i: number, offset: number): number[] => {
      const seg = this.geo.track.segments[i];
      if (!seg) return [];
      const from = Math.max(0, seg.length / 2 - span);
      const to = Math.min(seg.length, seg.length / 2 + span);
      const pts: number[] = [];
      for (let u = from; u <= to + 1e-9; u += 1.5) {
        const p = this.geo.offsetPoseAt(i, Math.min(u, to), offset, false);
        pts.push(p.x, p.y);
      }
      return pts;
    };
    if (!crossing.bridge) {
      for (const i of [crossing.a, crossing.b]) g.poly(part(i, 0), false).stroke({ width: half * 2, color: 0xffffff, alpha: 0.05 });
      return;
    }
    const seg = this.geo.track.segments[crossing.b];
    if (seg) {
      const mid = this.geo.centerPose(crossing.b, seg.length / 2);
      this.deck = { x: mid.x, y: mid.y, dx: Math.cos(mid.heading), dy: Math.sin(mid.heading), half: half + 3 * this.zoom, span };
    }
    const z = this.zoom;
    const shadow = part(crossing.b, 0).map((v, k) => v + (k % 2 === 0 ? 1.6 * z : -1.6 * z));
    g.poly(shadow, false).stroke({ width: half * 2 + 6 * z, color: 0x000000, alpha: 0.45 });
    g.poly(part(crossing.b, 0), false).stroke({ width: half * 2 + 4 * z, color: CITY.sidewalk });
    g.poly(part(crossing.b, 0), false).stroke({ width: half * 2, color: CITY.road });
    for (const off of [-half - 1.6 * z, half + 1.6 * z]) g.poly(part(crossing.b, off), false).stroke({ width: 0.8, color: CITY.edge, alpha: 0.9 });
    this.lanes.forEach((lane, i) => {
      const color = hex(playerColor(this.options.colors?.[i] ?? i));
      const own = this.options.own === i;
      g.poly(part(crossing.b, lane.offset), false).stroke({ width: this.laneLine(own), color, alpha: own ? 0.8 : 0.3 });
    });
  }

  /**
   * Track elements (KONZEPT.md, section 7.5). A banked curve gets a light
   * gradient to its outer side and red and white curbs at the outer edge.
   */
  private drawElements(g: Graphics): void {
    const half = this.geo.track.width / 2;
    const flat = (pts: Pose[]): number[] => pts.flatMap((p) => [p.x, p.y]);
    const along = (i: number, offset: number, step: number): Pose[] => {
      const seg = this.geo.track.segments[i];
      if (!seg) return [];
      const n = Math.max(1, Math.ceil(seg.length / step));
      const pts: Pose[] = [];
      for (let k = 0; k <= n; k++) pts.push(this.geo.offsetPoseAt(i, (seg.length * k) / n, offset, false));
      return pts;
    };
    for (const zone of this.geo.track.grip ?? []) {
      const seg = this.geo.track.segments[zone.seg];
      if (!seg) continue;
      // Positive offsets are on the left. The outer side of a left turn is on the right.
      const outer = seg.curvature > 0 ? -1 : 1;
      if (zone.kind === 'banked') {
        for (let band = 0; band < 4; band++) {
          const o = outer * (half * (band + 0.5)) / 4;
          g.poly(flat(along(zone.seg, o, 2)), false).stroke({ width: half / 4 + 0.2, color: 0xffc46b, alpha: 0.04 + band * 0.05 });
        }
        const curb = along(zone.seg, outer * (half - 0.9 * this.zoom), 3 * this.zoom);
        for (let k = 0; k + 1 < curb.length; k++) {
          const a = curb[k] as Pose;
          const b = curb[k + 1] as Pose;
          g.moveTo(a.x, a.y)
            .lineTo(b.x, b.y)
            .stroke({ width: 1.6 * this.zoom, color: k % 2 === 0 ? 0xe5484d : 0xf2f2f2, alpha: 0.75 });
        }
      }
    }
  }

  /**
   * Outlines of virtual devices. Each device has a frame like a phone case,
   * and the shared edge of two neighbors has the same seam color. The frames
   * hide what is under them, as on a real device.
   */
  private drawDevices(tiles: readonly TileRect[]): Graphics {
    const g = new Graphics();
    tiles.forEach((t) => {
      // The case of the device: the frame around the screen (KONZEPT.md, section 6.4).
      const fx = t.frameX ?? 3;
      const fy = t.frameY ?? 3;
      g.roundRect(t.x - fx, t.y - fy, t.w + 2 * fx, t.h + 2 * fy, 6).fill({ color: 0x0b0f18, alpha: 0.94 });
      g.rect(t.x, t.y, t.w, t.h).cut();
      g.roundRect(t.x - fx, t.y - fy, t.w + 2 * fx, t.h + 2 * fy, 6).stroke({ width: 0.8, color: 0x8892a6, alpha: 0.7 });
      g.rect(t.x, t.y, t.w, t.h).stroke({ width: 0.4, color: 0xffffff, alpha: 0.35 });
    });
    seamsOf(tiles).forEach((s, i) => {
      g.moveTo(s.x1, s.y1).lineTo(s.x2, s.y2).stroke({ width: 1, color: hex(seamColor(i)), alpha: 0.8 });
    });
    return g;
  }

  /** Street lamps: weak round light pools on the road at fixed distances. */
  private drawLamps(): Graphics {
    const g = new Graphics();
    const half = this.geo.track.width / 2;
    const z = this.zoom;
    const left = this.geo.sampleOffsetLine(half + 2.5 * z, 55 * z);
    const right = this.geo.sampleOffsetLine(-half - 2.5 * z, 55 * z);
    const all = [...left.filter((_, i) => i % 2 === 0), ...right.filter((_, i) => i % 2 === 1)];
    for (const p of all) {
      for (let r = 14; r > 1; r -= 1) g.circle(p.x, p.y, r * z).fill({ color: CITY.lamp, alpha: 0.007 });
      g.circle(p.x, p.y, 0.9 * z).fill({ color: CITY.lamp, alpha: 0.9 });
    }
    return g;
  }

  /** Small dots at the outer edge of tight curves. They light up in the headlights. */
  private createCurveDots(layer: Container): void {
    const half = this.geo.track.width / 2;
    this.geo.track.segments.forEach((seg, i) => {
      if (Math.abs(seg.curvature) * this.zoom < 1 / 75) return;
      const outer = seg.curvature > 0 ? -(half + 1.5 * this.zoom) : half + 1.5 * this.zoom;
      const n = Math.floor(seg.length / (6 * this.zoom));
      for (let k = 1; k < n; k++) {
        const c = this.geo.centerPose(i, (seg.length * k) / n);
        const x = c.x - outer * Math.sin(c.heading);
        const y = c.y + outer * Math.cos(c.heading);
        const g = new Graphics().circle(0, 0, 0.6 * this.zoom).fill(0xffffff);
        g.position.set(x, y);
        g.alpha = 0.15;
        layer.addChild(g);
        this.dots.push({ x, y, g, glow: 0 });
      }
    });
  }

  private createCar(i: number): CarSprite {
    const colorIndex = this.options.colors?.[i] ?? i;
    const color = hex(playerColor(colorIndex));
    const dark = darken(color, WING_SHADE);
    // Glider shape (KONZEPT.md, section 8.8). The paths use 0.1 mm units.
    const v = vehicle(this.options.vehicles?.[i] ?? colorIndex);
    const path = (d: string) => new GraphicsPath(d);

    const shape = new Graphics();
    if (v.wing) shape.path(path(v.wing)).fill(darken(color, v.wingShade ?? WING_SHADE));
    shape.path(path(v.body)).fill(color);
    if (v.panel) shape.path(path(v.panel)).fill({ color: dark, alpha: 0.7 });
    shape.path(path(v.cockpit)).fill({ color: CITY.background, alpha: 0.62 });
    if (v.line) shape.path(path(v.line)).stroke({ width: 0.8, color: 0xffffff, alpha: 0.35, cap: 'round' });
    for (const l of v.lights) shape.circle(l.x, l.y, 1.4).fill(CITY.headlight);
    const tail = new Graphics().path(path(v.engines)).fill(0xffffff);
    shape.scale.set(VEHICLE_UNIT);
    tail.scale.set(VEHICLE_UNIT);
    const body = new Container();
    body.addChild(shape, tail);
    this.carLayer.addChild(body);

    // The gliders float: a soft dark shadow. The lane line has the color of the
    // glider and ends in the shadow, so the shape is clear.
    const shadow = new Graphics();
    const outlines = [v.wing, v.body].filter((d) => d !== '');
    for (const [width, alpha] of SHADOW_EDGE) {
      for (const d of outlines) shadow.path(path(d)).stroke({ width, color: CITY.shadow, alpha, cap: 'round', join: 'round' });
    }
    for (const d of outlines) shadow.path(path(d)).fill(CITY.shadow);
    shadow.scale.set(VEHICLE_UNIT * this.zoom);
    this.shadowLayer.addChild(shadow);

    const beam = new Graphics()
      .poly([4.5, -2, 4.5, 2, 38, 11, 42, 0, 38, -11])
      .fill({ color: CITY.headlight, alpha: 0.13 })
      .poly([4.5, -1.6, 4.5, 1.6, 20, 4.5, 20, -4.5])
      .fill({ color: CITY.headlight, alpha: 0.16 });
    // Soft glow around the glider and bright glow at the engines.
    const glow = new Graphics().path(path(v.body)).fill({ color, alpha: 0.3 }).path(path(v.engines)).fill(color);
    glow.scale.set(VEHICLE_UNIT);
    const halo = new Container();
    halo.addChild(new Graphics().circle(0, 0, 6).fill({ color, alpha: 0.18 }), glow);
    this.glowLayer.addChild(beam, halo);
    for (const c of [body, beam, halo]) c.scale.set(this.zoom);

    return { color, body, shadow, tail, beam, halo, trail: [], trailOpen: false };
  }

  /**
   * Prepare the sign for the start line (KONZEPT.md, section 8.3). tiles are
   * all devices on the table. calm: for a device that asks for less motion.
   */
  prepareStart(tiles: readonly TileRect[], calm: boolean): void {
    if (this.startLayer) return;
    const start = this.geo.segStartPose[0] as Pose;
    const layer = new StartLayer(start, this.geo.track.width, this.zoom, farthest(start, tiles), calm);
    this.root.addChildAt(layer.line, this.root.getChildIndex(this.shadowLayer));
    // The lamps and the dots at the curves get dark too. The gliders and their light stay bright.
    this.root.addChildAt(layer.night, this.root.getChildIndex(this.trailLayer));
    this.root.addChildAt(layer.ring, this.root.getChildIndex(this.trailLayer));
    this.startLayer = layer;
  }

  /** Show the sign for the start line in the next frame. startIn: seconds until the start, negative after it, or null for no sign. */
  setStart(startIn: number | null): void {
    this.startIn = startIn;
  }

  /**
   * Text next to a car, for example its place after the finish. null removes
   * the text. The text lies on the lane in front of the car and reads along it.
   */
  setLabels(texts: readonly (string | null)[]): void {
    this.labelTexts = [...texts];
  }

  /**
   * Light wave of the winner (KONZEPT.md, section 8.3). It goes over the road
   * and the gliders. calm: the screen gets the color softly, and nothing moves.
   */
  startWave(plan: WinWave, colorIndex: number, calm: boolean): void {
    if (this.wave) return;
    const b = this.bounds;
    const area: Bounds = { minX: b.minX - 600, minY: b.minY - 600, maxX: b.maxX + 600, maxY: b.maxY + 600 };
    const layer = new WaveLayer(plan, playerColor(colorIndex), area, calm);
    this.root.addChildAt(layer.view, this.root.getChildIndex(this.labelLayer));
    this.wave = { plan, layer, front: 0 };
  }

  /** Draw the light wave for a server time in ms. The dots at the curves light up when the front goes over them. */
  private updateWave(now: number): void {
    const wave = this.wave;
    if (!wave) return;
    const front = wave.layer.update(now);
    if (front === null) return;
    for (const d of this.dots) {
      const r = Math.hypot(d.x - wave.plan.x, d.y - wave.plan.y);
      if (r > wave.front && r <= front) d.glow = 1;
    }
    wave.front = front;
  }

  private updateLabels(visuals: readonly CarVisual[]): void {
    // Text height: most of one lane, so the texts of two lanes do not touch.
    const laneWidth = this.geo.track.width / Math.max(1, this.lanes.length);
    const height = Math.min(4.5 * this.zoom, Math.max(2.5 * this.zoom, laneWidth * 0.55));
    const fontSize = 48;
    visuals.forEach((v, i) => {
      const text = this.labelTexts[i] ?? null;
      let label = this.labels[i] ?? null;
      if (!text || !v.pose) {
        if (label) label.visible = false;
        return;
      }
      if (!label) {
        label = new Text({
          text,
          style: { fontFamily: 'system-ui, sans-serif', fontSize, fontWeight: '800', fill: this.cars[i]?.color ?? 0xffffff },
          resolution: 2,
        });
        this.labels[i] = label;
        this.labelLayer.addChild(label);
      }
      if (label.text !== text) label.text = text;
      label.visible = true;
      const k = height / fontSize;
      // y up in the world: the text needs a second flip to be readable.
      label.scale.set(k, -k);
      const h = v.pose.heading;
      const onScreen = this.root.rotation - h;
      const upsideDown = Math.cos(onScreen) < 0;
      label.rotation = upsideDown ? h + Math.PI : h;
      label.anchor.set(upsideDown ? 1 : 0, 0.5);
      const ahead = 8 * this.zoom;
      label.position.set(v.pose.x + ahead * Math.cos(h), v.pose.y + ahead * Math.sin(h));
    });
  }

  /** Draw one frame. time is in seconds, serverNow is the server time in ms (only for the light wave). */
  render(visuals: readonly CarVisual[], time: number, dt: number, serverNow = 0): void {
    this.trailLayer.clear();
    this.glowTrail.clear();

    visuals.forEach((v, i) => {
      const car = this.cars[i];
      if (!car) return;
      const visible = v.pose !== null && v.alpha > 0;
      // Under a bridge the glider goes below the bridge layer, and its light is off.
      const layer = v.under ? this.underLayer : this.carLayer;
      if (car.body.parent !== layer) {
        (v.under ? this.underLayer : this.shadowLayer).addChild(car.shadow);
        layer.addChild(car.body);
      }
      const covered = v.under === true && v.pose !== null && this.underDeck(v.pose.x, v.pose.y, 8 * this.zoom);
      car.body.visible = visible;
      car.shadow.visible = visible;
      car.beam.visible = visible && !covered;
      car.halo.visible = visible && !covered;

      if (v.pose && visible) {
        // Shake when the car slips (KONZEPT.md, section 8.3). Display only.
        const shake = v.slip * v.slip;
        const side = shake * 1.4 * this.zoom * Math.sin(time * 57 + i);
        const turn = shake * 0.22 * Math.sin(time * 39 + i * 2);
        const x = v.pose.x - side * Math.sin(v.pose.heading);
        const y = v.pose.y + side * Math.cos(v.pose.heading);
        for (const c of [car.body, car.shadow, car.beam, car.halo]) {
          c.position.set(x, y);
          c.rotation = v.pose.heading + turn;
          c.alpha = v.alpha;
        }
        car.tail.alpha = v.gas ? 1 : 0.55;
        if (v.damaged) {
          // The engines of a damaged glider flicker and smoke (KONZEPT.md, section 8.9).
          const flicker = flickerAt(time, i);
          car.tail.alpha *= flicker;
          car.halo.alpha = v.alpha * (0.35 + 0.65 * flicker);
          this.emitSmoke(i, x, y, v.pose.heading, dt);
        }

        this.lightCurveDots(x, y, v.pose.heading);
      }

      if (visible && v.trail) {
        for (const p of v.trailPoints) {
          if (p.under && this.underDeck(p.x, p.y, 3 * this.zoom)) {
            car.trailOpen = false;
            continue;
          }
          const fray = v.slip > 0.2 ? (this.rnd() - 0.5) * v.slip * 3 * this.zoom : 0;
          car.trail.push({ x: p.x + fray, y: p.y - fray, t: time, gas: v.gas, gap: !car.trailOpen });
          car.trailOpen = true;
        }
      } else {
        car.trailOpen = false;
      }

      if (v.sparks) this.spawnSparks(v.sparks.x, v.sparks.y);
      this.drawTrail(car, time);
    });

    const dark = this.startLayer?.update(this.startIn) ?? 0;
    if (this.ownGlow) this.ownGlow.alpha = 1 - dark;
    this.updateWave(serverNow);
    this.updateDots(dt);
    this.updateSparks(dt);
    this.updateSmoke(dt);
    this.updateLabels(visuals);
    if (this.options.view === 'follow') this.follow(visuals[0]?.pose ?? null, dt);
  }

  /** True when a point is under the bridge deck, or nearer to it than margin (mm). */
  private underDeck(x: number, y: number, margin: number): boolean {
    const d = this.deck;
    if (!d) return false;
    const px = x - d.x;
    const py = y - d.y;
    const along = px * d.dx + py * d.dy;
    const across = px * d.dy - py * d.dx;
    return Math.abs(along) < d.span + margin && Math.abs(across) < d.half + margin;
  }

  /** In real size the camera follows car 1, a little ahead of it. */
  private follow(pose: Pose | null, dt: number): void {
    if (!pose) return;
    const ahead = 25 * this.zoom;
    const target = { x: pose.x + ahead * Math.cos(pose.heading), y: pose.y + ahead * Math.sin(pose.heading) };
    if (!this.camera) this.camera = target;
    const k = Math.min(1, dt * 3);
    this.camera.x += (target.x - this.camera.x) * k;
    this.camera.y += (target.y - this.camera.y) * k;
    this.root.pivot.set(this.camera.x, this.camera.y);
  }

  /** Draw the trail in short runs of points, each run with one stroke call. */
  private drawTrail(car: CarSprite, time: number): void {
    while (car.trail.length > 0 && time - (car.trail[0] as TrailPoint).t > TRAIL_LIFE_GAS) car.trail.shift();
    let k = 1;
    while (k < car.trail.length) {
      const first = car.trail[k - 1] as TrailPoint;
      let end = k;
      while (end < car.trail.length && end - k < TRAIL_RUN && !(car.trail[end] as TrailPoint).gap) end++;
      if (end === k) {
        // The point at k starts a new part of the trail (respawn or restart).
        k++;
        continue;
      }
      const mid = car.trail[Math.min(car.trail.length - 1, (k + end) >> 1)] as TrailPoint;
      const life = mid.gas ? TRAIL_LIFE_GAS : TRAIL_LIFE_IDLE;
      const fade = 1 - (time - mid.t) / life;
      if (fade > 0) {
        const strength = mid.gas ? 1 : 0.6;
        for (const [g, width, alpha] of [
          [this.trailLayer, (0.6 + 1.4 * fade) * this.zoom, fade * 0.9 * strength],
          [this.glowTrail, (3 + 2 * fade) * this.zoom, fade * 0.5 * strength],
        ] as const) {
          g.moveTo(first.x, first.y);
          for (let i = k; i < end; i++) {
            const p = car.trail[i] as TrailPoint;
            g.lineTo(p.x, p.y);
          }
          g.stroke({ width, color: car.color, alpha, cap: 'round', join: 'round' });
        }
      }
      k = end;
    }
  }

  private lightCurveDots(x: number, y: number, heading: number): void {
    const fx = Math.cos(heading);
    const fy = Math.sin(heading);
    for (const d of this.dots) {
      const dx = d.x - x;
      const dy = d.y - y;
      const ahead = dx * fx + dy * fy;
      if (ahead < 3 * this.zoom || ahead > 42 * this.zoom) continue;
      const side = Math.abs(-dx * fy + dy * fx);
      if (side > 4 * this.zoom + ahead * 0.3) continue;
      d.glow = 1;
    }
  }

  private updateDots(dt: number): void {
    for (const d of this.dots) {
      d.g.alpha = 0.15 + 0.85 * d.glow;
      d.g.scale.set(1 + d.glow * 0.6);
      d.glow = Math.max(0, d.glow - dt * 2.5);
    }
  }

  private spawnSparks(x: number, y: number): void {
    for (let i = 0; i < 14; i++) {
      const angle = this.rnd() * Math.PI * 2;
      const speed = (30 + this.rnd() * 110) * this.zoom;
      this.sparks.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, life: 0.25 + this.rnd() * 0.3, age: 0 });
    }
  }

  private emitSmoke(i: number, x: number, y: number, heading: number, dt: number): void {
    let due = (this.smokeDue[i] ?? 0) + SMOKE_RATE * dt;
    const rx = x - ENGINE_REAR * this.zoom * Math.cos(heading);
    const ry = y - ENGINE_REAR * this.zoom * Math.sin(heading);
    while (due >= 1) {
      due -= 1;
      const angle = this.rnd() * Math.PI * 2;
      const speed = (2 + this.rnd() * 5) * this.zoom;
      this.smoke.push({ x: rx, y: ry, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, life: SMOKE_LIFE * (0.7 + this.rnd() * 0.6), age: 0 });
    }
    this.smokeDue[i] = due;
  }

  private updateSmoke(dt: number): void {
    this.smokeLayer.clear();
    for (let i = this.smoke.length - 1; i >= 0; i--) {
      const s = this.smoke[i] as Spark;
      s.age += dt;
      if (s.age >= s.life) {
        this.smoke.splice(i, 1);
        continue;
      }
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      const k = s.age / s.life;
      this.smokeLayer.circle(s.x, s.y, (0.8 + 2.6 * k) * this.zoom).fill({ color: CITY.smoke, alpha: 0.32 * (1 - k) });
    }
  }

  private updateSparks(dt: number): void {
    this.fxLayer.clear();
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i] as Spark;
      s.age += dt;
      if (s.age >= s.life) {
        this.sparks.splice(i, 1);
        continue;
      }
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.vx *= 1 - dt * 4;
      s.vy *= 1 - dt * 4;
      const fade = 1 - s.age / s.life;
      this.fxLayer.circle(s.x, s.y, (0.35 + 0.4 * fade) * this.zoom).fill({ color: CITY.spark, alpha: fade });
    }
  }
}

/** Brightness of the engines of a damaged glider, 0.15 to 1: mostly on, with short irregular drops. */
function flickerAt(time: number, i: number): number {
  const n = Math.sin(time * 23 + i * 1.7) + Math.sin(time * 37.3 + i * 4.1) + Math.sin(time * 11.9 + i);
  return n > 1.4 ? 0.15 : n > 1 ? 0.5 : 1;
}
