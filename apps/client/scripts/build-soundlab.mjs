// Builds the sound lab as one HTML file without the game: dist-soundlab/index.html.
// The page uses the same audio code as the game (src/audio). Run: pnpm soundlab
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = resolve(root, 'dist-soundlab');
const tmp = resolve(outDir, '.tmp');

await rm(outDir, { recursive: true, force: true });
await build({
  root,
  configFile: false,
  logLevel: 'warn',
  build: {
    outDir: tmp,
    emptyOutDir: true,
    minify: false,
    lib: { entry: resolve(root, 'src/audio/lab/standalone.ts'), name: 'NightLaneSoundLab', formats: ['iife'], fileName: () => 'lab.js' },
  },
});
const js = await readFile(resolve(tmp, 'lab.js'), 'utf8');
const html = `<!DOCTYPE html>
<html lang="de">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>NightLane Klanglabor</title>
<meta name="claude:search" content="Klanglabor des Rennspiels NightLane: alle Töne zum Durchhören und Abstimmen. Ein kleines Rennen über drei virtuelle Handys spielt Antrieb, Rutschen, Abflug, Zusammenstoß, Kreuzung, Startampel, Runde und Ziel, auch so, wie es ein einzelnes Handy hört. Dazu Tasten für jeden Effekt, Varianten für Abflug und Zusammenstoß, Regler für Lautstärke und für den Klang der elf Gleiter. Dunkle Nachtstadt-Optik mit Leuchtspuren, wie ein Synthesizer für Spielsounds." />
<style>
:root { color-scheme: dark; }
html, body { margin: 0; height: 100%; background: #05080f; color: #e8eefc; }
#lab { position: relative; height: 100%; }
</style>
</head>
<body>
<div id="lab"></div>
<script>
${js.replace(/<\/script/gi, '<\\/script')}
</script>
</body>
</html>
`;
await mkdir(outDir, { recursive: true });
await writeFile(resolve(outDir, 'index.html'), html);
await rm(tmp, { recursive: true, force: true });
console.log(`Sound lab: ${resolve(outDir, 'index.html')} (${Math.round(html.length / 1024)} KB)`);
