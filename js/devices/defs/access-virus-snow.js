// Access Virus TI Snow: the TI's sound engine and SysEx in a smaller unit with its own host OS build
// (vti_snow.bin in the Virus TI Software Suite 5.1.7; host banks re/virusti/fw/snowhost/, Ghidra project
// re/virus/ghidra_snow). Singles, the multi page layout and the parameter messages are the TI's
// (access-virus-ti2.js); what differs, all from the Snow's own host OS (docs/devices/access-virus-snow.md):
//
//   parts            4 (parameter messages and edit-buffer dumps to parts 4-15 are refused: 352E CJNE R7,#04)
//   single banks     banks of 64 sounds, named RAM 1-8 and ROM 1-8 by the screen (display list 68); SysEx keeps
//                    banks of 128: bank 1 = RAM 1 (slots 0-63) + RAM 2 (64-127), ... 4 = RAM 7+8, 5-8 = ROM 1+2 ...
//                    7+8 (slot address 5A52: memory bank 2 + 2 x (bank - 1) + slot / 64). Single requests and bank
//                    requests take banks 1-4 and 5 + the ROM banks (4597); stores 10 01-04 pp (receiver 34FF)
//   multis           64, each holding its 4 part singles (memory banks 0A-0D: 16 multis of 256 + 4 x 512 bytes).
//                    10 / 30 (20h + m) pp = part pp (0-3) of multi m (receiver 34FF: banks 20h-5Fh, slots 0-3;
//                    store 3696); 11 32 mm stores multi mm (0-63; bank 1 is refused, 3791); 31 01 mm / 31 (20h + m)
//                    reads it; 33 01 sends the 64 multis (11 01 mm); 34 (20h + m) sends multi m and its 4 singles
//                    (11 01 m, 10 (20h + m) 00-03), 34 00 the multi edit buffer and the singles of its enabled parts
//                    (11 00 7F, 10 00 pp; part check 0076; request kinds at 3B8D, state table 3216)
//   output selects   the Snow's own lists (117 / 119 / 121) and screen orders (reordering tables 4 / 6 / 7): Out 1,
//                    USB 1-3, then the greyed Out 2 / Out 3; Virus Control's "pr" output parameters
//   remote templates the TI's 32 x 32 records, the name in record 0 (see "remote templates" below)
// Not checked on a Snow (none was connected): validated in an emulator of its OS (tools/virus/snow, check_editor.mjs).

import { readParam } from '../../core/model/memmap.js';
import { pickFiles } from '../../core/ui/dom.js';
import { sysexMessages } from '../../core/midi/smf.js';
import TI, {
  msg, SINGLE_PART, OMNI, MULTI_STORE_LOW, isVirus, cmdOf, singleFrom, multiFrom, upgradeSingle, initSingle, nameOf, multiNameOf,
  setName, slotNumber, collect, singleReceiver, makeTables, multiParams, initMulti, globalParams, initGlobal, tiSigns, snowSigns, longSingles,
  TI_CONNECTION, READ, withDinWarning,
} from './access-virus-ti2.js';
import * as FW from './access-virus-snow-fw.js';
import * as OS from './access-virus-snow-os.js';
import * as TR from './access-virus-snow-translate.js';

const T = makeTables(FW, OS);
export const { PARTS, PART_SINGLES, MULTI_DATA } = TR;
export const MULTIS = 64;
export const PART_BANK = 0x20;
/** Banks of 64 as the Snow's screen names them (display list 68): ids 1-8 RAM 1-8, 9-16 ROM 1-8. */
export const BANKS = Array.from({ length: 16 }, (_, i) => [i + 1, i < 8 ? `RAM ${i + 1}` : `ROM ${i - 7}`]);
export const sysexBank = (id) => 1 + ((id - 1) >> 1);
export const sysexSlot = (id, i) => 64 * ((id - 1) & 1) + i;
const bankLabel = (id) => (id <= 8 ? `RAM ${id}` : `ROM ${id - 8}`);
const slot64 = (i) => String(i + 1).padStart(2, '0');
/** "RAM 3 05" for SysEx bank / slot. */
export const slotText = (sb, slot) => `${bankLabel(2 * (sb - 1) + (slot >> 6) + 1)} ${slot64(slot & 63)}`;
const PAIR_LABEL = (sb) => (sb <= 4 ? `RAM ${2 * sb - 1}+${2 * sb}` : `ROM ${2 * sb - 9}+${2 * sb - 8}`);
const partLabel = (p) => (p === SINGLE_PART ? 'Single mode' : `Part ${p + 1}`);
const req = (ctx, cmd, ...b) => [0xf0, 0x00, 0x20, 0x33, 0x01, (ctx?.deviceId ?? OMNI) & 0x7f, cmd, ...b, 0xf7];
export const snowMsg = {
  arrangementRequest: (ctx, bank = 0) => req(ctx, 0x34, bank),
  multiSlotRequest: (ctx, m) => req(ctx, 0x31, 1, m),
  /** A multi with its 4 part singles into slot m (0-63): 11 32 m, then 10 (20h + m) 00-03. */
  multiStore: (ctx, m, d) => [msg.multi(ctx, MULTI_STORE_LOW, m, d.subarray(0, 256)), ...Array.from({ length: PARTS }, (_, p) => msg.single(ctx, PART_BANK + m, p, partSingle(d, p)))],
  /** The multi edit buffer and the part edit buffers: 11 00 7F, 10 00 00-03. */
  editBuffers: (ctx, d) => [msg.multi(ctx, 0, 0x7f, d.subarray(0, 256)), ...Array.from({ length: PARTS }, (_, p) => msg.single(ctx, 0, p, partSingle(d, p)))],
};
export const partSingle = (d, p) => d.subarray(PART_SINGLES + 512 * p, PART_SINGLES + 512 * (p + 1));
const hasSingle = (d, p) => partSingle(d, p).some((b) => b !== 0);

const unit = { part: SINGLE_PART, template: 0 };

// ------------------------------------------------------------------ multi (256 bytes + the 4 part singles)
export const initSnowMulti = () => {
  const d = initMulti({ parts: PARTS, T, size: MULTI_DATA });
  for (let p = 0; p < PARTS; p++) d.set(initSingle(), PART_SINGLES + 512 * p);
  return d;
};
const partName = (d, p) => (d && d.length >= MULTI_DATA && hasSingle(d, p) ? nameOf(partSingle(d, p)) : undefined);
/**
 * A part's Bank: the TI's list 67 (RAM-A ... ROM-Z, banks of 128) as the value table says, limited by its range
 * routine to min(global 68, 26) + 3; the Snow's start-up (bank 1 481E) sets global 68 to the number of ROM banks with
 * sounds, at most 4, so the screen offers RAM-A ... RAM-D, ROM-A ... ROM-D: the SysEx banks 1-8, each two of the
 * Snow's banks of 64 (the manual's Multi Patch: "Bank A to Z", "Program 0 to 127").
 */
const PART_BANK_LAST = 7;
const SNOW_PAIRS = ['RAM 1+2', 'RAM 3+4', 'RAM 5+6', 'RAM 7+8', 'ROM 1+2', 'ROM 3+4', 'ROM 5+6', 'ROM 7+8'];
export const snowMultiParams = multiParams({ parts: PARTS, T, names: (d) => Array.from({ length: PARTS }, (_, p) => partName(d, p)) })
  .map((p) => (p.label === 'Bank' && p.part != null && p.options
    ? { ...p, max: PART_BANK_LAST, options: p.options.filter(([v]) => v <= PART_BANK_LAST), help: `${p.help ? `${p.help}. ` : ''}Banks of 128 (with Program 0-127): ${p.options.slice(0, PART_BANK_LAST + 1).map(([v, n], i) => `${n} = ${SNOW_PAIRS[i]}`).join(', ')}` }
    : p));
const findMulti = (part, ci) => snowMultiParams.find((p) => p.part === part && p.page === ci);

/** A Snow multi from messages: an 11 and the part singles (10 00 pp or 10 (20h + m) pp). */
export function snowMultiFrom(msgs, base = initSnowMulti()) {
  const m = msgs.find((x) => cmdOf(x) === 0x11);
  const md = m && multiFrom(m);
  if (!md) return null;
  const d = Uint8Array.from(base);
  d.set(md, 0);
  const bank = m[7] === 0 ? 0 : PART_BANK + m[8];
  for (const x of msgs) {
    if (cmdOf(x) !== 0x10 || x[7] !== bank || x[8] >= PARTS) continue;
    const s = singleFrom(x);
    if (s) d.set(bank ? upgradeSingle(s) : s, PART_SINGLES + 512 * x[8]);
  }
  return d;
}

// ------------------------------------------------------------------ remote templates
// The Snow keeps the TI's 32 remote templates of 32 records of 32 bytes (memory page 0Fh, 8000 + 400h x template +
// 20h x record: 5EC8 / 5EF7), but with the template name in record 0 (the TI keeps it in record 16):
//   38 tt 20 / 13 tt 20   record 0's first 17 bytes as they are: the name (16 characters) and byte 16, the channel switch
//                         (read at 5FB5: 1 = the strings' channel messages go out on the global Remote Channel)
//   38 tt kk / 13 tt kk   record kk 1-31 (5EC8 refuses 0): name 10 bytes as they are, then 22 bytes as low / high
//                         nibbles (byte 10 the value range, the OS's knob range type 0-77; byte 11 not read; 12-31 the
//                         MIDI string, FFh = the knob's value, FEh ends it), checksum
// The Snow's panel: 8 analog inputs (scanned at 144D), its knob table in bank 1 (D014 conditions, D079 parameters, D0DE
// functions, D121 soft knob slots, D159 names from display list 45): knob 0 Master Volume, 1 / 2 / 4 the VALUE knobs (soft
// knobs 1-3), 5 Filter 1 Cutoff (Vocoder Center Frequency), 6 Filter 1 Resonance (Filter 1+2), 3 and 7 nothing. No entry
// selects the TI's Remote function (1, record k of the Remote Patch template, 0C1B): in the emulated OS no knob sends a
// record's MIDI string, also in the play mode MIDI REMOTE. The Remote screen shows the names of records 1, 2 and 4 (display
// routines bank 2 B203 / B208 / B20D, one for each VALUE knob). docs/devices/access-virus-snow.md, "Remote templates".
export const TEMPLATE_SIZE = 1024;
export const TEMPLATES = Array.from({ length: 32 }, (_, t) => t);
export const TEMPLATE_RECORDS = Array.from({ length: 31 }, (_, k) => k + 1);
const templateLabel = (tt) => `Remote template ${String(tt).padStart(2, '0')}`;
const hex2 = (b) => b.toString(16).toUpperCase().padStart(2, '0');
const sum7 = (m) => { let s = 0; for (let i = 5; i < m.length; i++) s += m[i]; return s & 0x7f; };
const textAt = (d, at, n) => String.fromCharCode(...Array.from(d.subarray(at, at + n), (b) => (b < 32 || b > 126 ? 32 : b))).trimEnd();
const putText = (d, at, n, s, pad) => { for (let i = 0; i < n; i++) { const c = s.charCodeAt(i); d[at + i] = i < s.length && c >= 32 && c <= 126 ? c : pad; } };
/** The template (1024 bytes) with the records that 13 messages carry for template tt (others keep `base`). */
export function templateFrom(msgs, tt, base = initTemplate()) {
  const d = Uint8Array.from(base);
  for (const m of msgs) {
    if (cmdOf(m) !== 0x13 || m[7] !== tt) continue;
    const kk = m[8];
    if (kk === 0x20 && m.length >= 28) d.set(m.slice(9, 26), 0);
    else if (kk >= 1 && kk < 32 && m.length >= 65) {
      d.set(m.slice(9, 19), 32 * kk);
      for (let i = 0; i < 22; i++) d[32 * kk + 10 + i] = (m[19 + 2 * i] & 15) | ((m[20 + 2 * i] & 15) << 4);
    }
  }
  return d;
}
/** The 13 message for record kk (1-31, or 20h for the name) of template tt, as the Snow sends it (3FC0 / 400D). */
export function templateMessage(ctx, tt, kk, d) {
  const m = [0xf0, 0x00, 0x20, 0x33, 0x01, (ctx?.deviceId ?? OMNI) & 0x7f, 0x13, tt & 0x7f, kk & 0x7f];
  if (kk === 0x20) m.push(...Array.from(d.subarray(0, 17), (x) => x & 0x7f));
  else { m.push(...Array.from(d.subarray(32 * kk, 32 * kk + 10), (x) => x & 0x7f)); for (let i = 0; i < 22; i++) { const b = d[32 * kk + 10 + i]; m.push(b & 15, b >> 4); } }
  m.push(sum7(m), 0xf7);
  return m;
}
/** The 32 messages that write template tt: the name record, then records 1-31. */
export const templateWrite = (ctx, tt, d) => [templateMessage(ctx, tt, 0x20, d), ...TEMPLATE_RECORDS.map((k) => templateMessage(ctx, tt, k, d))];
/** The OS's table of initial records (bank 7 B997, the TI's pattern): record k "Remote " + hex(20h + k), range 0, byte 11 FFh, CC 20h + k with the knob's value; record 0 as that table's first record. */
export function initTemplate() {
  const d = new Uint8Array(TEMPLATE_SIZE);
  for (let k = 0; k < 32; k++) {
    putText(d, 32 * k, 10, `Remote ${hex2(0x20 + k)}`, 0);
    d.set([0x00, 0xff, 0xb0, 0x20 + k, 0xff], 32 * k + 10);
    d.fill(0xfe, 32 * k + 15, 32 * k + 32);
  }
  return d;
}
export const templateNameOf = (d) => textAt(d, 0, 16);
const STATUS_NAMES = { 0x80: 'Note Off', 0x90: 'Note On', 0xa0: 'Poly Pressure', 0xb0: 'Control Change', 0xc0: 'Program Change', 0xd0: 'Channel Pressure', 0xe0: 'Pitch Bend' };
function midiStringText(d, at) {
  const bytes = [];
  for (let i = 0; i < 20 && d[at + i] !== 0xfe; i++) bytes.push(d[at + i]);
  if (!bytes.length) return '(nothing)';
  const raw = bytes.map((b) => (b === 0xff ? '*' : hex2(b))).join(' ');
  const s = bytes[0];
  const what = s >= 0x80 && s < 0xf0 ? `${STATUS_NAMES[s & 0xf0]} ch ${(s & 15) + 1}${(s & 0xf0) === 0xb0 && bytes[1] < 0x80 ? ` CC ${bytes[1]}` : ''}` : s === 0xf0 ? 'SysEx' : '';
  return what ? `${raw} (${what})` : raw;
}
const midiStringInput = (d, at) => { const out = []; for (let i = 0; i < 20 && d[at + i] !== 0xfe; i++) out.push(d[at + i] === 0xff ? '*' : hex2(d[at + i])); return out.join(' '); };
/** "B0 46 *" -> the 20 string bytes (FFh = the knob's value, FEh fills the rest). */
export function parseMidiString(text) {
  const toks = String(text || '').trim() ? String(text).trim().split(/[\s,]+/) : [];
  if (toks.length > 20) throw new Error('A MIDI string holds at most 20 bytes.');
  const bytes = toks.map((x) => {
    if (x === '*') return 0xff;
    if (!/^[0-9a-f]{1,2}$/i.test(x)) throw new Error(`"${x}" is not a hex byte or *.`);
    const b = parseInt(x, 16);
    if (b >= 0xfe) throw new Error('FE and FF are reserved (FF is written *, FE ends the string).');
    return b;
  });
  return [...bytes, ...Array(20 - bytes.length).fill(0xfe)];
}
const knobRangeText = (n) => { const r = OS.KNOB_RANGES[n]; if (!r) return `${n}: not a range type (the Snow ignores the record)`; const [a, b, , name] = r; return `${a}-${b}${n === 77 ? ' switch' : ''}${name ? ` (Virus Control: ${name})` : ''}`; };
/** Virus Control's knob behaviour number -> the OS range type with the same values (as the TI2 editor converts .vrt files). */
const vcBehaviourToOs = (i) => { const n = OS.KNOB_RANGES.findIndex((r) => r[2] === i); return n < 0 ? null : n; };
/** What record k is on the Snow's panel. */
export const RECORD_KNOB = { 1: 'VALUE 1', 2: 'VALUE 2', 4: 'VALUE 3' };
export const recordTitle = (k) => (RECORD_KNOB[k] ? `${RECORD_KNOB[k]} (record ${k})` : `Record ${k}`);
const TEMPLATE_SECTIONS = [['value', 'VALUE knobs', [1, 2, 4]], ['other', 'Other records', TEMPLATE_RECORDS.filter((k) => !RECORD_KNOB[k])]];
function templateParams() {
  const out = [];
  out.push({ key: 't_name', offset: 0, label: 'Name', group: 'Template', section: 'template', min: 0, max: 127, readOnly: true,
    help: 'The template name (16 characters; the Snow keeps it in record 0). Change it with "Rename template..."', dynamic: (d) => ({ options: [[d[0], templateNameOf(d) || '(empty)']] }) });
  out.push({ key: 't_channel', offset: 16, label: 'MIDI channel', group: 'Template', section: 'template', min: 0, max: 127,
    options: [[0, 'As in the MIDI strings'], [1, 'Remote Channel (global)'], ...Array.from({ length: 126 }, (_, i) => [i + 2, `${i + 2} (as in the strings)`])],
    help: 'The channel switch (byte 16 of record 0, read at 5FB5): 1 = channel messages of the strings go out on the global Remote Channel, anything else = on the channel in the string (Virus Control\'s "MIDI Channel Behaviour" writes 0 or 1).' });
  for (const [section, , records] of TEMPLATE_SECTIONS) for (const k of records) {
    const g = recordTitle(k);
    const at = 32 * k;
    const where = RECORD_KNOB[k] ? `The Snow's Remote screen shows this name for the ${RECORD_KNOB[k]} knob.` : 'No knob of the Snow shows or uses it (kept for templates shared with a TI).';
    out.push({ key: `k${k}_name`, offset: at, label: 'Name', group: g, section, min: 0, max: 127, readOnly: true,
      help: `The record's name (10 characters). ${where} Change it with "Edit record..."`, dynamic: (d) => ({ options: [[d[at], textAt(d, at, 10) || '(empty)']] }) });
    out.push({ key: `k${k}_range`, offset: at + 10, label: 'Value range', group: g, section, min: 0, max: 255,
      options: Array.from({ length: 256 }, (_, n) => [n, knobRangeText(n)]),
      help: 'The knob range type (0-77, the TI\'s table, identical in the Snow\'s OS): the values a knob sends over its travel. Kept and sent back as stored.' });
    out.push({ key: `k${k}_vc`, offset: at + 11, label: 'Byte 11', group: g, section, min: 0, max: 255, input: 'number',
      help: 'Not read by the Virus; Virus Control writes 1 (sometimes 0 or 13) in its template files, the OS\'s initial records hold 255 (FFh).' });
    out.push({ key: `k${k}_midi`, offset: at + 12, label: 'MIDI string', group: g, section, min: 0, max: 255, readOnly: true,
      help: 'The MIDI bytes of the record; * (FFh) is the knob\'s value, FEh ends the string. Change it with "Edit record..."', dynamic: (d) => ({ options: [[d[at + 12], midiStringText(d, at + 12)]] }) });
  }
  return out;
}
export const templateParams_ = templateParams();
/** Messages 13 from a file (.syx, or a Virus Control .vrt): the records of the first template in it, for template tt. */
export function templateFromFile(msgs, tt, vcRanges = false) {
  const recs = msgs.filter((m) => cmdOf(m) === 0x13 && m.length > 19);
  if (!recs.length) return null;
  const src = recs[0][7];
  const d = templateFrom(recs.filter((m) => m[7] === src).map((m) => { const c = Uint8Array.from(m); c[7] = tt; return c; }), tt);
  if (vcRanges) for (const k of TEMPLATE_RECORDS) { const n = vcBehaviourToOs(d[32 * k + 10]); if (n !== null) d[32 * k + 10] = n; }
  return d;
}
async function fetchTemplate(api, tt) {
  const got = [];
  for (const kk of [0x20, ...TEMPLATE_RECORDS]) got.push(...await collect(api, msg.remoteTemplateRequest(api.ctx, tt, kk), [0x13], 1, (raw) => raw[7] === tt && raw[8] === kk));
  if (!got.length) throw new Error(`The Virus did not send ${templateLabel(tt).toLowerCase()}.`);
  return templateFrom(got, tt);
}
async function editRecord(api) {
  const pick = await api.form('Edit record', [{ key: 'k', label: 'Record', type: 'select', value: '1', options: TEMPLATE_RECORDS.map((k) => ({ value: String(k), label: recordTitle(k) })) }], 'Next');
  if (!pick) return;
  const k = Number(pick.k);
  const d = Uint8Array.from(api.data);
  const at = 32 * k;
  const r = await api.form(recordTitle(k), [
    { key: 'name', label: 'Name (10 characters)', value: textAt(d, at, 10), maxlength: 10 },
    { key: 'midi', label: 'MIDI string (hex bytes, * = the knob\'s value; at most 20 bytes)', value: midiStringInput(d, at + 12) },
  ], 'OK', 'The editor keeps the change; "Write to the Virus" sends the template.');
  if (!r) return;
  d.set(parseMidiString(r.midi), at + 12);
  putText(d, at, 10, r.name, 32);
  api.setData(d);
  api.refresh();
}
async function renameTemplate(api) {
  const d = Uint8Array.from(api.data);
  const r = await api.form('Rename template', [{ key: 'name', label: 'Name (16 characters)', value: templateNameOf(d), maxlength: 16 }]);
  if (!r) return;
  putText(d, 0, 16, r.name, 32);
  api.setData(d);
  api.refresh();
}
async function importVrt(api) {
  const files = await pickFiles('.vrt,.syx', false);
  if (!files?.length) return;
  const d = templateFromFile(sysexMessages(new Uint8Array(await files[0].arrayBuffer())), unit.template, true);
  if (!d) { api.toast('No remote template records (13 tt kk) in that file.', 'warn'); return; }
  api.setData(d);
  api.refresh();
  api.toast('Loaded into the editor (records 1-31 and the name; knob behaviours converted to the OS range types). "Write to the Virus" sends it.', 'info');
}
async function writeTemplate(api) {
  const tt = unit.template;
  const ok = await api.confirm(`Write ${templateLabel(tt).toLowerCase()}?`, `This replaces ${templateLabel(tt).toLowerCase()} ("${templateNameOf(api.data)}") in the Snow's template memory with the name and the 31 records shown. Use Export .syx (after Get from device) first to keep the old one.`);
  if (!ok) return;
  api.send(templateWrite(api.ctx, tt, api.data));
  api.toast(`${templateLabel(tt)}: 32 records queued (about 5 s).`, 'info');
}

// ------------------------------------------------------------------ device I/O
async function fetchSingle(api, sb, slot) {
  const m = await collect(api, msg.singleRequest(api.ctx, sb, slot), [0x10], 1, (raw) => raw[7] === sb && raw[8] === slot);
  const d = m[0] && singleFrom(m[0]);
  if (!d) throw new Error(`The Virus did not send ${sb ? slotText(sb, slot) : `the ${partLabel(slot)} edit buffer`}.`);
  return sb ? upgradeSingle(d) : d; // slots send older sounds unconverted; edit buffers hold them converted
}
/** 34 bb: the multi edit buffer (bb 0) or stored multi m (bb 20h + m) with its part singles (up to 5 dumps). */
async function fetchArrangement(api, bank) {
  const m = await collect(api, snowMsg.arrangementRequest(api.ctx, bank), [0x10, 0x11], 1 + PARTS,
    (raw) => (raw[6] === 0x11 ? (bank ? raw[7] === 1 && raw[8] === bank - PART_BANK : raw[7] === 0) : raw[7] === bank && raw[8] < PARTS));
  const multi = m.find((x) => cmdOf(x) === 0x11);
  if (!multi) throw new Error(`The Virus did not send ${bank ? `multi ${slotNumber(bank - PART_BANK)}` : 'its multi edit buffer'}.`);
  const d = snowMultiFrom(m); // 11 01 m comes with 10 (20h + m) pp, 11 00 7F with 10 00 pp
  if (!bank) {
    // 34 00 leaves out the parts that are switched off (the part check 0076 tests Part enable): read those one by one
    for (let p = 0; p < PARTS; p++) if (!m.some((x) => cmdOf(x) === 0x10 && x[8] === p)) d.set(await fetchSingle(api, 0, p), PART_SINGLES + 512 * p);
  }
  return d;
}
function scanSingles(api, id, onName) {
  const sb = sysexBank(id);
  const half = (id - 1) & 1;
  return collect(api, msg.singleBankRequest(api.ctx, sb), [0x10], 128, (raw) => raw[7] === sb, (x) => { if (x[8] >> 6 === half) onName(x[8] & 63, nameOf(singleFrom(x))); });
}
const scanMultis = (api, _bank, onName) => collect(api, msg.multiBankRequest(api.ctx, 1), [0x11], MULTIS, (raw) => raw[7] === 1, (x) => onName(x[8], multiNameOf(multiFrom(x))));
const PAGES = [0x70, 0x71, 0x6e, 0x6f];
const sendSingleParam = (ctx, offset, value) => msg.param(ctx, PAGES[offset >> 7], unit.part, offset & 127, value);

function describe(raw) {
  if (!isVirus(raw)) return null;
  const c = raw[6];
  if (c === 0x10 && raw.length > 250) {
    const where = raw[7] === 0 ? `edit buffer (${partLabel(raw[8])})` : raw[7] >= PART_BANK ? `multi ${slotNumber(raw[7] - PART_BANK)} part ${raw[8] + 1}` : slotText(raw[7], raw[8]);
    return `Virus Snow single ${where} "${nameOf(singleFrom(raw))}"`;
  }
  if (c === 0x11 && raw.length > 250) return `Virus Snow multi ${raw[7] === 0 ? 'edit buffer' : slotNumber(raw[8])} "${multiNameOf(multiFrom(raw))}"`;
  if (c === 0x34) return `Virus Snow arrangement request (${raw[7] ? `multi ${slotNumber(raw[7] - PART_BANK)}` : 'edit buffer'})`;
  if (c === 0x13 && raw.length > 19) return `Virus Snow ${templateLabel(raw[7]).toLowerCase()} ${raw[8] === 0x20 ? 'name' : `record ${raw[8]}`}`;
  return TI.describe(raw);
}

// Messages the Head Library reads (singles and multis that parse); requests are 30-3B. A file read without a device hint
// goes to the Snow when it holds part singles of multis 16-63 (banks 30h-5Fh), to the TI when it holds what only a TI
// has (ROM banks past 8, parts 4-15, multis 64-127).
const recognise = (m) => (cmdOf(m) === 0x10 && !!singleFrom(m)) || (cmdOf(m) === 0x11 && !!multiFrom(m));
const isRequest = (m) => cmdOf(m) >= 0x30 && cmdOf(m) <= 0x3b;
const prefer = (msgs) => 1 + longSingles(msgs) + (snowSigns(msgs) ? 0.5 : 0) - (tiSigns(msgs) ? 0.5 : 0);

function libraryItems(msgs) {
  const items = [];
  const used = new Set();
  msgs.forEach((m, i) => {
    if (cmdOf(m) !== 0x11) return;
    const bank = m[7] === 0 ? 0 : PART_BANK + m[8];
    const parts = msgs.filter((x, j) => { const ok = cmdOf(x) === 0x10 && x[7] === bank && x[8] < PARTS && (bank || j > i); if (ok) used.add(x); return ok; });
    items.push({ key: `m${m[7]}:${m[8]}:${i}`, label: m[7] ? `Multi ${slotNumber(m[8])}` : 'Multi edit buffer', name: multiNameOf(multiFrom(m)), object: 'multi', msgs: [m, ...parts.slice(0, PARTS)] });
  });
  msgs.forEach((m, i) => {
    if (cmdOf(m) !== 0x10 || used.has(m)) return;
    const d = singleFrom(m);
    // a part single of a stored multi without its multi in the file: kept as a single of its own
    const label = m[7] >= PART_BANK ? `Multi ${slotNumber(m[7] - PART_BANK)} part ${m[8] + 1}` : m[7] ? slotText(m[7], m[8]) : `Single edit buffer (${partLabel(m[8])})`;
    if (d) items.push({ key: `s${m[7]}:${m[8]}:${i}`, label, name: nameOf(d), object: 'single', msgs: [m] });
  });
  // remote template records (13 tt kk): one item per template
  const templates = new Map();
  for (const m of msgs) if (cmdOf(m) === 0x13 && m.length > 19) { if (!templates.has(m[7])) templates.set(m[7], []); templates.get(m[7]).push(m); }
  for (const [tt, recs] of templates) {
    const data = templateFrom(recs, tt);
    items.push({ key: `t${tt}`, label: templateLabel(tt), name: templateNameOf(data), object: 'setup', data, msgs: recs });
  }
  return items;
}

/** The Snow as its host OS answers (banks, slots and refusals as traced; docs/devices/access-virus-snow.md). */
function simulate() {
  const named = (d, s) => { setName(d, 240, s); return d; };
  const singles = new Map();
  for (let sb = 1; sb <= 8; sb++) for (let i = 0; i < 128; i++) singles.set(`${sb}:${i}`, named(initSingle(), slotText(sb, i).replace(' ', '')));
  const multis = Array.from({ length: MULTIS }, (_, m) => { const d = initSnowMulti(); setName(d, 4, `Multi ${slotNumber(m)}`); return d; });
  const s = { single: initSingle(), multi: initSnowMulti(), global: initGlobal(T), singles, multis };
  const ctx = { deviceId: 0x00 };
  const buf = (p) => (p === SINGLE_PART ? s.single : partSingle(s.multi, p));
  const okPart = (p) => p === SINGLE_PART || p < PARTS;
  return {
    state: s,
    handle(raw) {
      const d = Array.from(raw);
      if (d[0] !== 0xf0) return [];
      if (!isVirus(d)) return null;
      const [c, b, p] = [d[6], d[7], d[8]];
      const inMulti = b >= PART_BANK && b < 0x60;
      switch (c) {
        case 0x30:
          if (b === 0) return okPart(p) ? [msg.single(ctx, 0, p, buf(p))] : [];
          if (inMulti) return p < PARTS ? [msg.single(ctx, b, p, partSingle(multis[b - PART_BANK], p))] : [];
          return singles.has(`${b}:${p}`) ? [msg.single(ctx, b, p, singles.get(`${b}:${p}`))] : [];
        case 0x31:
          if (b === 0) return [msg.multi(ctx, 0, 0x7f, s.multi)];
          if (b === 1 && p < MULTIS) return [msg.multi(ctx, 1, p, multis[p])];
          return inMulti ? [msg.multi(ctx, 1, b - PART_BANK, multis[b - PART_BANK])] : [];
        case 0x32:
          if (inMulti) return Array.from({ length: PARTS }, (_, i) => msg.single(ctx, b, i, partSingle(multis[b - PART_BANK], i)));
          return singles.has(`${b}:0`) ? Array.from({ length: 128 }, (_, i) => msg.single(ctx, b, i, singles.get(`${b}:${i}`))) : [];
        case 0x33: return b === 1 ? multis.map((m, i) => msg.multi(ctx, 1, i, m)) : [];
        case 0x34:
          if (b === 0) return snowMsg.editBuffers(ctx, s.multi);
          return inMulti ? [msg.multi(ctx, 1, b - PART_BANK, multis[b - PART_BANK]), ...Array.from({ length: PARTS }, (_, i) => msg.single(ctx, b, i, partSingle(multis[b - PART_BANK], i)))] : [];
        case 0x10: {
          const data = singleFrom(Uint8Array.from(d));
          if (!data) return [];
          if (b === 0 && okPart(p)) buf(p).set(data);
          else if (b >= 1 && b <= 4) singles.get(`${b}:${p}`)?.set(data);
          else if (inMulti && p < PARTS) multis[b - PART_BANK].set(data, PART_SINGLES + 512 * p);
          return [];
        }
        case 0x11: {
          const data = multiFrom(Uint8Array.from(d));
          if (data && b === 0) s.multi.set(data, 0);
          else if (data && b === MULTI_STORE_LOW && p < MULTIS) multis[p].set(data, 0); // bank 1 is refused (3791)
          return [];
        }
        case 0x70: case 0x71: case 0x6e: case 0x6f: if (okPart(b)) buf(b)[PAGES.indexOf(c) * 128 + p] = d[9]; return [];
        case 0x72:
          if (b >= PARTS && p >= 32) return [];
          if (p >= 72 && p <= 78) { const at = 240 + b; s.multi[at] = (s.multi[at] & ~(1 << (p - 72))) | ((d[9] & 1) << (p - 72)); } else if (p >= 32) s.multi[32 + 16 * (p - 32) + b] = d[9]; else s.multi[p] = d[9];
          return [];
        case 0x73: s.global[p] = d[9]; return [];
        default: return [];
      }
    },
  };
}

// ------------------------------------------------------------------ definition
const [tiSingle, , tiGlobal] = TI.objects;
const PART_TARGET = {
  label: 'Edit buffer', title: 'Which edit buffer the page reads and edits: the single of single mode, or one of the 4 parts of the multi',
  options: () => [[SINGLE_PART, 'Single mode'], ...Array.from({ length: PARTS }, (_, i) => [i, `Multi part ${i + 1}`])],
  value: () => unit.part, set: (v) => { unit.part = Number(v); },
};
const partSections = Array.from({ length: PARTS }, (_, i) => ({ key: `part${i}`, label: `Part ${i + 1}` }));
// Globals as the emulated Snow OS keeps them (docs/devices/access-virus-snow.md, "Emulator check"): page F 10-12 move the
// soft knobs (handler 1433) and are not stored; the cable numbers 58-60 are kept only in USB MIDI mode (handler A828:
// over DIN the OS keeps 1)
const SOFT_VALUE = { 10: 1, 11: 2, 12: 3 };
const snowGlobalParams = globalParams(T).map((p) => {
  if (SOFT_VALUE[p.offset]) return { ...p, label: `Soft knob ${SOFT_VALUE[p.offset]} value`, help: `Turns soft knob ${SOFT_VALUE[p.offset]} (a VALUE knob) as if moved: the Snow applies it to the knob's destination and keeps no setting here (page F ${p.offset})` };
  if (p.offset >= 58 && p.offset <= 60) return { ...p, help: `${p.help ? `${p.help}. ` : ''}Kept only while the Snow is in USB MIDI mode (connected to a computer); sent over DIN it keeps 1` };
  return p;
});

const DEF = {
  model: 'Virus TI Snow',
  coverage: 'Edits the Virus TI Snow\'s singles, multis, global settings and remote templates. Built from the Snow\'s own system software and Virus Control\'s description of it, and checked against that system software run in an emulator (not on a Snow). Singles have the TI\'s 388 parameters with the screen\'s value lists; the multi has 4 parts with the singles they hold, and a MIDI channels page; the global settings can be sent but not read. RAM 1-8 and ROM 1-8 single banks of 64 with their names, the 64 multis with their part singles, Store to RAM, the 32 remote templates, the Branch Library and Head Library. Output selects show the Snow\'s own lists and order (Out 1, USB 1-3, then the greyed Out 2 / Out 3).',
  sysex: { manufacturer: [0x00, 0x20, 0x33], model: 0x01, deviceIdDefault: OMNI },
  minGap: 20,
  // USB and DIN as on the TI (the Snow's host build has the same routing: USB MIDI mode is bit 25h, set by the global 82
  // handler at bank 2 A839 and cleared at 12E5 / 61F3; the MIDI In receive at 2A5D passes it to USB while it is set;
  // reproduced in the emulator, tools/virus/snow)
  ...TI_CONNECTION,
  describe,
  simulate,
  libraryItems,
  recognise,
  isRequest,
  isOwn: (m) => isVirus(m),
  prefer,
  // Branch Library send-back: the Snow sends its multis as 11 01 m (33 01, 34 20h + m) but refuses bank 1 for a store
  // (3791) and stores 11 32 m (checked in the emulated OS: a complete dump sent back restores the multis only so)
  rewriteOnSend: (m) => (cmdOf(m) === 0x11 && m[7] === 1 && m[8] < MULTIS && multiFrom(m) ? [msg.multi({ deviceId: m[5] }, MULTI_STORE_LOW, m[8], multiFrom(m))] : null),
  // ROM singles (10 05 and up: stores take banks 1-4 only, receiver 34FF) are left out, as on the TI
  skipOnSend: (m) => (cmdOf(m) === 0x10 && m[7] >= 5 ? 'ROM singles (the Virus cannot write its ROM banks)' : null),
  objects: [
    withDinWarning({
      ...tiSingle,
      fetch: (api) => fetchSingle(api, 0, unit.part),
      target: PART_TARGET,
      sendParam: (p, _v, data, ctx) => sendSingleParam(ctx, p.offset, data[p.offset]),
      receive: singleReceiver(() => unit.part),
      note: 'Each change is sent at once to the edit buffer chosen above (single mode or one of the 4 parts). Store writes the single into a RAM slot.',
      sendAll: { label: 'Send to Virus', title: 'Send the whole single into the chosen edit buffer', needs: 'sysex', build: (data, ctx) => msg.single(ctx, 0, unit.part, data) },
      toCommon: (d) => TR.singleToCommon(d),
      fromCommon: (c, base) => TR.singleFromCommon(c, base),
      slots: {
        label: 'Singles', banks: BANKS, count: 64, needs: READ, recallNeeds: READ, storeNeeds: 'sysex',
        slotLabel: (bank, i) => `${bankLabel(bank)} ${slot64(i)}`, name: nameOf,
        fetch: (api, bank, i) => fetchSingle(api, sysexBank(bank), sysexSlot(bank, i)),
        play: async (api, bank, i) => { const d = await fetchSingle(api, sysexBank(bank), sysexSlot(bank, i)); api.send(msg.single(api.ctx, 0, unit.part, d)); },
        scanBank: scanSingles, namesOnOpen: true,
        store: (bank, i, ctx, data) => msg.single(ctx, sysexBank(bank), sysexSlot(bank, i), data),
        writable: (bank) => bank >= 1 && bank <= 8,
        note: (bank) => `The Snow sends its banks in pairs (${PAIR_LABEL(sysexBank(bank))}): Read names reads both (about two minutes) and shows this one's 64. Play reads the single and sends it into the edit buffer chosen above.${bank > 8 ? ' ROM banks cannot be written.' : ' Store writes into this RAM slot (MIDI Dump RX Enable: the other settings force the bank or keep the sound in the edit buffer).'}`,
      },
    }),
    withDinWarning({
      key: 'multi', page: 'Multi', icon: '▦', label: 'Multi', size: MULTI_DATA, autoLoad: false, needs: READ,
      init: () => initSnowMulti(), params: snowMultiParams, name: multiNameOf, cols: 3,
      fetch: (api) => fetchArrangement(api, 0),
      sections: [{ key: 'common', label: 'Common' }, ...partSections, { key: 'reserved', label: 'Reserved bytes' }],
      groupInfo: { 'Reserved bytes': { note: 'Multi values that are not settings on the Snow, and the places of parts 5-16 (the Snow has 4 parts and ignores changes for the others). Kept so a backup restores exactly.', table: true, wide: true } },
      sendParam: (p, _v, data, ctx) => (p.part === undefined ? msg.param(ctx, 0x72, 0, p.offset, data[p.offset]) : msg.param(ctx, 0x72, p.part, p.page, readParam(data, p))),
      note: 'A Snow multi holds its 4 part singles: Get from device reads the multi being played with its part singles, and a slot reads a stored multi with its singles. Each change here is sent at once; edit the part sounds on the Single page (Edit buffer: Multi part n). A multi sent into the edit buffer gets its parts\' Bank and Patch set to 0 by the Snow (its singles come with it).',
      sendAll: { label: 'Send to Virus', title: 'Send the multi and its 4 part singles into the Snow\'s edit buffers', needs: 'sysex', build: (data, ctx) => snowMsg.editBuffers(ctx, data) },
      toSyx: (data, ctx) => snowMsg.editBuffers(ctx, data),
      fromSyx: (msgs) => snowMultiFrom(msgs),
      toCommon: (d) => TR.multiToCommon(d),
      fromCommon: (c, base) => TR.multiFromCommon(c, base),
      setName: (d, name) => setName(d, 4, name),
      multi: {
        page: 'MIDI channels', label: 'Parts', count: PARTS, section: (i) => `part${i}`, partLabel: (i) => `Part ${i + 1}`,
        columns: [
          { label: 'Sound', params: ['Sound'], role: 'patch' },
          { label: 'Bank / patch', params: ['Bank', 'Patch'] },
          { label: 'MIDI channel', params: ['MIDI channel'], role: 'channel' },
          { label: 'On', params: ['Part enable'], role: 'on' },
          { label: 'Volume', params: ['Patch Volume'] },
          { label: 'Pan', params: ['Panorama'] },
          { label: 'Key range', params: ['Low Key', 'High Key'] },
          { label: 'Transpose', params: ['Part Transpose'] },
        ],
        on: (i, d) => readParam(d, findMulti(i, 72)) === 1,
        note: 'The Snow plays 4 parts, each with its own single (Sound) on its MIDI channel; Part enable switches it on. Get from device reads the multi and the part singles. Changes go to the multi edit buffer; store the multi to keep them.',
      },
      slots: {
        label: 'Multis', banks: [[1, 'Multis']], count: MULTIS, needs: READ, storeNeeds: 'sysex',
        slotLabel: (_bank, i) => slotNumber(i), name: multiNameOf,
        fetch: (api, _bank, i) => fetchArrangement(api, PART_BANK + i),
        scanBank: scanMultis, namesOnOpen: true,
        store: (_bank, i, ctx, data) => snowMsg.multiStore(ctx, i, data),
        writable: () => true,
        note: () => 'Read names reads the 64 multis (about one a second). A slot reads the multi with its 4 singles. Store writes the multi and its 4 singles (MIDI Dump RX Enable).',
      },
    }),
    withDinWarning({
      ...tiGlobal,
      init: () => initGlobal(T), params: snowGlobalParams,
      note: 'The Snow cannot send its global settings, so the page shows the factory defaults (as Virus Control has them) until you change them here; each change is sent at once. Memory Protect is shown Disabled.',
    }),
    withDinWarning({
      // key 'setup': the remote templates are device settings, not sounds (no Head Library translator)
      key: 'setup', page: 'Remote templates', icon: '◎', label: 'Remote template', size: TEMPLATE_SIZE, autoLoad: false, notLive: true, needs: READ,
      init: () => initTemplate(), params: templateParams_, name: templateNameOf, cols: 4,
      fetch: (api) => fetchTemplate(api, unit.template),
      target: {
        label: 'Template', title: 'Which of the 32 remote templates to read (the global Remote Patch chooses the one Remote mode uses)',
        options: () => TEMPLATES.map((tt) => [tt, templateLabel(tt)]), value: () => unit.template, set: (v) => { unit.template = Number(v); },
      },
      sections: [{ key: 'template', label: 'Template' }, ...TEMPLATE_SECTIONS.map(([key, label]) => ({ key, label }))],
      note: 'The Snow keeps 32 remote templates in the TI\'s format (a name and 31 records, each with a name, value range and MIDI string). Its Remote screen shows the names of the records of the three VALUE knobs; its own knobs do not send the records\' MIDI strings. Get from device reads the chosen template (a few seconds); "Write to the Virus" sends it back.',
      toSyx: (d, ctx) => templateWrite(ctx, unit.template, d),
      fromSyx: (msgs) => templateFromFile(msgs, unit.template),
      actions: [
        { label: 'Edit record...', title: 'Change a record\'s name and MIDI string (the value range and byte 11 are changed in the cards)', run: (api) => editRecord(api) },
        { label: 'Rename template...', title: 'Change the template name (16 characters)', run: (api) => renameTemplate(api) },
        { label: 'Import .vrt...', title: 'Load a Virus Control remote template file (*.vrt): its name and records 1-31; knob behaviours converted to the Virus\'s own range types', run: (api) => importVrt(api) },
        { label: 'Write to the Virus', title: 'Send the name and the 31 records into the chosen template on the Snow', needs: 'sysex', run: (api) => writeTemplate(api) },
      ],
    }),
  ],
  // Each step ends as soon as its dumps are in (expect); one dump a second (the OS's own pace, as on the TI; the same in
  // the emulated Snow OS). ROM banks: optional, ticked.
  fullDump: [
    { request: 'Single edit buffer', expect: 1, timeout: 3000, seconds: 1 },
    // the multi edit buffer and all 4 part buffers (34 00 would leave out the parts switched off)
    { request: 'Multi edit buffer', expect: 1, timeout: 3000, seconds: 1 },
    ...Array.from({ length: PARTS }, (_, i) => ({ request: `Part ${i + 1} single`, expect: 1, timeout: 3000, seconds: 1 })),
    ...[1, 2, 3, 4].map((sb) => ({ request: `${PAIR_LABEL(sb)} singles`, expect: 128, timeout: 20000, seconds: 128 })),
    { request: 'Multis', expect: MULTIS, timeout: 20000, seconds: MULTIS },
    ...Array.from({ length: MULTIS }, (_, m) => ({ label: `Multi ${slotNumber(m)} with its singles`, bytes: (ctx) => snowMsg.arrangementRequest(ctx, PART_BANK + m), expect: 1 + PARTS, timeout: 9000, quiet: 1500, seconds: 1 + PARTS })),
    ...TEMPLATES.flatMap((tt) => [0x20, ...TEMPLATE_RECORDS].map((kk) => ({ label: `${templateLabel(tt)} ${kk === 0x20 ? 'name' : `record ${kk}`}`, bytes: (ctx) => msg.remoteTemplateRequest(ctx, tt, kk), expect: 1, timeout: 1500, quiet: 200, seconds: 0.13, group: 'the 32 remote templates (one request per record)', accept: (raw) => cmdOf(raw) === 0x13 && raw[7] === tt && raw[8] === kk }))),
    ...[5, 6, 7, 8].map((sb) => ({ request: `${PAIR_LABEL(sb)} singles`, expect: 128, timeout: 20000, seconds: 128, group: 'ROM banks 1-8 (the factory sounds)', optional: true })),
  ],
  requests: [
    { label: 'Single edit buffer', bytes: (ctx) => msg.singleRequest(ctx, 0, SINGLE_PART) },
    ...Array.from({ length: PARTS }, (_, i) => ({ label: `Part ${i + 1} single`, bytes: (ctx) => msg.singleRequest(ctx, 0, i) })),
    { label: 'Multi edit buffer', bytes: (ctx) => msg.multiRequest(ctx, 0, 0) },
    { label: 'Multi edit buffer and part singles', bytes: (ctx) => snowMsg.arrangementRequest(ctx, 0) },
    ...[1, 2, 3, 4, 5, 6, 7, 8].map((sb) => ({ label: `${PAIR_LABEL(sb)} singles`, bytes: (ctx) => msg.singleBankRequest(ctx, sb) })),
    { label: 'Multis', bytes: (ctx) => msg.multiBankRequest(ctx, 1) },
    ...TEMPLATES.map((tt) => ({ label: `${templateLabel(tt)} name`, bytes: (ctx) => msg.remoteTemplateRequest(ctx, tt, 0x20) })),
  ],
};

export default DEF;
export const _test = { unit, T, findMulti, snowGlobalParams };
