// TC-Helicon VoicePrism Plus (OS 1.05): messages, memory and the simulator. Proven with the unit's own OS in an emulator; see
// docs/devices/tchelicon-voiceprism.md.
//
// The unit keeps its data in groups. A preset is 21 groups one after the other, a song two. In a group, all copies of the first setting come first, then
// all copies of the next. The unit takes one setting, or a whole group. It answers no request: it sends presets and songs only from its own MIDI DUMP page.
export const range = (n) => Array.from({ length: n }, (_, i) => i), clampTo = (v, a, b) => Math.max(a, Math.min(b, Math.round(v))), opts = (l) => l.map((t, i) => [i, t]), equal = (a, b) => a?.length === b?.length && Array.prototype.every.call(a, (v, i) => v === b[i]);
export const PRESETS = 128, SONGS = 50, STEPS = 50, NAME = 21;

// ------------------------------------------------------------------ the groups: copies, size, and the highest values (w = two bytes, a list = [lowest, highest], T = the name)
const T = 'T', w = (n) => ({ w: n }), PRESET_GROUPS = [
  [1, 42, [127, T, 19, 19, 19, 19, 8, 10, 6, 11, 10, 11, 17, 3, 3, 5, 5, 5, 5, 11]], [4, 12, [31, 1, 40]], [4, 8, [100, 3]], [4, 4, [100]], [4, 12, [100, 127, 25]], [4, 12, [90, 20, 10]], [4, 8, [40, 1]], [1, 12, [40, ...range(11).map(() => 31)]], [1, 4, [127, 127, 127, 127]],
  [1, 12, [7, 10, 1, 127, 127, 11, 6, 48, 48, 48, 48, 1]], [4, 48, range(12).map(() => 49)], [1, 4, [100, 40, 40, 100]], [1, 26, [7, 20, 29, 100, 1, 20, 29, 99, 1, w(2000), w(1000), w(1000), w(2000), w(1000), w(1000), 99, 99, 99, 99]], [1, 24, [10, 9, 9, 17, 9, w(199), w(2000), w(1000), w(1000), w(2000), w(1000), w(1000), 99, 99, 99, 99]],
  [1, 8, [3, [67, 127], 9, 19, 19, [57, 127], 19, 19]], [1, 8, [3, [67, 127], 9, 19, 19, [57, 127], 19, 19]], [1, 6, [4, 2, 23, 16, 24]], [1, 6, [4, 2, 23, 16, 24]], [1, 6, [4, 3, 23, 16, 24]], [1, 6, [4, 3, 23, 16, 24]], [1, 10, [35, 100, 24, 100, 16, 100, 24, 100, 16, 100]],
], SONG_GROUPS = [[1, 26, [49, T, 50, 50]], [50, 200, [127, 7, 11, 16]]], SETUP_GROUPS = [[1, 22, [15, 1, 1, 1, 1, 1, 127, 127, 127, 3, 12, 7, 2, 1, 1, 1, 127, 127, 5, 49, 11, 16]], [1, 46, range(45).map(() => 127)], [1, 4, [8, 8, 8]], [1, 6, [10, 10, 10, 127, 10]], [1, 6, [2, 3, 1, 2, 2]]];
/** Lays the groups out: {size, groups: [{at, size, list: [{o, i, p, min, max, word, text}]}]}; `where(g, p, i)` is the place of a setting. */
function lay(t, groups) {
  let at = 0; const out = groups.map(([n, size, list], g) => { const e = { t, g, at, size, list: [] }; let o = 0; list.forEach((m, p) => { const word = !!m.w, text = m === T, len = text ? 22 : word ? 2 : 1; if ((word || text) && o & 1) o++; range(n).forEach((i) => e.list.push({ o: at + o + i * len, i: i + 1, p, word, text, min: m[0] ?? 0, max: text ? 0 : word ? m.w : m[1] ?? m })); o += n * len; }); at += size; return e; });
  return { t, size: at, groups: out, where: (g, p, i = 0) => out[g].list.find((q) => q.p === p && q.i === i + 1).o };
}
export const PRESET = lay(1, PRESET_GROUPS), SONG = lay(2, SONG_GROUPS), SETUP = lay(0, SETUP_GROUPS), SIZE = PRESET.size, SONG_SIZE = SONG.size, SETUP_SIZE = SETUP.size, KINDS = { 0: SETUP, 1: PRESET, 2: SONG };
export const read = (d, q) => (q.word ? d[q.o] | d[q.o + 1] << 8 : d[q.o]), write = (d, q, v) => { d[q.o] = v & 255; if (q.word) d[q.o + 1] = v >> 8; };
const NAME_AT = 2, chars = (t) => Array.from(String(t ?? '').slice(0, NAME), (c) => { const v = c.charCodeAt(0); return v < 32 || v > 126 ? 32 : v; });
export const nameOf = (d) => { let t = ''; for (const v of d.slice(NAME_AT, NAME_AT + NAME)) { if (!v) break; t += String.fromCharCode(v < 32 || v > 126 ? 32 : v); } return t.trimEnd(); }, setName = (d, t) => { d.fill(0, NAME_AT, NAME_AT + 22); d.set(chars(t), NAME_AT); return d; };
export function clean(d0, L = PRESET) { const d = new Uint8Array(L.size); d.set(d0.slice(0, L.size)); for (const e of L.groups) for (const q of e.list) { if (q.text) d[q.o + NAME] = 0; else write(d, q, clampTo(read(d, q), q.min, q.max)); } return d; }
export const cleanSong = (d) => clean(d, SONG);

// ------------------------------------------------------------------ messages
const HEAD = [0xf0, 0x00, 0x01, 0x38, 0x02], OS = [0x01, 0x05], pack = (d) => { const o = []; for (let i = 0; i < d.length; i += 7) { const s = d.slice(i, i + 7); o.push(s.reduce((a, v, k) => a | (v >> 7) << k, 0), ...s.map((v) => v & 127)); } return o; };
const unpack = (a, n) => { const o = []; for (let i = 0; i < a.length; i += 8) for (let k = 1; k < 8 && i + k < a.length; k++) o.push(a[i + k] | (a[i] >> k - 1 & 1) << 7); return o.length === n ? o : null; }, count = (n) => [n & 127, n >> 7], sum = (a) => a.reduce((x, v) => x + v, 0) & 127;
export const groupMessage = (L, g, d) => { const e = L.groups[g], a = Array.from(d.slice(e.at, e.at + e.size)); return Uint8Array.from([...HEAD, 1, ...OS, L.t, 1, g, ...count(e.size), ...pack(a), sum(a), 0xf7]); }; // the sum is over the bytes before they are packed
/** One setting. The unit puts words of two bytes in the wrong order here, so those go with their group. */
export const valueMessage = (L, g, q, d) => { const a = Array.from(q.text ? d.slice(q.o, q.o + 22) : [d[q.o]]); return Uint8Array.from([...HEAD, 0, ...OS, L.t, 1, g, q.i, q.p, ...count(a.length), ...pack(a), 0xf7]); };
export const storeMessage = (n) => Uint8Array.from([...HEAD, 2, n, 0xf7]), songStoreMessage = (n) => Uint8Array.from([...HEAD, 3, n, 0xf7]);
export const presetMessages = (d) => range(21).map((g) => groupMessage(PRESET, g, d)), songMessages = (d) => [groupMessage(SONG, 0, d), groupMessage(SONG, 1, d)];
const numbered = (d, n) => { const c = Uint8Array.from(d); c[0] = n; return c; };
/** The unit stores only when the number inside is the place too. This is also exactly what it sends itself. */
export const storePreset = (n, d) => [...presetMessages(numbered(d, n)), storeMessage(n)], storeSong = (n, d) => [...songMessages(numbered(d, n)), songStoreMessage(n)];
/** The unit makes the notes of the custom scale again when mode, key, scale or a voicing changes, and new voicings when the mode changes: then the editor's own must follow. */
const MAKES_SCALE = [0, 5, 6, 7, 8, 9, 10], hasCustom = (d) => [4, 5].includes(d[PRESET.where(9, 0)]) && d[PRESET.where(9, 6)] === 6;
/** The messages that bring a copy `was` of the unit's data to `d`: single settings where they do, else whole groups. */
export function changes(L, was, d, skip = () => false) {
  const out = []; let remake = 0; L.groups.forEach((e) => { const l = e.list.filter((q) => !skip(e.g, q.p) && (q.text ? !equal(d.slice(q.o, q.o + 22), was.slice(q.o, q.o + 22)) : read(d, q) !== read(was, q))); if (!l.length) return; if (l.length > 3 || l.some((q) => q.word || (L === PRESET && e.g === 9 && !q.p))) out.push(groupMessage(L, e.g, d)); else l.forEach((q) => out.push(valueMessage(L, e.g, q, d))); if (L === PRESET && e.g === 9 && l.some((q) => MAKES_SCALE.includes(q.p)) && hasCustom(d) && !remake) remake = 1; }); if (remake) out.push(groupMessage(L, 10, d)); return out;
}
/** Messages of the upgrade: the unit would erase its OS. */
const isUpgrade = (b) => (HEAD.every((v, i) => b[i] === v) && b[5] >= 4) || (b[1] === 0 && b[2] === 0 && b[3] === 0x0b);
export const isOurs = (b) => b?.length > 6 && HEAD.every((v, i) => b[i] === v) && b[b.length - 1] === 0xf7 && Array.prototype.every.call(b.slice(1, -1), (v) => v < 128);
/** {what: group, value, store, songstore, upgrade, broken; t, g, i, p, n, data}. */
export function parse(raw) {
  if (raw?.length > 6 && raw[0] === 0xf0 && isUpgrade(raw)) return { what: 'upgrade' }; if (!isOurs(raw)) return null; const op = raw[5], a = Array.from(raw.slice(6, -1)), broken = { what: 'broken' };
  if (op === 2) return a.length === 1 && a[0] < PRESETS ? { what: 'store', n: a[0] } : broken; if (op === 3) return a.length === 1 && a[0] < SONGS ? { what: 'songstore', n: a[0] } : broken;
  const [, , t, , g] = a, L = KINDS[t], e = L?.groups[g]; if (!e) return broken;
  if (op === 1) { const n = a[5] | a[6] << 7, body = a.slice(7, -1), data = unpack(body, n); return data && n === e.size && sum(data) === a[a.length - 1] ? { what: 'group', t, g, data } : broken; }
  const [i, p] = a.slice(5, 7), n = a[7] | a[8] << 7, data = unpack(a.slice(9), n), q = e.list.find((x) => x.i === i && x.p === p); return q && data && n === (q.text ? 22 : q.word ? 2 : 1) ? { what: 'value', t, g, q, data } : broken;
}
/** Puts messages together: [{kind: preset or song, n (null: not stored), data, msgs}], and `rest`: the others. */
export function collect(msgs) {
  const items = [], rest = []; let cur = null; const start = (t) => ({ t, seen: new Set(), data: new Uint8Array(KINDS[t].size), msgs: [] }), whole = (c) => c.seen.size === KINDS[c.t].groups.length;
  const end = (n) => { if (cur && whole(cur)) items.push({ kind: cur.t === 1 ? 'preset' : 'song', n, data: clean(cur.data, KINDS[cur.t]), msgs: cur.msgs }); else if (cur) rest.push(...cur.msgs); cur = null; };
  for (const raw of msgs) {
    const m = parse(raw); if (m?.what === 'group' && m.t) { if (cur && (cur.t !== m.t || !m.g || cur.seen.has(m.g))) end(null); cur ||= start(m.t); cur.data.set(m.data, KINDS[m.t].groups[m.g].at); cur.seen.add(m.g); cur.msgs.push(Uint8Array.from(raw)); continue; }
    if ((m?.what === 'store' && cur?.t === 1) || (m?.what === 'songstore' && cur?.t === 2)) { if (whole(cur) && cur.data[0] === m.n) { cur.msgs.push(Uint8Array.from(raw)); end(m.n); continue; } } end(null); rest.push(Uint8Array.from(raw));
  } end(null); return { items, rest };
}

// ------------------------------------------------------------------ new ones
const at = (g, p, i = 0) => PRESET.where(g, p, i); export { at };
export function initPreset(name = 'INIT') {
  const d = setName(new Uint8Array(SIZE), name), s = (g, l) => l.forEach((v, p) => { if (v === null) return; range(PRESET_GROUPS[g][0]).forEach((i) => { const q = PRESET.groups[g].list.find((x) => x.p === p && x.i === i + 1); write(d, q, Array.isArray(v) ? v[i] : v); }); });
  s(0, [null, null, 1, 3, 4, 5]); s(1, [25, [1, 1, 0, 0], [10, 30, 14, 26]]); s(2, [[44, 56, 46, 54], 1]); s(3, [50]); s(4, [20, 48, 5]); s(5, [0, 0, 5]); s(6, [[5, 12, 8, 16], 0]); s(7, [20, 0, 22, 0, 22, 0, 0, 0, 25, 25, 27, 27]); s(8, [127, 127, 127, 127]); s(9, [4, 2, 0, 5, 30, 0, 0, 16, 18, 12, 7, 0]);
  s(10, range(12).map(() => 25)); s(11, [0, 20, 20, 50]); s(12, [2, 6, 12, 50, 0, 6, 9, 30, 0, 350, 350, 350, 350, 350, 350, 25, 25, 25, 25]); s(13, [9, 3, 4, 12, 5, 20, 350, 350, 350, 350, 350, 350, 25, 25, 25, 25]); s(14, [0, 107, 3, 4, 9, 57, 4, 9]); s(15, [0, 107, 3, 4, 9, 57, 4, 9]);
  for (const g of [16, 17, 18, 19]) s(g, [2, 0, 11, 8, 12]); s(20, [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]); return clean(d);
}
export const initSong = (name = 'NEW SONG') => { const d = setName(new Uint8Array(SONG_SIZE), name); d[SONG.where(0, 2)] = 1; return d; };
const CCS = [1, 3, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 30, 31, 33, 34, 35, 36, 37, 39, 40, 41, 42, 43, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 64];
/** A new unit. */
export function initSetup() { const d = new Uint8Array(SETUP_SIZE), put = (g, l) => l.forEach((v, p) => { d[SETUP.where(g, p)] = v; }); put(0, [0, 0, 0, 0, 0, 1, 127, 127, 127, 0, 12, 5, 1]); put(1, CCS); put(2, [0, 0, 3]); put(3, [5, 2, 5, 64, 10]); return d; }

// ------------------------------------------------------------------ simulator
export function demoPreset(n) {
  const d = initPreset(['THIRD ABOVE', 'WIDE QUARTET', 'SHIFTED FIFTH', 'CHORD PAD', 'STUDIO DOUBLE', 'KEYS'][n % 6] + (n > 5 ? ` ${1 + Math.floor(n / 6)}` : '')), mode = [4, 5, 1, 3, 1, 6][n % 6]; d[0] = n; d[at(9, 0)] = mode;
  range(4).forEach((v) => { d[at(9, 7 + v)] = { 4: [16, 18, 12, 7], 5: [16, 18, 12, 7], 1: [31, 24, 12, 36], 3: [8, 9, 6, 1], 6: [0, 0, 0, 0] }[mode][(v + n) % 4]; d[at(1, 1, v)] = +(v < 1 + n % 4); }); d[at(12, 0)] = n % 8; d[at(13, 0)] = n % 11; d[at(9, 5)] = n % 12; return clean(d);
}
export function demoSong(n) { const d = initSong(`DEMO SONG ${n + 1}`), k = 2 + n % 9; d[0] = n; d[SONG.where(0, 2)] = k; range(k).forEach((i) => { const p = (n + i) % 12; [p, demoPreset(p)[at(9, 0)], (n + 5 * i) % 12, i % 5].forEach((v, q) => { d[SONG.where(1, q, i)] = v; }); }); return cleanSong(d); }
/** A unit for demo mode and the tests, by the rules the OS follows. `panel(what)` is its MIDI DUMP page. */
export function simulate() {
  const st = { presets: range(PRESETS).map(demoPreset), songs: range(SONGS).map(demoSong), setup: initSetup(), refused: 0 }; st.edit = Uint8Array.from(st.presets[0]); st.song = Uint8Array.from(st.songs[0]); const D = { 0: 'setup', 1: 'edit', 2: 'song' };
  return {
    state: st, panel: (what) => (what === 'songs' ? st.songs.flatMap((d, n) => storeSong(n, d)) : what === 'song' ? storeSong(0, st.songs[0]) : what === 'preset' ? storePreset(st.edit[0], st.presets[st.edit[0]]) : st.presets.flatMap((d, n) => storePreset(n, d))),
    handle(b) {
      const filter = st.setup[SETUP.where(0, 9)]; if ((b[0] & 0xf0) === 0xc0) { if ((b[0] & 15) === st.setup[0] && filter < 2) st.edit = Uint8Array.from(st.presets[b[1]]); return []; }
      const m = b[0] === 0xf0 && !(filter & 1) ? parse(b) : null; if (!m) return [];
      if (m.what === 'group') st[D[m.t]].set(m.data, KINDS[m.t].groups[m.g].at); if (m.what === 'value') { const v = m.data[0]; if (m.q.text) st[D[m.t]].set(m.data, m.q.o); else if (m.q.word) st[D[m.t]].set([0, v], m.q.o); else if (v >= m.q.min && v <= m.q.max) st[D[m.t]][m.q.o] = v; }
      if (m.what === 'store') { if (st.edit[0] === m.n) st.presets[m.n] = Uint8Array.from(st.edit); else st.refused++; } if (m.what === 'songstore') { if (st.song[0] === m.n) st.songs[m.n] = Uint8Array.from(st.song); else st.refused++; } return [];
    },
  };
}
