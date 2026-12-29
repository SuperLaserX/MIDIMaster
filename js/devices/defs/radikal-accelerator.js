// Radikal Technologies Accelerator, from its manual (chapters 4 to 13, NRPN listing 13.1) and its modulation matrix sheet. Its OS updates
// are encrypted and were left closed, so nothing here is checked against the unit's own program. See docs/devices/radikal-accelerator.md.
//
// A setting is one NRPN: CC 99 and 98 give the number, CC 6 (and CC 38 for a 14 bit value) the value. The manual prints the numbers and
// "7 Bit", "14 Bit", "signed", but not which controller carries a 7 bit value nor how a value below 0 looks: FORMATS, chosen by the user.
// Performances and sequences leave the unit as SysEx from its SYSTEM page; their format is not published: kept and sent back as they are.

import { readParam, writeParam } from '../../core/model/memmap.js';
import { PARAMS, SECTIONS, SIZE, BY_KEY, BY_NRPN, envGroup } from './radikal-accelerator-params.js';
import { toCommon, fromCommon, initSound } from './radikal-accelerator-translate.js';

const NAME = 'Accelerator';
const chan = (ctx) => (ctx?.channel ?? 0) & 15;

// ------------------------------------------------------------------ values on the wire
/** seven: the controller with a 7 bit value; signed: a value below 0 as two's complement, or counted from the middle (64, 8192). */
export const FORMATS = { seven: ['msb', 'lsb'], signed: ['twos', 'middle'] };
const pick = (k, v) => (FORMATS[k].includes(v) ? v : FORMATS[k][0]);
export const formatOf = (ctx) => { const f = ctx?.settings?.accelerator || {}; return { seven: pick('seven', f.seven), signed: pick('signed', f.signed) }; };
const bitsOf = (p) => (p.type.endsWith('14') ? 14 : 7);
const isSigned = (p) => p.type[0] === 's';

/** One setting as its controllers. */
export function nrpn(p, v, ctx) {
  const f = formatOf(ctx), bits = bitsOf(p), st = 0xb0 | chan(ctx);
  const raw = (isSigned(p) && f.signed === 'middle' ? v + 2 ** (bits - 1) : v) & (2 ** bits - 1);
  const value = bits === 14 ? [[st, 6, raw >> 7], [st, 38, raw & 127]] : f.seven === 'lsb' ? [[st, 6, 0], [st, 38, raw]] : [[st, 6, raw]];
  return [[st, 99, p.nrpn >> 7], [st, 98, p.nrpn & 127], ...value];
}
function fromRaw(p, raw, f) {
  const half = 2 ** (bitsOf(p) - 1);
  return !isSigned(p) ? raw : f.signed === 'middle' ? raw - half : raw >= half ? raw - 2 * half : raw;
}
/** Puts single controllers together: take(raw, ctx) gives {p, v} once a setting is complete. */
export function reader() {
  const at = Array.from({ length: 16 }, () => ({ hi: null, lo: null, msb: null }));
  return (raw, ctx) => {
    if ((raw[0] & 0xf0) !== 0xb0) return null;
    const s = at[raw[0] & 15], [, cc, v] = raw;
    if (cc === 99 || cc === 98) { s[cc === 99 ? 'hi' : 'lo'] = v; s.msb = null; return null; }
    if (cc === 100 || cc === 101) { s.hi = s.lo = s.msb = null; return null; }
    if ((cc !== 6 && cc !== 38) || s.hi === null || s.lo === null) return null;
    const p = BY_NRPN.get(s.hi * 128 + s.lo), f = formatOf(ctx);
    if (!p) return null;
    const wide = bitsOf(p) === 14;
    if (cc === 6) { s.msb = v; return wide || f.seven === 'lsb' ? null : { p, v: fromRaw(p, v, f) }; }
    if (wide) return s.msb === null ? null : { p, v: fromRaw(p, s.msb * 128 + v, f) };
    return f.seven === 'lsb' ? { p, v: fromRaw(p, v, f) } : null;
  };
}
const whole = PARAMS.filter((p) => p.key !== 'master.volume');
const sendSound = (d, ctx) => whole.flatMap((p) => nrpn(p, readParam(d, p), ctx));

const take = reader();
function received(raw, d, ctx) {
  if ((raw[0] & 15) !== chan(ctx)) return null;
  const r = take(raw, ctx);
  if (!r) return null;
  const o = Uint8Array.from(d);
  o[r.p.offset] = (r.v >> 8) & 255; o[r.p.offset + 1] = r.v & 255; // as it came: the ranges here are the editor's, not the unit's
  return o;
}

/** Asks for the value format, with a test value the display can be compared with. */
async function chooseFormat(api) {
  const f = formatOf(api.ctx);
  const out = await api.form('Value format', [
    { key: 'seven', label: 'Values of 7 bits', type: 'select', value: f.seven, options: [{ value: 'msb', label: 'In CC 6 (usual)' }, { value: 'lsb', label: 'In CC 38' }] },
    { key: 'signed', label: 'Values below 0', type: 'select', value: f.signed, options: [{ value: 'twos', label: 'Two\'s complement' }, { value: 'middle', label: 'Counted from the middle' }] },
  ], 'Use', 'The manual does not say how the unit takes its values. Set VCO1 WAVEFRM to 100 and COARSE to -12 here and look at the unit. Another number there: choose the other format.');
  if (!out) return;
  api.g.host.device.update({ accelerator: { seven: pick('seven', out.seven), signed: pick('signed', out.signed) } });
  api.toast('Value format changed.', 'good');
}

// ------------------------------------------------------------------ SysEx
/** Radikal Technologies' maker number. */
const isOurs = (raw) => raw?.[0] === 0xf0 && raw[1] === 0 && raw[2] === 1 && raw[3] === 0x36;
/** Messages of the OS and bootloader updates (F0 00 01 36 7F 41 xx): 11 display text, 37 to 3D start, size, key, data, erase, restart. */
const isUpdate = (raw) => isOurs(raw) && raw[5] === 0x41 && (raw[6] === 0x11 || (raw[6] >= 0x30 && raw[6] <= 0x3f));
const isDump = (raw) => isOurs(raw) && !isUpdate(raw) && raw.at(-1) === 0xf7;
const neverSend = (raw) => (isUpdate(raw) ? 'an OS update message for the Accelerator' : null);

// ------------------------------------------------------------------ demo mode: a unit that takes settings and answers nothing
export function simulate() {
  const st = { sound: initSound(), dumps: [] }, read = reader();
  return {
    state: st,
    handle(m) {
      const r = read(m, {});
      if (r) writeParam(st.sound, r.p, r.v);
      if (isDump(m)) st.dumps.push(Uint8Array.from(m));
      return m[0] === 0xf0 && !isOurs(m) && m[1] !== 0x7e ? null : [];
    },
  };
}

// ------------------------------------------------------------------ the definition
const groupsOf = (s) => [...new Set(PARAMS.filter((p) => p.section === s).map((p) => p.group))];
const ORDER = 'The names follow the order of the manual; their numbers are not in it. Check a choice on the unit\'s display.';
const eqNote = { note: ORDER };

export default {
  coverage: 'Edits the 346 settings of an Accelerator sound that its manual lists for MIDI, live: oscillators, filters, string filter, envelopes, LFOs, modulation, organ, bus and effects. Keeps the performance and sequence dumps the unit sends from its SYSTEM page and sends them back. Built from the manual, not checked on a unit or with its OS. MIDI cannot read a sound: the page starts from Init. Not in the manual\'s list: the track LFO, unison, tempo, arpeggiator, zones and sequencer.',
  fromDocs: true, deviceId: false, identity: false,
  unitSetup: [
    { name: 'MIDI-IN, Chn', value: 'the channel selected here', where: 'Press SYSTEM, turn PAGE to MIDI-IN', need: 'changes from here.', more: 'The part follows the MIDI input (MDIN) of its zone; IN01 to IN16 are channels 1 to 16 when the unit leaves the factory.' },
  ],
  ports: { input: /accelerator/i, output: /accelerator/i },
  minGap: 1,
  // the maker's update file leaves 110 ms after each message of 124 bytes; the unit's own limits are not published
  gapAfter: (m) => (m[0] === 0xf0 ? 110 : (m[0] & 0xf0) === 0xb0 && m[1] === 38 ? 1 : 0),
  panelDump: { text: 'press SYSTEM, press the down arrow five times, then push the encoder CurPerf (the performance) or CurSeq (the sequence)', quiet: 4000 },
  recognise: isDump, isOwn: isOurs, isRequest: () => false,
  neverSend, skipOnSend: neverSend,
  describe: (raw) => {
    if (isOurs(raw)) return isUpdate(raw) ? `${NAME} OS update` : `${NAME} dump (performance or sequence)`;
    return null;
  },
  sendQuestion: (msgs) => (msgs.some(isDump) ? { title: 'Send', ok: 'Send', text: 'This replaces the performance or the sequence being edited in the unit.', more: 'Save it on the unit first if you want to keep it. The manual names no memory that a dump writes to.' } : null),
  simulate,
  libraryItems: (msgs) => msgs.map((m, i) => ({ key: String(i), label: isUpdate(m) ? 'OS update' : isDump(m) ? `Dump, message ${i + 1}` : `Message ${i + 1}`, name: '', msgs: [m] })),
  requests: [],
  objects: [{
    key: 'sound', page: 'Sound', icon: '◆', label: 'Sound', size: SIZE, autoLoad: false, fetchOnOpen: false,
    init: initSound, params: PARAMS, cols: 3, name: () => '',
    sections: SECTIONS.map(([key, label]) => ({ key, label, ...(key === 'mod' ? { rows: { match: /^Node \d/, title: 'Modulation', head: 'Node', note: `${ORDER} Nodes 3 and 4 are the envelopes of filters 1 and 2.` } }
      : key === 'gmod' ? { rows: { match: /^Global \d/, title: 'Global modulation', head: 'Node', note: `${ORDER} The manual gives no order for the sources: numbers only.` } } : {}) })),
    layout: SECTIONS.flatMap(([s]) => groupsOf(s)).filter((g, i, a) => a.indexOf(g) === i).map((group) => ({ group })),
    groupInfo: {
      'Mono and glide': { note: ORDER }, 'Distortion EQ': eqNote, 'Delay EQ': eqNote, 'Reverb EQ': eqNote, 'Post EQ': eqNote,
      'Feedback EQ': { note: `${ORDER} Its Q is not in the manual's list: set it on the unit.` },
      Footages: { note: 'Only with the organ software and a voice expansion.' },
      ...Object.fromEntries([0, 1, 2, 3, 4, 5].map((i) => [envGroup(i), { envelope: { keys: Object.fromEntries(['attack', 'hold', 'decay', 'sustain', 'release'].map((k) => [k, `env${i + 1}.${k}`])) } }])),
    },
    note: 'Built from the manual, not checked on a unit. MIDI cannot read a sound, so the page starts from Init: a change sends that setting alone. Store sounds on the unit with SAVE, or in the Head Library.',
    sendParam: (p, v, d, ctx) => nrpn(p, readParam(d, p), ctx),
    sendAll: {
      label: `Send to the ${NAME}`, title: 'Send every setting (heard at once)', build: sendSound,
      question: () => 'This replaces every setting of the sound being edited in the unit. Save it on the unit first if you want to keep it.',
    },
    receive: received,
    actions: [
      { label: 'Init', title: 'Start from one plain sawtooth (not sent until you change something or press Send)', run: (api) => api.setData(initSound()) },
      { label: 'Value format', title: 'If the unit shows other numbers than this page', run: chooseFormat },
    ],
    toCommon, fromCommon,
  }],
};

export const _test = { isDump, isUpdate, BY_KEY, received, whole };
