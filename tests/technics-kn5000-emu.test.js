// The KN5000 editor against the program of the unit (version 10) in an emulator of its main processor: tools/tlcs900,
// tools/technics, files in re/technics/kn5000. Skipped where these are missing. The table ROM is not there: sounds have no names.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import def, { _test as T, liveMessages, buttonMessage } from '../js/devices/defs/technics-kn5000.js';
import * as D from '../js/devices/defs/technics-kn5000-data.js';
import * as P from '../js/devices/defs/technics-kn5000-params.js';
import * as I from '../js/devices/defs/technics-kn5000-init.js';
import * as S from '../js/devices/defs/technics-kn5000-sound.js';
import * as K from '../js/devices/defs/technics-kn5000-tracks.js';
import { bankIn, bankMessages } from '../js/devices/defs/technics-kn5000-banks.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const skip = !existsSync('re/technics/kn5000/v10_main.bin') || !existsSync('tools/technics/kn5000.mjs') ? 'no emulator here' : false;
const RAM = 0xf980; // the current panel in the memory of the unit
async function boot() { const { Kn5000 } = await import('../tools/technics/kn5000.mjs'); const u = new Kn5000(); u.run(9000); u.take(); return u; }
const panelOf = (u) => Uint8Array.from(u.c.mem.subarray(RAM, RAM + D.PANEL));
const split = (o) => { const r = []; let s = -1; o.forEach((v, i) => { if (v === 0xf0) s = i; if (v === 0xf7 && s >= 0) { r.push(Uint8Array.from(o.slice(s, i + 1))); s = -1; } }); return r; };
/** The editor's `api`, with the emulated unit behind it. */
const apiOf = (u) => ({ g: { objectData: {} }, request: async (b, match, dec) => { u.take(); u.midi([...b]); const o = []; for (let t = 0; t < 1500; t += 10) { u.run(10); o.push(...u.take().filter((v) => v < 0xf8)); const m = split(o).find(match); if (m) return dec(m); } throw new Error('no reply'); } });
/** At the speed of a MIDI cable (the emulator feeds the bytes at 31250 baud). */
const feed = (u, msgs, after = 300) => { let n = 0; for (const m of msgs) { u.midi([...m]); n += m.length; if (n > 1000) { u.run(n * 0.32); n = 0; } } u.run(n * 0.32 + after); };
const home = (u) => { for (let i = 0; i < 6 && u.c.mem[0x8d36] !== 1; i++) u.press('EXIT', 60, 250); };
const allow = (u) => { u.c.mem[RAM + D.place(0x80, 9)] |= 0x60; }; // APC CONTROL and INTRO,FILLIN ENDING on
const set = (d, key, v, list = P.PANEL) => { const p0 = list.find((p) => p.key === key), p = p0.dynamic ? { ...p0, ...p0.dynamic(d, {}) } : p0; writeParam(d, p, v); return p; };
function askDump(u, ask = D.ask(D.AT.panel, D.PANEL), wait = 2500) { const parts = []; let k = [], quiet = 0; u.take(); u.midi([...ask]); while (quiet < wait) { u.run(20); quiet += 20; for (const v of u.take()) { if (v > 0xf7) continue; quiet = 0; k.push(v); if (v !== 0xf7) continue; const m = Uint8Array.from(k); k = []; parts.push(m); const a = def.answer(m); if (a) u.midi([...a]); if (D.isEnd(m)) return parts; } } return parts; }

test('KN5000 program: each live setting is taken and given back', { skip }, async () => {
  const u = await boot(), api = apiOf(u); allow(u); const d0 = await T.readLive(api), ram = panelOf(u); let n = 0;
  for (const p of T.READABLE) assert.equal(readParam(d0, p), readParam(ram, p), `${p.key} read`);
  for (const p of T.LIVE.filter((x) => !['pmem', 'msa'].includes(x.key))) {
    const opts = p.options ? p.options.map(([v]) => v) : Array.from({ length: p.max + 1 }, (_, i) => i), all = p.key === 'rhythm' ? opts.filter((v, i) => i % 29 === 0 && v < 0x8000) : opts.filter((_, i, a) => i % Math.ceil(a.length / 6) === 0 || i === a.length - 1);
    for (const v of all) { feed(u, T.panel.sendParam(p, v), 120); assert.equal(readParam(panelOf(u), p), v, `${p.key} ${v}`); n++; }
    if (p.take === null) continue; const back = await api.request(D.ask(p.single, p.size ?? 1), (r) => D.parse(r)?.addr === p.single && r[2] === 0x2c, (r) => D.parse(r).data); assert.equal(back.length, p.size ?? 1, p.key);
  }
  assert.ok(n > 80, String(n));
  const d = I.initPanel(); feed(u, liveMessages(d)); const now = panelOf(u); for (const p of T.LIVE.filter((x) => !['pmem', 'msa'].includes(x.key))) assert.equal(readParam(now, p), readParam(d, p), `${p.key} of the whole send`);
});

test('KN5000 program: auto play chord and techni-chord show the names of the editor', { skip }, async () => {
  const u = await boot(); allow(u); const seen = []; u.texts(seen); const off = T.LIVE.find((p) => p.key === 'apc'), texts = (keys) => { home(u); feed(u, T.panel.sendParam(off, 0)); keys.slice(0, -1).forEach((k) => u.press(k, 60, 400)); seen.length = 0; u.press(keys.at(-1), 60, 700); return seen.map((e) => e[2].trim()).join('|'); };
  feed(u, [...T.panel.sendParam(T.LIVE.find((p) => p.key === 'apcMemory'), 0), ...T.panel.sendParam(T.LIVE.find((p) => p.key === 'onBass'), 1)]); assert.match(texts(['APC']), /ON BASS : ON.*MEMORY : OFF|MEMORY : OFF.*ON BASS : ON/);
  feed(u, [...T.panel.sendParam(T.LIVE.find((p) => p.key === 'apcMemory'), 1), ...T.panel.sendParam(T.LIVE.find((p) => p.key === 'onBass'), 0)]); assert.match(texts(['APC']), /ON BASS : OFF.*MEMORY : ON|MEMORY : ON.*ON BASS : OFF/);
  const type = T.LIVE.find((p) => p.key === 'techniType'); feed(u, T.panel.sendParam(type, 0)); texts(['SOUND', 'PAGE+', 'R3']);
  for (let i = 0; i < 13; i++) { seen.length = 0; u.dial(1, 500); const v = readParam(panelOf(u), type), t = seen.filter((e) => e[2].trim()).at(-1)[2].trim(); assert.equal(t.toLowerCase(), type.options.find(([x]) => x === v)[1].toLowerCase()); }
});

test('KN5000 program: the performance is read, changed and sent back; recall, names and texts', { skip, timeout: 900000 }, async () => {
  const u = await boot(), msgs = askDump(u), got = T.performanceIn(msgs); assert.ok(got.panel && got.store); assert.ok(D.isEnd(msgs.at(-1)));
  assert.deepEqual(T.performanceMessages(got.panel, got.store).slice(1).map((m) => [...m].join()), msgs.filter((m) => m[2] !== D.CMD.hello).map((m) => [...m].join()), 'the editor cuts a dump as the unit does');
  // the panel of the editor, with settings on several pages, and 80 memories with names
  const d = I.initPanel(), s = I.initStore(), want = [];
  const put = (page, key, v, text) => { const p = set(d, key, v), q = readParam(d, p); want.push([page, key, text ?? String(p.options ? p.options.find(([x]) => x === q)[1] : p.format ? p.format(q) : q)]); };
  D.putName(d, 'From The Editor', D.NAME_AT);
  const PART = ['SOUND', 'L1']; put(PART, 'right1Pan', 20, 'L44'); put(PART, 'right1Reverb', 33); put(PART, 'right1Shift', 0x3b, '- 5'); put(PART, 'right1Tuning', 170, '+ 42'); put(PART, 'right1Bend', 7); put(PART, 'right1Length', 3, '4'); put(PART, 'right1Volume', 99);
  const REV = ['SOUND', 'R2']; put(REV, 'reverbType', 24, 'BRIGHT REVERB 1'); put(REV, 'reverbP1', 40, '2.50'); put(REV, 'reverbP2', 77); put(REV, 'reverbP3', 12); put(REV, 'reverbP4', 61);
  const DSP = ['SOUND', 'R4']; put(DSP, 'dspType', 0x40, 'S.DELAY+CHORUS'); put(DSP, 'dspP2', 123); put(DSP, 'dspP3', 299); put(DSP, 'dspP4', -44, '-44');
  const EQ = ['SOUND', 'R3']; for (let i = 1; i <= 4; i++) { put(EQ, `eqP${2 * i - 1}`, 8 + i); put(EQ, `eqP${2 * i}`, 24 + 3 * i, `+ ${(1.5 * i).toFixed(1)}`); }
  const MIDI = ['MIDI', 'L5']; put(MIDI, 'velocityIn', 1, 'OFFSET'); put(MIDI, 'velocityOffset', -56); put(MIDI, 'right1In', 0, 'CONDUCTOR');
  const KEY = ['SOUND', 'L5']; put(KEY, 'scale', 4, 'WERCKMEISTER'); put(KEY, 'scaleShift', 3, '3'); put(KEY, 'scaleMode', 1, 'SOUND');
  const VOC = ['ENTERTAINER', 'L1', 'PAGE+']; put(VOC, 'voChannel', 16, 'OMNI'); put(VOC, 'voProgram', 41, '42'); put(VOC, 'voHarmony', 5, '6'); put(VOC, 'voControl', 11, 'CC 11'); put(VOC, 'voChordalKey', 60, 'C 3');
  put(['ENTERTAINER', 'L2'], 'fadeIn', 9, '9 measure'); set(d, 'tempo', 270); set(d, 'right2Volume', 12);
  for (let n = 0; n < 80; n++) D.putName(s, `Memory ${n + 1}`, D.memoryAt(n) + 2); for (let b = 0; b < 10; b++) D.putName(s, `Editor Bank ${b + 1}`, D.bankNameAt(b));
  home(u); u.press('MIDI', 60, 400); u.press('R2', 60, 400); const list = T.performanceMessages(d, s); u.take(); u.midi([...list[0]]); u.run(def.gapAfter(list[0])); assert.equal(split(u.take().filter((v) => v < 0xf8))[0]?.[2], D.CMD.ready);
  feed(u, list.slice(1), 2500); home(u); u.run(1000);
  // 942 and 943: the unit clears the head of the next section itself, also with its own dump
  const now = panelOf(u), other = []; for (let i = 32; i < 992; i++) if (now[i] !== d[i] && ![942, 943].includes(i)) other.push(`${i}: ${d[i]} is ${now[i]}`); assert.deepEqual(other, []);
  for (const p0 of P.PANEL) { const p = p0.dynamic ? { ...p0, ...p0.dynamic(d, {}) } : p0; if (!p.hidden && p.key !== 'pmem') assert.equal(readParam(now, p), readParam(d, p), p.key); }
  const seen = []; u.texts(seen); const flat = (t) => t.toUpperCase().replace(/[^A-Z0-9.+\-]/g, ''), pages = new Map();
  for (const [page, key, text] of want) {
    const id = page.join(); if (!pages.has(id)) { home(u); page.slice(0, -1).forEach((k) => u.press(k, 60, 500)); seen.length = 0; u.press(page.at(-1), 60, 900); pages.set(id, seen.map((e) => flat(e[2]))); }
    const w = flat(text); assert.ok(pages.get(id).some((t) => t === w || t.replace(/(HZ|S|MS)$/, '') === w.replace(/(HZ|DB|MS|S)$/, '') || t.endsWith(w)), `${key}: ${text} on ${id}: ${pages.get(id).join(' ')}`);
  }
  T.unit.sent = true; home(u); for (const n of [0, 12, 79]) { seen.length = 0; feed(u, T.memory.slots.recall('pm', n), 900); assert.ok(seen.some((e) => e[2].includes(D.memoryText(n)) && e[2].includes(`Memory ${n + 1}`)), `memory ${n + 1}: ${seen.map((e) => e[2].trim()).filter(Boolean).join("|")}`); assert.equal(D.nameOf(panelOf(u), D.NAME_AT), `Memory ${n + 1}`); }
  home(u); seen.length = 0; u.press('BANK VIEW', 60, 900); assert.ok(seen.some((e) => /Editor Bank/.test(e[2])), seen.map((e) => e[2]).join('|'));
  allow(u); const lamp = JSON.stringify(u.led); feed(u, [buttonMessage(0x0a, 1)], 700); assert.notEqual(JSON.stringify(u.led), lamp, 'INTRO 1 changes a lamp');
});

/** A memory of the unit as it is in its RAM, and a dump sent to it on its page SYSEX BULK DUMP. */
const ramOf = (u, key, n) => { const m = u.c.mem; if (key !== 'sequencer') { const a = { sounds: 0x1e0000, msp: 0x1e8800, composer: 0x94800 }[key]; return Uint8Array.from(m.subarray(a, a + n)); } const d = new Uint8Array(n); d.set(m.subarray(0xf180, 0xf980)); d.set(m.subarray(0xab000, 0xb0000), 0x800); d.set(m.subarray(0xb0000, 0xb0000 + n - 0x5800), 0x5800); return d; };
function sendBank(u, key, img) {
  home(u); u.press('MIDI', 60, 400); u.press('R2', 60, 400); const list = bankMessages(key, img); u.take(); u.midi([...list[0]]); u.run(def.gapAfter(list[0])); assert.equal(split(u.take().filter((v) => v < 0xf8))[0]?.[2], D.CMD.ready, key);
  for (const m of list.slice(1)) { u.midi([...m]); u.run(m.length * 0.32 + def.gapAfter(m)); } u.run(2500); const now = ramOf(u, key, img.length), other = []; img.forEach((v, i) => { if (now[i] !== v) other.push(`${i.toString(16)}: ${v} is ${now[i]}`); }); home(u); return other;
}
/** The texts of the pages, with those that the second text routine of the program draws. */
function allTexts(u, list) { u.texts(list); const c = u.c, first = c.trace; c.trace = (pc) => { first(pc); if (pc !== 0xfb1137) return; const s = c.sp; let t = ''; for (let a = s + 0x26, v; (v = c.mem[a++]) && t.length < 60;) t += String.fromCharCode(v); list.push([c.r16(s + 0x12a), c.r16(s + 0x12c), t]); }; }
test('KN5000 program: sequencer, composer and pads are read, changed and sent back', { skip, timeout: 900000 }, async () => {
  const u = await boot(); u.c.mem[0x340e4] = 0; const seen = []; allTexts(u, seen); const bank = {}, at = (keys) => { home(u); keys.slice(0, -1).forEach((k) => u.press(k, 60, 700)); seen.length = 0; u.press(keys.at(-1), 60, 1200); return seen.map((e) => e[2].trim()); };
  for (const key of ['msp', 'sequencer']) { const got = askDump(u, K.askBank(key), 7500); bank[key] = bankIn(key, got); assert.ok(bank[key], key); assert.deepEqual(bankMessages(key, bank[key]).slice(1).map((m) => [...m].join()), got.filter((m) => m[2] !== D.CMD.hello).map((m) => [...m].join()), `${key}: cut as the unit does`); }
  const same = (x, y, name) => { assert.equal(x.length, y.length, name); const i = x.findIndex((v, k) => v !== y[k]); assert.equal(i, -1, `${name}: byte ${i.toString(16)}`); };
  same(K.withTracks(bank.sequencer, () => undefined), bank.sequencer, 'packed as the unit does'); for (let n = 0; n < K.PADS; n++) { const p = K.padTrack(bank.msp, n); assert.ok(p?.parsed, `pad ${n}`); same(K.withPad(bank.msp, n, p.stream), bank.msp, 'pads'); if (p.stream) same(K.buildTrack(p.parsed.events.map(K.toItem).map((e) => K.fromItem('msp', e)), p.parsed.beats), p.stream.bytes, `events of pad ${n}`); }
  // a song: a long track, and one with a tempo and settings of its own part
  const notes = (kind, n, step, more = {}) => Array.from({ length: n }, (_, i) => K.fromItem(kind, { tick: i * step, note: 40 + (i % 40), vel: 80, gate: 20, ...more })), P1 = K.TRACK_SETTINGS.filter((p) => p.section === 'right1'), values = P1.map((p) => (p.options ? p.options[5][0] : p.max - 3));
  let s = K.withTracks(bank.sequencer, (n, t) => (n ? undefined : t === 0 ? { bytes: K.buildTrack([{ tick: 0, bytes: K.newTempo(300) }, ...P1.map((p, i) => ({ tick: 96 * i, bytes: K.newSetting(p, values[i]) })), ...notes('sequencer', 200, 48)], 104), end: 0x82 } : t === 5 ? { bytes: K.buildTrack(notes('sequencer', 9, 96), 12), end: 0x82 } : undefined)); s = K.songNamed(s, 0, 'Editor Song');
  assert.deepEqual(sendBank(u, 'sequencer', s).filter((x) => parseInt(x, 16) < 0x300 || parseInt(x, 16) >= 0x800), []); assert.ok(at(['SEQ MENU']).some((x) => x.includes('Editor Song')));
  let m = K.withPad(bank.msp, 2, { bytes: K.buildTrack(notes('msp', 120, 24, { minor: 17 }), 32), end: 0x83 }); m = K.renamed(m, 0x280, 'Editor Pads'); assert.deepEqual(sendBank(u, 'msp', m), []); const back = bankIn('msp', askDump(u, K.askBank('msp'))); same(back, m, 'pads come back');
  // an empty composer of the editor with one pattern: the page STEP RECORDING shows a mark at each note
  let c = K.initComposer(); c = K.withPattern(c, 0, 2, { bytes: K.buildTrack(notes('composer', 6, 288), 16), end: 0x83 }); c = K.withPattern(c, 1, 1, { bytes: K.buildTrack(notes('composer', 64, 24), 16), end: 0x83 }); c = K.renamed(c, K.patternNameAt(0), 'Editor'); assert.deepEqual(sendBank(u, 'composer', c), []);
  u.c.mem[0x34d1] |= 0x80; const naming = at(['COMPOSER MENU', 'L1', 'L1', 'L2']); assert.ok(naming.includes('A-vari1') && naming.includes('Editor'), 'the name of the pattern'); at(['COMPOSER MENU', 'L1', 'L1', 'U4', 'L2']); const marks = seen.filter((e) => /^\*[^ -~]*$/.test(e[2])).map((e) => [e[0], e[1]].join()); assert.deepEqual([...new Set(marks)], ['8,63', '200,63', '136,93', '72,123', '8,153', '200,153']);
  // last, since the unit takes no dump while it plays
  at(['SEQ PLAY']); seen.length = 0; u.press('U1', 60, 900); assert.ok(seen.some((e) => e[2] === 'PLAY')); assert.ok(seen.some((e) => /=300$/.test(e[2])), 'the tempo'); u.press('START', 60, 3000); const now = panelOf(u); P1.forEach((p, i) => assert.equal(readParam(now, p), values[i], `${p.key} from the track`)); u.press('START', 60, 500);
});

test('KN5000 program: a user sound of the editor on the edit pages of the unit', { skip, timeout: 900000 }, async () => {
  const { Kn5000 } = await import('../tools/technics/kn5000.mjs'), u = new Kn5000({ sound: true }), c = u.c; u.run(11000); c.mem[0x340e4] = 0; const b = S.initBank(), s = S.initSound(); D.putName(s, 'Editor Sound', 0);
  for (const [k, v] of [['tone2On', 1], ['t1FMode', 3], ['t1Cutoff', 60], ['t1Reso', 4], ['t1Level', 77], ['t1Shift', -7], ['t1Detune', 12], ['octave', 9], ['scaling', 4]]) set(s, k, v, S.SOUND); b.set(s, S.soundAt(0)); S.sealBank(b); assert.deepEqual(sendBank(u, 'sounds', b), []);
  for (const k of ['MEMORY A', 'L1', 'EXIT', 'SOUND', 'L3']) u.press(k, 80, 1200); const seen = []; c.trace = (p) => { if (p !== 0xfb1137) return; const q = c.sp; let t = '', a = q + 0x26; for (let v; (v = c.mem[a++]) && t.length < 60;) t += String.fromCharCode(v); seen.push(t.trim()); };
  const page = (k) => { seen.length = 0; u.press(k, 80, 1300); const r = seen.slice(); u.press('EXIT', 80, 1000); return r; }, has = (list, ...want) => { for (const w of want) assert.ok(list.includes(w), `${w}: ${list.join(' | ')}`); };
  has(page('L3'), 'AMPLITUDE', '77', '1ST', '2ND'); has(page('L4'), 'PITCH', '- 7', '+12', 'WERCKMEI', '+1'); has(page('L5'), 'FILTER', 'LOW PASS -24dB', '2.09K', '+12');
});
