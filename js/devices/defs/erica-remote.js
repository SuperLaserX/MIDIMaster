// Remote pages of two Erica Synths units that take no system exclusive and never send their settings: Syntrx II (OS 1.05) and
// Bassline DB-01 (OS 1.10). What each takes was read in its own program and run there (docs/devices/erica-remote.md):
//   Syntrx II   Bn 00 00, Bn 20 bank (0 or 1), Cn 0-127: loads patch bank * 128 + number. Any other bank: ignored.
//               Bn 01 filter cutoff, Bn 46 / 47 joystick X / Y (the factory numbers of its two assignable controllers)
//   DB-01       Bn 00 00, Bn 20 bank (0-7 = A-H), Cn 0-15: next pattern. Program 16 up: ignored. Bn 01 modulation wheel
// Nothing comes back, so a page shows what was last sent from here.
const ch = (ctx) => (ctx?.channel ?? 0) & 15;
const cc = (ctx, n, v) => [0xb0 | ch(ctx), n, v & 127];
/** Bank select (both halves: the units add them up) and program change. */
export const select = (ctx, bank, program) => [cc(ctx, 0, 0), cc(ctx, 32, bank), [0xc0 | ch(ctx), program]];

const range = (n) => Array.from({ length: n }, (_, i) => i);
const ctl = (key, offset, label, number, help) => ({ key, offset, size: 1, label, min: 0, max: 127, cc: number, group: 'Controllers', help });

/** Demo mode and the tests: takes what the unit takes, answers nothing. */
function unit({ channel = 0, banks, programs, controllers }) {
  const s = { channel, msb: 0, lsb: 0, bank: 0, program: 0, cc: Object.fromEntries(controllers.map((c) => [c, null])) };
  return {
    state: s,
    handle(b) {
      if (b[0] >= 0xf0 || (b[0] & 15) !== s.channel) return [];
      const kind = b[0] & 0xf0;
      if (kind === 0xb0) { if (b[1] === 0) s.msb = b[2]; else if (b[1] === 32) s.lsb = b[2]; else if (b[1] in s.cc) s.cc[b[1]] = b[2]; }
      const bank = s.msb * 128 + s.lsb;
      if (kind === 0xc0 && bank < banks && b[1] < programs) Object.assign(s, { bank, program: b[1] });
      return [];
    },
  };
}

function remote({ label, coverage, note, choice, controls, first, unitSetup, midiNotes, sim }) {
  const params = [
    ...choice.map((p, i) => ({ size: 1, group: 'Select', noRandom: true, min: 0, max: p.options.at(-1)[0], offset: i, ...p })),
    ...controls,
  ].map((p) => ({ section: 'all', ...p }));
  const size = params.length;
  const init = () => { const d = new Uint8Array(size); for (const p of controls) d[p.offset] = p.rest ?? 0; return d; };
  const page = {
    key: 'remote', page: 'Remote', icon: '◆', label, size, cols: 2, init, params, name: () => '', mainlib: false, generator: false, note,
    sendParam: (p, v, d, ctx) => (p.cc != null ? [cc(ctx, p.cc, d[p.offset])] : first(d, ctx)),
  };
  const def = {
    coverage, deviceId: false, identity: false, noSysex: true, sds: false, minGap: 2, unitSetup,
    describe: () => null, simulate: (o = {}) => unit({ ...sim, ...o }), objects: [page], midiNotes,
  };
  def._test = { page };
  return def;
}
const CHANNEL = { name: 'MIDI channel', value: 'The channel on this page', where: 'In its MIDI settings (see its manual)', need: 'everything on this page.' };

export const syntrx2 = () => remote({
  label: 'Syntrx II',
  coverage: 'Remote page, not an editor: the Syntrx II takes no SysEx and never sends its settings. The page loads patches 0-255 and moves the cutoff and the joystick. Checked with its OS 1.05 in an emulator, not on hardware.',
  note: 'Loads patches and moves the cutoff and the joystick. The Syntrx II sends nothing back: the page shows what you last sent.',
  choice: [{ key: 'patch', label: 'Patch', options: range(256).map((n) => [n, `Patch ${n}`]), help: 'Loads this patch from the memory of the Syntrx II. Changes that you did not save on the unit are lost' }],
  first: (d, ctx) => select(ctx, d[0] >> 7, d[0] & 127),
  controls: [
    { ...ctl('cutoff', 1, 'Filter cutoff', 1, 'CC 1. 64: no change to the cutoff of the panel'), rest: 64 },
    { ...ctl('joyx', 2, 'Joystick X', 70, 'CC 70, the factory number'), rest: 64 },
    { ...ctl('joyy', 3, 'Joystick Y', 71, 'CC 71, the factory number'), rest: 64 },
  ],
  unitSetup: [CHANNEL, { name: 'Joystick controllers', value: 'CC 70 and CC 71', where: 'In its MIDI settings (see its manual)', need: 'Joystick X and Y.', more: 'These are the numbers from the factory.' }],
  midiNotes: ['Bank select CC 32 (0 or 1), then program change 0-127: loads patch 0-255.', 'Notes, pitch bend, CC 1 cutoff, CC 70 / 71 joystick X / Y, CC 123 all notes off, clock.', 'It sends nothing over MIDI.'],
  sim: { banks: 2, programs: 128, controllers: [1, 70, 71] },
});

export const db01 = () => remote({
  label: 'Bassline DB-01',
  coverage: 'Remote page, not an editor: the DB-01 takes no SysEx and never sends its patterns or settings. The page selects a bank and a pattern and moves the modulation wheel. Checked with its OS 1.10 in an emulator, not on hardware.',
  note: 'Selects patterns and moves the modulation wheel. The DB-01 sends nothing back: the page shows what you last sent.',
  choice: [
    { key: 'bank', label: 'Bank', options: range(8).map((n) => [n, `Bank ${'ABCDEFGH'[n]}`]), help: 'Bank and pattern go to the unit together' },
    { key: 'pattern', label: 'Pattern', options: range(16).map((n) => [n, `Pattern ${n + 1}`]), help: 'Program change 0-15' },
  ],
  first: (d, ctx) => select(ctx, d[0], d[1]),
  controls: [ctl('wheel', 2, 'Modulation wheel', 1, 'CC 1')],
  unitSetup: [CHANNEL, { name: 'OS', value: '1.07 or newer', where: 'Update from the maker', need: 'Bank and Pattern.', more: 'Older versions take no program change.' }],
  midiNotes: ['Bank select CC 32 (0-7), then program change 0-15: selects the pattern.', 'Notes, pitch bend, CC 1 modulation wheel, CC 123 all notes off, clock.'],
  sim: { banks: 8, programs: 16, controllers: [1] },
});
