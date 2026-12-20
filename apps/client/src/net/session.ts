import { reactive } from 'vue';
import {
  ClockSync,
  DEFAULT_BEZEL_MM,
  DEFAULT_MM_PER_PX,
  IPAD_BEZEL_MM,
  MAX_BEZEL_MM,
  MAX_CHROME_MM,
  isVehicle,
  MAX_NAME_LENGTH,
  nearestEdge,
  type ClientMessage,
  type RaceSetup,
  type Rotation,
  type ServerMessage,
} from '@nightlane/shared';
import { Connection, type ConnectionStatus } from './connection.ts';

export type LobbyMessage = Extract<ServerMessage, { t: 'lobby' }>;
export type ResultMessage = Extract<ServerMessage, { t: 'result' }>;
/** Messages that the race view handles. */
export type RaceMessage = Extract<ServerMessage, { t: 'input' | 'hash' | 'state' }>;

export interface SessionState {
  code: string;
  status: ConnectionStatus;
  you: string | null;
  lobby: LobbyMessage | null;
  race: RaceSetup | null;
  result: ResultMessage | null;
  /**
   * The race is over, but the race view stays for a short time with a
   * finish text over the track. Then the result shows.
   */
  finishing: boolean;
  error: string | null;
  /** Own tile choice (KONZEPT.md, section 6.2). */
  tile: number | null;
  rotation: Rotation;
  /** Clock sync, for the debug overlay. */
  clock: { offset: number; rtt: number; count: number };
}

/** Pings right after the connect, then one ping each interval (KONZEPT.md, section 3.2). */
const PING_BURST = 20;
const PING_BURST_MS = 50;
const PING_MS = 1000;
/** Time of the finish text over the track, before the result shows, in ms. */
const FINISH_SHOW_MS = 4000;

const NAME_KEY = 'nightlane.name';
const VEHICLE_KEY = 'nightlane.vehicle';
const MMPX_KEY = 'nightlane.mmPerPx';

export function savedName(): string {
  return storage.get(NAME_KEY) ?? '';
}

/** Glider that this device chose last time, or undefined. */
function savedVehicle(): number | undefined {
  const raw = storage.get(VEHICLE_KEY);
  const n = raw ? Number(raw) : Number.NaN;
  return isVehicle(n) ? n : undefined;
}

/**
 * Connection of this device to a room: lobby state, clock sync and the
 * messages of the race.
 */
export class Session {
  readonly state: SessionState;
  readonly clock = new ClockSync();
  private readonly conn: Connection;
  private pingTimer: ReturnType<typeof setTimeout> | null = null;
  private pings = 0;
  private raceQueue: RaceMessage[] = [];
  private raceListener: ((msg: RaceMessage) => void) | null = null;
  /** Orientation of the browser when the device chose its rotation, in degrees. */
  private angleAtChoice = orientationAngle();
  private sentSize: { w: number; h: number } | null = null;
  private needScreen = false;
  private finishTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    code: string,
    private name: string,
    lagMs = 0,
  ) {
    this.state = reactive<SessionState>({
      code,
      status: 'connecting',
      you: null,
      lobby: null,
      race: null,
      result: null,
      finishing: false,
      error: null,
      tile: null,
      rotation: 0,
      clock: { offset: 0, rtt: Infinity, count: 0 },
    });
    storage.set(NAME_KEY, name);
    this.conn = new Connection(code, lagMs);
    this.conn.onStatus = (s) => {
      this.state.status = s;
    };
    this.conn.onOpen = () => {
      this.send({ t: 'join', name: this.name, token: storage.get(tokenKey(code)) ?? undefined, vehicle: savedVehicle() });
      this.pings = 0;
      this.schedulePing(0);
    };
    this.conn.onMessage = (msg) => this.receive(msg);
  }

  start(): void {
    this.conn.connect();
    window.addEventListener('resize', this.onResize);
  }

  stop(): void {
    this.conn.close();
    if (this.pingTimer) clearTimeout(this.pingTimer);
    this.endFinish();
    window.removeEventListener('resize', this.onResize);
  }

  send(msg: ClientMessage): void {
    this.conn.send(msg);
  }

  /** Server time now, in ms. */
  serverNow(): number {
    return this.clock.serverTime(performance.now());
  }

  /** The race view gets the race messages, also those that came before it started. */
  listenRace(listener: ((msg: RaceMessage) => void) | null): void {
    this.raceListener = listener;
    if (listener) {
      const queued = this.raceQueue;
      this.raceQueue = [];
      for (const m of queued) listener(m);
    }
  }

  // --------------------------------------------------------- tile choice

  chooseTile(tile: number | null): void {
    this.state.tile = tile;
    this.sendTile();
  }

  /** Change the own name in the lobby. The name is saved for the next room too. */
  rename(name: string): void {
    const clean = name.trim().slice(0, MAX_NAME_LENGTH);
    if (!clean || clean === this.name) return;
    this.name = clean;
    storage.set(NAME_KEY, clean);
    this.send({ t: 'name', name: clean });
  }

  /**
   * Make the track on this device larger (factor below 1: a CSS pixel is
   * smaller in mm) or smaller, so it has the same size as on the neighbors
   * (KONZEPT.md, section 6.5). factor 0 goes back to the device table.
   */
  adjustScale(factor: number): void {
    saveScaleFix(factor === 0 ? 1 : scaleFix() * factor);
    this.sendTile();
  }

  /** Choose the own glider in the lobby. The choice is saved for the next room too. */
  chooseVehicle(vehicle: number): void {
    if (!isVehicle(vehicle)) return;
    storage.set(VEHICLE_KEY, String(vehicle));
    this.send({ t: 'vehicle', vehicle });
  }

  /** On a phone, the rotation that keeps the phone in portrait, nearest to r. */
  private fixRotation(r: Rotation): Rotation {
    if (!isPhone()) return r;
    const landscapeView = window.innerWidth > window.innerHeight;
    const portraitNeeds = landscapeView ? 1 : 0;
    return (r % 2 === portraitNeeds ? r : (r + 1) % 4) as Rotation;
  }

  /**
   * Rotation for the display now. When the browser turns its view after the
   * choice (a phone flat on the table, KONZEPT.md, section 6.2), the game
   * turns back, so the world stays fixed on the table.
   */
  effectiveRotation(): Rotation {
    const turned = Math.round((orientationAngle() - this.angleAtChoice) / 90);
    return ((((this.state.rotation - turned) % 4) + 4) % 4) as Rotation;
  }

  /** Quarter turns of the browser view since the device sent its size (0 to 3). */
  turnedSinceChoice(): number {
    const turned = Math.round((orientationAngle() - this.angleAtChoice) / 90);
    return ((turned % 4) + 4) % 4;
  }

  /**
   * A tap on a screen edge in the connect mode (KONZEPT.md, section 6.5). The
   * position goes back into the view of the sent size, when the browser turned
   * its view since then. timeStamp is the time of the event (performance.now
   * base). Returns the edge in that view.
   */
  edgeTap(clientX: number, clientY: number, timeStamp: number): Rotation {
    let x = clientX;
    let y = clientY;
    let w = window.innerWidth;
    let h = window.innerHeight;
    // One quarter turn back: the right edge of the sent view is the top edge now.
    for (let k = 0; k < this.turnedSinceChoice(); k++) {
      [x, y] = [h - y, x];
      [w, h] = [h, w];
    }
    const edge = nearestEdge(x, y, w, h);
    const now = performance.now();
    // An old or odd time stamp: the time of the call.
    const at = Number.isFinite(timeStamp) && timeStamp <= now && now - timeStamp < 1000 ? timeStamp : now;
    this.send({ t: 'edgeTap', edge, x, y, at: this.clock.serverTime(at) });
    return edge;
  }

  private sendTile(): void {
    // The arrow "this side points up" is not in the lobby for now (KONZEPT.md, section 6.2):
    // each device lies upright, with its top edge to the top of the template.
    this.state.rotation = this.fixRotation(0);
    this.angleAtChoice = orientationAngle();
    this.sentSize = { w: window.innerWidth, h: window.innerHeight };
    this.send({
      t: 'tile',
      tile: this.state.tile,
      rotation: this.state.rotation,
      widthPx: this.sentSize.w,
      heightPx: this.sentSize.h,
      mmPerPx: mmPerPx(),
      ...deviceFrame(),
    });
  }

  private onResize = (): void => {
    if (!this.sentSize || this.state.race) return;
    const w = window.innerWidth;
    const h = window.innerHeight;
    // A turned browser view keeps the old size. Other changes (address bar) are sent.
    const flipped = w > h !== this.sentSize.w > this.sentSize.h;
    if (!flipped && (w !== this.sentSize.w || h !== this.sentSize.h)) this.sendTile();
  };

  private endFinish(): void {
    if (this.finishTimer) clearTimeout(this.finishTimer);
    this.finishTimer = null;
    this.state.finishing = false;
  }

  // ------------------------------------------------------------- messages

  private receive(msg: ServerMessage): void {
    switch (msg.t) {
      case 'pong':
        this.clock.add(msg.c, msg.s, performance.now());
        this.state.clock = { offset: this.clock.offset, rtt: this.clock.rtt, count: this.clock.count };
        break;
      case 'welcome':
        this.state.you = msg.you;
        storage.set(tokenKey(this.state.code), msg.token);
        this.state.error = null;
        this.needScreen = true;
        break;
      case 'lobby': {
        this.state.lobby = msg;
        const me = msg.players.find((p) => p.id === this.state.you);
        if (me) {
          this.state.tile = me.tile;
          this.state.rotation = me.rotation;
          // After the join: keep the tile that the server knows, send the screen size.
          if (this.needScreen && msg.phase !== 'race') this.sendTile();
          this.needScreen = false;
        }
        if (msg.phase === 'lobby') {
          this.endFinish();
          this.state.race = null;
          this.state.result = null;
        }
        break;
      }
      case 'race':
        this.endFinish();
        this.raceQueue = [];
        this.state.result = null;
        this.state.race = { ...msg };
        break;
      case 'result':
        this.state.result = msg;
        if (this.state.race && !this.state.finishing) {
          // First the finish text over the track, then the result.
          this.state.finishing = true;
          this.finishTimer = setTimeout(() => {
            this.finishTimer = null;
            this.state.finishing = false;
            this.state.race = null;
          }, FINISH_SHOW_MS);
        } else if (!this.state.finishing) {
          this.state.race = null;
        }
        break;
      case 'error':
        this.state.error = msg.message;
        setTimeout(() => {
          if (this.state.error === msg.message) this.state.error = null;
        }, 4000);
        break;
      case 'input':
      case 'hash':
      case 'state':
        if (this.raceListener) this.raceListener(msg);
        else this.raceQueue.push(msg);
        break;
    }
  }

  private schedulePing(delay: number): void {
    if (this.pingTimer) clearTimeout(this.pingTimer);
    this.pingTimer = setTimeout(() => {
      this.send({ t: 'ping', c: performance.now() });
      this.pings++;
      this.schedulePing(this.pings < PING_BURST ? PING_BURST_MS : PING_MS);
    }, delay);
  }
}

function tokenKey(code: string): string {
  return `nightlane.token.${code}`;
}

/** Size of a CSS pixel in mm: ?mmpx=0.15, a saved value, or the default (KONZEPT.md, section 6.3). */
export function mmPerPx(): number {
  const fromUrl = Number.parseFloat(new URLSearchParams(location.search).get('mmpx') ?? '');
  if (Number.isFinite(fromUrl) && fromUrl > 0.05 && fromUrl < 0.5) return fromUrl;
  const saved = Number.parseFloat(storage.get(MMPX_KEY) ?? '');
  if (Number.isFinite(saved) && saved > 0.05 && saved < 0.5) return saved;
  return deviceMmPerPx();
}

/** Save a correction of the scale on this device. 1 removes it. */
function saveScaleFix(fix: number): void {
  const f = Math.min(MAX_SCALE_FIX, Math.max(MIN_SCALE_FIX, fix));
  if (Math.abs(f - 1) < 0.005) storage.remove(MMPX_KEY);
  else storage.set(MMPX_KEY, String(deviceMmPerPx() * f));
}

/**
 * Frame around the display and the height of the browser bars, in mm
 * (KONZEPT.md, section 6.4). ?bezel=4 sets the frame. An iPad has a wider
 * frame than a phone. The browser bars are the part of the screen that the
 * viewport does not use (status bar, address bar). In full screen it is 0.
 */
export function deviceFrame(): { bezelMm: number; chromeMm: number } {
  const fromUrl = Number.parseFloat(new URLSearchParams(location.search).get('bezel') ?? '');
  const bezelMm = Number.isFinite(fromUrl) && fromUrl >= 0 && fromUrl <= MAX_BEZEL_MM ? fromUrl : isIpad() ? IPAD_BEZEL_MM : DEFAULT_BEZEL_MM;
  let chromeMm = 0;
  if (navigator.maxTouchPoints > 0) {
    const screenLong = Math.max(screen.width, screen.height);
    const viewLong = Math.max(window.innerWidth, window.innerHeight);
    chromeMm = Math.min(MAX_CHROME_MM, Math.max(0, screenLong - viewLong) * mmPerPx());
  }
  return { bezelMm, chromeMm: Math.round(chromeMm * 10) / 10 };
}

function isIpad(): boolean {
  return /iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

/**
 * Size of a CSS pixel from the device table (KONZEPT.md, section 6.3).
 * - iPad: about 0.192 mm (iPad mini: 0.156 mm).
 * - iPhone: 460 ppi at 3 device pixels per CSS pixel (0.166 mm), 326 ppi at 2 (0.156 mm).
 * - Other phones: the short side of the display is about PHONE_WIDTH_MM wide
 *   (a Galaxy S22 has 360 CSS pixels on 65 mm, a Pixel 8 412 on 66 mm).
 * - Other devices: the default of 0.16 mm.
 */
export function deviceMmPerPx(): number {
  const short = Math.min(screen.width, screen.height);
  if (isIpad()) return short <= 744 ? 0.156 : 0.192;
  if (/iPhone|iPod/.test(navigator.userAgent)) return window.devicePixelRatio >= 2.5 ? 0.166 : 0.156;
  if (isPhone() && short >= 300) return Math.min(0.2, Math.max(0.145, PHONE_WIDTH_MM / short));
  return DEFAULT_MM_PER_PX;
}

/** Typical width of a phone display (the short side), in mm. */
const PHONE_WIDTH_MM = 66;

/** Smallest and largest correction of the scale by the player, as a factor. */
const MIN_SCALE_FIX = 0.8;
const MAX_SCALE_FIX = 1.25;

/** Correction of the scale that the player set on this device (1 = the value of the device table). */
export function scaleFix(): number {
  const saved = Number.parseFloat(storage.get(MMPX_KEY) ?? '');
  if (!Number.isFinite(saved) || saved <= 0) return 1;
  return saved / deviceMmPerPx();
}

/** A phone: a touch screen with a short side below 600 CSS pixels. */
export function isPhone(): boolean {
  return navigator.maxTouchPoints > 0 && Math.min(screen.width, screen.height) < 600;
}

/** Angle of the browser view in degrees, 0 to 359. */
export function orientationAngle(): number {
  const a = screen.orientation?.angle ?? (window as { orientation?: number }).orientation ?? 0;
  return ((a % 360) + 360) % 360;
}

const storage = {
  get(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string): void {
    try {
      localStorage.setItem(key, value);
    } catch {
      // Private mode: the value is lost on reload.
    }
  },
  remove(key: string): void {
    try {
      localStorage.removeItem(key);
    } catch {
      // Private mode.
    }
  },
};
