# NightLane – race across screens

Ein Slotbahn-Rennspiel für 2 bis 6 Handys. Die Handys liegen nebeneinander, und die Strecke läuft über alle Bildschirme. Wer drückt, gibt Gas. Wer in der Kurve zu schnell ist, fliegt raus.

Web-App (PWA), keine Installation nötig. Details stehen in [KONZEPT.md](KONZEPT.md).

## Stand: Prototyp M0

M0 prüft das Fahrgefühl auf einem einzigen Gerät, noch ohne Server:

- eindimensionale Fahrphysik mit Gas an/aus, Rutschanzeige und Abflug (`packages/shared`)
- eine feste Teststrecke mit Haarnadel, Schikane und enger Kehre
- Darstellung als Nachtstadt mit Lichtspuren (`apps/client`, Vue 3 und PixiJS)
- Debug-Modus mit Tasten und Reglern zum Abstimmen der Physik

## Entwicklung

Voraussetzungen: Node.js 22.12 oder neuer und pnpm 10 (`corepack enable`).

```sh
pnpm install
pnpm dev        # Vite-Devserver, auch im WLAN erreichbar
pnpm test       # Vitest für packages/shared
pnpm typecheck
pnpm build
```

Danach `http://localhost:5173/` öffnen. Vom Handy aus geht es über die Netzwerk-Adresse, die Vite anzeigt.

### Steuerung

| Eingabe | Wirkung |
|---|---|
| Bildschirm drücken, Leertaste oder Pfeil hoch | Gas für Auto 1 |
| loslassen | Motorbremse |

### Debug-Modus

`?debug` öffnet den Debug-Modus mit einem Auto, `?debug=6` mit sechs Autos auf sechs Spuren.

`?scale=mm` zeigt die Strecke in echter Größe (0,16 mm pro CSS-Pixel, wie später im Spiel), und die Kamera folgt Auto 1. Das hilft beim Abstimmen auf dem Handy. Beide Optionen lassen sich verbinden: `?debug&scale=mm`.

| Taste | Wirkung |
|---|---|
| 1–6 | Gas für Auto 1–6 |
| B | Bots fahren alle Autos außer Auto 1 |
| P | Pause |
| N | ein Tick weiter (in der Pause) |
| Z | Zeitlupe (¼) |
| R | Neustart |
| H | Debug-Panel ein/aus |

Im Debug-Panel lassen sich alle Werte der Physik mit Reglern ändern. Die Werte bleiben im Browser gespeichert. Mit „Werte kopieren“ kommen sie als JSON in die Zwischenablage. Gute Werte trägt man in `DEFAULT_PARAMS` in [`packages/shared/src/sim/params.ts`](packages/shared/src/sim/params.ts) ein.

## Aufbau

```
packages/shared   Simulation (deterministisch, ohne Math.sin/cos), Strecke, Spuren
apps/client       Vite + Vue 3 (HUD, Debug-Panel) + PixiJS (Rennen)
```

Die Simulation in `packages/shared/src/sim` und die Streckendaten in `packages/shared/src/track` (außer `geometry.ts`) nutzen nur `+ - * /` und `Math.sqrt`. Ein Test prüft das. `geometry.ts` berechnet Positionen für die Anzeige und darf Trigonometrie nutzen.
