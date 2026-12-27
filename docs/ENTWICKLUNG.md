# NightLane – Entwicklung

Alles zum Entwickeln und Testen: Stand, lokale Tests mit mehreren Geräten, Sound, Deploy, Debug-Modus und Aufbau. Was das Spiel ist, steht in der [README](../README.md). Regeln, Netzwerk und Streckengenerator beschreibt [KONZEPT.md](../KONZEPT.md).

## Stand

- **Server** (`apps/server`): Cloudflare Worker mit einem Durable Object pro Raum. Raumcode mit 4 Zeichen, Lobby, Host, Wiederverbinden über ein Token.
- **Uhrenabgleich** per Ping wie bei NTP, nur die schnellsten Antworten zählen.
- **Rollback** auf jedem Gerät: die eigene Eingabe wirkt sofort, späte fremde Eingaben rechnen die letzten Ticks neu.
- **Server ist verbindlich:** er nimmt Eingaben bis 100 ms zu spät an, schickt regelmäßig einen Hash seines Zustands und bei einer Abweichung einen Snapshot. Die Physikwerte sind Teil des Hashs.
- **Verbinden an der Kante:** Mit „Jetzt verbinden“ leuchten die Ränder. Zwei Finger tippen gleichzeitig auf die Ränder zweier Geräte, die aneinanderliegen. Daraus folgen Anordnung und Drehung, die Geräte können beliebig liegen. Die Strecke passt sich an. Ohne Verbinden liegen die Geräte in einer Linie. Zur Kontrolle zeigt jeder Rand Name und Farbe des Nachbarn, auch bei zwei Geräten an einer Kante.
- **Strecke** als Runde über alle Geräte. Zwischen zwei Displays rechnet das Spiel mit dem Gehäuserand (Handy 2,5 mm, iPad 9,5 mm, `?bezel=` ändert den Wert). Jedes Gerät zeigt nur seinen Ausschnitt, in echten mm.
- Beitreten per Raumcode, Link oder QR-Code in der Lobby.
- **Streckenelemente** (der Host schaltet sie in der Lobby): Acht mit Kreuzung oder Brücke, Steilkurve.
- **Elf Gleiter mit eigenen Eigenschaften** (Gewicht, Höchstgeschwindigkeit, Grip, Schild), bei der Wahl in der Lobby eine Kachel mit den Werten des gewählten Gleiters, alle Gleiter in Gruppen nach ihrer stärksten Eigenschaft. Wer mit leerem Schild abfliegt, fährt angeschlagen weiter, bis zwei saubere Runden ihn reparieren.
- Vollbild-Taste (Android, iPad), auf dem iPhone mit Hinweis „Zum Home-Bildschirm“.
- Countdown: Gas lässt den Motor aufheulen, der Gleiter bleibt bis zum Start stehen. Beim ersten Rennen auf einem Gerät steht dabei, wie man fährt. 3, 5 oder 8 Runden, Ergebnis mit Platz, Zeit, bester Runde und Abflügen. Von dort startet der Host direkt die Revanche oder die nächste Strecke.
- **Gesamtwertung:** Fährt man mehrere Rennen hintereinander, ohne zurück in die Lobby zu gehen, gibt es Punkte pro Platz, und im Ergebnis fahren die Gleiter nach dem Zieleinlauf weiter zum Gesamtstand.
- **Grand Prix:** vier Rennen auf vier Strecken, erst leicht, dann zweimal mittel, zum Schluss schwer. Am Ende stehen die ersten drei auf einem Siegertreppchen. Der Host startet ihn in der Lobby mit der rechten Hälfte des Startknopfs, ab zwei Spielern.
- **Pause bei Verbindungsabbruch:** Fällt ein Gerät aus (kein Netz, andere App, gesperrt), hält das Rennen für alle an. Ist es wieder da, geht es nach einem kurzen Countdown an derselben Stelle weiter, spätestens nach 30 s ohne das Gerät.
- **HUD mit Tacho:** Geschwindigkeit in km/h (Maßstab 1:450), Rutschanzeige und Schild im runden Tacho, daneben Platz, Runde und Rundenzeit. Das HUD sucht sich auf jedem Handy eine Stelle, an der keine Strecke ist.

Offene Punkte stehen in [KONZEPT.md, Abschnitt 11](../KONZEPT.md#11-stand-und-offene-punkte). Der Debug-Modus für ein einzelnes Gerät ist unter `?debug` erreichbar (siehe unten).

## Entwicklung

Voraussetzungen: Node.js 22.12 oder neuer und pnpm 10 (`corepack enable`).

```sh
pnpm install
pnpm dev        # Server (wrangler dev, Port 8787) und Client (Vite, Port 5173) zusammen
pnpm test       # Vitest für packages/shared, apps/server und apps/client
pnpm typecheck
pnpm build
```

Einzeln geht es mit `pnpm dev:server` und `pnpm dev:client`. `pnpm dev:https` startet den Client mit HTTPS (selbst signiertes Zertifikat, im Browser einmal bestätigen). Nur dann bleibt im WLAN-Test das Display an (Wake Lock), und nur dann geht das Mikrofon. Die Handys öffnen dann die `Network`-Adresse mit `https://`. Vite leitet `/api` an den Server weiter, die Handys brauchen also nur die Vite-Adresse.

### Mehrspieler lokal testen

1. `pnpm dev` starten. Vite zeigt eine `Network`-Adresse an, z. B. `http://192.168.x.y:5173/`.
2. Auf dem ersten Gerät die Adresse öffnen, Namen eingeben, „Neuen Raum erstellen“. Den Namen kann man auch später in der Lobby ändern (auf das Schild mit dem Namen und dem Stift tippen).
3. Auf den anderen Geräten dieselbe Adresse öffnen und mit dem Raumcode beitreten, oder in der Lobby „Einladen“ antippen und den QR-Code scannen. Link und QR-Code führen direkt in die Lobby.
4. Geräte bündig aneinanderlegen, in beliebiger Lage. „Jetzt verbinden“ tippen, dann an jeder Kante, an der zwei Geräte aneinanderliegen, mit je einem Finger gleichzeitig auf beide leuchtenden Ränder tippen. Treffen sich die Striche am Rand nicht über die Kante, auf einem Gerät mit „−“/„+“ die Größe angleichen. Sind alle verbunden: oben auf das X tippen. Ohne Verbinden gilt eine Linie in der Reihenfolge des Beitritts (Handys hochkant). Jeder Rand zeigt den Nachbarn mit Name und Farbe.
5. Der Host wählt unter der Karte eine der Strecken, die passen, oder wischt auf der Karte durch sie (am Rechner auch mit der Maus oder den Pfeiltasten). Oben links wählt er 3, 5 oder 8 Runden, oben rechts stellt er mit dem Stift ein, ob Steilkurve, Kreuzung und Brücke vorkommen, und startet das Rennen. Wie das Spiel geht, steht auch in der Lobby hinter den drei Punkten unter „Anleitung“. Drücken heißt Gas, auch Leertaste am Rechner. Ein leuchtender Rahmen und ein Farbpunkt mit dem Namen zeigen die eigene Farbe, im Countdown steht „Du bist Blau“ o. ä.
6. Wer alle Runden fertig hat, hält direkt hinter der Ziellinie, mit Platz und Name auf der Spur. Oben links steht „Im Ziel“. Sind alle im Ziel, steht kurz „FINISH“ mit dem Namen des Siegers über der Strecke, und eine Lichtwelle in der Farbe des Siegers läuft über alle Geräte. Dann kommt das Ergebnis.
7. Im Ergebnis startet der Host mit „Revanche“ dasselbe Rennen noch einmal, mit „Nächste Strecke“ ein Rennen auf der nächsten Strecke, oder geht zurück in die Lobby. Ab dem zweiten Rennen hintereinander zeigt das Ergebnis nach ein paar Sekunden den Gesamtstand.

Ohne Handys geht es auch mit mehreren Browserfenstern am Rechner. Ein Fenster ist dann ein Gerät.

| URL-Option | Wirkung |
|---|---|
| `?room=CODE` | direkt diesem Raum beitreten |
| `?stats` | Anzeige mit FPS, Uhren-Offset, Ping, Rollbacks pro Sekunde, Hash-Prüfungen und Snapshots |
| `?lag=80` | künstliche Latenz von 80 ms (Hin und Rück zusammen) mit Schwankung, um Rollback und Uhrenabgleich zu testen |
| `?mmpx=0.15` | Größe eines CSS-Pixels in mm, wenn das Handy vom Standard 0,16 abweicht |
| `?soundlab` | Klanglabor: alle Töne zum Durchhören und Abstimmen (siehe unten) |

Strecke: Serpentinen mit 2, 4, 6 … Reihen, Umrisse der Anordnung und freie Kurse mit Dellen, Schikanen, Diagonalen und Achten (KONZEPT.md 7.7). Die Straße ist 20 mm (2 Spieler) bis 36 mm (6 Spieler) breit. Zwei Kreuzungen pro Runde machen alle Spuren gleich lang (KONZEPT.md 4.4), darum starten alle auf einer Linie. Wer genau gleichzeitig mit einem anderen Auto in einer Kreuzung ist, kracht mit ihm zusammen. Jedes Auto bleibt auf seiner Spur, die als Linie in seiner Farbe zu sehen ist. Start und Ziel liegen immer ganz auf einem Gerät.

Bekannte Grenzen: Handys nur hochkant (siehe KONZEPT.md 6.2). Die Drehung des Browsers bei flach liegenden Handys wird ausgeglichen, ist aber noch nicht auf echten Geräten geprüft.

### Sound

Alle Töne entstehen live mit der Web Audio API, ohne Audiodateien (KONZEPT.md 8.6). Jeder Gleiter klingt auf dem Handy, auf dem er gerade fährt, und sein Ton wandert mit ihm zum nächsten Handy. Jeder Gleiter hat einen eigenen Antrieb (bei der Wahl in der Lobby kurz zum Anhören), dazu kommen Rutschen, Abflug, Zusammenstoß, Kreuzung, Startampel, Runde, Ziel und Klicks in den Menüs. Wer im Countdown Gas gibt, lässt seinen Gleiter an der Startampel aufheulen. Der Ton startet beim ersten Tippen. Das Lautsprecher-Symbol (Startseite und Ergebnis oben rechts, Lobby im Menü hinter den drei Punkten) schaltet ihn aus, im Debug-Panel gibt es dazu die Lautstärke.

**Lautstärke angleichen** (Lobby, im Menü hinter den drei Punkten): Ein Gerät hält man etwa 40 cm über die Mitte und tippt auf „Messen“. Die anderen Geräte spielen nacheinander einen kurzen Testton, das Mikrofon misst sie, und jedes Gerät zeigt „lauter“, „leiser“ oder „passt“. Das messende Gerät selbst misst danach ein zweites Gerät mit „Mit diesem Gerät ergänzen“. Das Mikrofon braucht HTTPS (`pnpm dev:https`). Details in KONZEPT.md, Abschnitt 8.10.

`?soundlab` öffnet das Klanglabor: ein kleines Rennen über drei virtuelle Handys (Bot oder selbst fahren), eine Taste für jeden Effekt, Regler für Lautstärke und für die Stimme der elf Gleiter. `pnpm --filter @nightlane/client soundlab` baut das Klanglabor als eine HTML-Datei ohne Spiel (`apps/client/dist-soundlab/index.html`).

Der Code liegt in `apps/client/src/audio`. `raceSound.ts` entscheidet ohne Web Audio, wann was klingt, und hat Tests (`pnpm test`).

### Deploy

NightLane läuft als Docker-Container auf einem eigenen Server. Zum Entwickeln und Testen am eigenen Rechner braucht es kein Docker, dafür reicht `pnpm dev`.

**Was ein Merge auf `main` auslöst:** GitHub baut das Image `ghcr.io/vashtaneradan/nightlane:latest` (`.github/workflows/docker.yml`). Der Build führt auch `pnpm typecheck` und `pnpm test` aus. Schlägt etwas fehl, erscheint kein neues Image.

Unser Server wartet nicht auf dieses Image. Er holt sich jeden neuen Stand von `main` selbst, und wenig später ist er live. **Ein Merge auf `main` ist also ein Deploy**, und ein laufendes Rennen bricht dabei ab. Vor einem Spieleabend nichts mehr mergen.

**Auf einem weiteren Server** startet man das Image von Hand (mit `docker-compose.yml` aus dem Repo):

```sh
docker compose pull && docker compose up -d    # neueste Version holen und starten
```

`PORT=9000` davor ändert den Port (Standard 8080), `PUBLIC_URL=https://…` setzt die öffentliche Adresse dieses Servers für die Link-Vorschau (siehe unten). Ohne Compose geht es so:

```sh
docker run -d -p 8080:8080 -v nightlane:/data ghcr.io/vashtaneradan/nightlane:latest
```

- Im Container liefert nginx den Client aus und leitet `/api` an den Worker weiter. Der Worker läuft in `workerd` (über `wrangler dev`).
- Beim Start schreibt der Container `PUBLIC_URL` in die Link-Vorschau, mit `docker run` über `-e PUBLIC_URL=https://…`. Ein Fehler dabei stoppt den Start nicht.
- Die Räume liegen in `/data` und bleiben bei einem Neustart erhalten. Ein laufendes Rennen geht dabei verloren.
- Für Handys braucht es davor einen Reverse Proxy mit HTTPS, der WebSockets weiterleitet. Ohne HTTPS bleibt das Display nicht an, und das Angleichen der Lautstärke geht nicht.
- Eine ältere Version startet man mit dem Hash ihres Commits statt `latest`, z. B. `ghcr.io/vashtaneradan/nightlane:<commit>`.

**Das Image selbst bauen** (nur nötig, wenn man am Container etwas ändert, braucht Docker): `docker compose up -d --build` startet das Spiel aus dem eigenen Code auf `http://localhost:8080`.

**Cloudflare** geht weiterhin: `pnpm --filter @nightlane/server deploy` baut den Client und lädt Worker und Client hoch. Dafür braucht es ein Cloudflare-Konto (`npx wrangler login`). Der Worker liefert auch die Seiten des Clients aus.

**Link-Vorschau und `PUBLIC_URL`:** Wer einen Link zum Spiel teilt, sieht in WhatsApp, iMessage, Signal und Co. das Bild `apps/client/public/og-image.jpg` mit Titel und Text aus `apps/client/index.html` (KONZEPT.md 8.5). Die meisten Dienste laden das Bild nur über eine absolute Adresse. In `index.html` steht deshalb die Adresse unseres Servers (`https://nightlane.kanti.dev/og-image.jpg`). Ein anderer Server muss dafür nichts tun, das Bild kommt dann von unserem Server. Soll es vom eigenen Server kommen, setzt `PUBLIC_URL` dessen öffentliche Adresse. Das Skript `apps/client/scripts/link-preview.mjs` schreibt sie in `dist/index.html`: beim Build (`PUBLIC_URL=https://nightlane.example pnpm --filter @nightlane/server deploy` für Cloudflare) und bei jedem Start des Containers. Von Hand geht es mit `PUBLIC_URL=… node apps/client/scripts/link-preview.mjs apps/client/dist/index.html`. Zieht unser Server auf eine andere Adresse um, muss sie in `apps/client/index.html` geändert werden. Messenger merken sich eine Vorschau eine Zeit lang, eine Änderung zeigt sich also nicht sofort. Das Bild ist aus dem Logo erzeugt. Wenn sich das Logo ändert, muss es neu erzeugt werden.

## Debug-Modus (ein Gerät, ohne Server)

`?debug` öffnet den Debug-Modus mit einem Auto, `?debug=6` mit sechs Autos auf sechs Spuren. Dafür reicht `pnpm dev:client`.

`?debug&devices=6` zeigt die Mehrspieler-Linie aus 6 virtuellen Handys in einem Fenster, mit der Strecke, die der Server dafür baut. Weitere Optionen: `&px=820x1180&mm=0.192` (andere Geräte, hier ein iPad), `&variant=2` oder Taste V (nächste Strecke), `&template=two` (zwei Linien, mit dem Generator für freie Anordnungen). Mit B fahren Bots.

`?gleiter=7,8,9` gibt Auto 1, 2, 3 … andere Gleiter, mit ihrer Nummer aus dem Konzept (Abschnitt 8.8). Ohne die Option fährt jedes Auto den Gleiter mit seiner Farbnummer. Beispiel: `?debug=6&gleiter=7,8,9,10,11,1`. Im Debug-Panel lassen sich die Eigenschaften jedes Gleiters einstellen (KONZEPT.md 8.9), „Werte kopieren“ gibt sie mit den Physikwerten als JSON aus.

`?scale=mm` zeigt die Strecke in echter Größe (0,16 mm pro CSS-Pixel, wie später im Spiel), und die Kamera folgt Auto 1. Das hilft beim Abstimmen auf dem Handy. Beide Optionen lassen sich verbinden: `?debug&scale=mm`.

| Taste | Wirkung |
|---|---|
| 1–6 | Gas für Auto 1–6 |
| B | Bots fahren alle Autos außer Auto 1 |
| V | nächste Strecke (nur mit `devices`) |
| P | Pause |
| N | ein Tick weiter (in der Pause) |
| Z | Zeitlupe (¼) |
| R | Neustart |
| H | Debug-Panel ein/aus |

Im Debug-Panel lassen sich alle Werte der Physik mit Reglern ändern. Die Werte bleiben im Browser gespeichert. Mit „Werte kopieren“ kommen sie als JSON in die Zwischenablage. Gute Werte trägt man in `DEFAULT_PARAMS` in [`packages/shared/src/sim/params.ts`](../packages/shared/src/sim/params.ts) ein.

## Aufbau

```
packages/shared   Simulation (deterministisch, ohne Math.sin/cos), Strecke, Spuren,
                  Geräteanordnung, Protokoll, Uhrenabgleich, Rollback, Server-Simulation
apps/server       Cloudflare Worker + Durable Object pro Raum
apps/client       Vite + Vue 3 (Start, Lobby, HUD, Debug-Panel) + PixiJS (Rennen)
```

Der ganze Code in `packages/shared/src` außer `track/geometry.ts` nutzt nur `+ - * /` und `Math.sqrt`, keine Uhr und keinen Zufall. Ein Test prüft das. `geometry.ts` berechnet Positionen für die Anzeige und darf Trigonometrie nutzen.
