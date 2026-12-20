/**
 * Entry of the sound lab as one HTML page without the game
 * (scripts/build-soundlab.mjs). The same code as ?soundlab in the game.
 */
import { SoundEngine } from '../engine.ts';
import { loadSoundSettings } from '../settings.ts';
import { mountSoundLab, type LabState } from './lab.ts';

interface Hot {
  data?: Partial<LabState>;
  ready?: (start: (data: Partial<LabState> | null) => void) => void;
  snapshot?: (get: () => LabState) => void;
}

const engine = new SoundEngine(loadSoundSettings());
engine.install();
const hot = (window as { claude?: { hot?: Hot } }).claude?.hot;
let current: LabState | null = null;
hot?.snapshot?.(() => current as LabState);

function start(data: Partial<LabState> | null): void {
  const host = document.getElementById('lab') ?? document.body;
  mountSoundLab(host, engine, data ?? {}, (s) => (current = s));
}

if (hot?.ready) hot.ready(start);
else start(hot?.data ?? {});
