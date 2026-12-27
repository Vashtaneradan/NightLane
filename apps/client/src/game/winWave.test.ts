import { describe, expect, it } from 'vitest';
import { DEFAULT_BEZEL_MM, lineLayout, twoLineLayout, type DeviceSetup, type TileRect } from '@nightlane/shared';
import { FINISH_SHOW_MS } from '../net/session.ts';
import { farthest, WAVE_DELAY_MS, WAVE_TAIL_MM, waveCalm, waveFront, winWave } from './winWave.ts';

const phone = (tile: number): DeviceSetup => ({ tile, rotation: 0, widthPx: 390, heightPx: 844, mmPerPx: 0.16 });
const ipad = (tile: number): DeviceSetup => ({ tile, rotation: 0, widthPx: 1024, heightPx: 1366, mmPerPx: 0.192, bezelMm: 9.5 });
const devices = (n: number, make: (tile: number) => DeviceSetup) => Array.from({ length: n }, (_, i) => make(i));

const layouts = {
  'one phone': lineLayout(devices(1, phone)),
  'two phones': lineLayout(devices(2, phone)),
  'six phones in a line': lineLayout(devices(6, phone)),
  'six phones in two lines': twoLineLayout(devices(6, phone)),
  'six iPads in a line': lineLayout(devices(6, ipad)),
};

describe('winWave', () => {
  it.each(Object.entries(layouts))('goes over all screens before the result comes: %s', (_, tiles) => {
    const from = { x: tiles[0]!.x + 5, y: tiles[0]!.y + 20 };
    const wave = winWave(from, tiles, 10_000);
    expect(waveFront(wave, 10_000 + WAVE_DELAY_MS - 1)).toBeNull();
    expect(waveFront(wave, wave.startAt)).toBe(0);
    expect(wave.endAt).toBeLessThan(10_000 + FINISH_SHOW_MS);
    expect(waveFront(wave, wave.endAt + 1)).toBeNull();
    // At the end, the light behind the front is off each corner of each screen.
    const end = waveFront(wave, wave.endAt)!;
    for (const t of tiles) {
      for (const x of [t.x, t.x + t.w]) {
        for (const y of [t.y, t.y + t.h]) expect(Math.hypot(x - from.x, y - from.y)).toBeLessThanOrEqual(end - WAVE_TAIL_MM + 1e-6);
      }
    }
  });

  it('needs the time of the way over the frames between two screens', () => {
    const tiles = layouts['six phones in a line'];
    const wave = winWave({ x: 10, y: 0 }, tiles, 0);
    const timeAt = (x: number) => wave.startAt + ((x - wave.x) / wave.reach) * (wave.endAt - wave.startAt);
    const leaves = timeAt(tiles[0]!.x + tiles[0]!.w);
    const comes = timeAt(tiles[1]!.x);
    const speed = wave.reach / (wave.endAt - wave.startAt);
    expect((comes - leaves) * speed).toBeCloseTo(2 * DEFAULT_BEZEL_MM, 6);
  });

  it('has the same speed on the whole table', () => {
    const wave = winWave({ x: 0, y: 0 }, layouts['six phones in two lines'], 500);
    const at = (ms: number) => waveFront(wave, wave.startAt + ms)!;
    expect(at(600) - at(500)).toBeCloseTo(at(200) - at(100), 6);
  });

  it('brightens the screen one time and softly when the device asks for less motion', () => {
    const wave = winWave({ x: 0, y: 0 }, layouts['two phones'], 0);
    expect(waveCalm(wave, wave.startAt - 1)).toBe(0);
    expect(waveCalm(wave, wave.startAt)).toBe(0);
    expect(waveCalm(wave, (wave.startAt + wave.endAt) / 2)).toBeCloseTo(1, 9);
    expect(waveCalm(wave, wave.endAt)).toBeCloseTo(0, 9);
    expect(waveCalm(wave, wave.endAt + 1)).toBe(0);
  });
});

it('farthest finds the corner on the other side of the table', () => {
  const [a, b] = lineLayout(devices(2, phone)) as [TileRect, TileRect];
  expect(farthest(a, [a, b])).toBeCloseTo(Math.hypot(b.x + b.w - a.x, b.y + b.h - a.y));
});
