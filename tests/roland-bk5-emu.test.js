// The BK-5 editor against the unit's own OS 1.05, run in an emulator (tools/roland/arr/bk5-ui.mjs). Skipped when the tools or the image are not there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { simulate } from '../js/devices/defs/roland-bk5.js';
import * as D from '../js/devices/defs/roland-bk5-data.js';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';
import { mixed } from './helpers/roland-bk5.js';
import { wrongHeaders } from './helpers/roland-header.js';

const TOOL = new URL('../tools/roland/arr/bk5-ui.mjs', import.meta.url), tool = fs.existsSync(TOOL) ? await import(TOOL.href) : null, skip = tool?.haveSnap() ? false : 'no image of the OS';
const x = (n) => n.toString(16), diff = (a, b, ok = () => false) => Array.from(b.subarray(0, D.RECORD)).map((v, i) => (v === a[i] || ok(i) ? '' : `${x(i)}:${x(v)}>${x(a[i])}`)).filter(Boolean).join(' ');
// The update holds no rhythms, so the unit takes its own first one, with the settings that belong to a rhythm; 22A-232 is a copy of its own.
const LATER = /^(rhythm|tempo|sync|fill|accel|cpt|bassInv|halfBar|s\d|lwmono|u1on|song)/, OWN = (i) => (i >= 8 && i < 0x10) || (i >= 0x5e && i < 0x66) || (i >= 0x91 && i <= 0xa8) || i === 0xc3 || (i >= 0x1e5 && i <= 0x1e7) || i === 0x1f3 || i === 0x1f5 || (i >= 0x22a && i <= 0x232) || i === 0x19a || i === 0x319 || (i >= 0x400 && i < 0x600);
const shown = (key, d) => { const p0 = D.byKey.get(key), p = p0.dynamic ? { ...p0, ...p0.dynamic(d, {}) } : p0; return formatParam(p, readParam(d, p)); }, plain = (t) => String(t).toLowerCase().replace(/^\d+:/, '').replace(/[^a-z0-9.+-]/g, '');

test('performances of the editor load into the unit as they are', { skip }, () => {
  const b = tool.ui(), s = b.snapshot(); assert.equal(diff(b.record(), D.initPerformance(), OWN), '');
  for (const seed of [1, 2, 3, 4]) { b.restore(s); const d = mixed(seed, LATER); b.load(d.slice(0, D.RECORD), 1e9); assert.equal(diff(b.record(), d, OWN), '', `performance ${seed}`); }
});

test('the pages of the unit show what the editor shows: tone, levels, pan and the multi effects', { skip }, () => {
  const b = tool.ui(), s = b.snapshot(); let n = 0, last = [];
  for (const type of [14, 35, 60, 77]) {
    b.restore(s); const d = mixed(type, LATER); d[0x1ef] |= 1; writeParam(d, D.byKey.get('mfxType'), type); const list = D.MFXORDER[type]; list.forEach((p, i) => { if (p) writeParam(d, D.byKey.get(`mfx${i}`), p[1] + ((i * 7 + 3) % (p[2] - p[1] + 1))); }); b.load(d.slice(0, D.RECORD), 1e9); const own = b.snapshot();
    b.text(); b.ops('6 +4 0 0'); b.go(1e8); const at = (y) => last.filter((t) => t[1] === y && t[0] > 70).at(-1)?.[2]; last = b.text(); assert.deepEqual([at(32), at(47), at(62), at(77), at(92)].map(plain), ['u1tone', 'u1vol', 'u1rev', 'u1cho', 'u1pan'].map((k) => plain(k === 'u1tone' ? D.toneName(d, 0x77) : shown(k, d))), `Tone Part View, ${type}`);
    b.restore(own); b.text(); b.ops('6 +4 0 +1 0 +2 0'); b.go(1e8); const page = new Map(b.text().filter((t) => t[0] > 70 && t[1] > 40).map((t) => [t[1], t[2]])), rows = [...page].sort((p, q) => p[0] - q[0]).map((t) => plain(t[1])), want = list.flatMap((p, i) => (p ? [plain(shown(`mfx${i}`, d))] : []));
    assert.deepEqual(rows, want.slice(0, rows.length), D.MFX[type][0]); n += rows.length;
  }
  assert.ok(n > 16, `${n} rows`);
});

test('what the editor sends by MIDI sets the same bytes in the unit and in the demo unit', { skip }, () => {
  const b = tool.ui(), sim = simulate(); for (const seed of [1, 2]) { sim.state.data.set(b.record()); const d = mixed(seed, LATER); for (const m of D.liveMessages(d)) { b.tx(m, 2e7); sim.handle(Uint8Array.from(m)); } b.go(2e8); b.capture(); assert.equal(diff(b.record(), sim.state.data, (i) => i === 0x19a), '', `performance ${seed}`); }
});

test('the tones have the names that the unit shows', { skip }, () => {
  const b = tool.ui(), part = D.PARTS[0], d = D.initPerformance(); b.ops('6 +4 0 0'); b.go(1e8); b.text(); let n = 0; for (let i = 5; i < D.FLAT.length; i += 97) { const name = D.FLAT[i][0]; writeParam(d, D.byKey.get('u1tone'), i); for (const m of D.toneMessages(part, d)) b.tx(m, 2e6); b.go(1.5e8); const t = b.text().filter((q) => q[1] === 32).at(-1)?.[2]; assert.equal(t?.trim(), name.trim(), `${i}`); n++; } assert.ok(n > 12);
});

// the unit answers no request, so there are writes only
test('a whole message with a wrong header or sum changes nothing', { skip }, () => {
  const b = tool.ui(), p = D.byKey.get('mfxDry'), msg = (v) => p.send(v, {}, D.initPerformance())[0], send = (m) => { b.tx([...m], 3e7); b.capture(); return b.record()[p.offset]; };
  assert.equal(send(msg(41)), 41); for (const [what, m] of wrongHeaders(msg(82), [0, 0, 0x54])) assert.equal(send(m), 41, what); assert.equal(send(msg(82)), 82);
});
