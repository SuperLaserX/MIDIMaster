// Doepfer MS-404 (OS 1.01 / 1.04, 1.05 and 2.10 read and run: tools/doepfer/ms404, docs/devices/doepfer-ms404.md).
// The sound is made with the knobs: MIDI carries no knob. What the unit takes, all on its own channel:
//   Bn 07 volume, Bn cc (1, or the controller taught to it) filter control, Bn 41 slide, Bn 40 hold, Bn 44 retrigger off / on, Bn 7B 00
//   Cn p   its settings: works until power off; while the LEARN lamp blinks also kept in its memory
// It sends nothing back, takes no SysEx, and its three OS versions number the programs differently.
import { noteName } from '../../core/music.js';

const OS = [[0, '2.10'], [1, '1.05'], [2, '1.01 or 1.04']];
export const V210 = 0, V105 = 1, V104 = 2;
const B = { os: 0, volume: 1, filter: 2, slide: 3, hold: 4, velVolume: 5, velFilter: 6, accVolume: 7, accFilter: 8, retrigger: 9, noteMode: 10, lamp: 11, filterCc: 12, base: 13 };
const SIZE = 14;
/** The program that sets a value (0-based), or null: this OS has none. */
export function programOf(key, v, os) {
  if (key === 'velVolume') return v ? 1 : 0;
  if (key === 'velFilter') return v ? 3 : 2;
  if (key === 'retrigger') return v ? 5 : 4;
  if (os === V104) return null;
  if (key === 'accVolume') return (os === V210 ? 0x0a : 6) + (v ? 1 : 0);
  if (key === 'accFilter') return (os === V210 ? 0x0c : 8) + (v ? 1 : 0);
  if (key === 'noteMode') return (os === V210 ? 0x0e : 0x0a) + v;
  if (key === 'lamp') return os === V210 ? (v ? 7 : 6) : null;
  return null;
}
const ch = (ctx) => (ctx?.channel ?? 0) & 15;
// 0 and 32 are not learned by 2.10; 7, 64, 65, 68 and 123 have their own work
const CCS = Array.from({ length: 119 }, (_, i) => i + 1).filter((n) => ![7, 32, 64, 65, 68].includes(n));
const CC_NAMES = { 1: 'Mod wheel', 2: 'Breath', 4: 'Foot', 11: 'Expression', 74: 'Brightness' };
const OFF_ON = [[0, 'Off'], [1, 'On']];
const older = (d) => d[B.os] === V104;

export const PARAMS = [
  { key: 'os', label: 'OS version', group: 'Unit', options: OS, noRandom: true, help: 'The versions number their settings differently. If note modes do nothing, it is 1.01 or 1.04' },
  { key: 'volume', label: 'Volume', group: 'Play', min: 0, max: 127, help: 'CC 7' },
  { key: 'filter', label: 'Filter control', group: 'Play', min: 0, max: 127, help: 'The controller of the second control voltage: CC 1, or the one taught below' },
  { key: 'slide', label: 'Slide', group: 'Play', options: OFF_ON, help: 'CC 65. On: as the knob is set' },
  { key: 'hold', label: 'Hold', group: 'Play', options: OFF_ON, help: 'CC 64: the note goes on after its key is up' },
  { key: 'noteMode', label: 'Notes', group: 'Notes', options: [[0, 'Highest note first'], [1, 'Last note'], [2, 'Lowest note of the range only'], [3, 'Chain: pass on further notes']], dynamic: (d) => ({ hidden: older(d) }), help: 'Chain: a second MS-404 on its MIDI OUT plays the next note' },
  { key: 'retrigger', label: 'Retrigger', group: 'Notes', options: [[0, 'Off (legato)'], [1, 'On']], help: 'On: overlapping notes start the envelope again' },
  { key: 'velVolume', label: 'Velocity to volume', group: 'Velocity', options: OFF_ON, help: 'Changing it sets the full volume; the Volume above is sent after it' },
  { key: 'accVolume', label: 'Volume by velocity', group: 'Velocity', options: [[0, 'Continuous'], [1, 'Two steps (accent)']], dynamic: (d) => ({ hidden: older(d) || !d[B.velVolume] }), help: '2.10: accent above velocity 100; 1.05: above 64' },
  { key: 'velFilter', label: 'Velocity to filter', group: 'Velocity', options: OFF_ON, help: 'Changing it sets the filter control; the one above is sent after it' },
  { key: 'accFilter', label: 'Filter by velocity', group: 'Velocity', options: [[0, 'Continuous'], [1, 'Two steps (accent)']], dynamic: (d) => ({ hidden: older(d) || !d[B.velFilter] }), help: '2.10: accent above velocity 100; 1.05: above 64' },
  { key: 'lamp', label: 'Lamp', group: 'Unit', options: [[0, 'Lit while a note plays'], [1, 'Dark while a note plays']], dynamic: (d) => ({ hidden: d[B.os] !== V210 }), help: 'In its memory it shares a place with Velocity to volume: after power on both are as the last one kept' },
  { key: 'filterCc', label: 'Filter controller', group: 'Teach', options: CCS.map((n) => [n, `CC ${n}${CC_NAMES[n] ? ` ${CC_NAMES[n]}` : ''}`]), noRandom: true, help: 'The controller the MS-404 was taught; CC 1 as it comes. Nothing is sent: use Teach controller' },
  { key: 'base', label: 'Lowest note', group: 'Teach', options: Array.from({ length: 128 }, (_, n) => [n, `${noteName(n)} (${n})`]), noRandom: true, help: 'It plays this note and the 60 above it. Nothing is sent: use Teach channel' },
].map((p) => ({ ...p, offset: B[p.key], size: 1, section: 'all', min: p.min ?? 0, max: p.max ?? Math.max(...p.options.map((o) => o[0])) }));

export function init() { const d = new Uint8Array(SIZE); d[B.volume] = 127; d[B.slide] = 1; d[B.filterCc] = 1; d[B.base] = 36; return d; }
const cc = (ctx, n, v) => [0xb0 | ch(ctx), n, v];
const volumeMsg = (d, ctx) => cc(ctx, 7, d[B.volume]), filterMsg = (d, ctx) => cc(ctx, d[B.filterCc], d[B.filter]);
/** The messages of one setting. */
export function paramMsgs(key, d, ctx) {
  const v = d[B[key]], os = d[B.os];
  if (key === 'volume') return [volumeMsg(d, ctx)];
  if (key === 'filter') return [filterMsg(d, ctx)];
  if (key === 'slide') return [cc(ctx, 65, v ? 127 : 0)];
  if (key === 'hold') return [cc(ctx, 64, v ? 127 : 0)];
  const p = programOf(key, v, os); if (p === null) return [];
  const out = [[0xc0 | ch(ctx), p]];
  if (key === 'velVolume') out.push(volumeMsg(d, ctx)); // the program sets them to full or nothing
  if (key === 'velFilter') out.push(filterMsg(d, ctx));
  if (key === 'retrigger' && os === V104) out.push(cc(ctx, 68, v ? 0 : 127)); // 1.0x: programs work only while it learns; CC 68 always
  return out;
}
export const allMsgs = (d, ctx) => ['noteMode', 'retrigger', 'velVolume', 'velFilter', 'accVolume', 'accFilter', 'lamp', 'slide', 'hold'].flatMap((k) => (d[B.os] === V104 && k.startsWith('vel') ? [] : paramMsgs(k, d, ctx)).filter((m) => d[B.os] !== V104 || m[0] < 0xc0))
  .concat(d[B.os] === V104 ? [volumeMsg(d, ctx), filterMsg(d, ctx)] : []);

async function teach(api, msgs, text) {
  for (const m of msgs) await api.g.client.send(Uint8Array.from(m));
  api.toast(text, 'info', 5000);
}
const panel = {
  key: 'settings', page: 'Settings', icon: '⚙', label: 'MS-404', size: SIZE, cols: 2, init, params: PARAMS, name: () => '', mainlib: false, generator: false,
  note: 'The MS-404 sends nothing back: the page starts from its values as it comes and shows what was last sent from here. Changes last until it is switched off, unless it learned them.',
  groupInfo: {
    Unit: { note: 'To keep a note or velocity setting: LEARN until the lamp blinks, then change it here. One at a time. With OS 1.01 and 1.04 they change only this way.' },
    Teach: { note: 'Press LEARN on the MS-404 until its lamp blinks, then a Teach button above.' },
  },
  sendParam: (p, _v, d, ctx) => paramMsgs(p.key, d, ctx),
  sendAll: { label: 'Send all', title: 'Send every setting on the page; do it while the lamp does not blink', build: allMsgs },
  actions: [
    { label: 'Teach channel', title: 'While the lamp blinks: the MS-404 keeps this MIDI channel and the lowest note', run: (api) => { const n = api.data[B.base], c = ch(api.g.ctx); return teach(api, [[0x90 | c, n, 100], [0x80 | c, n, 0]], `Channel ${c + 1}, lowest note ${noteName(n)}. The lamp stops blinking when it has them.`); } },
    { label: 'Teach controller', title: 'While the lamp blinks: the MS-404 keeps this controller for the filter', run: (api) => { const d = api.data; return teach(api, [filterMsg(d, api.g.ctx)], `CC ${d[B.filterCc]} for the filter. The lamp stops blinking when it has it.`); } },
  ],
};

// ------------------------------------------------------------------ demo mode
export function simulate({ os = V210, channel = 0 } = {}) {
  const st = { data: init(), channel, learning: false }; st.data[B.os] = os;
  const SETS = ['velVolume', 'velFilter', 'retrigger', 'accVolume', 'accFilter', 'lamp', 'noteMode'];
  return {
    state: st,
    handle(b) {
      const d = st.data, s = b[0] & 0xf0, c = b[0] & 15;
      if (s === 0x90 && b[2] && st.learning) { st.channel = c; d[B.base] = b[1]; st.learning = false; return []; }
      if (s === 0xb0 && st.learning && b[1] && b[1] !== 32 && (c === st.channel || os === V104)) { d[B.filterCc] = b[1]; st.learning = false; return []; }
      if (s === 0xc0 && (os === V104 ? st.learning : c === st.channel)) {
        for (const k of SETS) for (let v = 0; v < 4; v++) if (programOf(k, v, os) === b[1] && (v < 2 || k === 'noteMode')) { d[B[k]] = v; if (k === 'velVolume') d[B.volume] = 127; if (k === 'velFilter') d[B.filter] = v ? 127 : 0; st.learning = false; return []; }
        return [];
      }
      if (s !== 0xb0 || c !== st.channel) return [];
      if (b[1] === 7) d[B.volume] = b[2];
      else if (b[1] === 65) d[B.slide] = b[2] ? 1 : 0;
      else if (b[1] === 64) d[B.hold] = b[2] ? 1 : 0;
      else if (b[1] === 68) d[B.retrigger] = b[2] <= 63 ? 1 : 0;
      else if (b[1] === d[B.filterCc]) d[B.filter] = b[2];
      return [];
    },
  };
}

const def = {
  coverage: 'All its MIDI settings: note mode, retrigger, velocity to volume and filter, accents, lamp, volume, filter control, slide, hold, and teaching it the channel, lowest note and controller. The knobs have no MIDI. Checked against its own OS (1.04, 1.05, 2.10) running in an emulator, not yet on a real MS-404.',
  deviceId: false, identity: false, noSysex: true,
  minGap: 5,
  unitSetup: [
    { name: 'MIDI channel', value: 'The channel on this page', where: 'LEARN button until the lamp blinks, then Teach channel on the Settings page', need: 'everything: it takes one channel only.', required: true, more: 'Channel 1 and note 36 (C2) as it comes. The first note while the lamp blinks gives the channel and the lowest note.' },
  ],
  describe: () => null, simulate: () => simulate(),
  objects: [panel],
  midiNotes: [
    'Notes: the lowest note taught to it and the 60 above; velocity; pitch bend. Pressure and SysEx are ignored.',
    'CC 7 volume, CC 1 (or the one taught) filter control, CC 64 hold, CC 65 slide, CC 68 legato, CC 123 all notes off.',
    'Program changes are settings, not sounds.',
  ],
};
def._test = { simulate, allMsgs, paramMsgs, B };
export default def;
