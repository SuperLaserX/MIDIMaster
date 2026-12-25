// Ensoniq Mirage (DSK-8, DSK-1, DMS-8 rack) with its own OS 3.2 (3.1 is the same here). The OS comes on every sound disk; it was read
// and run from those disks (tools/ensoniq/mirage, docs/devices/ensoniq-mirage.md).
// OS 3.x takes no SysEx at all: F0 ... F7 is thrown away, and it sends none. What MIDI can do, on its channel:
//   Cn p   p = 0-15 both halves, 16-31 lower, 32-47 upper; within each 16: 0-11 load sound (n % 3) + 1 from the disk and select
//          program floor(n / 3) + 1; 12-15 select program 1-4. Needs [84] = 2, or 3 with Bn 60 after it.
//   Bn 7C / 7D  omni off / on (only on its own channel [82]); Bn 7B all notes off; Bn 40 sustain
//   Bn cc  the controller picked with [78] (LFO depth) and [79] (mix); pitch bend; pressure when [78] / [79] = 8 or 9
//   F8 FA FB FC  its sequencer, with [85] External Clock on
// Its parameters ([21]-[92]) and the samples have no MIDI in this OS. MASOS and SoundProcess are other programs on other disks.

import { diskSamples } from './ensoniq-mirage-disk-page.js';

const B = { half: 0, sound: 1, program: 2, omni: 3 };
const SIZE = 4;
export const BOTH = 0, LOWER = 1, UPPER = 2;
const HALVES = [[BOTH, 'Both halves'], [LOWER, 'Lower'], [UPPER, 'Upper']];
const BASE = [0, 16, 32]; // the manual's program change chart, as the OS reads it (table at $820F)
const ch = (ctx) => (ctx?.channel ?? 0) & 15;

/** Program change number (0-47) that loads sound 1-3 from the disk into a half and selects program 1-4. */
export const loadNumber = (half, sound, program) => BASE[half] + (program - 1) * 3 + (sound - 1);
/** Program change number that selects program 1-4 of a half; nothing is loaded. */
export const selectNumber = (half, program) => BASE[half] + 12 + (program - 1);
/** What a program change number means: { half, program, sound } (sound only when it loads), or null when the OS ignores it. */
export function meaning(n) {
  if (!(n >= 0 && n <= 47)) return null;
  const half = n >> 4, i = n & 15;
  return i < 12 ? { half, program: Math.floor(i / 3) + 1, sound: (i % 3) + 1 } : { half, program: i - 11 };
}
// Bn 60 (data increment) after it: with [84] = 3 the Mirage waits for it; with [84] = 2 it changes nothing
const change = (ctx, n) => [[0xc0 | ch(ctx), n], [0xb0 | ch(ctx), 0x60, 0x7f]];

export const PARAMS = [
  { key: 'half', label: 'Keyboard half', group: 'Sound', options: HALVES, noRandom: true, help: 'The half that Program and Load sound work on. Nothing is sent' },
  { key: 'sound', label: 'Sound on the disk', group: 'Sound', options: [1, 2, 3].map((n) => [n, `Sound ${n}`]), noRandom: true, help: 'A disk holds three lower and three upper sounds. Nothing is sent: use Load sound' },
  { key: 'program', label: 'Program', group: 'Sound', options: [1, 2, 3, 4].map((n) => [n, `Program ${n}`]), noRandom: true, help: 'Each sound has four programs. Program changes 12-15 (both), 28-31 (lower), 44-47 (upper)' },
  { key: 'omni', label: '[81] Omni', group: 'MIDI', options: [[0, 'Off'], [1, 'On']], noRandom: true, help: 'CC 124 / 125. On: it plays every channel. All notes stop' },
].map((p) => ({ ...p, offset: B[p.key], size: 1, section: 'all', min: p.options[0][0], max: p.options.at(-1)[0] }));

export function init() { const d = new Uint8Array(SIZE); d[B.sound] = 1; d[B.program] = 1; d[B.omni] = 1; return d; }
/** The messages of one setting. */
export function paramMsgs(key, d, ctx) {
  if (key === 'program') return change(ctx, selectNumber(d[B.half], d[B.program]));
  if (key === 'omni') return [[0xb0 | ch(ctx), d[B.omni] ? 0x7d : 0x7c, 0]];
  return [];
}
export const loadMsgs = (d, ctx) => change(ctx, loadNumber(d[B.half], d[B.sound], d[B.program]));
// The drive reads 13 tracks for a half, 26 for both. Until it has them the OS takes no program change ([84] is 0 meanwhile):
// the next message waits this long. The OS with an ideal drive needs 3 s and 5 s; a real drive is slower.
export const loadMs = (half) => (half === BOTH ? 15000 : 8000);

const panel = {
  key: 'remote', page: 'Sounds', icon: '◆', label: 'Mirage', size: SIZE, cols: 2, init, params: PARAMS, name: () => '', mainlib: false, generator: false,
  note: 'OS 3 takes program changes only: load a sound from the disk in the drive, select a program. The Mirage sends nothing back: the page shows what was last sent from here.',
  groupInfo: {
    Sound: { note: 'Load sound reads the disk in the drive. The half is silent meanwhile, and the next message waits until it is done.' },
    MIDI: { note: 'Omni changes only on the channel of [82]. It lasts until power off.' },
  },
  sendParam: (p, _v, d, ctx) => paramMsgs(p.key, d, ctx),
  actions: [
    { label: 'Load sound', title: 'Load this sound from the disk into the half and select the program',
      run: async (api) => {
        const d = api.data, m = meaning(loadNumber(d[B.half], d[B.sound], d[B.program]));
        const msgs = loadMsgs(d, api.g.ctx);
        api.toast(`${HALVES[m.half][1]}: sound ${m.sound}, program ${m.program}. Wait until the drive stops.`, 'info', loadMs(m.half));
        for (const [i, x] of msgs.entries()) await api.g.client.send(Uint8Array.from(x), i === msgs.length - 1 ? { gapAfter: loadMs(m.half) } : {});
      } },
  ],
};

// ------------------------------------------------------------------ demo mode
/** A Mirage with OS 3.2: what the OS does with the messages above (checked against the OS itself: tools/ensoniq/mirage/check_editor.mjs). */
export function simulate({ channel = 0, omni = true, func = 2 } = {}) {
  const st = { channel, omni, func, wait: null, lower: { sound: 1, program: 1 }, upper: { sound: 1, program: 1 }, loads: 0 };
  const apply = (n) => {
    const m = meaning(n);
    for (const h of [st.lower, st.upper].filter((_, i) => m.half === BOTH || m.half === i + 1)) { h.program = m.program; if (m.sound) h.sound = m.sound; }
    if (m.sound) st.loads++;
  };
  return {
    state: st,
    handle(b) {
      const s = b[0] & 0xf0, c = b[0] & 15;
      if (s === 0xf0 || !(st.omni || c === st.channel)) return [];
      if (s === 0xc0 && b[1] <= 47) { if (st.func === 2) apply(b[1]); else if (st.func === 3) st.wait = b[1]; }
      if (s !== 0xb0) return [];
      if (b[1] === 0x60 && st.wait !== null) { apply(st.wait); st.wait = null; }
      if (c === st.channel && b[1] === 0x7c) st.omni = false;
      if (c === st.channel && b[1] === 0x7d) st.omni = true;
      return [];
    },
  };
}

const def = {
  coverage: 'OS 3.1 and 3.2 take no SysEx: the editor loads sounds from the disk, selects programs 1-4 of each half and sets Omni. The Disk samples page turns disk images into WAV files and back. Not covered: parameters (no MIDI in this OS); MASOS. Checked in an emulator, not on hardware.',
  deviceId: false, identity: false, noSysex: true,
  sds: false, // no SysEx of any kind, so no Sample Dump Standard either
  minGap: 5,
  gapAfter: (bytes) => { const m = (bytes[0] & 0xf0) === 0xc0 ? meaning(bytes[1]) : null; return m?.sound ? 20 : 0; },
  unitSetup: [
    { name: '[84] MIDI Function Enable', value: '2 or 3', where: 'PARAM, 8, 4, VALUE, then the arrows', need: 'program changes: loading sounds and selecting programs.', required: true, more: '0 keys only, 1 with controllers, 2 with program changes. 3: it also waits for the + message, which the editor sends.' },
    { name: '[82] MIDI Channel', value: 'The channel on this page', where: 'PARAM, 8, 2, VALUE, then the arrows', need: 'Omni off and on; everything when [81] Omni is off.' },
    { name: 'Save the settings', value: 'On the boot disk', where: 'PARAM, 1, 4, ENTER', need: 'the settings above after power on.', more: 'The Mirage boots from a disk. It takes [21]-[25], [30], [73]-[79], [81]-[89], [91] and [92] from that disk.' },
  ],
  describe: () => null, simulate: () => simulate(),
  objects: [panel], pages: [diskSamples],
  midiNotes: [
    'Program changes 0-11 load sound 1-3 into both halves with program 1-4; 12-15 select program 1-4. Add 16 for the lower half, 32 for the upper.',
    'A sound loaded on the panel sends the same program change.',
    'Notes 36-96 with velocity, pitch bend, sustain (CC 64), all notes off (CC 123), Omni off / on (CC 124 / 125).',
    '[78] and [79] pick the controller for LFO depth and mix: 1 mod wheel, 2 breath, 4 foot, 6 data entry, 7 volume, 8 channel pressure, 9 key pressure.',
    'Clock, Start, Continue and Stop run its sequencer when [85] External Clock is on.',
    'SysEx: none with OS 3.1 and 3.2.',
  ],
};
def._test = { simulate, B, panel };
export default def;
