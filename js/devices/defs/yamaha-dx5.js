// Yamaha DX5: two DX7 tone generators (channels A and B) with a keyboard, played single, dual or
// split, and the 94-byte performance the TX7 and TF1 also use. From the DX5 v6 firmware (6809, 32 KB
// at 8000h, z:/firmwares/Yamaha/Yamaha DX5 v6.zip; listing re/dx/dx5_v6.lst by tools/yamaha/m6809_dis.py):
// labels from its edit records (8234), the performance names, maxima and value texts through
// yamaha-dx-fn94.js, SysEx receiver A505. See docs/devices/yamaha-dx5.md. Checked against its v6 OS run in an
// emulator (tools/yamaha/check_editor.mjs dx5), not yet on a DX5.
//
//   F0 43 0n ...   n + 1 must be the Source of the current channel (A or B, performance byte 61),
//                  unless that channel is omni (A505)
//   formats 0 (the current channel's voice, 76C7), 1 (performance, 73A2), 2 (performance memories,
//   6000h, 4096 bytes), 9 (32 voices: INT 01-32 when A is current, 33-64 when B); 7Dh "LM  DX5   "
//   group 0: voice parameters (DX7 numbers), 9Dh-9Fh the panel modes EDIT / FUNCTION / STORE (C8BB);
//   group 1 (C919): 1-29 the current channel's bytes (17-25 ignored; 0 and 40h are M tune), 30-33 bytes
//   60-63 (30 key assign, 31 single channel), 34-63 the name
//   program changes (A459): ignored in EDIT, STORE and on the name pages; 0-31 channel A, 32-63 channel B

import { buildDX } from './yamaha-dx.js';
import { bulk, parseBulk, paramChange, dumpRequest } from './yamaha-dx-sysex.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { tidy } from './translate-helpers.js';
import { DX7_FW, DX7_LABELS, DX7_HELP } from './yamaha-dx7.js';
import { fn94Params, FN_SIZE, fmemItems, fmemSlots, simulateFmem } from './yamaha-dx-fn94.js';
import { LCD_A00, byteName, charRange, changedAt } from '../generic/namefield.js';

// The DX5's voice edit labels (records 8234: "RD", "RC", "BP", "LC", "LD", "RS", "AM", "KV", "OPL",
// "Freq", "Detune", "ALG", "FBL", "Wave", "Spd", "Dly", "PMD", "PMS", "AMD", "Sync", "Os K Sync",
// "Transpose") and its LFO wave names (BB74 "TriSaDSaUSqrSinS/H").
const LABELS = {
  ...DX7_LABELS, bp: 'BP', ld: 'LD', rd: 'RD', lc: 'LC', rc: 'RC', rs: 'RS', ams: 'AM', kvs: 'KV', tl: 'OPL', pc: 'Freq (coarse)', pf: 'Freq (fine)',
  pd: 'Detune', als: 'ALG', fbl: 'FBL', lfw: 'Wave', lfs: 'Spd', lfd: 'Dly', lpmd: 'PMD', lpms: 'PMS', lamd: 'AMD', lfks: 'Sync', opi: 'Os K Sync', trnp: 'Transpose',
};
// Its own value displays (table B8A7 by edit index): curves "-L" "-E" "+E" "+L" (B99C), oscillator mode "R" /
// "Hz" (B9CC), Detune "-7".."+0".."+7" (B9B7), Sync and Os K Sync "Off" / "On" (BAE4, texts BAFB), Transpose
// "-24".."+0".."+24" semitones (BB38), BP as a key (E0E2: value + 21, the same names as the DX7's), ALG + 1,
// the frequency (B9E3, below). The EG and level values are plain numbers on both.
//
// Frequency (B9E3): the ratio as the DX7 shows it ((coarse or 0.5) x (100 + fine), "0.50" .. "61.69"); the fixed
// frequency with three digits from its own table 80F4 (BCD, F FINE 0-99) and the decade from coarse bits 0-1:
// "1.00", "10.0", "100", "1000" (the DX7 shows four: 1.000Hz). The table is exact where the DX7's has 2716 for
// fine 44 (the DX5 shows 2.75). Checked against the DX5's own routine for all 6400 values (check_editor.mjs).
export const DX5_FIXED = [100, 102, 105, 107, 110, 112, 115, 117, 120, 123, 126, 129, 132, 135, 138, 141, 145, 148, 151, 155, 158, 162, 166, 170, 174, 178, 182, 186, 191, 195, 200, 204, 209, 214, 219, 224, 229, 234, 240, 245, 251, 257, 263, 269, 275, 282, 288, 295, 302, 309, 316, 324, 331, 339, 347, 355, 363, 372, 380, 389, 398, 407, 417, 427, 437, 447, 457, 468, 479, 490, 501, 513, 525, 537, 550, 562, 575, 589, 603, 617, 631, 646, 661, 676, 692, 708, 724, 741, 759, 776, 794, 813, 832, 851, 871, 891, 912, 933, 955, 977];
export function dx5FreqText(mode, coarse, fine) {
  if (!mode) {
    const x = coarse === 0 ? (100 + fine) >> 1 : coarse * (100 + fine);
    return `${Math.floor(x / 100)}.${String(x % 100).padStart(2, '0')}`;
  }
  const d = String(DX5_FIXED[fine]);
  const t = [`${d[0]}.${d.slice(1)}`, `${d.slice(0, 2)}.${d[2]}`, d, `${d}0`][coarse & 3];
  return `${t} Hz`;
}
const FW = {
  ...DX7_FW, WAVES: ['Tri', 'SaD', 'SaU', 'Sqr', 'Sin', 'S/H'], CURVES: ['-L', '-E', '+E', '+L'], OSC_MODES: ['R', 'Hz'], OFFON: ['Off', 'On'],
  DETUNE: Array.from({ length: 15 }, (_, v) => `${v < 7 ? '-' : '+'}${Math.abs(v - 7)}`),
  TRANSPOSE: Array.from({ length: 49 }, (_, v) => `${v < 24 ? '-' : '+'}${Math.abs(v - 24)}`),
  freqText: dx5FreqText,
};
const HELP = { ...DX7_HELP, trnp: 'Transpose in semitones, as the DX5 shows it: -24..+24 (24 = +0).' };

// ------------------------------------------------------------------ performance (format 1)
const half = (o) => (o < 30 ? 'A' : o < 60 ? 'B' : 'common');
function perfParams() {
  return fn94Params({
    reads: (o) => !((o % 30) >= 17 && (o % 30) <= 25 && o < 60),
    group: (o) => (o < 60 && (o % 30) >= 17 && (o % 30) <= 25 ? 'DX1 bytes' : o < 30 ? 'Channel A' : o < 60 ? 'Channel B' : o < 64 ? 'Key assign' : 'Name'),
  }).map((p) => ({ ...p, section: half(p.offset) }));
}
/** SUBJOB2 "Initialize perform. edit-buff" (D550): bytes 1-29 of each channel from D533, 62 = 0, 63 = 39,
 *  the name blank; it keeps the voices and bytes 60-61 (here INT 01 / INT 33, single, A). */
export function initPerf() {
  const d = new Uint8Array(FN_SIZE);
  const h = [0, 0, 0, 5, 0, 0, 0, 0, 1, 15, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 99, 99, 7, 0, 1, 24];
  d.set(h, 0); d.set(h, 30); d[30] = 32; d[63] = 39;
  d.fill(32, 64);
  return d;
}
const isPerf = (raw) => { const b = parseBulk(raw); return !!(b?.ok && b.format === 1 && b.data.length === FN_SIZE); };
const isPmem = (raw) => { const b = parseBulk(raw); return !!(b?.ok && b.format === 2 && b.data.length === 4096); };
const isStatus = (raw) => { const b = parseBulk(raw); return !!(b?.ok && b.format === 0x7d && String.fromCharCode(...b.data.subarray(0, 10)) === 'LM  DX5   '); };
const perfName = (d) => String.fromCharCode(...d.subarray(64, 94)).replace(/[^\x20-\x7e]/g, ' ').trim();

/** Group 1 number of a byte: the current channel's 1-29, then 30-63 for bytes 60-93 (C919, table CA40). Each
 *  works like the panel: it selects the parameter's page in FUNCTION mode and sets the value. Number 0 is not the
 *  voice: it selects the M tune page (as 40h does) and sets the master tune, so a voice goes as the whole
 *  performance (its voice bytes are taken whole, E51D). After a name character the DX5 stays on the name page,
 *  where it ignores program changes (A461): the editor re-sends Detune (32) to leave it. */
const leavePerfName = (c, d) => paramChange(c, 1, 32, d[62]);
function sendPerf(p, d, c) {
  const o = p.offset;
  if (o >= 64) return [paramChange(c, 1, o - 30, d[o]), leavePerfName(c, d)];
  if (o >= 60) return paramChange(c, 1, o - 30, d[o]);
  if ((o % 30) >= 17 && (o % 30) <= 25) return bulk(c, 1, d); // ignored as parameter changes
  if (o % 30 === 0) return bulk(c, 1, d); // the voice: number 0 is M tune
  if (half(o) === (d[61] ? 'B' : 'A')) return paramChange(c, 1, o % 30, d[o]);
  return bulk(c, 1, d); // the other channel: the DX5 applies parameter changes to the current one only
}

function perfToCommon(d) {
  const part = (b) => ({ on: true, channel: d[b + 1] ? d[b + 1] - 1 : 0, program: d[b], level: 1 - d[b + 26] / 7, transpose: d[b + 29] - 24 });
  const mode = ['single', 'dual', 'split'][d[60]] || 'single';
  return {
    model: COMMON_MODEL, kind: 'performance', keyMode: mode === 'dual' ? 'layer' : mode, splitPoint: d[63] + 21,
    parts: mode === 'single' ? [part(d[61] ? 30 : 0)] : [part(0), part(30)],
    voice: { mode: d[2] ? 'mono' : 'poly', bendUp: d[3], bendDown: d[3], portamento: { on: d[5] > 0 && !d[6], time: d[5] / 99 } },
    extra: { family: 'yamaha-dx', model: 'DX5', pced: toBase64(Uint8Array.from(d)), match: toBase64(Uint8Array.from(d.subarray(0, 64))) },
  };
}
function perfFromCommon(c) {
  const report = emptyReport();
  const d = initPerf();
  if (c?.extra?.family === 'yamaha-dx' && c.extra.pced && fromBase64(c.extra.pced).length === FN_SIZE) {
    d.set(fromBase64(c.extra.pced));
    report.mapped.push(`performance (${c.extra.model})`);
    return { data: d, report };
  }
  const parts = (c?.parts || []).filter((p) => p.on !== false);
  const put = (b, p) => {
    if (Number.isInteger(p.program)) d[b] = Math.max(0, Math.min(127, p.program));
    if (Number.isInteger(p.channel)) d[b + 1] = Math.max(0, Math.min(15, p.channel)) + 1;
    if (p.transpose !== undefined) d[b + 29] = Math.max(0, Math.min(48, 24 + Math.round(p.transpose)));
    if (p.level !== undefined) d[b + 26] = Math.max(0, Math.min(7, Math.round((1 - p.level) * 7)));
  };
  if (parts[0]) { put(0, parts[0]); report.mapped.push('channel A: voice, source channel, key shift, attenuation'); }
  if (parts[1]) {
    put(30, parts[1]);
    d[60] = c.keyMode === 'split' ? 2 : 1;
    if (c.keyMode === 'split' && Number.isInteger(c.splitPoint)) d[63] = Math.max(0, Math.min(96, c.splitPoint - 21));
    report.mapped.push('channel B and the key assign mode');
  }
  if (parts.length > 2) report.dropped.push('parts after the second (the DX5 has channels A and B)');
  const v = c?.voice || {};
  if (v.mode) { d[2] = d[32] = v.mode === 'mono' || v.mode === 'legato' ? 1 : 0; report.mapped.push('poly/mono'); }
  if (v.bendUp !== undefined) { d[3] = d[33] = Math.max(0, Math.min(12, Math.round(v.bendUp))); report.mapped.push('pitch bend range'); }
  return { data: d, report: tidy(report) };
}

// ------------------------------------------------------------------ system status (7Dh)
// Answer to F0 43 2n 7D F7 while SysEx communication is on (F06F -> EFA7): F0 43 0n 7D 00 10 + 16 bytes:
// "LM  DX5   ", ROM bytes 8000-8001 (06 00: version 6), then
//   12: bits 0-4 RAM 76EA bits 3-7, the status line's EDIT, FNCT, STOR, CTGA, CTGB (texts F1F7: the panel modes
//       and the channels' voices from the cartridge); the DX5 sends EDIT, FNCT and STOR as group 0 numbers
//       9Dh-9Fh when they change (CA5E) and takes them the same way (C8BB), bit 5 M prot (7401: Internal memory
//       write protect, set at power-on 919E; refuses bulks, A600), bit 6 flag 7720 (set while the routine A92D
//       runs: it turns MIDI and SysEx off, M tune 3Fh, and steps through a note table, B708)
//   13: bit 0 MIDI switch (7402), 1 SUBJOB1 Basic event data output (7403), 2 SUBJOB2 Other event data output
//       (7404), 3 SUBJOB4 System exclu. communication (7405), 4 / 5 SUBJOB5 OMNI mode A / B (7406 / 7407),
//       6 SUBJOB7 Prog. change mode VOICE / PERFORMANCE (7408, D99A)
//   14: bit 0 SUBJOB3 After touch data output (7409), bits 1-4 SUBJOB6 Transmit channel (740A, also the n of
//       every message it sends, F052)
//   15: SUBJOB8 Y/N switch assign (740B 0-32: 0 off, else control number 740B + 3Fh, DA42)
// (MIDI utility pages D6CA-D830, texts DA62-DC9E.) The DX5 takes no 7Dh bulk and no parameter change for any of
// these (its receiver takes formats 0, 1, 2, 9 and groups 0 and 1 only). M tune (7400h, 0-126 shown -63..+63,
// BBF6) is in no answer but is taken as group 1 number 40h (or 0; C99C): byte 6 here, sent only.
const STATUS_SIZE = 7;
const MTUNE = 6;
const mtuneText = (v) => `${v < 63 ? '-' : '+'}${Math.abs(v - 63)}`;
const SUB = (n, t) => `SUBJOB${n}: ${t}`;
function statusParams() {
  const ps = [];
  const onoff = [[0, 'off'], [1, 'on']];
  const P = (offset, label, extra) => ps.push({ key: `st${ps.length}`, label, offset, min: 0, max: 127, group: 'MIDI', readOnly: true, ...extra });
  const B = (offset, shift, label, extra = {}) => P(offset, label, { shift, bits: 1, max: 1, options: onoff, ...extra });
  B(3, 0, 'MIDI switch', { help: 'Off: the DX5 sends and takes no MIDI.' });
  B(3, 1, SUB(1, 'Basic event data output'));
  B(3, 2, SUB(2, 'Other event data output'));
  B(4, 0, SUB(3, 'After touch data output'));
  B(3, 3, SUB(4, 'System exclu. communication'), { help: 'The DX5 answers requests (this one included) and takes SysEx only while it is on.' });
  B(3, 4, `${SUB(5, 'OMNI mode')} A`);
  B(3, 5, `${SUB(5, 'OMNI mode')} B`);
  P(4, SUB(6, 'Transmit channel'), { shift: 1, bits: 4, max: 15, options: Array.from({ length: 16 }, (_, c) => [c, String(c + 1)]) });
  B(3, 6, SUB(7, 'Prog. change mode'), { options: [[0, 'VOICE'], [1, 'PERFORMANCE']], help: 'What a received program change selects.' });
  P(5, SUB(8, 'Y/N switch assign'), { options: [[0, 'off'], ...Array.from({ length: 32 }, (_, i) => [0x40 + i, String(0x40 + i)])], help: 'The control number the panel\'s YES / NO switches send (64-95).' });
  ps.push({ key: 'mtune', label: 'M tune', offset: MTUNE, min: 0, max: 126, group: 'FUNCTION', format: mtuneText, help: 'Master tune, -63 to +63. The DX5 takes it but cannot report it: the page shows +0 (or what you sent) until you change it here.' });
  B(2, 5, 'M prot', { group: 'FUNCTION', help: 'Internal memory write protect: the DX5 sets it on at every power-on and then refuses voices and banks sent to it. It cannot be changed over MIDI.' });
  B(2, 0, 'EDIT', { group: 'Status line', help: 'On while the DX5 is in voice EDIT mode. It then ignores program changes; Play in the editor turns it off first.' });
  B(2, 1, 'FNCT', { group: 'Status line', help: 'On while the DX5 is in FUNCTION mode (each performance change from the editor turns it on).' });
  B(2, 2, 'STOR', { group: 'Status line', help: 'On while the DX5 is in STORE mode; it then ignores changes and program changes.' });
  B(2, 3, 'CTGA', { group: 'Status line', help: 'On when channel A plays a voice from the cartridge.' });
  B(2, 4, 'CTGB', { group: 'Status line', help: 'On when channel B plays a voice from the cartridge.' });
  B(2, 6, 'Internal routine running', { group: 'Status line', help: 'On while the DX5 runs one of its internal routines (with MIDI and SysEx off and master tune centred); shown for information.' });
  P(0, 'Version', { group: 'FUNCTION', input: 'number', help: 'The software version the DX5 reports (6 for version 6).' });
  P(1, 'Version, second byte', { group: 'FUNCTION', input: 'number' });
  return ps;
}

// ------------------------------------------------------------------ definition
const def = buildDX({
  id: 'yamaha-dx5',
  name: 'DX5',
  fw: FW,
  labels: LABELS,
  help: HELP,
  requests: true,
  deviceIds: ['yamaha-dx7', 'yamaha-tx7', 'yamaha-tx816'],
  functionParams: null,
  formats: [1, 2, 0x7d],
  bankNote: 'Internal memory write protect (FUNCTION, M prot) must be off; the 32 voices go to INT 01-32 when channel A is current, 33-64 when B is.',
  unitSetup: [
    { name: 'MIDI switch', value: 'on', where: 'FUNCTION, Midi', need: 'everything this editor reads and sends.', required: true },
    { name: 'System exclu. communication', value: 'on', where: 'FUNCTION, Midi, SUBJOB4', need: 'everything this editor reads and sends.', required: true },
    { name: 'M prot', value: 'off', where: 'FUNCTION, M prot', need: 'sending whole voices and the 32-voice bank.', more: 'The DX5 turns it on at every power-on.' },
  ],
  coverage: 'Edits the DX5\'s voices and performances and shows its system settings. The voice of the current channel (the DX7 voice, with the DX5\'s own names and display texts) with the 32-voice Branch Library; the System page (MIDI switch, SUBJOB1-8 settings, M prot and the status line: read only, as the DX5 takes none of them over MIDI; M tune: sent only, as it cannot report it); and the whole performance (channels A and B, key assign, dual detune, split, name) with the DX5\'s names, ranges and value texts, each change sent as you make it; a MIDI channels page for A and B. The 64 performance memories are read and written back from the Performance page\'s slot list (and the Branch Library). Checked against the DX5\'s own software running in an emulator, not yet on a real DX5.',
  notes: { voice: 'The DX5 takes SysEx on the Source channel of its current channel (A or B: the performance\'s Single channel). The voice page edits that channel\'s voice.' },
  moreRequests: [
    { label: 'Performance', bytes: (ctx) => dumpRequest(ctx?.channel ?? 0, 1) },
    { label: 'Performance memories', bytes: (ctx) => dumpRequest(ctx?.channel ?? 0, 2), timeout: 5000 },
  ],
  recognise: (raw) => isStatus(raw),
  prefer: (msgs) => (msgs.some(isStatus) ? 4 : msgs.some((m) => isPerf(m) && !/ {2}Lo:| YAMAHA {2}TX7/.test(perfName(parseBulk(m).data))) ? 2.5 : 0.8),
  libraryItem: (m, k) => {
    if (isPerf(m)) { const d = parseBulk(m).data; return [{ key: `p${k}`, label: `Performance "${perfName(d)}"`, name: perfName(d), object: 'performance', data: Uint8Array.from(d), msgs: [m] }]; }
    // format 2: the 64 memories at 6000h, unpacked as F999 does
    if (isPmem(m)) return fmemItems(parseBulk(m), k, { name: perfName, build: (c, d) => bulk(c, 1, d) });
    if (isStatus(m)) return [{ key: `s${k}`, label: 'DX5 status', name: '', object: 'system', data: Uint8Array.from([...parseBulk(m).data.subarray(10, 16), 63]), msgs: [m] }];
    return null;
  },
  simulateRequest: (unit, d) => {
    if (d[3] === 0x7d) return [bulk(d[2] & 15, 0x7d, [...[...'LM  DX5   '].map((x) => x.charCodeAt(0)), 6, 0, 0x20, 0x09, 0, 0])];
    return d[3] === 1 ? [bulk(d[2] & 15, 1, unit.perf ||= initPerf())] : simulateFmem(unit, d, initPerf) || [];
  },
  simulateBulk: (unit, b, d) => { if (b?.ok && b.format === 1) unit.perf = Uint8Array.from(b.data); else simulateFmem(unit, d, initPerf); return []; },
  extend(def2, { ch }) {
    const v = def2.objects.find((o) => o.key === 'voice');
    v.request = (ctx) => dumpRequest(ch(ctx), 0);
    v.match = (raw) => { const b = parseBulk(raw); return !!(b?.ok && b.format === 0 && b.data.length === 155); };
    v.decode = (raw) => { const d = new Uint8Array(156); d.set(parseBulk(raw).data); d[155] = 0x3f; return d; };
    // The panel modes as group 0 numbers 9Dh EDIT, 9Eh FUNCTION (0 off, 1 on; C8BB). Program changes are ignored
    // in EDIT (every voice change from the editor turns it on) and on the name pages in FUNCTION (A459), so Play
    // turns both off first; leaving EDIT also turns every operator on (BDE3). A program change 0-31 selects
    // channel A's voice 1-32, 32-63 channel B's 33-64 (A491), so with channel B current (the voices sent and read
    // are 33-64) Play sends 32 + n.
    const bCurrent = (c) => !!c?.data?.performance?.[61];
    v.slots.recall = (_b, i, c) => [paramChange(ch(c), 0, 0x9d, 0), paramChange(ch(c), 0, 0x9e, 0), [0xc0 | ch(c), i + (bCurrent(c) ? 32 : 0)]];
    const note0 = v.slots.note;
    v.slots.note = (b, c) => note0(b, c).replace(/Play sends program change \d+-\d+\./, `Play turns EDIT off on the DX5, then sends program change ${bCurrent(c) ? "33-64 (channel B)" : "1-32 (channel A)"}.`);
    // A voice name character leaves the DX5 on its voice name page: the editor re-sends the algorithm, which
    // selects another page. A voice bulk keeps the DX5's operator switches (76E2), so the whole voice sends them too.
    const leaveName = (c, d) => paramChange(c, 0, 134, d[134]);
    const sp0 = v.sendParam;
    v.sendParam = (p, val, d, c) => (p.offset >= 145 && p.offset < 155 ? [sp0(p, val, d, c), leaveName(ch(c), d)] : sp0(p, val, d, c));
    const build0 = v.sendAll.build;
    v.sendAll.build = (d, c) => { const m = build0(d, c); return d[155] === 0x3f ? [...m, paramChange(ch(c), 0, 155, 0x3f)] : m; };
    // the name box: the changed characters, then the algorithm once (to leave the name page)
    const nameSend0 = v.nameField.send;
    v.nameField = { ...v.nameField, send: (d, c, before) => { const m = nameSend0(d, c, before); return m.length ? [...m, leaveName(ch(c), d)] : m; } };
    def2.objects.push({
      key: 'performance', page: 'Performance', icon: '▦', label: 'Performance', size: FN_SIZE,
      init: initPerf, params: perfParams(), cols: 3,
      sections: [{ key: 'A', label: 'Channel A' }, { key: 'B', label: 'Channel B' }, { key: 'common', label: 'Key assign' }],
      request: (ctx) => dumpRequest(ch(ctx), 1),
      match: isPerf,
      decode: (raw) => Uint8Array.from(parseBulk(raw).data),
      name: perfName,
      setName: (d, n) => { for (let i = 0; i < 30; i++) d[64 + i] = Math.max(32, Math.min(126, String(n ?? '').charCodeAt(i) || 32)); return d; },
      // the name as one text box (generic/namefield.js): 30 characters 20h-7Fh as the HD44780 LCD shows them, the
      // changed ones sent as group 1 numbers 34-63, then Detune once to leave the name page (what Rename sent)
      nameField: {
        ...byteName({ at: 64, length: 30, map: LCD_A00 }), chars: charRange(32, 127, LCD_A00),
        keys: Array.from({ length: 30 }, (_, i) => `p${64 + i}`),
        help: 'ASCII as the LCD shows it: ¥ for \\, → and ← for ~ and DEL',
        send: (d, c2, before) => { const at = changedAt(d, before, 64, 30); return at.length ? [...at.map((i) => paramChange(ch(c2), 1, 34 + i, d[64 + i])), leavePerfName(ch(c2), d)] : []; },
      },
      note: 'Channels A and B, the key assign mode and the name. A change to the current channel (Single channel) is sent on its own as you make it; a change to the other channel sends the whole performance.',
      sendParam: (p, _v, d, c2) => sendPerf(p, d, ch(c2)),
      sendAll: { label: 'Send', title: 'Send the performance to the DX5', build: (d, c2) => bulk(ch(c2), 1, d) },
      toSyx: (d, c2) => bulk(ch(c2), 1, d),
      fromSyx: (msgs) => { const m = msgs.find(isPerf); return m ? Uint8Array.from(parseBulk(m).data) : null; },
      multi: {
        page: 'MIDI channels', label: 'Channels', count: 2, section: (i) => (i ? 'B' : 'A'), partLabel: (i) => (i ? 'Channel B' : 'Channel A'),
        columns: [
          { label: 'Voice', params: ['Voice'], role: 'patch' },
          { label: 'Source', params: ['Source'], role: 'channel' },
          { label: 'Key shift', params: ['Key sft'] },
          { label: 'Attenuation', params: ['Att'] },
        ],
        on: (i, d) => d[60] > 0 || (d[61] ? 1 : 0) === i,
        channels: Array.from({ length: 16 }, (_, c) => [c + 1, `${c + 1} (MIDI)`]),
        note: 'Source 0 plays a channel from the DX5\'s keyboard, 1-16 from that MIDI channel; in single mode only the Single channel plays.',
      },
      // the 64 performance memories (format 2, RAM 6000h; packed CB27, unpacked F999)
      slots: fmemSlots({ label: 'Performance memories', count: 64, name: (d) => perfName(d) }),
      toCommon: perfToCommon,
      fromCommon: (c) => perfFromCommon(c),
    });
    // the 7Dh answer's bytes 10-15, and M tune (sent only: kept from the editor's data)
    const status = (raw, old) => { const d = new Uint8Array(STATUS_SIZE); d.set(parseBulk(raw).data.subarray(10, 16)); d[MTUNE] = old?.length === STATUS_SIZE ? old[MTUNE] : 63; return d; };
    def2.objects.push({
      key: 'system', page: 'System', icon: '⚙', label: 'System status', size: STATUS_SIZE, cols: 3,
      init: () => Uint8Array.from([6, 0, 0, 0x09, 0, 0, 63]), params: statusParams(),
      request: (ctx) => dumpRequest(ch(ctx), 0x7d),
      match: isStatus,
      decode: (raw, ctx) => status(raw, ctx?.data?.system),
      receive: (raw, d) => (isStatus(raw) ? status(raw, d) : null),
      fromSyx: (msgs) => { const m = msgs.find(isStatus); return m ? status(m) : null; },
      sendParam: (p, _v, d, c2) => (p.offset === MTUNE ? paramChange(ch(c2), 1, 0x40, d[MTUNE]) : null),
      note: 'The DX5\'s FUNCTION / MIDI settings as it reports them; Get from device reads them (while System exclu. communication is on). The DX5 cannot take them over MIDI, so they are shown only: change them on its panel (MIDI switch, SUBJOB1-8, M prot). M tune is the other way round: the DX5 takes it but cannot report it. Before Get, the page shows MIDI and System exclu. communication on and M prot off (your usual setting; the DX5 turns it on at power-on).',
    });
  },
});

export const _test = { perfParams, initPerf, sendPerf, perfToCommon, perfFromCommon, isStatus };
export default def;
