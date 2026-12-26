// TC-Helicon VoiceWorks: messages, memory and the simulator, from the maker's document "VoiceWorks MIDI System Exclusive 1.4"
// (docs/devices/tchelicon-voiceworks.md). Not checked with the unit's own OS.
//
// A preset has the layout of the VoiceLive (tchelicon-voicelive-common.js): name, correction scale, custom harmonies and 24-bit values, 73 of them here.
// The last two values of the VoiceLive (pedal, USER button) stay 0 in the editor and never go out.
import * as L from './tchelicon-voicelive-common.js';

const { AT, SIZE, SONG_NAME, STEPS, clampTo, equal, range, sum, val, setVal, setSongName, textOf, setupVal, setSetup } = L;
export const FACTORY = 100, USER = 100, PRESETS = 200, SONGS = 50, VALUES = 73, SETTINGS = 49, MODEL = 0x4c, PAN = [5, 11, 17, 23];
export const SONG_SIZE = L.SONG.steps + 4 * STEPS, SETUP_SIZE = 3 * SETTINGS, idOf = L.idOf;
/** The limits of the setup values, from the document. */
export const SETUP_LIMITS = [[-1, 31], [0, 200], [0, 3], [0, 3], [-60, 0], [0, 13], [-71, 0], [0, 3], [0, 22], [-12, 12], [0, 22], [-12, 12], [0, 22], [-12, 12], [0, 16], [-100, 0], [0, 1], [0, 2], [0, 1], [0, 100], [0, 80], [0, 16], [0, 3], [0, 2], [0, 1],
  [24, 127], [0, 1], [0, 1], [-4, 4], [0, 12], [0, 1], [0, 9], [0, 9], [0, 9], [0, 152], [0, 50], [0, 100], [0, 6], [0, 1], [0, 1], [0, 127], [1, 100], [0, 1800], [0, 1], [0, 1], [0, 1], [0, 1], [0, 1], [0, 1]];
/** Settings that never go out: MIDI dump, erase song, restore (they may act at once), SysEx ID, the current preset, its edit mark, 48 V. */
export const NEVER = [34, 35, 36, 40, 41, 43, 46];
export const SENDABLE = range(SETTINGS).filter((i) => !NEVER.includes(i));

export function clean(d0) { const d = L.clean(d0); setVal(d, 73, 0); setVal(d, 74, 0); return d; }
export function cleanSong(d0) {
  const d = new Uint8Array(SONG_SIZE); d.set(d0.slice(0, SONG_SIZE)); setSongName(d, textOf(d, 0, SONG_NAME)); d.fill(0, SONG_NAME, L.SONG.steps); let on = true;
  range(STEPS).forEach((i) => { const o = L.SONG.steps + 4 * i; if (!d[o]) on = false; if (!on) d.fill(0, o, o + 4); else { d[o] = Math.min(PRESETS, d[o]); d[o + 1] &= 3; d[o + 2] = Math.min(11, d[o + 2]); d[o + 3] = Math.min([6, 16, 0, 0][d[o + 1]], d[o + 3]); } }); return d;
}
export function cleanSetup(d0) { const d = new Uint8Array(SETUP_SIZE); SETUP_LIMITS.forEach(([a, b], i) => setSetup(d, i, clampTo(setupVal(d0, i), a, b))); return d; }
export function initPreset(name = 'Init') { const d = L.initPreset(name); PAN.forEach((i, v) => setVal(d, i, [56, 144, 82, 118][v])); return clean(d); }
export function initSong(name = 'New song') { const d = setSongName(new Uint8Array(SONG_SIZE), name); d.set([1, 2, 0, 0], L.SONG.steps); return d; }
export function initSetup() { const d = new Uint8Array(SETUP_SIZE); for (const [k, v] of Object.entries({ 0: 31, 1: 100, 5: 5, 6: -71, 8: 2, 10: 14, 12: 11, 14: 8, 20: 40, 21: 1, 23: 1, 25: 48, 29: 2, 41: 1, 42: 500 })) setSetup(d, +k, v); return d; }

// ------------------------------------------------------------------ messages
const HEAD = [0xf0, 0x00, 0x01, 0x38], w4 = (v) => [v & 127, v >> 7 & 127, v >> 14 & 127, v >> 21 & 7], r4 = (a, o) => a[o] | a[o + 1] << 7 | a[o + 2] << 14 | a[o + 3] << 21, signed = (v) => (v & 0x800000 ? v - 0x1000000 : v);
export const msg = (id, ...a) => Uint8Array.from([...HEAD, id, MODEL, ...a, 0xf7]);
/** The scale and the harmonies are three bytes in a word. The document puts the first one on top; the VoiceLive has it at the bottom. A scale goes
 *  upwards and ends with zeros, so a preset of the unit shows which one is right: `order.low` follows the last preset that the unit sent. */
export const order = { low: false };
const swap = (l, low) => (low ? l : range(l.length / 3).flatMap((i) => [l[3 * i + 2], l[3 * i + 1], l[3 * i]]));
const packList = (l, low) => { const s = swap(l, low); return range(s.length / 3).flatMap((i) => w4(s[3 * i] | s[3 * i + 1] << 8 | s[3 * i + 2] << 16)); };
const listOf = (a, o, n) => range(n / 3).flatMap((i) => { const v = r4(a, o + 4 * i); return [v & 255, v >> 8 & 255, v >> 16 & 255]; });
/** Which byte of a word comes first, by a scale of `count` notes; null when it does not show. */
function lowFirst(raw, count) { const good = (l) => count > 0 && range(12).every((i) => (i >= count ? !l[i] : l[i] >= 50 && (!i || l[i] > l[i - 1]))), a = good(raw), b = good(swap(raw, false)); return a === b ? null : a; }
/** A whole preset for place n: 0 the edit buffer, 1-100 factory, 101-200 user. */
export function presetMessage(id, n, d, low = order.low) {
  const cs = [...packList(Array.from(d.slice(AT.scale, AT.scale + 12)), low), ...packList(Array.from(d.slice(AT.maps, AT.maps + 48)), low), ...range(VALUES).flatMap((i) => w4(val(d, i) & 0xffffff))]; return msg(id, 0x20, n & 127, n >> 7, ...d.slice(0, L.NAME), d[AT.count], ...cs, sum(cs));
}
/** Songs count from 0 in the message. */
export function songMessage(id, n, d) { const s = range(STEPS).flatMap((i) => { const [p, m, r, t] = d.slice(L.SONG.steps + 4 * i); return w4(p ? p << 16 | m << 12 | r << 8 | 0x80 | t : 0); }); return msg(id, 0x12, n - 1, ...d.slice(0, SONG_NAME), ...s, sum(s)); }
export function setupMessage(id, d) { const w = range(SETTINGS).flatMap((i) => w4(setupVal(d, i) & 0xffffff)); return msg(id, 0x13, ...w, sum(w)); }
/** One value of the preset (group 0) or the setup (group 1), high byte first. */
export const valueMessage = (id, group, i, v) => msg(id, 0x22, group, i, (v & 0x3fff) >> 7, v & 127);
/** The setup as single values, without those that never go out. */
export const setupValues = (id, d) => SENDABLE.map((i) => valueMessage(id, 1, i, setupVal(d, i)));
export const ask = { preset: (id, n) => msg(id, 0x45, n & 127, n >> 7), song: (id, n) => msg(id, 0x14, n - 1), setup: (id) => msg(id, 0x15, 0), value: (id, g, i) => msg(id, 0x47, g, i) };
export const isOurs = (b) => b?.length > 7 && HEAD.every((v, i) => b[i] === v) && b[5] === MODEL && b[b.length - 1] === 0xf7 && Array.prototype.every.call(b.slice(1, -1), (v) => v < 128);
const ASKS = { 0x45: 'preset', 0x47: 'value', 0x51: 'maps', 0x14: 'song', 0x15: 'setup' };
/** {what: preset, song, setup, value, maps, stored, ask, broken, other; n, data}. Songs have n from 1 here. */
export function parse(raw) {
  if (!isOurs(raw)) return null; const op = raw[6], a = Array.from(raw.slice(7, -1)), id = raw[4], broken = { what: 'broken', id };
  if (ASKS[op]) return { what: 'ask', of: ASKS[op], id, n: op === 0x45 ? a[0] | a[1] << 7 : op === 0x14 ? a[0] + 1 : a[0] ?? 0, i: a[1] };
  if (op === 0x20) {
    const cs = a.slice(15, -1), n = a[0] | a[1] << 7; if (a.length !== 388 || n > PRESETS || a[14] > 12 || sum(cs) !== a[387]) return broken; const d = new Uint8Array(SIZE), scale = listOf(cs, 0, 12), low = lowFirst(scale, a[14]), use = low ?? order.low;
    d.set(a.slice(2, 14), 0); d[AT.count] = a[14]; d.set(swap(scale, use), AT.scale); d.set(swap(listOf(cs, 16, 48), use), AT.maps); range(VALUES).forEach((i) => setVal(d, i, signed(r4(cs, 80 + 4 * i)))); return { what: 'preset', id, n, data: d, low };
  }
  if (op === 0x12) {
    if (a.length !== 138 || a[0] >= SONGS || sum(a.slice(17, 137)) !== a[137]) return broken; const d = new Uint8Array(SONG_SIZE); d.set(a.slice(1, 17), 0);
    range(STEPS).forEach((i) => { const w = r4(a, 17 + 4 * i); if (w >> 6 & 3) d.set([w >> 16 & 255, w >> 12 & 15, w >> 8 & 15, w & 63], L.SONG.steps + 4 * i); }); return { what: 'song', id, n: a[0] + 1, data: d };
  }
  if (op === 0x13) { if (a.length !== 4 * SETTINGS + 1 || sum(a.slice(0, -1)) !== a[a.length - 1]) return broken; const d = new Uint8Array(SETUP_SIZE); range(SETTINGS).forEach((i) => setSetup(d, i, signed(r4(a, 4 * i)))); return { what: 'setup', id, data: d }; }
  if (op === 0x22) { const v = a[2] << 7 | a[3]; return a.length === 4 && a[0] < 2 && a[1] < (a[0] ? SETTINGS : VALUES) ? { what: 'value', id, group: a[0], i: a[1], v: v & 0x2000 ? v - 0x4000 : v } : broken; }
  if (op === 0x31) return a.length === 48 && a.every((v) => v <= 54) ? { what: 'maps', id } : broken; if (op === 0x34) return { what: 'stored', id, ok: a[0] === 1 }; return { what: 'other', id, op };
}

// ------------------------------------------------------------------ simulator
export function demoPreset(n) { const d = L.demoPreset(n); PAN.forEach((i, v) => setVal(d, i, [56, 144, 82, 118][(v + n) % 4])); return clean(d); }
export function demoSong(n) { const d = initSong(`Demo Song ${n + 1}`); range(2 + n % 7).forEach((i) => { const p = (n + 3 * i) % 10, m = val(demoPreset(p), 24); d.set([101 + p, m, m < 2 ? (n + 5 * i) % 12 : 0, m < 2 ? i % 3 : 0], L.SONG.steps + 4 * i); }); return d; }
/** A unit for demo mode and the tests, by the rules of the document. */
export function simulate(low = false) {
  const st = { id: 0, presets: range(PRESETS).map(demoPreset), songs: range(SONGS).map(demoSong), setup: initSetup() }; st.edit = Uint8Array.from(st.presets[0]); const done = (ok) => [msg(st.id, 0x34, +ok)];
  return {
    state: st,
    handle(b) {
      const m = b[0] === 0xf0 ? parse(b) : null; if (!m || m.id !== st.id) return [];
      if (m.what === 'ask') {
        if (m.of === 'preset') return m.n > PRESETS ? [] : [presetMessage(st.id, m.n, m.n ? st.presets[m.n - 1] : st.edit, low)]; if (m.of === 'song') return m.n > SONGS ? [] : [songMessage(st.id, m.n, st.songs[m.n - 1])]; if (m.of === 'setup') return [setupMessage(st.id, st.setup)];
        return m.of === 'value' ? [valueMessage(st.id, m.n, m.i, m.n ? setupVal(st.setup, m.i) : val(st.edit, m.i))] : [];
      }
      if (m.what === 'preset') { if (m.n && m.n <= FACTORY) return done(false); if (m.n) st.presets[m.n - 1] = m.data; else st.edit = m.data; return done(true); } if (m.what === 'song') { st.songs[m.n - 1] = m.data; return []; }
      if (m.what === 'setup') st.setup = m.data; if (m.what === 'value') { if (m.group) setSetup(st.setup, m.i, clampTo(m.v, ...SETUP_LIMITS[m.i])); else { setVal(st.edit, m.i, m.v); st.edit = clean(st.edit); } } return [];
    },
  };
}
export { equal };
