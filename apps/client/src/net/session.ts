import { reactive } from 'vue';
import {
  ClockSync,
  DEFAULT_BEZEL_MM,
  IPAD_BEZEL_MM,
  MAX_BEZEL_MM,
  MAX_CHROME_MM,
  isVehicle,
  MAX_NAME_LENGTH,
  nearestEdge,
  SILENCE_MS,
  type ClientMessage,
  type RacePause,
  type RaceSetup,
  type Rotation,
  type ServerMessage,
} from '@nightlane/shared';
import { Connection, type ConnectionStatus } from './connection.ts';
import { detectModel, deviceMmPerPx, isIpad, isPhone } from './deviceScale.ts';

export type LobbyMessage = Extract<ServerMessage, { t: 'lobby' }>;
export type ResultMessage = Extract<ServerMessage, { t: 'result' }>;
/** Messages that the race view handles. race: this device is back in the race after a reconnect. */
export type RaceMessage = Extract<ServerMessage, { t: 'input' | 'hash' | 'state' | 'pause' | 'resume' | 'race' }>;

export interface SessionState {
  code: string;
  status: ConnectionStatus;
  you: string | null;
  lobby: LobbyMessage | null;
  race: RaceSetup | null;
  /** The race waits for devices that are gone (KONZEPT.md, section 3.7). */
  pause: RacePause | null;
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
/** A timer that is later than this, in ms: the browser stopped the page, for example behind another app. */
const FROZEN_MS = 2500;
/** Time of the finish text over the track, before the result shows, in ms. */
export const FINISH_SHOW_MS = 4000;

const NAME_KEY = 'nightlane.name';
const VEHICLE_KEY = 'nightlane.vehicle';
/** Correction of the scale as a factor. (The older key nightlane.mmPerPx held an absolute value and is no longer read.) */
const SCALE_FIX_KEY = 'nightlane.scaleFix';
/** Set when this device drove a race to its end. */
const DROVE_KEY = 'nightlane.drove';
/** Set when the player of this device swiped to another track in the lobby. */
const SWIPED_KEY = 'nightlane.swiped';

export function savedName(): string {
  return storage.get(NAME_KEY) ?? '';
}

/** True until this device drove its first race to the end: then the race shows how to drive (KONZEPT.md, section 5, step 5). */
export function isFirstRace(): boolean {
  return storage.get(DROVE_KEY) === null;
}

/** True until the player of this device swiped to another track: then the lobby shows how to do it (KONZEPT.md, section 8.5). */
export function knowsSwipe(): boolean {
  return storage.get(SWIPED_KEY) !== null;
}
export function rememberSwipe(): void {
  storage.set(SWIPED_KEY, '1');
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
  /** Local time of the first ping without an answer, or null. */
  private unanswered: number | null = null;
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
      pause: null,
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
      this.send({ t: 'join', name: this.name, token: storage.get(tokenKey(code)) ?? undefined, vehicle: savedVehicle(), firstRace: isFirstRace() });
      if (this.isAway()) this.send({ t: 'away', on: true });
      this.pings = 0;
      this.unanswered = null;
      this.schedulePing(0);
    };
    this.conn.onMessage = (msg) => this.receive(msg);
  }

  start(): void {
    this.conn.connect();
    // With the model of the device, the scale can change: send the screen again.
    void detectModel().then(() => {
      if (this.sentSize && this.state.you && !this.state.race) this.sendTile();
    });
    window.addEventListener('resize', this.onResize);
    window.addEventListener('online', this.onOnline);
    document.addEventListener('visibilitychange', this.onVisibility);
  }

  stop(): void {
    this.conn.close();
    if (this.pingTimer) clearTimeout(this.pingTimer);
    this.endFinish();
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('online', this.onOnline);
    document.removeEventListener('visibilitychange', this.onVisibility);
  }

  send(msg: ClientMessage): void {
    this.conn.send(msg);
  }

  /** Server time now, in ms. */
  serverNow(): number {
    return this.clock.serverTime(performance.now());
  }

  /** Local time (performance.now) of a server time, in ms. */
  localTime(server: number): number {
    return server - this.clock.offset;
  }

  /** The race view gets the race messages, also those that came before it started. */
  listenRace(listener: (msg: RaceMessage) => void): void {
    this.raceListener = listener;
    const queued = this.raceQueue;
    this.raceQueue = [];
    for (const m of queued) listener(m);
    // The graphics just loaded, and the answers of the server had to wait. Measure the clock again.
    this.pings = 0;
    if (this.state.status === 'open') this.schedulePing(0);
  }

  /** The race view is gone. The view of the next race can listen already. */
  unlistenRace(listener: (msg: RaceMessage) => void): void {
    if (this.raceListener === listener) this.raceListener = null;
  }

  // ---------------------------------------------------------- background

  /**
   * A phone that shows another app or is locked does not show its part of the
   * track. So it counts as gone, and the race waits for it. A hidden browser
   * tab on a computer does not count: there, tests run in many tabs.
   */
  private isAway(): boolean {
    return document.hidden && window.matchMedia('(pointer: coarse)').matches;
  }

  private onVisibility = (): void => {
    if (this.isAway()) {
      this.send({ t: 'away', on: true });
    } else if (!document.hidden) {
      this.send({ t: 'away', on: false });
      this.conn.retryNow();
    }
  };

  private onOnline = (): void => {
    this.conn.retryNow();
  };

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
        this.unanswered = null;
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
          this.state.pause = null;
          this.state.result = null;
        }
        break;
      }
      case 'race':
        this.endFinish();
        this.raceQueue = [];
        this.state.result = null;
        this.state.pause = null;
        // Back in the same race after a reconnect: the race view stays and gets the new timing.
        if (this.state.race?.raceId === msg.raceId) {
          this.raceMessage(msg);
        } else {
          this.raceListener = null;
          this.state.race = { ...msg };
        }
        break;
      case 'result':
        this.state.result = msg;
        this.state.pause = null;
        if (msg.rows.some((r) => r.player === this.state.you && r.place > 0)) storage.set(DROVE_KEY, '1');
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
      case 'pause':
      case 'resume':
        this.state.pause = msg.t === 'pause' ? msg : null;
        this.raceMessage(msg);
        break;
      case 'input':
      case 'hash':
      case 'state':
        this.raceMessage(msg);
        break;
    }
  }

  private raceMessage(msg: RaceMessage): void {
    if (this.raceListener) this.raceListener(msg);
    else this.raceQueue.push(msg);
  }

  private schedulePing(delay: number): void {
    if (this.pingTimer) clearTimeout(this.pingTimer);
    const due = performance.now() + delay;
    this.pingTimer = setTimeout(() => {
      const now = performance.now();
      if (now - due > FROZEN_MS) {
        // The page stood still, so the answers can still wait in the socket. Measure the clock again.
        this.unanswered = null;
        this.pings = 0;
      }
      if (this.state.status !== 'open') this.unanswered = null;
      if (this.unanswered !== null && now - this.unanswered > SILENCE_MS) {
        this.unanswered = null;
        this.conn.drop();
        return;
      }
      this.unanswered ??= now;
      this.send({ t: 'ping', c: now });
      this.pings++;
      this.schedulePing(this.pings < PING_BURST ? PING_BURST_MS : PING_MS);
    }, delay);
  }
}

function tokenKey(code: string): string {
  return `nightlane.token.${code}`;
}

/**
 * Size of a CSS pixel in mm (KONZEPT.md, section 6.3): ?mmpx=0.15, else the
 * device table with the correction of the player.
 */
export function mmPerPx(): number {
  const fromUrl = Number.parseFloat(new URLSearchParams(location.search).get('mmpx') ?? '');
  if (Number.isFinite(fromUrl) && fromUrl > 0.05 && fromUrl < 0.5) return fromUrl;
  return deviceMmPerPx() * scaleFix();
}

/** Save a correction of the scale on this device. 1 removes it. */
function saveScaleFix(fix: number): void {
  const f = Math.min(MAX_SCALE_FIX, Math.max(MIN_SCALE_FIX, fix));
  if (Math.abs(f - 1) < 0.005) storage.remove(SCALE_FIX_KEY);
  else storage.set(SCALE_FIX_KEY, String(f));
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

/** Smallest and largest correction of the scale by the player, as a factor. */
const MIN_SCALE_FIX = 0.8;
const MAX_SCALE_FIX = 1.25;

/** Correction of the scale that the player set on this device (1 = the value of the device table). */
export function scaleFix(): number {
  const saved = Number.parseFloat(storage.get(SCALE_FIX_KEY) ?? '');
  return Number.isFinite(saved) && saved >= MIN_SCALE_FIX && saved <= MAX_SCALE_FIX ? saved : 1;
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
