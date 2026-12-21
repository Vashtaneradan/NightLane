/**
 * Logic of one room: lobby, tile choice, race and result (KONZEPT.md, section 5).
 *
 * This class does not use Cloudflare APIs. The Durable Object in room.ts gives
 * it the connections and the clock, so the tests can run it in Node.
 */
import {
  AuthoritySim,
  COUNTDOWN_MS,
  createContext,
  createWorld,
  DEFAULT_MM_PER_PX,
  MAX_BEZEL_MM,
  MAX_CHROME_MM,
  DEFAULT_PARAMS,
  FINISH_GRACE_MS,
  gliderStats,
  HASH_INTERVAL_TICKS,
  isLevelDb,
  isVehicle,
  freeLayout,
  LEVEL_LEAD_MS,
  LEVEL_RESULT_WAIT_MS,
  LEVEL_SLOT_MS,
  LEVEL_TONE_MS,
  levelResult,
  layoutFor,
  MAX_LINKS,
  lobbyTracks,
  planTrack,
  TAP_WINDOW_MS,
  MAX_DEVICES,
  MAX_NAME_LENGTH,
  RACE_LAPS,
  TICK_RATE,
  TOLERANCE_TICKS,
  type ClientMessage,
  type DeviceSetup,
  type EdgeLink,
  type LevelPass,
  type LevelReading,
  type LevelSlot,
  type LevelStatus,
  type LobbyLevel,
  type LobbyLink,
  type Phase,
  type PlayerInfo,
  type RaceSetup,
  type ResultRow,
  type Rotation,
  type ServerMessage,
  type Template,
  type TileRect,
  type TrackDef,
  type TrackElements,
  DEFAULT_ELEMENTS,
  type TrackPlan,
} from '@nightlane/shared';

/** One WebSocket connection. */
export interface Conn {
  send(msg: ServerMessage): void;
  /** Player of this connection, after the join. */
  playerId: string | null;
}

export interface RoomEnv {
  /** Server time in ms. */
  now(): number;
  /** Random token, also used as player id. */
  randomId(): string;
  /** Called after each change of the lobby, so the room can save it. */
  persist(data: RoomData): void;
}

interface Player extends Omit<PlayerInfo, 'position' | 'vehicle'> {
  /** Chosen glider. Not set when the player did not choose one (or in rooms saved before the choice). */
  vehicle?: number | undefined;
  token: string;
  /** Order of the join. */
  joined: number;
}

/** Lobby data that the Durable Object saves. A running race is not saved. */
export interface RoomData {
  code: string;
  /** Not used: rooms saved before the connect mode have it. */
  template: Template;
  players: Player[];
  joinCounter: number;
  raceCounter: number;
  /** Track that the host chose, as index in the tracks that fit (lobbyTracks). */
  trackVariant?: number;
  /** Track elements that the host switched on. Default: all. */
  elements?: TrackElements;
  /** False when the host switched the properties of the gliders off (KONZEPT.md, section 8.9). Default: on. */
  gliderStats?: boolean;
  /** True while the players connect their devices (KONZEPT.md, section 6.5). */
  connecting?: boolean;
  /** Edge links between the devices, by player id, the oldest first. */
  links?: StoredLink[];
  linkCounter?: number;
  /** Volume matching of the devices (KONZEPT.md, section 8.10). */
  level?: LevelData;
}

/** The last pass of the volume matching and the results of its round. */
interface LevelData {
  pass: number;
  status: LevelStatus;
  mic: string;
  slots: LevelSlot[];
  /** Server time at the end of the last tone, in ms. */
  endAt: number;
  reason: string;
  /** Passes of the round with a result, the first first. */
  passes: LevelPass[];
  /** Devices that cannot play louder. */
  maxed: string[];
}

/** A tap on a screen edge, by player id. x and y in CSS pixels of the viewport. */
interface StoredTap {
  player: string;
  edge: Rotation;
  x: number;
  y: number;
}

interface StoredLink {
  id: number;
  a: StoredTap;
  b: StoredTap;
}

/** A tap that waits for the tap of a second device. */
interface PendingTap extends StoredTap {
  at: number;
}

interface Race {
  setup: RaceSetup;
  sim: AuthoritySim;
  lastHashTick: number;
  finishTicks: number[];
  firstFinishAt: number;
}

export class RoomCore {
  private data: RoomData;
  private phase: Phase = 'lobby';
  private race: Race | null = null;
  private lastResult: ServerMessage | null = null;
  private pendingTaps: PendingTap[] = [];
  private readonly conns = new Set<Conn>();

  constructor(
    code: string,
    private readonly env: RoomEnv,
    saved?: RoomData,
  ) {
    this.data = saved ?? { code, template: 'line', players: [], joinCounter: 0, raceCounter: 0 };
    // After a restart nobody is connected until the sockets are attached again.
    for (const p of this.data.players) p.connected = false;
  }

  get code(): string {
    return this.data.code;
  }

  get running(): boolean {
    return this.race !== null;
  }

  playerCount(): number {
    return this.data.players.filter((p) => p.connected).length;
  }

  /** Attach a connection after a hibernation of the Durable Object. */
  attach(conn: Conn): void {
    this.conns.add(conn);
    const p = this.player(conn.playerId);
    if (p) p.connected = true;
  }

  open(conn: Conn): void {
    this.conns.add(conn);
  }

  close(conn: Conn): void {
    this.conns.delete(conn);
    const p = this.player(conn.playerId);
    if (!p) return;
    // The same player can have a newer connection (reload).
    if ([...this.conns].some((c) => c.playerId === p.id)) return;
    p.connected = false;
    const level = this.data.level;
    if (level?.status === 'measuring' && level.mic === p.id) this.levelFail(`${p.name} misst nicht mehr (Verbindung weg).`);
    if (this.race) {
      const car = this.race.setup.cars.indexOf(p.id);
      // A car without a device rolls out (pause and resume follow in M2).
      if (car >= 0) this.input(car, Number.NaN, false, -1);
      if (!this.data.players.some((q) => q.connected && this.race?.setup.cars.includes(q.id))) this.finishRace();
    }
    this.fixHost();
    this.changed();
  }

  message(conn: Conn, msg: ClientMessage): void {
    if (msg.t === 'ping') {
      conn.send({ t: 'pong', c: msg.c, s: this.env.now() });
      return;
    }
    if (msg.t === 'join') {
      this.join(conn, msg.name, msg.token, msg.vehicle);
      return;
    }
    const p = this.player(conn.playerId);
    if (!p) {
      conn.send({ t: 'error', message: 'Erst beitreten.' });
      return;
    }
    switch (msg.t) {
      case 'tile':
        this.setTile(conn, p, msg);
        break;
      case 'connect':
        if (!this.race) {
          if (msg.reset === true) this.data.links = [];
          this.data.connecting = msg.on === true;
          this.pendingTaps = [];
          this.data.trackVariant = 0;
          this.changed();
        }
        break;
      case 'edgeTap':
        this.edgeTap(p, msg);
        break;
      case 'name': {
        const name = cleanName(msg.name);
        if (name && name !== p.name) {
          p.name = name;
          this.changed();
        }
        break;
      }
      case 'vehicle':
        if (isVehicle(msg.vehicle) && msg.vehicle !== p.vehicle) {
          p.vehicle = msg.vehicle;
          this.changed();
        }
        break;
      case 'elements':
        if (p.host && !this.race && msg.elements && typeof msg.elements === 'object') {
          const next = { ...this.elements() };
          for (const key of Object.keys(DEFAULT_ELEMENTS) as (keyof TrackElements)[]) {
            const value = msg.elements[key];
            if (typeof value === 'boolean') next[key] = value;
          }
          this.switchElements(next);
        }
        this.changed();
        break;
      case 'gliderStats':
        if (p.host && !this.race && typeof msg.on === 'boolean') this.data.gliderStats = msg.on;
        this.changed();
        break;
      case 'track':
        if (p.host && !this.race) {
          this.data.trackVariant = (this.data.trackVariant ?? 0) + (msg.back === true ? -1 : 1);
          this.changed();
        }
        break;
      case 'levelStart':
        this.levelStart(conn, p, msg.add === true);
        break;
      case 'levelResult':
        this.levelResult(p, msg);
        break;
      case 'levelCancel': {
        const level = this.data.level;
        if (level?.status === 'measuring' && level.mic === p.id && msg.pass === level.pass) {
          this.levelFail(cleanText(msg.reason, 160) || 'Abgebrochen.');
          this.changed();
        }
        break;
      }
      case 'levelMax': {
        const level = this.data.level;
        if (!level || typeof msg.on !== 'boolean') break;
        const others = level.maxed.filter((id) => id !== p.id);
        level.maxed = msg.on ? [...others, p.id] : others;
        this.changed();
        break;
      }
      case 'start':
        if (!p.host) conn.send({ t: 'error', message: 'Nur der Host kann starten.' });
        else this.startRace(conn);
        break;
      case 'lobby':
        if (p.host && this.phase === 'result') {
          this.phase = 'lobby';
          this.lastResult = null;
          this.changed();
        }
        break;
      case 'input': {
        const car = this.race?.setup.cars.indexOf(p.id) ?? -1;
        if (car >= 0 && typeof msg.gas === 'boolean' && Number.isFinite(msg.seq)) this.input(car, msg.tick, msg.gas, msg.seq);
        break;
      }
      case 'resync':
        if (this.race) conn.send({ t: 'state', state: this.race.sim.state, inputs: this.race.sim.pendingInputs() });
        break;
    }
  }

  /** Called about every 50 ms while a race runs. */
  update(): void {
    const race = this.race;
    if (!race) return;
    const final = this.nowTick() - TOLERANCE_TICKS;
    if (final <= race.sim.tick) return;
    race.sim.advanceTo(final);
    const state = race.sim.state;
    const laps = race.setup.laps;
    state.cars.forEach((car, i) => {
      if (race.finishTicks[i] === 0 && car.laps >= laps) {
        race.finishTicks[i] = car.lapStartTick;
        if (race.firstFinishAt === 0) race.firstFinishAt = this.env.now();
      }
    });
    if (state.tick - race.lastHashTick >= HASH_INTERVAL_TICKS) {
      race.lastHashTick = state.tick;
      this.broadcast({ t: 'hash', tick: state.tick, hash: race.sim.hash() });
    }
    const allDone = race.finishTicks.every((t, i) => t > 0 || !this.player(race.setup.cars[i] ?? null)?.connected);
    if (allDone || (race.firstFinishAt > 0 && this.env.now() - race.firstFinishAt > FINISH_GRACE_MS)) this.finishRace();
  }

  // ------------------------------------------------------------------ lobby

  private join(conn: Conn, rawName: string, token: string | undefined, vehicle?: unknown): void {
    const name = cleanName(rawName);
    const known = token ? this.data.players.find((q) => q.token === token) : undefined;
    let p: Player;
    if (!known) {
      if (this.playerCount() >= MAX_DEVICES) {
        // Remove a player who left, to make room.
        const gone = this.data.players.findIndex((q) => !q.connected);
        if (gone < 0) {
          conn.send({ t: 'error', message: 'Der Raum ist voll (6 Geräte).' });
          return;
        }
        this.data.players.splice(gone, 1);
      }
      const id = this.env.randomId();
      p = {
        id,
        token: this.env.randomId(),
        name: name || `Spieler ${this.data.joinCounter + 1}`,
        color: this.freeColor(),
        vehicle: isVehicle(vehicle) ? vehicle : undefined,
        connected: true,
        host: false,
        tile: null,
        rotation: 0,
        widthPx: 390,
        heightPx: 844,
        mmPerPx: DEFAULT_MM_PER_PX,
        joined: this.data.joinCounter++,
      };
      this.data.players.push(p);
    } else {
      p = known;
      if (name) p.name = name;
      if (isVehicle(vehicle)) p.vehicle = vehicle;
    }
    // An older connection of the same player is no longer used.
    const id = p.id;
    for (const c of this.conns) if (c !== conn && c.playerId === id) c.playerId = null;
    conn.playerId = id;
    p.connected = true;
    this.fixHost();
    conn.send({ t: 'welcome', you: p.id, token: p.token, room: this.data.code });
    this.changed();
    if (this.race) {
      conn.send({ t: 'race', ...this.race.setup });
      conn.send({ t: 'state', state: this.race.sim.state, inputs: this.race.sim.pendingInputs() });
    } else if (this.lastResult) {
      conn.send(this.lastResult);
    }
  }

  private setTile(_conn: Conn, p: Player, msg: Extract<ClientMessage, { t: 'tile' }>): void {
    if (this.race) return;
    if (msg.tile !== null) {
      if (!Number.isInteger(msg.tile) || msg.tile < 0 || msg.tile >= MAX_DEVICES) return;
      // A tile is never locked: the device on the chosen tile changes places with this device.
      const other = this.data.players.find((q) => q !== p && q.connected && q.tile === msg.tile);
      if (other) {
        const mine = this.lineup().indexOf(p);
        other.tile = mine >= 0 && mine !== msg.tile ? mine : null;
      }
    }
    p.tile = msg.tile;
    p.rotation = ([0, 1, 2, 3].includes(msg.rotation) ? msg.rotation : 0) as Rotation;
    if (isSize(msg.widthPx)) p.widthPx = msg.widthPx;
    if (isSize(msg.heightPx)) p.heightPx = msg.heightPx;
    if (Number.isFinite(msg.mmPerPx) && msg.mmPerPx > 0.05 && msg.mmPerPx < 0.5) p.mmPerPx = msg.mmPerPx;
    if (typeof msg.bezelMm === 'number' && Number.isFinite(msg.bezelMm)) p.bezelMm = Math.min(MAX_BEZEL_MM, Math.max(0, msg.bezelMm));
    if (typeof msg.chromeMm === 'number' && Number.isFinite(msg.chromeMm)) p.chromeMm = Math.min(MAX_CHROME_MM, Math.max(0, msg.chromeMm));
    this.changed();
  }

  /**
   * A tap on a screen edge in the connect mode. When a tap of another device
   * waits with nearly the same server time, the two taps are a link between
   * the two devices. A new link of the same two devices replaces the old one.
   */
  private edgeTap(p: Player, msg: Extract<ClientMessage, { t: 'edgeTap' }>): void {
    if (this.race || !this.data.connecting) return;
    if (![0, 1, 2, 3].includes(msg.edge) || !Number.isFinite(msg.x) || !Number.isFinite(msg.y)) return;
    const now = this.env.now();
    // The client sends its estimate of the server time. A wrong clock uses the time of arrival.
    const at = Number.isFinite(msg.at) && Math.abs(msg.at - now) < 5000 ? msg.at : now;
    const tap: PendingTap = { player: p.id, edge: msg.edge, x: clampPx(msg.x, p.widthPx), y: clampPx(msg.y, p.heightPx), at };
    // Old taps and an older tap of the same device do not wait any longer.
    this.pendingTaps = this.pendingTaps.filter((t) => now - t.at < 3000 && t.player !== p.id);
    let match: PendingTap | undefined;
    for (const t of this.pendingTaps) {
      if (Math.abs(t.at - at) <= TAP_WINDOW_MS && (!match || Math.abs(t.at - at) < Math.abs(match.at - at))) match = t;
    }
    if (!match) {
      this.pendingTaps.push(tap);
      return;
    }
    this.pendingTaps = this.pendingTaps.filter((t) => t !== match);
    const strip = ({ player, edge, x, y }: StoredTap): StoredTap => ({ player, edge, x, y });
    const pair = (l: StoredLink) => (l.a.player === match.player && l.b.player === p.id) || (l.a.player === p.id && l.b.player === match.player);
    const links = (this.data.links ?? []).filter((l) => !pair(l));
    const id = (this.data.linkCounter ?? 0) + 1;
    this.data.linkCounter = id;
    links.push({ id, a: strip(match), b: strip(tap) });
    this.data.links = links.slice(-MAX_LINKS);
    this.data.trackVariant = 0;
    this.changed();
  }

  /** Edge links between the players of the lineup, with their tiles. */
  private edgeLinks(lineup: Player[]): EdgeLink[] {
    const tile = new Map(lineup.map((p, i) => [p.id, i]));
    const out: EdgeLink[] = [];
    for (const l of this.data.links ?? []) {
      const a = tile.get(l.a.player);
      const b = tile.get(l.b.player);
      if (a === undefined || b === undefined) continue;
      out.push({ a: { tile: a, edge: l.a.edge, x: l.a.x, y: l.a.y }, b: { tile: b, edge: l.b.edge, x: l.b.x, y: l.b.y } });
    }
    return out;
  }

  /** Free layout when the devices of the lineup have edge links, else a line in the order of the lineup. */
  private arrangement(lineup: Player[]): { free: boolean; tiles: TileRect[]; loose: Player[] } {
    const links = this.edgeLinks(lineup);
    if (links.length === 0) return { free: false, tiles: layoutFor('line', this.devices(lineup)), loose: [] };
    const free = freeLayout(this.devices(lineup), links);
    return { free: true, tiles: free.tiles, loose: free.loose.map((t) => lineup[t] as Player) };
  }

  /**
   * Connected players in the order of the line. A chosen tile keeps its place,
   * the other devices fill the free places in the order of the join
   * (KONZEPT.md, section 6.2).
   */
  private lineup(): Player[] {
    const connected = this.data.players.filter((p) => p.connected).sort((a, b) => a.joined - b.joined);
    const slots: (Player | undefined)[] = new Array(connected.length);
    const rest: Player[] = [];
    for (const p of connected) {
      if (p.tile !== null && p.tile < slots.length && !slots[p.tile]) slots[p.tile] = p;
      else rest.push(p);
    }
    for (let i = 0; i < slots.length; i++) if (!slots[i]) slots[i] = rest.shift();
    return slots.filter((p): p is Player => p !== undefined);
  }

  private devices(lineup: Player[]): DeviceSetup[] {
    return lineup.map((p, i) => ({
      tile: i,
      rotation: p.rotation,
      widthPx: p.widthPx,
      heightPx: p.heightPx,
      mmPerPx: p.mmPerPx,
      bezelMm: p.bezelMm,
      chromeMm: p.chromeMm,
    }));
  }

  private elements(): TrackElements {
    // Only the known elements: rooms saved earlier can have elements that no longer exist.
    const saved: Partial<TrackElements> = this.data.elements ?? {};
    const out = { ...DEFAULT_ELEMENTS };
    for (const key of Object.keys(out) as (keyof TrackElements)[]) if (typeof saved[key] === 'boolean') out[key] = saved[key];
    return out;
  }

  /**
   * Switch the track elements. They change the list of tracks and its order
   * (KONZEPT.md, section 7.8), but the lobby still shows the same track. When
   * the host switches a figure eight on, it shows the first track with it.
   */
  private switchElements(next: TrackElements): void {
    const lineup = this.lineup();
    const shown = this.plan(lineup);
    const before = this.elements();
    this.data.elements = next;
    if (!shown.ok) return;
    const { free, tiles } = this.arrangement(lineup);
    const tracks = lobbyTracks(free ? 'free' : 'line', tiles, lineup.length, next);
    const isNew = (t: TrackDef): boolean => t.crossing !== undefined && (t.crossing.bridge ? next.bridge && !before.bridge : next.cross && !before.cross);
    let index = tracks.findIndex(isNew);
    if (index < 0) index = tracks.findIndex((t) => sameTrack(t, shown.track));
    this.data.trackVariant = index < 0 ? Math.min(shown.variant, Math.max(0, tracks.length - 1)) : index;
  }

  private layout(lineup: Player[]): TileRect[] {
    return this.arrangement(lineup).tiles;
  }

  private plan(lineup = this.lineup()): TrackPlan {
    if (lineup.length === 0) return { ok: false, reason: 'Noch kein Gerät verbunden.' };
    const { free, tiles, loose } = this.arrangement(lineup);
    if (loose.length > 0) {
      const names = loose.map((p) => p.name).join(', ');
      return { ok: false, reason: `Noch nicht verbunden: ${names}. Tippe auf „Jetzt verbinden“.` };
    }
    const plan = planTrack(free ? 'free' : 'line', tiles, lineup.length, this.data.trackVariant ?? 0, this.elements());
    if (!plan.ok && plan.lowTile !== undefined) {
      const low = lineup[plan.lowTile];
      if (low) {
        const flat = low.rotation % 2 === 0 ? low.widthPx > low.heightPx : low.heightPx > low.widthPx;
        const tip = flat
          ? `Stell ${low.name} hochkant.`
          : 'Tipp: Adressleiste ausblenden (Seite etwas nach oben wischen) oder mit weniger Geräten fahren.';
        return { ...plan, reason: `${plan.reason} Am niedrigsten ist ${low.name}. ${tip}` };
      }
    }
    if (!plan.ok && plan.tiles && plan.tiles.length > 0) {
      const names = plan.tiles.map((tile) => lineup[tile]?.name ?? '?').join(', ');
      return { ...plan, reason: `${plan.reason} Betrifft: ${names}.` };
    }
    // Keep the index in range, so the next step goes to the next track.
    if (plan.ok) this.data.trackVariant = plan.variant;
    return plan;
  }

  private freeColor(): number {
    const used = new Set(this.data.players.filter((p) => p.connected).map((p) => p.color));
    for (let c = 0; c < MAX_DEVICES; c++) if (!used.has(c)) return c;
    return 0;
  }

  private fixHost(): void {
    const host = this.data.players.find((p) => p.host);
    if (host?.connected) return;
    const next = this.data.players.filter((p) => p.connected).sort((a, b) => a.joined - b.joined)[0];
    if (!next) return;
    if (host) host.host = false;
    next.host = true;
  }

  private player(id: string | null): Player | undefined {
    return id ? this.data.players.find((p) => p.id === id) : undefined;
  }

  // ------------------------------------------------------- volume matching

  /**
   * Start a pass of the volume matching (KONZEPT.md, section 8.10): this
   * device measures, the other devices of the line play their tone one after
   * the other. With add, the pass adds to the round, if the round has a
   * result and this device did not measure in it yet. Else a new round
   * starts.
   */
  private levelStart(conn: Conn, p: Player, add: boolean): void {
    if (this.race || this.phase !== 'lobby') return;
    const now = this.env.now();
    const level = this.data.level;
    if (level?.status === 'measuring' && now <= level.endAt + LEVEL_RESULT_WAIT_MS) {
      conn.send({ t: 'error', message: 'Es wird schon gemessen.' });
      return;
    }
    const others = this.lineup().filter((q) => q !== p);
    if (others.length === 0) {
      conn.send({ t: 'error', message: 'Zum Angleichen braucht es mindestens zwei Geräte.' });
      return;
    }
    const first = now + LEVEL_LEAD_MS;
    const keep = add && level !== undefined && level.passes.length > 0 && !level.passes.some((x) => x.mic === p.id);
    this.data.level = {
      pass: (level?.pass ?? 0) + 1,
      status: 'measuring',
      mic: p.id,
      slots: others.map((q, i) => ({ player: q.id, at: first + i * LEVEL_SLOT_MS })),
      endAt: first + (others.length - 1) * LEVEL_SLOT_MS + LEVEL_TONE_MS,
      reason: '',
      passes: keep ? level.passes : [],
      maxed: level?.maxed ?? [],
    };
    this.changed();
  }

  /** The levels of a pass from the device that measured. */
  private levelResult(p: Player, msg: Extract<ClientMessage, { t: 'levelResult' }>): void {
    const level = this.data.level;
    if (level?.status !== 'measuring' || level.mic !== p.id || msg.pass !== level.pass) return;
    if (!isLevelDb(msg.noise) || msg.noise === null || !Array.isArray(msg.levels)) return;
    const inPass = new Set(level.slots.map((s) => s.player));
    const levels: LevelReading[] = [];
    for (const r of (msg.levels as unknown[]).slice(0, MAX_DEVICES)) {
      if (typeof r !== 'object' || r === null) continue;
      const { player, db } = r as { player?: unknown; db?: unknown };
      if (typeof player !== 'string' || !inPass.has(player) || !isLevelDb(db) || levels.some((x) => x.player === player)) continue;
      levels.push({ player, db });
    }
    level.passes = [...level.passes, { mic: p.id, noise: msg.noise, levels }];
    level.status = 'done';
    this.changed();
  }

  private levelFail(reason: string): void {
    const level = this.data.level;
    if (!level) return;
    level.status = 'failed';
    level.reason = reason;
  }

  /** Volume matching for the lobby message, with the result for the devices of the line. */
  private lobbyLevel(lineup: Player[]): LobbyLevel | undefined {
    const level = this.data.level;
    if (!level) return undefined;
    // No timer runs in the lobby: a pass without a result fails at the next change.
    if (level.status === 'measuring' && this.env.now() > level.endAt + LEVEL_RESULT_WAIT_MS) this.levelFail('Vom messenden Gerät kam kein Ergebnis.');
    return {
      pass: level.pass,
      status: level.status,
      mic: level.mic,
      slots: level.slots,
      reason: level.reason,
      mics: level.passes.map((x) => x.mic),
      ...levelResult(
        level.passes,
        lineup.map((q) => q.id),
        level.maxed,
      ),
    };
  }

  // ------------------------------------------------------------------- race

  private startRace(conn: Conn): void {
    if (this.race) return;
    const lineup = this.lineup();
    const plan = this.plan(lineup);
    if (!plan.ok) {
      conn.send({ t: 'error', message: plan.reason });
      return;
    }
    const tiles = this.layout(lineup);
    const params = { ...DEFAULT_PARAMS };
    const setup: RaceSetup = {
      raceId: ++this.data.raceCounter,
      track: plan.track,
      params,
      cars: lineup.map((p) => p.id),
      tiles: tiles.map((t) => ({ ...t, player: (lineup[t.tile] as Player).id, mmPerPx: (lineup[t.tile] as Player).mmPerPx })),
      startAt: this.env.now() + COUNTDOWN_MS,
      laps: RACE_LAPS,
      // Each car gets the properties of its glider (KONZEPT.md, section 8.9).
      gliders: this.data.gliderStats === false ? null : gliderStats(lineup.map((p) => p.vehicle ?? p.color)),
    };
    const ctx = createContext(plan.track, lineup.length, params, RACE_LAPS, setup.gliders);
    this.race = {
      setup,
      sim: new AuthoritySim(ctx, createWorld(ctx)),
      lastHashTick: 0,
      finishTicks: lineup.map(() => 0),
      firstFinishAt: 0,
    };
    this.phase = 'race';
    this.lastResult = null;
    if (this.data.level?.status === 'measuring') this.levelFail('Das Rennen hat begonnen.');
    this.broadcast({ t: 'race', ...setup });
    this.changed();
  }

  private input(car: number, tick: number, gas: boolean, seq: number): void {
    const race = this.race;
    if (!race) return;
    const now = this.nowTick();
    // Make the state final up to the tolerance first, so a late input moves to the earliest open tick.
    if (now - TOLERANCE_TICKS > race.sim.tick) race.sim.advanceTo(now - TOLERANCE_TICKS);
    const change = race.sim.accept(car, Number.isFinite(tick) ? tick : now, gas, seq, now);
    this.broadcast({ t: 'input', ...change });
  }

  private finishRace(): void {
    const race = this.race;
    if (!race) return;
    const cars = race.sim.state.cars;
    const rows: ResultRow[] = race.setup.cars.map((id, i) => {
      const p = this.player(id);
      const car = cars[i];
      return {
        player: id,
        name: p?.name ?? '?',
        color: p?.color ?? 0,
        place: 0,
        totalTicks: race.finishTicks[i] ?? 0,
        bestLapTicks: car?.bestLapTicks ?? 0,
        crashes: car?.crashes ?? 0,
      };
    });
    // Finished cars by time, then the others by distance.
    const order = rows
      .map((r, i) => ({ r, i, dist: (cars[i]?.laps ?? 0) * 1e9 + (cars[i]?.s ?? 0) }))
      .sort((a, b) => {
        if (a.r.totalTicks > 0 && b.r.totalTicks > 0) return a.r.totalTicks - b.r.totalTicks;
        if (a.r.totalTicks > 0) return -1;
        if (b.r.totalTicks > 0) return 1;
        return b.dist - a.dist;
      });
    order.forEach((o, k) => {
      if (o.r.totalTicks > 0) o.r.place = k + 1;
    });
    const msg: ServerMessage = { t: 'result', raceId: race.setup.raceId, rows: order.map((o) => o.r) };
    this.race = null;
    this.phase = 'result';
    this.lastResult = msg;
    this.broadcast(msg);
    this.changed();
  }

  private nowTick(): number {
    const race = this.race;
    if (!race) return 0;
    return Math.floor(((this.env.now() - race.setup.startAt) * TICK_RATE) / 1000);
  }

  // ------------------------------------------------------------------ utils

  private changed(): void {
    const lineup = this.lineup();
    const plan = this.plan(lineup);
    const order = new Map(lineup.map((p, i) => [p.id, i]));
    const { free, tiles, loose } = this.arrangement(lineup);
    // In a free layout the links give the rotation of each device.
    const rotation = new Map(free ? tiles.map((t) => [(lineup[t.tile] as Player).id, t.rotation]) : []);
    const links: LobbyLink[] = (this.data.links ?? []).map((l) => ({ id: l.id, a: l.a.player, edgeA: l.a.edge, b: l.b.player, edgeB: l.b.edge }));
    this.broadcast({
      t: 'lobby',
      phase: this.phase,
      template: free ? 'free' : 'line',
      connecting: this.data.connecting === true,
      links,
      elements: this.elements(),
      gliderStats: this.data.gliderStats !== false,
      players: this.data.players.map((p) => ({
        id: p.id,
        name: p.name,
        color: p.color,
        vehicle: p.vehicle ?? p.color,
        connected: p.connected,
        host: p.host,
        tile: p.tile,
        rotation: rotation.get(p.id) ?? p.rotation,
        widthPx: p.widthPx,
        heightPx: p.heightPx,
        mmPerPx: p.mmPerPx,
        bezelMm: p.bezelMm,
        chromeMm: p.chromeMm,
        position: order.get(p.id) ?? null,
      })),
      plan: {
        ok: plan.ok,
        reason: plan.ok ? '' : plan.reason,
        track: plan.ok ? plan.track : null,
        tiles: tiles.map((t) => ({ ...t, player: (lineup[t.tile] as Player).id })),
        loose: loose.map((p) => p.id),
        variant: plan.ok ? plan.variant : 0,
        variants: plan.ok ? plan.variants : 0,
      },
      level: this.lobbyLevel(lineup),
    });
    this.env.persist(this.data);
  }

  private broadcast(msg: ServerMessage): void {
    for (const c of this.conns) if (c.playerId) c.send(msg);
  }
}

/** Two tracks with the same shape. A crossing and a bridge are not the same. The track elements on the curves do not count. */
function sameTrack(a: TrackDef, b: TrackDef): boolean {
  return (
    a.crossing?.bridge === b.crossing?.bridge &&
    a.segments.length === b.segments.length &&
    a.segments.every((s, i) => s.length === b.segments[i]?.length && s.curvature === b.segments[i]?.curvature)
  );
}

function cleanName(name: unknown): string {
  return cleanText(name, MAX_NAME_LENGTH);
}

/** Text from a client without control characters, at most max characters. */
function cleanText(text: unknown, max: number): string {
  if (typeof text !== 'string') return '';
  return text
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, max);
}

/** A tap position in the viewport, a bit outside is the edge. */
function clampPx(v: number, size: number): number {
  return Math.min(size, Math.max(0, v));
}

function isSize(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n) && n >= 100 && n <= 4000;
}
