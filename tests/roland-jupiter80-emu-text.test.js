// The Roland Jupiter-80 editor against the unit's own OS 2.11, run in tools/roland/sn (skipped without the tools or the images), third part:
// a setting sent to the unit shows on the unit's own screen page with the text the editor gives it, and what 128 means in a zone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { intToAddr, dt1 } from '../js/core/midi/roland.js';
import { writeParam } from '../js/core/model/memmap.js';
import def, { _test as T, MODEL } from '../js/devices/defs/roland-jupiter80.js';
import { OFFSET_NAMES } from '../js/devices/defs/roland-jupiter80-fw.js';
import { skip, on } from './helpers/jupiter80-emu.js';

const plain = (s) => String(s).toLowerCase().replace(/([a-z])-(?=[a-z])/g, '$1').replace(/[^a-z0-9+\-]/g, '');
/** The OS's screen model: a page of settings by number; get (item, place) the value now, text (item, value), name (item). */
function screens() {
  const b = on().u.b, c = b.cpu;
  const call = (group, method, ...a) => { const o = b.call(0x0c0fac58, 0x0f13f198, group) >>> 0, at = (c.r32(o) >>> 0) + 8 * method; return b.call(c.r32(at + 4) >>> 0, o + ((c.r16(at) << 16) >> 16), ...a) | 0; };
  const line = (group, method, ...a) => { const s = (c.r[15] - 0x4000) >>> 0; c.w8(s, 0); call(group, method, s, ...a); return b.str(s).trim(); };
  return { name: (g, i) => line(g, 9, i, 0), text: (g, i, v) => line(g, 12, i, v), get: (g, i, place) => call(g, 3, i, place) };
}
// what the unit writes in other words: [the editor, the unit]
const SAME = [
  [/^AFT$/, /^AFTERTOUCH$/], [/^BEND$/, /^PITCH BEND$/], [/^BEND-(UP|DOWN)$/, /^BEND (UP|DOWN)$/], [/^OFF$/, /^000: OFF$|^-$/], [/^MUTE$/, /^M$/], [/^---$/, /^OFF$/], [/^C-1$/, /^C -$/], [/cent$/, /\[Hz\]$/],
  [/dB$/, /^\d+$/], [/^SUPER-SAW$/, /^SP-SAW$/], [/^\d+$/, /^\(NOT READY\)$/], [/^SYS$/, /^SYSTEM$/], [/^REG$/, /^REGISTRATION$/], [/^REG-(UP|DOWN)$/, /^REGISTRATION (UP|DOWN)$/],
  [/^16TH$/, /^\x11$/], [/^8TH$/, /^\x12$/], [/^CC\d\d \S/, /^CC\d\d$/], // a note sign; the matrix control page has no controller names
];
const alike = (mine, os) => {
  const [m, o] = [String(mine), os.replace(/^Ch ?/, '').replace(/ \([A-G]#?\)$/, '')]; // "Ch 1", "+1 (C#)"
  return plain(m) === plain(o) || Number.parseFloat(m) === Number(o || NaN) || (/^\d+$/.test(m) && [`+${m}`, `-${m}`].includes(o)) || SAME.some(([a, b]) => a.test(m) && b.test(o));
};
const PAGES = { registration: [5, 6, 7, 8, 9, 10, 30], liveset: [11, 12, 21], tone: [24, 25], system: [0, 1, 2, 4] };

for (const [key, least] of [['registration', 150], ['liveset', 130], ['tone', 23], ['system', 60]]) test(`Jupiter-80: the ${key} page of the editor and the screens of the unit give a value the same text`, { skip }, () => {
  const { raw, send } = on(), s = screens(), o = def.objects.find((x) => x.key === key), e = o.init(), items = [], seen = new Set(), bad = [];
  T.reset();
  if (key === 'tone') { send(dt1(MODEL, 0x10, intToAddr(T.layerAt(0, 0) + 6), [93, 0, 0])); }
  for (const g of PAGES[key]) for (let i = 0; i < 108; i++) { let n = ''; try { n = s.name(g, i); } catch { break; } if (n) items.push([g, i, plain(n)]); }
  let compared = 0;
  for (const p of o.params) {
    const names = [plain(OFFSET_NAMES[p.plain] ?? p.plain ?? p.label), plain(p.label)], id = `${p.section.replace(/^([lt])\d$/, '$1')} ${p.group.replace(/\d+$/, '')} ${names[0]}`, where = items.filter(([, , n]) => names.includes(n));
    if (p.hidden || p.readOnly || p.picker || !where.length || seen.has(id)) continue;
    seen.add(id);
    const part = T.BUILT[key].parts.find((x) => p.offset >= x.offset && p.offset < x.offset + x.size), q = p.dynamic ? { ...p, ...p.dynamic(e, { data: {} }) } : p;
    const all = q.options ? q.options.map(([v]) => v) : [q.min, Math.round((q.min + q.max) / 2), q.max], values = all.length > 45 ? [...all.slice(0, 6), ...all.slice(-6)] : [...new Set(all)];
    const places = key === 'tone' ? [0x1000] : [0, 1, 2, 3], rows = where.flatMap(([g, i]) => places.map((place) => ({ g, i, place, got: [] })));
    const was = e.slice(p.offset, p.offset + (p.nibbles || 1));
    const put = (bytes) => raw(dt1(MODEL, 0x10, intToAddr(part.address + p.offset - part.offset), Array.from(bytes)), 3e5, 6e5);
    for (const v of values) {
      writeParam(e, { ...p, dynamic: undefined, options: undefined }, v); put(e.slice(p.offset, p.offset + (p.nibbles || 1)));
      const mine = q.options ? q.options.find(([x]) => x === v)[1] : q.format ? q.format(v) : String(v);
      for (const r of rows) { const now = s.get(r.g, r.i, r.place); r.got.push([v, mine, now, s.text(r.g, r.i, now)]); }
    }
    e.set(was, p.offset); put(was);
    const row = rows.find((r) => new Set(r.got.map((x) => x[2])).size === values.length); // the item of the screen that follows this setting
    if (!row || values.length < 2) continue;
    compared++;
    for (const [v, mine, , os] of row.got) if (!alike(mine, os)) bad.push(`${id} ${v}: "${mine}", the unit "${os}"`);
  }
  assert.deepEqual(bad, []);
  assert.ok(compared >= least, `${compared} settings compared`);
});

test('Jupiter-80: 128 in a zone sends no bank, program, level or pan on MIDI OUT', { skip }, () => {
  const { u, send } = on(), zone = T.REG + 0x1000, port = u.sa.scif[0]; // 00 00 20 00 on the registration
  const sent = (at, bytes) => { const from = port.out.length; send(dt1(MODEL, 0x10, intToAddr(at), bytes)); u.run(1.5e7); return port.out.slice(from).filter((x) => x !== 0xfe); };
  sent(T.REG + 19, [1]); sent(zone + 11, [0]);
  const values = (msb, lsb, pc, level, pan) => [msb >> 4, msb & 15, lsb, pc >> 4, pc & 15, level >> 4, level & 15, pan >> 4, pan & 15];
  sent(zone, values(5, 6, 7, 70, 90));
  const on1 = sent(zone + 11, [1]);
  const has = (list, bytes) => list.some((_x, i) => bytes.every((b, k) => list[i + k] === b));
  for (const m of [[0xc0, 7], [7, 70], [10, 90]]) assert.ok(has(on1, m), `${m} in ${on1}`);
  sent(zone + 11, [0]); sent(zone, values(128, 0, 128, 128, 128));
  assert.deepEqual(sent(zone + 11, [1]), [0xb0, 7, 100, 10, 64], 'the level and pan sent before go back to neutral once');
  sent(zone + 11, [0]);
  assert.deepEqual(sent(zone + 11, [1]), []);
  sent(zone + 11, [0]);
});
