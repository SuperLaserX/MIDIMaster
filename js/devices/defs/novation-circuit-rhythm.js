// Novation Circuit Rhythm: every setting of the maker's Programmer's Reference Guide 5.2 (CC and NRPN). The unit does not tell its values and
// the guide has no SysEx. Its program was not opened: fromDocs. See docs/devices/novation-circuit-rhythm.md.

import { liveTable, names, num, ONOFF, CENTER } from './cc-live.js';

const N = 'Circuit Rhythm', TRACKS = 8, MID = { ...CENTER, max: 127 }, range = (n) => Array.from({ length: n }, (_, i) => i);
const channels = (ctx) => range(TRACKS).map((i) => (ctx?.settings?.circuitRhythm?.[i] ?? i) & 15);
const NOTES = [36, 38, 40, 41, 43, 45, 47, 48], NO_NAMES = 'The maker\'s guides give no names for these values';
const own = (g) => ({ group: g });
const TRACK = [
  { k: 'sample', ...own('Sample'), label: 'Sample', cc: 8, options: range(128).map((i) => [i, String(i + 1)]), help: 'Its number on the unit, 1 to 128' },
  { k: 'mode', ...own('Sample'), label: 'Playback mode', cc: 12, options: names('One Shot', 'Gated', 'Loop'), help: 'The order of the pads in Sample Mode View' },
  { k: 'reverse', ...own('Sample'), label: 'Reverse', cc: 14, ...ONOFF }, { k: 'choke', ...own('Sample'), label: 'Choke', cc: 15, ...ONOFF }, { k: 'slice', ...own('Sample'), label: 'Slice', cc: 16, ...ONOFF }, { k: 'slices', ...own('Sample'), label: 'Number of slices', cc: 17, min: 1, max: 16, def: 16 },
  { k: 'tune', ...own('Sound'), label: 'Tune', cc: 21, ...CENTER, min: 4, max: 124 }, { k: 'start', ...own('Sound'), label: 'Start', cc: 22 }, { k: 'startfine', ...own('Sound'), label: 'Start, fine', cc: 86 },
  { k: 'length', ...own('Sound'), label: 'Length', cc: 23, def: 127 }, { k: 'lengthfine', ...own('Sound'), label: 'Length, fine', cc: 87, def: 127 }, { k: 'slope', ...own('Sound'), label: 'Slope', cc: 24, ...MID }, { k: 'distortion', ...own('Sound'), label: 'Distortion', cc: 25 },
  { k: 'hpf', ...own('Sound'), label: 'HP filter', cc: 26 }, { k: 'lpf', ...own('Sound'), label: 'LP filter', cc: 27, def: 127 }, { k: 'reso', ...own('Sound'), label: 'Resonance', cc: 28 },
  { k: 'level', ...own('Mixer'), label: 'Level', cc: 29, def: 100, control: 'fader' }, { k: 'pan', ...own('Mixer'), label: 'Pan', cc: 30, ...MID }, { k: 'reverb', ...own('Mixer'), label: 'Reverb send', cc: 31 }, { k: 'delay', ...own('Mixer'), label: 'Delay send', cc: 32 },
  { k: 'side.source', ...own('Side chain'), label: 'Source', nrpn: [1, 0], options: range(8).map((i) => [i, `Track ${i + 1}`]) }, { k: 'side.attack', ...own('Side chain'), label: 'Attack', nrpn: [1, 1] }, { k: 'side.hold', ...own('Side chain'), label: 'Hold', nrpn: [1, 2] },
  { k: 'side.decay', ...own('Side chain'), label: 'Decay', nrpn: [1, 3] }, { k: 'side.depth', ...own('Side chain'), label: 'Depth', nrpn: [1, 4] },
];
export const TRACK_ROWS = range(TRACKS).flatMap((t) => TRACK.map(({ k, ...x }) => ({ key: `t${t + 1}.${k}`, section: `t${t + 1}`, ...x, ch: (ctx) => channels(ctx)[t] })));
const R = (key, section, group, label, x) => ({ key, section, group, label, ...x, ch: () => 15 });
const NUMS = (n, def) => ({ options: num(n), def, help: NO_NAMES });
export const PROJECT_ROWS = [
  R('rev.type', 'fx', 'Reverb', 'Type', { nrpn: [1, 18], options: names('Chamber', 'Small room', 'Large room', 'Small hall', 'Large hall', 'Great hall'), def: 2, help: 'The names of the other Circuits' }), R('rev.decay', 'fx', 'Reverb', 'Decay', { nrpn: [1, 19], def: 64 }), R('rev.damping', 'fx', 'Reverb', 'Damping', { nrpn: [1, 20], def: 64 }),
  R('dly.time', 'fx', 'Delay', 'Time', { nrpn: [1, 6], def: 64 }), R('dly.sync', 'fx', 'Delay', 'Time sync', { nrpn: [1, 7], ...NUMS(36, 20) }), R('dly.feedback', 'fx', 'Delay', 'Feedback', { nrpn: [1, 8], def: 64 }), R('dly.width', 'fx', 'Delay', 'Width', { nrpn: [1, 9], def: 127 }),
  R('dly.ratio', 'fx', 'Delay', 'Left-right ratio', { nrpn: [1, 10], options: names('1:1', '4:3', '3:4', '3:2', '2:3', '2:1', '1:2', '3:1', '1:3', '4:1', '1:4', '1:Off', 'Off:1'), def: 4, help: 'The names of the other Circuits' }), R('dly.slew', 'fx', 'Delay', 'Slew rate', { nrpn: [1, 11], def: 5 }),
  R('flt.freq', 'fx', 'Master filter', 'Frequency', { cc: 79, def: 64, format: (v) => (v === 64 ? 'Off' : v < 64 ? `Low pass ${v}` : `High pass ${v}`) }), R('flt.reso', 'fx', 'Master filter', 'Resonance', { cc: 71, def: 30 }), R('fx.bypass', 'fx', 'Master filter', 'FX bypass', { nrpn: [1, 21], ...ONOFF, help: 'On: no reverb and no delay' }),
  R('comp.on', 'fx', 'Compressor', 'Compressor', { nrpn: [1, 22], ...ONOFF, def: 1 }), R('comp.attack', 'fx', 'Compressor', 'Attack', { nrpn: [1, 23] }), R('comp.release', 'fx', 'Compressor', 'Release', { nrpn: [1, 24] }), R('comp.follow', 'fx', 'Compressor', 'Envelope follow', { nrpn: [1, 25] }), R('comp.clip', 'fx', 'Compressor', 'Soft clip', { nrpn: [1, 26], ...ONOFF, def: 1 }),
  R('in.level', 'fx', 'Audio input', 'Level', { cc: 90, def: 100, control: 'fader' }), R('in.monitor', 'fx', 'Audio input', 'Monitor', { nrpn: [1, 30], ...ONOFF, def: 1 }), R('in.pad', 'fx', 'Audio input', 'Gain padding', { nrpn: [1, 27], ...ONOFF }), R('in.routing', 'fx', 'Audio input', 'Routing', { nrpn: [1, 28], ...NUMS(2, 0) }), R('in.threshold', 'fx', 'Audio input', 'Threshold', { nrpn: [1, 29], ...ONOFF, def: 1 }),
  R('rep.on', 'grid', 'Beat Repeat', 'Beat Repeat', { cc: 39, ...ONOFF }), R('rep.rate', 'grid', 'Beat Repeat', 'Rate', { cc: 40, ...NUMS(11, 5) }), R('rep.mix', 'grid', 'Beat Repeat', 'Dry/wet', { cc: 41 }),
  R('rvs.on', 'grid', 'Reverser', 'Reverser', { cc: 42, ...ONOFF }), R('rvs.rate', 'grid', 'Reverser', 'Rate', { cc: 43, ...NUMS(4, 2) }),
  R('gate.on', 'grid', 'Gater', 'Gater', { cc: 44, ...ONOFF }), R('gate.rate', 'grid', 'Gater', 'Rate', { cc: 45, ...NUMS(12, 5) }),
  R('af.on', 'grid', 'Auto-Filter', 'Auto-Filter', { cc: 46, ...ONOFF }), R('af.type', 'grid', 'Auto-Filter', 'Filter type', { cc: 47, ...NUMS(4, 0) }), R('af.freq', 'grid', 'Auto-Filter', 'Frequency', { cc: 48, def: 80 }), R('af.reso', 'grid', 'Auto-Filter', 'Resonance', { cc: 52, def: 63 }), R('af.amount', 'grid', 'Auto-Filter', 'LFO amount', { cc: 49, def: 40 }), R('af.shape', 'grid', 'Auto-Filter', 'LFO shape', { cc: 50, ...NUMS(3, 0) }), R('af.rate', 'grid', 'Auto-Filter', 'LFO rate', { cc: 51, ...NUMS(14, 8) }),
  R('lofi.on', 'grid', 'Digitise', 'Digitise', { cc: 53, ...ONOFF }), R('lofi.bits', 'grid', 'Digitise', 'Bits', { cc: 54, def: 30 }), R('lofi.rate', 'grid', 'Digitise', 'Sample rate', { cc: 55, def: 30 }),
  R('ph.on', 'grid', 'Phaser', 'Phaser', { cc: 56, ...ONOFF }), R('ph.rate', 'grid', 'Phaser', 'Rate', { cc: 57, ...NUMS(14, 7) }), R('ph.depth', 'grid', 'Phaser', 'Depth', { cc: 58, def: 64 }), R('ph.feedback', 'grid', 'Phaser', 'Feedback', { cc: 59 }), R('ph.centre', 'grid', 'Phaser', 'Centre', { cc: 64 }),
  R('vin.on', 'grid', 'Vinyl Simulation', 'Vinyl Simulation', { cc: 60, ...ONOFF }), R('vin.filter', 'grid', 'Vinyl Simulation', 'Filter', { cc: 61, def: 64 }), R('vin.wobble', 'grid', 'Vinyl Simulation', 'Wobble', { cc: 62, def: 64 }), R('vin.crackle', 'grid', 'Vinyl Simulation', 'Crackle', { cc: 63, def: 64 }), R('vin.hiss', 'grid', 'Vinyl Simulation', 'Hiss', { cc: 65, def: 64 }),
];
const tracks = liveTable(TRACK_ROWS), project = liveTable(PROJECT_ROWS);

function simulate() {
  const st = { tracks: tracks.init(), project: project.init() }, rx = [tracks.receiver(), project.receiver()];
  return { state: st, handle(m) { st.tracks = rx[0](m, st.tracks, {}) ?? st.tracks; st.project = rx[1](m, st.project, {}) ?? st.project; return m[0] === 0xf0 && m[1] !== 0x7e && m[1] !== 0x7f ? null : []; } };
}
const NOT_READ = 'MIDI cannot read these values: the page starts from the guide\'s usual ones, and a change sends that value alone. Save the project on the unit to keep them.';
const page = (key, icon, label, T, sections, extra = {}) => ({
  key, mainlib: false, page: label, icon, label, size: T.size, init: T.init, params: T.params, cols: 3, fetchOnOpen: false, sections, layout: T.groups.map((group) => ({ group })), note: NOT_READ,
  sendAll: { label: 'Send all', title: 'Send every value of this page (heard at once, kept only when you save the project on the unit)', memory: false, build: (d, ctx) => T.all(d, ctx) }, receive: T.receiver(), ...extra,
});

export default {
  coverage: `Edits every setting of the ${N} that the maker's guide lists for MIDI, live: the eight sample tracks, side chains, reverb, delay, master filter, compressor, audio input and the Grid FX. Built from the guide, not checked with the unit's own program or on hardware. MIDI cannot read them. Samples, patterns and projects have no published format and are not edited.`,
  fromDocs: true, deviceId: false, identity: false,
  unitSetup: [
    { name: 'MIDI CC Rx', value: 'On', where: 'Hold Shift and press Save: pad 27. Press {play} Play to leave', need: 'everything this editor sends.', required: true, more: 'It is on when the unit leaves the factory.' },
    { name: 'MIDI channels', value: 'Tracks 1 to 8: 1 to 8', where: 'Hold Shift and press Save, press the track, then a pad of the top two rows', need: 'the Tracks page.', more: 'Other channels: set them in the editor too, with MIDI channels.' },
  ],
  minGap: 2, recognise: () => false, isOwn: () => false, simulate, requests: [],
  objects: [
    page('tracks', '◉', 'Tracks', tracks, range(TRACKS).map((t) => ({ key: `t${t + 1}`, label: `Track ${t + 1}` })), {
      groupInfo: { 'Side chain': { note: 'The hits of the source track lower the level of this one.' } },
      actions: [
        { label: 'Play the track', title: 'Plays the sample of the track that is shown', run: (api) => { const t = Math.max(0, Number(String(api.g.viewState?.tracks?.section ?? 't1').slice(1)) - 1) || 0; api.send([0x9f, NOTES[t], 100]); setTimeout(() => api.send([0x8f, NOTES[t], 0]), 200); } },
        { label: 'MIDI channels', title: 'Tell the editor which channels the unit uses, when they are not 1 to 8', run: async (api) => {
          const now = channels(api.ctx), options = range(15).map((i) => ({ value: String(i), label: String(i + 1) }));
          const f = await api.form('MIDI channels', range(TRACKS).map((t) => ({ key: `t${t}`, label: `Track ${t + 1}`, type: 'select', value: String(now[t]), options })), 'Use', 'Give the channels that Setup View shows on the unit.');
          if (f) api.g.host.device.update({ circuitRhythm: range(TRACKS).map((t) => Math.max(0, Math.min(14, Number(f[`t${t}`]) || 0))) });
        } },
      ],
    }),
    page('project', '≋', 'Effects', project, [{ key: 'fx', label: 'Reverb, delay and master' }, { key: 'grid', label: 'Grid FX' }]),
  ],
  midiNotes: ['Tracks 1 to 8 receive on channels 1 to 8; effects and project changes on 16.', 'Notes 36, 38, 40, 41, 43, 45, 47 and 48 on channel 16 play tracks 1 to 8.', 'A program change 0-63 on channel 16 selects a project, 64 and up at the end of the pattern.'],
  _test: { tracks, project },
};
