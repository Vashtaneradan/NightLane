# NightLane – Konzept

> Name: **NightLane – race across screens**
> Stand: 22.12.2026 (überarbeitet: elf Gleiter als Fahrzeuge mit eigenen Eigenschaften (zweite Version der Werte), Fahrhilfe, Spurausgleich der Haftung, Vorlagen statt Wischen als Hauptweg, Abstand zwischen den Geräten (Gehäuserand), Streckenelemente wie Kreuzung, Optik „Miniaturstadt bei Nacht“, Verbinden der Geräte per Tipp an der Kante statt Vorlagen, Lautstärke der Geräte per Mikrofon angleichen)

NightLane ist eine digitale Slotbahn für 2 bis 6 Personen. Mehrere Handys liegen nebeneinander auf dem Tisch, und die Rennstrecke läuft über alle Bildschirme hinweg. Wer auf sein Display drückt, gibt Gas. Wer in der Kurve zu schnell ist, fliegt raus.

Die Idee ist von Googles Experiment „Racer“ inspiriert. NightLane ist aber ein eigenes Spiel mit eigenem Namen, eigener Optik, eigenem Sound und eigener Technik. Es werden keine Grafiken, Texte, Sounds oder Code aus Racer übernommen.

---

## Inhalt

1. [Ziele](#1-ziele)
2. [Technik](#2-technik)
3. [Netzwerk und Synchronisation](#3-netzwerk-und-synchronisation)
4. [Spielmechanik](#4-spielmechanik)
5. [Ablauf einer Runde](#5-ablauf-einer-runde)
6. [Geräte anordnen: Verbinden an der Kante](#6-geräte-anordnen-verbinden-an-der-kante)
7. [Streckengenerator](#7-streckengenerator)
8. [Optik und Sound](#8-optik-und-sound)
9. [Besonderheiten bei iOS und Android](#9-besonderheiten-bei-ios-und-android)
10. [Entwicklung und Debugging](#10-entwicklung-und-debugging)
11. [Stand und offene Punkte](#11-stand-und-offene-punkte)
12. [Risiken](#12-risiken)
13. [Nächste Schritte](#13-nächste-schritte)

---

## 1. Ziele

- **Bis zu 6 Spieler**, jedes Handy ist gleichzeitig Bildschirm und Gaspedal.
- **Android und iOS** gemischt, ohne App Store und ohne Installation.
- **Beitreten per Link oder QR-Code.**
- **Einfache Steuerung:** Das ganze Display ist das Gaspedal. Drücken heißt Gas, loslassen heißt rollen bzw. bremsen.
- **Echtes Slotbahn-Gefühl:** Die Kunst ist, vor der Kurve vom Gas zu gehen.
- **Eigene Identität:** eigener Name, eigenes Aussehen, keine Kopie von Racer.

---

## 2. Technik

### 2.1 Web-App (PWA) statt nativer App

| Option | Bewertung |
|---|---|
| Native App (iOS + Android) | iOS-Apps ohne Store zu verteilen ist sehr umständlich (TestFlight, Ad-hoc, Enterprise). Zwei Codebasen oder ein Cross-Platform-Framework nötig. |
| **Web-App / PWA** | **Gewählt.** Läuft in jedem modernen Browser, Beitritt per Link oder QR-Code, nichts installieren. Optional „Zum Home-Bildschirm“ für Vollbild. |

### 2.2 Monorepo

TypeScript-Monorepo mit **pnpm Workspaces**:

```
nightlane/
├─ packages/
│  └─ shared/        Simulation, Streckengenerator, Protokoll (Nachrichtentypen)
├─ apps/
│  ├─ client/        Vite + Vue 3 (Lobby, Menüs) + PixiJS (Rennen)
│  └─ server/        Cloudflare Workers + Durable Objects
├─ pnpm-workspace.yaml
└─ package.json
```

- **packages/shared** enthält alles, was Server und Client identisch rechnen müssen: Fahrphysik, Abflug-Logik, Streckengenerator, Krümmungstabellen-Format, Nachrichtentypen.
- **apps/client:** Vue 3 für Lobby, Raum-Code, Namens- und Farbwahl, Ergebnisse. PixiJS (WebGL) für das eigentliche Rennen mit 60 fps.
- **apps/server:** Cloudflare Worker als Einstieg (HTTP, WebSocket-Upgrade). **Ein Durable Object pro Raum** hält den Zustand des Raums, die Verbindungen und die verbindliche Simulation. Beides läuft auch ohne Cloudflare in einem Docker-Container (2.4).

### 2.3 Warum Cloudflare Workers mit Durable Objects

- HTTPS ist automatisch dabei. Das ist Pflicht für PWA, Wake Lock und Service Worker.
- Für private Runden im kostenlosen Kontingent.
- Ein Durable Object ist genau „ein Raum“: ein Ort, an dem alle WebSockets eines Spiels zusammenlaufen.
- Derselbe TypeScript-Code (packages/shared) läuft auf Server und Client.
- WebSocket Hibernation spart Kosten, wenn ein Raum in der Lobby wartet.

### 2.4 Betrieb auf einem eigenen Server mit Docker

NightLane läuft auf einem eigenen Server, nicht bei Cloudflare (Entscheidung vom Dezember 2026). Er holt sich jeden neuen Stand von `main` selbst. Der Code des Servers bleibt dafür gleich: `workerd`, die offene Laufzeit von Cloudflare Workers, führt Worker und Durable Objects auch außerhalb von Cloudflare aus.

- **Ein Container** enthält das ganze Spiel. nginx liefert den Client aus und leitet `/api` mit den WebSockets an den Worker weiter.
- **Image:** Jeder Merge auf `main` baut das Image und legt es auf ghcr.io ab. Der Build führt Typecheck und Tests aus. Schlägt etwas fehl, gibt es kein neues Image.
- **HTTPS** kommt nicht aus dem Container, sondern von einem Reverse Proxy davor. Ohne HTTPS gehen Wake Lock und Mikrofon nicht.
- **Adresse:** Das Spiel läuft öffentlich auf https://nightlane.kanti.dev. Die Link-Vorschau nimmt ihr Bild von dort (8.5). Ein anderer Server setzt seine Adresse mit `PUBLIC_URL`.
- **Räume** liegen in einem Volume und überstehen einen Neustart. Ein laufendes Rennen liegt nur im Arbeitsspeicher und geht bei jeder neuen Version verloren (3.7).
- Der Deploy zu Cloudflare bleibt möglich.

Befehle stehen in [docs/ENTWICKLUNG.md](docs/ENTWICKLUNG.md#deploy).

---

## 3. Netzwerk und Synchronisation

### 3.1 Grundprinzip

- Verbindung über **WebSocket** zum Durable Object des Raums.
- **Server und alle Clients rechnen dieselbe deterministische Simulation** mit festem Takt (Vorschlag: 120 Ticks/s, Darstellung mit 60 fps und Interpolation).
- **Clients schicken nur Eingaben:** `Gas an` / `Gas aus` mit Zeitstempel (in Server-Zeit bzw. als Tick-Nummer).
- Der Server verteilt die Eingaben an alle. Jeder Client hat damit alle Eingaben und rechnet alle Autos selbst.

```
  Handy A            Server (Durable Object)          Handy B
     |   Gas an @t=1234   |                               |
     |------------------->|   Gas an (A) @t=1234          |
     |                    |------------------------------>|
     |                    |   Bestätigung + Snapshot      |
     |<-------------------|------------------------------>|
```

### 3.2 Uhrenabgleich

- Ping-Messung wie bei NTP: Der Client schickt `t0`, der Server antwortet mit seiner Zeit `ts`, der Client empfängt bei `t1`.
- Offset = `ts - (t0 + t1) / 2`, Laufzeit = `t1 - t0`.
- Viele Messungen, davon nur die mit der **kürzesten Laufzeit** verwenden (die sind am genauesten). Danach in regelmäßigen Abständen nachmessen, um Drift auszugleichen.
- Messungen, die viel länger dauern als die kürzeste, zählen gar nicht (beim Laden der Seite wartet eine Antwort schnell mal eine Sekunde). Sobald das Rennen geladen ist, misst das Gerät noch einmal nach. Springt die Uhr, weil sie auf einem gesperrten Handy stehen blieb, fallen alle alten Messungen weg.
- Ziel: **unter 10 ms Abweichung**. Bei Höchstgeschwindigkeit (ca. 340 mm/s) fährt ein Auto in 10 ms etwa 3,4 mm weit. Bei 0,16 mm pro CSS-Pixel sind das rund 20 px. So weit springt ein Auto höchstens, wenn es von einem Display auf das nächste wechselt.

### 3.3 Rollback

- Jedes Gerät wendet die **eigene Eingabe sofort** an. Das eigene Auto reagiert ohne Verzögerung.
- Kommt eine fremde Eingabe verspätet an (Zeitstempel liegt in der Vergangenheit), springt das Gerät zum letzten gespeicherten Zustand vor diesem Zeitpunkt zurück und **rechnet die letzten Schritte neu**.
- Dafür hält jedes Gerät einen Ringpuffer mit Zuständen der letzten ca. 250 ms. Der Zustand ist klein (pro Auto: Position, Geschwindigkeit, Rutschanzeige, Status), daher ist das günstig.
- Sichtbare Sprünge bei fremden Autos werden über wenige Frames weich ausgeglichen.

### 3.4 Server ist verbindlich

- Der Server entscheidet endgültig über Positionen, Abflüge, Rundenzeiten und Platzierung.
- Er nimmt verspätete Eingaben **bis etwa 100 ms** an. Ältere Eingaben werden auf den frühesten noch erlaubten Zeitpunkt verschoben.
- Der Server schickt regelmäßig einen **Prüfwert (Hash) des Zustands**. Weicht ein Client ab, bekommt er einen vollständigen Snapshot.
- Die **Physikwerte** kommen mit der Strecke vom Server und sind Teil des Hashs. Ein Gerät mit anderen Werten (z. B. aus dem Debug-Panel) fällt so sofort auf.
- **Umsetzung in M1:** Der Server hält einen endgültigen Zustand, der 12 Ticks (100 ms) hinter der aktuellen Zeit liegt. Jede Eingabe, die rechtzeitig ankommt, liegt damit noch vor ihm, und der Server braucht selbst keinen Rollback. Eine spätere Eingabe verschiebt er auf den frühesten offenen Tick und schickt sie mit diesem Tick an alle, auch an das eigene Gerät. Eine Ordnungsnummer vom Server legt fest, in welcher Reihenfolge zwei Eingaben im selben Tick gelten.
- Ein Gerät vergleicht den Hash erst, wenn der Server alle eigenen Eingaben bis zu diesem Tick bestätigt hat. Vorher kann sich die eigene Eingabe noch verschieben.

### 3.5 Determinismus

- In der Simulation **keine Math.sin/cos/atan2** usw. Diese Funktionen können je nach Browser und Engine minimal unterschiedliche Ergebnisse liefern.
- Erlaubt sind nur `+ - * /` und `Math.sqrt` (diese sind nach IEEE 754 exakt festgelegt) in fester Reihenfolge, alternativ Festkomma-Arithmetik.
- **Die Krümmungstabellen erzeugt der Server** und schickt sie an alle. Damit rechnen alle mit denselben Zahlen.
- Trigonometrie darf nur in der Darstellung vorkommen (Position auf dem Bildschirm, Drehung des Sprites). Dort schaden kleine Abweichungen nicht.

### 3.6 Nachrichten (Entwurf)

| Richtung | Nachricht | Inhalt |
|---|---|---|
| C → S | `join` | Name, Reconnect-Token, zuletzt gewählter Gleiter, ob das Gerät noch kein Rennen zu Ende gefahren ist |
| C → S | `vehicle` | neuer Gleiter in der Lobby (0–10) |
| C → S | `ping` | Client-Zeit |
| C → S | `input` | Gas an/aus, Tick, laufende Nummer des Geräts |
| C → S | `tile` | gewählte Kachel, Lage (0°/90°/180°/270°), Maßstab in mm/px, Bildschirmgröße |
| C → S | `name` | neuer Name in der Lobby |
| C → S | `connect` | Verbinden-Modus an oder aus, auf Wunsch alle Verbindungen löschen (6.5) |
| C → S | `edgeTap` | Tipp auf einen Bildschirmrand im Verbinden-Modus: Kante, Position in px, Server-Zeit (6.5) |
| C → S | `track` / `elements` / `laps` | Host wählt die nächste, die vorige oder eine bestimmte Strecke, die Streckenelemente und die Zahl der Runden |
| C → S | `start` / `lobby` | Host startet ein Einzelrennen oder einen Grand Prix (auch direkt aus dem Ergebnis) bzw. geht nach dem Ergebnis zurück zur Lobby |
| C → S | `away` | Handy zeigt eine andere App oder ist gesperrt, bzw. ist wieder da (3.7) |
| C → S | `goOn` | Host beendet die Pause ohne die fehlenden Geräte (3.7) |
| C → S | `resync` | Gerät bittet nach einer Hash-Abweichung um einen Snapshot |
| S → C | `welcome` | eigene Spieler-ID, Reconnect-Token |
| S → C | `pong` | Client-Zeit, Server-Zeit |
| S → C | `lobby` | Spieler, Farben, Geräte, Anordnung (Linie oder frei), Verbinden-Modus, Verbindungen, Streckenelemente, Zahl der Runden, Kachelbelegung, Host, ob die Strecke passt, ein kleines Bild und die Schwierigkeit jeder passenden Strecke, die Strecken des Grand Prix |
| S → C | `race` | Strecke, Physikwerte, Gerätelayout, Startzeit in Server-Zeit, Runden, im Grand Prix die Nummer des Rennens |
| S → C | `input` | Eingabe eines Spielers mit endgültigem Tick und Ordnungsnummer |
| S → C | `hash` | Tick und Hash des endgültigen Zustands |
| S → C | `state` | Snapshot und offene Eingaben |
| S → C | `pause` / `resume` | bei Verbindungsabbruch (3.7): Tick, an dem das Rennen hält, fehlende Spieler und Ende der Wartezeit bzw. die neue Startzeit |
| S → C | `result` | Platzierung, Gesamtzeit, beste Runde, Abflüge, Ende des Rennens in Server-Zeit (für die Lichtwelle, 8.3), Strecken und Gesamtwertung der Rennen hintereinander (4.5) |

### 3.7 Pause bei Verbindungsabbruch

Jeder Bildschirm zeigt einen Teil der Strecke. Fehlt ein Gerät, fahren auch die anderen dort blind. Darum hält das Rennen **für alle** an, auch wenn der Gleiter des fehlenden Geräts schon im Ziel ist.

- **Wann ein Gerät fehlt:** Die Verbindung ist zu, das Handy zeigt eine andere App oder ist gesperrt (`away`), oder der Server hört 3,5 s nichts von ihm. Ein Handy ohne Netz merkt das oft lange nicht, darum zählt auch die Stille. Jedes Gerät meldet sich jede Sekunde. Ein verdeckter Tab am Rechner zählt nicht als fehlend, damit man mit mehreren Tabs testen kann.
- **Anhalten:** Der Server legt den Tick fest, an dem das Rennen hält: 300 ms nach dem Moment, in dem er die Lücke bemerkt. So ist die Nachricht vorher auf allen Geräten, und alle halten auf demselben Tick. Kommt sie doch später an, geht das Gerät auf diesen Tick zurück. Im Countdown steht das Rennen schon, er läuft nach der Pause neu.
- **Eingaben in der Pause** zählen wie im Countdown: alle auf dem Tick, an dem das Rennen steht. Wer beim Weiterfahren drückt, hat Gas.
- **Weiter:** Sind alle wieder da, kommt derselbe Countdown wie am Start (3, 2, 1), dann läuft das Rennen ab genau diesem Tick weiter. Dafür verschiebt der Server die Startzeit. Rundenzeiten und die Zeit nach dem ersten Zieleinlauf (20 s, bei 8 Runden 32 s) zählen die Pause nicht mit.
- **Grenze:** Nach 30 s geht es ohne das fehlende Gerät weiter, sein Gleiter rollt aus. Der Host kann das nach 3 s auch selbst auslösen („Ohne Bea weiter“). Fehlt der Host, kann es jeder. Kommt das Gerät später zurück, ist es wieder dabei. Fehlen nach 30 s alle, endet das Rennen.
- **Der Host bleibt Host**, wenn er in der Pause zurückkommt.
- **Anzeige:** „Pause“ groß in der Mitte, darunter „Warte auf Bea · 24 s“. Das HUD ist so lange weg, die Gleiter sind still. Auf dem Gerät ohne Verbindung steht das Rennen auch, unten steht „Verbindung weg, versuche es wieder …“.
- Ein laufendes Rennen liegt nur im Arbeitsspeicher des Servers. Startet der Server neu, sind alle wieder in der Lobby.

---

## 4. Spielmechanik

### 4.1 Fahrphysik

Eindimensional wie bei einer echten Slotbahn. Das Auto hängt in seiner Spur und hat nur zwei Größen:

- `s` = Position entlang der Spur (in mm)
- `v` = Geschwindigkeit (in mm/s)

Motormodell mit Gas an/aus (Startwerte, werden in M0 abgestimmt):

```
Gas an:   a = F_motor * (1 - v / v_max) - c_roll * v
Gas aus:  a = -c_brems * v - c_roll * v
```

So beschleunigt das Auto anfangs stark und nähert sich dann der Höchstgeschwindigkeit an. Beim Loslassen bremst es spürbar, wie ein Slotcar mit Motorbremse.

### 4.2 Abflug

- Seitenbeschleunigung: **a_quer = v² · κ** (κ = Krümmung der Spur an der aktuellen Stelle, 1/Radius).
- Liegt `a_quer` über der Haftgrenze, **füllt sich eine Rutschanzeige**. Je stärker die Überschreitung, desto schneller füllt sie sich. Darunter leert sie sich wieder.
- Rückmeldung beim Rutschen: Das Auto **wackelt**, die **Reifen quietschen**, auf Android vibriert das Handy kurz.
- Ist die Anzeige voll, **fliegt das Auto tangential raus**. Die Flugbahn läuft auch über andere Bildschirme, es ist also für alle sichtbar.
- Nach **etwa 1,5 s** steht das Auto wieder **an der Stelle des Abflugs** in seiner Spur, mit Geschwindigkeit 0.
- **Fahrhilfe (adaptive Haftung):** Die Haftgrenze beginnt für alle bei **1300 mm/s²**. Jeder Abflug hebt die Haftgrenze dieses Spielers um 25 mm/s², höchstens bis **1400 mm/s²**. Jede Runde ohne Abflug senkt sie wieder um 25 mm/s², bis zurück auf 1300 mm/s². Wer oft rausfliegt, hängt also etwas fester in der Spur. Wer wieder sauber fährt, verliert die Hilfe nach und nach. Die Hilfe ist Teil der Simulation und darum auf allen Geräten gleich. Im Debug-Panel sind Höchstwert, Schritt pro Abflug und Schritt pro Runde einstellbar. Höchstwert 0 schaltet die Hilfe ab.

```
              Kurve
          .-~~~~~~-.
        /            \  ← hier zu schnell
       |              \ * ~ ~ ~ ~ ~ ~ ~>  Auto fliegt tangential raus
       |              |                    (auch über andere Displays)
        \            /
          `-.____.-´
```

### 4.3 Spuren

- **So viele Spuren wie Spieler** (2–6).
- **Streckenbreite nach Spielerzahl:** 12 mm + 4 mm pro Spieler, also 20 mm bei 2 Spielern (10 mm pro Spur) bis 36 mm bei 6 Spielern (6 mm pro Spur). Seit dem Test in M1: Mit fester Breite von 36 mm wirkte die Strecke bei 2 Geräten riesig, und bei 3 Spielern passte auf ein S22 keine Runde mehr. Die schmalere Straße lässt mehr Strecke auf dieselben Geräte.
- Damit die Strecke auf jedem Handy gleich breit aussieht, wird in mm gerechnet und erst bei der Darstellung pro Gerät in Pixel umgerechnet.
- Fahrzeuge auf verschiedenen Spuren **stoßen nicht zusammen**, außer an Kreuzungen und beim Spurtausch (siehe 7.5).
- **Jedes Auto bleibt auf seiner Spur**, eine Runde lang und das ganze Rennen. Jede Spur ist als dünne Linie in der Farbe ihres Autos zu sehen.

### 4.4 Innen- und Außenspur, versetzter Start

- Die Spur mit seitlichem Abstand `d` von der Mittellinie hat die Krümmung **κ_d = κ / (1 − d·κ)**. Innen ist die Kurve also enger und ohne Ausgleich kritischer.
- **Spurausgleich der Haftung:** Ohne Ausgleich fliegt man innen deutlich früher raus als außen. Im Prototyp M0 war der Unterschied zu groß. Darum wächst die Haftgrenze einer Spur mit ihrer Krümmung: **Haftgrenze_d = Haftgrenze · κ_d / κ = Haftgrenze / (1 − d·κ)**. Damit ist `v² · κ_d / Haftgrenze_d` auf allen Spuren gleich, und alle Spuren haben dieselbe Kurvengeschwindigkeit. Weil das Auto innen kürzer in der Kurve ist, füllt sich die Rutschanzeige dort um denselben Faktor schneller. So rutscht man in derselben Kurve auf jeder Spur gleich stark. Ein Regler `laneBalance` (0 bis 1) mischt zwischen echter Physik (0) und vollem Ausgleich (1). Standard ist 1. Die Spuren bleiben verschieden lang, das gleicht der versetzte Start aus.
- Innen ist die Spur aber kürzer. Für eine geschlossene Runde ohne Selbstüberschneidung gilt: Die Gesamtdrehung ist immer 360°. Daraus folgt:

  **Längenunterschied zwischen zwei Spuren = 2π · Abstand der Spuren**

  Das gilt unabhängig von der Form der Strecke. Bei 6 mm Spurabstand sind das rund 37,7 mm pro Spur.
- **Ausnahme Acht:** Hat die Strecke eine Kreuzung (siehe 7.5), dreht sie einmal links und einmal rechts herum. Die Gesamtdrehung ist 0°, alle Spuren sind gleich lang, und der versetzte Start entfällt. Allgemein gilt: Längenunterschied = Gesamtdrehung · Spurabstand.
- **Ausgleich durch versetzten Start** wie auf einer 400-m-Bahn: Jede Spur startet um genau diese Differenz weiter vorne bzw. hinten, sodass alle Spuren gleich lang sind. **Verworfen (M1-Test):** Der Unterschied wächst mit jeder Runde. Bei 5 Runden und 6 Spuren wären das rund 94 cm zwischen innen und außen, mehr als eine ganze Runde auf kleinen Strecken.
- **Entscheidung seit M1: zwei Kreuzungen pro Runde** (Spurtausch, siehe 7.5). Die zweite liegt eine halbe Drehung (180°) nach der ersten. Eine Spur mit Abstand `d` fährt vor der ersten Kreuzung und nach der zweiten bei `d`, dazwischen bei `−d`. Zwischen den Kreuzungen dreht die Strecke um 180°, außerhalb auch um 180°: Länge = L − d·π + d·π = **L, für jede Spur in jeder Runde gleich**. Darum ist kein versetzter Start nötig, alle starten auf einer Linie.
  - **Jedes Auto bleibt immer auf seiner eigenen Spur.** Eine Spur ist ein fester Weg, der die anderen Spuren nur in den zwei Kreuzungen schneidet. An der Ziellinie ist jedes Auto wieder auf seiner Startseite.
  - Erster Versuch in M1 war ein einziger Spurtausch pro Runde, bei dem das Auto in jeder Runde auf die Spiegelspur wechselte. Das war falsch: Zwei Autos fuhren so zeitweise auf derselben sichtbaren Spur, und beim Wechsel an der Ziellinie zuckte das Auto für ein Bild auf die andere Straßenseite („Herzschlag“). Zwei Kreuzungen lösen beides.
  - Warum nicht die Acht? Sie gleicht auch exakt aus, braucht aber eine Kreuzung mit 60–90° und Platz für zwei schräge Fahrbahnen. In „Eine Linie“ (Höhe oft nur 100–120 mm) passt das kaum, und die Serpentinen-Varianten gingen verloren. Zwei Kreuzungen auf Geraden passen in jede Form.
  - Die Kreuzungen liegen auf zwei Geraden mit 180° Drehung dazwischen, jeweils in deren Mitte, nie im ersten Stück nach dem Start. Eine Kreuzung ist 2,5-mal so lang wie der seitliche Weg der äußersten Spur (mindestens 24 mm), so schneiden sich die Spuren in der Mitte mit etwa 30° zu einem klaren X. Sind die Geraden zu kurz, nimmt der Generator kleinere Kurven (bis zum Mindestradius).
  - In der Kreuzung wechselt die Spur mit einer weichen S-Kurve (smoothstep) zur anderen Seite. Für die Simulation zählt pro Abschnitt der mittlere Abstand der Spur, berechnet nur mit `+ − * /`.
  - **Zusammenstoß in den Kreuzungen (seit M1-Test):** Berühren sich zwei Autos in derselben Kreuzung (Abstand entlang der Mittellinie unter 10 mm und seitlich unter 5 mm, also Autogröße 10 × 5 mm), fliegen beide raus. Die Simulation prüft das nach jedem Tick für alle Paare, nur mit `+ − * /`, erst alle Paare finden, dann alle Abflüge setzen. So ist das Ergebnis auf allen Geräten gleich. Beide Autos kommen direkt hinter der Kreuzung zurück, damit ein stehendes Auto nicht in der Kreuzung bleibt. Die Fahrhilfe wächst bei einem Zusammenstoß nicht. Fahren zwei Autos gleich schnell, treffen sie sich nicht: Die Kurven vor der Kreuzung versetzen benachbarte Spuren um mindestens rund 19 mm. Nur wer genau gleichzeitig in die Kreuzung fährt, kracht.

```
   Startbereich (Draufsicht, Fahrtrichtung →)

   Spur 6 (außen)   ===|=====================
   Spur 5           =====|===================
   Spur 4           =======|=================
   Spur 3           =========|===============
   Spur 2           ===========|=============
   Spur 1 (innen)   =============|===========
                       ^ Startlinien versetzt
```

### 4.5 Grand-Prix-Modus

Ein Grand Prix besteht aus **vier Rennen auf vier Strecken**: erst eine leichte, dann zwei mittlere, zum Schluss eine schwere (7.8). Das ist lang genug, um aufzuholen, und dauert mit 5 Runden etwa 4 bis 5 Minuten.

- **Strecken** (`grandPrixTracks`): aus den Strecken, die zur Anordnung passen, immer von leicht nach schwer. Fehlt eine Schwierigkeit, kommt die Strecke, die ihr am nächsten ist. Passen weniger als vier Strecken, ist der Grand Prix kürzer. Der nächste Grand Prix im selben Raum nimmt andere Strecken, soweit es welche gibt. Die in der Lobby gewählte Strecke bleibt, wie sie ist. Die Zahl der Runden aus der Lobby gilt für alle Rennen.
- **Start:** in der Lobby über den Knopf mit dem Pokal (8.5). Im Countdown steht über der Zahl „Rennen 2 von 4“.
- **Die Spuren rotieren zwischen den Rennen**, damit nicht immer dieselbe Person innen startet.
- **Punkte pro Rennen** (`RACE_POINTS`): 10, 7, 5, 3, 2, 1. Wer nicht ins Ziel kommt, bekommt keine. Bei gleicher Punktzahl steht vorn, wer im letzten Rennen besser war. So ist jeder Platz genau einmal vergeben.
- **Einzelrennen haben auch eine Gesamtwertung:** Solange der Host im Ergebnis „Nächste Strecke“ oder „Revanche“ wählt, zählen die Rennen zusammen. Die Reihe hat kein festes Ende, „Lobby“ beendet sie. Nach dem ersten Rennen und allein gibt es keine Gesamtwertung, weil es nichts zu vergleichen gibt.
- **Wer geht oder dazukommt:** Die Gesamtwertung zeigt nur, wer das letzte Rennen gefahren ist. Wer neu dabei ist, sammelt ab dann Punkte. Die Strecke des nächsten Rennens richtet sich nach den Geräten, die noch da sind.
- Die Reihe liegt nur im Arbeitsspeicher des Servers. Startet er neu, sind alle in der Lobby und die Punkte sind weg.

---

## 5. Ablauf einer Runde

```
 [Host erstellt Raum] -> [Spieler treten bei] -> [Handys auflegen + verbinden]
          |                                                |
          v                                                v
   Raumcode + QR-Code                         „Jetzt verbinden“: je zwei
                                              Geräte gleichzeitig an der
                                              Kante antippen
                                                           |
                                                           v
 [Ergebnis] <- [Rennen] <- [Startampel] <- [Strecke erzeugen / neu würfeln]
```

1. **Raum erstellen:** Der Host erstellt einen Raum und bekommt einen kurzen **Raumcode** und einen **QR-Code**.
2. **Beitreten:** Spieler öffnen den Link oder scannen den QR-Code und landen direkt in der Lobby (ohne Startseite, den Namen ändert man dort). Sie wählen **Name, Farbe und Fahrzeug** (siehe 8.8).
3. **Handys auflegen und verbinden:** Die Geräte liegen beliebig auf dem Tisch. Im Verbinden-Modus tippt man an jeder Kante, an der zwei Geräte aneinanderliegen, gleichzeitig auf beide Ränder (Abschnitt 6.5). Ohne Verbinden liegen die Geräte in einer Linie, in der Reihenfolge des Beitritts.
4. **Strecke erzeugen:** Der Server erzeugt die Strecke. Der Host kann sie **neu würfeln**.
5. **Startampel** läuft auf allen Geräten gleichzeitig (Startzeit in Server-Zeit). Während der Ampel darf man Gas geben: Der Gleiter bleibt stehen, aber der Motor heult auf (wie an einer Straßenampel), zu hören auf dem Handy, wo der Gleiter steht (8.6). Es gibt keine Strafe. Wer beim Start noch drückt, fährt sofort los. Damit alle sofort sehen, wo es losgeht, wird der Tisch dunkel bis auf die Startlinie, und mit jeder Zahl zieht sich ein Lichtring auf ihr zusammen (8.3). (Die frühere Fehlstart-Sperre von 1 s ist seit Dezember 2026 entfernt.) Wer auf seinem Gerät noch kein Rennen zu Ende gefahren ist, sieht unter der Zahl eine **Kurzanleitung**: „Drücken = Gas, vor der Kurve loslassen“. Damit Zeit zum Lesen bleibt, dauert der Countdown dann für alle 5 s statt 3 s. Nach dem ersten Zieleinlauf ist die Anleitung weg.
6. **Rennen über 3, 5 oder 8 Runden.** Der Host wählt die Zahl in der Lobby (8.5). Ist das Rennen für alle vorbei, steht 4 s lang „FINISH“ und der Name des Siegers auf allen Geräten, und eine Lichtwelle in der Farbe des Siegers läuft über den Tisch (8.3).
7. **Ergebnis:** als **Zieleinlauf** (Fotofinish). Jeder Spieler hat eine Bahn mit seinem Gleiter, eine karierte Ziellinie geht über alle Bahnen. Der Sieger steht mit der Nase an der Linie, die anderen so weit davor, wie sie hinter ihm waren (12 s füllen die Bahn, bei größerem Abstand wird die Bahn länger). Rechts der Linie stehen die Gesamtzeit des Siegers und der Abstand der anderen zum Sieger („+0,84“). Wer nicht im Ziel ist, hat keinen Gleiter, „nicht im Ziel“ steht in der Bahn. Unter den Bahnen stehen höchstens drei **Auszeichnungen** mit Namen und Wert: **Schnellste Runde** (grün), **Nervöser Finger** (die meisten Druckpunkte auf das Gas vor dem eigenen Ziel, ab der Startampel, „95× Gas“) und **Crasher** (die meisten Abflüge). Bei Gleichstand stehen alle Namen da, eine Auszeichnung ohne Wert über 0 fehlt. Die Druckpunkte zählt der Server (nur ein neuer Druck zählt, `presses` in der Ergebniszeile). Die eigene Bahn ist leicht in der eigenen Farbe hinterlegt. Im Hintergrund liegt dunkel (30 % Deckkraft) und leicht unscharf die Strecke dieses Geräts vom Ende des Rennens (ein Bild des Rennbildschirms beim Wechsel zum Ergebnis). Sie wird beim Wechsel dunkel, statt zu verschwinden. Zeiten ab einer Minute stehen als „1:04,37“, darunter als „15,54 s“, und brechen nie um. Lange Namen enden mit „…“. Quer stehen die Bahnen breit in der Mitte, Auszeichnungen und Knöpfe darunter.
   **Gesamtwertung** (4.5): Ab dem zweiten Rennen hintereinander und im Grand Prix stehen im Zieleinlauf neben der Zeit die Punkte des Rennens. Nach 5 s fahren die Gleiter auf ihren Bahnen weiter zum Gesamtstand: Je mehr Punkte, desto weiter vorn, die Zeilen tauschen die Plätze, die Punkte zählen hoch, und ein kleiner Pfeil zeigt, wer auf- oder abgestiegen ist. Über den Bahnen stehen die Strecken als kleine Bilder in der Farbe ihrer Schwierigkeit. Im Grand Prix fährt der Führende mit jedem Rennen ein Viertel der Bahn, bei Einzelrennen steht er immer am Ende. Nach dem letzten Rennen des Grand Prix kommt statt der Bahnen ein **Siegertreppchen** mit Konfetti, die Plätze ab 4 stehen darunter (quer daneben). Zwei Tasten oben rechts (Flagge und Pokal) wechseln zwischen Zieleinlauf und Gesamtstand, danach wechselt nichts mehr von selbst.
8. **Weiter:** Der Host hat unter dem Ergebnis drei Knöpfe in einer Zeile: **Revanche** startet sofort dasselbe Rennen noch einmal, **Nächste Strecke** startet auf der nächsten passenden Strecke, **Lobby** geht zurück. Die anderen sehen „Der Host startet das nächste Rennen.“ und daneben **Verlassen** (wie „Raum verlassen“ in der Lobby, mit Rückfrage): Das Gerät geht auf die Startseite und bleibt dort, es muss nicht auf den Host warten. Der Server zählt es danach nicht mehr mit: Revanche und nächste Strecke planen ohne dieses Gerät, und eine Pause wegen eines fehlenden Geräts gibt es dafür nicht. Verlässt der Host, wird das nächste verbundene Gerät Host. Passt mit den Geräten, die noch da sind, keine Strecke, gibt es nur „Zurück zur Lobby“. Dort steht, was fehlt. Im Grand Prix gibt es nur zwei Knöpfe: **Nächstes Rennen** mit dem Bild der Strecke (nach dem letzten Rennen **Neuer Grand Prix**) und **Lobby**. Vor dem letzten Rennen fragt Lobby nach, weil der Grand Prix damit endet.

**Bedienung im Rennen:**

- Das **ganze Display ist das Gaspedal**.
- **Der Ton kommt aus dem Handy, auf dem das Auto gerade fährt** (8.6). So wandert der Klang mit dem Auto über den Tisch.
- **Haptik nur auf Android** (Vibration API). iOS Safari bietet keine Vibration API.

---

## 6. Geräte anordnen: Verbinden an der Kante

**Stand Dezember 2026:** Die Vorlagen „Eine Linie“ und „Zwei Linien“ sind nicht mehr im Menü. Die Spieler verbinden die Geräte an ihren Kanten (6.5), die Lage der Geräte ist dabei egal. Ohne Verbindungen gilt weiter „Eine Linie“ in der Reihenfolge des Beitritts (6.1 und 6.2). Die Abschnitte 6.1 und 6.2 beschreiben die frühere Lösung mit Vorlagen.

### 6.1 Idee (bis Dezember 2026: Vorlagen)

Statt die Lage der Handys zu messen, wählt der Host eine **Vorlage**, und jede Person tippt auf ihrem Handy an, **welche Kachel** der Vorlage ihr Handy ist. Das ist schnell, braucht keine Übung und funktioniert auch mit vielen Geräten zuverlässig.

Es gab zwei Vorlagen. Jedes Gerät kann **hochkant oder quer** liegen, auch gemischt (siehe 6.3). Die Skizzen zeigen der Einfachheit halber alle hochkant.

**Vorlage „Eine Linie“** (2–6 Geräte):

```
  +----+ +----+ +----+ +----+ +----+ +----+
  | 1  | | 2  | | 3  | | 4  | | 5  | | 6  |
  |    | |    | |    | |    | |    | |    |
  |    | |    | |    | |    | |    | |    |
  +----+ +----+ +----+ +----+ +----+ +----+
```

**Vorlage „Zwei Linien“** (gut ab 4 Geräten, bei ungerader Zahl ist die untere Linie kürzer). Die erste Hälfte der Kacheln (aufgerundet) liegt oben, der Rest darunter. Beide Linien beginnen links:

```
  +----+ +----+ +----+
  | 1  | | 2  | | 3  |
  |    | |    | |    |
  +----+ +----+ +----+
  +----+ +----+ +----+
  | 4  | | 5  | | 6  |
  |    | |    | |    |
  +----+ +----+ +----+
```

### 6.2 Ablauf der Kachelwahl

1. Der Host wählt die Vorlage in der Lobby („Vorlage: Eine Linie | Zwei Linien“). Vorschlag: bis 3 Geräte „Eine Linie“, ab 4 Geräten „Zwei Linien“ (kompakter auf dem Tisch). Die anderen sehen die gewählte Vorlage. Die Kanten-Anzeige am Bildschirmrand zeigt bei „Zwei Linien“ auch die Nachbarn oben und unten.
2. Jedes Handy zeigt die Vorlage als Grafik. Freie Kacheln sind grau, belegte Kacheln haben die Farbe der Person.
3. Jede Person legt ihr Handy hin und **tippt auf die Kachel, an der es liegt**.
4. Danach wählt sie das **Format: hochkant oder quer**. Das Handy zeigt dazu einen großen Pfeil „Diese Seite zeigt nach oben“ (also zur Oberkante der Vorlage, vom Host aus gesehen). Zeigt der Pfeil falsch, tippt man darauf, und er dreht sich um 90°. So sind alle vier Lagen (0°, 90°, 180°, 270°) möglich, und es ist egal, wie herum das Handy liegt.
   **Zurückgestellt (M1-Test):** Der Pfeil hat im Test nicht zuverlässig funktioniert und kostete Platz in der Lobby. Er ist vorerst entfernt. Jedes Gerät liegt aufrecht, mit seiner Oberkante zur Oberkante der Vorlage. Der Pfeil kommt später wieder, zusammen mit einem Test auf echten Geräten (offener Punkt, siehe 11). Der Code für die Drehung bleibt.
5. Zur Kontrolle leuchtet an jedem Handy der Rand zu einem Nachbarn in dessen Farbe, mit dessen Namen (8.5). Fehler fallen so sofort auf. Eine Kachel kann man jederzeit neu wählen. **Es gibt keine gesperrte Kachel** (seit M1-Test): Wählt man eine Kachel, die schon ein anderes Gerät hat, tauschen die beiden Geräte die Plätze.
6. Sind alle Kacheln belegt, kann der Host die Strecke erzeugen.

Ohne Wahl gilt die Reihenfolge des Beitritts (Kachel 1, 2, 3 …) und hochkant mit der Oberkante nach oben. So geht es auch ganz ohne Tippen. Gewählte Kacheln behalten ihren Platz, die anderen Geräte füllen die freien Plätze in der Reihenfolge des Beitritts.

**Entscheidung aus dem M1-Test: In „Eine Linie“ liegen Handys immer hochkant.** Die Runde läuft zweimal über jedes Gerät, hin und zurück. Jedes Gerät muss also zwei Fahrbahnen übereinander tragen. Je nach Spielerzahl braucht das 82–118 mm Bildhöhe (Tabelle unten). Ein quer liegendes Handy hat nur etwa 55–65 mm, und im Test passte es auch nicht. Ein Vollbildmodus hilft nicht genug: Er bringt nur die Adressleiste (rund 10 mm), und iOS Safari hat auf dem iPhone gar keine Fullscreen API. Darum dreht der Pfeil auf Handys nur zwischen 0° und 180° (der Pfeil ist zurzeit zurückgestellt, siehe Schritt 4). Tablets und Computer behalten alle vier Lagen. Quer liegende Handys kommen mit dem Pfeil zurück. „Zwei Linien“ ist schon da, dort läuft eine Fahrbahn oft nur einmal über ein Gerät.

| Spieler | Straßenbreite | kleinste Bildhöhe (einfaches Oval) | bei 0,16 mm/px |
|---|---|---|---|
| 2 | 20 mm | 82 mm | 515 px |
| 3 | 24 mm | 92 mm | 575 px |
| 4 | 28 mm | 102 mm | 635 px |
| 5 | 32 mm | 110 mm | 685 px |
| 6 | 36 mm | 118 mm | 740 px |

Ein S22 hat in Chrome rund 360 × 680–720 px, also reicht es für bis zu 5 Spieler. Für 6 Spieler auf kleinen Handys hilft das Vollbild (im Menü der Lobby, siehe 9). Ist die Linie zu niedrig, nennt die Lobby das niedrigste Gerät und die fehlenden mm. Offen: für 6 Spieler einen kleineren Kurvenradius der Innenspur prüfen (heute 20 mm).

**Hochkant und quer gemischt** (Beispiel „Eine Linie“):

```
           +----------+
  +----+   |    2     |   +----+
  | 1  |   |  quer    |   | 3  |
  |    |   +----------+   |    |      die Geräte liegen mittig
  |----|---|----------|---|----|  <-- auf der gemeinsamen Linie
  |    |                  |    |
  +----+                  +----+
```

**Drehung des Browsers:** Liegt ein Handy flach, dreht der Browser die Anzeige manchmal ungewollt (Lagesensor). NightLane richtet sich darum nicht nach der Browser-Ausrichtung, sondern nach der gewählten Lage: Ändert sich das Seitenverhältnis des Viewports, dreht das Spiel seine Darstellung so zurück, dass die Welt fest auf dem Tisch liegen bleibt. Zusätzlich empfiehlt die Lobby, die Bildschirmdrehung zu sperren. Auf Android wird im Vollbild zusätzlich die Screen Orientation API zum Sperren genutzt.

### 6.3 Bildschirmgröße in mm ohne Wischen

Die Strecke soll auf jedem Handy gleich breit (rund 36 mm) und über die Kanten hinweg gleich groß aussehen. Dafür braucht jedes Gerät seinen Maßstab in **mm pro CSS-Pixel**. Ohne Wischen gibt es dafür drei Stufen:

| Stufe | Vorgehen | Genauigkeit |
|---|---|---|
| **1. Gerätetabelle** | Aus `screen.width`, `screen.height`, `devicePixelRatio` und User-Agent das Modell bestimmen und die bekannte Displaygröße nachschlagen. iPhones lassen sich über Auflösung und DPR fast immer eindeutig zuordnen, bei Android klappt es für verbreitete Modelle. | sehr gut, wenn das Modell bekannt ist |
| **2. Standardwert** | Unbekannte Geräte bekommen den typischen Wert von rund **0,16 mm pro CSS-Pixel**. Die Browser legen CSS-Pixel auf Handys absichtlich etwa gleich groß an. Stand Dezember 2026: iPads 0,192 mm/px (iPad mini 0,156), iPhones 0,166 mm/px (bei 2 Gerätepixeln pro CSS-Pixel 0,156). Android-Handys aus der Gerätetabelle (Stufe 1) über den Modellnamen: Chrome nennt ihn über `navigator.userAgentData`, Samsung Internet im User-Agent. Daraus folgt die Breite des Displays in mm, geteilt durch die Breite in CSS-Pixeln (z. B. Galaxy S22: 64,9 mm auf 360 px = 0,180 mm/px). Unbekannte Handys bekommen 0,17 mm/px. So ist ein kleines Handy auch in der Anordnung klein. (Eine kurze Zwischenlösung hat alle Handys als 66 mm breit gerechnet, das ist wieder entfernt.) | meist auf ±5 % genau |
| **3. Kartenabgleich (optional)** | In den Einstellungen ein Rechteck in Scheckkartengröße (85,6 × 54 mm) anzeigen. Man legt eine Bank- oder Ausweiskarte darauf und zieht einen Regler, bis beides gleich groß ist. Der Wert wird in localStorage gespeichert. | sehr gut |

Die Gerätetabelle liegt im Client (packages/shared) und kann jederzeit ergänzt werden. Wer einmal den Kartenabgleich gemacht hat, muss ihn auf dem Gerät nie wieder machen.

Aus dem Maßstab, der Bildschirmgröße in CSS-Pixeln und dem Format ergibt sich die **Größe jeder Kachel in mm** (bei quer sind Breite und Höhe vertauscht). Unterschiedlich große und unterschiedlich gedrehte Handys werden in ihrer Linie an einer gemeinsamen Mittellinie ausgerichtet:

```
  +----+  +------+  +----+
  |    |  |      |  |    |      kleine und große Geräte
  |    |  |      |  |    |      liegen mittig auf einer Linie
  |----|--|------|--|----|  <-- gemeinsame Mittellinie
  |    |  |      |  |    |
  +----+  |      |  +----+
          +------+
```

### 6.4 Abstand zwischen den Geräten: der Gehäuserand

Zwischen zwei Displays liegt immer der Rand beider Gehäuse. **Entscheidung nach dem Test im Dezember 2026:** Die Welt enthält diesen Abstand. Bis dahin ging das Spiel von „keine Lücke“ aus. Im Test wirkte die Strecke bei Geräten mit breitem Rand dann nicht bündig.

- Jedes Gerät meldet seinen **Rand um das Display** in mm (`bezelMm`). Zwei Geräte berühren sich an ihren Gehäusekanten, zwischen den Displays liegt also die Summe beider Ränder.
- **Werte:** Handys 2,5 mm (aktuelle Handys haben rund 2,3 bis 3,4 mm Seitenrand, zwei Handys also rund 5 mm Abstand), iPads 9,5 mm (rund 8,5 bis 10,5 mm). Mit `?bezel=4` lässt sich der Wert pro Gerät setzen. Die Tabelle wird wie die Tabelle für mm/px nach Tests ergänzt.
- **Browserleisten:** Statusleiste und Adresszeile liegen ebenfalls zwischen Display und Gehäusekante. Das Gerät meldet den Teil des Bildschirms, den der Viewport nicht nutzt (`chromeMm`, Bildschirmhöhe minus Viewport-Höhe). Je die Hälfte zählt oben und unten. Das betrifft nur „Zwei Linien“, wo Geräte übereinander liegen. Im Vollbild ist der Wert 0.
- Die Strecke läuft über den Abstand weiter. Dort sind Gleiter und Lichtspur nicht zu sehen, die Zeit läuft weiter. Ein Gleiter, der Gerät A verlässt, erscheint auf Gerät B also nach dem Weg über den Abstand.
- Start, Ziel, die Mitte einer Acht und der Weg auf jedem Gerät liegen weiter ganz auf einem Display. Bei „Zwei Linien“ darf die Strecke nur dort über einen Abstand laufen, wo zwei Geräte sich berühren.
- Im Debug-Modus (`?debug&devices=6`) zeichnet die Ansicht die Gehäuse, und ein Regler „Abstand zwischen Geräten“ (0 bis 20 mm, Standard 5 mm) baut Anordnung und Strecke neu (auch `&gap=10`).
- Kurven und Abflüge dürfen über Kanten hinweg laufen. Ein Auto, das rausfliegt, fliegt sichtbar über mehrere Displays.

### 6.5 Verbinden an der Kante (seit Dezember 2026)

**Idee:** Zwei Geräte liegen aneinander. Man tippt mit zwei Fingern gleichzeitig auf beide Ränder, je ein Finger auf jedem Gerät, direkt nebeneinander. Aus den zwei Tipps folgen die Kanten, die sich berühren, der Versatz entlang der Kante und die Drehung des zweiten Geräts in Vierteldrehungen. Die Geräte können beliebig liegen, hochkant, quer oder auf dem Kopf.

```
     Gerät A        Gerät B (quer, Oberkante zeigt nach A)
  +----------+   +----------------+
  |          |   |                |
  |        ● | ● |                |   ● = die zwei Finger, gleichzeitig
  |          |   +----------------+
  +----------+
```

**Ablauf in der Lobby:**

1. Jemand tippt auf **„Jetzt verbinden“**. Alle Geräte wechseln in den Verbinden-Modus: Die vier Ränder leuchten als Tippzonen, in der Mitte stehen eine kurze Anleitung, der Stand („3 von 4 Geräten verbunden“) und die Vorschau.
2. An jeder Kante, an der zwei Geräte aneinanderliegen, tippen zwei Finger gleichzeitig auf beide Ränder. Das Gerät sendet die Kante (der nächste Rand), die Position in CSS-Pixeln und die Zeit des Tipps in Server-Zeit (Uhrenabgleich, 3.2).
3. Der Server paart zwei Tipps von zwei Geräten, deren Zeiten höchstens 300 ms auseinanderliegen. Beide Geräte zeigen „Verbunden mit …“, die Kante leuchtet in der Farbe des Partners (nur der Teil, an dem er liegt, denn an einer Kante können zwei Geräte liegen), und die Vorschau zeigt sofort die neue Anordnung. Ein Tipp ohne Partner zeigt nach etwa einer Sekunde „Nicht erkannt“.
4. Ein neuer Tipp an denselben zwei Geräten ersetzt die alte Verbindung. „Neu anfangen“ löscht alle Verbindungen.
5. Sind alle Geräte verbunden, tippt jemand oben auf das **X**. Die Lobby ist wieder normal, die Strecke passt zur neuen Anordnung. Ein Gerät ohne Verbindung blockiert den Start, die Lobby nennt es.

**Rechnung (`freeLayout`):** Das erste Gerät der größten verbundenen Gruppe liegt im Ursprung mit Drehung 0. Jede Verbindung legt das nächste Gerät an: Die Kante von B zeigt genau gegen die Kante von A, die Gehäuseränder beider Geräte liegen aneinander (6.4), und die beiden Tipps liegen nebeneinander. Entlang der Kante richtet sich das neue Gerät an den Kanten und Mitten der schon gelegten Geräte aus, wenn der Unterschied höchstens 12 mm ist (zwei Finger nebeneinander sind nicht genauer). So liegen bündig gelegte Geräte auch in der Rechnung bündig, und ein Quadrat aus vier Geräten schließt sich. Geräte ohne Verbindung liegen in der Vorschau rechts daneben.

**Tippzonen:** Die Zonen sind 76 CSS-Pixel breit (rund 12 mm) und liegen unter dem Text. Ein Tipp auf den Text am Rand trifft die Zone, nur die Tasten fangen Tipps ab.

**Größe angleichen:** Im Verbinden-Modus zeigt jedes Gerät an seinen verbundenen Kanten Striche, alle 10 mm der Welt, alle 50 mm länger. Stimmt der Maßstab auf beiden Geräten, treffen sich die Striche über die Kante. Laufen sie auseinander, stimmt der Maßstab eines Geräts nicht. Dann stellt man auf diesem Gerät mit „−“ und „+“ die Größe in Schritten von 2 % ein (80–125 %), ein Tipp auf die Prozentzahl geht zurück auf 100 %. Das Gerät speichert den Wert und sendet ihn sofort, Anordnung und Striche passen sich an.

**Drehung:** Die Drehung jedes Geräts kommt aus den Verbindungen, nicht mehr aus der Lage des Browsers. Dreht der Browser seine Anzeige nach dem Verbinden (Lagesensor), dreht das Spiel zurück wie bisher (6.2). Ein Tipp nach einer solchen Drehung wird in die Ansicht zur Zeit der Größenmeldung zurückgerechnet.

**Die frühere Idee „Wisch-Kalibrierung“** (mit einem Finger über die Kante wischen) ist damit ersetzt. Das Tippen braucht keine Übung und keine Fingergeschwindigkeit.

---

## 7. Streckengenerator

### 7.1 Schritte

1. **Nachbarschaftsgraph:** Knoten = Geräte, Kanten = benachbarte Kacheln der Vorlage. Bei „Eine Linie“ ist das eine Kette, bei „Zwei Linien“ ein Gitter mit vielen möglichen Bäumen. Zwei Kacheln gelten nur als benachbart, wenn ihre gemeinsame Kante mindestens ca. 50 mm lang ist (Streckenbreite plus Rand). Das ist wichtig, wenn bei „Zwei Linien“ hochkant und quer gemischt sind und die Geräte dadurch versetzt liegen.
2. **Spannbaum** über diesen Graphen bilden (zufällig, damit jedes Würfeln eine andere Strecke ergibt).
3. **Umriss des „verdickten“ Baums** nehmen. Den Baum gedanklich wie mit einem dicken Stift nachzeichnen. Der Rand dieser Form ist **immer eine geschlossene Runde, die jedes Gerät besucht**.
4. **Variation und Elemente ergänzen:** Schikanen, Haarnadeln, Geraden, dazu Kreuzung, Steilkurve usw. (siehe 7.5).
5. **Glätten** (z. B. Splines bzw. Klothoiden-Übergänge zwischen Geraden und Kreisbögen).
6. **Prüfen:** Mindestradius (auch für die innerste Spur), keine Selbstüberschneidung außer an geplanten Kreuzungen und Brücken, genug Abstand zum Bildschirmrand. Wenn die Prüfung fehlschlägt: neuer Versuch.
7. **Krümmungstabellen** pro Spur berechnen und mit der Strecke an alle schicken.

### 7.2 Skizze: von der Geräteanordnung zur Strecke

Bei „Eine Linie“ ist der Spannbaum immer die Kette selbst. Der Umriss ist dann ein langes Oval über alle Geräte, die Abwechslung kommt aus Schritt 4.

**Start und Ziel:** Die Start- und Ziellinie und alle Autos in der Startaufstellung liegen immer ganz auf einem Gerät, nie auf der Kante zwischen zwei Geräten. Der Generator sucht dafür auf Reihe 1 die Stelle, die der Mitte am nächsten ist und ganz auf einem Gerät liegt (8 mm vor und nach der Linie, über die ganze Straßenbreite).

**Stand M1 für „Eine Linie“:** Der Generator baut Serpentinen mit 2, 4, 6 … Reihen, längs der Linie und quer dazu, und behält alle, die passen (Mindestradius der Innenspur 20 mm, 6 mm Rand zum Bildschirm, 6 mm Abstand zwischen zwei Fahrbahnen). Die längste kommt zuerst. Der Host kann in der Lobby durchschalten (8.5), die Lobby zeigt die Strecke als Vorschau. Beispiele: 2 Handys 32 cm, 3 Handys 43 cm, 6 Handys 76 cm, 2 iPads 4 Varianten bis 148 cm. Mit `?debug&devices=6` zeigt ein Fenster die Linie aus 6 virtuellen Handys mit ihrer Strecke (siehe 10). Bei „Zwei Linien“ ergibt jeder Spannbaum eine andere Grundform. Das Beispiel zeigt die Vorlage „Zwei Linien“ mit 5 Geräten.

**Stand freie Anordnung (seit Dezember 2026):** `freeTracks` ersetzt den Generator für „Zwei Linien“ und arbeitet mit jeder Anordnung aus Verbindungen (6.5). Statt des gemeinsamen Rechtecks zweier Linien sucht er die größten Rechtecke, die überall auf einem Bildschirm oder in einem Spalt zwischen zwei Geräten liegen und von denen jedes Gerät mindestens 50 × 50 mm hat (höchstens drei). Darin baut er Serpentinen und Achten, längs und quer. Dazu kommen die Umrisse wie bei „Zwei Linien“. Für „Eine Linie“ und „Zwei Linien“ gibt er dieselben Strecken wie vorher. Beispiele: ein Quadrat aus 4 Handys gibt 1–3 Strecken, ein L aus 3 iPads 1 Strecke, ein T aus 4 Handys keine (der Stiel ist für eine Kehre zu schmal).

**Stand „Zwei Linien“:** Der Generator nimmt zwei Arten von Strecken und zeigt die längste zuerst (höchstens 12):

1. **Serpentinen** im Rechteck, das beide Linien gemeinsam haben, wie bei „Eine Linie“. Das geht, wenn jedes Gerät mindestens 50 mm davon hat, also bei gerader Zahl.
2. **Umrisse:** Zwei Geräte sind Nachbarn, wenn ihre gemeinsame Kante mindestens 50 mm lang ist. Für jede zusammenhängende Auswahl dieser Verbindungen bekommt jedes Gerät ein Rechteck: bis an die Kante eines verbundenen Nachbarn, sonst mit Rand (halbe Straßenbreite plus 6 mm, an der Kante zu einem nicht verbundenen Nachbarn mindestens den Kurvenradius). Der Umriss aller Rechtecke mit runden Ecken (ein Radius für alle Ecken, 40 mm bis zum Mindestradius) ist die Strecke. Kleine Stufen im Umriss werden geglättet, indem die äußere Kante auf die innere rückt. Aus einer Auswahl wird so ein Oval, ein L, ein C, ein U oder ein S.

Jede Strecke wird geprüft: jede Kante lang genug für ihre zwei Kurven, 6 mm Abstand zwischen zwei Fahrbahnen, die Fahrbahn ganz auf den Bildschirmen, mindestens 40 mm Strecke auf jedem Gerät, zwei Spurkreuzungen mit 180° dazwischen. Der Start liegt möglichst weit (bis 25 mm) von den Gerätekanten entfernt, dann möglichst mittig auf einer langen Geraden. Beispiele mit Handys (69 × 140 mm): 4 Handys 62–76 cm, 5 Handys 71–87 cm, 6 Handys bis 119 cm. 3 Handys passen nicht (das untere Handy ist zu schmal für eine Kehre), dann nennt die Lobby „Eine Linie“. Mit `?debug&devices=5&template=two` zeigt ein Fenster die Vorlage mit virtuellen Geräten.

**a) Geräte auf dem Tisch** (Beispiel mit 5 Geräten):

```
  +------+ +------+ +------+
  |  A   | |  B   | |  C   |
  |      | |      | |      |
  +------+ +------+ +------+
           +------+ +------+
           |  D   | |  E   |
           |      | |      |
           +------+ +------+
```

**b) Nachbarschaftsgraph und Spannbaum** (`==` im Baum, `..` verworfen):

```
     A ===== B ===== C
             ‖       ‖
             ‖       ‖
             D ..... E

          (C–E im Baum, D–E verworfen)

   Spannbaum:  A–B, B–C, B–D, C–E
```

**c) Verdickter Baum und sein Umriss = Strecke:**

```
   .-------------------------------.
  (   A ========= B ========= C     )
   `-------.         .------.      |
           |    ‖    |      |  ‖   |
           |    D    |      |  E   |
           `---------´      `------´

   Der Rand läuft einmal um den ganzen Baum herum.
   Er ist geschlossen und berührt jedes Gerät.
```

**d) Nach Variation und Glättung:**

```
    .--~~--.     .~~~~~~.     .---.
   /        `---´        `---´     \
  (    A           B          C     )
   \         .-.        .--.      /
    `-------´   \      /    \    |
                |  D  |      | E |
                 \___/        \_/
```

### 7.3 Übergänge zwischen den Geräten

- Die Weltkoordinaten enthalten den **Abstand zwischen den Displays** (Gehäuseränder, siehe 6.4). Die Strecke läuft über den Abstand auf das nächste Gerät weiter.
- Der Generator achtet darauf, dass die Strecke eine Kante nicht zu flach schneidet. Sonst liegt ein langes Stück genau am Rand, wo abgerundete Ecken oder die Notch es verdecken könnten.

### 7.4 Jedes Gerät zeichnet nur seinen Ausschnitt

```
    Welt (mm)                     Gerät B sieht nur diesen Ausschnitt
  +---------------------------+
  |   +-----+=====+-----+     |   Transformation pro Gerät:
  |   |  A  ‖  B  ‖  C  |     |   Welt-mm -> Verschiebung -> Drehung
  |   +-----+=====+-----+     |   (0/90/180/270°) -> Skalierung (px/mm)
  +---------------------------+
```

### 7.5 Streckenelemente

Neben Geraden und Kurven kann die Strecke besondere Elemente enthalten. Jedes Element ist in der Strecke als Bereich entlang der Spur gespeichert (Start- und End-Position `s` pro Spur, dazu Parameter). Der Server berechnet diese Bereiche mit, die Simulation liest sie nur aus einer Tabelle. Damit bleibt alles deterministisch.

Der Host kann in der Lobby einstellen, welche Elemente vorkommen dürfen (z. B. „klassisch“ nur Geraden und Kurven, „wild“ mit allen Elementen).

**Stand:** Der Host öffnet mit dem Stift an der Karte der Lobby „Strecke einstellen“ (8.5). Dort steht für Steilkurve, Kreuzung und Brücke je eine Kachel mit einem bewegten Bild (alle sind am Anfang an). Der Server legt die Elemente auf die gewählte Strecke (`withElements`), bei jeder Vorlage. Die Strecke speichert sie als `grip`: Segment und Art. Jede Spur hat daraus einen Haftfaktor pro Segment, die Simulation multipliziert die Haftgrenze damit.

#### Kreuzung (Hauptelement)

Die Strecke kreuzt sich selbst, wie bei einer Achterbahn auf einer echten Slotbahn.

```
        .-------.           .-------.
       /         \         /         \
      |           \       /           |
      |            \     /            |
      |             \   /             |
      |               X   <-- Kreuzung (auf einem Gerät,
      |             /   \      nicht auf einer Kante)
      |            /     \            |
      |           /       \           |
       \         /         \         /
        `-------´           `-------´
```

- **Zusammenstoß:** Sind zwei Autos zur selben Zeit in der Kreuzungsfläche und ihre Spuren schneiden sich dort, **fliegen beide raus**. Der Server berechnet vorab für jedes Spurpaar den Bereich `s`, in dem sich die beiden Spuren überschneiden. Die Simulation prüft nur, ob zwei Autos gleichzeitig in ihrem Bereich sind.
- Das bringt Taktik ins Spiel: Kurz vom Gas gehen, um einen Gegner durchzulassen, oder knapp davor durchfahren.
- **Ein Bonus der Acht:** Bei einer Acht dreht die Strecke einmal links und einmal rechts herum, die Gesamtdrehung ist 0°. Damit sind **alle Spuren gleich lang**, und der versetzte Start entfällt (siehe 4.4). Innen und außen tauschen auf jeder Hälfte, das ist auch fair.
- **Erzeugen:** Nach Schritt 3 sucht der Generator eine **Taille** im Umriss, also zwei gegenüberliegende Abschnitte, die nah beieinander und etwa parallel laufen. Diese beiden Abschnitte werden durch ein X ersetzt. Aus dem Ring wird eine Acht. Bei „Zwei Linien“ liegt die Taille typischerweise zwischen den beiden Linien, bei „Eine Linie“ in der Mitte der Reihe.
- **Regeln:** Kreuzungswinkel zwischen 60° und 90°, gerade Anfahrt und Ausfahrt von mindestens etwa 30 mm, Kreuzung ganz auf einem Gerät (nicht auf einer Kante), höchstens eine oder zwei Kreuzungen pro Strecke.
- **Stand:** Der Generator baut die Acht aus der einfachen Runde mit zwei Reihen, längs der längeren Seite des Rechtecks (bei „Eine Linie“ und bei „Zwei Linien“ mit gerader Zahl). Die obere und die untere Gerade kreuzen sich als X: Schräge mit 45°-Bögen (Kreuzungswinkel 90°), wenn das nicht passt mit 60°-Bögen (Kreuzungswinkel 60°). Die Ostschleife dreht links, die Westschleife rechts, die Gesamtdrehung ist 0°, alle Spuren sind ohne Spurtausch gleich lang. Das X rückt entlang der Reihen, bis es ganz auf einem Gerät liegt. Die Strecke speichert die beiden Schrägen als `crossing` (Segmente a und b, dazu cos und sin des Winkels). Zusammenstoß: Zwei Autos auf verschiedenen Schrägen, deren Mitten näher als 7 mm sind, fliegen beide ab und kommen am Ende ihrer Schrägen zurück. Ist die Kreuzung an, steht die Acht als erste Strecke in der Liste. Beispiele: ab 4 Handys in „Eine Linie“ (390 × 844 px), mit iPads ab 2 Geräten. Mit `?debug=2&devices=5` sieht man sie.

#### Brücke

Wie eine Kreuzung, aber eine Spur läuft **über** die andere. Kein Zusammenstoß möglich.

- Darstellung: Die obere Strecke hat einen Schatten, die untere ist kurz verdeckt.
- Fliegt ein Auto auf der Brücke raus, fällt es sichtbar herunter (Effekt etwas größer, Pause gleich lang).
- Gut als ruhigere Alternative zur Kreuzung für Runden mit vielen Spielern.
- **Stand:** Die Brücke ist dieselbe Acht wie die Kreuzung, mit `bridge`. Die Simulation prüft dort keinen Zusammenstoß. Die Schräge b wird über die Schräge a gezeichnet, mit Schatten, Geländer und ihren Spurlinien. Sind Kreuzung und Brücke an, gibt es beide als eigene Strecke. Das Herunterfallen beim Abflug auf der Brücke fehlt noch.

#### Spurtausch

Ein kurzer Abschnitt, in dem sich die Spuren schräg überkreuzen: Spur 1 wird zu Spur 6, Spur 2 zu Spur 5 usw.

```
   Spur 1  ======\     /======  Spur 6
   Spur 2  =======\   /=======  Spur 5
   Spur 3  ========\ /========  Spur 4
                    X
   Spur 4  ========/ \========  Spur 3
   Spur 5  =======/   \=======  Spur 2
   Spur 6  ======/     \======  Spur 1
```

- Wer innen fährt, fährt danach außen. **Zwei Spurtausche pro Runde** mit 180° Drehung dazwischen gleichen die Spurlängen genau aus, und jedes Auto bleibt auf seiner Spur (siehe 4.4). Seit M1 hat jede Strecke von „Eine Linie“ genau diese zwei Kreuzungen.
- Darstellung: Die Kreuzung ist ein etwas hellerer Abschnitt der Straße mit einem Querstrich am Anfang und am Ende. Jede Spur ist eine dünne Linie in der Farbe ihres Autos, die eigene Spur ist auf dem eigenen Gerät heller und leuchtet. So sieht man das X der Kreuzung und findet die eigene Spur sofort.
- Zusammenstöße sind wie bei der Kreuzung möglich. Spannend, aber bei 6 Spielern chaotisch. Darum vom Host abschaltbar.

#### Steilkurve

Eine überhöhte Kurve mit **höherer Haftgrenze** (z. B. 1,5-fach). Hier darf man schneller durch.

- Darstellung mit Farbverlauf zur Außenseite und Randstreifen.
- Belohnt Mut: Wer die Steilkurve kennt, kann länger Gas geben.
- **Stand:** Haftfaktor 1,5. Die Kurve mit der größten Drehung wird zur Steilkurve (bei Gleichstand die mit dem längsten Anlauf). Bögen in dieselbe Richtung mit weniger als 40 mm Gerade dazwischen zählen als eine Kurve, eine Kehre ist also ganz überhöht. Strecken über 120 cm bekommen zwei Steilkurven. Darstellung: warmer Verlauf zur Außenseite, rot-weiße Randsteine außen.

#### Rutschige Stelle

Ein kurzer Bereich mit **niedrigerer Haftgrenze** (z. B. 0,6-fach), dargestellt als Ölfleck oder Pfütze.

- Liegt bevorzugt am Anfang einer Kurve, damit man die Stelle bewusst anfahren muss.
- Variante: Die Stelle wandert zwischen den Läufen im Grand Prix.
- **Stand: gestrichen (Dezember 2026).** Die Pfütze war eingebaut (Haftfaktor 0,6 am Anfang der Kurve nach der längsten Geraden) und ist nach dem Test wieder entfernt. Es gibt keinen Schalter mehr in der Lobby.

#### Haarnadel und Schikane

Schon im Generator vorgesehen (Schritt 4). Die Haarnadel ist eine 180°-Kurve mit kleinem Radius, die Schikane ein schneller Links-Rechts-Wechsel. Beide werden als eigene Bausteine geführt, damit der Generator sie gezielt einsetzen und der Host sie ein- oder ausschalten kann.

#### Weitere Ideen für später

- **Zielgerade mit Boxenmauer:** reine Optik, aber gut für die Orientierung (wo ist Start und Ziel?).
- **Tunnel als Deko:** Ein Stück der Strecke liegt unter einem Tunneldach auf einem Display. Das Auto ist kurz unsichtbar. Erhöht die Spannung, verändert aber nichts an der Physik.
- **Sprungschanze:** Das Auto hebt kurz ab und hat dort keine Haftung. Wer zu schnell ist, landet schräg und rutscht.
- **Wendeschleife:** Ein enger Kreis um ein Hindernis, als Mischung aus Haarnadel und Kreuzung.

#### Zusammenfassung

| Element | Wirkung im Spiel | Aufwand | Stand |
|---|---|---|---|
| Kreuzung | Zusammenstöße, Taktik, gleich lange Spuren | mittel | eingebaut (Acht) |
| Haarnadel, Schikane | Bremspunkte | gering | offen |
| Steilkurve | höhere Haftgrenze | gering | eingebaut |
| Rutschige Stelle | niedrigere Haftgrenze | gering | gestrichen |
| Brücke | Kreuzung ohne Zusammenstoß | mittel | eingebaut (Acht) |
| Spurtausch | zwei Kreuzungen pro Runde, Längenausgleich, Zusammenstoß | mittel | eingebaut |
| Tunnel, Sprungschanze, Wendeschleife | Abwechslung | mittel | offen |

### 7.6 Freie Formen und Verkleinern (seit Dezember 2026)

Die Geräte können in jeder Lage liegen: Handys hochkant oder quer, Tablets dazwischen. Der Generator `loopTracks` (`packages/shared/src/track/loopTrack.ts`) baut dafür Strecken ohne festes Muster:

1. **Fläche:** Auf jedem Bildschirm ein Band mit Abstand zum Rand (halbe Straßenbreite plus 6 mm), dazu über jeder gemeinsamen Kante ein Steg über die Gehäuseränder. Eine Kante trägt zwei Straßen (hin und zurück), wenn sie mindestens eine Kehre (zweimal der kleinste Radius) lang ist, sonst eine. Jede Gruppe von Geräten braucht zwei Straßen über ihre Kanten. Sonst gibt es keine Strecke, und die Lobby nennt die Geräte.
2. **Raster:** Linien an den Kanten der Bänder und Stege und dazwischen, mindestens eine Kehre auseinander. Jede Kante zwischen zwei Geräten bekommt zuerst ihre Linien.
3. **Suche:** Eine zufällige lokale Suche (Schwellenwert-Verfahren) wählt Zellen des Rasters. Der Rand der gewählten Zellen ist immer eine einfache geschlossene Runde. Die Bewertung zählt die Länge in der Fläche und zieht Stücke außerhalb, Geräte ohne Strecke und Ecken ab.
4. **Runden:** Jede Ecke wird ein Viertelkreis mit dem größten Radius, der passt (bis 40 mm), mindestens mit dem kleinsten Radius.
5. **Prüfen:** Die ganze Straße liegt auf den Bildschirmen oder über den Gehäuserändern an gemeinsamen Kanten. Zwei Teile der Straße halten Abstand (Straßenbreite plus 6 mm). Jedes Gerät hat mindestens 40 mm Strecke.
6. **Start und Spurtausch:** Start auf einer Geraden ganz auf einem Gerät, zwei Spurkreuzungen mit 180° dazwischen, damit alle Spuren gleich lang sind.
7. **Acht:** Hat die Runde eine Taille (zwei gegenüberliegende Kanten ohne etwas dazwischen), wird ein Teil gespiegelt. Die zwei Diagonalen (45° oder 60°) kreuzen sich auf einem Gerät, als Kreuzung oder als Brücke.

**Verkleinern:** Passt keine Strecke in voller Größe, versucht der Generator 85 %, 70 %, 60 % und 50 %. Die Strecke speichert den Faktor als `scale`, alle Längen bleiben in Welt-mm. Die Simulation multipliziert Geschwindigkeiten, Kräfte, Haftgrenze, Fahrhilfe und die Größe der Autos mit dem Faktor. So fährt sich ein Rennen auf einer halb so großen Strecke wie auf der großen, nur kleiner (ein Test prüft das). Der Renderer zeichnet die Gleiter, die Lichtspuren und die Details der Straße um den Faktor kleiner.

**Auswahl:** siehe 7.7. Die Runden sind auch der Anfang für die freien Kurse dort.

### 7.7 Freie Kurse und Auswahl (seit Dezember 2026)

Die Runden aus 7.6 haben nur rechte Winkel und brauchen zwischen zwei Rasterlinien eine ganze Kehre. Auf schmalen Anordnungen blieben deshalb fast nur Ovale übrig: Bei vier Handys im Quadrat waren alle Vorschläge Ovale. Zwei Bausteine lösen das.

**Freie Kurse** (`circuitTracks` in `circuitTrack.ts`): Strecken mit Geraden in jeder Richtung und Kurven mit jedem Winkel. So passen Dellen, Schikanen, Diagonalen und Achten schon bei größerem Faktor.

1. **Anfang:** die Ecken einer Runde aus 7.6, ein Rechteck um alle Geräte (gut für Ringe) oder ein Baum aus Geräten (`outline.ts`). Beim Baum verbindet eine zufällige Auswahl von Kanten alle Geräte, und die Straße geht einmal außen herum: über jede gewählte Kante hin und zurück, mit einer Kehre an jedem Ende. So entstehen auf denselben Geräten zum Beispiel ein C, ein S oder ein T. Der Baum braucht kein Raster und passt darum auch über kurze Kanten. Für eine Acht tauschen zwei gegenüberliegende Kanten ihre Partner, so kreuzen sie sich.
2. **Suche:** Die Ecken wandern zufällig, Ecken kommen dazu oder fallen weg (Schwellenwert-Verfahren). Gut sind eine lange Straße und viele Kurven in beide Richtungen. Die Regeln kosten im Lauf der Suche immer mehr: Straße außerhalb der Fläche, zwei Teile der Straße zu nah beieinander, zu enge Kurven, Geräte ohne Strecke. Auch Straße im Spalt zwischen zwei Geräten kostet, damit die Strecke eine Kante quer schneidet und nicht an ihr entlangläuft. Jede Suche bevorzugt andere Werte, so entstehen andere Formen. Eine Suche, die nach einem Fünftel der Schritte noch weit von den Regeln weg ist, hört auf.
3. **Gleich lange Spuren:** Eine Runde behält immer zwei Geraden in genau entgegengesetzter Richtung mit 180° Drehung dazwischen, dort liegen die beiden Spurkreuzungen (4.4). Eine Acht hat die Gesamtdrehung 0°.
4. **Prüfen:** dieselbe Prüfung wie in 7.6 (Straße auf den Bildschirmen, Abstand, mindestens 40 mm pro Gerät, Start auf einem Gerät). Das X einer Acht liegt ganz auf einem Gerät, Kreuzungswinkel mindestens etwa 57°.
5. **Verteilung:** Es gibt mehrere Arten von Suchen (Faktor, Runde oder Acht, Anfang). Findet eine Art auf dieser Anordnung oft neue Formen, kommt sie öfter dran. Die Suche endet bei 24 neuen Formen oder nach einer festen Menge an Arbeit.

**Auswahl verschiedener Strecken** (`pickVaried` in `variety.ts`): Die Umrisse und Serpentinen (7.1, 7.2), die Runden (7.6) und die freien Kurse kommen in einen Topf. Die Form einer Strecke ist ihre Richtung entlang der Runde. Größe, Lage, Drehung und Startpunkt zählen nicht, zwei verschieden große Ovale haben also fast dieselbe Form. Zuerst kommt eine Acht (wenn eingeschaltet und möglich), bei der Linie die erste feste Form. Danach kommt immer die Strecke mit der besten Mischung aus Wert (Länge mal Faktor⁴, mehr für viele Kurven, eine breite Straße zählt also viel) und Unterschied zu allen Strecken davor. Haben mehr als die Hälfte der Strecken dieselbe Schwierigkeit (7.8), kommen die anderen Stufen zuerst. Höchstens ein Drittel sind Achten, abwechselnd als Kreuzung und als Brücke. Gibt es nur eine Acht, steht sie am Ende noch einmal in der anderen Art. Der Host blättert in der Lobby durch die Liste, dort ist sie nach Schwierigkeit sortiert (7.8).

**Wie viele Strecken** (`mostTracks`): Die Liste soll zu jeder Anordnung genug Auswahl geben, aber der Host soll sie vor einem Rennen noch durchblättern können. Die Obergrenze hängt deshalb von der Zahl der Geräte ab:

| Geräte | Höchstens | Kompakt gelegt (Reihe, Rechteck) | Schmal gelegt (T, L, Ring, U, schmaler Streifen) |
|---|---|---|---|
| 2 | 8 | 8 | 5 bis 6 |
| 3 | 10 | 10 | 5 |
| 4 | 12 | 12 | 5 bis 6 |
| 5 | 12 | 12 | 5 bis 11 |
| 6 | 12 | 12 | 6 bis 8 |

Die Zahlen gelten für typische Anordnungen aus Handys. Ein Gerät allein hat höchstens 6 Strecken. Mit viel mehr Rechenzeit gäbe es auf kompakten Anordnungen 20 bis 40 verschiedene Formen, die Grenze ist also eine Entscheidung für die Bedienung. Auf schmalen Anordnungen begrenzt der Platz: Auf jedem Arm passt nur eine Straße hin und zurück.

Die Liste ist auch zu Ende, wenn jede übrige Strecke fast aussieht wie eine aus der Liste. „Fast gleich“ heißt: Die Richtungen der beiden Strecken unterscheiden sich im Mittel um weniger als 0,45 (rund 26°). Hat die Liste noch keine fünf Strecken, reicht ein Unterschied von 0,3.

**Gesperrte Form** (`isPinwheel` in `pinwheel.ts`): Eine Strecke mit vier gleichen Armen oder Ecken, die alle zur selben Seite abknicken, kann wie ein Hakenkreuz aussehen. Der Generator fand sie zum Beispiel bei vier Handys als Ring. Solche Strecken kommen nie in die Liste, egal wie die Geräte liegen. Erkennung: Die Strecke sieht nach einer Vierteldrehung fast gleich aus, im Spiegel aber nicht. Quadrat, Kreis und Kreuz sehen auch im Spiegel gleich aus und bleiben.

**Rechenzeit:** etwa 300 bis 500 ms für eine neue Anordnung (Node). Der Aufwand der Suche ist begrenzt, gezählt in Rechenschritten und nicht in Zeit. Alles ist deterministisch (der Startwert kommt aus der Anordnung). `trackChoices` merkt sich die letzten Ergebnisse, damit die Lobby nicht bei jeder Änderung neu rechnet.

### 7.8 Schwierigkeit: Easy, Medium, Hard (seit Dezember 2026)

Jede Strecke bekommt eine Stufe, die in der Lobby auf dem Rahmen um die Karte steht (8.5). `difficultyScore` in `difficulty.ts` rechnet sie aus der Strecke aus:

- **Tempo wegnehmen:** Für jede Kurve die höchste Geschwindigkeit, mit der man ganz durchkommt (Radius, Winkel, Steilkurve), und die Geschwindigkeit, mit der man bei Vollgas ankommt. Was dazwischen liegt, muss man wegnehmen. Das zählt am meisten.
- **Kurven:** die Summe aller Kurvenwinkel einer Runde.
- **Richtungswechsel:** jeder Wechsel zwischen links und rechts mit weniger als 50 mm Gerade dazwischen, zum Beispiel in einer Schikane.
- **Kreuzung:** eine Acht mit Kreuzung zählt mehr als dieselbe mit Brücke, weil man dort zusammenstoßen kann. Die zwei Spurkreuzungen (4.4) hat jede Runde, sie zählen nicht.

Der Faktor einer verkleinerten Strecke ändert nichts, sie fährt sich ja gleich (7.6). Die Gewichte kommen aus Testfahrten in der Simulation über 134 verschiedene Strecken aus 15 Anordnungen: Ein Fahrer, der die Strecke kennt, aber das Gas etwas zu früh oder zu spät loslässt (Fehler um 50 und 100 ms), fährt 60 Runden. Der Wert entspricht etwa seinen Abflügen pro Runde (Korrelation 0,87). Unter 0,45 ist eine Strecke „Easy“, ab 0,75 „Hard“. Die Grenzen sind fest, eine Anordnung mit wenig Platz kann also auch nur leichte Strecken haben. Die Grenzen sind noch nicht mit echten Rennen abgestimmt.

**Reihenfolge in der Lobby** (`lobbyTracks`): zuerst alle leichten Strecken, dann die mittleren, dann die schweren. Innerhalb einer Stufe bleibt die Reihenfolge aus 7.7, so sehen zwei Strecken nacheinander möglichst verschieden aus. Eine neue Anordnung beginnt mit der ersten leichten Strecke. Schaltet der Host ein Element um, ändert sich die Liste, aber die Lobby bleibt bei derselben Strecke. Nur wenn er Kreuzung oder Brücke einschaltet, springt sie zur ersten Acht dieser Art, damit man sie sofort sieht.

---

## 8. Optik und Sound

### 8.1 Leitidee: Miniaturstadt bei Nacht

NightLane spielt **nachts in einer Miniaturstadt, von oben gesehen**. Die Strecke ist eine Straße, die sich durch dunkle Häuserblocks, Dächer und Parks windet. Die Fahrzeuge sind die hellsten Dinge im Bild: Sie haben **Scheinwerferkegel** und ziehen **Lichtspuren** in ihrer Spielerfarbe hinter sich her. Statt klassischer Autos fahren flache **Gleiter**, die knapp über der Straße schweben (siehe 8.8).

Der Stil ist **minimalistisch**: wenige Farben, klare flache Formen, keine Texturen und kaum Details. Licht ist das einzige, was „glänzt“. Die Stadt bleibt im Hintergrund und lenkt nicht von der Strecke ab.

Die Stimmung erinnert an Leuchtspuren aus Science-Fiction-Filmen, bleibt aber eine eigene Welt: eine Stadt mit Dächern, Bäumen und Straßenlaternen statt eines abstrakten Gitters. Es werden keine Motive, Formen oder Farbschemata aus Filmen oder aus Racer übernommen.

```
  +-----------------------------------------+
  | ▒▒▒▒▒▒▒  ▒▒▒▒▒▒▒▒▒   ♣ ♣   ▒▒▒▒▒▒▒▒▒▒▒▒ |  <- Dächer, Parks (dunkel,
  | ▒▒▒▒▒▒▒  ▒▒▒▒▒▒▒▒▒  ♣ ♣ ♣  ▒▒▒▒▒▒▒▒▒▒▒▒ |     fast schwarz-blau)
  |   ·                    ·             ·  |  <- Straßenlaternen
  |  ═══════════════════════════════════════|  <- Bordstein, schwach beleuchtet
  |   - - - - ~~~~~~~~~~~~~>[■3]>>    - - - |  <- Lichtspur + Scheinwerfer
  |   - - - - - - ~~~~~~~~~~~~>[■1]>>   - - |
  |  ═══════════════════════════════════════|
  | ▒▒▒▒▒▒▒  ▒▒▒▒▒▒▒▒▒   ♣ ♣   ▒▒▒▒▒▒▒▒▒▒▒▒ |
  +-----------------------------------------+
```

### 8.2 Bildelemente

| Element | Gestaltung |
|---|---|
| **Hintergrund** | Häuserblocks als flache, dunkle Rechtecke in zwei bis drei Blau-Grau-Tönen, Parks als etwas grünere Flächen. Keine Texturen, keine Fensterdetails, nur hier und da ein einzelner warmer Lichtpunkt. Alles in Welt-mm, also nahtlos über alle Displays. Der Generator füllt die Fläche neben der Strecke automatisch mit Blocks. |
| **Fahrbahn** | Eine einheitlich dunkle Fläche, etwas heller als die Blocks. Spuren durch feine, gestrichelte Linien getrennt, Ränder als dünne helle Linie. |
| **Kurven** | Am Außenrand enger Kurven eine Reihe kleiner Punkte, die kurz aufleuchten, wenn ein Scheinwerfer darüberstreicht. |
| **Fahrzeuge** | Elf verschiedene Gleiter-Formen (siehe 8.8), alle etwa 10 × 5 mm groß, in der Spielerfarbe, mit weichem **Scheinwerferkegel** vorne und leuchtendem **Antrieb** hinten. Keine Startnummer auf dem Fahrzeug. |
| **Lichtspuren** | Jedes Auto zieht eine leuchtende Spur in seiner Farbe, die nach ca. 0,5 s verblasst. Beim Gasgeben wird sie länger und heller. So sieht man auch auf fremden Displays sofort, wer wo fährt. Die Lichtspur ist **reine Optik**: Sie ist kein Hindernis und hat keinen Einfluss auf das Rennen. |
| **Spielerfarben** | 6 leuchtende Farben auf dunklem Grund, auch bei Farbschwäche unterscheidbar, zusätzlich die Startnummer. |
| **Straßenlaternen** | Schwache, runde Lichtflecken auf der Fahrbahn in festen Abständen. Zeigen die Geschwindigkeit, ohne zu stören. |
| **Elemente** | Kreuzung als hellere Fläche mit Querstreifen, Brücke mit einfachem Schlagschatten, Steilkurve mit Farbverlauf zum Rand. |

Technisch: PixiJS mit additiver Überblendung (Blend Mode „add“) für Licht und Lichtspuren, ein leichter Glow-Filter. Auf schwachen Geräten wird der Glow abgeschaltet.

### 8.3 Effekte

- **Rutschen:** Das Auto wackelt, der Scheinwerferkegel zittert, die Lichtspur franst aus.
- **Abflug:** Das Auto dreht sich beim Herausfliegen, die Lichtspur zeichnet die Flugbahn über Dächer und andere Displays. Beim Aufprall ein paar Funken. Danach blinkt das Auto an der Abflugstelle wieder ein.
- **Zusammenstoß an der Kreuzung:** Beide Autos fliegen auseinander, kurzer heller Lichtblitz.
- **Startlinie finden (Blende und Ring):** Im Countdown sieht man sofort, auf welchem Gerät und wo dort der Start liegt (aus vier Entwürfen gewählt, Dezember 2026). Vorher leuchteten alle Geräte gleich stark, und die Gleiter verdeckten die Startlinie.
  - **Blende:** Zu Beginn des Countdowns schließt sich das Licht in 0,75 s auf die Startlinie. Der übrige Tisch ist dann um 80 % dunkler, die Strecke bleibt schwach zu sehen. Beim Start geht das Licht in 0,4 s wieder über den ganzen Tisch auf.
  - **Ring:** Mit jeder Zahl zieht sich ein Ring aus weißem Licht vom Rand des Tisches auf die Startlinie zusammen und kommt genau mit der nächsten Zahl an, der letzte mit dem Start. Dann leuchtet die Startlinie kurz auf. Er ist das Gegenstück zur Lichtwelle beim Sieg.
  - **Startlinie:** ein heller Lichtbalken quer über die Straße. Er ragt auf beiden Seiten 8 mm über den Straßenrand hinaus, weil die Gleiter auf der Linie stehen.
  - **Ein Bild, nicht sechs:** Jedes Gerät rechnet alles aus der Startzeit in Server-Zeit und den Maßen auf dem Tisch in mm aus, ohne eigene Nachricht. Bei 5 s Countdown (erstes Rennen) laufen zwei Ringe mehr, die Blende schließt sich erst 3 s vor dem Start. Nach einer Pause mitten im Rennen gibt es beides nicht.
  - **„Weniger Bewegung“** (prefers-reduced-motion): kein Ring, und die Blende wandert nicht. Der Tisch wird um die Startlinie herum sanft dunkel und wieder hell.
  - Code: `apps/client/src/game/startSign.ts` (Rechnung) und `startLayer.ts` (Zeichnung).
- **Sieg (Lichtwelle):** Ein Ring aus Licht in der Farbe des Siegers startet dort, wo der Sieger über die Ziellinie gefahren ist, und läuft einmal über den ganzen Tisch.
  - **Zeitpunkt:** erst wenn das Rennen für alle vorbei ist (alle im Ziel oder die 20 s nach dem ersten Zieleinlauf sind um), 0,6 s nachdem „FINISH“ erscheint. Vorher fahren andere noch, und Licht über der Strecke würde sie stören. Die Welle ist fertig, bevor die Gleiter zum Ergebnis überblenden (8.5).
  - **Eine Welle, nicht sechs:** Der Server schickt mit dem Ergebnis das Ende des Rennens in Server-Zeit (`endedAt`). Jedes Gerät rechnet daraus in jedem Bild den Radius aus, in mm auf dem Tisch. Darum läuft der Ring ohne Sprung von Gerät zu Gerät und braucht auch für die Gehäuseränder seine Zeit (6.4). Kommt das Ergebnis auf einem Gerät später an, steigt es an der richtigen Stelle ein.
  - **Tempo:** 170 mm/s, die ganze Welle dauert je nach Größe des Tisches 1,3 bis 2,6 s. Vorne eine helle Kante, dahinter ein 70 mm langer, weicher Schein. Die Punkte an den Kurven leuchten auf, wenn die Kante darüberläuft.
  - **Text:** Unter „FINISH“ steht auf allen Geräten „Kim gewinnt“ in der Farbe des Siegers, dazu „Die Zeit ist um“, wenn nicht alle im Ziel sind. Ist niemand im Ziel, gibt es keine Welle.
  - **„Weniger Bewegung“** (prefers-reduced-motion): Nichts läuft. Der ganze Bildschirm wird in derselben Zeit einmal sanft in der Farbe des Siegers heller und wieder dunkel.
  - **Ältere Handys:** Der Ring ist ein einziges Netz mit einem Farbverlauf, die Grafikkarte zeichnet ihn in einem Aufruf. Code: `apps/client/src/game/winWave.ts` (Rechnung) und `waveLayer.ts` (Zeichnung).

### 8.4 Anzeigen (HUD)

Möglichst wenig, damit die Strecke im Mittelpunkt bleibt. Jedes Handy zeigt nur Informationen zum eigenen Auto. Seit Dezember 2026 gilt Entwurf B „Tacho“ mit dynamischer Lage (aus fünf Entwürfen gewählt):

- **Tacho:** ein runder Tacho, 136 px groß. Der äußere Bogen zeigt die Geschwindigkeit in Spielerfarbe, die Zahl in der Mitte die km/h. Die Skala geht bis 650 km/h, ein Strich alle 100 km/h. Ein weißer Strich markiert die Höchstgeschwindigkeit des eigenen Gleiters. Ist der Gleiter angeschlagen, liegt zwischen der verringerten und der normalen Höchstgeschwindigkeit ein bernsteinfarbener Bereich.
- **Rutschanzeige:** der innere Bogen des Tachos, in Spielerfarbe, beim Rutschen rot (vorher ein Balken unter der Rundenzeit).
- **Schild:** in der Lücke unten im Tacho ein Schild-Symbol pro Schildpunkt, wie in der Lobby (8.9). Ein voller Punkt ist ein gefülltes Schild in Spielerfarbe, ein verlorener nur ein Umriss. Ist der Gleiter angeschlagen, sind die Umrisse bernsteinfarben und blinken, und unter dem HUD steht „Angeschlagen · Reparatur 1/2“ (in der schmalen Form „Rep. 1/2“).
- **Neben dem Tacho:** Platz groß („P2/3“), darunter Runde („Runde 3/5“, in der letzten Runde „Letzte Runde“) und Rundenzeit. Nach jeder Runde steht dort 1,6 s lang die Zeit dieser Runde, grün bei neuer Bestzeit. Die Bestzeit selbst steht nicht mehr im Rennen, nur im Ergebnis. Auch die Zahl der Abflüge steht nur im Ergebnis.
- **Platz:** Wer im Ziel ist, steht vorn, in der Reihenfolge der Zieleinfahrt. Die anderen folgen nach gefahrener Strecke.
- **Hintergrund:** Nur der Tacho hat einen dezenten dunklen Hintergrund. Die Texte haben einen Schatten, keinen Kasten.
- **Eigene Farbe** (seit M1-Test): Ein dünner leuchtender Rahmen in Spielerfarbe am Bildschirmrand, über dem Tacho ein Farbpunkt mit dem eigenen Namen. Im Countdown leuchtet der Rahmen stärker und pulsiert, unter der Zahl steht „Du bist Blau“ (bzw. Orange, Grün, Gelb, Rot, Rosa). Die Zahl steht über oder unter dem HUD, wo mehr Platz ist, bei quer liegenden Handys neben dem HUD. Läge sie dort über der Startlinie, rückt sie an die nächste freie Stelle. Vor dem Start ist das HUD selbst auf 25 % abgedunkelt, weil dort nur Nullen stehen. Die eigene Spur leuchtet in der Spielerfarbe.
- **Im Ziel** steht im HUD statt der Runde, nie mitten auf dem Bildschirm, damit die Strecke für die anderen frei bleibt. Die letzte Rundenzeit bleibt stehen.

**Dynamische Lage:** Das HUD sucht sich auf jedem Handy eine Stelle, an der keine Strecke ist. Die Strecke zählt bis zum Rand des Gehwegs (halbe Straßenbreite plus 3 mm, auf einer verkleinerten Strecke weniger), dazu 4 px Abstand, 10 px zum Bildschirmrand und die Safe Area (Notch, Home-Leiste). Es gibt drei Formen, in dieser Reihenfolge:

1. **Breit** (276 × 182 px): Tacho links, Platz, Runde und Zeit rechts daneben.
2. **Schmal** (146 × 228 px): Tacho oben, darunter Platz und Zeit, dann die Runde. Passt zum Beispiel in die Innenfläche einer Kurve.
3. **Klein** (146 × 78 px): nur wenn nichts anderes passt. Ein Kasten mit Hintergrund, Platz, Runde, km/h, Schild und Rutschbalken, dort wo er am wenigsten Strecke verdeckt.

Die erste Form, die frei passt, kommt in die freie Fläche, die am weitesten oben links liegt. Berührt die Fläche den oberen Rand oder einen seitlichen Rand, bleibt das HUD an diesem Rand, sonst steht es in der Mitte der Fläche. Das Spiel rechnet die Lage neu, wenn sich Größe oder Drehung des Bildschirms ändern, nicht in jedem Bild. Im Code: `placeHud` in [`apps/client/src/game/hud.ts`](apps/client/src/game/hud.ts), ein Raster aus 6-px-Zellen mit Summentabelle.

**km/h:** Die Gleiter sind im Maßstab **1:450** gebaut. Ein Gleiter von etwa 10 mm ist dann ein Fahrzeug von etwa 4,5 m, eine Spur von 6 bis 10 mm ist 2,7 bis 4,5 m breit. km/h = mm/s × 450 × 3,6 / 1000 = **mm/s × 1,62**. Der Shuriken (340 mm/s) fährt so höchstens 551 km/h, die Gleiter liegen zwischen 512 km/h (Antares) und 603 km/h (Stiletto, Hammerhead). Angeschlagen sind es 10 % weniger. Auf einer verkleinerten Strecke (7.6) sind Gleiter und Tempo um denselben Faktor kleiner, die km/h bleiben gleich: km/h = mm/s ÷ Zoom × 1,62. Die Zahl ist Show für die Nachtstadt, die Simulation rechnet weiter in mm/s.

### 8.5 Menüs und Lobby (Vue)

**Regel seit M1-Test:** Die Lobby passt immer ohne Scrollen auf ein Display, auch auf kleinen Handys (getestet mit 360 × 640 CSS-Pixeln). Die Vorschau der Strecke nimmt den freien Platz, Texte sind kurz.

In der Lobby kann man seinen Namen jederzeit ändern: auf das Namensschild tippen, schreiben, mit dem X oder „Fertig“ auf der Tastatur schließen. Das ist wichtig, weil Link und QR-Code die Startseite überspringen. Zum Schreiben gehört dem Namen der ganze Bildschirm (`NameEdit.vue`): der eigene Gleiter auf seiner Lichtspur, darunter der Name so groß, wie er in die Breite passt, und die Zahl der Zeichen. Alles steht in dem Teil des Bildschirms, den die Tastatur frei lässt (`visualViewport`, `keyboard.ts`), schon bevor sie kommt, damit nichts springt. Bei wenig Höhe (Handy quer) stehen Gleiter und Name nebeneinander. Der Name gilt sofort für alle und wird für den nächsten Raum gespeichert. Ein leeres Feld lässt den Namen, wie er war.

**Karten-Lobby (Dezember 2026, Entwurf A1 aus zwei Runden mit sieben Vorschlägen):** Die Karte ist das Wichtigste und bekommt den freien Platz. Alles, was man nicht vor jedem Rennen braucht, liegt hinter den drei Punkten.

```
  Raum 59NB  [Einladen] ...
  +--------(Easy)---------+  Schwierigkeit auf dem Rahmen
  | Runden 3 [5] 8 (Stift)|  Zahl der Runden, Strecke einstellen
  |      +----+----+      |
  |      |Kim |Mika|      |  Karte: wischen für andere Strecken
  |      +----+----+      |
  |      |Jo  |Rob.|      |
  |      +----+----+      |
  | [o] [8] [O] [S] [C] [ |  Streckenleiste: alle Strecken als Bild
  +-----------------------+
  +------(Kim Stift)------+  Namensschild auf dem Rahmen
  | Gleiter wechseln      |  Karte mit dem eigenen Gleiter
  +-----------------------+
  [ Rennen starten ][Pokal]  Einzelrennen oder Grand Prix
```

- **Oben** der Raumcode, die Taste **„Einladen“** (QR-Code mit Link) und die drei Punkte. Ist der Raum mit sechs Geräten voll, fehlt „Einladen“.
- **Karte** (`LobbyMap.vue`): die Geräte, wie sie auf dem Tisch liegen, mit der Strecke. Gleiter und Name jeder Person stehen in ihrem Gerät neben der Fahrbahn (`labelSpot`). In einer Linie aus schmalen Geräten stehen sie darüber, bei sehr kleinen Geräten steht nur der Name. Ein Tipp auf ein Gerät wählt diese Kachel (6.2). Art der Strecke, Länge und Nummern der Geräte stehen nicht mehr da.
- **Rahmen um die Karte** (`TrackCard.vue`, seit Dezember 2026, Entwurf 4 von vier Vorschlägen): Alles, was zur Strecke gehört, liegt in einem Rahmen: oben links die Zahl der Runden, oben rechts der Stift, in der Mitte die Karte, darunter die Streckenleiste. Auf der oberen Rahmenlinie, halb drinnen und halb draußen, steht, wie schwer die Strecke ist: „Easy“ (grün), „Medium“ (gelb) oder „Hard“ (rot), siehe 7.8. So verdeckt das Label nie einen Namen auf der Karte.
- **Streckenleiste** (`TrackStrip.vue`): Sind alle Geräte verbunden, sieht der Host unter der Karte alle Strecken, die passen, als kleine Bilder. Zuerst kommen alle leichten, dann die mittleren, dann die schweren (7.8), ein Strich unter jedem Bild hat die Farbe der Schwierigkeit. Ein Tipp springt direkt zu einer Strecke. Die gewählte ist hervorgehoben und rückt in die Mitte der Leiste. Passen nicht alle Bilder nebeneinander, lässt sich die Leiste schieben. Der Server schickt die Bilder mit der Lobby (`trackPicture`, zusammen höchstens etwa 6 KB). Die anderen Geräte sehen nur die gewählte Strecke. Passt nur eine Strecke, gibt es keine Leiste.
- **Strecke wechseln durch Wischen:** Ein Wisch über die Karte führt zur nächsten (nach links) oder vorherigen Strecke (nach rechts, `swipe.ts`). Beim Wischen folgt die Karte dem Finger, die neue Strecke kommt von der anderen Seite herein. Am Rechner geht es auch mit gezogener Maus, mit den Pfeiltasten und mit zwei Fingern auf dem Trackpad. Pfeile neben der Karte, Punkte darunter und einen Hinweis auf das Wischen gibt es nicht mehr, denn die Leiste zeigt, dass es mehr Strecken gibt.
- **Zahl der Runden** (`LapPicker.vue`): Oben links im Rahmen wählt der Host mit drei Tasten ein kurzes, mittleres oder langes Rennen: 3, 5 oder 8 Runden (`LAP_CHOICES`), am Anfang 5. Die anderen sehen dort nur die gewählte Zahl. Sie gilt auch für Revanche und nächste Strecke. In der Simulation dauert eine Runde je nach Strecke 2 bis 14 s, im Mittel gut 6 s. Ein Rennen ohne Abflug dauert damit im Mittel etwa 20 s, 30 s oder 50 s, auf den größten Anordnungen (6 iPads) bis etwa 40 s, 70 s oder 110 s. Im langen Rennen liegen die Autos weiter auseinander, darum haben die anderen nach dem ersten Zieleinlauf 4 s pro Runde, mindestens 20 s (`finishGraceMs`).
- **Strecke einstellen** (`TrackSettings.vue`): Oben rechts im Rahmen sitzt ein runder Knopf mit einem Stift. Es gibt ihn nur einmal, auch bei sechs Geräten. Nur der Host sieht ihn. Die anderen sehen jede Änderung sofort auf ihrer Karte. Das Menü legt sich von unten über die Lobby (Handy quer: von rechts), die Karte dahinter behält ihre Größe. Es geht mit dem X oder einem Tipp daneben zu. Jedes Element hat eine Kachel mit Name, kurzem Text und einem bewegten Bild (`ElementPicture.vue`) im Aussehen des Rennens: In der Steilkurve liegt die Fahrbahn schräg (Blick leicht von der Seite), auf der Kreuzung stoßen zwei Gleiter zusammen, auf der Brücke fährt einer über den anderen. Ein Tipp auf die Kachel schaltet das Element an oder aus. Aus heißt: grau und ohne Bewegung. Mit „weniger Bewegung“ stehen alle Bilder still. Sind die Geräte noch nicht verbunden, gibt es im Menü auch „Andere Strecke“.
- **„Jetzt verbinden“** (6.5) steht für alle groß unter der Karte, solange noch nicht alle Geräte verbunden sind. Danach liegt es als „Geräte neu verbinden“ hinter den drei Punkten.
- **Nachbarn am Rand:** Der Rand zu einem Nachbarn leuchtet in dessen Farbe und trägt seinen Namen, genau auf dem Stück, an dem er liegt. Liegen zwei Geräte an derselben Kante, hat jedes seinen eigenen Abschnitt (`edgeSpans`).
- **Namensschild und Karte mit dem eigenen Gleiter** (`PlayerCard.vue`, seit Dezember 2026, Entwurf 4 von vier Vorschlägen): Der eigene Name sitzt mit einem Stift als Schild auf der oberen Rahmenlinie der Karte, halb drinnen und halb draußen wie „Easy“ bei der Strecke. Das Schild ist 46 px hoch, vorher war der Name nur eine kleine Zeile in der Karte und schwer zu treffen. Ein langer Name ist etwas kleiner geschrieben, damit er ganz auf das Schild passt. Ein Tipp auf das Schild ändert den Namen, ein Tipp auf die Karte darunter („Gleiter wechseln“) öffnet die Auswahl aller Gleiter (8.8). Die Auswahl bleibt nach einer Wahl offen (man kann mehrere Gleiter anhören) und geht mit dem X oder einem Tipp daneben zu. Jedes Menü von unten ist höchstens so hoch wie der Bildschirm, die Taste zum Schließen steht oben, der Rest kann scrollen (auch auf dem iPad ganz sichtbar).
- **Ganz unten der Start** des Hosts (`StartButtons.vue`, gewählt aus vier Entwürfen): groß und türkis „Rennen starten“ für ein Einzelrennen auf der gewählten Strecke, daneben klein in Magenta der Knopf mit dem Pokal für den **Grand Prix** (4.5). Allein oder mit nur einer passenden Strecke gibt es keinen Grand Prix, dann fehlt der Pokal. Die anderen sehen, wer das Rennen startet.
- **Hinter den drei Punkten** (`LobbyMenu.vue`): „Geräte neu verbinden“, „Anleitung“, Vollbild, Ton, „Lautstärke angleichen“ (8.10) und „Raum verlassen“ (mit Rückfrage). Nach „Raum verlassen“ bleibt die Startseite, auch nach dem Neuladen und wenn man über Link oder QR-Code gekommen ist. Nur ein Neuladen in der Lobby oder ein Verbindungsabbruch führt zurück in denselben Raum.
- **Anleitung** (`GuideView.vue`): Vier kurze Schritte mit Bild erklären das Spiel: allein oder zusammen fahren, was ein Gleiter ist, Gas geben (drücken und loslassen, egal wo auf dem eigenen Gerät), Kurven und Ziel. Alle können sie öffnen, nicht nur der Host.
- **Schließen:** Jedes Menü hat oben rechts denselben runden Knopf mit einem X (`CloseButton.vue`), auch „Geräte verbinden“, der Name, der QR-Code, „Lautstärke angleichen“ (während der Messung bricht das X sie ab), der Vollbild-Hinweis auf dem iPhone und das Debug-Panel. „Fertig“, „Speichern“ oder „Schließen“ gibt es nicht: Jede Änderung gilt sofort, der Name beim Schließen.
- **Handy quer:** links der Rahmen mit der Karte, rechts alles andere. Die Streckenleiste steht dann als Spalte links neben der Karte, so behält die Karte ihre Höhe.
- **Startseite quer:** links das Logo, rechts die Eingabefelder. Hoch und quer passt alles ohne Scrollen auf den Bildschirm, auf niedrigen Bildschirmen ist das Logo kleiner (`StartScreen.vue`).

- Gleicher Stil: dunkler Hintergrund, leuchtende Spielerfarben, schlanke, gut lesbare Schrift.
- Raumcode groß und gut abtippbar (4 Zeichen, ohne verwechselbare Zeichen wie 0/O, 1/I).
- **Logo (Dezember 2026):** Zwei Gleiter rauschen auf zwei schrägen Bahnen aneinander vorbei, jeder mit seiner Lichtspur: oben in Türkis nach rechts oben, unten in Magenta nach links unten. Quer darüber der Schriftzug „NightLane“ (Saira Bold Italic, als Pfad im Code, also ohne Webfont), darunter klein „race across screens“. Code: `apps/client/src/ui/NightLaneLogo.vue`.
  - **Animiert nur auf der Startseite.** Beim ersten Öffnen der App fliegen die Gleiter von außen herein und kreuzen sich in der Mitte, dann erscheinen Schriftzug und Untertitel (zusammen etwa 1,4 s). Danach schweben die Gleiter leicht, an den Antrieben flackert eine kleine Flamme, und schwache Lichtpulse laufen die Spuren entlang. Alle 10 s fliegt das Paar hinaus und das nächste kommt herein: Stiletto und Shuriken, Mosquito und Hammerhead, Nightjar und Redeye, Neptune und Pollux, Dragonfly und Antares. Jeder Antrieb zieht eine eigene Spur, Gleiter mit zwei Antrieben also zwei. Zurück auf der Startseite gibt es kein neues Intro. Mit „weniger Bewegung“ (prefers-reduced-motion) steht das Logo still.
  - **Statisch überall sonst:** App-Symbol und Browser-Tab (`public/icon.svg`, PNGs und ein Symbol für runde Masken) und in der Mitte des QR-Codes beim Einladen. Der QR-Code hat dafür Fehlerkorrektur H und bleibt lesbar. Seine weiße Fläche hat runde Ecken. Der Rand um den Code ist überall mindestens 4 Module breit, auch an den Ecken.
  - **Überblendung mit den Gleitern:** Wenn ein Rennen startet und wenn nach dem Rennen das Ergebnis kommt, rauschen Stiletto und Shuriken schräg über den ganzen Bildschirm aneinander vorbei (etwa 0,9 s). Während sie sich kreuzen, blendet der neue Bildschirm über den alten ein. Die Strecke läuft dabei weiter, bis sie ganz verdeckt ist. Alle anderen Wechsel (Lobby, Verlassen, Verbindung) bleiben ein harter Schnitt. Mit „weniger Bewegung“ fliegt nichts, und der Wechsel ist ebenfalls ein Schnitt. Code: `apps/client/src/ui/GliderSwoosh.vue` und `NetApp.vue`.
  - **Link-Vorschau:** Geteilte Links, auch Einladungen in einen Raum, zeigen in Messengern ein Vorschaubild: das Logo über einer Rennstrecke, die über vier Handys läuft (`apps/client/public/og-image.jpg`, 1200 × 630, unter 300 KB für WhatsApp). Titel und Text stehen als Open-Graph- und Twitter-Angaben in `apps/client/index.html`. Das Logo steht in der Mitte, damit es auch quadratisch beschnitten ganz zu sehen ist. Die Dienste laden das Bild nur über eine absolute Adresse. Deshalb steht die Adresse unseres Servers in `index.html`, ein anderer Server setzt seine eigene mit `PUBLIC_URL` (docs/ENTWICKLUNG.md, Deploy).
- Hoher Kontrast für Texte, damit die Lobby auch in heller Umgebung lesbar ist.

### 8.6 Sound

Alle Töne entstehen live mit der Web Audio API. Keine Audiodateien, kein Lizenzthema. Der Sound ist früh eingebaut, damit er auf echten Handys getestet werden kann. Der Code liegt in `apps/client/src/audio`, getrennt vom Rest des Clients.

- **Ton dort, wo der Gleiter ist:** Jedes Handy spielt die Gleiter, die gerade auf seinem Bildschirm fahren, mit ihrem Antrieb, Rutschen, Kreuzung, Abflug, Zusammenstoß, Runde und Ziel. Fährt ein Gleiter zum nächsten Handy, wandert sein Ton mit: Über 24 mm an der Bildschirmkante blenden die beiden Handys mit gleicher Leistung über (12 mm vor und 12 mm hinter der Kante). Alle Handys rechnen alle Gleiter (7.4), darum braucht das keine Nachrichten. Ein Abflug klingt auf dem Handy, wo der Gleiter die Spur verlässt, und auf dem, wo er aufschlägt. Startampel und FINISH spielen alle Handys. Die Vibration beim Rutschen und beim Abflug bleibt beim eigenen Handy. Ein Gerät ohne eigenen Ausschnitt spielt keine Gleiter. Im Solo-Modus auf einem Gerät ist nur der eigene Gleiter zu hören.
- **Antrieb:** Kein Automotor, sondern eine elektrische Schwebeturbine: zwei leicht verstimmte Oszillatoren durch einen resonanten Tiefpass, darüber ein Turbinen-Pfeifen, Luftrauschen ab mittlerem Tempo und ein leichtes Pulsieren beim Schweben. Tonhöhe und Pfeifen folgen dem Tempo, mit Gas wird der Klang heller und lauter. Im Stand summt der Gleiter leise. Die Stimme gehört zum Gleiter, den die Person in der Lobby wählt. Beim Wählen spielt das Handy kurz den Antrieb des Gleiters an.
- **Eine eigene Stimme pro Gleiter** (8.8), passend zu Form und Gewicht (8.9). Je schwerer, desto tiefer: Die Reihenfolge der Grundtöne ist immer die Reihenfolge der Gewichte, vom Mosquito (113 Hz) über den Shuriken (88 Hz) bis zum Neptune (42 Hz). Mit den neuen Werten vom 22. Dezember 2026 klingen Pollux (vorher 68, jetzt 97 Hz), Shortcut (96, jetzt 108 Hz) und Dragonfly (102, jetzt 110 Hz) höher als vorher. Dazu hat jeder Gleiter einen eigenen Charakter:

  | Gleiter | Klang |
  |---|---|
  | Stiletto | hoch und sauber wie eine kleine Düse |
  | Pollux | zwei Motoren, die gegeneinander schweben (starke Schwebung), leichtes Wummern |
  | Nightjar | weich und breit, wummert leicht |
  | Redeye | warm, mit viel Luftrauschen |
  | Neptune | am tiefsten, grollt und wummert |
  | Shuriken | klingt wie eine Glocke (Maßstab) |
  | Mosquito | zu kleiner Gang: dreht früh hoch und kreischt, oben flattert die Tonhöhe |
  | Hammerhead | schwer, langsames tiefes Wummern |
  | Antares | rattert wie loses Blech |
  | Shortcut | schneidendes Pfeifen |
  | Dragonfly | sirrt wie die Rotoren einer Renn-Drohne |

  Dafür hat der Antrieb drei zusätzliche Schichten, die nur die Gleiter bekommen, die sie brauchen: **Wummern** (ein Sägezahn eine Oktave unter dem Grundton, gesättigt, damit ein Handylautsprecher ihn als grollende Impulse spielt, mit einem langsamen, tiefen Puls), **zu kleiner Gang** (die Drehzahl steigt schon bei wenig Tempo, eine verzerrte Kopie des Grundklangs wird mit der Drehzahl lauter, nahe der Höchstgeschwindigkeit flattert die Tonhöhe mit 13 Hz wie an einem Begrenzer) und **Rattern** (Rauschen, das der Puls als Rechteck ganz an- und ausschaltet). Ein hackender Puls (Rechteck oder Sägezahn) bleibt auch bei Tempo tief, ein weicher Puls wird mit dem Tempo flacher.
- **Handy-Lautsprecher** spielen unter etwa 300 Hz kaum etwas. Die Tonhöhe ist darum vor allem über die Obertöne und das Pfeifen zu hören.
- **Rutschen:** Gleiter haben keine Reifen. Statt Quietschen kreischen und schaben die Stabilisatoren, die Lautstärke folgt der Rutschanzeige. Ab 70 % kommt ein Warnpiepen, das mit der Anzeige schneller wird.
- **Abflug („Energie-Kollaps“):** Das Schwebefeld fällt mit einem fallenden „Pwoow“ aus (zwei verstimmte Sägezähne durch einen resonanten Tiefpass), nach 0,33 s kommt der Aufprall mit tiefem Schlag und Grollen, im selben Moment wie die Funken im Bild. Danach brummt die Elektronik in drei immer kürzeren Stößen aus. Nach der Abflug-Pause ein kurzer steigender Ton, wenn der Gleiter wieder auf der Spur steht. Der tiefe Schlag läuft durch eine weiche Sättigung, damit auch ein Handylautsprecher ihn spielt. Die erste Fassung mit Funkenknistern und Zischen klang zu sehr nach Bratpfanne. Aus fünf Varianten im Klanglabor wurde diese gewählt.
- **Zusammenstoß in der Kreuzung („Stromschlag“):** Im Moment der Berührung schließen die Schwebefelder kurz, ein tiefes, zerhacktes „Brzzt“. Danach kommt der Aufprall wie beim Abflug. Der Flug vor dem Aufprall ist dann auf ein Viertel leiser, sonst deckt er den Zusammenstoß zu. Das Klanglabor schreibt „Zusammenstoß in der Kreuzung“ statt „Abflug“ ins Protokoll.
- **Kreuzung:** kurzes Rauschen mit hellem Ton beim Durchfahren, lauter bei mehr Tempo.
- **Startampel:** Piepen bei 3, 2 und 1, höherer und längerer Ton beim Start. Ein Piepen, das nach einem langen Frame mehr als 0,3 s zu spät käme, fällt weg, damit nie zwei Töne zusammen kommen.
- **Aufheulen an der Startampel:** Wer im Countdown Gas gibt, lässt seinen Gleiter im Stand aufheulen, wie ein Auto an der Ampel. Kein eigener Klang, sondern der Antrieb des Gleiters: Tonhöhe und Pfeifen drehen in etwa 0,2 s hoch, bis auf den Klang von 80 % Tempo, nach dem Loslassen fallen sie in etwa 0,45 s wieder ab. Hält man das Gas, flattert der Ton leicht wie an einem Drehzahlbegrenzer. Luftrauschen gibt es dabei nicht, der Gleiter fährt ja nicht. Zu hören ist das wie der Antrieb auf dem Handy, wo der Gleiter steht. Die anderen Handys kennen das Gas, weil der Server jedes Drücken und Loslassen sofort an alle schickt. Mit dem Start geht das Aufheulen in den normalen Antrieb über.
- **Runde:** zwei Glockentöne, bei neuer Bestzeit vier, vor der letzten Runde ein eigener Ton.
- **Ziel:** Arpeggio mit Akkord, auf Platz 1 größer. Ein Gleiter im Ziel blendet seinen Antrieb in 1,5 s weich aus, damit man nur noch die Gleiter hört, die fahren. Sind alle im Ziel, kommt zum „FINISH“ ein Anschwellen und ein tiefer Akkord.
- **Menüs und Lobby:** leise Klicks für Tasten, ein Doppelton für die Kachelwahl, ein steigender Ton für „Raum erstellen“ und „Rennen starten“, ein fallender für „Raum verlassen“.
- **Lautstärke angleichen:** im Menü der Lobby, ein Gerät misst mit dem Mikrofon, jedes Gerät zeigt „lauter“ oder „leiser“ (8.10).
- **Ton an und aus:** Lautsprecher-Symbol oben rechts in Startseite und Ergebnis, in der Lobby im Menü hinter den drei Punkten (im Rennen nicht, dort ist der ganze Bildschirm das Gaspedal). Im Debug-Panel zusätzlich Lautstärke gesamt, Antrieb, Effekte und Menü-Klicks. Die Werte bleiben auf dem Gerät.
- **Klanglabor** (`?soundlab`): alle Töne zum Durchhören, ein kleines Rennen über drei virtuelle Handys mit der echten Simulation, Regler für die Stimme der Gleiter (auch Wummern, zu kleiner Gang, Rattern und die Form des Pulses) und „Werte kopieren“. Unter „Gleiter vergleichen“ spielt jede Taste den Antrieb eines Gleiters, kurz im Stand, mit Vollgas und beim Loslassen, „Alle nacheinander“ spielt alle elf. Unter „Ton“ wählt man, was man hört: nur den eigenen Gleiter, beide Gleiter, oder was Handy 1, 2 oder 3 spielt. Im Countdown heulen die Bots auf. Mit Fahrer „Ich“ heult der eigene Gleiter auf, solange man GAS hält. Gute Werte trägt man in `GLIDER_VOICES` in `apps/client/src/audio/drive.ts` ein.
- **Atmosphäre (optional, später):** leises Stadtrauschen im Hintergrund, nur auf dem Gerät des Hosts.

### 8.7 Hinweis zur Helligkeit

Ein dunkles Design spart auf OLED-Displays Akku. Gleichzeitig muss die Strecke auch bei Tageslicht gut sichtbar sein. Darum: Fahrbahn und Bordsteine nicht zu dunkel, Autos und Lichtspuren mit hohem Kontrast, und in der Lobby der Hinweis, die Displayhelligkeit hochzudrehen.


### 8.8 Fahrzeuge: elf Gleiter

Statt eines einzigen Autos gibt es **elf verschiedene Fahrzeuge** zur Wahl, also mehr Formen als Spieler. Es sind keine klassischen Autos, sondern flache **Gleiter**, die knapp über der Straße schweben. Das passt zur Nachtstadt und zu den Lichtspuren.

**Inspiration und Abgrenzung:** Die Stimmung erinnert an Rennszenen aus Science-Fiction-Filmen: schnelle, schwebende Renner mit leuchtendem Antrieb. NightLane übernimmt nur dieses Genre-Gefühl. Alle Formen sind eigene Entwürfe. Es werden keine Fahrzeuge aus Filmen oder Spielen nachgebildet, und es gibt keine Namen aus Filmen.

**Gemeinsame Regeln:**

- **Eigenschaften:** Jeder Gleiter hat eigene Werte für Gewicht, Höchstgeschwindigkeit, Grip und Schild (8.9).
- **Gleiche Größe:** etwa 10 × 5 mm, damit die Spuren und die Kreuzungsflächen für alle gleich passen. Ein Test prüft, dass jede Form höchstens 11 × 5,4 mm groß ist.
- **Klare Silhouetten statt Details:** Jede Form muss bei 10 mm Größe und in voller Fahrt sofort an ihrem Umriss erkennbar sein. Flache Formen, eine Hauptfarbe (Spielerfarbe), Flossen und Facetten in einem dunkleren Ton der Spielerfarbe, ein dunkles Cockpit, keine Texturen.
- **Licht:** vorne der Scheinwerferkegel, hinten der Antrieb als heller Punkt oder Streifen. Beim Gasgeben leuchtet der Antrieb heller. Aus dem Antrieb kommt die Lichtspur. Ein weicher dunkler Schatten unter dem Fahrzeug zeigt, dass es schwebt.
- **Abstand zur Spurlinie (Dezember 2026):** Die Linie hat dieselbe Farbe wie der Gleiter, darum muss sich die Form von ihr lösen. Der Schatten liegt über der Straße und unter der Lichtspur und blendet die Linie rund um den Gleiter aus. Die Linie ist 0,9 mm breit (fremde Spuren 0,45 mm) und wird auf einer verkleinerten Strecke mit dem Faktor schmaler, wie die Gleiter. Jeder Rumpf ist mindestens 1,5-mal so breit wie die eigene Linie (ein Test prüft das). Stiletto und Mosquito haben dafür einen breiteren Rumpf und hellere Flossen bekommen. Vorher hoben sich nur 41 bis 57 % ihres Umrisses ab, jetzt 98 %. Im Logo behalten beide die schlanke Form.
- **Effekte wie bisher:** Beim Rutschen wackelt der Gleiter, beim Abflug dreht er sich und fliegt tangential raus.
- **Wahl in der Lobby:** Ein Tipp auf die Karte mit dem eigenen Gleiter („Gleiter wechseln“) öffnet das Menü „Gleiter wählen“ (seit Dezember 2026, Entwurf F aus zwei Runden mit sechs Vorschlägen). Oben steht eine Kachel mit dem gewählten Gleiter: zuerst der Name groß, darunter die Rolle in der Farbe ihrer Gruppe, dann der Gleiter groß in der Spielerfarbe auf seiner Lichtspur und darunter seine Werte (8.9). Darunter stehen alle elf Gleiter als kleine Tasten, in Gruppen nach ihrer stärksten Eigenschaft: **Beschleunigung** (Mosquito, Dragonfly, Shortcut), **Tempo** (Stiletto, Hammerhead, Redeye), **Grip** (Antares, Nightjar), **Schild** (Neptune, Pollux) und **Ausgewogen** (Shuriken). Jede Gruppe hat eine eigene Farbe (Gelb, Rot, Türkis, Violett, Weiß) als Punkt vor ihrem Namen und als Strich oben auf jeder Taste. Die Gleiter auf den Tasten sind grau, nur der gewählte hat die Spielerfarbe. So sieht die Auswahl nicht einfarbig aus. Die Gruppen sind eine feste Liste und ändern sich nicht, wenn sich Werte ändern. Das Menü passt ohne Scrollen auf Handys ab 320 × 568 und auf das iPad. Liegt ein Handy quer, stehen Kachel und Tasten nebeneinander. Antippen wählt. Mehrere Personen dürfen dieselbe Form wählen, die Farbe unterscheidet sie. Ohne Wahl bekommt jede Person die Form mit der Nummer ihrer Farbe, also eine der ersten sechs der Liste. Das Gerät merkt sich die Wahl für den nächsten Raum.

**Die elf Formen** (Draufsicht, Nase in Fahrtrichtung):

| Nr. | Name | Form | Licht |
|---|---|---|---|
| 1 | **Stiletto** | Langer, spitzer Dorn mit zwei gepfeilten Deltaflossen hinten. | Ein Scheinwerfer an der Spitze, langer Antriebsstreifen auf dem Rücken. |
| 2 | **Pollux** | Zwei schlanke Rümpfe, dazwischen eine eigene Cockpit-Kapsel an zwei dünnen Stegen. | Zwei Scheinwerfer, zwei Antriebe, zwei Lichtspuren. |
| 3 | **Nightjar** | Halbmond mit den Spitzen nach hinten, Cockpit vorne. | Zwei Antriebe an den Spitzen, die zwei weit auseinanderliegende Lichtspuren ziehen. |
| 4 | **Redeye** | Runder Kopf mit großer Kuppel, spitzer Schweif mit zwei kleinen Leitwerken. | Zwei Scheinwerfer, ein Antrieb am Schweif. |
| 5 | **Neptune** | Drei Zinken nach vorne, breites Heck. | Drei Scheinwerfer an den Zinken, zwei Antriebe. |
| 6 | **Shuriken** | Lang gestreckter, vierzackiger Stern mit dunklen Facetten. | Scheinwerfer an der Spitze, kleine Positionslichter an den Seitenspitzen. |
| 7 | **Mosquito** | Der kleine Bruder des Stiletto: noch schlanker, lange Federflossen wie bei einem Dartpfeil, kleine Entenflügel vorne. | Wie beim Stiletto. |
| 8 | **Hammerhead** | Schlanker Rumpf mit breitem Querbalken vorne. | Zwei Scheinwerfer ganz außen am Balken, ein großer Antrieb. |
| 9 | **Antares** | Ovaler Rumpf, vorne zwei Zangen mit nach innen gebogenen Spitzen und einer breiten Lücke dazwischen. | Scheinwerfer an den Zangenspitzen. |
| 10 | **Shortcut** | Asymmetrisch: schmaler Rumpf auf einer Seite, eine geschwungene Klinge auf der anderen. | Ein Scheinwerfer, zwei Antriebe (Rumpf und Klingenspitze). |
| 11 | **Dragonfly** | Schmaler Mittelrumpf, an schrägen Streben vier spitze Schwebe-Gondeln. Wirkt wie eine Renn-Drohne. | Scheinwerfer an den vorderen, Antriebe an den hinteren Gondeln. |

Die Formen sind als Vektorpfade in [`apps/client/src/game/vehicles.ts`](apps/client/src/game/vehicles.ts) festgelegt (Einheit 0,1 mm) und im Spiel gezeichnet. Der Server prüft nur die Nummer (`VEHICLE_COUNT`) und schickt jedem Gerät den Gleiter jeder Person. Im Debug-Modus lassen sich alle Formen ansehen, z. B. mit `?debug=6&gleiter=7,8,9,10,11,1`.

**Wie die Auswahl entstanden ist** (mit den Namen von damals)**:** Die erste Skizze hatte sechs Formen. Davon gefielen nur Nadel und Zwilling, Pfeil, Rochen, Ring und Keil sind rausgeflogen. In der zweiten Runde gab es von der Nadel und vom Zwilling je zwei Varianten und acht neue Formen. Beide Nadeln sind geblieben, die zweite wurde zur Feder (heute Mosquito). Vom Zwilling blieb die Variante mit Cockpit-Kapsel und Stegen. Alle acht neuen Formen sind dabei.

**Namen:** Seit dem 21. Dezember 2026 haben die Gleiter englische Namen, ausgewählt aus fünf Namensreihen. Vorher hießen sie nach ihrer Form.

| Heute | Bedeutung | Früher |
|---|---|---|
| Stiletto | Nadeldünner Dolch | Nadel |
| Pollux | Einer der beiden Zwillingssterne | Zwilling |
| Nightjar | Nachtschwalbe, ein Vogel mit langen, spitzen Flügeln | Sichel |
| Redeye | Nachtflug (red-eye flight) | Komet |
| Neptune | Meeresgott mit dem Dreizack | Dreizack |
| Shuriken | Wurfstern | Stern |
| Mosquito | Stechmücke: winzig, spitz, laut | Feder |
| Hammerhead | Hammerhai | Hammer |
| Antares | Hauptstern im Sternbild Skorpion | Zange |
| Shortcut | Abkürzung, mit dem Schnitt (cut) im Wort | Sense |
| Dragonfly | Libelle, vier Flügel | Vierling |

### 8.9 Eigenschaften der Gleiter

**Stand: zweite Version, eingebaut am 22. Dezember 2026.** Die Werte können sich nach Tests auf echten Geräten noch ändern. Im Debug-Panel (`?debug`) sind sie pro Gleiter einstellbar, dazu die Folgen von „angeschlagen“ (Tempo, Grip, Runden bis zur Reparatur). „Werte kopieren“ gibt alle Werte als JSON aus.

**Im Code:** Die Tabelle ist `GLIDER_STATS` in [`packages/shared/src/sim/gliders.ts`](packages/shared/src/sim/gliders.ts), in der Reihenfolge der Formen. Die Werte gelten für die Standard-Physik (`DEFAULT_PARAMS`). Ändert man im Debug-Panel die allgemeinen Werte (zum Beispiel die Haftgrenze), ändern sich alle Gleiter um denselben Faktor. Der Server schickt mit dem Rennstart die Werte jedes Autos (`RaceSetup.gliders`). Schild, „angeschlagen“ und die sauberen Runden sind Teil des Zustands und des Hashs, alle Geräte rechnen sie gleich.

Jeder Gleiter hat vier Werte:

- **Gewicht** (Shuriken = 100). Alle Gleiter haben denselben Schub, darum bestimmt das Gewicht die Beschleunigung: `motorAccel = 900 × 100 / Gewicht` (mm/s²). Schwere Gleiter rollen beim Loslassen weiter: `brakeDrag = 3 × 100 / Gewicht`. Das ändert die Rundenzeit kaum, fühlt sich aber träger an. Je schwerer, desto tiefer der Antrieb (8.6).
- **Höchstgeschwindigkeit** (`maxSpeed`), 306 bis 372 mm/s. Wirkt vor allem auf langen Strecken mit vielen Geräten.
- **Grip** (Haftgrenze `grip`), 1236 bis 1400 mm/s². Wirkt vor allem auf kleinen, engen Strecken.
- **Body:** Schildpunkte, 1 bis 5.

**Body-Regel:**

- Jeder Abflug und jeder Zusammenstoß kostet einen Schildpunkt. Eine Runde ohne Abflug lädt einen Punkt nach.
- Ist der Schild leer, macht der nächste Abflug den Gleiter **angeschlagen**: Nach der normalen Pause von 1,5 s fährt er mit 10 % weniger Höchstgeschwindigkeit und 10 % weniger Grip weiter, raucht, und sein Antrieb flackert. Nach zwei Runden ohne Abflug ist er repariert, und der Schild ist wieder voll. Ein weiterer Abflug zählt die zwei Runden neu.
- Warum auch weniger Grip: Ein Gleiter, der nur langsamer fährt, fliegt auch seltener raus. In der Simulation war ein Gleiter mit Body 1 dann nicht langsamer als einer mit Body 5. Mit weniger Grip spart Body 5 einem wilden Fahrer etwa 0,5 bis 0,9 s pro Rennen.
- Verworfen: Totalschaden mit 3 s Pause und Ausfall aus dem Rennen (wer ausfällt, schaut nur noch zu).

**Werte (zweite Version):**

| Nr. | Name | Rolle | Gewicht | Beschleunigung (mm/s²) | Höchstgeschw. (mm/s) | Grip (mm/s²) | Body | Erste Version (Gewicht / Höchstgeschw. / Grip / Body) |
|---|---|---|---|---|---|---|---|---|
| 1 | Stiletto | Sprinter | 82 | 1098 | 372 | 1236 | 2 | gleich |
| 2 | Pollux | Boxer | 84 | 1071 | 310 | 1320 | 5 | 115 / 348 / 1316 / 4 |
| 3 | Nightjar | Kurvenjäger | 126 | 714 | 326 | 1348 | 4 | 120 / 332 / 1348 / 4 |
| 4 | Redeye | Nachtexpress | 108 | 833 | 368 | 1284 | 4 | 104 / 356 / 1284 / 4 |
| 5 | Neptune | Urgewalt | 156 | 577 | 352 | 1344 | 5 | 135 / 364 / 1332 / 5 |
| 6 | Shuriken | Allrounder | 100 | 900 | 340 | 1300 | 3 | gleich |
| 7 | Mosquito | Blitzstarter | 56 | 1607 | 326 | 1264 | 1 | 75 / 340 / 1252 / 1 |
| 8 | Hammerhead | Brecher | 142 | 634 | 368 | 1324 | 4 | 128 / 372 / 1316 / 4 |
| 9 | Antares | Haftwunder | 114 | 789 | 306 | 1400 | 2 | 110 / 316 / 1364 / 2 |
| 10 | Shortcut | Schlitzohr | 78 | 1154 | 350 | 1268 | 1 | 92 / 332 / 1316 / 1 |
| 11 | Dragonfly | Luftakrobat | 62 | 1452 | 310 | 1284 | 2 | 86 / 324 / 1316 / 2 |

Der Shuriken fährt mit den Standardwerten (`DEFAULT_PARAMS`).

**Warum neue Werte:** Die erste Version war ausgewogen, aber viele Gleiter lagen zu nah beieinander. Der Shortcut war auf der Karte in der Lobby nirgends besser als der Dragonfly, der Antares nirgends besser als der Nightjar. Pollux fuhr sich fast wie der Shuriken, Redeye wie ein schwächerer Hammerhead, und der „Blitzstarter“ Mosquito beschleunigte nicht schneller als der Stiletto. Darum liegen Gewicht (56 bis 156, vorher 75 bis 135) und Höchstgeschwindigkeit jetzt weiter auseinander. Stiletto und Shuriken sind gleich geblieben. Der Redeye heißt jetzt „Nachtexpress“ statt „Langstreckler“, denn auf langen Strecken war er nie besser als auf kurzen. Rauswerfen war die Alternative (am ehesten den Shortcut, er fehlt als Einziger im Logo), aber die übrigen zehn wären dadurch kaum weiter auseinandergerückt. Ein Test prüft, dass auf der Karte kein Gleiter in allen vier Werten gleich gut oder schlechter ist als ein anderer.

**Nachgerechnet:** Jeder Gleiter ist mit derselben Fahrphysik auf 156 Strecken aus 15 Anordnungen gefahren (2 Handys bis 4 iPads), mit 3, 5 und 8 Runden und fünf Fahrertypen. Die Fahrer machen Zeitfehler beim Gas, vom Profi (12 ms) bis zum Anfänger (100 ms). In einem Rennen über 5 Runden (24 bis 29 s) sind das die Ergebnisse:

- Wer sauber fährt, ist mit jedem Gleiter höchstens 0,5 s neben dem Schnitt (vorher 0,3 s). Kein Gleiter ist überall vorne, und jeder ist auf manchen Strecken der schnellste.
- Wer oft rausfliegt, ist mit Antares und Pollux am schnellsten (Anfänger −1,8 und −1,6 s) und mit dem Stiletto am langsamsten (+3,1 s, vorher +2,9 s).
- Die Rundenzahl ändert an der Reihenfolge fast nichts. Antares ist auf schweren Strecken am besten.
- Von den 55 Paaren fahren sich noch 7 sehr ähnlich (im Mittel weniger als 4 % Tempounterschied entlang der Strecke), vorher 21.
- **Der Schild wirkt kaum:** Zwischen 3 und 5 Punkten liegen selbst bei Anfängern nur etwa 0,1 s, zwischen 1 und 5 etwa 0,6 s. Das liegt an der Body-Regel, nicht an den Werten. Offen.
- Nicht in der Rechnung: Zusammenstöße in den Kreuzungen, jeder Gleiter fuhr allein.

**Zusammenspiel:**

- **Fahrhilfe** (4.2) bleibt wie sie ist: +25 mm/s² pro Abflug, höchstens +100. Das sind bei allen Gleitern 7 bis 8 % mehr Grip. Auch ein angeschlagener Gleiter bekommt sie.
- **Spurausgleich** (4.4) und **Steilkurve** (7.5) multiplizieren die Haftgrenze des Gleiters wie bisher. Innen und außen bleiben für alle Gleiter gleich fair.
- **Zusammenstoß:** Beide fliegen raus, und beide verlieren einen Schildpunkt. Die Fahrhilfe wächst dabei weiter nicht. Idee für später: Der deutlich schwerere Gleiter bleibt auf der Spur.
- **Lobby:** In der Kachel des gewählten Gleiters (8.8) stehen die Rolle und je fünf Segmente für Beschleunigung, Tempo (Höchstgeschwindigkeit) und Grip, in der Spielerfarbe. Ein Segment heißt kleinster Wert aller Gleiter, fünf Segmente heißt größter Wert. Die Stufen der Beschleunigung folgen dem Gewicht logarithmisch, sonst drückt der leichte Mosquito alle anderen nach unten (`gliderCard.ts`). Darunter steht für jeden Schildpunkt ein kleines Schild-Symbol, ein fehlender Punkt ist nur ein Umriss. Die Eigenschaften gelten immer. Der frühere Schalter für den Host ist entfernt (Dezember 2026).
- **Rennen:** Unten im Tacho (8.4) steht ein Schild-Symbol pro Schildpunkt, in der Spielerfarbe. Ein verlorener Punkt ist nur noch ein Umriss. Ein angeschlagener Gleiter zeigt die Umrisse in Bernstein, darunter „Angeschlagen · Reparatur 1/2“, und auf dem Tacho den Bereich der verlorenen Höchstgeschwindigkeit. Er raucht hinter dem Antrieb, und sein Antrieb flackert.
- **Determinismus:** Die Werte stehen als Tabelle in `packages/shared`. Server und Geräte lesen dieselben Zahlen. Schild, Angeschlagen und die Zahl der sauberen Runden gehören zum Zustand und damit zum Hash. Die Simulation rechnet weiter nur mit + − × ÷.

### 8.10 Lautstärke angleichen

**Stand: erste Version, eingebaut (Dezember 2026).** Jedes Gerät spielt die Gleiter, die gerade auf seinem Bildschirm fahren (8.6). Ist ein Handy viel lauter als das daneben, springt der Ton von Gerät zu Gerät. Darum gibt es in der Lobby den Punkt **„Lautstärke angleichen“** im Menü hinter den drei Punkten. Eine Web-App kann die Lautstärke des Geräts nicht lesen und nicht stellen. Darum misst ein Gerät mit dem Mikrofon, und jedes Gerät zeigt an, ob es lauter oder leiser gestellt werden muss.

**Ablauf:**

1. Alle Geräte liegen an ihrem Platz. Eine Person nimmt ein Gerät in die Hand, öffnet „Lautstärke angleichen“, hält es etwa 40 cm über die Mitte der Geräte (Bildschirm nach oben) und tippt auf „Messen“. Das Gerät fragt nach dem Mikrofon.
2. Der Server plant die Töne: erst 2 s Ruhe (das Mikrofon misst das Rauschen im Raum), dann spielt jedes andere Gerät in der Reihenfolge der Linie 1 s lang den Testton, alle 1,5 s ein Gerät. Die Zeiten sind Serverzeit, jedes Gerät rechnet sie mit dem Uhrenabgleich (3.2) in seine Zeit um. Auf allen Geräten geht die Ansicht auf: wer misst, wer gerade spielt, „Bitte leise sein“.
3. Das messende Gerät rechnet den Pegel jedes Tons aus und schickt ihn an den Server. Der Server rechnet das Ziel aus und schickt jedem Gerät, was es tun soll.
4. Jedes Gerät zeigt groß „Lauter stellen“ oder „Leiser stellen“ mit „etwa N× die Taste drücken“ (3 dB pro Druck, nur ein Richtwert), „Passt“ (höchstens 2 dB vom Ziel) oder „Nicht gehört“ (Ton aus, Lautstärke auf null, Stummschalter am iPhone). Darunter eine Liste aller Geräte mit einem Balken: in der Mitte das Ziel, links zu leise, rechts zu laut, grün der Bereich „passt“.
5. Nach dem Einstellen: „Neu messen“.

**Das messende Gerät selbst:** Ein Gerät kann seinen eigenen Lautsprecher nicht sinnvoll messen. Nach der ersten Messung steht es darum auf „hat gemessen“. Legt man es hin und tippt auf einem anderen Gerät auf **„Mit diesem Gerät ergänzen“**, misst dieses Gerät alle anderen, auch das erste. Die Geräte, die beide Messungen gehört haben, ergeben den Unterschied der zwei Mikrofone (Median der Unterschiede, so stört ein einzelner Ausreißer nicht). Damit kommt das erste Gerät auf dieselbe Skala. Bei **zwei Geräten** gibt es kein Gerät, das beide gehört haben: Dann gelten beide Mikrofone als gleich, und die Ansicht sagt, dass das ungenauer ist. Zwei Handys desselben Modells passen gut, verschiedene Modelle können einige dB auseinanderliegen. „Neu messen“ beginnt eine neue Runde, „Ergänzen“ geht nur mit einem Gerät, das in dieser Runde noch nicht gemessen hat.

**Ziel:** der Durchschnitt der gehörten Geräte (in dB), aber mindestens gut hörbar und höchstens nicht zu laut:

- mindestens 20 dB über dem Rauschen im Raum und mindestens −65 dB am Mikrofon (in einem ruhigen Raum etwa 55 bis 65 dB SPL),
- höchstens −45 dB am Mikrofon (etwa 75 bis 85 dB SPL).

Die Werte in dB am Mikrofon sind eine erste Schätzung: Ein Handy-Mikrofon zeigt 94 dB SPL als etwa −26 bis −38 dB, das schwankt je nach Modell. Darum stehen Ziel und Rauschen klein unter der Liste, für den Test auf echten Geräten. **„Geht nicht lauter“:** Ein Gerät, das lauter soll, aber schon auf voll steht, kann das melden. Dann ist sein Pegel das höchste Ziel, und die anderen werden leiser. „Doch nicht auf voll“ nimmt das zurück.

**Testton:** rosa Rauschen von 300 Hz bis 5 kHz, wie beim Einmessen der Lautsprecher eines AV-Receivers. Rauschen hängt nicht an einer einzelnen Frequenz, eine Resonanz eines Lautsprechers oder des Raums ändert das Ergebnis darum wenig. Es läuft wie alle Töne über die Gesamtlautstärke und den Kompressor (8.6), mit −20 dB in seinem Band, so laut wie ein Gleiter mit Gas bei 60 bis 90 % Tempo (−17 bis −27 dB). Alle Geräte spielen dasselbe digitale Signal, also misst der Vergleich nur die Lautstärke des Geräts und seinen Lautsprecher. Ist der Ton im Spiel aus (Lautsprecher-Symbol), spielt auch der Testton nicht.

**Messung:** Mikrofon ohne Echounterdrückung, Rauschunterdrückung und automatische Verstärkung, gefiltert auf dasselbe Band. Etwa alle 20 ms die mittlere Leistung. Pro Ton zählt der Median der Leistung von 0,25 s nach dem Anfang bis 0,15 s vor dem Ende (Spielraum für Uhren und Verzögerung der Lautsprecher), so stört ein kurzes Husten nicht. Davon wird das Rauschen abgezogen. Ein Ton unter 6 dB über dem Rauschen gilt als nicht gehört.

**iPhone und iPad:** Safari spielt Web Audio leiser, solange das Mikrofon an ist, und manchmal auch danach ([WebKit-Fehler 236219](https://bugs.webkit.org/show_bug.cgi?id=236219)). Darum spielt das messende Gerät in seiner Messung keinen Ton, das Mikrofon geht direkt nach der Messung aus, und die Audio-Sitzung (`navigator.audioSession`) wird für die Messung auf „play-and-record“ und danach zurück gestellt. Klingt ein iPhone nach dem Messen leiser, die Seite neu laden. Das Mikrofon braucht HTTPS (im WLAN-Test `pnpm dev:https`).

**Im Code:** Rechnung (Zusammenführen, Ziel, Rat pro Gerät) in [`packages/shared/src/net/level.ts`](packages/shared/src/net/level.ts), mit Tests. Der Server (`roomCore.ts`) plant die Töne, nimmt die Ergebnisse an und schickt sie in der Lobby-Nachricht (`level`). Testton und Mikrofon in `apps/client/src/audio/level.ts`, die Ansicht in `apps/client/src/ui/LevelView.vue`. Nachrichten: `levelStart` (mit `add` zum Ergänzen), `levelResult`, `levelCancel`, `levelMax`. Kommt nach dem letzten Ton 8 s kein Ergebnis, kann eine neue Messung beginnen. Geht das messende Gerät weg oder startet das Rennen, bricht die Messung ab.

---

## 9. Besonderheiten bei iOS und Android

| Thema | Lösung |
|---|---|
| **Kein Zoom** | Safari ignoriert `user-scalable=no`. Darum `touch-action: manipulation` auf allen Ebenen, ein zweiter Tipp innerhalb von 350 ms ohne Standardaktion (der Klick kommt trotzdem an), und die Gesten-Events von Safari (Zwei-Finger-Zoom) werden verhindert. Textfelder bleiben normal. |
| **Vollbild** | iPhone Safari hat keine Fullscreen API für normale Elemente. Darum **„Zum Home-Bildschirm“ als PWA** (Manifest mit `display: fullscreen` bzw. `standalone`). **Stand:** Auf Touch-Geräten geht das Spiel beim ersten Tipp ins Vollbild (Browser erlauben es nur nach einem Tipp). Wer es verlässt, bleibt draußen. Start und Ergebnis haben eine Vollbild-Taste neben der Ton-Taste, in der Lobby stehen beide im Menü hinter den drei Punkten. Android, iPad und Rechner nutzen die Fullscreen API (mit `webkit`-Präfix), beenden geht über den Browser oder dieselbe Taste. Auf dem iPhone zeigt die Taste den Weg „Teilen“ → „Zum Home-Bildschirm“. Als Web-App vom Home-Bildschirm gibt es keine Taste. |
| **Display anlassen** | **Wake Lock API**, seit M1 von der Lobby bis zum Ergebnis. Nach dem Wechsel in den Hintergrund und bei jedem Tippen wird sie neu angefordert. Sie gibt es nur mit HTTPS (oder localhost): Für den Test im WLAN gibt es `pnpm dev:https` mit selbst signiertem Zertifikat. Als Ausweichlösung später ein **stummes Video in Schleife**. |
| **Ton** | Audio (Web Audio API) erst **nach dem ersten Tippen** freischalten. Der Beitritts-Button dient gleich als Freischaltung: jedes erste Tippen und jede erste Taste auf der Seite schaltet den Ton frei. Im Hintergrund pausiert der Ton. Auf dem iPhone ist Web Audio stumm, wenn der Stummschalter an ist. |
| **Mikrofon** | Nur für „Lautstärke angleichen“ (8.10) und nur auf dem Gerät, das misst. `getUserMedia` braucht HTTPS. Auf iPhone und iPad spielt Safari leiser, solange das Mikrofon an ist: Das messende Gerät spielt darum selbst keinen Ton, und das Mikrofon geht direkt nach der Messung aus. |
| **Gesten** | `touch-action: none`, **kein Zoomen und kein Scrollen** (Viewport-Meta, `overscroll-behavior: none`, `user-select: none`), Kontextmenü bei langem Drücken unterdrücken. |
| **Haptik** | Nur Android (`navigator.vibrate`). iOS: keine Vibration API, dort nur Ton und Bild. |
| **Verbindung** | Bricht ein Gerät weg, **pausiert das Rennen** für alle (3.7). Bekommt ein Gerät 3,5 s keine Antwort, verbindet es sich neu und wartet nicht, bis der Browser den Abbruch bemerkt. **Wiederverbinden über ein Token in localStorage**: Das Gerät bekommt seinen Platz, seine Farbe und seine Position in der Anordnung zurück. |
| **Hintergrund** | Wechselt ein Gerät in den Hintergrund (Anruf, App-Wechsel), wird das wie ein Verbindungsabbruch behandelt: Das Handy meldet sich beim Server ab, bevor der Browser die Seite anhält, und das Rennen pausiert (3.7). |

---

## 10. Entwicklung und Debugging

- **Debug-Modus `?debug=6`:** zeigt **6 Autos in einem Fenster**, Gas über die **Tasten 1–6**. So lässt sich alles ohne echte Handys testen.
- **Mehrspieler-Ansicht `?debug&devices=6`** (seit M1): eine Linie aus 6 virtuellen Handys (390 × 844 px, 0,16 mm/px) mit der Strecke, die der Server dafür baut, inklusive der zwei Kreuzungen. Auto 1 zeigt seine Spur hell wie auf dem eigenen Gerät. Die Geräte sind als Rahmen gezeichnet, die Nähte in ihren Farben. Optionen: `&px=820x1180&mm=0.192` für andere Geräte, `&variant=K` oder Taste **V** für die nächste Strecke, Taste **B** für Bots. So lässt sich beurteilen, wie eine Runde mit 6 Spielern aussieht.
- Optional `?debug=6&lag=80`: künstliche Latenz und Jitter, um Rollback und Uhrenabgleich zu testen.
- Overlay mit Uhren-Offset, Ping, Rollbacks pro Sekunde und Hash-Abweichungen.
- **Tests:** Unit-Tests für Simulation und Streckengenerator in packages/shared (Vitest). Determinismus-Test: gleiche Eingaben auf Server und Client müssen exakt denselben Hash ergeben.
- Lokal: `wrangler dev` für den Server, Vite-Devserver für den Client, Zugriff aus dem WLAN über HTTPS-Tunnel oder lokales Zertifikat (für Handytests). Docker braucht es dafür nicht.

---

## 11. Stand und offene Punkte

Es gibt **keine Meilenstein-Reihenfolge mehr** (Entscheidung vom Dezember 2026). Was fertig ist, kommt in kleinen Schritten auf `main`. Die offenen Punkte haben keine feste Reihenfolge. Was als Nächstes kommt, entscheidet der nächste Test.

**Eingebaut:**

| Bereich | Stand |
|---|---|
| Spielgefühl | Simulation mit Abflug, Fahrhilfe, Spurausgleich der Haftung, Debug-Modus mit Feintuning (`?debug`) |
| Netz | Cloudflare Worker mit Durable Object, Betrieb als Docker-Container auf einem eigenen Server (2.4), Lobby, Uhrenabgleich, Rollback, Server ist verbindlich, Hash und Snapshot, Wiederverbinden über ein Token, Pause für alle bei einem Verbindungsabbruch |
| Lobby | Raumcode, Link und QR-Code, Name änderbar, Gleiterwahl, Kachelwahl mit Platztausch, Verbinden der Geräte an der Kante (freie Anordnung, jede Lage), alle Strecken als kleine Bilder unter der Karte, Wischen über die Karte, Schwierigkeit der Strecke (Easy, Medium, Hard), Schalter für Streckenelemente, passt ohne Scrollen auf ein Handy |
| Rennen | Countdown, in dem man den Motor aufheulen lassen kann, Blende und Lichtring auf die Startlinie, Kurzanleitung beim ersten Rennen, 3, 5 oder 8 Runden, Halt hinter der Ziellinie, „FINISH“ mit Lichtwelle des Siegers über alle Geräte, Ergebnis mit Revanche und nächster Strecke, Gesamtwertung über mehrere Rennen hintereinander, Grand Prix mit vier Strecken und Siegertreppchen, eigene Farbe als Rahmen, HUD mit Tacho in km/h an einer freien Stelle des Bildschirms, Display bleibt an (Wake Lock, nur mit HTTPS) |
| Strecken | Serpentinen, Umrisse aus Spannbäumen (freie Anordnung), freie Formen für jede Lage der Geräte mit Verkleinern bis 50 % (7.6), freie Kurse mit Kurven in jedem Winkel und eine Auswahl aus bis zu 8 (zwei Geräte), 10 (drei) oder 12 (ab vier) deutlich verschiedenen Strecken (7.7), zwei Spurkreuzungen pro Runde mit Zusammenstoß, Acht mit Kreuzung oder Brücke, Steilkurve, Start ganz auf einem Gerät |
| Optik und Sound | Miniaturstadt bei Nacht, elf Gleiter, Spurlinien in Spielerfarbe, Live-Sound mit Web Audio, Lautstärke der Geräte per Mikrofon angleichen |

**Offen** (ohne Reihenfolge):

- Verbinden an der Kante auf echten Geräten testen (6.5): Zeitfenster 300 ms, Ausrichten bis 12 mm, Drehung des Browsers.
- Generator für freie Formen und freie Kurse auf echten Geräten testen (7.6, 7.7): Formen, Größe der verkleinerten Strecken, Rechenzeit auf dem Server. Kurze Kanten (unter einer Kehre plus Rand) lassen heute nur eine Straße durch.
- Pause bei Verbindungsabbruch auf echten Geräten testen (3.7): Sperren, App-Wechsel, WLAN aus und an. Passen 3,5 s Stille und 30 s Wartezeit?
- Grenzen von Easy, Medium und Hard mit echten Rennen abstimmen (7.8).
- Haarnadel und Schikane als eigene Bausteine (7.5).
- Brücke: sichtbares Herunterfallen beim Abflug.
- Kartenabgleich für den Maßstab in mm, Gerätetabelle ergänzen (6.3).
- Grand Prix auf echten Geräten testen (4.5): Passen vier Rennen, die Punkte und 5 s bis zum Gesamtstand?
- Eigenschaften der Gleiter auf echten Geräten testen und die Werte anpassen (8.9). Die Werte sind die zweite Version.
- PWA: Offline-Betrieb mit Service Worker (Manifest und Vollbild sind da).
- Lautstärke angleichen auf echten Geräten testen (8.10): Grenzen für das Ziel (−65 und −45 dB am Mikrofon), 3 dB pro Tastendruck, iPhone nach dem Mikrofon, zwei verschiedene Modelle mit zwei Geräten.

---

## 12. Risiken

| Risiko | Gegenmaßnahme |
|---|---|
| **Maßstab unbekannter Android-Geräte** | Standardwert 0,16 mm/px, optionaler Kartenabgleich. Gerätetabelle nach Tests ergänzen. |
| **Handys liegen nicht exakt** | Verbinden an der Kante (6.5) mit Ausrichten bis 12 mm, Name und Farbe des Nachbarn am Rand, Vorschau. Kleine Abweichungen fallen durch den nahtlosen Übergang kaum auf. |
| **Eigenheiten von iOS** | Früh auf echten iPhones testen (Vollbild, Wake Lock, Audio, Gesten). PWA-Empfehlung. |
| **Uhrenabgleich** | Ziel unter 10 ms Abweichung (≈ 3,4 mm, rund 20 px). Viele Pings, nur die schnellsten werten, regelmäßig nachmessen. |
| **Determinismus** | Keine Trigonometrie in der Simulation, Krümmungstabellen vom Server, Hash-Vergleich mit Snapshot bei Abweichung. |
| **Kreuzungen machen das Rennen zu chaotisch** | Host kann Elemente abschalten, höchstens zwei Kreuzungen, Feintuning der Kreuzungsfläche im Prototyp. |
| **Verschiedene Display-Größen und Ränder** | Rechnen in mm, Strecke mit Abstand zu abgerundeten Ecken und Notch. |
| **Rechenzeit des Generators im Server** | Etwa 200 bis 300 ms für eine neue Anordnung, mit Tablets etwas mehr. Die letzten Ergebnisse bleiben im Speicher. Wenn das zu viel ist: weniger Suchläufe oder im Client vorrechnen und im Server nur prüfen. |

---

## 13. Nächste Schritte

1. Den aktuellen Stand mit mehreren Handys testen: QR-Code, Gas an der Startampel, „Zwei Linien“, Acht mit Kreuzung und Brücke, Steilkurve, Abstand zwischen den Geräten, Vollbild.
2. Aus dem Test die nächsten offenen Punkte aus Abschnitt 11 wählen.
