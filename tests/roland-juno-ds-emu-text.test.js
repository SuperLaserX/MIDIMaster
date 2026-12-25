// The Roland JUNO-DS editor against the text its own screen pages give a value (tools/roland/sn/screens.mjs; skipped without the tools or the
// image): every setting that a page has under the same name is compared value by value.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import def from '../js/devices/defs/roland-juno-ds.js';
import { ROWS } from '../js/devices/defs/roland-juno-ds-fw.js';

const url = new URL('../tools/roland/sn/screens.mjs', import.meta.url);
const tools = existsSync(url) ? { ...await import(url), ...await import('../tools/roland/sn/unit.mjs') } : null;
const PAGE = { setup: ['setup', 'arpeggio'], sysCommon: ['system'], sysCtl: ['control'], perform: ['perform'], part: ['part'], zone: ['part'], patch: ['patch'], tmt: ['patch'], tone: ['patch'], midi: ['part'], pMfx: ['mfx'], pChorus: ['chorus'], pReverb: ['reverb'], vocal: ['vocal'], rhythm: ['patch'], key: ['patch'], mastering: ['system'], extInput: ['system', 'setup'] };
const plain = (s) => s.toLowerCase().replace(/^tone (?!delay|output|alternate|key)|^part |^patch (?!mode)|^keyboard |^mfx |\(.*?\)/g, '').replace(/switch/g, 'sw').replace(/^wmt\d /, '').replace(/[^a-z0-9#]/g, '');
const text = (s) => String(s).toLowerCase().replace(/[\s[\]()]/g, '').replace(/^[+=]/, '').replace(/^(l?)0+(?=\d)/, '$1');
/** What the unit's screen writes in other words: [the editor, the unit]. */
const SAME = [
  [/^[A-G][#b]?-1$/, /^[A-G][#b]? ?-$/], [/ dB$/, /^[+-]?\d+$/], [/^\d+$/, /^PART ?\d+$/], [/^\d+$/, /^TYPE\d+$/], [/^PATCH$/, /^PAT$/], [/^LOWER$/, /^LWR$/], [/^UPPER$/, /^UPR$/], [/^LOWER&UPPER$/, /^L&U$/],
  [/^NORMAL$/, /^NORM$/], [/^KEY-OFF-/, /^OFF-[ND]$/], [/^1\/1\.$|^2\/1$/, /^[\x15\x16]/], // a note sign
  [/^AUTO$/, /^0$/], [/^-?[A-Z\d. &+]+$/, /^(---|[A-Z\d&+]+ ?):/i], // a category with its short name in front
];
// the page gives a number or nothing where the display draws a text itself; the key of a transposition is shown beside its number
const NOT = /^(setup (Knob Select|Transpose Value)|perform MFX\d Control Channel|part Part Octave Shift)$/;

test('JUNO-DS: a value has the text of the unit\'s screen', { skip: tools?.haveImage('junods') ? false : 'no emulator tools or image' }, () => {
  const s = tools.screens(tools.boot('junods')), items = {}, bad = [], seen = new Set();
  for (const page of new Set(Object.values(PAGE).flat())) { items[page] = new Map(); for (let i = 0; i < 170; i++) { let n; try { n = plain(s.name(page, i)); } catch { break; } if (n && !items[page].has(n)) items[page].set(n, i); } }
  let compared = 0;
  for (const o of def.objects) { const d = o.init(); for (const p of o.params) {
    const name = ROWS[p.block]?.[p.index]?.[0], key = `${p.block} ${name}`;
    if (!name || p.hidden || p.kind === 'char' || p.fx || p.fxSlot !== undefined || p.wave || p.bank || p.program || seen.has(key) || NOT.test(key)) continue;
    seen.add(key);
    const at = (PAGE[p.block] ?? []).map((g) => [g, items[g].get(plain(name))]).find(([, i]) => i !== undefined);
    if (!at) continue;
    const q = p.dynamic ? { ...p, ...p.dynamic(d, { data: {}, names: {}, settings: {} }, p) } : p, [min, max] = s.limits(...at);
    const values = q.options ? q.options.map(([v]) => v) : [...new Set([q.min, q.min + 1, q.min + 2, Math.round((q.min + q.max) / 2), q.max - 1, q.max])];
    if (max - min !== q.max - q.min || max === min) continue; // another range: the page shows part of the values
    compared++;
    for (const v of values) { const mine = q.options ? q.options.find(([x]) => x === v)[1] : q.format ? q.format(v) : String(v), os = s.text(...at, v - q.min + min); if (text(mine) !== text(os) && !SAME.some(([a, b]) => a.test(mine) && b.test(os))) bad.push(`${key} ${v}: "${mine}", the unit "${os}"`); }
  } }
  assert.deepEqual(bad, []);
  assert.ok(compared >= 150, `${compared} settings compared`);
});
