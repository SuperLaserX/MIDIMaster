// Zoom RFX-2000: the controllers of its manual (p. 11), both ways. What the EDIT controls do follows the effect. fromDocs. See docs/devices/zoom-rfx-2000.md.
import { openTable, fx, sw } from './cc-unknown.js';
import { steps } from './cc-live.js';
import { effectUnit, effectTranslator, press } from './cc-effect-unit.js';
import { BANKS, EFFECTS, CHARACTERS } from './zoom-rfx-2000-data.js';

const EDITS = ['e1', 'e2', 'e3', 'e4'];
export const ROWS = [
  fx('type', 'all', 'Effect', 'Effect', 86, { ...steps(...EFFECTS.map(([n], i) => [i, `${BANKS[i >> 3]} ${(i & 7) + 1}: ${n}`])), control: 'list', generator: false, relayout: true }),
  fx('e1', 'all', 'Effect', 'Edit 1', 84, { max: 10, def: 0, format: (v) => String(v + 1), parse: (t) => (/^\s*\d+\s*$/.test(t) ? Number(t) - 1 : null) }), ...[[2, 85], [3, 87], [4, 88]].map(([n, c]) => fx(`e${n}`, 'all', 'Effect', `Edit ${n}`, c, { def: 64 })),
  fx('mix', 'all', 'Output', 'Mix', 8, { def: 64, help: 'Left end: only the original sound. Right end: only the effect' }), sw('bypass', 'all', 'Output', 'Bypass', 80, { generator: false }),
];
const table = openTable(ROWS), typeOf = (d) => table.value(d, 'type');
/** Name, lowest and highest setting, and whether TAP sets it, of EDIT 1-4 (n 0-3) in an effect. */
export function edit(type, n) {
  const s = EFFECTS[type]?.[2][n]; if (!s) return null; const m = /^(.+?)(\*?) ([+-]?\d+|down|S1) ([+-]?\d+|up|S2)$/.exec(s);
  return m ? { label: m[1], tap: m[2] === '*', low: m[3], high: m[4] } : { label: s, tap: false, low: '1', high: '11' };
}
const forget = (d) => { for (const k of EDITS) table.forget(d, k); return d; };
function refine(o) {
  const params = o.params.map((p) => {
    if (p.key === 'type') return { ...p, after: (d) => { forget(d); return null; } };
    const n = EDITS.indexOf(p.key); if (n < 0) return p;
    return { ...p, dynamic: (d) => {
      const base = p.dynamic(d), t = typeOf(d), e = t === null ? null : edit(t, n); if (!e) return base;
      const names = n === 0 && CHARACTERS[t], own = names ? names.map((x, i) => [i, x]) : null, open = !table.known(d, p.key);
      return { ...base, label: e.label, help: `${names ? '' : `${e.low} ${/\d/.test(e.low) ? 'to' : 'or'} ${e.high} on the unit. `}${e.tap ? 'The TAP key sets it too' : ''}`.trim(), ...(own ? { control: 'list', options: open ? [[-1, '?'], ...own] : own, format: (v) => own[v]?.[1] ?? '?' } : {}) };
    } };
  });
  const receive = (raw, d, ctx) => { const x = o.receive(raw, d, ctx); return x && raw[1] === 86 && (raw[0] & 0xf0) === 0xb0 && typeOf(x) !== typeOf(d) ? forget(x) : x; };
  return { ...o, params, receive };
}

const WORDS = [[/plate/, 2], [/room|chamber|garage/, 1], [/gate/, 30], [/reverse/, 31], [/ambien/, 4], [/ping|pan.*del|del.*pan/, 10], [/stereo.*(delay|echo)/, 8], [/mono.*(delay|echo)|delay|echo/, 9], [/flang/, 18], [/phas/, 19], [/trem|pan/, 20], [/rotary|leslie/, 28], [/chor|ensemble|vibrato/, 17], [/pitch|harmon/, 16], [/compress|limit/, 45], [/vocod/, 24], [/ring/, 25]];
const KIND = { reverb: 0, delay: 9, modulation: 17, pitch: 16, compressor: 45, filter: 37 };
/** Which EDIT control is a field of the shared model. */
const FIELD = [['feedback', /^(delay )?feedback$/i], ['decay', /^reverb time$/i], ['rate', /rate$/i], ['depth', /^(depth|chorus depth)$/i]];
const fieldOf = (type, n) => FIELD.find(([, re]) => re.test(edit(type, n).label))?.[0], pad = (n) => (n ? 127 : 10);
const tr = effectTranslator({ id: 'zoom-rfx-2000', table,
  out: (v, d) => { const t = typeOf(d); if (t === null) return {}; const [name, kind] = EFFECTS[t], e = { type: name, level: (table.value(d, 'bypass') ?? 0) >= 64 ? 0 : v('mix') ?? 0.5 };
    EDITS.forEach((k, n) => { const f = fieldOf(t, n), x = table.value(d, k); if (f && x !== null) e[f] = x / pad(n); }); return { [kind]: e }; },
  take: (set, effects, d) => {
    const order = ['reverb', 'delay', 'modulation', 'pitch', 'compressor', 'filter', 'special'], kind = order.find((k) => effects[k]); if (!kind) return [];
    const e = effects[kind], text = String(e.type || '').toLowerCase(), exact = EFFECTS.findIndex((x) => x[0].toLowerCase() === text), hit = exact >= 0 ? exact : WORDS.find(([re, n]) => re.test(text) && EFFECTS[n][1] === kind)?.[1] ?? KIND[kind]; if (hit === undefined) return [];
    table.set(d, 'type', hit); forget(d); EDITS.forEach((k, n) => { const f = fieldOf(hit, n); if (f && Number.isFinite(e[f])) table.set(d, k, Math.round(Math.max(0, Math.min(1, e[f])) * pad(n))); });
    set('mix', e.level); table.set(d, 'bypass', 0); return [kind];
  } });

export default effectUnit({
  name: 'RFX-2000', table, follows: true, refine,
  coverage: 'Every controller of the RFX-2000, live, with the names of its 48 effects and of their controls, and its 100 patches by number. The effects of the EXTRA bank have no controllers of their own.',
  channel: { where: 'Press MIDI once, then VALUE UP / DOWN' },
  object: { note: 'Choose the effect first: it gives the four controls their names. A new effect sets them to "?".', choose: { count: 100, pad: 2, word: 'patch', text: 'The last one is patch 00.' }, ...tr },
  actions: [press(table, 'Tap', 'Press it in time: each press is one tap', 64, [127, 0])],
  midiNotes: ['MIDI clock can set delay times and rates: press the MIDI key four times on the unit and choose on.', 'To save the patches: press the MIDI key three times, choose AL, press STORE, and record the dump in the SysEx Console.'],
  _test: { table },
});
