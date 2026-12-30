// Nord Wave 2 against the unit's own program (OS 1.24): its parameter table, its calculation of every control change, and the text of every value on
// its display (tools/clavia/nordwave2_emu.py). Skipped where the tool or the unpacked program
// is missing; NORDWAVE2_TOOL and NORDWAVE2_OS name other places.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import def from '../js/devices/defs/clavia-nordwave2.js';
import { LAYER, PROGRAM, valueOf, ccOf } from '../js/devices/defs/clavia-nordwave2-data.js';

const at = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url)), TOOL = process.env.NORDWAVE2_TOOL ?? at('tools/clavia/nordwave2_emu.py'), OS = process.env.NORDWAVE2_OS ?? at('re/clavia/newer/img');
const skip = !(existsSync(TOOL) && existsSync(`${OS}/Nord_Wave_2_v1.24_main_CODE.bin`)) && 'needs the tool and the unpacked program';
const ROWS = [...LAYER, ...PROGRAM]; let unit = {};
before(() => { if (!skip) unit = JSON.parse(execFileSync('python', ['-I', TOOL, OS], { maxBuffer: 1 << 26 })); });
/** The delay tempo is stored in 128 steps a control change; every other setting is stored as it is. */
const STEP = { dlyRate: 128 };

test('the same settings, ranges and start values', { skip }, () => {
  assert.deepEqual(Object.keys(unit).map(Number).sort((a, b) => a - b), ROWS.map((r) => r.cc).sort((a, b) => a - b)); const starts = [];
  for (const r of ROWS) { const u = unit[r.cc], s = STEP[r.key]; if (!s) assert.deepEqual([u.lo, u.hi], [r.lo, r.hi], r.key); if (Math.floor(u.start / (s ?? 1)) !== r.start) starts.push(`${r.key} ${r.start} (${u.start})`); }
  assert.deepEqual(starts, []);
});

test('every control change gives the value that the unit calculates, and every value its control change', { skip }, () => {
  for (const r of ROWS) { const u = unit[r.cc], s = STEP[r.key] ?? 1; for (let n = 0; n < 128; n++) assert.equal(valueOf(r, n) * s, u.into[n], `${r.key} cc ${n}`); u.back.forEach((n, i) => assert.equal(ccOf(r, r.lo + i), n, `${r.key} value ${r.lo + i}`)); }
});

const names = (o) => (t) => { assert.ok(t in o, t); return o[t]; }, plus = (t) => (Number(t) > 0 ? `+${t}` : t === 'None' ? '0' : t);
/** Where the page uses other words than the display for the same thing. */
const OURS = {
  raw: names({ 0: 'Off', 1: 'On' }), modAr: names({ 0: 'Attack + Decay', 1: 'Attack + Release' }), modVel: names({ Decay: 'Off', 'Velocity + Dec': 'On' }), hold: names({ Disabled: 'Off', Enabled: 'On' }), octave: plus, octaves: plus, trans: (t) => (t === 'None' ? '0' : t),
  arpMode: (t) => (t === 'Arpeg' ? 'Arpeggio' : t), eqType: names({ 'Treb/Bass': 'Treble / Bass', 'Freq/Gain': 'Frequency / Gain' }), dlyRate: (t) => t.split('\t')[1], bend: (t) => t.replace('\u00a1', '±').replace('\u00a3', ' / ').replace(/ ?semi.*$/, t.startsWith('\u00a11 ') ? ' semitone' : ' semitones'),
};
test('every value has the text of the display', { skip }, () => {
  const bare = (t) => String(t).toLowerCase().replace(/[\s:]/g, ''), wrong = new Map(); let n = 0;
  for (const o of def.objects) for (const p of o.params) {
    const r = ROWS.find((x) => x.key === p.key && (o.key === 'layer' ? LAYER : PROGRAM).includes(x)); if (!r) continue; const u = unit[r.cc], d = o.init();
    const show = (q, v) => (q.options ? q.options.find(([x]) => x === v)?.[1] : q.format(v)), look = (list, q, tag) => list.forEach((text, v) => { const t = tag ? text : OURS[r.key]?.(text, v) ?? text; n++; const mine = show(q, v); if (bare(mine) !== bare(t)) { const k = r.key + tag; if (!wrong.has(k)) wrong.set(k, []); wrong.get(k).push(`${mine} / ${t}`); } });
    look(u.text, { ...p, ...p.dynamic?.(d) }, ''); if (u.clock.length) { d[def._test.L.at[r.clock]] = 1; look(u.clock, { ...p, ...p.dynamic(d) }, ' clock'); }
  }
  if (process.env.NORDWAVE2_SHOW) for (const [k, v] of wrong) console.log(k, v.length, v.slice(0, 4).join('  |  '));
  assert.ok(n > 6000, String(n)); assert.deepEqual([...wrong.keys()], []);
});
