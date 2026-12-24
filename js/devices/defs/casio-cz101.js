// Casio CZ-101 (1984) and CZ-1000 (the same instrument with full-size keys): phase-distortion synthesizers, 8 voices of
// one line or 4 of two, 16 presets, 16 internal tones and 16 on a RAM cartridge.
//
// Everything here comes from the CZ-101 OS, Version II (uPD7811, 32 KB; re/casio), read and run in an emulator
// (tools/casio/cz101_machine.mjs); docs/devices/casio-cz101.md. The tone itself is in casio-cz-tone.js.
//
// - SysEx (receiver 0x2FDF, commands 0x3385): `F0 44 00 00 7n`, n the unit's basic channel, then
//     10 pp 7n 31 F7        asks for tone pp: `F0 44 00 00 7n 30 <128 bytes as 256 nibbles, low first> F7`
//     20 pp <256 nibbles> F7  stores tone pp, answered with `F0 44 00 00 7n 30 F7`; nothing at all is answered (and
//                           nothing stored) with Memory Protect on, or for a preset
//     19 00 7n 31 F7        the program selected, and portamento / vibrato on
//     40 / 41 / 42 dd F7    bend range, key transpose, tone mix
//   pp: 00-0F presets, 20-2F internal, 40-4F cartridge, 60 the tone being edited (what sounds). The handshake bytes
//   (7n 31) may be sent in the same message, so each exchange is one message here.
// - The unit takes 256 bytes ahead of its work and shows DATA FULL! past that: about 85 ms for a tone on the wire and
//   up to 60 ms more to take it in, hence the 100 ms after each tone.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import { TONE_SIZE, TONE_PARAMS, TONE_SECTIONS, TONE_LAYOUT, TONE_GROUPINFO, LINES, fixDirections, initTone, toneToCommon, toneFromCommon } from './casio-cz-tone.js';

export const EDIT = 0x60;
/** The slot banks and the program numbers their tones start at (the same in SysEx and in program changes). */
export const BANKS = [[0x20, 'Internal'], [0x00, 'Preset'], [0x40, 'Cartridge']];
/** The presets as the display names them (0x55DC). Internal and cartridge tones have no names. */
export const PRESET_NAMES = ['BRASS ENS.1', 'TRUMPET', 'VIOLIN', 'STRING ENS.1', 'ELEC.PIANO', 'ELEC.ORGAN', 'FLUTE', 'SYNTH.BASS', 'BRASS ENS.2', 'VIBRAPHONE', 'CRISPY XYLOPHONE', 'SYNTH.STRINGS', 'FAIRY TALE', 'ACCORDION', 'WHISTLE', 'PERCUSSION'];
const two = (n) => String(n).padStart(2, '0');
export const toneLabel = (pp) => (pp === EDIT ? 'edit buffer' : pp < 0x10 ? `Preset ${two(pp + 1)} ${PRESET_NAMES[pp]}` : `${pp < 0x40 ? 'Internal' : 'Cartridge'} ${two((pp & 15) + 1)}`);
export const PROGRAMS = [0x20, 0x00, 0x40].flatMap((b) => Array.from({ length: 16 }, (_, i) => [b + i, toneLabel(b + i)]));

// ------------------------------------------------------------------ messages
const head = (ch) => [0xf0, 0x44, 0x00, 0x00, 0x70 | (ch & 15)];
const chOf = (ctx) => (ctx?.channel ?? 0) & 15;
export const requestTone = (ch, pp) => [...head(ch), 0x10, pp, 0x70 | (ch & 15), 0x31, 0xf7];
export const storeTone = (ch, pp, d) => { const out = [...head(ch), 0x20, pp]; for (let k = 0; k < TONE_SIZE; k++) out.push(d[k] & 15, d[k] >> 4); out.push(0xf7); return out; };
export const requestStatus = (ch) => [...head(ch), 0x19, 0x00, 0x70 | (ch & 15), 0x31, 0xf7];
export const setting = (ch, cmd, v) => [...head(ch), cmd, v & 0x7f, 0xf7];
const isCz = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x44 && raw[2] === 0 && raw[3] === 0 && (raw[4] & 0xf0) === 0x70;
const nibbles = (raw, from) => raw.length === from + 257 && raw[raw.length - 1] === 0xf7 && raw.subarray(from, from + 256).every((x) => x < 16);
/** The unit's answer to a tone request (it does not say which tone). */
export const isToneReply = (raw) => isCz(raw) && raw[5] === 0x30 && nibbles(Uint8Array.from(raw), 6);
/** A tone message that stores into a location. */
export const isToneStore = (raw) => isCz(raw) && raw[5] === 0x20 && nibbles(Uint8Array.from(raw), 7);
export const isAck = (raw) => isCz(raw) && raw.length === 7 && raw[5] === 0x30;
export const isStatus = (raw) => isCz(raw) && raw.length === 9 && raw[5] === 0x30;
/** {pp, data}; pp null for a reply. */
export function decodeTone(raw) {
  const from = isToneReply(raw) ? 6 : isToneStore(raw) ? 7 : 0;
  if (!from) throw new Error('Not a CZ tone message.');
  return { pp: from === 7 ? raw[6] : null, data: Uint8Array.from({ length: TONE_SIZE }, (_, k) => raw[from + 2 * k] | (raw[from + 1 + 2 * k] << 4)) };
}
/** An empty cartridge socket reads as FF. */
const isBlank = (d) => d.every((x) => x === 0xff);

// ------------------------------------------------------------------ the settings that MIDI can set
// The unit reports only the program and the two switches (command 19): the rest is kept by the editor.
export const PLAY_SIZE = 14;
const B = { mode: 0, prog: 1, mixTone: 5, mixLevel: 6, bend: 7, key: 8, tune: 9, portOn: 10, portTime: 11, vib: 12, local: 13 };
const initPlay = () => Uint8Array.of(0, 0x20, 0x21, 0x22, 0x23, 0x21, 5, 3, 5, 0x40, 0, 30, 0, 1);
const KEYS = ['G', 'Ab', 'A', 'Bb', 'B', 'C', 'C#', 'D', 'Eb', 'E', 'F', 'F#'];
const onOff = [[0, 'Off'], [1, 'On']];
const progParam = (extra) => ({ size: 1, options: PROGRAMS, ...extra });
const PLAY_PARAMS = [
  { key: 'mode', label: 'Mode', group: 'Mode', section: 'common', offset: B.mode, size: 1, options: [[0, 'Normal'], [1, 'Tone Mix'], [2, 'Solo']],
    help: 'Normal: one tone. Tone Mix: a second tone sounds with it. Solo: four one-note parts, each with its tone, on four channels from the basic channel up.' },
  progParam({ key: 'mixTone', label: 'Second tone', group: 'Mode', section: 'common', offset: B.mixTone, dynamic: (d) => ({ hidden: d[B.mode] !== 1 }) }),
  { key: 'mixLevel', label: 'Second level', group: 'Mode', section: 'common', offset: B.mixLevel, size: 1, min: 1, max: 9, dynamic: (d) => ({ hidden: d[B.mode] !== 1 }) },
  { key: 'key', label: 'Key Transpose', group: 'Pitch', section: 'common', offset: B.key, size: 1, options: KEYS.map((n, i) => [i, i === 5 ? 'C (0)' : `${n} (${i > 5 ? '+' : ''}${i - 5})`]) },
  { key: 'tune', label: 'Master Tune', group: 'Pitch', section: 'common', offset: B.tune, size: 1, min: 0, max: 127, bias: 0, format: (v) => (v > 64 ? `+${v - 64}` : String(v - 64)), help: 'CC 6.' },
  { key: 'bend', label: 'Bend Range', group: 'Pitch', section: 'common', offset: B.bend, size: 1, min: 0, max: 12, help: 'Semitones.' },
  { key: 'portOn', label: 'Portamento', group: 'Play', section: 'common', offset: B.portOn, size: 1, options: onOff, control: 'switch', help: 'CC 65.' },
  { key: 'portTime', label: 'Portamento Time', group: 'Play', section: 'common', offset: B.portTime, size: 1, min: 0, max: 99, help: 'CC 5.' },
  { key: 'vib', label: 'Vibrato', group: 'Play', section: 'common', offset: B.vib, size: 1, options: onOff, control: 'switch', help: 'CC 1: the mod wheel message switches it.' },
  { key: 'local', label: 'Keyboard (Local)', group: 'Play', section: 'common', offset: B.local, size: 1, options: onOff, control: 'switch', help: 'CC 122. Off: the keyboard plays MIDI only.' },
  ...[0, 1, 2, 3].flatMap((i) => [
    progParam({ key: `prog${i}`, label: 'Tone', group: `Part ${i + 1}`, section: `p${i + 1}`, offset: B.prog + i, help: i ? 'Plays in Solo mode only.' : 'The tone selected; in Solo mode the tone of part 1.' }),
    { key: `ch${i}`, label: 'Channel', group: `Part ${i + 1}`, section: `p${i + 1}`, offset: 0, size: 1, readOnly: true, options: Array.from({ length: 19 }, (_, c) => [c, c < 16 ? String(c + 1) : 'None']),
      get: () => i, set: () => {}, dynamic: (d, ctx) => { const base = chOf(ctx); const label = base + i < 16 ? String(base + i + 1) : 'None (past 16)'; return { options: [[i, label]] }; },
      help: 'Follows the basic channel, which only the unit\'s MIDI button sets.' },
  ]),
];
const pc = (ch, pp) => [0xc0 | (ch & 15), pp];
/** The messages that put the unit into a mode with its tones. */
export function modeMessages(d, ch) {
  const off = [[0xb0 | ch, 127, 0], setting(ch, 0x42, 0)]; // Solo off, Tone Mix off
  if (d[B.mode] === 0) return [...off, pc(ch, d[B.prog])];
  if (d[B.mode] === 1) return [...off, pc(ch, d[B.prog]), setting(ch, 0x42, 0x40 | d[B.mixLevel]), pc(ch, d[B.mixTone])];
  return [...off, [0xb0 | ch, 126, 4], ...[0, 1, 2, 3].filter((i) => ch + i < 16).map((i) => pc(ch + i, d[B.prog + i]))];
}
export const transposeByte = (v) => (v >= 5 ? v - 5 : 0x40 + (5 - v));
export function playMessage(key, d, ctx) {
  const ch = chOf(ctx);
  const cc = (n, v) => [0xb0 | ch, n, v];
  if (key === 'mode') return modeMessages(d, ch);
  if (key === 'prog0') return d[B.mode] === 1 ? modeMessages(d, ch) : pc(ch, d[B.prog]); // in Tone Mix a program change picks the second tone
  if (/^prog[123]$/.test(key)) { const i = Number(key[4]); return d[B.mode] === 2 && ch + i < 16 ? pc(ch + i, d[B.prog + i]) : null; }
  if (key === 'mixTone') return d[B.mode] === 1 ? pc(ch, d[B.mixTone]) : null;
  if (key === 'mixLevel') return d[B.mode] === 1 ? setting(ch, 0x42, 0x40 | d[B.mixLevel]) : null;
  if (key === 'bend') return setting(ch, 0x40, d[B.bend]);
  if (key === 'key') return setting(ch, 0x41, transposeByte(d[B.key]));
  if (key === 'tune') return cc(6, d[B.tune]);
  if (key === 'portOn') return cc(65, d[B.portOn] ? 127 : 0);
  if (key === 'portTime') return cc(5, d[B.portTime]);
  if (key === 'vib') return cc(1, d[B.vib] ? 127 : 0);
  if (key === 'local') return cc(122, d[B.local] ? 127 : 0);
  return null;
}
const allSettings = (d, ctx) => [...modeMessages(d, chOf(ctx)), ...['key', 'tune', 'bend', 'portOn', 'portTime', 'vib', 'local'].map((k) => playMessage(k, d, ctx))];

const PFAMILY = 'casio-cz-play';
function playToCommon(d) {
  const mode = d[B.mode];
  return {
    model: COMMON_MODEL, kind: 'performance', keyMode: ['single', 'dual', 'multi'][mode],
    parts: mode === 1 ? [{ on: true, program: d[B.prog] }, { on: true, program: d[B.mixTone], level: d[B.mixLevel] / 9 }]
      : Array.from({ length: mode ? 4 : 1 }, (_, i) => ({ on: true, channel: i, program: d[B.prog + i] })),
    extra: { family: PFAMILY, model: PFAMILY, play: toBase64(d), match: hashBytes(d) },
  };
}
function playFromCommon(c, base) {
  const d = Uint8Array.from(base);
  const r = emptyReport();
  if (c.extra?.family === PFAMILY && c.extra.play) { d.set(fromBase64(c.extra.play).subarray(0, PLAY_SIZE)); r.mapped.push('the mode, the tones and the settings (same family)'); return { data: d, report: r }; }
  const parts = (c.parts || []).filter((p) => p && p.on !== false);
  const dual = /dual|layer/.test(c.keyMode || '');
  d[B.mode] = dual ? 1 : c.keyMode === 'multi' || parts.length > 2 ? 2 : 0;
  r.mapped.push(dual ? 'two tones together (Tone Mix)' : d[B.mode] ? 'parts (Solo mode, one note each)' : 'one tone');
  if (dual && Number.isFinite(parts[1]?.level)) d[B.mixLevel] = Math.max(1, Math.min(9, Math.round(parts[1].level * 9)));
  if (/split/.test(c.keyMode || '')) r.dropped.push('split (the unit has none)');
  if (parts.length > 4) r.dropped.push(`parts 5-${parts.length} (four parts)`);
  if (parts.length) r.approximated.push('part tones: choose them (program numbers differ between instruments)');
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ demo mode
/** The unit's side of the messages, as the OS answers them. `state.protect`: the Memory Protect switch. */
export function simulate() {
  const st = { ch: 0, protect: false, mode: 0, prog: 0x20, solo: [0x20, 0x21, 0x22, 0x23], mixTone: 0x20, mixLevel: 9, port: false, vib: false, bend: 3, key: 5, tune: 0x40, portTime: 30, tones: new Map() };
  const seed = (n) => { const d = initTone(); const set = (k, v) => TONE_PARAMS.find((p) => p.key === k).set(d, v); set('wave1a', 1 + (n % 8)); set('dcw1R2', 30 + (n * 7) % 60); set('dca1R1', 99 - (n * 5) % 50); set('line', n % 4); set('detFine', (n * 3) % 20); return d; };
  for (const b of [0x00, 0x20, 0x40]) for (let i = 0; i < 16; i++) st.tones.set(b + i, seed(b / 4 + i));
  st.tones.set(EDIT, st.tones.get(0x20).slice());
  const select = (pp) => { st.prog = pp; st.tones.set(EDIT, st.tones.get(pp).slice()); };
  return {
    state: st,
    handle(b) {
      if (!b.length) return null;
      const s = b[0] & 0xf0;
      if (s === 0xc0) {
        const part = (b[0] & 15) - st.ch;
        const pp = b[1] >= 0x60 ? null : (b[1] & 0x60) | (b[1] & 15);
        if (pp == null || part < 0) return null;
        if (st.mode === 2) { if (part < 4) st.solo[part] = pp; if (part === 0) select(pp); } else if (part === 0) { if (st.mode === 1) st.mixTone = pp; else select(pp); }
        return null;
      }
      if (s === 0xb0 && (b[0] & 15) === st.ch) {
        const [, n, v] = b;
        if (n === 1) st.vib = v > 0; else if (n === 65) st.port = v > 0; else if (n === 5) st.portTime = Math.min(99, v); else if (n === 6) st.tune = v; else if (n === 126) st.mode = 2; else if (n === 127 && st.mode === 2) st.mode = 0;
        return null;
      }
      if (!isCz(b) || (b[4] & 15) !== st.ch) return null;
      const ack = [...head(st.ch), 0x30, 0xf7];
      if (b[5] === 0x10 && b.length === 10) { const d = st.tones.get(b[6]); return d ? [[...head(st.ch), 0x30, ...Array.from(d).flatMap((x) => [x & 15, x >> 4]), 0xf7]] : null; }
      if (isToneStore(b)) {
        const { pp, data } = decodeTone(b);
        if (st.protect || pp < 0x20 || !st.tones.has(pp)) return null;
        st.tones.set(pp, data);
        if (pp === st.prog) st.tones.set(EDIT, data.slice());
        return [ack];
      }
      if (b[5] === 0x19 && b.length === 10) return [[...head(st.ch), 0x30, st.prog, (st.port ? 0x20 : 0) | (st.vib ? 0x10 : 0), 0xf7]];
      if (b[5] === 0x40) st.bend = Math.min(12, b[6]);
      if (b[5] === 0x41) st.key = b[6] < 0x40 ? 5 + Math.min(6, b[6]) : 5 - Math.min(5, b[6] - 0x40);
      if (b[5] === 0x42) { if (b[6] & 0x40) { st.mode = 1; st.mixLevel = Math.max(1, Math.min(9, b[6] & 0x3f)); } else if (st.mode === 1) st.mode = 0; }
      return null;
    },
  };
}

// ------------------------------------------------------------------ the editor
export function czDefinition({ id, name, deviceIds = [id] }) {
  const read = (api, pp) => api.request(requestTone(chOf(api.ctx), pp), isToneReply, (raw) => decodeTone(raw).data);
  const steps = BANKS.flatMap(([base, bank]) => Array.from({ length: 16 }, (_, i) => ({
    label: toneLabel(base + i), pp: base + i, bytes: (ctx) => requestTone(chOf(ctx), base + i), expect: 1, timeout: 3000, retry: 1, seconds: 0.25, accept: isToneReply,
    ...(base === 0x20 ? {} : { group: base ? 'Cartridge (one must be in the slot)' : 'Presets', optional: true }), entry: `${bank} tones`,
  })));
  return {
    simulate,
    coverage: `Edits every setting of a ${name} tone as you play. Reads all 48 tones and stores the internal and cartridge ones. Sets the Solo mode's parts, Tone Mix, transpose, bend range and portamento. Checked with its own OS in an emulator, not on hardware.`,
    sysex: { manufacturer: [0x44], deviceIdDefault: 0 },
    minGap: 20,
    gapAfter: (b) => (b[0] !== 0xf0 || b[1] !== 0x44 ? 0 : b[5] === 0x20 ? 100 : b[5] === 0x42 ? 150 : b[5] >= 0x40 ? 60 : 0),
    deviceIds,
    unitSetup: [
      { name: 'PROTECT', value: 'Off', where: 'PROTECT switch on the back', need: 'sending and storing tones.', required: true, more: 'With it on the unit ignores every tone sent to it, edits too, without a message. Reading works.' },
      { name: 'MIDI BASIC CH', value: 'The channel selected here', where: 'MIDI button, then the VALUE buttons', need: 'everything this editor does.', required: true },
      { name: 'PROG CHANGE', value: 'ENA', where: 'MIDI button, CURSOR to the lower line, then VALUE', need: 'selecting tones from here.' },
    ],
    recognise: (raw) => isToneReply(raw) || isToneStore(raw),
    isOwn: (raw) => isCz(raw) && [0x10, 0x19, 0x20, 0x30, 0x40, 0x41, 0x42].includes(raw[5]),
    isRequest: (raw) => isCz(raw) && (raw[5] === 0x10 || raw[5] === 0x19),
    describe: (raw) => {
      if (!isCz(raw)) return null;
      const ch = ` (channel ${(raw[4] & 15) + 1})`;
      if (isToneReply(raw)) return `CZ tone, the unit's answer${ch}`;
      if (isToneStore(raw)) return `CZ tone for ${toneLabel(raw[6])}${ch}`;
      if (raw[5] === 0x10) return `CZ request: ${toneLabel(raw[6])}${ch}`;
      if (raw[5] === 0x19) return `CZ request: program and switches${ch}`;
      if (isAck(raw)) return `CZ acknowledge${ch}`;
      if (isStatus(raw)) return `CZ status: ${toneLabel(raw[6])}, portamento ${raw[7] & 0x20 ? 'on' : 'off'}, vibrato ${raw[7] & 0x10 ? 'on' : 'off'}${ch}`;
      return { 0x40: `CZ bend range ${raw[6]}${ch}`, 0x41: `CZ key transpose${ch}`, 0x42: `CZ tone mix ${raw[6] & 0x40 ? `on, level ${raw[6] & 15}` : 'off'}${ch}` }[raw[5]] || null;
    },
    libraryItems: (msgs) => msgs.flatMap((m, i) => {
      if (!isToneReply(m) && !isToneStore(m)) return [];
      const { pp, data } = decodeTone(m);
      return [{ key: String(i), label: pp == null || pp === EDIT ? 'Tone' : toneLabel(pp), name: '', object: 'tone', data, msgs: [m] }];
    }),
    // a reply does not say which tone it holds: a complete dump keeps each as the message that stores it
    afterFullDump: async ({ g, results }) => {
      for (const r of results) {
        if (r.step?.pp == null || !r.messages?.length) continue;
        const { data } = decodeTone(r.messages[0]);
        r.messages = isBlank(data) ? [] : [Uint8Array.from(storeTone(chOf(g?.ctx), r.step.pp, data))];
        r.count = r.messages.length;
      }
    },
    // sent back: on the channel in use now; a tone with no place goes to the edit buffer; presets are ROM
    rewriteOnSend: (raw, ctx) => { if (!isToneReply(raw) && !isToneStore(raw)) return null; const { pp, data } = decodeTone(raw); return [storeTone(chOf(ctx), pp ?? EDIT, data)]; },
    skipOnSend: (raw) => (isToneStore(raw) && raw[6] < 0x20 ? 'presets (they are in ROM)' : null),
    awaitOnSend: (raw) => (isToneStore(raw) ? { answer: isAck, ok: isAck, timeout: 1500 } : null),
    speedTest: { target: { object: 'tone', whole: true, label: 'Tone (edit buffer)' } },
    objects: [
      {
        key: 'tone', page: 'Tone', icon: '◆', label: 'Tone', size: TONE_SIZE, init: initTone, params: TONE_PARAMS, cols: 3,
        sections: TONE_SECTIONS, layout: TONE_LAYOUT, groupInfo: TONE_GROUPINFO, name: () => '', autoLoad: true,
        fetch: (api) => read(api, EDIT),
        // the unit has no message for one setting: each change sends the tone to the edit buffer
        sendParam: (p, v, data, ctx) => storeTone(chOf(ctx), EDIT, data),
        sendAll: { label: 'Send to edit buffer', build: (data, ctx) => storeTone(chOf(ctx), EDIT, data) },
        toSyx: (data, ctx) => storeTone(chOf(ctx), EDIT, data),
        fromSyx: (msgs) => { for (const m of msgs) if (isToneReply(m) || isToneStore(m)) return decodeTone(m).data; return null; },
        generator: { send: 'all', fix: (d) => { for (const L of LINES) for (const o of [L.dca, L.dcw, L.dco]) fixDirections(d, o); return d; } },
        slots: {
          label: 'Tones', banks: BANKS, count: 16, slotLabel: (b, i) => two(i + 1), names: (b) => (b === 0 ? PRESET_NAMES : null),
          scannable: () => false, // internal and cartridge tones have no names
          fetch: (api, b, i) => read(api, b + i),
          store: (b, i, ctx, data) => storeTone(chOf(ctx), b + i, data),
          storeQuestion: (b, i) => `Store the tone into ${toneLabel(b + i)}? This replaces what is there.`,
          recall: (b, i, ctx) => pc(chOf(ctx), b + i),
          writable: (b) => b >= 0x20,
          note: (b) => (b === 0 ? 'The presets are in ROM.' : b === 0x40 ? 'Needs a RAM cartridge in the slot.' : 'Internal tones have no names.'),
        },
        note: 'Changes are heard at once and lost when another tone is selected: Store keeps them.',
        toCommon: toneToCommon, fromCommon: toneFromCommon,
      },
      {
        key: 'play', page: 'Play settings', icon: '▦', label: 'Play settings', size: PLAY_SIZE, init: initPlay, params: PLAY_PARAMS, cols: 3, name: () => '',
        sections: [{ key: 'common', label: 'Common' }, ...[1, 2, 3, 4].map((n) => ({ key: `p${n}`, label: `Part ${n}` }))],
        // the program and the two switches are all the unit reports
        fetch: async (api) => {
          const raw = await api.request(requestStatus(chOf(api.ctx)), isStatus, (x) => x);
          const d = Uint8Array.from(api.data);
          if (raw[6] < 0x50) d[B.prog] = (raw[6] & 0x60) | (raw[6] & 15);
          d[B.portOn] = raw[7] & 0x20 ? 1 : 0; d[B.vib] = raw[7] & 0x10 ? 1 : 0;
          return d;
        },
        sendParam: (p, v, data, ctx) => playMessage(p.key, data, ctx),
        // an action, not sendAll: the unit cannot read these back, so Measure speed must not pick this object
        actions: [{ label: 'Send all', title: 'Send every value on this page to the unit', run: (api) => api.send(allSettings(api.data, api.ctx)) }],
        note: 'The unit reports only its tone, portamento and vibrato: the other values are the editor\'s until you change or send them.',
        toCommon: playToCommon, fromCommon: playFromCommon,
        multi: {
          page: 'MIDI channels', label: 'Parts', count: 4, section: (i) => `p${i + 1}`, partLabel: (i) => `Part ${i + 1}`,
          columns: [{ label: 'Tone', params: ['Tone'], role: 'patch' }, { label: 'MIDI channel', params: ['Channel'] }], // no role: fixed by the basic channel, so no "Channels in order"
          mode: { param: 'Mode', value: 2, note: 'The parts play on their own channels only in Solo mode, one note each.', button: 'Solo mode' },
          note: 'Part 1 is on the unit\'s basic channel, parts 2-4 on the next three.',
        },
      },
    ],
    requests: [{ label: 'Tone being edited', bytes: (ctx) => requestTone(chOf(ctx), EDIT) }, { label: 'Program and switches', bytes: (ctx) => requestStatus(chOf(ctx)) }],
    fullDump: steps,
  };
}

export default czDefinition({ id: 'casio-cz101', name: 'CZ-101', deviceIds: ['casio-cz101', 'casio-cz1000'] });
export const cz1000 = czDefinition({ id: 'casio-cz1000', name: 'CZ-1000', deviceIds: ['casio-cz1000', 'casio-cz101'] });
export const _test = { B, allSettings, initPlay, PLAY_PARAMS, simulate };
