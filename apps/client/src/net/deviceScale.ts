/**
 * Size of a CSS pixel in mm for this device (KONZEPT.md, section 6.3).
 *
 * The browser does not tell the size of the display. The device table finds
 * it from the model: iPads and iPhones from their screen size and pixel
 * ratio, Android phones from the model name (Chrome gives it with
 * navigator.userAgentData, Samsung Internet and older browsers in the user
 * agent). A small phone then has a small tile, a large phone a large tile,
 * and the track has the same size in mm on all devices.
 */
import { DEFAULT_MM_PER_PX } from '@nightlane/shared';

/** Model name of an Android device, when the browser gives it. */
let model = '';

/**
 * Read the model name of the device. Chrome gives it only after a request
 * (high entropy value). Waits at most maxMs.
 */
export async function detectModel(maxMs = 600): Promise<void> {
  const fromAgent = /Android [^;)]*; ([^;)]+?)(?: Build\/|\))/.exec(navigator.userAgent)?.[1]?.trim() ?? '';
  if (fromAgent && fromAgent !== 'K') model = fromAgent;
  const data = (navigator as { userAgentData?: { getHighEntropyValues?: (hints: string[]) => Promise<{ model?: string }> } }).userAgentData;
  if (!data?.getHighEntropyValues) return;
  try {
    const values = await Promise.race([data.getHighEntropyValues(['model']), new Promise<null>((resolve) => setTimeout(() => resolve(null), maxMs))]);
    if (values?.model) model = values.model;
  } catch {
    // The browser does not give the model.
  }
}

/** The model name that detectModel found, for the debug view. */
export function deviceModel(): string {
  return model;
}

/**
 * Android displays: model pattern, diagonal in inches, resolution (short and
 * long side). Order: the first match counts, so a longer name comes first.
 */
const ANDROID: readonly [RegExp, number, number, number][] = [
  // Samsung Galaxy S
  [/SM-G991/, 6.2, 1080, 2400], // S21
  [/SM-G996/, 6.7, 1080, 2400], // S21+
  [/SM-G998/, 6.8, 1440, 3200], // S21 Ultra
  [/SM-G990/, 6.4, 1080, 2340], // S21 FE
  [/SM-S901/, 6.1, 1080, 2340], // S22
  [/SM-S906/, 6.6, 1080, 2340], // S22+
  [/SM-S908/, 6.8, 1440, 3088], // S22 Ultra
  [/SM-S911/, 6.1, 1080, 2340], // S23
  [/SM-S916/, 6.6, 1080, 2340], // S23+
  [/SM-S918/, 6.8, 1440, 3088], // S23 Ultra
  [/SM-S711/, 6.4, 1080, 2340], // S23 FE
  [/SM-S921/, 6.2, 1080, 2340], // S24
  [/SM-S926/, 6.7, 1440, 3120], // S24+
  [/SM-S928/, 6.8, 1440, 3120], // S24 Ultra
  [/SM-S721/, 6.7, 1080, 2340], // S24 FE
  [/SM-S931/, 6.2, 1080, 2340], // S25
  [/SM-S936/, 6.7, 1440, 3120], // S25+
  [/SM-S937/, 6.7, 1440, 3120], // S25 Edge
  [/SM-S938/, 6.9, 1440, 3120], // S25 Ultra
  [/SM-S731/, 6.7, 1080, 2340], // S25 FE
  [/SM-S942/, 6.3, 1080, 2340], // S26
  [/SM-S947/, 6.7, 1440, 3120], // S26+
  [/SM-S948/, 6.9, 1440, 3120], // S26 Ultra
  // Samsung Galaxy A
  [/SM-A546/, 6.4, 1080, 2340], // A54
  [/SM-A556/, 6.6, 1080, 2340], // A55
  [/SM-A566/, 6.7, 1080, 2340], // A56
  [/SM-A346/, 6.6, 1080, 2340], // A34
  [/SM-A356/, 6.6, 1080, 2340], // A35
  [/SM-A366/, 6.7, 1080, 2340], // A36
  [/SM-A256/, 6.5, 1080, 2340], // A25
  [/SM-A266/, 6.7, 1080, 2340], // A26
  [/SM-A155|SM-A156/, 6.5, 1080, 2340], // A15
  [/SM-A165|SM-A166/, 6.7, 1080, 2340], // A16
  // Google Pixel
  [/Pixel 10 Pro XL/, 6.8, 1344, 2992],
  [/Pixel 10 Pro/, 6.3, 1280, 2856],
  [/Pixel 10/, 6.3, 1080, 2424],
  [/Pixel 9 Pro XL/, 6.8, 1344, 2992],
  [/Pixel 9 Pro Fold/, 6.3, 1080, 2424],
  [/Pixel 9 Pro/, 6.3, 1280, 2856],
  [/Pixel 9a/, 6.3, 1080, 2424],
  [/Pixel 9/, 6.3, 1080, 2424],
  [/Pixel 8 Pro/, 6.7, 1344, 2992],
  [/Pixel 8a/, 6.1, 1080, 2400],
  [/Pixel 8/, 6.2, 1080, 2400],
  [/Pixel 7 Pro/, 6.7, 1440, 3120],
  [/Pixel 7a/, 6.1, 1080, 2400],
  [/Pixel 7/, 6.3, 1080, 2400],
  [/Pixel 6 Pro/, 6.7, 1440, 3120],
  [/Pixel 6a/, 6.1, 1080, 2400],
  [/Pixel 6/, 6.4, 1080, 2400],
];

/** Size of a CSS pixel for Android phones that are not in the table, in mm (most are 0.16 to 0.18). */
const UNKNOWN_PHONE_MM_PER_PX = 0.17;

export function isIpad(): boolean {
  return /iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

/** A phone: a touch screen with a short side below 600 CSS pixels. */
export function isPhone(): boolean {
  return navigator.maxTouchPoints > 0 && Math.min(screen.width, screen.height) < 600;
}

/** Width of the short side of a display in mm, from the diagonal and the resolution. */
function shortSideMm(inches: number, short: number, long: number): number {
  return (inches * 25.4 * short) / Math.sqrt(short * short + long * long);
}

/**
 * Size of a CSS pixel from the device table, in mm.
 * - iPad: about 0.192 mm (iPad mini: 0.156 mm).
 * - iPhone: 460 ppi at 3 device pixels per CSS pixel (0.166 mm), 326 ppi at 2 (0.156 mm).
 * - Android phone in the table: width of the display divided by the width in CSS pixels.
 * - Other phones: 0.17 mm. Other devices: 0.16 mm.
 */
export function deviceMmPerPx(): number {
  const short = Math.min(screen.width, screen.height);
  if (isIpad()) return short <= 744 ? 0.156 : 0.192;
  if (/iPhone|iPod/.test(navigator.userAgent)) return window.devicePixelRatio >= 2.5 ? 0.166 : 0.156;
  const known = model ? ANDROID.find(([pattern]) => pattern.test(model)) : undefined;
  if (known && short >= 200) {
    const [, inches, shortPx, longPx] = known;
    return shortSideMm(inches, shortPx, longPx) / short;
  }
  if (isPhone()) return UNKNOWN_PHONE_MM_PER_PX;
  return DEFAULT_MM_PER_PX;
}
