// What a unit of the Ensoniq MR family shows: its two lines of 20 characters and the lights of its buttons, asked for with 09 and
// answered by 49 (lines, the lines they take turns with, one byte per light: 0 off, 1 on, 2 flashing). A read: nothing changes in the unit.
import { h } from '../../core/ui/dom.js';

const CELLS = 40, LINE = 20, LIGHTS = 80;
const run = (from, ...names) => names.map((n, i) => [from + i, n]);
/** Lights by their place in the answer. */
const RACK = run(0, 'Performance', 'System', 'Effects Bypass', 'Effects', 'Sound', 'Parameter', 'Mute');
const KEYS = [
  ...run(0, ...Array.from({ length: 16 }, (_, i) => (i === 9 ? 'Track Rhythm' : `Track ${i + 1}`))),
  ...run(16, 'Intro', 'Verse 1', 'Chorus 1', 'Verse 2', 'Chorus 2', 'Bridge', 'Solo', 'Ending', 'Select Song', 'Bank 1', 'Bank 2', 'Bank 3', 'Song Playlist', 'From Region', 'To Region', 'Loop', ...Array(5).fill('Record Mode')),
  ...run(40, 'Play', 'Record', 'Rhythm'), ...run(48, 'Mixdown Mute', 'Mixdown Solo'), ...run(56, 'Select Rhythm', 'Drum Machine Start/Stop', 'Fill/Variation', 'Fill/Variation'),
  ...run(64, 'Select Sound', 'Transpose', 'Split', 'Layer'), ...run(72, 'Recall Idea', 'Idea Pad Start/Stop'), ...run(80, 'Enter/Yes', 'Exit/No', 'Save'),
];
const lines = (b) => { const t = Array.from(b, (c) => (c > 31 && c < 127 ? String.fromCharCode(c) : '•')).join(''); return [t.slice(0, LINE), t.slice(LINE)]; };
/** The answer: { lines, turn: the lines they take turns with or null, lights: [[name, flashing]] }, or null. */
export function parseDisplay(raw, keys = false) {
  if (raw?.[0] !== 0xf0 || raw[1] !== 0x0f || raw[2] !== 9 || raw[5] !== 0x49 || raw.length < 6 + LIGHTS + 8) return null;
  const b = Array.from(raw).slice(6, -1), one = lines(b.slice(0, CELLS)), two = lines(b.slice(CELLS, LIGHTS));
  return { lines: one, turn: one.join() === two.join() ? null : two, lights: (keys ? KEYS : RACK).filter(([i]) => b[LIGHTS + i]).map(([i, n]) => [n, b[LIGHTS + i] === 2]) };
}
/** The page. request: (ctx) => the question. */
export const displayPage = ({ unit, keys, request }) => (root, g) => {
  const pre = () => h('pre.mono', { style: { margin: 0 } }, ''), now = pre(), turn = pre(), lights = h('div.small', ''), also = h('div', { style: { display: 'none' } }, h('div.small.muted', 'In turn with'), turn);
  let busy = false, gone = false, timer = null, follow = false;
  const box = h('input', { type: 'checkbox', onchange: (e) => { follow = !!e.target.checked; clearTimeout(timer); if (follow) read(); } });
  async function read() {
    if (busy || gone) return;
    if (!g.connected) { now.textContent = `Connect the ${unit} first`; follow = box.checked = false; return; }
    busy = true;
    try {
      const r = await g.client.request(request(g.ctx), { match: (_m, raw) => !!parseDisplay(raw, keys), timeout: 3000 }), x = parseDisplay(r.raw ?? r, keys);
      now.textContent = x.lines.join('\n'); turn.textContent = x.turn?.join('\n') ?? ''; also.style.display = x.turn ? '' : 'none';
      lights.textContent = x.lights.length ? `Lit buttons: ${x.lights.map(([n, f]) => (f ? `${n} (flashing)` : n)).join(', ')}` : 'No button is lit';
    } catch (err) { follow = box.checked = false; if (!gone) g.error(err, 'Read the display'); } finally { busy = false; }
    if (follow && !gone) timer = setTimeout(read, 500);
  }
  root.append(h('h1', 'Unit display'), h('div.sub', `What the ${unit} shows now, and its lit buttons. • is a symbol of the display.`),
    h('div.card.col', h('div.row', h('button.btn.primary', { onclick: read }, 'Read'), h('label.small', { title: 'Read again twice a second while this page is open' }, box, ' Follow')), now, also, lights));
  read();
  return { destroy() { gone = true; clearTimeout(timer); } };
};
/** The demo unit's answer, after its first six bytes. */
export function demoDisplay(keys, name) {
  const b = new Array(keys ? 208 : 88).fill(0), t = [keys ? 'Sound'.padEnd(LINE) : 'perf      RAM000:032', String(name).slice(0, LINE).padEnd(LINE)].join('');
  for (let i = 0; i < CELLS; i++) b[i] = b[CELLS + i] = t.charCodeAt(i) & 127;
  b[LIGHTS + (keys ? 64 : 0)] = 1;
  return b;
}
