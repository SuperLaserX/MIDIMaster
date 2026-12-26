// The Roland JUNO-STAGE editor against the text its own screen pages give a value (tools/roland/sn/screens.mjs; skipped without the tools or the
// image): every setting that a page has under the same name is compared value by value.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import def from '../js/devices/defs/roland-juno-stage.js';
import { ROWS } from '../js/devices/defs/roland-juno-stage-fw.js';

const url = new URL('../tools/roland/sn/screens.mjs', import.meta.url);
const tools = existsSync(url) ? { ...await import(url), ...await import('../tools/roland/sn/unit.mjs') } : null;
const PAGE = { setup: ['setup', 'arpeggio'], sysCommon: ['system'], sysCtl: ['control', 'beam'], perform: ['perform'], part: ['part'], zone: ['part'], pMfx: ['mfx'], group: ['group'], extInput: ['input'], mastering: ['mastering'] };
const FIRST = { patch: 606, tmt: 1004, tone: 1046, rhythm: 1243, key: 1578 }; // the numbers of its parameters start here
const plain = (s) => s.toLowerCase().replace(/^tone (?!delay|output|alternate|key)|^part |^patch (?!mode)|^keyboard |^mfx |\(.*?\)/g, '').replace(/switch/g, 'sw').replace(/^wmt\d /, '').replace(/[^a-z0-9#]/g, '');
const text = (s) => String(s).toLowerCase().replace(/[\s[\]()]/g, '').replace(/^[+=]/, '').replace(/^(l?)0+(?=\d)/, '$1');
/** What the unit's screen writes in other words: [the editor, the unit]. */
const SAME = [
  [/^[A-G][#b]?-1$/, /^[A-G][#b]? ?-$/], [/ dB$/, /^[+-]?\d+$/], [/^\d+$/, /^PART ?\d+$/], [/^\d+$/, /^TYPE\d+$/], [/^PATCH$/, /^PAT$/], [/^LOWER$/, /^LWR$/], [/^UPPER$/, /^UPR$/], [/^LOWER&UPPER$/, /^L&U$/],
  [/^NORMAL$/, /^NORM$/], [/^KEY-OFF-/, /^OFF-[ND]$/], [/^1\/1\.$|^2\/1$/, /^[\x15\x16]/], // a note sign
  [/^CONTINUOUS$/, /^CONT$/], [/^KEY-ON$/, /^K-ON$/], [/^REVERSE$/, /^REVS$/], [/^FIXED$/, /^FIX$/], [/^SAW-UP$/, /^SAWU$/], [/^SAW-DW$/, /^SAWD$/], [/^BEND-UP$/, /^BD-U$/], [/^BEND-DW$/, /^BD-D$/],
  [/^ON-IN$/, /^On<$/], [/^ON-OUT$/, /^On>$/], [/^OFF-IN$/, /^Off<$/], [/^OFF-OUT$/, /^Off>$/], [/^MUTE$/, /^M$/], [/^OFF$/, /^-$/], [/^NO-SEND$/, /^OFF$/],
  [/^L\+R$/, /^A$/], [/^L$/, /^1$/], [/^R$/, /^2$/], // output A and its sides, by the names of the jacks as the effects page has them
  [/^BYPASS$/, /^OFF$/], [/^BEND UP$/, /^BEND-UP$/], [/^BEND DOWN$/, /^BEND-DOWN$/], [/^TAP TEMPO$/, /^TAP-TEMPO$/], [/^BEND MODE$/, /^BEND-MODE$/], [/^HOLD$/, /^HOLD1$/],
  [/^ARP GRID$/, /^ARP-GRID$/], [/^ARP DURATION$/, /^ARP-DUR$/], [/^ARP MOTIF$/, /^ARP-MOTIF$/], [/^ARP OCTAVE UP$/, /^ARP-OCT-UP$/], [/^ARP OCTAVE DOWN$/, /^ARP-OCT-DW$/], [/^ARP STEP$/, /^ARP-STEP$/],
  [/^TRANSPOSE UP$/, /^TRNS-UP$/], [/^TRANSPOSE DOWN$/, /^TRNS-DW$/], [/^CHORUS SW$/, /^CHO-SW$/], [/^REVERB SW$/, /^REV-SW$/],
  ...[1, 2, 3].map((n) => [new RegExp(`^MFX${n} SW$`), new RegExp(`^MFX${n}-SW$`)]), ...[1, 2, 3, 4].map((n) => [new RegExp(`^SYS CTRL ${n} SRC$`), new RegExp(`^SYS-CTRL${n}$`)]),
  [/^AUTO$/, /^0$/], [/^-?[A-Z\d. &+]+$/, /^(---|[A-Z\d&+]+ ?):/i], // a category with its short name in front
];
// a controller has its name after its number
const alike = (mine, os) => (/^CC\d\d$/.test(os) && mine.startsWith(`${os} `)) || SAME.some(([a, b]) => a.test(mine) && b.test(os));
// D Beam Select: the setup page's texts are left over from another unit; its SYSTEM GENERAL page has its own four (gen_juno.mjs).
// Else the page gives a number or nothing where the display draws a text itself; the key of a transposition is shown beside its number
const NOT = /^(setup (D Beam Select|Knob Select|Transpose Value)|perform MFX\d Control Channel|part Part Octave Shift)$/;

test('JUNO-STAGE: a value has the text of the unit\'s screen', { skip: tools?.haveImage('junostage') ? false : 'no emulator tools or image' }, () => {
  const u = tools.boot('junostage', { rate: 4, cycles: 6e8 }), s = tools.screens(u), fields = tools.fieldLists(u), items = {}, bad = [], seen = new Set();
  for (const page of new Set(Object.values(PAGE).flat())) { items[page] = new Map(); for (let i = 0; i < 170; i++) { let n; try { n = plain(s.name(page, i)); } catch { break; } if (n && !items[page].has(n)) items[page].set(n, i); } }
  const shown = (...x) => { try { const t = s.text(...x); return t === 'ERR' ? null : t; } catch { return null; } }; // a page that needs its own object
  let compared = 0, lists = 0;
  for (const o of def.objects) { const d = o.init(); for (const p of o.params) {
    const name = ROWS[p.block]?.[p.index]?.[0], key = `${p.block} ${name}`;
    if (!name || p.hidden || p.kind === 'char' || p.fx || p.fxSlot !== undefined || p.wave || p.bank || p.program || seen.has(key) || NOT.test(key)) continue;
    seen.add(key);
    const q0 = p.dynamic ? { ...p, ...p.dynamic(d, { data: {}, names: {}, settings: {} }, p) } : p;
    const field = FIRST[p.block] && fields.get(FIRST[p.block] + ROWS[p.block].slice(0, p.index).reduce((n, r) => n + r[1], 0));
    if (field && q0.options) { compared++; lists++; for (const [v, mine] of q0.options) { const os = field.list[v - p.min]; if (text(mine) !== text(os) && !alike(mine, os)) bad.push(`${key} ${v}: "${mine}", the unit's page "${os}"`); } continue; }
    const at = (PAGE[p.block] ?? []).map((g) => [g, items[g].get(plain(name))]).find(([, i]) => i !== undefined);
    if (!at) continue;
    const q = q0, [min, max] = s.limits(...at);
    const values = q.options ? q.options.map(([v]) => v) : [...new Set([q.min, q.min + 1, q.min + 2, Math.round((q.min + q.max) / 2), q.max - 1, q.max])];
    if (max - min !== q.max - q.min || max === min) continue; // another range: the page shows part of the values
    compared++;
    for (const v of values) { const mine = q.options ? q.options.find(([x]) => x === v)[1] : q.format ? q.format(v) : String(v), os = shown(...at, v - q.min + min); if (os === null) continue; if (text(mine) !== text(os) && !alike(mine, os)) bad.push(`${key} ${v}: "${mine}", the unit "${os}"`); }
  } }
  assert.deepEqual(bad.slice(0, 60), []);
  if (process.env.SHOW) console.log(`compared ${compared} ${lists}`);
  assert.ok(compared >= 150, `${compared} settings compared, ${lists} of them with a list of the patch pages`);
});
