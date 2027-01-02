// The E-A7 editor against the unit's own OS 2.02, run in an emulator (tools/roland/arr/ea7-ui.mjs). Skipped when the tools or the image are not there.
// EA7_FULL=1: every multi effect type, more programs and every tenth tone (about 25 minutes).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import def, { simulate } from '../js/devices/defs/roland-ea7.js';
import { scaleMessage } from '../js/devices/defs/roland-arranger-remote.js';
import * as D from '../js/devices/defs/roland-ea7-data.js';
import { readParam, writeParam, formatParam, paramRange } from '../js/core/model/memmap.js';
import { rq1, dt1 } from '../js/core/midi/roland.js';
import { mixed } from './helpers/roland-ea7.js';
import { wrongHeaders } from './helpers/roland-header.js';

const TOOL = new URL('../tools/roland/arr/ea7-ui.mjs', import.meta.url), tool = fs.existsSync(TOOL) ? await import(TOOL.href) : null, skip = tool?.haveSnap() ? false : 'no image of the OS', all = !!process.env.EA7_FULL;
const x = (n) => n.toString(16), diff = (a, b, ok = () => false) => Array.from(b.subarray(0, D.RECORD)).map((v, i) => (v === a[i] || ok(i) ? '' : `${x(i)}:${x(v)}>${x(a[i])}`)).filter(Boolean).join(' '), HOME = 'LCD_R_EXIT LCD_R_EXIT LCD_R_EXIT';
const view = (k, d) => { const p = D.byKey.get(k); return p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p; }, shown = (k, d) => { if (!D.byKey.has(k)) return null; const p = view(k, d); return p.hidden ? null : formatParam(p, readParam(d, p)); };
// the unit writes some texts shorter
const plain = (t) => String(t).toLowerCase().replace(/^\d{4} (?!hz)/, '').replace(/^medim$/, 'medium').replace(/^msec$/, 'ms').replace(/^rotslow/, 'rotaryslow').replace(/^audioxfade/, 'audiocrossfade').replace(/^melodyintelli$/, 'melodyintelligent').replace(/porta time/, 'portamentotime').replace(/^arr\./, 'arranger').replace(/country ball$/, 'country ballad').replace('bb', 'a#').replace(/[\s()]/g, '').replace(/(\d)(hz|db)$/, '$1').replace(/^\+(?=\d+$)/, '');
const start = () => { const b = tool.ui('ea7u.snap'); b.letters(1); return b; }, at = (b, keys) => { for (const k of keys.split(' ')) { b.letters(1); b.ops(k); b.go(6e7); } return b.letters(1); }; // the texts after the last key
const write = (b) => { b.ops('WRITE'); b.go(1.2e8); b.ops('LCD_R_U5'); b.go(4e8); return b.record(); };
/** A page of names and values in two columns: { name: value }. */
const pairs = (l) => { const m = [...new Map(l.map((q) => [`${q[1]},${q[2]}`, q])).values()], o = {}; for (let row = 0; row < 5; row++) for (const right of [false, true]) { const y = 28 + 22 * row, here = (q) => q[1] >= 82 === right, n = m.find((q) => q[2] === y && here(q)), v = m.find((q) => q[2] > y && q[2] <= y + 12 && here(q) && q[3].trim()); if (n) o[n[3].trim()] = v?.[3].trim() ?? '?'; } return o; };

test('programs of the editor load into the unit as they are', { skip }, () => {
  const b = start(), own = (i) => (i >= 0x22a && i <= 0x22f) || i === 0x384 || i === 0xaa; // copies that the unit makes; AA: the last style part it played
  for (const seed of all ? [1, 2, 3, 4, 5, 6, 7, 8] : [1, 2, 3]) { const d = mixed(seed, /^style$/); d[0x1ef] |= 1; b.load(d, 'X'); d[0x76] &= ~4; assert.equal(diff(b.record(), d, own), '', `program ${seed}`); }
});

test('the pages of the unit show what the editor shows', { skip }, () => {
  const COLUMNS = [['lw', 30, 64], ['u3', 64, 96], ['u2', 96, 128], ['u1', 128, 162]], ROWS = [31, 55, 79, 103, 127], MIXER = [[, 'curve', 'vmin', 'vmax'], [, 'eqHf', 'eqHg'], ['eqMf', 'eqMg', 'eqMq', 'eqLf', 'eqLg'], [, 'pup', 'pdn', 'holdPed'], ['levh', 'levv', 'bend'], ['oct', 'coarse', 'fine', 'mono', 'porta'], ['e74', 'e71', 'e73', 'e75', 'e72'], ['e76', 'e77', 'e78']]; // eslint-disable-line no-sparse-arrays
  const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'], SCALE = Object.fromEntries(NOTES.flatMap((t, i) => [[`${t.padEnd(2)} Switch`, `scOn${i}`], [t, `scVal${i}`]]));
  const PAGES = [['LCD_R_L4', { 'Fill Rit.': 'fillRit', Zone: 'zone', 'T.Ch. Acc/Rit': 'accel', Type: 'arrType', 'T.Ch. CPT': 'cpt', ArrangerHold: 'arrHold', 'T.Ch. FillRit': 'fillAmt', FillInHalfBar: 'halfBar' }],
    ['LCD_R_L5', { Switch: 'mion', Type: 'miType', Level: 'mivol', 'Exp Pedal': 'miped', 'Hold Pedal': 'miholdPed', 'Asgn Lever H': 'milevh', 'Bend Range': 'mibend', 'Asgn Lever V': 'milevv' }], ['LCD_R_U2', { 'Reverb Send': 'mirev', 'Chorus Send': 'micho' }],
    ['LCD_R_EXIT LCD_R_R3', SCALE], ['LCD_R_U2', SCALE], ['LCD_R_U3', SCALE], ['LCD_R_EXIT LCD_R_R2', { Upper1: 'scu1', Upper2: 'scu2', Upper3: 'scu3', Lower: 'sclw', Style: 'scstyle' }],
    ['LCD_R_EXIT LCD_R_R5', Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((i) => [`AsgnableSW ${i}`, `sw${i}`]))], ['LCD_R_U2', { CtrlPedalSW: 'pedSw', CtrlPedalCnt: 'pedCnt' }]];
  const PAD = { 'Pad Type': 'p1type', Volume: 'p1vol', 'Reverb Send': 'p1rev', Velocity: 'p1vel', 'Chorus Send': 'p1cho', Hold: 'p1hold', MFX: 'p1mfx', 'Exp Pedal': 'p1ped' };
  for (const seed of all ? [1, 2, 3, 4, 5, 6, 7, 8] : [3]) {
    const b = start(), d = mixed(seed, /^style$/), bad = []; let n = 0; d[0x1ef] |= 1; d[0x76] &= ~4; b.load(d, 'X'); const same = (what, unit, k) => { n++; if (plain(unit) !== plain(shown(k, d))) bad.push(`${what} ${k}: ${unit} / ${shown(k, d)}`); };
    let l = at(b, 'MENU LCD_R_L2 LCD_R_L1'); const grid = (what, rows, keys, digits) => { const m = [...new Map(l.filter((q) => !/[A-Z][a-z]+ [A-Z(a-z]/.test(q[3])).map((q) => [`${q[1]},${q[2]}`, q])).values()]; for (const [p, lo, hi] of COLUMNS) keys.forEach((k, i) => { if (shown(p + k, d) === null) return; const q = m.find((c) => c[1] >= lo && c[1] < hi && c[2] === rows[i] && c[3].trim() && (!digits || /\d/.test(c[3]))); same(what, q?.[3], p + k); }); };
    l = l.slice(l.findLastIndex((q) => /^Keyboard Part Mixer$/.test(q[3].trim()))); grid('mixer', [31, 55, 79, 100], ['rev', 'cho', 'pan', 'vol'], true); at(b, 'LCD_L_U4'); MIXER.forEach((keys, i) => { l = at(b, 'LCD_L_U5'); grid(`mixer ${i + 2}`, ROWS, keys); });
    b.ops(`${HOME} MENU LCD_R_L2`); for (const [keys, names] of PAGES) { const o = pairs(at(b, keys)); assert.ok(Object.keys(o).some((k) => names[k]), `${keys}: ${Object.keys(o)}`); for (const [k, v] of Object.entries(o)) if (names[k]) same(keys, v, names[k]); }
    b.ops('LCD_R_EXIT'); for (const keys of ['LCD_R_R4', 'LCD_L_U5']) for (const [k, v] of Object.entries(pairs(at(b, keys)))) if (PAD[k] && shown(PAD[k], d) !== null) same('pad 1', v, PAD[k]);
    assert.deepEqual(bad, [], `program ${seed}`); assert.ok(n > 150, `${n} values`);
  }
});

test('the page of the multi effect shows every value as the editor does', { skip }, () => {
  const list = all ? D.MFX.map((_m, i) => i) : [5, 22, 69, 82]; let b = null; const count = { n: 0 };
  list.forEach((type, k) => {
    if (k % 12 === 0) b = start(); const d = D.initProgram(); let r = type * 17 + 5; const rnd = (m) => { r = (r * 1103515245 + 12345) % 2147483648; return Math.floor(r / 65536) % m; }; writeParam(d, D.byKey.get('mfxType'), type); const keys = ['mfxCho', 'mfxRev', ...D.MFXORDER[type].map((_p, i) => `mfx${i}`).filter((q) => !view(q, d).hidden)];
    for (const q of keys) { const p = view(q, d); if (/^Damper$/.test(p.label)) { writeParam(d, p, 0); continue; } /* the hold pedal moves it */ if (p.options) writeParam(d, p, p.options[rnd(p.options.length)][0]); else { const { min, max } = paramRange(p); writeParam(d, p, min + rnd(max - min + 1)); } }
    b.ops(HOME); b.load(d, 'X'); b.ops('MENU LCD_R_L2 LCD_R_L2'); b.go(4e7); let l = at(b, 'LCD_R_L2'); const page = l.find((q) => /Keyboard Part MFX/.test(q[3]))[0], tabs = new Set(l.filter((q) => q[0] === page && q[2] === 145 && /^P\d/.test(q[3])).map((q) => q[3].trim())).size, got = [];
    for (let i = 0; i < tabs; i++) { if (i) l = at(b, `LCD_R_U${i + 1}`); got.push(...Object.entries(pairs(l.filter((q) => q[0] === page))).filter(([t]) => !/^(Chorus|Reverb) Send$/.test(t) || !i).filter(([t]) => !/^Dummy/.test(t)).map(([, v]) => plain(v))); }
    assert.deepEqual(got, keys.map((q) => plain(shown(q, d))), D.MFX[type][0]); count.n += got.length;
  });
  assert.ok(count.n > 40);
});

test('what the editor sends by MIDI is in the program that the unit writes, and in the demo unit', { skip }, () => {
  const b = start(); b.load(D.initProgram('X'), 'X'); b.ops(HOME); const sim = simulate(); sim.state.data.set(b.record());
  for (const m of D.liveMessages(mixed(1, /^style$/))) { b.tx(m, 3e6); sim.handle(Uint8Array.from(m)); } b.go(1e8); assert.equal(diff(write(b), sim.state.data, (i) => i === 0x19c), ''); // 19C: its own mark
});

test('whole messages: identity; a message with a wrong header or sum changes nothing and gets no answer inside the unit', { skip }, () => {
  const b = start(), M = [0, 0, 0, 0x1f], L = 0x0d627ce4, A = [0x18, 0, 2, 1]; b.scif[0].out.length = 0; b.tx([0xf0, 0x7e, 0x7f, 6, 1, 0xf7], 1e8); const id = b.scif[0].out.splice(0).filter((v) => v < 0xf8); assert.deepEqual(id, simulate().handle(Uint8Array.from([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]))[0]);
  // its sound engine answers a request, and the OS sends the answer to nobody: it is read from the memory
  const say = (m) => { b.cpu.w32(L, 0); b.tx([...m], 2e7); const n = b.cpu.r32(L); return n ? Array.from({ length: n }, (_, i) => b.cpu.r8(L + 4 + i)) : null; }, ask = rq1(M, 0x10, A, 1), now = () => say(ask)[12], put = (v) => dt1(M, 0x10, A, [v]);
  say(put(41)); assert.equal(now(), 41); for (const [what, m] of wrongHeaders(ask, M)) assert.equal(say(m), null, `a request with ${what}`); for (const [what, m] of wrongHeaders(put(82), M)) { say(m); assert.equal(now(), 41, `a write with ${what}`); } say(D.byKey.get('mfxDry').send(82, {}, D.initProgram())[0]); assert.equal(now(), 82);
});

test('the tones have the names that the unit shows', { skip }, () => {
  const step = all ? 10 : 97, listed = D.FLAT.map((t, i) => [t, i]).filter(([t]) => t[5]), pick = listed.filter((_t, i) => i % step === 3), parts = D.PARTS.slice(0, 4); let n = 0;
  for (let i = 0; i < pick.length; i += 4) { const b = start(), d = D.initProgram(); pick.slice(i, i + 4).forEach(([, k], j) => writeParam(d, D.byKey.get(`${parts[j].key}tone`), k)); b.load(d, 'X'); b.ops(HOME); b.go(1e8); const t = new Map(b.letters(1).filter((q) => q[1] === 72).map((q) => [q[2], q[3].trim()])); pick.slice(i, i + 4).forEach(([[name, hi, lo, pc, , no]], j) => { n++; assert.equal(t.get(57 + 22 * j), name.trim()); const same = D.FLAT.filter((q) => q[5] && q[1] === hi && q[2] === lo && q[3] === pc).map((q) => q[5]); assert.ok(same.includes(Number(t.get(50 + 22 * j))), `${no} ${name}: ${t.get(50 + 22 * j)}`); }); } // some tones are in two groups
  assert.ok(n > 12);
});

// The page Remote: Rx of the channels Basic and Style is switched on with the buttons of the unit, as the page Connect asks for it
const receive = (b, page, more = '') => { b.ops(`MENU LCD_R_R5 LCD_R_R4 ${page} LCD_R_R1 LCD_R_INC ${more} ${HOME} LCD_R_EXIT`); b.letters(1); };
const remote = def.objects.find((o) => o.key === 'remote'), P = (k) => remote.params.find((p) => p.key === k), LIST = 're/roland/arr/ea7fs/00/My UPSs/My UPS 000.UPS';
test('the channels from the factory are those of the page Remote', { skip }, () => {
  const b = start(), d = remote.init(); for (const [page, k] of [['LCD_R_R1', 'bch'], ['LCD_R_L2', 'sch']]) { const o = pairs(at(b, `MENU LCD_R_R5 LCD_R_R4 ${page}`)); assert.equal(o['Rx Channel'], String(readParam(d, P(k))), page); assert.equal(o.Rx, 'Off'); b.ops(`${HOME} LCD_R_EXIT`); }
});
test('part switches: each one moves its own mark in the User Program, and only with Rx on', { skip }, () => {
  const b = start(), d = remote.init(), keys = remote.params.filter((p) => /^sw/.test(p.key)), before = b.record(); const send = (p, v) => p.send(v, {}, d).forEach((m) => b.tx(m, 4e7)); send(P('sw10'), 0); assert.equal(diff(b.record(), before), ''); receive(b, 'LCD_R_R1');
  const MARK = { 10: [0x56, 7], 13: [0x57, 7], 25: [0x58, 7], 11: [0x59, 7], 26: [0x5d, 7], '1a': [0x5e, 7], '1b': [0x5f, 7], '1c': [0x60, 7], '1d': [0x61, 7], '1e': [0x62, 7], '1f': [0x63, 7], 18: [0x64, 7], 19: [0x65, 7], 20: [0x5e, 3], 21: [0x5f, 4], 22: [0x61, 4], 23: [0x5e, 4], 24: [0x60, 4] }; assert.equal(keys.length, 18);
  for (const p of keys) { const [o, bit] = MARK[p.key.slice(2)], want = before.slice(); want[o] |= 1 << bit; send(p, 0); assert.equal(diff(b.record(), want), '', `${p.label} off`); send(p, 1); assert.equal(diff(b.record(), before), '', `${p.label} on`); }
  for (const i of [0, 1, 2, 3, 4, 5, 6, 7]) { const p = D.byKey.get(`s${i}on`); p.send(0).forEach((m) => b.tx(m, 4e7)); assert.equal(readParam(b.record(), p), 0, p.key); p.send(1).forEach((m) => b.tx(m, 4e7)); assert.equal(readParam(b.record(), p), 1, p.key); }
});
test('styles and sections by MIDI: number, name and section of the unit', { skip }, () => {
  const b = start(), d = remote.init(), type = 0x0cf46a45, last = 0x0d1e1321; receive(b, 'LCD_R_L2', 'LCD_R_R3 LCD_R_INC'); // number of the section in its kind, program number taken last
  // the update holds 295 of the 695 style files; two of them (305, 322) the unit loads neither by MIDI nor with a User Program
  const DIR = 're/roland/arr/ea7fs/02/STYLE', files = new Set(fs.existsSync(DIR) ? fs.readdirSync(DIR) : []), styles = P('rstyle').options, here = styles.filter(([i, n]) => files.has(`${n.slice(5)}.STL`) && i !== 305 && i !== 322).map(([i]) => i), pick = all ? here : here.filter((_, k) => k % 40 === 7);
  for (const i of pick) { writeParam(d, P('rstyle'), i); b.tx(P('rstyle').send(i, {}, d).flat(), 1e8); const r = b.record(); assert.equal(r[0xa7] * 256 + r[0xa8], i); assert.equal(`${String(i + 1).padStart(4, '0')} ${String.fromCharCode(...r.subarray(0x400, 0x400 + 40)).split('\0')[0].split(/[\\/]/).at(-1).replace(/\.STL$/i, '').trim()}`, styles[i][1]); }
  const before = b.record(); for (const [i, n] of P('rsection').options) { writeParam(d, P('rsection'), i); const m = P('rsection').send(i, {}, d); b.tx(m.flat(), 5e7); assert.equal(b.cpu.r8(last), m[0][1], n); if (/^(Intro|Ending|Variation)/.test(n)) assert.equal(b.cpu.r8(type), +n.slice(-1) - 1, n); }
  assert.equal(diff(b.record(), before, (k) => k === 0xa9 || k === 0xaa), '', 'a section changes its own two bytes only'); P('rvol').send(44, {}, d).forEach((m) => b.tx(m, 5e7)); assert.deepEqual([...b.record().subarray(8, 16)], Array(8).fill(44));
});
test('User Programs by MIDI: the number in the open list', { skip: skip || (fs.existsSync(LIST) ? false : 'no list') }, () => {
  const b = start(), d = remote.init(), list = D.readFile(new Uint8Array(fs.readFileSync(LIST))); receive(b, 'LCD_R_R1');
  for (const n of [0, 3, list.length - 1]) { writeParam(d, P('rupg'), n); b.tx(P('rupg').send(n, {}, d).flat(), 3e8); assert.deepEqual([...b.record().subarray(0x77, 0x8f)], [...list[n].subarray(0x77, 0x8f)], `program ${n + 1}`); }
});
test('scale tune by MIDI reaches the sound engine: 12 values of each keyboard part', { skip }, () => {
  const b = start(), c = b.cpu, AT = [0x0d644fb9, 0x0d6450e9, 0x0d645511, 0x0d6453e1]; for (let i = 0; i < 4; i++) { const v = Array.from({ length: 12 }, (_, k) => (17 + 9 * k + 5 * i) & 127); b.tx(scaleMessage(i, v), 6e7); assert.deepEqual(v.map((_, k) => c.r8(AT[i] + k)), v, `part ${i}`); }
});
