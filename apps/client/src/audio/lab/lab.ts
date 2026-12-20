/**
 * Sound lab: all sounds of NightLane to listen to and to tune (KONZEPT.md,
 * section 8.6). Plain DOM without Vue, so the same code runs in the game
 * (?soundlab) and as a single page without the game.
 *
 * The race in the lab uses the real simulation, the real track generator and
 * the real race sound, so it sounds like the game.
 */
import {
  createContext,
  createWorld,
  DEFAULT_PARAMS,
  DT,
  lineLayout,
  lineTrack,
  step,
  TEST_TRACK,
  TICK_RATE,
  TrackGeometry,
  type DeviceSetup,
  type Lane,
  type SimContext,
  type SimEvent,
  type TileRect,
  type TrackDef,
  type WorldState,
} from '@nightlane/shared';
import { botGas } from '../../game/bot.ts';
import { PLAYER_COLORS } from '../../game/colors.ts';
import { CarPresenter } from '../../game/presenter.ts';
import { vehicle, VEHICLE_UNIT, type Vehicle } from '../../game/vehicles.ts';
import { GLIDER_VOICES, gliderVoice, VOICE_VERSION, type DriveInput, type DriveVoice, type GliderVoice, type SlipVoice } from '../drive.ts';
import type { EffectName, EffectOptions } from '../effects.ts';
import { CarChannel, type SoundEngine } from '../engine.ts';
import { inCrossing, presenceAt, RaceSound, type RaceSoundOutput } from '../raceSound.ts';
import { LAB_CSS } from './labStyle.ts';

const LAPS = 5;
/** Countdown before the start, like COUNTDOWN_MS in the game. */
const COUNTDOWN = 3;
/** Time after the own finish until FINISH, when the other glider is slower. */
const FINISH_WAIT = 4;
/** When the bots rev at the start lights, in s after the start of the countdown: "vroom vroom", then the other answers. */
const BOT_REVS: [number, number][][] = [
  [
    [0.45, 0.7],
    [0.95, 1.2],
  ],
  [
    [1.6, 1.85],
    [2.1, 2.35],
  ],
];

/**
 * What the lab plays: only the own glider, both gliders, or what one of the
 * three phones plays (each glider sounds on the phone that shows it).
 */
export type Listen = 'own' | 'all' | 'phone1' | 'phone2' | 'phone3';

const LISTEN: { value: Listen; label: string }[] = [
  { value: 'own', label: 'nur mein Gleiter' },
  { value: 'all', label: 'beide Gleiter' },
  { value: 'phone1', label: 'wie Handy 1' },
  { value: 'phone2', label: 'wie Handy 2' },
  { value: 'phone3', label: 'wie Handy 3' },
];

/** Saved state of the lab, for a reload. */
export interface LabState {
  glider: number;
  voice: GliderVoice;
  /** VOICE_VERSION of the tuned voice. A voice of an older version is not used. */
  voiceVersion: number;
  driver: 'bot' | 'me';
  caution: number;
  listen: Listen;
}

interface Slider {
  key: keyof GliderVoice;
  label: string;
  min: number;
  max: number;
  step: number;
  unit?: string;
}

const TUNE: Slider[] = [
  { key: 'base', label: 'Grundton', min: 40, max: 160, step: 1, unit: 'Hz' },
  { key: 'range', label: 'Tonhöhe bei Vollgas', min: 1.5, max: 6, step: 0.1, unit: '×' },
  { key: 'detune', label: 'Schwebung', min: 0, max: 40, step: 1, unit: 'ct' },
  { key: 'q', label: 'Resonanz', min: 0.5, max: 20, step: 0.5 },
  { key: 'bright', label: 'Helligkeit bei Gas', min: 2, max: 20, step: 0.5 },
  { key: 'whine', label: 'Turbine, Tonhöhe', min: 2, max: 12, step: 0.1, unit: '×' },
  { key: 'whineLevel', label: 'Turbine, Pegel', min: 0, max: 1, step: 0.05 },
  { key: 'air', label: 'Luftrauschen', min: 0, max: 1, step: 0.05 },
  { key: 'body', label: 'Grundton-Sinus', min: 0, max: 1, step: 0.05 },
  { key: 'pulseRest', label: 'Puls im Stand', min: 0, max: 20, step: 0.5, unit: 'Hz' },
  { key: 'pulseTop', label: 'Puls bei Vollgas', min: 0, max: 40, step: 0.5, unit: 'Hz' },
  { key: 'pulseDepth', label: 'Puls, Tiefe', min: 0, max: 0.9, step: 0.05 },
  { key: 'rumble', label: 'Wummern', min: 0, max: 1, step: 0.05 },
  { key: 'strain', label: 'Zu kleiner Gang', min: 0, max: 1, step: 0.05 },
  { key: 'rattle', label: 'Rattern', min: 0, max: 1, step: 0.05 },
];


/** Speed in the comparison of the gliders, t in s: stand, full gas, hold the top, let go. */
const DEMO_LENGTH = 3.6;
function demoInput(t: number): DriveInput {
  const gas = t >= 0.6 && t < 2.8;
  const speed = t < 0.6 ? 0 : t < 2.8 ? 0.95 * (1 - Math.exp(-(t - 0.6) / 0.5)) : 0.95 * Math.exp(-(t - 2.8) / 0.8);
  return { speed, gas, power: 1 };
}

const WAVES: { value: OscillatorType; label: string }[] = [
  { value: 'sawtooth', label: 'Sägezahn' },
  { value: 'square', label: 'Rechteck' },
  { value: 'triangle', label: 'Dreieck' },
  { value: 'sine', label: 'Sinus' },
];

const FX_GROUPS: { title: string; items: { name: EffectName | 'countdownAll'; label: string; hint: string }[] }[] = [
  {
    title: 'Im Rennen',
    items: [
      { name: 'crash', label: 'Abflug', hint: 'Schwebefeld fällt aus, Aufprall' },
      { name: 'collision', label: 'Zusammenstoß', hint: 'Stromschlag, dann Abflug' },
      { name: 'respawn', label: 'Wieder auf der Spur', hint: 'nach 1,5 s' },
      { name: 'crossing', label: 'Kreuzung', hint: 'Durchfahrt Spurtausch' },
      { name: 'slipBeep', label: 'Rutsch-Warnung', hint: 'Piepen ab 70 %' },
    ],
  },
  {
    title: 'Start, Runde und Ziel',
    items: [
      { name: 'countdownAll', label: 'Startampel', hint: '3, 2, 1, los' },
      { name: 'lap', label: 'Runde', hint: 'neue Runde' },
      { name: 'bestLap', label: 'Beste Runde', hint: 'neue Bestzeit' },
      { name: 'finalLap', label: 'Letzte Runde', hint: 'vor der letzten' },
      { name: 'finish', label: 'Im Ziel', hint: 'Platz 2 bis 6' },
      { name: 'win', label: 'Sieg', hint: 'Platz 1' },
      { name: 'raceEnd', label: 'FINISH', hint: 'alle im Ziel' },
    ],
  },
  {
    title: 'Lobby und Menüs',
    items: [
      { name: 'click', label: 'Klick', hint: 'jede Taste' },
      { name: 'select', label: 'Auswahl', hint: 'Kachel wählen' },
      { name: 'confirm', label: 'Bestätigen', hint: 'Raum erstellen, Start' },
      { name: 'back', label: 'Zurück', hint: 'Raum verlassen' },
    ],
  },
];

const VOLUMES: { key: 'master' | 'drive' | 'effects' | 'ui'; label: string }[] = [
  { key: 'master', label: 'Lautstärke' },
  { key: 'drive', label: 'Antrieb und Rutschen' },
  { key: 'effects', label: 'Effekte im Rennen' },
  { key: 'ui', label: 'Menü-Klicks' },
];

/** Race sound output of the lab: each glider through a channel with its own voice, which can change at any time. */
class LabOutput implements RaceSoundOutput {
  private readonly channels = new Map<number, CarChannel>();

  constructor(
    private readonly engine: SoundEngine,
    private readonly voice: (car: number) => GliderVoice,
  ) {}

  play(name: EffectName, options?: EffectOptions): void {
    this.engine.play(name, options);
  }

  car(index: number): CarChannel {
    let channel = this.channels.get(index);
    if (!channel) {
      channel = new CarChannel(this.engine, this.voice(index));
      this.channels.set(index, channel);
    }
    return channel;
  }

  /** Use the current glider voices at once. */
  refresh(): void {
    for (const [i, channel] of this.channels) channel.setVoice(this.voice(i));
  }

  stop(): void {
    for (const channel of this.channels.values()) channel.stop();
    this.channels.clear();
  }
}

/** Drive and slip voice for the free drive, with a glider voice that can change at any time. */
class LabVoice {
  private drive: DriveVoice | null = null;
  private slip: SlipVoice | null = null;
  private last: DriveInput | null = null;

  constructor(
    private readonly engine: SoundEngine,
    private readonly voice: () => GliderVoice,
  ) {}

  setDrive(input: DriveInput): void {
    this.drive ??= this.engine.createDrive(this.voice());
    this.drive?.update(input);
    this.last = input;
  }

  setSlip(slip: number, speed: number): void {
    this.slip ??= this.engine.createSlip();
    this.slip?.update(slip, speed);
  }

  /** Use the current glider voice at once. */
  refresh(): void {
    if (!this.drive) return;
    this.drive.setVoice(this.voice());
    if (this.last) this.drive.update(this.last);
  }

  stop(): void {
    this.drive?.stop();
    this.slip?.stop();
    this.drive = null;
    this.slip = null;
    this.last = null;
  }
}

/** Mounts the lab into host. Returns a function that removes it. */
export function mountSoundLab(host: HTMLElement, engine: SoundEngine, saved?: Partial<LabState>, onState?: (s: LabState) => void): () => void {
  if (!document.getElementById('nl-lab-style')) {
    const style = document.createElement('style');
    style.id = 'nl-lab-style';
    style.textContent = LAB_CSS;
    document.head.appendChild(style);
  }

  const state: LabState = {
    glider: clampInt(saved?.glider ?? 0, 0, GLIDER_VOICES.length - 1),
    voice: { ...gliderVoice(saved?.glider ?? 0), ...(saved?.voiceVersion === VOICE_VERSION ? (saved?.voice ?? {}) : {}) },
    voiceVersion: VOICE_VERSION,
    driver: saved?.driver === 'me' ? 'me' : 'bot',
    caution: typeof saved?.caution === 'number' ? saved.caution : 1.45,
    listen: LISTEN.some((l) => l.value === saved?.listen) ? (saved?.listen as Listen) : 'own',
  };
  const changed = (): void => onState?.({ ...state, voice: { ...state.voice } });

  const root = document.createElement('div');
  root.className = 'nl-lab';
  root.innerHTML = template();
  host.appendChild(root);
  const $ = <T extends HTMLElement>(sel: string): T => root.querySelector(sel) as T;
  const accent = (): string => PLAYER_COLORS[state.glider % PLAYER_COLORS.length] as string;

  // ------------------------------------------------------------ unlock hint
  const unlockBox = $<HTMLDivElement>('.unlock');
  const showUnlock = (): void => {
    unlockBox.hidden = engine.unlocked;
  };
  $<HTMLButtonElement>('#lab-unlock').addEventListener('click', () => engine.unlock());

  // ------------------------------------------------------------------ race
  const race = new LabRace($<HTMLCanvasElement>('#lab-canvas'), engine, () => state, accent);
  const overlay = $<HTMLDivElement>('.overlay');
  const startBtn = $<HTMLButtonElement>('#lab-start');
  const gasBtn = $<HTMLButtonElement>('#lab-gas');
  const lapEl = $<HTMLSpanElement>('#lab-lap');
  const speedBar = $<HTMLElement>('#lab-speed i');
  const speedText = $<HTMLSpanElement>('#lab-speed-v');
  const slipBar = $<HTMLElement>('#lab-slip i');
  const slipText = $<HTMLSpanElement>('#lab-slip-v');
  const logEl = $<HTMLOListElement>('#lab-log');
  const driverBtns = [...root.querySelectorAll<HTMLButtonElement>('[data-driver]')];
  const caution = $<HTMLInputElement>('#lab-caution');
  const gliderSel = $<HTMLSelectElement>('#lab-glider');
  const listenSel = $<HTMLSelectElement>('#lab-listen');
  listenSel.value = state.listen;
  listenSel.addEventListener('change', () => {
    state.listen = listenSel.value as Listen;
    changed();
  });

  startBtn.addEventListener('click', () => {
    engine.unlock();
    if (race.running) race.stop();
    else race.start();
  });
  const setDriver = (d: 'bot' | 'me'): void => {
    state.driver = d;
    for (const b of driverBtns) b.setAttribute('aria-pressed', String(b.dataset.driver === d));
    gasBtn.disabled = d !== 'me';
    caution.disabled = d !== 'bot';
    changed();
  };
  for (const b of driverBtns) b.addEventListener('click', () => setDriver(b.dataset.driver === 'me' ? 'me' : 'bot'));
  setDriver(state.driver);
  caution.value = String(state.caution);
  caution.addEventListener('input', () => {
    state.caution = Number(caution.value);
    changed();
  });
  holdButton(gasBtn, (on) => {
    race.gas = on;
    gasBtn.classList.toggle('on', on);
  });

  // ------------------------------------------------------ compare gliders
  const demoBtns = [...root.querySelectorAll<HTMLButtonElement>('[data-demo]')];
  const demoAll = $<HTMLButtonElement>('#lab-demo-all');
  let demo: { drive: DriveVoice; timer: number; glider: number } | null = null;
  let demoQueue: number[] = [];
  const stopDemo = (): void => {
    if (demo) {
      clearInterval(demo.timer);
      demo.drive.stop(0.3);
    }
    demo = null;
    for (const b of demoBtns) b.classList.remove('on');
  };
  const playDemo = (glider: number): void => {
    stopDemo();
    const drive = engine.createDrive(glider === state.glider ? state.voice : gliderVoice(glider));
    if (!drive) return;
    const t0 = performance.now();
    drive.update(demoInput(0));
    const timer = window.setInterval(() => {
      const t = (performance.now() - t0) / 1000;
      if (t < DEMO_LENGTH) {
        drive.update(demoInput(t));
        return;
      }
      stopDemo();
      const next = demoQueue.shift();
      if (next !== undefined) playDemo(next);
      else demoAll.textContent = 'Alle nacheinander';
    }, 33);
    demo = { drive, timer, glider };
    demoBtns[glider]?.classList.add('on');
  };
  for (const b of demoBtns) {
    b.addEventListener('click', () => {
      engine.unlock();
      demoQueue = [];
      demoAll.textContent = 'Alle nacheinander';
      const glider = Number(b.dataset.demo);
      if (demo?.glider === glider) stopDemo();
      else playDemo(glider);
    });
  }
  demoAll.addEventListener('click', () => {
    engine.unlock();
    if (demoQueue.length > 0 || demo) {
      demoQueue = [];
      stopDemo();
      demoAll.textContent = 'Alle nacheinander';
      return;
    }
    demoQueue = GLIDER_VOICES.map((_, i) => i).slice(1);
    demoAll.textContent = 'Anhalten';
    playDemo(0);
  });

  // ----------------------------------------------------------- free drive
  const free = new LabVoice(engine, () => state.voice);
  const freeBtn = $<HTMLButtonElement>('#lab-free');
  const freeGas = $<HTMLButtonElement>('#lab-free-gas');
  const freeSpeed = $<HTMLInputElement>('#lab-free-speed');
  const freeSlip = $<HTMLInputElement>('#lab-free-slip');
  const freeSpeedOut = $<HTMLOutputElement>('#lab-free-speed-v');
  const freeSlipOut = $<HTMLOutputElement>('#lab-free-slip-v');
  let freeOn = false;
  let freeGasOn = false;
  const updateFree = (): void => {
    freeSpeedOut.textContent = `${Math.round(Number(freeSpeed.value) * 100)} %`;
    freeSlipOut.textContent = `${Math.round(Number(freeSlip.value) * 100)} %`;
    if (!freeOn) return;
    const speed = Number(freeSpeed.value);
    free.setDrive({ speed, gas: freeGasOn, power: 1 });
    free.setSlip(Number(freeSlip.value), speed);
  };
  freeBtn.addEventListener('click', () => {
    engine.unlock();
    freeOn = !freeOn;
    freeBtn.textContent = freeOn ? 'Antrieb aus' : 'Antrieb an';
    freeBtn.classList.toggle('primary', !freeOn);
    if (freeOn) updateFree();
    else free.stop();
  });
  freeSpeed.addEventListener('input', updateFree);
  freeSlip.addEventListener('input', updateFree);
  holdButton(freeGas, (on) => {
    freeGasOn = on;
    freeGas.classList.toggle('on', on);
    updateFree();
  });
  updateFree();

  // --------------------------------------------------------------- effects
  root.querySelectorAll<HTMLButtonElement>('[data-fx]').forEach((b) => {
    b.addEventListener('click', () => {
      engine.unlock();
      const name = b.dataset.fx as EffectName | 'countdownAll';
      if (name === 'collision') {
        engine.play('collision', { level: 0.9 });
        engine.play('crash', { level: 0.9, afterCollision: true });
      } else if (name === 'countdownAll') {
        engine.play('countdown');
        [1, 2].forEach((s) => setTimeout(() => engine.play('countdown'), s * 1000));
        setTimeout(() => engine.play('go'), 3000);
      } else {
        engine.play(name, { level: 0.9 });
      }
    });
  });

  // --------------------------------------------------------------- volumes
  const enabled = $<HTMLInputElement>('#lab-enabled');
  const volumeInputs = VOLUMES.map((v) => ({ ...v, input: $<HTMLInputElement>(`#lab-vol-${v.key}`), out: $<HTMLOutputElement>(`#lab-vol-${v.key}-v`) }));
  const showSettings = (): void => {
    const s = engine.settings;
    enabled.checked = s.enabled;
    for (const v of volumeInputs) {
      v.input.value = String(s[v.key]);
      v.out.textContent = `${Math.round(s[v.key] * 100)} %`;
    }
    showUnlock();
  };
  enabled.addEventListener('change', () => engine.update({ enabled: enabled.checked }));
  for (const v of volumeInputs) v.input.addEventListener('input', () => engine.update({ [v.key]: Number(v.input.value) }));
  const unsubscribe = engine.subscribe(showSettings);
  showSettings();

  // ------------------------------------------------------------ tune voice
  const tuneInputs = TUNE.map((t) => ({ ...t, input: $<HTMLInputElement>(`#lab-tune-${t.key}`), out: $<HTMLOutputElement>(`#lab-tune-${t.key}-v`) }));
  const wave = $<HTMLSelectElement>('#lab-wave');
  const pulseWave = $<HTMLSelectElement>('#lab-pulse-wave');
  const showVoice = (): void => {
    for (const t of tuneInputs) {
      const v = state.voice[t.key] as number;
      t.input.value = String(v);
      t.out.textContent = formatValue(v, t);
    }
    wave.value = state.voice.wave;
    pulseWave.value = state.voice.pulseWave;
    gliderSel.value = String(state.glider);
    root.style.setProperty('--accent', accent());
  };
  const voiceChanged = (): void => {
    free.refresh();
    race.refresh();
    changed();
  };
  for (const t of tuneInputs) {
    t.input.addEventListener('input', () => {
      (state.voice[t.key] as number) = Number(t.input.value);
      t.out.textContent = formatValue(Number(t.input.value), t);
      voiceChanged();
    });
  }
  wave.addEventListener('change', () => {
    state.voice.wave = wave.value as OscillatorType;
    voiceChanged();
  });
  pulseWave.addEventListener('change', () => {
    state.voice.pulseWave = pulseWave.value as OscillatorType;
    voiceChanged();
  });
  gliderSel.addEventListener('change', () => {
    state.glider = Number(gliderSel.value);
    state.voice = gliderVoice(state.glider);
    if (!race.running && !freeOn) engine.preview(state.glider);
    showVoice();
    voiceChanged();
    race.redraw();
  });
  $<HTMLButtonElement>('#lab-reset').addEventListener('click', () => {
    state.voice = gliderVoice(state.glider);
    showVoice();
    voiceChanged();
  });
  const copyBtn = $<HTMLButtonElement>('#lab-copy');
  const copyOut = $<HTMLTextAreaElement>('#lab-json');
  copyBtn.addEventListener('click', async () => {
    const json = JSON.stringify(state.voice, null, 2);
    copyOut.value = json;
    copyOut.hidden = false;
    try {
      await navigator.clipboard.writeText(json);
      copyBtn.textContent = 'Kopiert';
    } catch {
      copyOut.select();
      copyBtn.textContent = 'Werte unten markieren und kopieren';
    }
    setTimeout(() => (copyBtn.textContent = 'Werte kopieren'), 2000);
  });
  showVoice();

  // -------------------------------------------------------------- keyboard
  const isGasKey = (e: KeyboardEvent): boolean => e.code === 'Space' || e.code === 'ArrowUp';
  const onKeyDown = (e: KeyboardEvent): void => {
    if (!isGasKey(e) || e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    e.preventDefault();
    if (race.running && state.driver === 'me') {
      race.gas = true;
      gasBtn.classList.add('on');
    } else if (freeOn) {
      freeGasOn = true;
      freeGas.classList.add('on');
      updateFree();
    }
  };
  const onKeyUp = (e: KeyboardEvent): void => {
    if (!isGasKey(e)) return;
    race.gas = false;
    gasBtn.classList.remove('on');
    if (freeGasOn) {
      freeGasOn = false;
      freeGas.classList.remove('on');
      updateFree();
    }
  };
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);

  // ------------------------------------------------------------------ loop
  let raf = 0;
  let last = performance.now();
  const loop = (now: number): void => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    race.frame(dt);
    const hud = race.hud();
    startBtn.textContent = race.running ? 'Rennen abbrechen' : 'Rennen starten';
    startBtn.classList.toggle('primary', !race.running);
    lapEl.textContent = hud.lap;
    speedBar.style.width = `${hud.speed * 100}%`;
    speedText.textContent = `${Math.round(hud.speed * 100)} %`;
    slipBar.style.width = `${hud.slip * 100}%`;
    slipText.textContent = `${Math.round(hud.slip * 100)} %`;
    overlay.textContent = hud.overlay;
    overlay.style.color = accent();
    if (race.logChanged) {
      logEl.innerHTML = '';
      for (const line of race.log) {
        const li = document.createElement('li');
        li.textContent = line;
        logEl.appendChild(li);
      }
      race.logChanged = false;
    }
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);

  return () => {
    cancelAnimationFrame(raf);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    unsubscribe();
    race.destroy();
    free.stop();
    demoQueue = [];
    stopDemo();
    root.remove();
  };
}

/** A small race on three virtual phones, with the real simulation and the real race sound. */
class LabRace {
  readonly ctx: SimContext;
  private world: WorldState;
  private readonly geo: TrackGeometry;
  private readonly presenter: CarPresenter;
  private readonly tiles: TileRect[];
  private out: LabOutput;
  private sound: RaceSound;
  private phase: 'idle' | 'countdown' | 'race' | 'end' = 'idle';
  private phaseTime = 0;
  private time = 0;
  private accumulator = 0;
  private ownFinishAt = 0;
  private prevDist: number[] = [];
  private trails: { x: number; y: number; t: number }[][] = [];
  private sparks: { x: number; y: number; vx: number; vy: number; t: number }[] = [];
  private wasInCrossing = false;
  /** Position of each car in the last frame, in mm, for the sound per phone. */
  private poses: ({ x: number; y: number } | null)[] = [];
  private background: HTMLCanvasElement | null = null;
  private view = { scale: 1, ox: 0, oy: 0, w: 0, h: 0, dpr: 1 };
  private readonly resize: ResizeObserver;
  gas = false;
  log: string[] = ['Bereit. „Rennen starten“ drücken.'];
  logChanged = true;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly engine: SoundEngine,
    private readonly state: () => LabState,
    private readonly accent: () => string,
  ) {
    const devices: DeviceSetup[] = [0, 1, 2].map((tile) => ({ tile, rotation: 0, widthPx: 390, heightPx: 844, mmPerPx: 0.16 }));
    this.tiles = lineLayout(devices);
    const plan = lineTrack(this.tiles, 2, 0);
    const track: TrackDef = plan.ok ? plan.track : TEST_TRACK;
    if (!plan.ok) this.tiles = [];
    this.ctx = createContext(track, 2, { ...DEFAULT_PARAMS }, LAPS);
    this.world = createWorld(this.ctx);
    this.geo = new TrackGeometry(track);
    this.presenter = new CarPresenter(this.ctx, this.geo);
    this.presenter.reset();
    // The own glider has the voice from the sliders, the other glider the voice of the next glider.
    this.out = new LabOutput(engine, (car) => (car === 0 ? this.state().voice : gliderVoice(this.state().glider + car)));
    this.sound = new RaceSound(this.out, LAPS);
    this.reset();
    this.resize = new ResizeObserver(() => this.redraw());
    this.resize.observe(canvas);
  }

  get running(): boolean {
    return this.phase !== 'idle';
  }

  start(): void {
    this.reset();
    this.phase = 'countdown';
    this.phaseTime = 0;
    this.addLog('Startampel');
  }

  stop(): void {
    this.phase = 'idle';
    this.out.stop();
    this.addLog('Abgebrochen.');
  }

  refresh(): void {
    this.out.refresh();
  }

  destroy(): void {
    this.resize.disconnect();
    this.out.stop();
  }

  private reset(): void {
    this.world = createWorld(this.ctx);
    this.presenter.reset();
    this.sound.reset();
    this.prevDist = this.world.cars.map(() => 0);
    this.trails = this.world.cars.map(() => []);
    this.sparks = [];
    this.accumulator = 0;
    this.ownFinishAt = 0;
    this.wasInCrossing = false;
    this.poses = this.world.cars.map(() => null);
  }

  /** Gas at the start lights: the own GAS button, or the bots rev at fixed times. */
  private revGas(i: number): boolean {
    if (i === 0 && this.state().driver === 'me') return this.gas;
    return (BOT_REVS[i] ?? []).some(([from, to]) => this.phaseTime >= from && this.phaseTime < to);
  }

  /** The phone that the lab plays like, or null. */
  private listenTile(): TileRect | null {
    const listen = this.state().listen;
    if (listen === 'own' || listen === 'all') return null;
    return this.tiles[Number(listen.slice(5)) - 1] ?? null;
  }

  /** Volume of car i at point p, for the chosen way to listen. */
  private presence(i: number, p: { x: number; y: number } | null): number {
    const listen = this.state().listen;
    if (listen === 'own') return i === 0 ? 1 : 0;
    if (listen === 'all') return 1;
    const tile = this.listenTile();
    return tile && p ? presenceAt(p.x, p.y, tile) : 0;
  }

  /** Volume of an event, from where it happens. A crash sounds where the glider leaves the track and where it hits the ground. */
  private eventPresence(e: SimEvent): number {
    const car = this.world.cars[e.car];
    if (!car) return 0;
    const lane = this.ctx.lanes[car.lane] as Lane;
    if (e.type === 'crash') {
      return Math.max(this.presence(e.car, this.geo.lanePose(lane, e.s)), this.presence(e.car, this.presenter.impactPoint(lane, e.s, e.v)));
    }
    return this.presence(e.car, this.geo.lanePose(lane, e.type === 'respawn' ? e.s : car.s));
  }

  /** Color of the other glider: the next player color. */
  private rivalColor(): string {
    return PLAYER_COLORS[(this.state().glider + 1) % PLAYER_COLORS.length] as string;
  }

  private readonly paths = new Map<string, Path2D | null>();

  private path(veh: Vehicle, part: 'body' | 'wing' | 'panel' | 'cockpit' | 'line' | 'engines'): Path2D | null {
    const key = `${veh.id}.${part}`;
    let p = this.paths.get(key);
    if (p === undefined) {
      p = veh[part] ? new Path2D(veh[part]) : null;
      this.paths.set(key, p);
    }
    return p;
  }

  private fill(g: CanvasRenderingContext2D, veh: Vehicle, part: 'body' | 'wing' | 'panel' | 'cockpit' | 'engines', color: string): void {
    const p = this.path(veh, part);
    if (!p) return;
    g.fillStyle = color;
    g.fill(p);
  }

  private addLog(line: string): void {
    this.log = [line, ...this.log].slice(0, 6);
    this.logChanged = true;
  }

  frame(dt: number): void {
    this.time += dt;
    this.phaseTime += dt;
    let countdown = 0;
    if (this.phase === 'countdown') {
      countdown = COUNTDOWN - this.phaseTime;
      if (countdown <= 0) {
        this.phase = 'race';
        this.phaseTime = 0;
        countdown = 0;
        this.addLog('Los!');
      }
    }
    if (this.phase === 'race' || this.phase === 'end') {
      this.accumulator += dt;
      let steps = 0;
      while (this.accumulator >= DT && steps < 24) {
        this.prevDist = this.world.cars.map((c) => distanceOf(this.ctx, c));
        const events = step(this.ctx, this.world, this.inputs());
        this.handle(events);
        this.accumulator -= DT;
        steps++;
      }
      if (steps === 24) this.accumulator = 0;
    }
    const own = this.world.cars[0];
    if (this.phase !== 'idle' && own) {
      const lane = this.ctx.lanes[own.lane] as Lane;
      this.sound.frame(
        this.time,
        this.world.cars.map((car, i) => ({
          car,
          lane: this.ctx.lanes[car.lane] as Lane,
          maxSpeed: this.ctx.params.maxSpeed,
          presence: this.presence(i, this.poses[i] ?? null),
          rev: this.phase === 'countdown' && this.revGas(i),
        })),
        countdown,
      );
      const inside = own.crashTicksLeft === 0 && inCrossing(lane, own.s);
      if (inside && !this.wasInCrossing) this.addLog('Kreuzung');
      this.wasInCrossing = inside;
    }
    if (this.phase === 'race') {
      const done = this.world.cars.every((c) => c.laps >= LAPS);
      if (done || (this.ownFinishAt > 0 && this.time - this.ownFinishAt > FINISH_WAIT)) {
        this.sound.raceEnd();
        this.addLog('FINISH');
        this.phase = 'end';
        this.phaseTime = 0;
      }
    } else if (this.phase === 'end' && this.phaseTime > 2.5) {
      this.phase = 'idle';
      this.out.stop();
    }
    this.draw(this.accumulator / DT);
  }

  private inputs(): boolean[] {
    return this.world.cars.map((car, i) => {
      if (i === 0) return this.state().driver === 'me' ? this.gas : botGas(this.ctx, car, this.state().caution);
      return botGas(this.ctx, car, 0.93);
    });
  }

  private handle(events: SimEvent[]): void {
    this.sound.events(events, (e) => this.eventPresence(e), this.world.cars, this.ctx.params.maxSpeed);
    for (const e of events) {
      if (e.type === 'crash') this.presenter.crashed(e.car);
      if (e.car !== 0) continue;
      if (e.type === 'crash') this.addLog(e.collision ? 'Zusammenstoß in der Kreuzung' : 'Abflug');
      else if (e.type === 'respawn') this.addLog('Wieder auf der Spur');
      else {
        const own = this.world.cars[0];
        const laps = own?.laps ?? 0;
        const time = `${(e.lapTicks / TICK_RATE).toFixed(2).replace('.', ',')} s`;
        if (laps >= LAPS) {
          this.ownFinishAt = this.time;
          const place = this.world.cars.filter((c, i) => i !== 0 && c.laps >= LAPS).length + 1;
          this.addLog(`Im Ziel, Platz ${place} · ${time}`);
        } else {
          this.addLog(`Runde ${laps} · ${time}${e.best ? ' · Bestzeit' : ''}${laps === LAPS - 1 ? ' · letzte Runde' : ''}`);
        }
      }
    }
  }

  hud(): { lap: string; speed: number; slip: number; overlay: string } {
    const own = this.world.cars[0];
    const lap = own ? `Runde ${Math.min(own.laps + 1, LAPS)}/${LAPS}` : '';
    let overlay = '';
    if (this.phase === 'countdown') overlay = String(Math.ceil(COUNTDOWN - this.phaseTime));
    else if (this.phase === 'race' && this.phaseTime < 0.6) overlay = 'LOS';
    else if (this.phase === 'end') overlay = 'FINISH';
    return {
      lap,
      speed: own ? Math.min(1, own.v / this.ctx.params.maxSpeed) : 0,
      slip: own && own.crashTicksLeft === 0 ? own.slip : 0,
      overlay,
    };
  }

  // ----------------------------------------------------------------- drawing

  redraw(): void {
    const rect = this.canvas.getBoundingClientRect();
    const b = this.bounds();
    const pad = 14;
    const w = Math.max(200, rect.width);
    const scale = (w - 2 * pad) / (b.maxX - b.minX);
    const h = (b.maxY - b.minY) * scale + 2 * pad;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.view = { scale, ox: pad - b.minX * scale, oy: pad + b.maxY * scale, w, h, dpr };
    this.canvas.style.height = `${h}px`;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.background = this.drawBackground();
    this.draw(0);
  }

  private bounds(): { minX: number; minY: number; maxX: number; maxY: number } {
    const b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    const add = (x: number, y: number): void => {
      b.minX = Math.min(b.minX, x);
      b.maxX = Math.max(b.maxX, x);
      b.minY = Math.min(b.minY, y);
      b.maxY = Math.max(b.maxY, y);
    };
    for (const t of this.tiles) {
      add(t.x, t.y);
      add(t.x + t.w, t.y + t.h);
    }
    for (const lane of this.ctx.lanes) {
      for (let s = 0; s < lane.length; s += 4) {
        const p = this.geo.lanePose(lane, s);
        add(p.x - 12, p.y - 12);
        add(p.x + 12, p.y + 12);
      }
    }
    return b;
  }

  private px(x: number, y: number): [number, number] {
    const v = this.view;
    return [v.ox + x * v.scale, v.oy - y * v.scale];
  }

  private drawBackground(): HTMLCanvasElement {
    const v = this.view;
    const c = document.createElement('canvas');
    c.width = this.canvas.width;
    c.height = this.canvas.height;
    const g = c.getContext('2d') as CanvasRenderingContext2D;
    g.scale(v.dpr, v.dpr);
    g.fillStyle = '#05080f';
    g.fillRect(0, 0, v.w, v.h);

    // The three phones.
    g.setLineDash([5, 4]);
    g.lineWidth = 1;
    this.tiles.forEach((t, i) => {
      const [x0, y0] = this.px(t.x, t.y + t.h);
      const [x1, y1] = this.px(t.x + t.w, t.y);
      g.fillStyle = i % 2 ? '#0a101d' : '#0c1220';
      g.fillRect(x0 + 2, y0 + 2, x1 - x0 - 4, y1 - y0 - 4);
      g.strokeStyle = 'rgba(138, 151, 180, 0.45)';
      g.strokeRect(x0 + 2, y0 + 2, x1 - x0 - 4, y1 - y0 - 4);
      g.fillStyle = 'rgba(138, 151, 180, 0.7)';
      g.font = '12px system-ui, sans-serif';
      g.fillText(`Handy ${i + 1}`, x0 + 8, y0 + 18);
    });
    g.setLineDash([]);

    // Road along the centerline, edges below it.
    const center: [number, number][] = [];
    const total = this.geo.track.segments.reduce((sum, s) => sum + s.length, 0);
    const centerAt = (u: number): [number, number] => {
      let i = 0;
      while (i < this.geo.segStartU.length - 1 && (this.geo.segStartU[i + 1] as number) <= u) i++;
      const p = this.geo.centerPose(i, u - (this.geo.segStartU[i] as number));
      return this.px(p.x, p.y);
    };
    for (let u = 0; u <= total; u += 2) center.push(centerAt(Math.min(u, total - 0.01)));
    const width = this.geo.track.width * v.scale;
    const path = (pts: [number, number][]): void => {
      g.beginPath();
      pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    };
    g.lineJoin = 'round';
    g.lineCap = 'round';
    path(center);
    g.closePath();
    g.strokeStyle = 'rgba(143, 163, 199, 0.55)';
    g.lineWidth = width + 2.5;
    g.stroke();
    g.strokeStyle = '#1b2333';
    g.lineWidth = width;
    g.stroke();

    // Crossings: a lighter part of the road.
    const zones = this.ctx.lanes[0]?.swaps ?? [];
    for (const z of zones) {
      const pts: [number, number][] = [];
      for (let u = z.startU; u <= z.startU + z.length; u += 1) pts.push(centerAt(u));
      path(pts);
      g.lineCap = 'butt';
      g.strokeStyle = '#26324a';
      g.lineWidth = width;
      g.stroke();
    }

    // Lanes in the colors of their gliders. The own lane is brighter.
    this.ctx.lanes.forEach((lane, i) => {
      const pts: [number, number][] = [];
      for (let s = 0; s <= lane.length; s += 2) {
        const p = this.geo.lanePose(lane, Math.min(s, lane.length - 0.01));
        pts.push(this.px(p.x, p.y));
      }
      path(pts);
      g.closePath();
      g.lineCap = 'round';
      g.lineWidth = i === 0 ? 1.6 : 1;
      g.strokeStyle = i === 0 ? this.accent() : this.rivalColor();
      g.globalAlpha = i === 0 ? 0.75 : 0.45;
      g.stroke();
      g.globalAlpha = 1;
    });

    // Start line.
    const p = this.geo.centerPose(0, 0);
    const half = this.geo.track.width / 2;
    const nx = -Math.sin(p.heading);
    const ny = Math.cos(p.heading);
    const [ax, ay] = this.px(p.x + nx * half, p.y + ny * half);
    const [bx, by] = this.px(p.x - nx * half, p.y - ny * half);
    g.strokeStyle = '#e8eefc';
    g.lineWidth = 2.5;
    g.lineCap = 'butt';
    g.beginPath();
    g.moveTo(ax, ay);
    g.lineTo(bx, by);
    g.stroke();
    return c;
  }

  draw(alpha: number): void {
    const g = this.canvas.getContext('2d');
    if (!g || !this.background) return;
    const v = this.view;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(this.background, 0, 0);
    g.setTransform(v.dpr, 0, 0, v.dpr, 0, 0);
    const colors = [this.accent(), this.rivalColor()];
    const listened = this.listenTile();
    if (listened) {
      const [x0, y0] = this.px(listened.x, listened.y + listened.h);
      const [x1, y1] = this.px(listened.x + listened.w, listened.y);
      g.strokeStyle = this.accent();
      g.lineWidth = 2;
      g.strokeRect(x0 + 2, y0 + 2, x1 - x0 - 4, y1 - y0 - 4);
      g.fillStyle = this.accent();
      g.font = '600 12px system-ui, sans-serif';
      g.fillText('hier hörst du zu', x0 + 8, y1 - 10);
    }

    this.world.cars.forEach((car, i) => {
      const now = distanceOf(this.ctx, car);
      const prev = this.prevDist[i] ?? now;
      const d = car.crashTicksLeft === 0 && Math.abs(now - prev) < 50 ? prev + (now - prev) * alpha : now;
      const vis = this.presenter.visual(car, i, d, alpha);
      this.poses[i] = vis.pose ? { x: vis.pose.x, y: vis.pose.y } : null;
      const trail = this.trails[i] as { x: number; y: number; t: number }[];
      if (vis.trail) for (const p of vis.trailPoints) trail.push({ ...p, t: this.time });
      while (trail.length && this.time - (trail[0] as { t: number }).t > 0.5) trail.shift();
      if (vis.sparks) {
        for (let k = 0; k < 14; k++) {
          const a = Math.random() * Math.PI * 2;
          const sp = 20 + Math.random() * 60;
          this.sparks.push({ x: vis.sparks.x, y: vis.sparks.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, t: this.time });
        }
      }
      const color = colors[i] as string;
      // Light trail.
      g.globalCompositeOperation = 'lighter';
      g.lineCap = 'round';
      for (let k = 1; k < trail.length; k++) {
        const a = trail[k - 1] as { x: number; y: number; t: number };
        const b = trail[k] as { x: number; y: number; t: number };
        const life = 1 - (this.time - b.t) / 0.5;
        const [x0, y0] = this.px(a.x, a.y);
        const [x1, y1] = this.px(b.x, b.y);
        g.strokeStyle = color;
        g.globalAlpha = Math.max(0, life) * (car.gas ? 0.8 : 0.5);
        g.lineWidth = (car.gas ? 3 : 2) * v.scale * 0.35;
        g.beginPath();
        g.moveTo(x0, y0);
        g.lineTo(x1, y1);
        g.stroke();
      }
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over';
      if (!vis.pose) return;
      // Glider: the real shape from vehicles.ts, with a headlight cone.
      const [cx, cy] = this.px(vis.pose.x, vis.pose.y);
      const wobble = vis.slip > 0.3 ? (Math.random() - 0.5) * vis.slip * 0.3 : 0;
      const glider = this.state().glider;
      const veh = vehicle(i === 0 ? glider : glider + 1);
      g.save();
      g.translate(cx, cy);
      g.rotate(-(vis.pose.heading + wobble));
      g.globalAlpha = vis.alpha;
      const s = v.scale;
      g.fillStyle = 'rgba(255, 243, 214, 0.1)';
      g.beginPath();
      g.moveTo(5 * s, 0);
      g.lineTo(17 * s, -4.5 * s);
      g.lineTo(17 * s, 4.5 * s);
      g.closePath();
      g.fill();
      g.scale(s * VEHICLE_UNIT, -s * VEHICLE_UNIT);
      const dark = shade(color, 0.55);
      this.fill(g, veh, 'wing', dark);
      g.shadowColor = color;
      g.shadowBlur = 10;
      this.fill(g, veh, 'body', color);
      g.shadowBlur = 0;
      this.fill(g, veh, 'panel', dark);
      this.fill(g, veh, 'cockpit', '#0a0f1b');
      const line = this.path(veh, 'line');
      if (line) {
        g.strokeStyle = 'rgba(255, 255, 255, 0.55)';
        g.lineWidth = 1.2;
        g.stroke(line);
      }
      g.shadowColor = color;
      g.shadowBlur = car.gas ? 12 : 5;
      this.fill(g, veh, 'engines', car.gas ? '#ffffff' : shade(color, 1.35));
      g.restore();
    });

    // Sparks after the impact.
    g.globalCompositeOperation = 'lighter';
    this.sparks = this.sparks.filter((p) => this.time - p.t < 0.5);
    for (const p of this.sparks) {
      const age = this.time - p.t;
      const [x, y] = this.px(p.x + p.vx * age, p.y + p.vy * age);
      g.fillStyle = `rgba(255, 226, 168, ${1 - age / 0.5})`;
      g.fillRect(x - 1, y - 1, 2.2, 2.2);
    }
    g.globalCompositeOperation = 'source-over';
  }
}

/** A player color made darker (f < 1) or lighter (f > 1). */
function shade(hex: string, f: number): string {
  const n = Number.parseInt(hex.slice(1), 16);
  const c = (v: number): number => Math.max(0, Math.min(255, Math.round(v * f)));
  return `rgb(${c((n >> 16) & 255)}, ${c((n >> 8) & 255)}, ${c(n & 255)})`;
}

function distanceOf(ctx: SimContext, car: WorldState['cars'][number]): number {
  return car.laps * (ctx.lanes[car.lane] as Lane).length + car.s;
}

/** A button that is on while it is held, by touch, mouse or keyboard. */
function holdButton(btn: HTMLButtonElement, set: (on: boolean) => void): void {
  btn.addEventListener('pointerdown', (e) => {
    if (btn.disabled) return;
    btn.setPointerCapture(e.pointerId);
    set(true);
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) btn.addEventListener(type, () => set(false));
  btn.addEventListener('contextmenu', (e) => e.preventDefault());
}

function formatValue(v: number, t: Slider): string {
  const digits = t.step < 0.1 ? 2 : t.step < 1 ? 1 : 0;
  return `${v.toFixed(digits).replace('.', ',')}${t.unit ? ` ${t.unit}` : ''}`;
}

function clampInt(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, Math.round(v)));
}

function slider(id: string, label: string, min: number, max: number, stepValue: number): string {
  return `<label class="slider"><span>${label}</span><input id="${id}" type="range" min="${min}" max="${max}" step="${stepValue}" /><output id="${id}-v"></output></label>`;
}

function template(): string {
  const gliders = GLIDER_VOICES.map((g, i) => `<option value="${i}">${i + 1} ${g.name}</option>`).join('');
  const fx = FX_GROUPS.map(
    (group) => `
      <div class="group">
        <h3>${group.title}</h3>
        <div class="fx">${group.items.map((it) => `<button type="button" data-fx="${it.name}" data-sound="">${it.label}<small>${it.hint}</small></button>`).join('')}</div>
      </div>`,
  ).join('');
  const volumes = VOLUMES.map((v) => slider(`lab-vol-${v.key}`, v.label, 0, 1, 0.05)).join('');
  const tune = TUNE.map((t) => slider(`lab-tune-${t.key}`, t.label, t.min, t.max, t.step)).join('');
  const waves = WAVES.map((w) => `<option value="${w.value}">${w.label}</option>`).join('');
  const demos = GLIDER_VOICES.map((g, i) => `<button type="button" data-demo="${i}">${i + 1} ${g.name}<small>${g.sound}</small></button>`).join('');
  return `
  <div class="wrap">
    <header>
      <h1>NightLane Klanglabor<small>Alle Töne entstehen live im Browser mit Web Audio, ohne Audiodateien. Im Spiel spielt jedes Handy die Gleiter, die gerade auf seinem Bildschirm fahren.</small></h1>
    </header>

    <div class="unlock" role="status">
      <button id="lab-unlock" type="button" class="primary">Ton einschalten</button>
      <span>Browser spielen Ton erst nach dem ersten Tippen.</span>
    </div>

    <div class="hero">
      <div class="stage">
        <canvas id="lab-canvas" aria-label="Strecke über drei Handys mit zwei Gleitern"></canvas>
        <div class="overlay" aria-live="polite"></div>
      </div>
      <div class="side">
        <div class="row">
          <button id="lab-start" type="button" class="primary" data-sound="">Rennen starten</button>
          <select id="lab-glider" aria-label="Gleiter">${gliders}</select>
        </div>
        <div class="row">
          <span class="muted">Fahrer</span>
          <div class="seg" role="group" aria-label="Fahrer">
            <button type="button" data-driver="bot" aria-pressed="true">Bot</button>
            <button type="button" data-driver="me" aria-pressed="false">Ich</button>
          </div>
        </div>
        <label class="slider"><span>Ton</span><select id="lab-listen" aria-label="Welche Gleiter du hörst">${LISTEN.map((l) => `<option value="${l.value}">${l.label}</option>`).join('')}</select><output></output></label>
        <label class="slider"><span>Fahrstil Bot</span><input id="lab-caution" type="range" min="0.9" max="1.7" step="0.01" aria-label="Fahrstil von vorsichtig bis riskant" /><output class="muted">riskant →</output></label>
        <button id="lab-gas" type="button" class="gas" data-sound="">GAS halten (oder Leertaste)</button>
        <div class="meters">
          <div class="meter"><span id="lab-lap">Runde 1/5</span><span></span><span></span></div>
          <div class="meter"><span>Tempo</span><div class="bar" id="lab-speed"><i></i></div><span id="lab-speed-v">0 %</span></div>
          <div class="meter"><span>Rutschen</span><div class="bar slip" id="lab-slip"><i></i></div><span id="lab-slip-v">0 %</span></div>
        </div>
        <ol class="log" id="lab-log" aria-live="polite"></ol>
      </div>
    </div>

    <section class="band">
      <h2>Gleiter vergleichen</h2>
      <p class="muted">Jede Taste spielt den Antrieb eines Gleiters: kurz im Stand, Vollgas bis fast ganz oben, dann loslassen. Je schwerer der Gleiter, desto tiefer.</p>
      <div class="fx demos">${demos}</div>
      <div class="row" style="margin-top: 12px">
        <button id="lab-demo-all" type="button" class="primary">Alle nacheinander</button>
      </div>
    </section>

    <section class="band">
      <h2>Effekte einzeln</h2>
      <p class="muted">Jede Taste spielt den Ton so, wie er im Spiel kommt.</p>
      <div class="cols">${fx}</div>
    </section>

    <section class="band">
      <h2>Antrieb frei steuern</h2>
      <p class="muted">Ohne Rennen: Tempo und Rutschen mit den Reglern, Gas mit der Taste oder Leertaste.</p>
      <div class="cols">
        <div class="side">
          ${slider('lab-free-speed', 'Tempo', 0, 1, 0.01)}
          ${slider('lab-free-slip', 'Rutschen', 0, 1, 0.01)}
        </div>
        <div class="row">
          <button id="lab-free" type="button" class="primary" data-sound="">Antrieb an</button>
          <button id="lab-free-gas" type="button" class="gas" data-sound="">GAS halten</button>
        </div>
      </div>
    </section>

    <section class="band">
      <h2>Lautstärke</h2>
      <div class="cols">
        <div class="side">
          <label class="check"><input id="lab-enabled" type="checkbox" /> Ton an</label>
          ${volumes}
        </div>
        <p class="note">Im Spiel stehen dieselben Regler im Debug-Panel (<code>?debug</code>, Taste H). Das Lautsprecher-Symbol auf der Startseite, in der Lobby und im Ergebnis schaltet den Ton aus. Die Werte bleiben auf dem Gerät gespeichert.</p>
      </div>
    </section>

    <section class="band">
      <h2>Antrieb abstimmen</h2>
      <p class="muted">Die Regler ändern den gewählten Gleiter sofort, im Rennen und beim freien Antrieb.</p>
      <div class="tune">
        <label class="slider"><span>Wellenform</span><select id="lab-wave">${waves}</select><output></output></label>
        <label class="slider"><span>Puls, Form</span><select id="lab-pulse-wave">${waves}</select><output></output></label>
        ${tune}
      </div>
      <div class="row" style="margin-top: 12px">
        <button id="lab-copy" type="button">Werte kopieren</button>
        <button id="lab-reset" type="button">Gleiter zurücksetzen</button>
      </div>
      <textarea id="lab-json" hidden rows="8" style="width: 100%; margin-top: 10px; font: 13px ui-monospace, monospace; background: #0c1220; color: #e8eefc; border: 1px solid rgba(143,163,199,.25); border-radius: 10px; padding: 10px; user-select: text"></textarea>
    </section>
  </div>`;
}
