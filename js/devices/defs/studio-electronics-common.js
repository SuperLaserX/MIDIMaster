// Studio Electronics SE-1X, ATC-1, Omega 8 and Code: their controller lists and the definition they share. The units send their knobs as
// controllers and take the same ones; no document gives the layout of their SysEx dumps. See docs/devices/studio-electronics.md.

import { openTable, fx, sw } from './cc-unknown.js';
import { analogTranslator } from './cc-analog-translate.js';

const S = { osc: 'Oscillators', filter: 'Filter', env: 'Envelopes', mod: 'LFOs' };
const FREQ = { def: null, generator: false, help: 'The manual gives no scale for this value' };
const WAVES = { tri: 'Triangle', saw: 'Sawtooth', pulse: 'Pulse' };
/** Oscillator n from its first controller: frequency, triangle, sawtooth, pulse, then the pulse width. on: its plain wave. */
const osc = (n, at, pw, on, pulse = 'Pulse') => { const g = `Oscillator ${n}`, k = `o${n}`; return [
  fx(`${k}.freq`, 'osc', g, 'Frequency', at, FREQ), ...Object.entries(WAVES).map(([w, t], i) => sw(`${k}.${w}`, 'osc', g, w === 'pulse' ? pulse : t, at + 1 + i, { def: w === on ? 127 : 0 })), fx(`${k}.pw`, 'osc', g, 'Pulse width', pw, { def: 64 })]; };
const STAGE = [['a', 'Attack', 0], ['d', 'Decay', 64], ['s', 'Sustain', 100], ['r', 'Release', 20]];
const env = (n, at, amount, title = `Envelope ${n}`) => [...(amount === undefined ? [] : [fx(`e${n}.amount`, 'env', title, 'Amount', amount, { def: 0 })]), ...STAGE.map(([k, t, def], i) => fx(`e${n}.${k}`, 'env', title, t, at + i, { def }))];
const lfo = (n, at) => [fx(`l${n}.rate`, 'mod', `LFO ${n}`, 'Rate', at, { def: 64 }), fx(`l${n}.depth`, 'mod', `LFO ${n}`, 'Depth', at + 1, { def: 0 })];
const mix = (key, label, cc, def = 0) => fx(key, 'osc', 'Mixer', label, cc, { def });
const vcf = (cut, reso, track) => [fx('f.cutoff', 'filter', 'Filter', 'Frequency', cut, { def: 100 }), fx('f.reso', 'filter', 'Filter', 'Resonance', reso, { def: 0 }), ...(track === undefined ? [] : [fx('f.track', 'filter', 'Filter', 'Key tracking', track, { def: 64 })])];
const FILTER = 'Envelope 1 (filter)', AMP = 'Envelope 2 (amplifier)';

const omegaRows = () => [
  ...osc(1, 54, 59, 'saw').toSpliced(4, 0, sw('o1.sub', 'osc', 'Oscillator 1', 'Sub oscillator', 58, { def: 0 })), ...osc(2, 60, 70, null), sw('o2.sync', 'osc', 'Oscillator 2', 'Sync', 118, { def: 0 }),
  mix('m.1', 'Oscillator 1', 84, 127), mix('m.2', 'Oscillator 2', 85), mix('m.noise', 'Noise', 86), mix('m.xmod', 'Cross modulation', 87),
  ...vcf(88, 89, 90),
  fx('f.extmix', 'filter', 'External input', 'Mix', 98, { def: 0, help: 'With the CS80 type filter board: the frequency of its high pass. The unit does not send this one' }),
  fx('f.exttrig', 'filter', 'External input', 'Trigger level', 99, { def: null, help: 'With the CS80 type filter board: the resonance of its high pass. The unit does not send this one' }),
  ...env(1, 103, 102, FILTER), ...env(2, 107, undefined, AMP), ...env(3, 112, 111), ...lfo(1, 71), ...lfo(2, 73),
];
const omegaMap = (more) => ({ osc: [{ waves: { saw: 'o1.saw', pulse: 'o1.pulse', triangle: 'o1.tri' }, level: 'm.1', pw: 'o1.pw' }, { waves: { saw: 'o2.saw', pulse: 'o2.pulse', triangle: 'o2.tri' }, level: 'm.2', pw: 'o2.pw', sync: 'o2.sync' }], noise: 'm.noise', xmod: 'm.xmod', lfo: [{ rate: 'l1.rate' }, { rate: 'l2.rate' }], mode: 'poly', ...more });
const FILT = { cutoff: 'f.cutoff', resonance: 'f.reso', keyTrack: 'f.track', amount: 'e1.amount', env: ['e1.a', 'e1.d', 'e1.s', 'e1.r'] }, VCA = { env: ['e2.a', 'e2.d', 'e2.s', 'e2.r'] };

const DOC = 'Built from the controller list of the maker\'s manual. The list gives names but no scales, so values show as 0-127.';
const SETUP = {
  se1x: [{ name: 'CHANNEL', value: 'the channel on this page', where: 'MIDI EDIT PAGE #2: hold SHIFT and press the left arrow twice', need: 'everything.', required: true }, { name: 'MEM PROTECT', value: 'OFF or ON1', where: 'MIDI EDIT PAGE #2', need: 'pages that follow the front panel.', more: 'With ON2 the front panel pots do nothing.' }],
  omega: [{ name: 'CHAN', value: 'the channel on this page', where: 'Utility switch, edit page 2', need: 'everything.', required: true }, { name: 'MPRO', value: 'OFF', where: 'Utility switch, edit page 3', need: 'pages that follow the front panel.', more: 'With ON1 the knobs do nothing.' }],
};
const DUMP = { omega: 'Utility switch, edit page 4: choose one patch or the whole bank, then start the dump there', se1x: 'MIDI EDIT PAGE #2, SYSX:SEND PROGRAM: select one program or ALL, then press SAVE' };

export const UNITS = {
  'studio-electronics-omega-8': { label: 'Omega 8', rows: [...omegaRows(), fx('arp.tempo', 'mod', 'Arpeggiator', 'Tempo', 116, { def: 64 }), sw('arp.run', 'mod', 'Arpeggiator', 'Start / stop', 117, { def: 0, generator: false })], map: omegaMap({ filter: FILT, amp: VCA }), setup: SETUP.omega, dump: DUMP.omega, doc: DOC,
    note: 'A Multi patch receives its parts on the channels that follow. Store the sound on the unit, or save it in the Head Library.' },
  'studio-electronics-se-1x': { label: 'SE-1X', rows: [...osc(1, 54, 58, 'saw', 'Square'), ...osc(2, 59, 63, null, 'Square'), ...osc(3, 70, 74, null, 'Square'),
    mix('m.1', 'Oscillator 1', 87, 127), mix('m.2', 'Oscillator 2', 88), mix('m.3', 'Oscillator 3', 89), mix('m.noise', 'Noise', 90), mix('m.ring', 'Ring modulator', 91),
    ...vcf(92, 93, 94), ...env(1, 102, 95, FILTER), ...env(2, 106, undefined, AMP), ...env(3, 110, 114), ...env(4, 115, 119), ...lfo(1, 80), ...lfo(2, 82), ...lfo(3, 85),
    fx('g.time', 'mod', 'Play', 'Glide time', 5, { def: 0 }), sw('g.on', 'mod', 'Play', 'Glide', 65, { def: 0 }), fx('volume', 'mod', 'Play', 'Main volume', 7, { def: 100, generator: false }), fx('wheel', 'mod', 'Play', 'Modulation wheel', 1, { def: 0, generator: false })],
    map: { osc: [1, 2, 3].map((n) => ({ waves: { saw: `o${n}.saw`, pulse: `o${n}.pulse`, triangle: `o${n}.tri` }, level: `m.${n}`, pw: `o${n}.pw` })), noise: 'm.noise', ring: 'm.ring', filter: FILT, amp: VCA, lfo: [{ rate: 'l1.rate' }, { rate: 'l2.rate' }], glide: { time: 'g.time', on: 'g.on' }, mode: 'mono' },
    setup: SETUP.se1x, dump: DUMP.se1x, doc: DOC, note: 'Store the sound on the unit, or save it in the Head Library.' },
  'studio-electronics-atc-1': { label: 'ATC-1', rows: [...osc(1, 54, 58, 'saw'), ...osc(2, 59, 63, null), mix('m.1', 'Oscillator 1', 102, 127), mix('m.2', 'Oscillator 2', 103), mix('m.noise', 'Noise', 104),
    ...vcf(105, 106), fx('f.accent', 'filter', 'Filter', '303 accent', 119, { def: 0 }), ...env(1, 108, 107, FILTER), ...env(2, 114, undefined, AMP), ...env(3, 85, 84), ...lfo(1, 70), ...lfo(2, 72)],
    map: { osc: [1, 2].map((n) => ({ waves: { saw: `o${n}.saw`, pulse: `o${n}.pulse`, triangle: `o${n}.tri` }, level: `m.${n}`, pw: `o${n}.pw` })), noise: 'm.noise', filter: { ...FILT, keyTrack: undefined }, amp: VCA, lfo: [{ rate: 'l1.rate' }, { rate: 'l2.rate' }], mode: 'mono' },
    setup: [{ name: 'MIDI channel', value: 'the channel on this page', need: 'everything.', required: true }], dump: null, doc: 'Built from the public controller list of the midi.guide project, not from a document of the maker. The list gives names but no scales, so values show as 0-127.', note: 'Store the sound on the unit, or save it in the Head Library.',
    credits: { text: 'The controller list comes from the midi.guide project. Thanks to its authors.', link: 'The list', href: 'https://github.com/pencilresearch/midi' } },
  'studio-electronics-code': { label: 'Code', rows: [...omegaRows(),
    fx('c.table', 'filter', 'Filter control', 'Filter type', 116, { def: null, generator: false, help: 'Sweeps through the filter types of the voice. The manual does not list them' }), fx('c.delay', 'filter', 'Filter control', 'Envelope 1 delay', 81, { def: 0 }),
    ...[['down', 'Frequency down', 75, 'Halves the filter frequency'], ['up', 'Frequency up', 78, 'Sets the filter frequency to 100'], ['env', 'Envelope 1 up', 76, 'More of envelope 1'], ['reso', 'Resonance up', 79, 'Sets the resonance to 100'], ['invert', 'Invert', 77, 'Turns the filter envelope upside down'], ['decay', 'Decay down', 80, 'Halves the decay of envelope 1']].map(([k, t, cc, help]) => sw(`c.${k}`, 'filter', 'Filter control', t, cc, { def: 0, help, generator: false }))],
    map: omegaMap({ filter: FILT, amp: VCA }), setup: SETUP.omega, dump: DUMP.omega, doc: DOC, note: 'A Multi patch receives its parts on the channels that follow. Store the sound on the unit, or save it in the Head Library.' },
};

export function unitDef(id) {
  const u = UNITS[id], table = openTable(u.rows), sections = Object.entries(S).map(([key, label]) => ({ key, label }));
  return {
    coverage: `Every controller of the ${u.label}, live in both directions. ${u.doc} The unit cannot be read: a setting is unknown ("?") until it is set or moved. Not checked with the unit's own program or on hardware.`,
    fromDocs: true, deviceId: false, identity: false, ...(u.credits ? { credits: u.credits } : {}), ...(u.setup ? { unitSetup: u.setup } : {}),
    recognise: () => false, isOwn: () => false, requests: [], ...(u.dump ? { panelDump: { text: u.dump, quiet: 4000, expect: 1 } } : {}),
    simulate: () => table.simulate(),
    objects: [table.page({ key: 'sound', page: 'Sound', icon: '◆', label: 'Sound', unit: u.label, note: u.note, sections, ...analogTranslator({ id, label: u.label, table, map: u.map }) })],
    midiNotes: ['The knobs of the unit send the same controllers that it takes.', 'This editor sends controllers only: no SysEx, nothing that stores.'],
    _test: { table },
  };
}
