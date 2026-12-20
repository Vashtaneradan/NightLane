/** Styles of the sound lab. A string, so the same file works in the game and as a single page. */
export const LAB_CSS = `
.nl-lab {
  --bg: #05080f;
  --panel: #0c1220;
  --road: #1b2333;
  --ink: #e8eefc;
  --muted: #8a97b4;
  --line: rgba(143, 163, 199, 0.25);
  --accent: #56b4e9;
  --hot: #ff4d4d;
  position: absolute;
  inset: 0;
  overflow: auto;
  background: var(--bg);
  color: var(--ink);
  font: 16px/1.5 system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
  font-variant-numeric: tabular-nums;
  -webkit-user-select: none;
  user-select: none;
}
.nl-lab * { box-sizing: border-box; min-width: 0; }
.nl-lab .wrap { max-width: 1180px; margin: 0 auto; padding: 20px max(16px, 4vw) 48px; }
.nl-lab header { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 8px 20px; margin-bottom: 14px; }
.nl-lab h1 { margin: 0; font-size: clamp(30px, 5vw, 44px); line-height: 1.05; font-weight: 800; letter-spacing: 0.01em; text-shadow: 0 0 22px rgba(86, 180, 233, 0.4); }
.nl-lab h1 small { display: block; margin-top: 6px; font-size: 15px; font-weight: 400; color: var(--muted); text-shadow: none; }
.nl-lab h2 { margin: 0 0 4px; font-size: 20px; line-height: 1.2; }
.nl-lab p { margin: 0; }
.nl-lab .muted { color: var(--muted); }
.nl-lab .unlock { display: flex; align-items: center; gap: 12px; padding: 12px 16px; border-radius: 12px; background: #13233a; border: 1px solid var(--accent); margin-bottom: 16px; }
.nl-lab .unlock[hidden] { display: none; }
.nl-lab .hero { display: grid; grid-template-columns: minmax(0, 1.7fr) minmax(0, 1fr); gap: 18px; align-items: start; }
.nl-lab .stage { position: relative; border-radius: 14px; overflow: hidden; background: var(--bg); border: 1px solid var(--line); }
.nl-lab canvas { display: block; width: 100%; }
.nl-lab .overlay { position: absolute; left: 0; right: 0; top: 42%; text-align: center; font-size: clamp(40px, 9vw, 96px); font-weight: 900; font-style: italic; pointer-events: none; text-shadow: 0 0 24px currentColor; }
.nl-lab .side { display: grid; gap: 12px; }
.nl-lab .row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.nl-lab button, .nl-lab select {
  font: inherit; font-size: 16px; color: var(--ink); background: #16203a; border: 1px solid var(--line);
  border-radius: 10px; padding: 9px 14px; min-height: 44px; cursor: pointer;
}
.nl-lab button:hover { border-color: rgba(143, 163, 199, 0.6); }
.nl-lab button:focus-visible, .nl-lab select:focus-visible, .nl-lab input:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.nl-lab button.primary { background: #1b4a6b; border-color: var(--accent); font-weight: 700; }
.nl-lab button.gas { flex: 1 1 100%; min-height: 72px; font-size: 18px; font-weight: 800; letter-spacing: 0.04em; touch-action: none; }
.nl-lab button.gas.on { background: var(--accent); color: #05080f; box-shadow: 0 0 24px var(--accent); }
.nl-lab button:disabled { opacity: 0.45; cursor: default; }
.nl-lab .seg { display: inline-flex; border: 1px solid var(--line); border-radius: 10px; overflow: hidden; }
.nl-lab .seg button { border: 0; border-radius: 0; background: transparent; }
.nl-lab .seg button[aria-pressed="true"] { background: #1b4a6b; }
.nl-lab label.slider { display: grid; grid-template-columns: minmax(7em, 1fr) minmax(0, 1.6fr) 4.2em; gap: 10px; align-items: center; min-height: 36px; }
.nl-lab label.slider output { text-align: right; color: var(--muted); font-size: 14px; }
.nl-lab input[type="range"] { width: 100%; accent-color: var(--accent); height: 28px; }
.nl-lab label.check { display: inline-flex; gap: 8px; align-items: center; min-height: 44px; }
.nl-lab input[type="checkbox"] { width: 20px; height: 20px; accent-color: var(--accent); }
.nl-lab .meters { display: grid; gap: 6px; font-size: 14px; }
.nl-lab .meter { display: grid; grid-template-columns: 5.5em minmax(0, 1fr) 3.2em; gap: 8px; align-items: center; }
.nl-lab .bar { height: 8px; border-radius: 4px; background: rgba(143, 163, 199, 0.15); overflow: hidden; }
.nl-lab .bar i { display: block; height: 100%; width: 0; border-radius: 4px; background: var(--accent); }
.nl-lab .bar.slip i { background: var(--hot); }
.nl-lab .meter span:last-child { text-align: right; color: var(--muted); }
.nl-lab ol.log { list-style: none; margin: 0; padding: 0; font-size: 14px; color: var(--muted); min-height: 7.5em; }
.nl-lab ol.log li:first-child { color: var(--ink); }
.nl-lab section.band { margin-top: 30px; padding-top: 22px; border-top: 1px solid var(--line); }
.nl-lab .cols { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 18px 28px; margin-top: 12px; }
.nl-lab .group h3 { margin: 0 0 8px; font-size: 15px; color: var(--muted); font-weight: 600; }
.nl-lab .fx { display: flex; flex-wrap: wrap; gap: 8px; }
.nl-lab .fx button { flex: 1 1 auto; }
.nl-lab .fx button small { display: block; font-size: 13px; color: var(--muted); font-weight: 400; }
.nl-lab .fx.styles button { flex: 1 1 100%; text-align: left; }
.nl-lab .fx.styles button[aria-pressed="true"] { background: #1b4a6b; border-color: var(--accent); }
.nl-lab .fx.styles button[aria-pressed="true"]::before { content: "gewählt"; float: right; font-size: 13px; color: var(--accent); font-weight: 700; }
.nl-lab .tune { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 4px 28px; margin-top: 12px; }
.nl-lab .note { font-size: 14px; color: var(--muted); margin-top: 10px; max-width: 70ch; }
@media (max-width: 820px) {
  .nl-lab .hero { grid-template-columns: minmax(0, 1fr); }
}
@media (prefers-reduced-motion: reduce) {
  .nl-lab button.gas.on { box-shadow: none; }
}
`;
