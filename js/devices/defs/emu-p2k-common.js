// The E-mu Proteus 2000 family (OS 2.26, ColdFire): one OS for the 128-voice and one for the 64-voice units; a number in the unit
// says which model it is. Everything here was read from that OS, run in an emulator (tools/emu/p2k/board.mjs), and the editor's own
// messages were checked through it (check_editor.mjs). See docs/devices/emu-proteus2000.md. No unit was connected.
//
// SysEx F0 18 0F <device ID, 7F: all> 55 <command> ... F7; a value is 14 bits (signed), low seven bits first:
//   01 n (id value)...   sets parameters, n: the pairs of bytes (2 for one parameter); 02 n id...  asks for them (answered with 01)
//   09 / 0A              what the unit holds: user presets; ID, presets and instruments of each sound ROM
//   0B / 0C type n rom   the name of a preset (1), instrument (2), arpeggiator pattern (3), the setup (4) or a riff (6)
//   10 / 11              a preset: 11 04 n rom is answered with 10 03 (header: number, sizes, ROM ID) and seven 10 04 <packet> <up to
//                        244 bytes> <sum>; -1 is the edit buffer (the preset of the basic channel). The unit waits parameter 405 (300
//                        ms) between them, so a read sets it to 0 and back. An 10 sent to a user preset is stored there at once.
//   16 / 17 program map; 18 / 19 arpeggiator pattern; 1A / 1B the display; 1C / 1D the setup; 2C from to: copies a multisetup (-1: now)
// - User tunings are MIDI tuning standard bulk dumps (F0 7E id 08 01 n); 7F as their check byte is always taken.
// - 0C type 3 gives the names of user patterns whatever ROM ID is asked for (not on the Command Stations); a ROM's are in its patterns (19).
// - The unit takes some 17 requests at once and drops the rest, so names and presets are asked for a few at a time.
// The Command Stations (M.cs: OS 2.00; docs/devices/emu-commandstation.md) speak the same, with these differences:
//   60 / 61              the setup in groups of numbers: 61 00 01 00 00 00 00 00 is answered with 60, and 60 sets it (a wrong sum: ignored;
//                        7F as the sum: always taken). A recall of a multisetup takes 0.6 s
//   138                  is not a channel's ROM ID here but that of the preset 897 chooses; 130 changes a channel's preset within the ROM
//                        it has. A preset of another ROM is chosen with bank select (controller 0: ROM ID, 32: number / 128) and a
//                        program change, or with the setup, which holds the ROM IDs of all channels
//   0C types 7 and 8     the names of patterns and songs; a missing one is "Empty Sequence"
//   2D / 2E from to rom  copies a pattern or song into a user one. An empty source, and -1 as the source, ERASE the destination:
//                        the editor asks for the source's name first
//   01 of 4222 and 4231  chooses the song or pattern; what a pattern holds has no message. No 1A / 1B; eight packets of 242 bytes a preset
// The Audity 2000 (M.a2k: OS 2.01; docs/devices/emu-audity2000.md) differs in this:
//   10 / 11              a preset is 1492 bytes: no word for number 1043
//   138                  one waiting value for all channels: a channel takes it when 130 follows. Its own ROM ID is in the setup only
//   130                  the display goes on showing the preset before until the basic channel (139) is chosen again
//   0C                   no riffs
//   1C                   the unit leaves the end of the setup (behind channel 16) unfilled: once it has sent the program map, that
//                        message's F7 stands in it and cuts every setup after it to 519 bytes. Nothing is lost: both lengths are taken
//   2C                   multisetups 0-14 and the factory one, 15; past them an error (70)
// The keyboards PK-6, MK-6, XK-6 and Halo (M.kb) are built from E-mu's "Proteus Family SysEx 2.2" only: no program of them is here. What
// that text leaves open is asked of the unit, and both kinds of relative are served (docs/devices/emu-p2kkeyboards.md):
//   setup                read as the dump 60 if the unit has it (its groups say what is in it), the rest number by number; sent by numbers
//   ROM of a channel     without a dump 60, number 138 answers the same for every channel (OS 2.26): the old dump 1C, whose head says how it is
//                        laid out, tells each channel's
//   a channel's preset   a unit with the dump 60 is of the Command Station kind: bank select and program change choose the ROM, then 130 the
//                        number; one without is of the Proteus 2000 kind: 138 and 130
//   presets              with or without the controllers M-P: the header of its own dump tells
import { charRange } from '../generic/namefield.js';
import { writeParam } from '../../core/model/memmap.js';
import { p2kTranslator } from './emu-p2k-translate.js';
import * as P from './emu-p2k-params.js';

export const CMD = { set: 1, ask: 2, config: 9, askConfig: 0x0a, name: 0x0b, askName: 0x0c, preset: 0x10, askPreset: 0x11, map: 0x16, askMap: 0x17, pattern: 0x18, askPattern: 0x19, lcd: 0x1a, askLcd: 0x1b, setup: 0x1c, askSetup: 0x1d, copySetup: 0x2c, copyPattern: 0x2d, copySong: 0x2e, group: 0x60, askGroup: 0x61, error: 0x70 };
export const NAME = { preset: 1, instrument: 2, pattern: 3, setup: 4, riff: 6, seq: 7, song: 8 };
const w14 = (v) => [v & 127, (v >> 7) & 127], n14 = (a, b) => { const v = (a & 127) | ((b & 127) << 7); return v > 8191 ? v - 16384 : v; };
const latin = (b) => String.fromCharCode(...b), PACKET = 244, packetOf = (size) => (size > P.PRESET_SIZE ? 242 : PACKET);
export const PACKETS = Math.ceil(P.PRESET_SIZE / PACKET), BASIC_DELAY = 300;

// ------------------------------------------------------------------ messages
export const message = (dev, cmd, ...data) => Uint8Array.from([0xf0, 0x18, 0x0f, dev & 127, 0x55, cmd, ...data, 0xf7]);
export const isP2k = (m, cmd) => m?.length > 6 && m[0] === 0xf0 && m[1] === 0x18 && m[2] === 0x0f && m[4] === 0x55 && (cmd === undefined || m[5] === cmd);
export const setMessage = (dev, pairs) => message(dev, CMD.set, 2 * pairs.length, ...pairs.flatMap(([n, v]) => [...w14(n), ...w14(v)]));
/** The parameters a message 01 sets, as [number, value]. */
export const pairsOf = (m) => { const out = []; for (let i = 7; i + 3 < m.length; i += 4) out.push([n14(m[i], m[i + 1]), n14(m[i + 2], m[i + 3])]); return out; };
const sum = (d) => ~d.reduce((a, b) => a + b, 0) & 127;
const SIZES = (n) => [n, 0, n > P.PRESET_SIZE ? 56 : 52, n === P.A2K_WIRE ? 18 : 19, 16, 20, 4, 31, 3, 10, 42, 72];
/** A whole preset for user preset n, or -1 for the edit buffer. */
export const presetMessages = (dev, n, data, M = null, d = P.presetOut(data, M), each = packetOf(d.length)) => [
  message(dev, CMD.preset, 3, ...w14(n), ...SIZES(d.length).flatMap(w14), 0, 0),
  ...Array.from({ length: PACKETS }, (_, i) => { const x = d.subarray(i * each, Math.min(d.length, (i + 1) * each)); return message(dev, CMD.preset, 4, ...w14(i + 1), ...x, sum(x)); }),
];
export const isHeader = (m) => isP2k(m, CMD.preset) && (m[6] === 3 || m[6] === 1) && m.length === 36 && [P.PRESET_SIZE, P.presetSize({ cs: true }), P.A2K_WIRE].includes(n14(m[9], m[10]));
export const isPacket = (m) => isP2k(m, CMD.preset) && (m[6] === 4 || m[6] === 2) && m.length > 11 && sum(m.subarray(9, m.length - 2)) === m[m.length - 2];
const isPresetPart = (m) => isHeader(m) || isPacket(m);
export const headerOf = (m) => ({ n: n14(m[7], m[8]), rom: n14(m[33], m[34]) });
/** The presets of a list of messages: { n, rom, data, msgs }; one with a missing or damaged part is left out. M: as that
 * model has them (own: it came from its kind of unit). */
export function presetsOf(msgs, M = null) {
  const out = []; let cur = null;
  for (const m of msgs) {
    if (isHeader(m)) cur = { ...headerOf(m), data: new Uint8Array(n14(m[9], m[10])), msgs: [m] };
    else if (cur && isPacket(m)) {
      const i = n14(m[7], m[8]) - 1, x = m.subarray(9, m.length - 2), size = cur.data.length, each = packetOf(size);
      if (i !== cur.msgs.length - 1 || i * each + x.length > size) { cur = null; continue; }
      cur.data.set(x, i * each); cur.msgs.push(m);
      if (cur.msgs.length === PACKETS + 1) { if (each * (PACKETS - 1) + x.length === size) { const d = P.presetIn(cur.data), own = !M || size === P.wireSize(M); out.push({ ...cur, data: !M || (own && d.length === P.presetSize(M)) ? d : P.fitPreset(M, d), own }); } cur = null; }
    }
  }
  return out;
}
export const body = (m) => Uint8Array.from(m.subarray(6, m.length - 1));
const tuningMessage = (dev, t, d) => Uint8Array.from([0xf0, 0x7e, dev & 127, 8, 1, t, ...[...`User Tuning ${String(t).padStart(3, '0')} `].map((c) => c.charCodeAt(0)), ...d.subarray(t * P.TUNING_SIZE, (t + 1) * P.TUNING_SIZE), 0x7f, 0xf7]);
const isTuning = (m, t) => m?.length === 408 && m[1] === 0x7e && m[3] === 8 && m[4] === 1 && m[5] < P.TUNINGS && (t === undefined || m[5] === t);
const tuningFrom = (msgs, d) => { for (const m of msgs) d.set(m.subarray(22, 22 + P.TUNING_SIZE), m[5] * P.TUNING_SIZE); return d; };
/** The answer to 0A: user presets and the sound ROMs. */
export function readConfig(m) {
  const user = n14(m[7], m[8]), roms = [], n = m[7 + m[6]] ?? 0, each = m[8 + m[6]];
  if (m.length > 9 + m[6]) for (let i = 0; i < n; i++) { const o = 9 + m[6] + i * each; if (o + 5 < m.length) roms.push({ id: n14(m[o], m[o + 1]), presets: n14(m[o + 2], m[o + 3]), instruments: n14(m[o + 4], m[o + 5]) }); }
  return { user, roms };
}
const isName = (m, type, n, rom) => isP2k(m, CMD.name) && (m.length === 28 || m.length === 24) && m[6] === type && n14(m[7], m[8]) === n && n14(m[9], m[10]) === rom;
/** A Command Station names an arpeggiator pattern with 12 characters, and answers with an error past a ROM's last riff. */
const isNoName = (m, type) => isP2k(m, CMD.error) && m[6] === CMD.askName && m[8] === type;
/** The text of a name, null past the last one of a ROM. */
const nameOf = (m) => { if (!isP2k(m, CMD.name)) return null; const s = latin(m.subarray(11, m.length - 1)).replace(/\0/g, ''); return s && !/^\(not inst/.test(s) ? s.trimEnd() : null; };
/** The 48 characters of the display's message. */
export const lcdText = (m) => latin(m.subarray(m.length - 49, m.length - 1));
/** What the main screen tells: "V127 P00 A:P" has the arpeggiators, "Vol127 Pan00" has none; the ROM's own name is at its end. */
export function readScreen(text) {
  const m = /^Ch?(\d\d)([AB]?) (?:V\d{3} P\S+ +(A:)|Vol\d)/.exec(text);
  return m ? { channel: Number(m[1]) - 1 + (m[2] === 'B' ? 16 : 0), arp: !!m[3], rom: text.slice(19, 24).trim() } : null;
}

// ------------------------------------------------------------------ demo mode and tests: a unit with a made-up sound ROM
const DEMO = ['syn:Saw Wave', 'syn:Square Wave', 'syn:Sine Wave', 'syn:Triangle', 'syn:Noise', 'key:Demo Piano', 'key:Demo E.Piano', 'org:Demo Organ', 'str:Demo Strings', 'vox:Demo Choir', 'brs:Demo Brass', 'bas:Demo Bass', 'gtr:Demo Guitar', 'win:Demo Flute', 'bel:Demo Bell', 'kit:Demo Drums'];
/** What a unit holds before it was read, and what the demo unit has: names of our own, no E-mu sounds. */
export const demoLayout = (id, cs) => ({ demo: true, user: 512, delay: BASIC_DELAY, roms: [{ id, presets: 128, instruments: DEMO, arps: ['Demo Up', 'Demo Down'], riffs: ['Demo Riff 1', 'Demo Riff 2'], ...(cs ? { patterns: ['Demo ROM 1', 'Demo ROM 2'], songs: ['Demo ROM song'] } : {}) }] });
function simulate(M, params) {
  const L = M.layout, rom = L.roms[0], find = new Map(params.map((p) => [`${p.num},${p.layer ?? ''}`, p]));
  const sound = (name, i) => { const d = P.initPreset(M, name); P.setPv(d, 1409, i % DEMO.length, 0); if (i % 3 === 1) { P.setPv(d, 1410, -6, 1); P.setPv(d, 1409, (i * 5 + 3) % DEMO.length, 1); } if (i % 4 === 2) { P.setPv(d, 1537, 0, 0); P.setPv(d, 1538, 90 + (i % 8) * 10, 0); P.setPv(d, 1539, 30, 0); } return d; };
  const kb = !!M.kb, cs = !!M.cs, a2k = !!M.a2k, PATTERNS = cs ? Array.from({ length: P.USER_PATTERNS }, (_, i) => (i < 3 ? `Demo pattern ${i + 1}` : P.EMPTY)) : [], SONGS = cs ? Array.from({ length: P.USER_SONGS }, (_, i) => (i ? P.EMPTY : 'Demo song')) : [];
  const st = {
    seqs: [PATTERNS, SONGS], seq: P.initSeq(), user: Array.from({ length: 512 }, (_, i) => sound(i < 128 ? `${DEMO[i % 16].slice(0, 3)}:Demo ${String(i).padStart(3, '0')}` : '   :default', i)), rom: Array.from({ length: rom.presets }, (_, i) => sound(`${DEMO[i % 16].slice(0, 3)}:ROM ${String(i).padStart(3, '0')}`, i)),
    setup: P.initSetup(M), setups: [], map: P.initMap(), tunings: P.initTunings(), patterns: Array.from({ length: 100 }, (_, i) => P.setPatternName(P.initPattern(), i ? 'Blank' : 'Demo pattern')), sel: { 897: OFF, 898: 0, 129: 0, 769: 0, 770: 0, ...(cs || a2k ? { 138: 0 } : {}) }, select: [0, 0], edit: null, screen: null, id: 0,
  };
  st.setups = Array.from({ length: P.userSetups(M) + 1 }, (_, i) => P.setSetupName(Uint8Array.from(st.setup), i ? 'User Setup' : 'Demo setup')); st.patterns.forEach((d, i) => P.setWordAt(d, 0, i));
  const OFFSET = (n, i) => P.setupAt(M, n, i), sget = (n, i) => P.wordAt(st.setup, OFFSET(n, i)), bank = (r) => (r === 0 ? st.user : r === rom.id ? st.rom : []), basic = () => sget(139);
  const load = () => { st.edit = Uint8Array.from(bank(sget(138, basic()))[sget(130, basic())] ?? P.initPreset(M, '(not installed)')); }; load();
  const target = () => (st.sel[897] < 0 ? st.edit : st.user[st.sel[897]]);
  const index = (n) => (n >= 130 && n <= 138 ? st.sel[129] : (n >= 160 && n <= 194 ? st.sel[898] : undefined)), isPreset = (n) => n > 898 && n < 2000;
  const seqAt = (n) => (cs ? P.SEQ_NUMBERS.indexOf(n) : -1);
  const get = (n) => { if (n in st.sel) return st.sel[n]; if (seqAt(n) >= 0) return P.wordAt(st.seq, 2 * seqAt(n)); if (n >= 771 && n <= 787) { const d = st.patterns[st.sel[769]]; return n < 783 ? d[P.PATTERN_NAME + n - 771] : n === 783 ? P.wordAt(d, P.PATTERN_LOOP) : P.wordAt(d, P.PATTERN_DATA + 8 * st.sel[770] + 2 * (n - 784)); } if (isPreset(n)) return n < 915 ? target()[n - 899] : P.pv(target(), n, n > 1408 ? st.sel[898] : undefined); return OFFSET(n, index(n)) < 0 ? 0 : sget(n, index(n)); };
  const set = (n, v) => {
    if (n in st.sel) { st.sel[n] = v; return; }
    if (seqAt(n) >= 0) { P.setWordAt(st.seq, 2 * seqAt(n), v); return; }
    if (n >= 771 && n <= 787) { const d = st.patterns[st.sel[769]]; if (n < 783) d[P.PATTERN_NAME + n - 771] = v; else P.setWordAt(d, n === 783 ? P.PATTERN_LOOP : P.PATTERN_DATA + 8 * st.sel[770] + 2 * (n - 784), v); return; }
    if (isPreset(n)) {
      const d = target(), k = n > 1408 ? st.sel[898] : undefined; if (!d) return;
      if (n < 915) { d[n - 899] = n === 902 ? 58 : v; return; }
      const p = find.get(`${n},${k ?? ''}`); if (p?.rom === undefined && p && !p.options) writeParam(d, p, v); else P.setPv(d, n, v, k);
      p?.after?.(d, v);
      return;
    }
    const o = OFFSET(n, index(n)); if (o < 0 || n === 388) return;
    if (a2k && n === 130) P.setWordAt(st.setup, OFFSET(138, st.sel[129]), st.sel[138]);
    if (n === 138 && v !== sget(138, st.sel[129])) P.setWordAt(st.setup, OFFSET(130, st.sel[129]), 0);
    P.setWordAt(st.setup, o, v);
    if (n === 139 || ((n === 130 || n === 138) && st.sel[129] === basic())) load();
  };
  const named = (type, n, r) => { const R = r === rom.id ? rom : null; if (cs && (type === NAME.seq || type === NAME.song)) return (r ? R?.[type === NAME.seq ? 'patterns' : 'songs'] : st.seqs[type - NAME.seq])?.[n] ?? P.EMPTY; if (type === NAME.setup) return P.setupName(st.setup); if (type === NAME.preset) return bank(r)[n] ? latin(bank(r)[n].subarray(0, 16)) : '(not installed)'; if (type === NAME.pattern) return r && cs ? R?.arps[n] ?? '(not instld)' : st.patterns[n] ? P.patternName(st.patterns[n]) : '(not instld)'; return (type === NAME.riff ? R?.riffs : R?.instruments)?.[n] ?? ''; };
  return {
    state: st,
    handle(raw) {
      const m = Uint8Array.from(raw), id = st.id, tuned = (n) => { const x = tuningMessage(id, n, st.tunings); return x; };
      if (m[0] === 0xf0 && m[1] === 0x7e && (m[2] === id || m[2] === 0x7f)) {
        if (m[3] === 6 && m[4] === 1) return [Uint8Array.from([0xf0, 0x7e, id, 6, 2, 0x18, 4, 4, M.number, 0, ...(cs ? [0x32, 0x2e, 0x30, 0x30] : a2k ? [0x32, 0x2e, 0x30, 0x31] : [0x32, 0x2e, 0x32, 0x36]), 0xf7])];
        if (m[3] === 8 && m[4] === 0) return m[6 - 1] < P.TUNINGS ? [tuned(m[5])] : [];
        if (isTuning(m)) { tuningFrom([m], st.tunings); return []; }
        return null;
      }
      if (m[0] === 0xf0 && m[1] === 0x7f && m[3] === 8 && m[4] === 2) { for (let i = 0; i < m[6]; i++) { const [k, a, b] = m.subarray(7 + 4 * i, 10 + 4 * i); st.tunings.set([a, b & 0x7e, 0], m[5] * P.TUNING_SIZE + 3 * k); } return []; }
      if ((cs || kb) && (m[0] & 0xf0) === 0xb0) { if (m[1] === 0) st.select[0] = m[2]; if (m[1] === 32) st.select[1] = m[2]; return []; }
      if ((cs || kb) && (m[0] & 0xf0) === 0xc0 && (st.select[0] || st.select[1])) { const c = m[0] & 15; if (sget(137, c)) { P.setWordAt(st.setup, OFFSET(138, c), st.select[0]); P.setWordAt(st.setup, OFFSET(130, c), 128 * st.select[1] + m[1]); if (c === basic()) load(); } return []; }
      if ((m[0] & 0xf0) === 0xc0) { const c = m[0] & 15, o = 2 * m[1]; if (sget(137, c)) { P.setWordAt(st.setup, OFFSET(130, c), P.wordAt(st.map, o)); P.setWordAt(st.setup, OFFSET(138, c), P.wordAt(st.map, 256 + o)); if (c === basic()) load(); } return []; }
      if (!isP2k(m)) return null;
      if (m[3] !== id && m[3] !== 0x7f) return [];
      const a = (i) => n14(m[i], m[i + 1]);
      switch (m[5]) {
        case CMD.set: for (const [n, v] of pairsOf(m)) set(n, v); return [];
        case CMD.ask: { const l = []; for (let i = 7; i + 1 < m.length - 1; i += 2) l.push([a(i), get(a(i))]); return cs ? l.map((x) => setMessage(id, [x])) : [setMessage(id, l)]; }
        case CMD.askConfig: return [message(id, CMD.config, 2, ...w14(L.user), L.roms.length, 6, ...L.roms.flatMap((r) => [r.id, r.presets, r.instruments.length].flatMap(w14)))];
        case CMD.askName: { const s = named(m[6], a(7), a(9)), width = cs && m[6] === NAME.pattern ? 12 : 16; if (cs && !s) return [message(id, CMD.error, m[5], 0, m[6], 0)]; return [message(id, CMD.name, m[6], ...w14(a(7)), ...w14(a(9)), ...[...s.padEnd(width, s ? ' ' : '\0').slice(0, width)].map((c) => c.charCodeAt(0)))]; }
        case CMD.askPreset: { const n = a(7), d = n < 0 ? st.edit : bank(a(9))[n] ?? P.initPreset(M, '(not installed)'), l = presetMessages(id, n, d, M); l[0].set(w14(a(9)), 33); return l; }
        case CMD.preset: { if (isHeader(m)) st.parts = [m]; else if (st.parts) st.parts.push(m); const x = presetsOf(st.parts ?? [])[0]; if (x) { if (x.n < 0) st.edit = x.data; else if (x.n < 512) st.user[x.n] = x.data; st.parts = null; } return []; }
        case CMD.askMap: st.cut = a2k; return [message(id, CMD.map, ...st.map)];
        case CMD.map: st.map = body(m); return [];
        case CMD.askPattern: { const n = a(6), r = a(8), d = Uint8Array.from(st.patterns[r ? 0 : n] ?? P.initPattern()); P.setWordAt(d, 0, n); P.setWordAt(d, 276, r); if (r) P.setPatternName(d, (r === rom.id ? rom.arps[n] : null) ?? '(not instld)'); return [message(id, CMD.pattern, ...d)]; }
        case CMD.pattern: { const d = body(m); if (P.wordAt(d, 0) < 100) st.patterns[P.wordAt(d, 0)] = d; return []; }
        case CMD.askGroup: if (kb) return st.noGroups ? [] : [message(id, CMD.group, ...kbGroups((n, k) => (n === 388 ? id : sget(n, k))))]; if (!cs) return []; P.setWordAt(st.setup, OFFSET(388), id); return [message(id, CMD.group, ...P.csSetup(st.setup))];
        case CMD.group: { const d = body(m); if (cs && P.isCsSetup(d)) { st.setup = P.csSetup(d); load(); } return []; }
        case CMD.copyPattern: case CMD.copySong: { if (!cs) return []; const type = m[5] === CMD.copyPattern ? NAME.seq : NAME.song, list = st.seqs[type - NAME.seq]; if (a(8) >= 0 && a(8) < list.length) list[a(8)] = a(6) < 0 ? P.EMPTY : named(type, a(6), a(10)); return []; }
        case CMD.askLcd: { if (cs || kb) return []; const c = basic(), name = P.presetName(st.edit), v = String(sget(131, c)).padStart(3, '0'); const s = `C${P.channelName(M, c)} ${M.arp ? `V${v} P00 A:P` : `Vol${v} Pan00`}`.padEnd(19) + (sget(138, c) ? 'DEMO' : 'User'); return [message(id, CMD.lcd, 1, 2, 24, 8, 0, ...[...(s.padEnd(24) + `000 ${name}`.padEnd(24))].map((x) => x.charCodeAt(0)))]; }
        case CMD.askSetup: if (kb && st.noGroups) return [message(id, CMD.setup, ...[0, 0, 0, 0, 0, 16, 9].flatMap(w14), ...new Array(16).fill(32), ...Array.from({ length: 144 }, (_, i) => w14(sget(130 + (i % 9), Math.floor(i / 9)))).flat())]; if (cs || kb) return []; P.setWordAt(st.setup, OFFSET(388), id); return [message(id, CMD.setup, ...(st.cut ? st.setup.subarray(0, P.MAP_SIZE) : st.setup))];
        case CMD.setup: { const d = a2k ? P.a2kSetup(body(m)) : body(m); if (d.length === st.setup.length) { st.setup = d; load(); } return []; }
        case CMD.copySetup: { const from = a(6), to = a(8), d = Uint8Array.from(from < 0 ? st.setup : st.setups[from]); if (to < 0) { st.setup = d; if (OFFSET(279) >= 0) P.setWordAt(d, OFFSET(279), from); load(); } else if (to < P.userSetups(M)) st.setups[to] = d; return []; }
        default: return [];
      }
    },
  };
}
const OFF = P.OFF;
/** The demo keyboard's setup dump: some of its groups, as the text describes them. */
function kbGroups(get) {
  const GROUPS = [[142, 16, 1], [257, 4, 1], [391, 19, 1], [513, 16, 1], [641, 21, 1], [139, 3, 1], [130, 9, 16]];
  return [0, 1, 0, 0, 0, 0, 0, ...w14(GROUPS.length), ...GROUPS.flatMap(([n, count, each]) => [n, count, 0, each].flatMap(w14)), ...GROUPS.flatMap(([n, count, each]) => Array.from({ length: each * count }, (_, i) => get(n + (i % count), each > 1 ? Math.floor(i / count) : undefined)).flatMap(w14)), 127];
}

// ------------------------------------------------------------------ the definition of one model
const WHAT = { 1: 'parameters', 2: 'request: parameters', 3: 'parameter range', 4: 'request: parameter range', 9: 'sound ROMs', 10: 'request: sound ROMs', 11: 'name', 12: 'request: name', 16: 'preset', 17: 'request: preset', 22: 'program map', 23: 'request: program map', 24: 'arpeggiator pattern', 25: 'request: arpeggiator pattern', 26: 'display', 27: 'request: display', 28: 'setup', 29: 'request: setup', 44: 'copy: multisetup', 45: 'copy: pattern', 46: 'copy: song', 96: 'setup', 97: 'request: setup', 112: 'error' };

/**
 * M: { id, name, number (the unit's model number), numbers (all it answers with), channels (32 or 16), digital, arp (true: the arpeggiator
 * and beats pages; false: not on this model, shown only if the unit's display has them), rom (ID of its own sound ROM), doc }.
 */
/** The numbers of the models with an OS here. */
const OTHERS = new Set([...Array.from({ length: 15 }, (_, i) => i + 2), 21, 22, 24]);
export function p2kDevice(M) {
  M.layout = demoLayout(M.rom, M.cs); M.numbers ??= [M.number];
  let known = M.layout; // what the unit connected last holds: a complete dump's steps have no other way to know
  M.known = () => known; const KB = !!M.kb;
  const dev = (ctx) => (ctx?.deviceId ?? 0x7f) & 127, lay = (ctx) => P.layoutOf(M, ctx);
  const params = P.presetParams(M), setup = P.setupParams(M), map = P.mapParams(M), tuning = P.tuningParams(), pattern = P.patternParams();
  const TR = p2kTranslator(M, params), groups = (list) => [...new Set(list.filter((p) => !p.hidden).map((p) => p.group))];
  const A2K_CUT = P.MAP_SIZE + 7, isSetup = (m) => (KB ? isP2k(m, CMD.group) && !!P.readGroups(body(m)) : M.a2k ? isP2k(m, CMD.setup) && [P.setupSize(M) + 7, A2K_CUT].includes(m.length) && P.isA2kSetup(body(m)) : m?.length === P.setupSize(M) + 7 && (M.cs ? isP2k(m, CMD.group) && P.isCsSetup(body(m)) : isP2k(m, CMD.setup))),
    setupBody = (m) => (M.cs ? P.csSetup(body(m)) : M.a2k ? P.a2kSetup(body(m)) : body(m)), askSetup = (ctx) => (M.cs || KB ? message(dev(ctx), CMD.askGroup, 0, 1, 0, 0, 0, 0, 0) : message(dev(ctx), CMD.askSetup)), presetsIn = (msgs) => presetsOf(msgs, M),
    isMap = (m) => isP2k(m, CMD.map) && m.length === P.MAP_SIZE + 7, isPattern = (m) => isP2k(m, CMD.pattern) && m.length === P.PATTERN_SIZE + 7;

  // -------------------------------------------------------------- reading
  const ask = async (api, bytes, match, timeout = 3000) => { const r = await api.g.client.request(bytes, { match: (_m, raw) => match(raw), timeout }); return Uint8Array.from(r.raw ?? r); };
  const get = async (api, n) => pairsOf(await ask(api, message(dev(api.ctx), CMD.ask, 1, ...w14(n)), (raw) => isP2k(raw, CMD.set) && pairsOf(raw)[0]?.[0] === n, 1500))[0][1];
  const delaySet = (ctx, v) => setMessage(dev(ctx), [[405, v]]);
  const askPreset = (ctx, n, rom = 0) => message(dev(ctx), CMD.askPreset, 4, ...w14(n), ...w14(rom));
  /** A preset, with the unit's pause between its parts taken out for the read and put back. */
  async function readPreset(api, n, rom = 0) {
    const c = api.g.client, back = lay(api.ctx).delay ?? BASIC_DELAY;
    if (back) await c.send(delaySet(api.ctx, 0));
    try {
      const r = await c.request(askPreset(api.ctx, n, rom), { collect: (_m, raw) => isPresetPart(raw), complete: (l) => l.length > PACKETS, timeout: 4000 }), got = presetsIn(r.messages.map((m) => Uint8Array.from(m.raw ?? m)));
      const x = got.find((p) => p.n === n && p.rom === rom);
      if (!x) throw new Error('The preset came incomplete.');
      return x.data;
    } finally { if (back) await c.send(delaySet(api.ctx, back)); }
  }
  /** The ROM IDs of the channels in the old setup dump 1C, placed by its own head (counts of values, channels, values per channel); null if they are not there. */
  function channelRoms(m) {
    if (!isP2k(m, CMD.setup)) return null;
    const x = body(m); if (x.length < 48) return null;
    const c = Array.from({ length: 7 }, (_, i) => n14(x[2 * i], x[2 * i + 1])), at = 30 + 2 * (c[0] + c[1] + c[2] + c[3] + c[4]), [count, each] = c.slice(5);
    if (c.some((v) => v < 0) || count < 1 || each < 9 || x.length < at + 2 * count * each) return null;
    return Array.from({ length: Math.min(16, count) }, (_, k) => P.wordAt(x, at + 2 * (k * each + 8)));
  }
  const askRoms = (ctx) => message(dev(ctx), CMD.askSetup);
  const askOne = (ctx, n) => message(dev(ctx), CMD.ask, 1, ...w14(n));
  /** A keyboard's numbers in steps of a few questions: { select, index, nums }, without what the dump has and what the unit does not know. */
  function kbSteps(l) {
    const skip = new Set([...(l.groups ? l.inDump ?? [] : []), ...(l.absent ?? []), 388, ...(l.oldDump ? [138] : [])]), by = new Map(), one = [], out = [];
    for (const [n, k] of P.KB_NUMBERS) { if (skip.has(n)) continue; if (k === undefined) one.push(n); else { const id = `${P.kbSelect(n)}:${k}`; if (!by.has(id)) by.set(id, { select: P.kbSelect(n), index: k, nums: [] }); by.get(id).nums.push(n); } }
    for (let i = 0; i < one.length; i += 12) out.push({ nums: one.slice(i, i + 12) });
    return [...out, ...[...by.values()].sort((a, b) => a.select - b.select || a.index - b.index)];
  }
  const kbAsk = (ctx, s) => (s.select ? [setMessage(dev(ctx), [[s.select, s.index]]), ...[s.select, ...s.nums].map((n) => askOne(ctx, n))] : s.nums.map((n) => askOne(ctx, n)));
  /** The setup in what a keyboard sent: a dump 60, and answers in their order (the channel or trigger number comes before its values). */
  function kbTake(msgs, d) {
    const sel = {}; let n = 0;
    for (const m of msgs) {
      const roms = channelRoms(m); if (roms) { roms.forEach((v, k) => P.setWordAt(d, P.setupAt(M, 138, k), v)); continue; }
      if (isP2k(m, CMD.group)) { for (const [num, k, v] of P.readGroups(body(m)) ?? []) { const o = P.setupAt(M, num, num >= 130 && num < 139 || (num >= 160 && num < 195) ? k : undefined); if (o >= 0) { P.setWordAt(d, o, v); n++; } } }
      else if (isP2k(m, CMD.set)) for (const [num, v] of pairsOf(m)) { if (num === 129 || num === 898) { sel[num] = v; continue; } const many = (num >= 130 && num < 139) || (num >= 160 && num < 195), o = P.setupAt(M, num, many ? sel[P.kbSelect(num)] ?? 0 : undefined); if (o >= 0) { P.setWordAt(d, o, v); n++; } }
    }
    return n;
  }
  /** A keyboard's settings: its dump if it has one, then every number that is not in it, one step at a time. */
  async function kbReadSetup(api) {
    const l = lay(api.ctx), d = P.initSetup(M), was = P.sv(M, setupOf(api.ctx) ?? d, 388);
    if (l.groups) kbTake([await ask(api, askSetup(api.ctx), isSetup)], d);
    for (const s of kbSteps(l)) {
      if (s.select) await api.g.client.send(setMessage(dev(api.ctx), [[s.select, s.index]]));
      const got = await Promise.all(s.nums.map((n) => get(api, n))); s.nums.forEach((n, i) => P.setWordAt(d, P.setupAt(M, n, s.index), got[i]));
    }
    if (l.oldDump) kbTake([await ask(api, askRoms(api.ctx), channelRoms)], d);
    if (!l.groups) P.setWordAt(d, P.setupAt(M, 388), dev(api.ctx) < 0x7f ? dev(api.ctx) : was);
    return d;
  }
  /** What the text leaves open about a keyboard: the parts of its preset dump, whether it has the setup dump, which numbers it answers. */
  async function kbLearn(api, l) {
    const r = await api.g.client.request(askPreset(api.ctx, OFF), { collect: (_m, raw) => isPresetPart(raw), complete: (x) => x.length > PACKETS, timeout: 6000 }), head = r.messages.map((m) => Uint8Array.from(m.raw ?? m)).find(isHeader);
    if (head) l.wire = n14(head[9], head[10]);
    try { const g = P.readGroups(body(await ask(api, askSetup(api.ctx), isSetup, 2000))); l.groups = true; l.inDump = [...new Set(g.map(([n]) => n))].filter((n) => P.KB_NUMBERS.some(([x]) => x === n)); } catch (err) { if (err?.cancelled) throw err; l.groups = false; }
    if (l.groups) try { const m = await ask(api, message(dev(api.ctx), 4, ...w14(289)), (raw) => isP2k(raw, 3) && n14(raw[6], raw[7]) === 289, 1500); l.triggers = Math.min(9, n14(m[10], m[11])); } catch (err) { if (err?.cancelled) throw err; }
    l.oldDump = false; if (!l.groups) try { await ask(api, askRoms(api.ctx), channelRoms, 2000); l.oldDump = true; } catch (err) { if (err?.cancelled) throw err; }
    l.absent = []; const nums = kbSteps(l).filter((s) => !s.index).flatMap((s) => s.nums);
    for (let i = 0; i < nums.length; i += 8) await Promise.all(nums.slice(i, i + 8).map(async (n) => { try { await get(api, n); } catch (err) { if (err?.cancelled) throw err; l.absent.push(n); } }));
  }
  const readSetup = async (api) => (KB ? kbReadSetup(api) : setupBody(await ask(api, askSetup(api.ctx), isSetup)));
  /** Names of one kind, sixteen questions at a time; ends at the last one the ROM has. */
  async function readNames(api, type, rom, from, count, onName = () => {}) {
    const out = [];
    for (let n = from; n < from + count; n += 16) {
      const k = Math.min(16, from + count - n), got = new Array(k).fill(undefined), one = (i) => ask(api, message(dev(api.ctx), CMD.askName, type, ...w14(n + i), ...w14(rom)), (raw) => isName(raw, type, n + i, rom) || isNoName(raw, type), 2000);
      const l = await Promise.all(Array.from({ length: k }, (_, i) => one(i).catch(() => one(i))));
      for (let i = 0; i < k; i++) { got[i] = nameOf(l[i]); if (got[i] === null || (rom && type >= NAME.seq && got[i] === P.EMPTY)) return out; out.push(got[i]); onName(n + i, got[i]); }
    }
    return out;
  }
  /** The names of a ROM's arpeggiator patterns. Only a Command Station gives them by 0C: the others answer with the user patterns' names
   * whatever the ROM ID, and tell a ROM's only with the patterns. */
  async function patternNames(api, rom, onName = () => {}) {
    if (M.cs) return readNames(api, NAME.pattern, rom, 0, 1024, onName); // (a keyboard: with the patterns, which is right for both kinds)
    const out = [];
    for (let n = 0; n < 1000; n += 8) {
      const one = (i) => ask(api, message(dev(api.ctx), CMD.askPattern, ...w14(n + i), ...w14(rom)), (raw) => isPattern(raw) && n14(raw[6], raw[7]) === n + i && n14(raw[282], raw[283]) === rom, 2000);
      for (const m of await Promise.all(Array.from({ length: 8 }, (_, i) => one(i).catch(() => one(i))))) { const name = P.patternName(body(m)); if (/^\(not inst/.test(name)) return out; onName(out.length, name); out.push(name); }
    }
    return out;
  }
  const nameBank = async (api, b, onName) => { const { rom, from } = P.bankParts(b); await readNames(api, NAME.preset, rom, from, P.countOf(lay(api.ctx), b), (n, name) => onName(n - from, name)); };
  /** The ROM whose name the Audity 2000's display shows: only if it shows the preset the channel really has. */
  async function romShown(api, s, text) {
    const d = await readSetup(api), rom = P.sv(M, d, 138, s.channel), n = P.sv(M, d, 130, s.channel), [name] = await readNames(api, NAME.preset, rom, n, 1);
    return name && text.slice(24).includes(name) ? [rom, s.rom] : undefined;
  }
  /** What the unit holds: its sound ROMs with the names of everything in them (kept, and read again only when the ROMs change). */
  async function learn(api) {
    const g = api.g, conf = readConfig(await ask(api, message(dev(api.ctx), CMD.askConfig), (raw) => isP2k(raw, CMD.config))), old = lay(api.ctx);
    const kept = (r) => (old.demo ? null : old.roms.find((x) => x.id === r.id && x.presets === r.presets && x.instruments.length === r.instruments));
    let l = { romArps: true, user: conf.user, arp: old.demo ? undefined : old.arp, delay: BASIC_DELAY, roms: [] }; const fresh = []; // (romArps: kept lists without it have the user patterns' names in the ROMs' place)
    try { l.delay = await get(api, 405) || 0; } catch (err) { if (err?.cancelled) throw err; /* its usual pause */ }
    if (KB) await kbLearn(api, l); else if (!M.cs) try {
      const text = lcdText(await ask(api, message(dev(api.ctx), CMD.askLcd, 1), (raw) => isP2k(raw, CMD.lcd), 1500)), s = readScreen(text);
      if (s) { l.arp = s.arp; if (s.rom && !/^(User|\?+)$/.test(s.rom)) { // (????: a ROM the unit has not)
          if (M.a2k) l.screenRom = await romShown(api, s, text); else { await g.client.send(setMessage(dev(api.ctx), [[129, s.channel]])); l.screenRom = [await get(api, 138), s.rom]; } } }
    } catch (err) { if (err?.cancelled) throw err; /* another page is shown, or nothing came */ }
    for (const r of conf.roms) {
      const was = kept(r), named = l.screenRom?.[0] === r.id ? l.screenRom[1] : was?.name ?? old.roms.find((x) => x.id === r.id)?.name;
      if (!was) fresh.push(r.id);
      l.roms.push({ id: r.id, presets: r.presets, ...(named ? { name: named } : {}), instruments: was?.instruments ?? await readNames(api, NAME.instrument, r.id, 0, r.instruments), arps: (M.cs || old.romArps ? was?.arps : null) ?? await patternNames(api, r.id), riffs: M.a2k ? [] : was?.riffs ?? await readNames(api, NAME.riff, r.id, 0, 1024),
        ...(M.cs ? { patterns: was?.patterns ?? await readNames(api, NAME.seq, r.id, 0, 2048), songs: was?.songs ?? await readNames(api, NAME.song, r.id, 0, 2048) } : {}) });
    }
    delete l.screenRom; known = l; g.host?.device?.update?.({ p2k: l });
    for (const [b] of P.banksOf(l)) { const { rom } = P.bankParts(b); if (!rom || fresh.includes(rom)) await nameBank(api, b, (i, name) => g.setSlotName?.('preset', b, i, name)); }
    if (P.hasArp(M, api.ctx)) await readNames(api, NAME.pattern, 0, 0, 100, (n, name) => g.setSlotName?.('pattern', 0, n, name));
    g.emit?.('names', 'preset');
  }

  // -------------------------------------------------------------- sending
  const loaded = (ctx, key) => !!ctx?.loaded?.has?.(key), setupOf = (ctx) => (loaded(ctx, 'setup') ? ctx.data?.setup : null);
  const basic = (ctx) => { const d = setupOf(ctx); return d ? P.sv(M, d, 139) : ctx?.channel ?? 0; };
  const pairs = (p, v, d) => (p.rom === undefined ? [[p.num, v]] : v < 0 ? [[p.num, OFF]] : [[p.rom, P.refRom(v)], [p.num, P.refNum(v)]]); // (a new ROM ID puts the number to 0, so it goes first)
  // (898 also chooses beats triggers, up to 23: past 3 the unit takes no edit of a preset at all, not even of its common part)
  const editTo = (ctx, p, l) => setMessage(dev(ctx), [[897, OFF], [898, p?.layer ?? 0], ...l]);
  /** Play: chooses a preset on the basic channel. A Command Station takes the ROM from bank select, on its first MIDI input (channels 1-16)
   * with program changes on; bank 0, 0 would go through the program map, so a user preset is reached through 128. For 01B-16B: the setup. */
  const choose = (ctx, b, i) => {
    const { rom, from } = P.bankParts(b), n = from + i, c = basic(ctx); if (KB) return kbChoose(ctx, c, rom, n, true); if (!M.cs) return setMessage(dev(ctx), [[129, c], [138, rom], [130, n], ...(M.a2k ? [[139, c ? 0 : 1], [139, c]] : [])]); // (Audity 2000: the display then shows it)
    if (c > 15) { const d = Uint8Array.from(setupOf(ctx)); P.setWordAt(d, P.setupAt(M, 138, c), rom); P.setWordAt(d, P.setupAt(M, 130, c), n); return [setupMessage(ctx, d)]; }
    const bank = (msb, lsb, pc) => [Uint8Array.of(0xb0 | c, 0, msb), Uint8Array.of(0xb0 | c, 32, lsb), Uint8Array.of(0xc0 | c, pc)];
    return [setMessage(dev(ctx), [[129, c], [135, 1], [137, 1]]), ...(rom ? bank(rom, n >> 7, n & 127) : [...bank(0, 1, 0), setMessage(dev(ctx), [[129, c], [130, n]])])];
  };
  /** A keyboard: a preset on a channel, as its kind takes it (see the head of this file). The bank goes back to 0, for the program map. */
  function kbChoose(ctx, c, rom, n, on = false) {
    const d = setupOf(ctx), takes = !d || !!P.sv(M, d, 137, c), cc = (k, v) => Uint8Array.of(0xb0 | c, k, v), one = !rom && n < 128;
    if (!lay(ctx).groups) return [setMessage(dev(ctx), [[129, c], [138, rom], [130, n]])];
    return [setMessage(dev(ctx), [[129, c], ...(on ? [[135, 1]] : []), [137, 1]]), cc(0, rom), cc(32, one ? 1 : n >> 7), Uint8Array.of(0xc0 | c, one ? 0 : n & 127), setMessage(dev(ctx), [[129, c], [130, n], ...(takes ? [] : [[137, 0]])]), cc(0, 0), cc(32, 0)];
  }
  /** A keyboard's whole setup by numbers (files: without the bank selects), but not the device ID and the number of the multisetup. */
  function kbSetup(ctx, d, file = false) {
    const absent = new Set([...(lay(ctx).absent ?? []), 388, 279]), out = [], put = (l) => { for (let i = 0; i < l.length; i += 12) out.push(setMessage(dev(ctx), l.slice(i, i + 12))); };
    put(P.KB_NUMBERS.filter(([n, k]) => k === undefined && !absent.has(n)).map(([n]) => [n, P.sv(M, d, n)]));
    const by = new Map(); for (const [n, k] of P.KB_NUMBERS) if (k !== undefined && !absent.has(n)) { const id = `${P.kbSelect(n)}:${k}`; if (!by.has(id)) by.set(id, [[P.kbSelect(n), k]]); by.get(id).push([n, P.sv(M, d, n, k)]); }
    for (const l of by.values()) {
      const [[sel, k]] = l, rom = l.find(([n]) => n === 138 || n === 191), bank = sel === 129 && !file && !!lay(ctx).groups; // (a new ROM ID puts the number to 0, so it goes first)
      out.push(setMessage(dev(ctx), [l[0], ...(rom && !bank ? [rom] : []), ...l.slice(1).filter((x) => x !== rom)]));
      if (bank) { const rom0 = P.sv(M, d, 138, k), n = P.sv(M, d, 130, k); out.push(...kbChoose({ ...ctx, data: { setup: d }, loaded: new Set(['setup']) }, k, rom0, n)); }
    }
    return out;
  }
  /** The setup as the unit takes it, with the device ID this editor talks to (the message would change it). */
  const setupMessage = (ctx, d) => { if (KB) return kbSetup(ctx, d); const x = Uint8Array.from(d.subarray(0, P.setupSize(M))), had = setupOf(ctx); P.setWordAt(x, P.setupAt(M, 388), dev(ctx) < 0x7f ? dev(ctx) : had ? P.sv(M, had, 388) : P.sv(M, x, 388)); return message(dev(ctx), M.cs ? CMD.group : CMD.setup, ...x); };
  const putBack = async (api, d) => { if (KB) { for (const m of kbSetup(api.ctx, d)) await api.g.client.send(m); return; } await api.g.client.send(message(dev(api.ctx), M.cs ? CMD.group : CMD.setup, ...d)); };
  const copySetup = (ctx, from, to) => message(dev(ctx), CMD.copySetup, ...w14(from), ...w14(to));
  const patternMessage = (ctx, n, d) => { const x = Uint8Array.from(d); P.setWordAt(x, 0, n); P.setWordAt(x, 276, 0); return message(dev(ctx), CMD.pattern, ...x); };
  const oneNote = (ctx, d, t, n) => Uint8Array.from([0xf0, 0x7f, dev(ctx), 8, 2, t, 1, n, ...d.subarray(t * P.TUNING_SIZE + 3 * n, t * P.TUNING_SIZE + 3 * n + 3), 0xf7]);

  // -------------------------------------------------------------- pages
  const two = (n) => String(n).padStart(2, '0'), key = (layer, n) => (layer === undefined ? `p${n}` : `l${layer + 1}.${n}`);
  const cordRows = (n, base, layer) => Array.from({ length: n }, (_, i) => ({ label: two(i + 1), keys: [0, 1, 2].map((k) => key(layer, base + 3 * i + k)), cols: ['Source', 'Destination', 'Amount'] }));
  const fades = (layer) => [['Key', 1413], ['Velocity', 1417], ['Realtime', 1421]].map(([label, b]) => ({ label, keys: [0, 1, 2, 3].map((i) => key(layer, b + i)), cols: ['Low', 'Low fade', 'High', 'High fade'] }));
  const envelope = (base) => (ps) => { const k = ps[0]?.layer; return k === undefined || ps.length < 12 ? false : { times: P.PLAYED.map((i) => key(k, base + 2 * i)), levels: P.PLAYED.map((i) => key(k, base + 1 + 2 * i)), start: 0, sustain: 3, bipolar: base !== 1794 }; };
  const LAYERS = Array.from({ length: P.LAYERS }, (_, k) => k);
  /** The layer whose tab is open is not known to an action: a small form asks. */
  const layerForm = (api, title) => { const options = LAYERS.map((k) => ({ value: String(k), label: `Layer ${k + 1}` })); return api.form(title, [{ key: 'from', label: 'Layer', type: 'select', value: '0', options }, { key: 'to', label: title.startsWith('Swap') ? 'With' : 'Over', type: 'select', value: '1', options }], title.split(' ')[0]); };
  const SETUPS = P.userSetups(M), presetBanks = (ctx) => P.banksOf(lay(ctx));
  const NO_ARPS = 'This unit\'s menus have no arpeggiator: its patterns are not played.';

  const objects = [
    {
      key: 'preset', page: 'Preset', icon: '◆', label: 'Preset', size: P.presetSize(M), init: () => P.initPreset(M), autoLoad: true, fetch: (api) => readPreset(api, OFF),
      params, cols: 4, sections: P.SECTIONS, namesFrom: ['preset', 'pattern'],
      layout: groups(params).map((group) => {
        const c = /^PatchCords (\d)/.exec(group);
        return c ? { group, wide: true, rows: cordRows(P.CORDS, 1921, Number(c[1]) - 1) } : /^Crossfade/.test(group) ? { group, wide: true, rows: fades(Number(group.at(-1)) - 1) } : group === 'Preset cords' ? { group, wide: true, rows: cordRows(P.PRESET_CORDS, 931) } : { group };
      }),
      groupInfo: { ...Object.fromEntries(P.ENVELOPES.map(([, base, g]) => [g, { envelope: envelope(base) }])), ...Object.fromEntries(LAYERS.map((k) => [`Crossfade ranges ${k + 1}`, { note: 'Low and high ends, each with the width of its fade. Realtime: the RTXfade cord moves it.' }])) },
      sendParam: (p, v, d, ctx) => editTo(ctx, p, pairs(p, v, d)),
      name: P.presetName, setName: P.setPresetName,
      // (the unit keeps a colon as the fourth character, whatever is sent)
      nameField: [['Name', 4, 12, 'Up to 12 characters'], ['Category', 0, 3, 'Three characters shown before the name, such as key, bas, syn or kit']].map(([label, from, length, help]) => ({
        label, length, help, chars: charRange(32, 126), get: (d) => latin(d.subarray(from, from + length)).trimEnd(), set: (d, name) => { for (let i = 0; i < length; i++) d[from + i] = name.charCodeAt(i) || 32; d[3] = 58; return d; },
        send: (d, ctx) => editTo(ctx, null, Array.from({ length }, (_, i) => [899 + from + i, d[from + i]])),
      })),
      warning: (ctx) => { const d = setupOf(ctx), c = d ? P.sv(M, d, 139) : null; return d && P.sv(M, d, 385) && (c & 15) !== ctx.channel ? `The unit edits the preset of its channel ${P.channelName(M, c)}, the editor plays channel ${ctx.channel + 1}. Set Basic channel on the Setup page.` : null; },
      note: 'The preset of the channel the display shows. Changes are heard at once and lost when another preset is selected: use Store.',
      sendAll: { label: 'Send to edit buffer', ...(KB ? { memory: false } : {}), title: 'Send the whole preset (heard at once, not stored)', build: (d, ctx) => presetMessages(dev(ctx), OFF, d, M) },
      toSyx: (d, ctx) => presetMessages(dev(ctx), 0, d, M), fromSyx: (msgs) => presetsIn(msgs)[0]?.data ?? null,
      actions: [
        { label: 'Init', title: 'One layer with the unit\'s own default values', run: (api) => api.setData(P.initPreset(M)) },
        ...[['Copy layer', false], ['Swap layers', true]].map(([label, swap]) => ({
          label, title: swap ? 'Two layers change places' : 'One layer over another',
          run: async (api) => {
            const x = await layerForm(api, label); if (!x || Number(x.from) === Number(x.to)) return;
            const d = Uint8Array.from(api.data), [a, n] = P.layerRange(Number(x.from)), [b] = P.layerRange(Number(x.to)), A = d.slice(a, a + n), B = d.slice(b, b + n);
            d.set(A, b); if (swap) d.set(B, a); api.setData(d);
          },
        })),
      ],
      slots: {
        label: 'Presets', banks: presetBanks, count: (b, ctx) => P.countOf(lay(ctx), b) || 128, slotLabel: (b, i) => P.presetLabel(P.bankParts(b).from + i), name: P.presetName,
        fetch: (api, b, i) => { const { rom, from } = P.bankParts(b); return readPreset(api, from + i, rom); },
        scanBank: nameBank, namesOnOpen: false,
        recall: (b, i, ctx) => choose(ctx, b, i),
        writable: (b) => P.bankParts(b).rom === 0,
        store: (b, i, ctx, d) => [...presetMessages(dev(ctx), P.bankParts(b).from + i, d, M), choose(ctx, b, i)].flat(),
        stored: async (api, b, i, d) => { const back = await readPreset(api, P.bankParts(b).from + i); return back.every((x, k) => x === d[k]); },
        note: 'Numbered as on the unit, 128 to a bank. Play selects the preset on the basic channel.',
      },
      generator: { exclude: ['Link 1', 'Link 2'], parts: [{ key: 'common', label: 'Preset, effects, arpeggiator', sections: ['common', 'fx', 'arp'] }, ...LAYERS.map((k) => ({ key: `l${k + 1}`, label: `Layer ${k + 1}`, sections: [`l${k + 1}`, `c${k + 1}`] }))] },
      toCommon: TR.toCommon, fromCommon: TR.fromCommon,
    },
    {
      key: 'setup', page: 'Setup', icon: '⚙', label: 'Setup', size: P.setupSize(M), init: () => P.initSetup(M), autoLoad: true, fetch: readSetup, mainlib: false, generator: false,
      params: setup, cols: 4, namesFrom: ['preset', 'pattern', ...(M.cs ? ['seq'] : [])], sections: P.setupSections(M), layout: groups(setup).map((group) => ({ group })),
      groupInfo: M.a2k ? {} : { 'Beats mode': { note: 'Which triggers and channels play the beats, for presets or the master whose Beats are on.' } },
      // (Command Station: a channel's preset from another ROM can only go with the whole setup)
      sendParam: (p, v, d, ctx, from) => (KB && p.num === 130 ? kbChoose(ctx, p.index, P.refRom(v), P.refNum(v)) : M.cs && p.num === 130 && !(from && P.sv(M, from, 138, p.index) === P.refRom(v)) ? setupMessage(ctx, d) : setMessage(dev(ctx), [...(p.index === undefined ? [] : [[p.num < 139 ? 129 : 898, p.index]]), ...(M.cs && p.num === 130 ? [[130, P.refNum(v)]] : pairs(p, v, d))])),
      name: P.setupName, setName: P.setSetupName, nameField: { length: 16, get: P.setupName, set: P.setSetupName, chars: charRange(32, 126), help: 'Up to 16 characters. Kept with the multisetup.', send: (d, ctx) => setMessage(dev(ctx), P.setupChars(d).map((at, i) => [142 + i, d[at]])) },
      sendAll: { label: 'Send', title: 'Send all settings and channels; the unit keeps them at once', build: (d, ctx) => setupMessage(ctx, d) },
      toSyx: (d, ctx) => (KB ? kbSetup(ctx, d, true) : setupMessage(ctx, d)), fromSyx: (msgs) => { if (KB) return kbSetupIn(msgs); const m = msgs.find(isSetup); return m ? setupBody(m) : null; },
      note: 'Master, MIDI and channel settings. The unit keeps each change at once; Store puts all of them into a multisetup.',
      slots: {
        label: 'Multisetups', banks: [[0, `User 00-${SETUPS - 1}`], [1, `Factory ${SETUPS}`]], count: (b) => (b ? 1 : SETUPS), slotLabel: (b, i) => two(b * SETUPS + i), name: P.setupName,
        // a multisetup is read by recalling it: the settings of now are put back after it
        fetch: async (api, b, i) => { const now = await readSetup(api); try { await api.g.client.send(copySetup(api.ctx, b * SETUPS + i, OFF)); return await readSetup(api); } finally { await putBack(api, now); } },
        scanBank: async (api, b, onName) => {
          const now = await readSetup(api);
          try { for (let i = 0; i < (b ? 1 : SETUPS); i++) { await api.g.client.send(copySetup(api.ctx, b * SETUPS + i, OFF)); onName(i, nameOf(await ask(api, message(dev(api.ctx), CMD.askName, NAME.setup, 0, 0, 0, 0), (raw) => isP2k(raw, CMD.name) && raw[6] === NAME.setup)) ?? ''); } } finally { await putBack(api, now); }
        },
        scanNote: () => 'The unit has to recall each multisetup to tell its name. The settings it has now are put back after that. Stop playing first.', namesOnOpen: false,
        recall: (b, i, ctx) => copySetup(ctx, b * SETUPS + i, OFF), writable: (b) => b === 0,
        store: (b, i, ctx, d) => [setupMessage(ctx, d), copySetup(ctx, OFF, i)].flat(),
        note: 'Play recalls the multisetup, which replaces the settings of now. Then use Get from device.',
      },
      multi: {
        page: 'MIDI channels', label: 'Channels', count: M.channels, section: (i) => `ch${i}`, partLabel: (i) => `Channel ${P.channelName(M, i)}`,
        get columns() { return [{ label: 'MIDI', params: ['MIDI'], role: 'on' }, { label: 'Preset', params: ['Preset'], role: 'patch' }, { label: 'Volume', params: ['Volume'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Mix output', params: ['Mix output'] }, ...(known.arp ?? M.arp ? [{ label: 'Arp', params: ['Arp'] }] : []), { label: 'Program change', params: ['Program change'] }]; },
        mode: { param: 'Mode', value: 2, note: 'The channels play their own presets only in multi mode.', button: 'Set MIDI mode to multi' },
      },
    },
    {
      key: 'map', page: 'Program map', icon: '⇄', label: 'Program map', size: P.MAP_SIZE, init: P.initMap, params: map.map((p) => ({ ...p, sendKey: 'all' })), cols: 4, mainlib: false, generator: false, namesFrom: ['preset'],
      sections: P.QUARTERS, layout: groups(map).map((group) => ({ group })),
      request: (ctx) => message(dev(ctx), CMD.askMap), match: isMap, decode: body,
      sendParam: (p, v, d, ctx) => (loaded(ctx, 'map') ? message(dev(ctx), CMD.map, ...d) : []),
      warning: (ctx) => (loaded(ctx, 'map') ? null : 'Get from device first: a change sends the whole map.'),
      toSyx: (d, ctx) => message(dev(ctx), CMD.map, ...d), fromSyx: (msgs) => { const m = msgs.find(isMap); return m ? body(m) : null; },
      sendAll: { label: 'Send', title: 'Send the whole map; the unit keeps it at once', build: (d, ctx) => message(dev(ctx), CMD.map, ...d) },
      note: 'Which preset each MIDI program number selects while the bank (controller 32) is 0. The unit keeps each change at once.',
      actions: [{ label: 'One to one', title: 'Program 0 selects user preset 0, and so on', run: (api) => api.setData(P.initMap()) }],
    },
    {
      key: 'tuning', page: 'User tunings', icon: '♯', label: 'User tunings', size: P.TUNINGS * P.TUNING_SIZE, init: P.initTunings, params: tuning, mainlib: false, generator: false,
      fetch: async (api) => { const d = P.initTunings(); for (let t = 0; t < P.TUNINGS; t++) tuningFrom([await ask(api, Uint8Array.from([0xf0, 0x7e, dev(api.ctx), 8, 0, t, 0xf7]), (raw) => isTuning(raw, t))], d); return d; },
      sendParam: (p, v, d, ctx) => oneNote(ctx, d, p.t, p.n),
      sendAll: { label: 'Send', title: 'Send all twelve tables; the unit keeps them at once', build: (d, ctx) => Array.from({ length: P.TUNINGS }, (_, t) => tuningMessage(dev(ctx), t, d)) },
      toSyx: (d, ctx) => Array.from({ length: P.TUNINGS }, (_, t) => tuningMessage(dev(ctx), t, d)), fromSyx: (msgs) => { const l = msgs.filter((m) => isTuning(m)); return l.length ? tuningFrom(l, P.initTunings()) : null; },
      kit: {
        label: 'Keys', octave: -2, keepOrder: true, columns: [{ key: 'k', label: 'Sounds as' }, { key: 'f', label: 'Fine', help: '1/64 of a semitone' }],
        maps: () => Array.from({ length: P.TUNINGS }, (_, t) => ({ key: t, label: `User ${t + 1}`, kit: { label: '', notes: Array.from({ length: 128 }, (_x, n) => ({ note: n, label: P.keyName(n) })) } })),
        param: (t, col, note) => tuning[2 * (t * 128 + note) + (col === 'f' ? 1 : 0)], channel: (_m, g) => g.ctx.channel,
      },
      note: 'For presets whose Keyboard tuning is User1 to User12. The unit keeps each change at once.',
      actions: [{ label: 'All equal', title: 'Every key of the twelve tables at its own pitch', run: (api) => api.setData(P.initTunings()) }],
    },
    {
      key: 'pattern', page: 'Arp patterns', icon: '♫', label: 'Arpeggiator pattern', size: P.PATTERN_SIZE, init: P.initPattern, params: pattern, cols: 4, mainlib: false, generator: false,
      fetch: async (api) => body(await ask(api, message(dev(api.ctx), CMD.askPattern, ...w14(P.wordAt(api.data ?? P.initPattern(), 0)), 0, 0), isPattern)),
      layout: groups(pattern).map((group) => ({ group, wide: group.startsWith('Steps') })), groupInfo: P.PATTERN_INFO,
      name: P.patternName, setName: P.setPatternName, nameField: { length: 12, get: P.patternName, set: P.setPatternName, chars: charRange(32, 126), help: 'Up to 12 characters', send: (d, ctx) => (patternIsLive(d, ctx) ? setMessage(dev(ctx), [[769, P.wordAt(d, 0)], ...Array.from({ length: 12 }, (_, i) => [771 + i, d[P.PATTERN_NAME + i]])]) : null) },
      // (the messages change the stored user pattern itself: there is no edit buffer)
      sendParam: (p, v, d, ctx) => (patternIsLive(d, ctx) ? setMessage(dev(ctx), [[769, P.wordAt(d, 0)], ...(p.step === undefined ? [] : [[770, p.step]]), [p.num, v]]) : []),
      warning: (ctx) => { const d = ctx?.data?.pattern; return !P.hasArp(M, ctx) ? NO_ARPS : !loaded(ctx, 'pattern') ? 'Get a pattern from the unit first, or use Store: changes are sent only to a user pattern that was read.' : d && P.wordAt(d, 276) ? 'A ROM pattern: use Store to keep it as a user pattern.' : null; },
      note: 'Up to 32 steps. A user pattern changes in the unit at once; there is no edit buffer.',
      sendAll: { label: 'Send', title: 'Write the pattern into the user pattern it was read from', question: (d) => `Write "${P.patternName(d)}" into user pattern ${P.wordAt(d, 0)}?`, build: (d, ctx) => patternMessage(ctx, P.wordAt(d, 0), d) },
      toSyx: (d, ctx) => patternMessage(ctx, P.wordAt(d, 0), d), fromSyx: (msgs) => { const m = msgs.find(isPattern); return m ? body(m) : null; },
      slots: {
        label: 'Patterns', banks: (ctx) => [[0, 'User'], ...lay(ctx).roms.filter((r) => r.arps?.length).map((r) => [r.id, P.romName(lay(ctx), r.id)])], count: (b, ctx) => (b ? lay(ctx).roms.find((r) => r.id === b)?.arps.length ?? 100 : 100), slotLabel: (b, i) => String(i).padStart(3, '0'), name: P.patternName,
        fetch: async (api, b, i) => body(await ask(api, message(dev(api.ctx), CMD.askPattern, ...w14(i), ...w14(b)), (raw) => isPattern(raw) && n14(raw[6], raw[7]) === i)),
        scanBank: async (api, b, onName) => { await (b ? patternNames(api, b, onName) : readNames(api, NAME.pattern, 0, 0, 100, onName)); }, namesOnOpen: false, writable: (b) => b === 0,
        store: (b, i, ctx, d) => { P.setWordAt(d, 0, i); P.setWordAt(d, 276, 0); return patternMessage(ctx, i, d); },
        stored: async (api, b, i, d) => { const back = body(await ask(api, message(dev(api.ctx), CMD.askPattern, ...w14(i), 0, 0), (raw) => isPattern(raw) && n14(raw[6], raw[7]) === i)); return back.every((x, k) => x === d[k] || k === P.PATTERN_LOOP || k === P.PATTERN_LOOP + 1); },
      },
      actions: [{ label: 'Clear', title: 'One step, then the end', run: (api) => { const d = P.initPattern(); if (api.data) { d.set(api.data.subarray(0, 2), 0); d.set(api.data.subarray(276, 278), 276); } api.setData(d); } }],
    },
    ...(M.cs ? [sequencer()] : []),
  ];
  /** A keyboard's setup in a file: enough of its numbers must be there, so that some edits of a preset are none. */
  function kbSetupIn(msgs) { const d = P.initSetup(M); return kbTake(msgs, d) >= 64 ? d : null; }
  /** Patterns and songs: listed, chosen and copied; what is in them has no message. */
  function sequencer() {
    const METER = [4245, 4251, 4252];
    const bankOf = (ctx, i, song) => P.seqBanks(lay(ctx)).map(([b]) => b).filter((b) => P.seqBankParts(b).song === song).find((b) => { const n = P.seqNumber(lay(ctx), b, 0); return i >= n && i < n + P.seqCount(lay(ctx), b); });
    const nameAt = async (api, song, rom, n) => nameOf(await ask(api, message(dev(api.ctx), CMD.askName, song ? NAME.song : NAME.seq, ...w14(n), ...w14(rom)), (raw) => isName(raw, song ? NAME.song : NAME.seq, n, rom), 2000));
    const choice = (p, d, ctx) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) }).options;
    async function copy(api, song) {
      const what = song ? 'song' : 'pattern', d = api.data, l = lay(api.ctx), p = seq.find((x) => x.num === (song ? 4222 : 4231)), all = choice(p, d, api.ctx).map(([v, t]) => ({ value: String(v), label: t })), user = song ? P.USER_SONGS : P.USER_PATTERNS;
      const x = await api.form(`Copy ${what}`, [{ key: 'from', label: 'From', type: 'select', value: String(p.get(d)), options: all }, { key: 'to', label: 'To', type: 'select', value: '0', options: all.slice(0, user) }], 'Copy'); if (!x) return;
      const from = Number(x.from), to = Number(x.to), b = bankOf(api.ctx, from, song); if (b === undefined || from === to || !(to >= 0 && to < user)) return;
      const { rom, from: base } = P.seqBankParts(b), n = base + from - P.seqNumber(l, b, 0), name = await nameAt(api, song, rom, n), old = await nameAt(api, song, 0, to);
      if (!name || name === P.EMPTY) { api.toast(`That ${what} is empty: copying it would erase user ${what} ${P.presetLabel(to)}.`, 'warn', 6000); return; } // (it would: seen in the emulator)
      if (old !== P.EMPTY && !(await api.confirm(`Copy ${what}`, `Copy "${name}" over user ${what} ${P.presetLabel(to)} "${old}"?`, 'Copy', true))) return;
      await api.g.client.send(message(dev(api.ctx), song ? CMD.copySong : CMD.copyPattern, ...w14(n), ...w14(to), ...w14(rom)));
      const now = await nameAt(api, song, 0, to); api.g.setSlotName?.('seq', P.seqBankOf(song, 0, to), to & 127, now ?? ''); api.g.emit?.('names', 'seq');
      api.toast(now === name ? `Copied to user ${what} ${P.presetLabel(to)}` : `The unit did not copy the ${what}: is its memory full?`, now === name ? 'good' : 'warn', 4000);
    }
    const seq = P.seqParams();
    return {
      key: 'seq', page: 'Sequencer', icon: '▶', label: 'Sequencer', size: P.SEQ_SIZE, init: P.initSeq, params: seq, cols: 4, mainlib: false, generator: false, namesFrom: ['seq'], layout: groups(seq).map((group) => ({ group })),
      fetch: async (api) => { const d = P.initSeq(); for (const [i, n] of P.SEQ_NUMBERS.entries()) P.setWordAt(d, 2 * i, await get(api, n)); return d; },
      // (the unit fits the length to a new meter and the meter to a new length: they are asked for again, and receive takes the answer)
      sendParam: (p, v, d, ctx) => [setMessage(dev(ctx), [[p.num, v]]), ...(METER.includes(p.num) ? [message(dev(ctx), CMD.ask, METER.length, ...METER.flatMap(w14))] : [])],
      receive: (raw, data) => {
        if (!isP2k(raw, CMD.set)) return null;
        const l = pairsOf(raw).filter(([n]) => P.SEQ_NUMBERS.includes(n)); if (!l.length) return null;
        const d = Uint8Array.from(data); l.forEach(([n, v]) => P.setWordAt(d, 2 * P.SEQ_NUMBERS.indexOf(n), v)); return d;
      },
      groupInfo: { Pattern: { note: 'Of the pattern being edited: save it on the unit to keep them.' } },
      note: 'Select and copy patterns and songs. Their notes cannot be read or written over MIDI. Selecting another pattern loses one that was not saved on the unit.',
      actions: [
        { label: 'Start', title: 'MIDI start (External start / stop on the Setup page must be accepted)', run: (api) => api.send(Uint8Array.of(0xfa)) }, { label: 'Stop', title: 'MIDI stop', run: (api) => api.send(Uint8Array.of(0xfc)) },
        { label: 'Copy pattern', title: 'A ROM or user pattern into a user pattern', run: (api) => copy(api, false) }, { label: 'Copy song', title: 'A ROM or user song into a user song', run: (api) => copy(api, true) },
      ],
      slots: {
        label: 'Patterns and songs', banks: (ctx) => P.seqBanks(lay(ctx)), count: (b, ctx) => P.seqCount(lay(ctx), b), slotLabel: (b, i) => P.presetLabel(P.seqBankParts(b).from + i), writable: () => false, namesOnOpen: true,
        names: (b, ctx) => { const { rom, from, song } = P.seqBankParts(b); return rom ? (lay(ctx).roms.find((r) => r.id === rom)?.[song ? 'songs' : 'patterns'] ?? []).slice(from, from + 128) : null; },
        scanBank: async (api, b, onName) => { const { song, rom, from } = P.seqBankParts(b); await readNames(api, song ? NAME.song : NAME.seq, rom, from, P.seqCount(lay(api.ctx), b), (n, name) => onName(n - from, name)); },
        recall: (b, i, ctx) => setMessage(dev(ctx), [[P.seqBankParts(b).song ? 4222 : 4231, P.seqNumber(lay(ctx), b, i)]]),
        note: 'Play selects it on the unit; Start plays. A song is heard in song mode.',
      },
    };
  }
  function patternIsLive(d, ctx) { return loaded(ctx, 'pattern') && P.wordAt(d, 276) === 0 && P.wordAt(d, 0) < 100; }

  return {
    simulate: () => simulate(M, params),
    restore: (g) => { known = P.layoutOf(M, { settings: g.host?.device?.value }); },
    // (no text gives the keyboards' numbers: any that no other model of the family has)
    identity: (raw) => raw[5] === 0x18 && raw[6] === 4 && raw[7] === 4 && (KB ? !OTHERS.has(raw[8]) : M.numbers.includes(raw[8])),
    coverage: `Edits every parameter of the ${M.name}'s presets and layers, the master, MIDI and channel settings (${P.userSetups(M) + 1} multisetups), the program map, user tunings${KB ? ', arpeggiators, beats, keys and trigger buttons' : M.cs ? ', arpeggiators, beats, keys, trigger buttons and knobs. Lists, selects and copies patterns and songs' : M.a2k ? ' and arpeggiators' : ' and, where the unit has them, arpeggiators and beats'}. Reads, names and stores the presets. ${M.doc} ${KB ? 'Built from E-mu\'s SysEx text and checked with the OS of its relatives in an emulator, never with its own OS or on hardware.' : 'Checked with its own OS in an emulator, not on hardware.'}`,
    ...(KB ? { fromDocs: true } : {}),
    sysex: { manufacturer: [0x18], deviceIdDefault: 0x7f, deviceIdMax: 0x7f },
    minGap: 5,
    gapAfter: (b) => (isPacket(b) && b.length < 240 ? 60 : isP2k(b, CMD.group) ? 400 : isP2k(b, CMD.copyPattern) || isP2k(b, CMD.copySong) ? 300 : (M.cs || KB) && isP2k(b, CMD.copySetup) ? 700 : KB && isP2k(b, CMD.set) ? 10 : KB && (b[0] & 0xf0) === 0xc0 ? 60 : M.cs && isP2k(b, CMD.set) && [4245, 4251, 4252].includes(n14(b[7], b[8])) ? 150 : isP2k(b, CMD.copySetup) || isP2k(b, CMD.setup) ? 100 : isP2k(b, CMD.pattern) || isP2k(b, CMD.map) || isTuning(b) ? 40 : 0),
    deviceIds: [M.id],
    recognise: (raw) => isP2k(raw) && (![CMD.setup, CMD.group].includes(raw[5]) || isSetup(raw) || (KB && !!channelRoms(raw))), // (presets are the same in every model; the setups of 16 and 32 channels are not)
    describe(raw) {
      if (isTuning(raw)) return `E-mu ${M.name} user tuning ${raw[5] + 1}`;
      if (!isP2k(raw)) return null;
      return `E-mu ${M.name} ${WHAT[raw[5]] ?? `message ${raw[5]}`}${isHeader(raw) ? ` ${P.romName(known, headerOf(raw).rom)} ${headerOf(raw).n < 0 ? 'edit buffer' : P.presetLabel(headerOf(raw).n)}` : isPacket(raw) ? ` part ${n14(raw[7], raw[8])}${n14(raw[7], raw[8]) === 1 ? ` "${latin(raw.subarray(9, 25)).trimEnd()}"` : ''}` : ''}`;
    },
    connectTasks: [{ label: 'Reading sound ROMs and names', run: learn }],
    objects,
    libraryItems: (msgs, ctx) => {
      const out = presetsIn(msgs).map((x, k) => ({ key: `p${k}`, label: `Preset ${P.romName(known, x.rom)} ${x.n < 0 ? 'edit buffer' : P.presetLabel(x.n)}`, name: P.presetName(x.data), object: 'preset', data: x.data, msgs: x.rom || x.n < 0 || !x.own ? presetMessages(dev(ctx), x.rom ? OFF : x.n, x.data, M) : x.msgs }));
      msgs.forEach((m, k) => {
        if (!KB && isSetup(m)) out.push({ key: `s${k}`, label: 'Setup', name: P.setupName(setupBody(m)), object: 'setup', data: setupBody(m), msgs: [M.a2k ? message(m[3], CMD.setup, ...setupBody(m)) : m] });
        else if (isMap(m)) out.push({ key: `m${k}`, label: 'Program map', name: '', object: 'map', data: body(m), msgs: [m] });
        else if (isPattern(m)) out.push({ key: `a${k}`, label: `Pattern ${String(n14(m[6], m[7])).padStart(3, '0')}`, name: P.patternName(body(m)), object: 'pattern', data: body(m), msgs: [m] });
      });
      if (KB) { const d = kbSetupIn(msgs); if (d) { const i = out.findIndex((x) => x.object === 'setup'), x = { key: 's', label: 'Setup', name: P.setupName(d), object: 'setup', data: d, msgs: kbSetup(ctx, d, true) }; for (let k = out.length - 1; k >= 0; k--) if (out[k].object === 'setup') out.splice(k, 1); out.splice(i < 0 ? out.length : i, 0, x); } }
      const t = msgs.filter((m) => isTuning(m)); if (t.length) out.push({ key: 'tuning', label: 'User tunings', name: '', object: 'tuning', data: tuningFrom(t, P.initTunings()), msgs: t });
      return out;
    },
    get fullDump() {
      const l = known, delay = l.delay ?? BASIC_DELAY, EACH = 8;
      return [
        ...P.banksOf(l).flatMap(([b, label]) => {
          const { rom, from } = P.bankParts(b), count = P.countOf(l, b), entry = `Presets ${label}`;
          return Array.from({ length: Math.ceil(count / EACH) }, (_, k) => {
            const n = from + k * EACH, each = Math.min(EACH, from + count - n);
            return { label: `Presets ${P.romName(l, rom)} ${P.presetLabel(n)}-${P.presetLabel(n + each - 1)}`, entry, bytes: (ctx) => [...(delay ? [delaySet(ctx, 0)] : []), ...Array.from({ length: each }, (_x, i) => askPreset(ctx, n + i, rom)), ...(delay ? [delaySet(ctx, delay)] : [])], expect: each * (PACKETS + 1), timeout: 4000, seconds: 0.6 * each, accept: isPresetPart, ...(rom ? { group: 'ROM presets', optional: true } : {}) };
          });
        }),
        ...(KB && !l.groups ? [] : [{ label: 'Setup', bytes: askSetup, expect: 1, timeout: 3000, seconds: 0.5, accept: isSetup }]),
        ...(KB && l.oldDump ? [{ label: 'Setup, sounds of the channels', entry: 'Setup', bytes: askRoms, expect: 1, timeout: 3000, seconds: 0.5, accept: (raw) => !!channelRoms(raw) }] : []),
        ...(KB ? kbSteps(l).map((s, i) => ({ label: `Setup, part ${i + 1}`, entry: 'Setup', bytes: (ctx) => kbAsk(ctx, s), expect: s.nums.length + (s.select ? 1 : 0), timeout: 3000, seconds: 0.02 * s.nums.length, accept: (raw) => isP2k(raw, CMD.set) })) : []),
        { label: 'Program map', bytes: (ctx) => message(dev(ctx), CMD.askMap), expect: 1, timeout: 3000, seconds: 0.3, accept: isMap },
        ...Array.from({ length: P.TUNINGS }, (_, t) => ({ label: `User tuning ${t + 1}`, entry: 'User tunings', bytes: (ctx) => Uint8Array.from([0xf0, 0x7e, dev(ctx), 8, 0, t, 0xf7]), expect: 1, timeout: 3000, seconds: 0.2, accept: (raw) => isTuning(raw, t) })),
        ...(P.hasArp(M, { settings: { p2k: l } }) ? Array.from({ length: 13 }, (_, k) => { const n = 8 * k, each = Math.min(8, 100 - n); return { label: `Arp patterns ${two(n)}-${two(n + each - 1)}`, entry: 'Arp patterns', bytes: (ctx) => Array.from({ length: each }, (_x, i) => message(dev(ctx), CMD.askPattern, ...w14(n + i), 0, 0)), expect: each, timeout: 3000, seconds: 0.1 * each, accept: isPattern }; }) : []),
      ];
    },
    requests: [
      { label: 'Sound ROMs held', bytes: (ctx) => message(dev(ctx), CMD.askConfig) }, { label: 'Edit buffer', bytes: (ctx) => askPreset(ctx, OFF) },
      { label: 'Setup', bytes: askSetup }, { label: 'Program map', bytes: (ctx) => message(dev(ctx), CMD.askMap) }, ...(M.cs || KB ? [] : [{ label: 'Display', bytes: (ctx) => message(dev(ctx), CMD.askLcd, 1) }]),
    ],
    midiNotes: [
      `The SysEx device ID is MIDI SYSEX DEVICE ID on the unit (000-126); ALL (127) reaches every unit.${M.channels > 16 ? ' Channels 01A-16A are the first MIDI input, 01B-16B the second.' : ''}`,
      `A program change selects a preset through the program map while the bank is 0. Controller 32 = n selects preset 128 x n + program.${M.cs || M.a2k || KB ? ' Controller 0 is the ID of the sound ROM, 0: the user presets.' : ''}`,
      `Volume is controller 7, pan controller 10, expression controller 11. Controllers A-${M.cs || KB ? 'P' : 'L'} have the numbers set on the Setup page.`,
    ],
    _model: M,
  };
}
