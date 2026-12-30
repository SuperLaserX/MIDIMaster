// TC-Helicon VoiceTone Harmony-G XT and VoiceTone Synth: what the two small pedals share. Messages, memory and simulator come from tchelicon-vl2-common.js (plain),
// the editor from tchelicon-vl2-editor.js. Read in the units' own programs and checked in an emulator; see docs/devices/tchelicon-voicetone-harmony-gxt.md
// and docs/devices/tchelicon-voicetone-synth.md.
import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { clampTo, nameOf, range } from './tchelicon-vl2-common.js';

export const ONOFF = [[0, 'Off'], [1, 'On']], KEYS = 'C C# D D# E F F# G G# A A# B'.split(' '), FAMILY = 'tchelicon-voicetone-small';
/** Both programs keep every character of a name; the editor keeps to those a keyboard has. */
export const ASCII = String.fromCharCode(...range(95).map((i) => 32 + i));
/** A list from its texts; the first has the value from. */
export const list = (texts, from = 0) => texts.map((t, i) => [from + i, t]);
export const numbers = (a, b) => range(b - a + 1).map((i) => [a + i, String(a + i)]);
/** The microphone button: bit 0 switches it on, bit 1 and bit 2 choose what it does. The program looks at bit 2 first. */
export const micButton = (two, four) => ['Off', 'On, without a function', 'Off (2)', two, 'Off (4)', four, 'Off (6)', `${four} (7)`, 'Off (8)'];
/** The controls for makeEditor. make(add): add(where, role, label, group, more). part: [shift, mask] or {from, to} for a piece of a value. */
export function makeSmallControls(u, { build, layout, setupLayout, groups = {}, setupGroups = {}, toEffects, fromEffects }) {
  const { PRESET, SETUP, at, atSetup, val, setVal, setupVal, setSetup, get, put, clean, initPreset, setName } = u, P = [], S = [], byRole = new Map();
  const adder = (l, letter, rows, find, read, write) => (role, label, group, { part, ...more } = {}) => {
    const i = find(role), [id, lo, hi] = rows[i], whole = (d) => read(d, i), get1 = part ? part.get : (v) => v, set1 = part ? part.set : (_o, v) => v;
    const p = { key: `${letter}.${role}${part ? `.${part.key}` : ''}`, label, section: 'main', group, index: i, id, ...(part ? { part: true } : {}), ...(more.options ? { ...(more.options.length > 14 ? { control: 'list' } : {}) } : { min: lo, max: hi }), ...more, get: (d) => get1(whole(d)), set: (d, v) => write(d, i, set1(whole(d), v)) };
    l.push(p); byRole.set(p.key, p); return p;
  };
  build({ preset: adder(P, 'p', PRESET, at, val, setVal), setup: adder(S, 's', SETUP, atSetup, setupVal, setSetup) });
  function toCommon(d0) { const d = clean(d0); return { model: 1, kind: 'effect', name: nameOf(d), effects: toEffects((r) => get(d, r)), extra: { family: FAMILY, model: u.MODEL, data: Array.from(d), match: hashBytes(d) } }; }
  function fromCommon(c, base) {
    const r = emptyReport(), x = c?.extra; if (x?.family === FAMILY && x.model === u.MODEL && Array.isArray(x.data) && x.data.length === u.SIZE) { r.mapped.push('Preset (exact)'); return { data: clean(Uint8Array.from(x.data)), report: tidy(r) }; }
    const d = clean(base || initPreset()), fx = c?.effects || {}, used = new Set(fromEffects(fx, (role, v) => put(d, role, v), r)); for (const k of Object.keys(fx)) if (!used.has(k)) r.dropped.push(`Effect ${k}`);
    if (used.size) { if (c.name) setName(d, c.name); } else r.dropped.push('Nothing in the source sound that this pedal has: the preset keeps its values'); return { data: clean(d), report: tidy(r) };
  }
  const shown = (l) => new Set(l.map((p) => p.index)), a = shown(P), b = shown(S);
  return { presetParams: P, byRole, SECTIONS: [{ key: 'main', label: 'Preset' }], LAYOUT: layout, GROUPS: groups, setupParams: S, SETUP_SECTIONS: [{ key: 'main', label: 'Setup' }], SETUP_LAYOUT: setupLayout, SETUP_GROUPS: setupGroups, SETUP_DERIVED: new Set(),
    KEPT: range(PRESET.length).filter((i) => !a.has(i)), SETUP_KEPT: range(SETUP.length).filter((i) => !b.has(i)), LOADS: new Set(), SETUP_LOADS: new Set(), SETUP_TOUCHES: new Set(), sync: (d) => d, toCommon, fromCommon };
}
/** Some bits of a value. */
export const bits = (key, shift, mask) => ({ key, get: (v) => v >> shift & mask, set: (o, v) => (o & ~(mask << shift)) | (v & mask) << shift });
/** A value made of two lists: which = 0 the higher one, 1 the lower one with n choices. */
export const pair = (key, n, which) => ({ key, get: (v) => (which ? v % n : Math.floor(v / n)), set: (o, v) => (which ? Math.floor(o / n) * n + v : v * n + o % n) });
/** The program change and message notes, and the USB lines, are the same for both. */
export const usbSetup = { name: 'USB', value: 'One USB cable', where: 'On the back', need: 'reading.', required: true, more: 'The unit has no MIDI sockets. By its program it reports itself as a MIDI device. We have not seen it on a computer yet.' };
export const notes = (model, now, more) => [
  `SysEx F0 00 01 38 00 ${model} <command> <data> F7. The device ID is always 0: the unit takes no other, not even 7F. Numbers have seven bits in a byte, the high ones first: a preset number two bytes, a value four.`,
  'Requests: 45 <preset 1-10, 0 = edit buffer> and 15 00 for the setup. The unit answers with 20 and 21, and with 13.', `Command 22 sets one value at once. There is no answer. Value ${now} is the preset in use: setting it chooses a preset.`, 'A preset sent to place 0 is not only played: the unit stores it in the preset in use. The editor does not send that. It sets the values one by one.',
  'After a whole preset or setup the unit answers 34 01. 34 02: no such preset. 34 05: damaged on the way.', ...more, 'The editor does not send 50 (deletes a preset), 54 and 7E (service and tests).',
];
