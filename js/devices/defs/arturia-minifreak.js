// Arturia MiniFreak, OS 5.0.1: its knobs over MIDI. The unit takes and sends 40 controls as control changes and loads a
// preset by program change. Presets, oscillator and effect types, the matrix and sequences do not travel over MIDI: it has
// no message for them (docs/devices/arturia-minifreak.md). Parameters and texts: -params.js, -data.js.

import * as P from './arturia-minifreak-params.js';
import { toCommon, fromCommon } from './arturia-minifreak-translate.js';

const ch = (ctx) => (ctx?.channel ?? 0) & 15;
const cc = (ctx, n, v) => [0xb0 | ch(ctx), n, v & 0x7f];
export const presetMsgs = (n, ctx) => [cc(ctx, 0, n >> 7), [0xc0 | ch(ctx), n & 0x7f]];
const all = (d, ctx) => P.CONTROLS.map(([, n], i) => cc(ctx, n, d[i]));

/** A control change of the unit into the data; false when it is none of the controls. */
export function applyCc(d, n, v) { const i = P.BY_CC.get(n); if (i === undefined) return false; d[i] = v & 0x7f; return true; }

const link = { g: null, off: null };
/** The knobs of the unit (its "Knob Send CC"), followed on the page. */
function follow(g) {
  if (link.g === g) return;
  link.off?.(); link.g = g; link.off = null;
  if (!g.transport?.on) return;
  let drawn = null;
  const off = g.transport.on('midi', (raw) => {
    const d = g.objectData?.sound;
    if ((raw[0] & 0xf0) !== 0xb0 || !d || !applyCc(d, raw[1], raw[2])) return;
    drawn ??= setTimeout(() => { drawn = null; g.emit?.('object', 'sound'); }, 80);
  });
  link.off = () => { off?.(); clearTimeout(drawn); };
}

// ------------------------------------------------------------------ demo: a MiniFreak that listens
export function simulate() {
  const st = { knobs: P.initData().slice(0, P.LIVE), bank: 0, preset: 0, programChange: true, held: new Set() };
  return {
    state: st,
    handle(b) {
      if (b[0] === 0xf0) return b[1] === 0x7e && b[3] === 6 && b[4] === 1 ? [[0xf0, 0x7e, b[2], 6, 2, 0, 0x20, 0x6b, 6, 0, 6, 2, 5, 0, 1, 0x63, 0xf7]] : null;
      const k = b[0] & 0xf0;
      if (k === 0x90 && b[2]) st.held.add(b[1]); else if (k === 0x80 || k === 0x90) st.held.delete(b[1]);
      else if (k === 0xc0) { const n = st.bank * 128 + b[1]; if (st.programChange && n < P.PRESETS) st.preset = n; } else if (k === 0xb0) {
        if (b[1] === 0) { if (st.programChange) st.bank = b[2]; } else if (b[1] === 120 || b[1] === 123) st.held.clear(); else applyCc(st.knobs, b[1], b[2]);
      }
      return null;
    },
  };
}

// ------------------------------------------------------------------ the page
const sound = {
  key: 'sound', page: 'Knobs', icon: '◉', label: 'Knobs', size: P.SIZE, init: P.initData, params: P.PARAMS, cols: 3, name: () => '',
  layout: ['Play', 'Osc 1', 'Osc 2', 'Filter', 'Envelope', 'Cycling Env', 'LFO', 'FX 1', 'FX 2', 'FX 3'].map((group) => ({ group })),
  groupInfo: { 'Cycling Env': { envelope: false } },
  note: 'Knobs play at once. The unit cannot send its presets or say which types it uses: set the lists marked "on the unit" to match it. Turn a knob on the unit to see its value here.',
  sendParam: (p, v, d, ctx) => (p.key === 'preset' ? (P.presetOf(d) < P.PRESETS ? presetMsgs(P.presetOf(d), ctx) : null) : p.local ? null : cc(ctx, p.cc, d[p.offset])),
  sendAll: { label: 'Send all knobs', title: 'Set every knob of the sound playing. Nothing is stored; save it on the unit.', build: all },
  toCommon, fromCommon,
};

const CAN = ['cc', 'pc', 'notes', 'bend', 'aftertouch'];
const USB = /mini ?freak/i;
const SERVICE = (raw) => raw[0] === 0xf0 && raw[1] === 0 && raw[2] === 0x20 && raw[3] === 0x6b && raw[4] === 9;
const OTHER = { 0: 'bank select', 1: 'Mod Wheel', 64: 'Sustain', 120: 'sound off', 123: 'notes off' };

export default {
  simulate,
  unitSetup: [
    { name: 'MIDI From', value: 'USB Only, MIDI DIN Only or USB and MIDI DIN', where: 'Utility, MIDI', need: 'everything this editor sends.', required: true, more: 'It must include the connection you use. None stops everything.' },
    { name: 'Program Change', value: 'Yes', where: 'Utility, MIDI', need: 'the Preset list.' },
    { name: 'Knob Send CC', value: 'Yes', where: 'Utility, MIDI', need: 'showing the unit\'s knobs here.' },
  ],
  coverage: 'Plays the 40 controls the MiniFreak takes over MIDI, with its own names and values, follows its knobs and loads its presets. Presets cannot be read or stored: the MiniFreak has no MIDI message for them.',
  deviceId: false,
  minGap: 2,
  ports: { input: USB, output: USB },
  link: ({ output }) => (USB.test(output) ? { key: 'usb', label: 'USB', can: CAN, note: 'Knobs and preset choice. Presets do not travel over MIDI.' } : { key: 'din', label: 'MIDI', can: CAN, note: 'The same as over USB: knobs and preset choice.' }),
  linkNeeds: { reply: 'a message the MiniFreak does not have', sysex: 'a message the MiniFreak does not have' },
  status: (g) => { follow(g); return []; },
  describe: (raw) => {
    if ((raw?.[0] & 0xf0) === 0xb0) {
      const i = P.BY_CC.get(raw[1]);
      if (i === undefined) return OTHER[raw[1]] ? `MiniFreak ${OTHER[raw[1]]} ${raw[2]}` : null;
      const d = link.g?.objectData?.sound ?? P.initData(); const [label, table] = P.shown(d, P.CONTROLS[i][0]);
      return `MiniFreak ${P.CONTROLS[i][2]} ${label} ${P.textOf(table, raw[2])}`;
    }
    return raw && SERVICE(raw) ? 'MiniFreak panel message (service)' : null;
  },
  recognise: () => false, isOwn: () => false,
  identity: (raw) => raw[5] === 0x00 && raw[6] === 0x20 && raw[7] === 0x6b && raw[8] === 0x06 && raw[10] === 0x06 && raw[11] === 0x02,
  libraryItems: (msgs) => msgs.map((m, i) => ({ key: String(i), label: `Message ${i + 1}`, name: '', msgs: [m] })),
  objects: [sound],
};
