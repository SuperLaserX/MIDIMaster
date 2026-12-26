// The G-70 editor against the unit's own OS 2.02, run in an emulator (tools/roland/arr/g70-ui.mjs). Skipped when the tools or the image are not there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { simulate } from '../js/devices/defs/roland-g70.js';
import * as D from '../js/devices/defs/roland-g70-data.js';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';
import { mixed } from './helpers/roland-g70.js';

const TOOL = new URL('../tools/roland/arr/g70-ui.mjs', import.meta.url), tool = fs.existsSync(TOOL) ? await import(TOOL.href) : null, skip = tool?.haveSnap() ? false : 'no image of the OS';
const diff = (a, b) => Array.from(a).map((v, i) => (v === b[i] ? '' : `${i.toString(16)}:${b[i]}>${v}`)).filter(Boolean).join(' '), fresh = () => tool.ui();
// the emulator has no styles, and the unit takes the settings of the style from a program when the style is there; the guitar page does not open in it
const LATER = /^(style|tempo|sync|zone|chord|bassInv|introAlt|accel|cpt|halfBar|fill|autoFill|dynArr|arrHold|s\d|g[A-Z]|elTone|acTone|song|midiSet)/;

test('the start program of the editor is the one that the unit has', { skip }, () => { const r = fresh().record(); r[0x101] = 0x46; r[0x12d] = 0x7f; assert.equal(diff(r, D.initProgram()), ''); });

test('programs of the editor load into the unit as they are, and its main page shows them', { skip }, () => {
  const b = fresh(); for (const seed of [1, 2, 3, 4]) { const d = mixed(seed, LATER); b.tx.clear(); b.load(d.slice(0, D.RECORD)); d[0x319] = b.record()[0x319]; if (d[0x32b] & 0x29) d[0x338] = b.record()[0x338]; /* the unit's own marks */ assert.equal(diff(b.record(), d), '', `program ${seed}`); assert.ok(b.show().includes(D.toneName(d, 0x77)) || !(d[0x1ef] & 1), `name of ${D.toneName(d, 0x77)}`); }
});

test('what the editor sends by MIDI sets the same bytes in the unit and in the demo unit', { skip }, () => {
  const b = fresh(), sim = simulate(), start = b.record(); sim.state.data.set(start); for (const seed of [1, 2]) { for (const m of D.liveMessages(mixed(seed, LATER))) { b.midi(m, 2e5); sim.handle(Uint8Array.from(m)); } b.go(5e6); assert.equal(diff(b.record(), sim.state.data), '', `program ${seed}`); }
});

test('the tones have the names that the unit shows', { skip }, () => {
  const b = fresh(), part = D.PARTS[0], d = D.initProgram(); let n = 0, seen = 0; for (let i = 7; i < D.FLAT.length; i += 131) { const [name, a] = D.FLAT[i]; if (a === 92) continue; writeParam(d, D.byKey.get('u1tone'), i); b.tx.clear(); for (const m of D.toneMessages(part, d)) b.midi(m, 1e5); b.go(8e6); const t = b.show(); assert.ok(t.includes(name) || t === '', `${name}: ${t}`); n++; if (t) seen++; } assert.ok(n > 18 && seen > n - 3, `${seen} of ${n} names seen`);
});

test('the pages Chorus and MFX of the unit show the values of the editor', { skip: skip || (fs.existsSync(new URL('../re/roland/arr/g70/pg/x4a.snap', import.meta.url)) ? false : 'no picture of the page') }, () => {
  const plain = (s) => String(s).toLowerCase().replace(/[^a-z0-9.+-]/g, '');
  for (const [key, type, order, at] of [['cho', 5, D.CHOORDER, [288, 57]], ['mfx', 35, D.MFXORDER, [140, 84]]]) {
    const b = tool.ui('pg/x4a.snap'), d = D.initProgram(); writeParam(d, D.byKey.get(`${key}Type`), type); order[type].forEach((p, i) => { if (p) writeParam(d, D.byKey.get(`${key}${i}`), Math.min(p[2], p[1] + 3 + i * 5)); });
    b.load(d.slice(0, D.RECORD)); b.tap(...at, 4e7); b.tx.clear(); b.tap(...at, 1.2e8); const t = plain(b.show()); // the first touch closes "Style not found"
    order[type].forEach((p, i) => { if (!p) return; const q = { ...D.byKey.get(`${key}${i}`), ...D.byKey.get(`${key}${i}`).dynamic(d, {}) }; assert.ok(t.includes(plain(formatParam(q, readParam(d, q)))), `${key} ${type}: ${q.label}`); });
  }
});
