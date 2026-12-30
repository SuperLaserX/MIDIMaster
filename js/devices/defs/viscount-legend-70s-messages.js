// Viscount Legend '70s: the messages of its editor port, from its own program (1.17); see docs/devices/viscount-legend-70s.md.
import { range, SIZE, NAME, FM_SOUNDS, SV, SOUND_KINDS, SOUND_SIZE, TUNE_SIZE, SONG_LISTS, SONGS, SONG_SIZE, SEQ_SIZE, SEQS, FM_SIZE, FM_NAME, SET_SIZE, SET_PARAMS, SETTING_AT, clean, isClean, nameOf, liveAllows, soundAllows, soundOk, tuneAt, tuneOf, songOk, headOk, seqOk, fmAllows, fmOk, cleanFm, setAllows, initSettings } from './viscount-legend-70s-params.js';

const H = [0xf0, 0x31, 0x1c], END = 0xf7, u8 = (a) => Uint8Array.from(a), KIND = Object.keys(SOUND_KINDS);
export const MAX = 384, msg = (...b) => u8([...H, ...b, END]), flat = (msgs) => u8(msgs.flatMap((m) => Array.from(m)));
const cmd = (op, a = 0, b = 0, c = 0, v = 0) => msg(op, a, b, c, v), hi = (n) => n >> 7 & 127, lo = (n) => n & 127;
export const isOurs = (b) => b?.length > 8 && H.every((v, i) => b[i] === v) && b[b.length - 1] === END && Array.prototype.every.call(b.slice(1, -1), (v) => v < 128);

// ------------------------------------------------------------------ what the editor asks and says
export const OPEN = cmd(1, 0, 0, 0, 1);
export const ASK = { program: () => cmd(0x12), load: (n) => cmd(0x12, hi(n), lo(n), 0, 1), name: (n) => cmd(0x13, hi(n), lo(n), 0, 1), settings: () => cmd(0x28), sound: (g, slot) => cmd(0x17, g, slot), tuning: (t) => { const [a, b] = tuneAt(t); return cmd(0x2a, 0, a, 0, b); }, songs: (l) => cmd(0x22, 0, 0, 0, l), fmName: (cat, n) => cmd(0x37, 0, n, 0, cat), version: (k) => cmd(0x2d, 0, k), mode: () => cmd(0x24), all: () => cmd(0x27) };
/** One setting of the current program: `to` of the setting, and its value. */
export const live = ([op, a, b], v) => (op === 0x0a ? cmd(op, 0, a, b, v) : cmd(op, a, b, hi(v), lo(v))), setting = (n, v) => cmd(0x0e, 0, n, 0, v), KEEP_SETTINGS = cmd(0x29);
export const editMessage = (d, n = 0) => msg(0x11, hi(n), lo(n), ...clean(d)), programMessages = (n, d) => { if (!(n >= 0 && n < MAX)) throw new Error('No such program.'); return [editMessage(d, n), cmd(0x14, hi(n), lo(n))]; };
const groupOf = (kind) => SOUND_KINDS[kind].g;
export const soundValue = (kind, d, i) => cmd(0x15, groupOf(kind), d[0], i, d[SV + i]), soundRecord = (kind, d) => msg(0x16, groupOf(kind), d[0], ...d.slice(1, SOUND_SIZE)), soundMessages = (kind, d) => [soundRecord(kind, d), cmd(0x18, groupOf(kind), d[0])];
export const tuneLive = (d) => msg(0x2b, ...tuneAt(d[0]), ...d.slice(1)), tuneMessages = (d) => [tuneLive(d), msg(0x2c, ...tuneAt(d[0]), ...d.slice(1))];
/** List 0-8: straight into the memory. 9: the song that plays now. */
export const songMessage = (d, list, n) => msg(0x1e, list, n, ...d), songPart = (part, program) => cmd(0x1d, 0, part, hi(program), lo(program)), songMode = (on) => cmd(0x25, 0, 0, 0, +!!on), selectSong = (n) => cmd(0x1f, 0, 1, hi(n), lo(n));
export const seqValue = (t, head, step, v) => cmd(0x30, t, +!!head, step, v), seqWhole = (d, n = 0) => msg(0x34, 0, n, ...d), seqMessages = (d, n) => [seqWhole(d, n), cmd(0x33, 0, 0, 0, n)];
export const fmValue = (part, i, v) => { if (!fmAllows(i, v)) throw new Error('No such FM setting.'); return cmd(0x38 + part, hi(i), lo(i), 0, v); }, fmWhole = (d, part = 0) => msg(0x35, part, 0, ...cleanFm(d)), fmName = (d) => range(10).map((i) => d[FM_NAME + i]), fmMessages = (d, part, cat, n) => [fmWhole(d, part), msg(0x36, part, cat, n, ...fmName(cleanFm(d)), 0)];
export const synthPreset = (n) => cmd(0x2f, 0, 0, 0, n);

// ------------------------------------------------------------------ what comes in
const REQUESTS = new Set([0x12, 0x13, 0x17, 0x1f, 0x21, 0x22, 0x24, 0x26, 0x27, 0x28, 0x2a, 0x2d]), LIVE = new Set([8, 9, 0x0a, 0x0b, 0x0c, 0x0d]);
/** {what, ...} of a message of the unit or of the editor; "other" is everything that the editor does not use. */
export function parse(raw) {
  if (!isOurs(raw)) return null; const op = raw[3], a = raw[4], b = raw[5], c = raw[6], v = raw[7], x = u8(raw.slice(6, -1)), n = raw.length, short = n === 9, wide = c << 7 | v, num = a << 7 | b;
  if (op === 1 && short) return { what: 'open', on: v === 1 }; if (op === 2 && a === 8 && b === 0x40 && n === 11) return { what: 'hello', version: `${raw[7]}.${String(raw[8]).padStart(2, '0')}`, mkii: raw[9] === 8, programs: raw[9] === 8 ? 384 : 256 };
  if (LIVE.has(op) && short) return { what: 'live', op, a, b, c, v }; if (op === 0x11 && n === 7 + SIZE) return { what: 'program', n: num, data: x }; if (op === 0x14 && short) return { what: 'store', kind: 'program', n: num }; if (op === 0x13 && n === 27) return { what: 'name', n: num, text: nameOf(x) };
  if (op === 0x0e && short && !a && !c) return { what: 'setting', n: b, v }; if (op === 0x28 && n === 7 + SET_SIZE) return { what: 'settings', data: x }; if (op === 0x29 && short) return { what: 'store', kind: 'settings' };
  if (op === 0x15 && short) return { what: 'soundValue', g: a, slot: b, i: c, v }; if (op === 0x16 && n === 39) return { what: 'sound', g: a, slot: b, data: x }; if (op === 0x18 && short) return { what: 'store', kind: 'sound', g: a, slot: b };
  if ((op === 0x2a || op === 0x2b || op === 0x2c) && n === 135) return { what: 'tuning', op, t: tuneOf(a, b), data: x }; if (op === 0x1e && n === 35) return { what: 'song', list: a, n: b, data: x }; if (op === 0x1d && short) return { what: 'songPart', part: b, program: wide }; if (op === 0x25 && short) return { what: 'mode', song: v > 0 };
  if (op === 0x34 && n === 75) return { what: 'seq', n: b, data: x }; if (op === 0x30 && short) return { what: 'seqValue', t: a, head: b, step: c, v }; if (op === 0x33 && short) return { what: 'store', kind: 'seq', n: v }; if (op === 0x35 && n === 167) return { what: 'fm', part: a, data: x };
  if ((op === 0x38 || op === 0x39) && short) return { what: 'fmValue', part: op - 0x38, i: num, c, v }; if (op === 0x36 && n === 19) return { what: 'fmStore', part: a, cat: b, n: c, chars: raw.slice(7, 17) }; if (op === 0x37 && n === 18) return { what: 'fmName', cat: a, n: b, text: nameOf(x, 0, 10) }; if (op === 0x37 && short) return { what: 'ask', op, a, b, c, v };
  if (op === 0x2d && short && b && (a || c || v)) return { what: 'version', of: b, major: c, minor: v }; if (op === 0x2e && n === 71) return { what: 'synth', n: b, data: x }; if (op === 0x2f && short) return { what: 'synthPreset', n: v }; if (op === 0 && short) return { what: 'end', of: b || c, v }; if (op === 0x31 && n === 9) return { what: 'step' };
  if (REQUESTS.has(op) && short) return { what: 'ask', op, a, b, c, v }; return { what: 'other', op };
}

// ------------------------------------------------------------------ what never goes out
const DAMAGED = 'values that the unit does not have';
/** Why a message is not for this unit, or null. The unit takes most numbers without a check, so the editor looks at each. */
export function refused(raw) {
  if (raw?.[0] !== 0xf0) return null; if (raw[1] === 0x7e) return raw.length === 6 && raw[3] === 6 && raw[4] === 1 ? null : 'file transfer messages'; if (raw[1] === 0x7d) return 'messages between the parts of the unit'; if (raw[1] !== 0x31) return null;
  const m = parse(raw), bad = (ok) => (ok ? null : DAMAGED); if (!m) return 'messages that the editor never sends';
  switch (m.what) {
    case 'open': return bad(m.on); case 'hello': case 'settings': case 'end': case 'name': case 'version': case 'synth': case 'fmName': case 'step': return 'answers of the unit';
    case 'ask': return bad(m.op === 0x12 || m.op === 0x13 ? (m.a << 7 | m.b) < MAX && !m.c && m.v < 2 : m.op === 0x17 ? m.a < 3 && m.b < [8, 8, 2][m.a] : m.op === 0x1f ? m.b < 2 && (m.c << 7 | m.v) < SONG_LISTS * SONGS : m.op === 0x22 ? m.v < SONG_LISTS : m.op === 0x2a ? tuneOf(m.b, m.v) >= 0 : m.op === 0x37 ? m.b < FM_SOUNDS && m.v < 8 : m.op === 0x2d ? m.b < 3 : [0x24, 0x26, 0x27, 0x28].includes(m.op) && !m.a && !m.b && !m.c && !m.v);
    case 'live': return bad(liveAllows(m.op, m.a, m.b, m.c, m.v)); case 'program': return bad(m.n < MAX && isClean(m.data)); case 'setting': return bad(setAllows(m.n, m.v)); case 'soundValue': return bad(soundAllows(m.g, m.slot, m.i, m.v)); case 'sound': return bad(soundOk(m.g, m.slot, m.data));
    case 'tuning': return m.op === 0x2a ? 'answers of the unit' : bad(m.t >= 0); case 'song': return bad((m.list < SONG_LISTS ? m.n < SONGS : m.list === 9 && !m.n) && songOk(m.data, MAX)); case 'songPart': return bad(m.part < 4 && m.program < MAX); case 'mode': return bad(raw[4] === 0 && raw[5] === 0 && raw[6] === 0 && raw[7] < 2);
    case 'seq': return bad(m.n < SEQS && seqOk(m.data)); case 'seqValue': return bad(m.t < 4 && (m.head === 1 ? headOk(m.v) : !m.head && m.step < 16)); case 'fm': return bad(m.part < 2 && fmOk(m.data)); case 'fmValue': return bad(!m.c && fmAllows(m.i, m.v)); case 'fmStore': return bad(m.part < 2 && (m.cat === 6 || m.cat === 7) && m.n < FM_SOUNDS && Array.from(m.chars).every((c) => c >= 32 && c < 127));
    case 'synthPreset': return null; case 'store': return bad(m.kind === 'program' ? m.n < MAX : m.kind === 'sound' ? m.g < 3 && m.slot < [8, 8, 2][m.g] : m.kind === 'seq' ? m.n < SEQS : true); default: return 'messages that the editor never sends';
  }
}

// ------------------------------------------------------------------ messages of a file or a store as things: {kind, id, data, n, stored}
/** What a list of messages holds. An FM voice, a program and a sequence count as stored when their store command follows. */
export function things(msgs) {
  const out = new Map(), rest = [], fm = [null, null]; let last = null, seq = null; const put = (id, t) => { out.delete(id); out.set(id, { ...t, id }); };
  for (const raw of msgs) {
    const m = parse(raw); if (!m) { rest.push(raw); continue; }
    if (m.what === 'program') { last = { kind: 'program', n: m.n, data: clean(m.data) }; put('program:edit', last); } else if (m.what === 'store' && m.kind === 'program') { if (last && m.n < MAX) { out.delete('program:edit'); put(`program:${m.n}`, { ...last, n: m.n, stored: true }); } }
    else if (m.what === 'sound') { if (soundOk(m.g, m.slot, m.data)) put(`${KIND[m.g]}:${m.slot}`, { kind: KIND[m.g], n: m.slot, stored: true, data: u8([m.slot, ...m.data]) }); } else if (m.what === 'tuning') { if (m.t >= 0) put(`tuning:${m.t}`, { kind: 'tuning', n: m.t, stored: true, data: u8([m.t, ...m.data]) }); }
    else if (m.what === 'song') { if (songOk(m.data, MAX)) put(m.list < 9 ? `song:${m.list * SONGS + m.n}` : 'song:edit', { kind: 'song', n: m.list * SONGS + m.n, stored: m.list < 9, data: m.data }); } else if (m.what === 'seq') { if (seqOk(m.data) && m.n < SEQS) { seq = { kind: 'seq', n: m.n, data: m.data }; put(`seq:${m.n}`, { ...seq, stored: true }); } } else if (m.what === 'store' && m.kind === 'seq') { if (seq && m.n < SEQS) { out.delete(`seq:${seq.n}`); put(`seq:${m.n}`, { ...seq, n: m.n, stored: true }); } }
    else if (m.what === 'fm') { if (m.part < 2) { fm[m.part] = u8([...cleanFm(m.data), m.part]); put(`fm:edit${m.part}`, { kind: 'fm', n: -1, data: fm[m.part] }); } } else if (m.what === 'fmStore') { const d = fm[m.part]; if (d && m.cat > 5 && m.cat < 8 && m.n < FM_SOUNDS) { out.delete(`fm:edit${m.part}`); const o = u8(d); o.set(m.chars, FM_NAME); put(`fm:${m.cat}:${m.n}`, { kind: 'fm', n: (m.cat - 6) * FM_SOUNDS + m.n, stored: true, data: o }); } }
    else if (m.what === 'settings' || m.what === 'setting') { const was = out.get('settings') ?? { kind: 'settings', n: 0, stored: true, data: initSettings(), seen: new Set() }; if (m.what === 'settings') { for (const p of SET_PARAMS) if (setAllows(p.n, m.data[p.offset])) { was.data[p.offset] = m.data[p.offset]; was.seen.add(p.n); } } else if (setAllows(m.n, m.v)) { was.data[SETTING_AT.get(m.n)] = m.v; was.seen.add(m.n); } put('settings', was); }
    else if (['other', 'live', 'soundValue', 'seqValue', 'fmValue', 'synthPreset'].includes(m.what)) rest.push(raw);
  }
  return { things: [...out.values()], rest };
}
export const whole = (t) => t.kind !== 'settings' || t.seen.size > 0;
