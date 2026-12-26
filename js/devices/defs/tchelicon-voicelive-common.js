// TC-Helicon VoiceLive (OS 1.30): messages, memory, values and the simulator. Proven with the unit's own OS in an emulator; see
// docs/devices/tchelicon-voicelive.md.
//
// The unit works with 24-bit words. A word travels as four bytes of seven bits, the low ones first. A preset in the editor is its name (12), a byte with
// the number of notes of the correction scale, that scale (12), the four custom harmonies (48) and 75 values of three bytes.
export const range = (n) => Array.from({ length: n }, (_, i) => i), clampTo = (v, a, b) => Math.max(a, Math.min(b, Math.round(v))), opts = (l) => l.map((t, i) => [i, t]);
export const equal = (a, b) => a?.length === b?.length && Array.prototype.every.call(a, (v, i) => v === b[i]);
// The unit has 50 songs, but it neither sends nor takes the last one over MIDI.
export const PRESETS = 99, SONGS = 49, STEPS = 30, NAME = 12, SONG_NAME = 16, VALUES = 75, SETTINGS = 55, NONE = 80, ZERO = 50;
export const AT = { count: 12, scale: 13, maps: 25, values: 73 }, SIZE = AT.values + 3 * VALUES, SETUP_SIZE = 3 * SETTINGS;
/** A song: name, the four direct steps, then preset, mode, root and type of each step; preset 0 = the song ends here. */
export const SONG = { direct: 16, steps: 20 }, SONG_SIZE = SONG.steps + 4 * STEPS;
export const MODE = { SCALE: 0, CHORD: 1, SHIFT: 2, NOTES: 3 };

const get3 = (d, o) => { const v = d[o] << 16 | d[o + 1] << 8 | d[o + 2]; return v & 0x800000 ? v - 0x1000000 : v; }, put3 = (d, o, v) => { d[o] = v >> 16 & 255; d[o + 1] = v >> 8 & 255; d[o + 2] = v & 255; };
export const val = (d, i) => get3(d, AT.values + 3 * i), setVal = (d, i, v) => put3(d, AT.values + 3 * i, v), setupVal = (d, i) => get3(d, 3 * i), setSetup = (d, i, v) => put3(d, 3 * i, v);

// ------------------------------------------------------------------ texts
export const textOf = (d, o, n) => String.fromCharCode(...Array.from(d.slice(o, o + n), (v) => (v < 32 || v > 126 ? 32 : v))).trimEnd(), textBytes = (t, n) => Array.from(String(t ?? '').padEnd(n).slice(0, n), (c) => { const v = c.charCodeAt(0); return v < 32 || v > 126 ? 32 : v; });
export const nameOf = (d) => textOf(d, 0, NAME).trim(), setName = (d, t) => { d.set(textBytes(t, NAME), 0); return d; }, songName = (d) => textOf(d, 0, SONG_NAME).trim(), setSongName = (d, t) => { d.set(textBytes(t, SONG_NAME), 0); return d; };

// ------------------------------------------------------------------ the limits of the 75 values
const VOICE = [[0, 31], [0, 128], [-50, 50], [0, 11], [0, 100], [0, 200]], REST = { 24: [0, 3], 25: [0, 11], 26: [0, 16], 27: [0, 31], 28: [0, 100], 29: [0, 1], 30: [0, 7], 31: [0, 10], 32: [0, 2], 33: [0, 1], 34: [0, 200], 35: [0, 1], 36: [0, 100], 37: [0, 100], 38: [0, 31], 39: [0, 25], 40: [0, 100], 41: [0, 31], 42: [0, 100],
  43: [-20, 31], 44: [-20, 31], 45: [-20, 31], 46: [-20, 31], 47: [-20, 31], 48: [-20, 31], 49: [-20, 31], 50: [0, 13], 51: [0, 100], 52: [0, 200], 53: [0, 6], 54: [0, 6], 55: [0, 2], 56: [0, 1800], 57: [-21, 1], 58: [0, 99], 59: [0, 23], 60: [0, 11], 61: [0, 5], 62: [0, 200], 63: [0, 99], 64: [0, 99], 65: [0, 1], 66: [0, 1], 67: [0, 1], 68: [0, 1], 69: [0, 2], 70: [0, 1], 71: [0, 1], 72: [0, 1], 73: [0, 16], 74: [0, 13] };
export const LIMITS = range(VALUES).map((i) => (i < 24 ? VOICE[i % 6] : REST[i])), VOICINGS = [128, 128, 128, 128], TYPES = [6, 16, 16, 16];
export function clean(d0) {
  const d = new Uint8Array(SIZE); d.set(d0.slice(0, SIZE)); setName(d, textOf(d, 0, NAME)); range(VALUES).forEach((i) => { const [a, b] = LIMITS[i]; setVal(d, i, clampTo(val(d, i), a, b)); });
  const mode = val(d, 24); range(4).forEach((v) => setVal(d, 6 * v + 1, Math.min(VOICINGS[mode], val(d, 6 * v + 1)))); setVal(d, 26, Math.min(TYPES[mode], val(d, 26))); d[AT.count] = Math.min(12, d[AT.count]);
  range(12).forEach((i) => { const o = AT.scale + i; if (i < d[AT.count]) d[o] = clampTo(d[o], ZERO, ZERO + 11); }); range(48).forEach((i) => { d[AT.maps + i] = clampTo(d[AT.maps + i], ZERO - 24, NONE); }); return d;
}
export function cleanSong(d0) { const d = new Uint8Array(SONG_SIZE); d.set(d0.slice(0, SONG_SIZE)); setSongName(d, textOf(d, 0, SONG_NAME)); let on = true; range(STEPS).forEach((i) => { const o = SONG.steps + 4 * i; if (!d[o]) on = false; if (!on) d.fill(0, o, o + 4); else { d[o] = Math.min(PRESETS, d[o]); d[o + 1] &= 3; d[o + 2] = Math.min(11, d[o + 2]); d[o + 3] = Math.min(TYPES[d[o + 1]], d[o + 3]); } }); range(4).forEach((i) => { d[SONG.direct + i] = Math.min(STEPS - 1, d[SONG.direct + i]); }); return d; }
export const stepsOf = (d) => { const n = range(STEPS).findIndex((i) => !d[SONG.steps + 4 * i]); return n < 0 ? STEPS : n; };

export function initPreset(name = 'Init') {
  const d = setName(new Uint8Array(SIZE), name), set = (o) => { for (const [k, v] of Object.entries(o)) setVal(d, +k, v); };
  [[25, 16], [25, 18], [25, 12], [25, 7]].forEach(([level, voicing], v) => set({ [6 * v]: level, [6 * v + 1]: voicing, [6 * v + 3]: 7, [6 * v + 4]: 30, [6 * v + 5]: [30, 78, 44, 64][v], [65 + v]: +(v < 2) }));
  set({ 27: 25, 28: 30, 29: 1, 31: 3, 34: 10, 36: 5, 37: 30, 38: 20, 39: 8, 40: 80, 41: 25, 42: 40, 43: 25, 44: 28, 45: -20, 46: 18, 47: 18, 48: -20, 49: -20, 50: 3, 51: 20, 52: 18, 53: 2, 54: 2, 56: 400, 57: 1, 58: 25, 59: 18, 61: 4, 62: 200, 63: 50, 64: 50, 69: 1, 71: 1, 73: 16, 74: 13 });
  d[AT.count] = 7; d.set([0, 2, 4, 5, 7, 9, 11].map((v) => v + ZERO), AT.scale); d.fill(ZERO, AT.maps, AT.maps + 48); return clean(d);
}
export const initSong = (name = 'New song') => { const d = setSongName(new Uint8Array(SONG_SIZE), name); d.set([1, 2, 0, 0], SONG.steps); return d; };
export function initSetup() { const d = new Uint8Array(SETUP_SIZE); for (const [k, v] of Object.entries({ 0: 54, 5: -71, 6: 2, 11: 40, 12: 1, 14: 1, 16: 24, 20: 2, 23: 1, 25: 1, 26: 500, 29: 1, 30: 1, 31: 14, 35: 22, 37: 13, 39: 8, 40: 25, 41: 25, 42: 44, 44: 54, 47: 1, 48: 1, 49: 1, 50: 1, 51: 1 })) setSetup(d, +k, v); return d; }

// ------------------------------------------------------------------ messages
const HEAD = [0xf0, 0x00, 0x01, 0x38], MODEL = 0x4e; export const idOf = (ctx) => (ctx?.deviceId ?? 0) & 0x7f;
export const msg = (id, ...a) => Uint8Array.from([...HEAD, id, MODEL, ...a, 0xf7]), sum = (a) => a.reduce((x, v) => x + v, 0) & 127;
const w4 = (v) => [v & 127, v >> 7 & 127, v >> 14 & 127, v >> 21 & 7], r4 = (a, o) => a[o] | a[o + 1] << 7 | a[o + 2] << 14 | a[o + 3] << 21, wide = (v) => [(v & 0x3fff) >> 7, v & 127];
/** Three bytes in a word, the first one in its low byte. */
const packList = (l) => range(l.length / 3).flatMap((i) => w4(l[3 * i] | l[3 * i + 1] << 8 | l[3 * i + 2] << 16)), listOf = (a, o, n) => range(n / 3).flatMap((i) => { const v = r4(a, o + 4 * i); return [v & 255, v >> 8 & 255, v >> 16 & 255]; });
/** A whole preset for place n (1-99), or 0: the edit buffer. */
export function presetMessage(id, n, d) { const cs = [...packList(Array.from(d.slice(AT.scale, AT.scale + 12)).concat(0, 0, 0, 0).slice(0, 12)), ...packList(Array.from(d.slice(AT.maps, AT.maps + 48))), ...range(VALUES).flatMap((i) => w4(val(d, i) & 0xffffff))]; return msg(id, 0x20, n, 0, ...d.slice(0, NAME), d[AT.count], ...cs, sum(cs)); }
export function songMessage(id, n, d) { const s = range(STEPS).flatMap((i) => { const [p, m, r, t] = d.slice(SONG.steps + 4 * i); return w4(p ? p << 16 | m << 12 | r << 8 | 0x80 | t : 0); }); return msg(id, 0x12, n, ...d.slice(0, SONG_NAME), ...s, ...w4(range(4).reduce((a, i) => a << 6 | d[SONG.direct + i], 0)), sum(s)); }
export function setupMessage(id, d) { const w = range(SETTINGS).flatMap((i) => w4(setupVal(d, i) & 0xffffff)); return msg(id, 0x13, ...w, sum(w)); }
/** One value of the preset (group 0) or the setup (group 1). The unit limits it and does not answer. */
export const valueMessage = (id, group, i, v) => msg(id, 0x22, group, i, ...wide(v));
export const ask = { preset: (id, n) => msg(id, 0x45, n, 0), song: (id, n) => msg(id, 0x14, n), setup: (id) => msg(id, 0x15, 0), value: (id, g, i) => msg(id, 0x47, g, i) };
export const isOurs = (b) => b?.length > 7 && HEAD.every((v, i) => b[i] === v) && b[5] === MODEL && b[b.length - 1] === 0xf7 && Array.prototype.every.call(b.slice(1, -1), (v) => v < 128);
const ASKS = { 0x45: 'preset', 0x47: 'value', 0x51: 'maps', 0x14: 'song', 0x15: 'setup' };
/** {what: preset, song, setup, value, maps, stored, ask, broken, other; n, data}. */
export function parse(raw) {
  if (!isOurs(raw)) return null; const op = raw[6], a = Array.from(raw.slice(7, -1)), id = raw[4], broken = { what: 'broken', id };
  if (ASKS[op]) return { what: 'ask', of: ASKS[op], id, n: op === 0x45 ? a[0] | a[1] << 7 : a[0] ?? 0, i: a[1] };
  if (op === 0x20) {
    const cs = a.slice(15, -1), n = a[0] | a[1] << 7; if (a.length !== 396 || n > PRESETS || sum(cs) !== a[395]) return broken; const d = new Uint8Array(SIZE); d.set(a.slice(2, 14), 0); d[AT.count] = a[14]; d.set(listOf(cs, 0, 12), AT.scale); d.set(listOf(cs, 16, 48), AT.maps);
    range(VALUES).forEach((i) => setVal(d, i, r4(cs, 80 + 4 * i))); return { what: 'preset', id, n, data: d };
  }
  if (op === 0x12) {
    if (a.length !== 142 || a[0] > SONGS || sum(a.slice(17, 137)) !== a[141]) return broken; const d = new Uint8Array(SONG_SIZE); d.set(a.slice(1, 17), 0); range(STEPS).forEach((i) => { const w = r4(a, 17 + 4 * i); if (w >> 6 & 3) d.set([w >> 16 & 255, w >> 12 & 15, w >> 8 & 15, w & 63], SONG.steps + 4 * i); });
    const w = r4(a, 137); range(4).forEach((i) => { d[SONG.direct + i] = w >> 18 - 6 * i & 63; }); return { what: 'song', id, n: a[0], data: d };
  }
  if (op === 0x13) { if (a.length !== 4 * SETTINGS + 1 || sum(a.slice(0, -1)) !== a[a.length - 1]) return broken; const d = new Uint8Array(SETUP_SIZE); range(SETTINGS).forEach((i) => setSetup(d, i, r4(a, 4 * i))); return { what: 'setup', id, data: d }; }
  if (op === 0x22) { const v = a[2] << 7 | a[3]; return a.length === 4 ? { what: 'value', id, group: a[0], i: a[1], v: v & 0x2000 ? v - 0x4000 : v } : broken; }
  if (op === 0x31) return { what: 'maps', id }; if (op === 0x34) return { what: 'stored', id, ok: a[0] === 1 }; return { what: 'other', id, op };
}
export const IDENTITY = Uint8Array.from([0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7]);

// ------------------------------------------------------------------ simulator
const DEMO = ['Third Above', 'Low and High', 'Octaves', 'Wide Choir', 'Doubler', 'Chord Pad', 'Shift Fifth', 'Keys Sing', 'Slap Echo', 'Dry Trio'];
export function demoPreset(n) {
  const d = initPreset(`${DEMO[n % 10]}${n > 9 ? ` ${1 + Math.floor(n / 10)}` : ''}`), mode = [0, 0, 2, 0, 0, 1, 2, 3, 0, 0][n % 10]; setVal(d, 24, mode); range(4).forEach((v) => setVal(d, 6 * v + 1, [[16, 18, 12, 7], [8, 9, 10, 11], [36, 12, 31, 24], [0, 0, 0, 0]][mode][(v + n) % 4])); setVal(d, 25, n % 12);
  setVal(d, 26, mode === 1 ? n % 17 : n % 6); setVal(d, 50, n % 14); setVal(d, 70, +(n % 10 === 4)); range(4).forEach((v) => setVal(d, 65 + v, +(v < 1 + n % 4))); return clean(d);
}
export function demoSong(n) { const d = initSong(`Demo Song ${n + 1}`); range(2 + n % 7).forEach((i) => { const p = demoPreset((n + 3 * i) % 10), m = val(p, 24); d.set([1 + (n + 3 * i) % 10, m, m < 2 ? (n + 5 * i) % 12 : 0, m < 2 ? i % 3 : 0], SONG.steps + 4 * i); }); d.set([0, 1, 0, 0], SONG.direct); return d; }
/** A unit for demo mode and the tests, by the rules the OS follows. */
export function simulate() {
  const st = { id: 0, presets: range(PRESETS).map(demoPreset), songs: range(SONGS).map(demoSong), setup: initSetup() }; st.edit = Uint8Array.from(st.presets[0]); st.song = Uint8Array.from(st.songs[0]);
  const done = () => [msg(st.id, 0x34, 1)];
  return {
    state: st,
    handle(b) {
      const s = b[0] & 0xf0, ch = setupVal(st.setup, 12); if (equal(b, IDENTITY)) return [Uint8Array.from([0xf0, 0x7e, 0, 6, 2, 0, 1, 0x38, MODEL, 0, 0, 0, 0, 0xf7])];
      if (s === 0xc0) { if (ch && (b[0] & 15) === ch - 1 && setupVal(st.setup, 13) === 0) { const n = Math.min(PRESETS - 1, b[1]); st.edit = Uint8Array.from(st.presets[n]); setSetup(st.setup, 25, n + 1); } return []; }
      const m = b[0] === 0xf0 ? parse(b) : null; if (!m || m.id !== st.id || setupVal(st.setup, 13) > 1) return [];
      if (m.what === 'ask') { if (m.of === 'preset') return m.n > PRESETS ? [] : [presetMessage(st.id, m.n, m.n ? st.presets[m.n - 1] : st.edit)]; if (m.of === 'song') return m.n > SONGS ? [] : [songMessage(st.id, m.n, m.n ? st.songs[m.n - 1] : st.song)]; if (m.of === 'setup') return [setupMessage(st.id, st.setup)]; if (m.of === 'value') return [valueMessage(st.id, m.n, m.i, m.n ? setupVal(st.setup, m.i) : val(st.edit, m.i))]; return []; }
      if (m.what === 'preset') { if (m.n) st.presets[m.n - 1] = m.data; else st.edit = m.data; return done(); } if (m.what === 'song') { if (m.n) st.songs[m.n - 1] = m.data; else st.song = m.data; return done(); }
      if (m.what === 'setup') { st.setup = m.data; return []; } if (m.what === 'value') { if (m.group) setSetup(st.setup, m.i, m.v); else { setVal(st.edit, m.i, m.v); if (m.i === 24) { range(4).forEach((v) => setVal(st.edit, 6 * v + 1, [14, 7, 24, 128][m.v])); } st.edit = clean(st.edit); } } return [];
    },
  };
}
