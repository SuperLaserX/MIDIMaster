// The Roland JUNO-Gi editor against the text its own screen pages give a value (tools/roland/sn/screens.mjs; skipped without the tools or the
// images): every setting that a page has under the same name is compared value by value. The unit has no page for the inside of a tone or a rhythm set.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import def from '../js/devices/defs/roland-juno-gi.js';
import { BLOCKS } from '../js/devices/defs/roland-juno-gi-fw.js';
import { M, skip } from './helpers/juno-gi-emu.js';

const url = new URL('../tools/roland/sn/screens.mjs', import.meta.url);
const tools = existsSync(url) ? await import(url) : null;
const PAGE = { setup: ['setup'], system: ['system'], mastering: ['mastering'], control: ['beam', 'control'], sync: ['sync'], solo: ['solo'], live: ['live'], play: ['arpeggio', 'live'], layer: ['layer'], layoff: ['layer'], part: ['layer'], partoff: ['layer'], mfx: ['mfx'], smfx: ['mfx'] };
/** The names of a page and of the SysEx blocks, made alike. */
const plain = (s) => s.toLowerCase().replace(/^layer |^part |^mfx (?!structure|control)|^arpeggio |^beam |^master (?!tune|key|level)|^keyboard (?=velocity|range|fade)|^live ?set (?!remain)|^common |^mastering |^system (?=tempo)|^side 1 |^phrase (?=octave|type)|^preview (?!phrase)|\(.*?\)| shift| number$/g, '')
  .replace(/^keyboard|^key (?=range|fade)/, '').replace(/^control pedal/, 'pedal').replace(/keyboard velocity$/, 'velocity').replace(/fade width/, 'fade').replace(/\bctrl\b/, 'control').replace(/^sys /, 'system ').replace(/polyphonic key pressure/, 'poly key press').replace(/channel pressure/, 'channel press')
  .replace(/^sub channel/, 'sub 1 channel').replace(/^sub(\d) channel/, 'sub $1 channel').replace(/^studio set control channel/, 'control channel').replace(/usb audio level/, 'usb level').replace(/usb audio to computer/, 'to computer').replace(/tempo override/, 'live set tempo switch').replace(/^liveset/, 'live set').replace(/^accent rate/, 'accent').replace(/^octave$/, 'oct').replace(/^octave range/, 'oct range')
  .replace(/^d#$|for d#/, 'for eb').replace(/for a#/, 'for bb').replace(/^system clock source/, 'clock source').replace(/^split range/, 'split point').replace(/^switch$/, 'on/off').replace(/^hold pedal$/, 'hold').replace(/continuous hold pedal/, 'continuous hold').replace(/^rolled chord type/, 'type').replace(/^midi clock output/, 'sync output').replace(/[^a-z0-9#]/g, '');
const text = (s) => String(s).toLowerCase().replace(/[\s[\]()]/g, '').replace(/^[+=]/, '').replace(/^(l?)0+(?=\d)/, '$1');
/** What the unit's screen writes in other words: [the editor, the unit]. */
const SAME = [
  [/^[A-G][#b]?-1$/, /^[A-G][#b]? ?-$/], [/^MUTE$/, /^M$/], [/^OFF$/, /^-$|^BYPASS$/], [/^\d$/, /^TYPE0\d$/], [/^(PLAY-ONLY|REC-ONLY|PLAY&REC|ALWAYS)$/, /^ON$/], [/^\d+ dB$/, /^[+-]?\d+/], [/^(PRESET|USER)$/i, /^(Preset|User)$/],
  [/^\d+ .+/, /^ArpStyle\d+$/], [/^CC\d\d /, /^CC\d\d$/], [/^(16TH|8TH)$/, /^[\x11\x12]$/], // a note sign
];
const loose = (s) => text(String(s).replace(/^\d\d:|\[Hz\]/g, '')).replace(/(?<=[a-z])-(?=[a-z])/g, '').replace(/[^a-z0-9#.+-]/g, ''); // the number of a chord form, the unit of a frequency, "TAP-TEMPO"
const alike = (mine, os) => SAME.some(([a, b]) => a.test(mine) && b.test(os)) || loose(mine) === loose(os) || mine.endsWith(` (${os})`);
// the page of these writes the plain number; its other pages have the words
const NOT = /^(layoff|partoff) (TV[AF] .*Velocity Curve|Bias (Level|Position)|LFO\d Rate|(Layer|Part) Delay Time)$/;

test('JUNO-Gi: a value has the text of the unit\'s screen', { skip: skip || (!tools && 'no emulator tools') }, () => {
  const u = M.bootGi({ cycles: 6e8 }), s = tools.screens(u), items = {}, bad = [], seen = new Set(), left = [];
  for (const page of new Set(Object.values(PAGE).flat())) { items[page] = new Map(); for (let i = 0; i < 170; i++) { let n; try { n = plain(s.name(page, i)); } catch { break; } if (n && !items[page].has(n)) items[page].set(n, i); } }
  const shown = (...x) => { try { const t = s.text(...x); return t === 'ERR' ? null : t; } catch { return null; } }; // a page that needs its own object
  let compared = 0;
  for (const o of def.objects) { const d = o.init(); for (const p of o.params) {
    const name = BLOCKS[p.block]?.[p.index]?.[2], key = `${p.block} ${name}`;
    if (!name || !PAGE[p.block] || p.hidden || p.kind === 'char' || p.fx || p.fxSlot !== undefined || p.bank || p.program || seen.has(key) || NOT.test(key)) continue;
    seen.add(key);
    const q = p.dynamic ? { ...p, ...p.dynamic(d, { data: {}, names: {}, settings: {} }, p) } : p, at = PAGE[p.block].map((g) => [g, items[g].get(plain(name))]).find(([, i]) => i !== undefined);
    if (!at) { left.push(`${key} [${plain(name)}]`); continue; }
    let limits; try { limits = s.limits(...at); } catch { left.push(`${key}: the page needs its own object`); continue; }
    const [min, max] = limits, values = q.options ? q.options.map(([v]) => v) : [...new Set([q.min, q.min + 1, q.min + 2, Math.round((q.min + q.max) / 2), q.max - 1, q.max])];
    if (max - min < q.max - q.min || max === min) { left.push(`${key}: ${min}..${max}, here ${q.min}..${q.max}`); continue; }
    compared++;
    for (const v of values) { const mine = q.options ? q.options.find(([x]) => x === v)[1] : q.format ? q.format(v) : String(v), os = shown(...at, v - q.min + min); if (os === null) continue; if (text(mine) !== text(os) && !alike(mine, os)) bad.push(`${key} ${v}: "${mine}", the unit "${os}"`); }
  } }
  if (process.env.SHOW) console.log(`compared ${compared}\n${left.join('\n')}`);
  assert.deepEqual(bad.slice(0, 80), []);
  assert.ok(compared >= 150, `${compared} settings compared`);
});
