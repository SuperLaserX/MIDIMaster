// Roland GP-8 guitar effects processor (1987): from its owner's manual, MIDI implementation 1.00 and p. 16-27 (fromDocs, docs/devices/roland-gp8.md).
// Address of two bytes, 14 bits: 0mgbbbnn 0npppppp. m 0: the patch that plays, 1: memory; group, bank and number 1-8; 50 bytes, 27 settings and a name.

import { bossMe, P, list, onOff, range, clamp, stagesOf, modulationOf, msOf } from './boss-me-multi.js';

const SIZE = 50, FIFTY = { format: (v) => (v > 50 ? `+${v - 50}` : String(v - 50)), parse: (t) => Number.parseInt(t, 10) + 50 };
const half = (a, b) => ({ options: [[0, a], [100, b]], control: 'list' }), SWITCH = { options: [[0, 'Off'], [100, 'On']], control: 'switch' };
/** The effects in the order of the signal: name, byte and bit of the switch. */
const EFFECTS = [['Dynamic filter', 1, 0], ['Compressor', 1, 1], ['Turbo over drive', 1, 2], ['Distortion', 1, 3], ['Phaser', 0, 0], ['Equalizer', 0, 1], ['Digital delay', 0, 2], ['Digital chorus', 0, 3]];
const [F, C, O, X, H, E, D, U] = EFFECTS.map((e) => e[0]), PEDAL = 'Pedal and outputs', on = (d, i) => (d[EFFECTS[i][1]] >> EFFECTS[i][2]) & 1;
const TIME = { size: 2, bytes: 2, get: (d) => (d[0x15] << 7) | d[0x16], set: (d, v) => { d[0x15] = v >> 7; d[0x16] = v & 127; }, unit: 'ms' };
const K = (at, group, label, more) => P(`b${at.toString(16)}`, at, group, label, 100, more);
const SOUND = [
  K(2, F, 'Sensitivity'), K(3, F, 'Cutoff frequency'), K(4, F, 'Q'), K(5, F, 'Direction', half('Down', 'Up')),
  K(6, C, 'Attack'), K(7, C, 'Sustain'), K(8, O, 'Tone'), K(9, O, 'Drive'), K(10, O, 'Turbo', SWITCH), K(11, X, 'Tone'), K(12, X, 'Distortion'),
  K(13, H, 'Rate'), K(14, H, 'Depth'), K(15, H, 'Resonance'), K(16, E, 'High level', FIFTY), K(17, E, 'Mid level', FIFTY), K(18, E, 'Low level', FIFTY), K(19, E, 'Output level'),
  K(20, D, 'Effect level'), P('time', 0x15, D, 'Delay time', 1000, TIME), K(0x17, D, 'Feedback'),
  K(0x18, U, 'Rate'), K(0x19, U, 'Depth'), K(0x1a, U, 'Effect level', { help: '70 is as loud as the direct sound' }), K(0x1b, U, 'Pre delay'), K(0x1c, U, 'Feedback'), K(0x1d, PEDAL, 'Master volume'),
];
const params = [
  ...EFFECTS.map(([t, b, s], i) => ({ ...P(`on${i}`, b, 'Effects', t, 1, onOff), shift: s, bits: 1 })), ...SOUND,
  P('ev5', 0x1e, PEDAL, 'Expression pedal moves', SOUND.length, list('Off', ...SOUND.map((p) => (p.group === PEDAL ? p.label : `${p.group}: ${p.label}`)))),
  K(0x1f, PEDAL, 'External control 1', SWITCH), K(0x20, PEDAL, 'External control 2', SWITCH),
];

const NAME = { at: 0x21, length: 16 };
const init = () => { const d = new Uint8Array(SIZE); d.set([0, 0, 50, 50, 50, 100, 50, 50, 50, 50, 0, 50, 50, 30, 50, 30, 50, 50, 50, 70, 50, 3, 16, 30, 30, 50, 70, 10, 0, 70]); d.fill(32, NAME.at, NAME.at + NAME.length); return d; };
const tag = (d) => range(8).filter((i) => on(d, i)).map((i) => EFFECTS[i][0]).join(' > ') || 'No effects', near = (x) => clamp(x * 100, 0, 100);

function toEffects(d) {
  const e = {}, n = (i) => d[i] / 100;
  if (on(d, 0)) e.wah = { type: 'Auto wah', level: 1 };
  if (on(d, 1)) e.dynamics = { type: 'compressor', level: 1, stages: [{ type: 'compressor' }] };
  if (on(d, 2) || on(d, 3)) e.distortion = on(d, 2) ? { type: 'Overdrive', drive: n(9), level: 1 } : { type: 'Distortion', drive: n(12), level: 1 };
  if (on(d, 4)) e.modulation = { type: 'Phaser', rate: n(13), depth: n(14), feedback: n(15), level: 1 };
  if (on(d, 5)) e.eq = { type: 'EQ', level: 1, bands: [{ name: 'Low', kind: 'lowshelf', hz: 100, gain: (d[18] - 50) * 0.24 }, { name: 'Mid', kind: 'peak', hz: 1000, q: 1, gain: (d[17] - 50) * 0.24 }, { name: 'High', kind: 'highshelf', hz: 5000, gain: (d[16] - 50) * 0.24 }] };
  if (on(d, 6)) e.delay = { type: 'Delay', ms: TIME.get(d), feedback: n(0x17), level: n(20) };
  if (on(d, 7)) e.chorus = { type: 'Chorus', rate: n(0x18), depth: n(0x19), feedback: n(0x1c), level: n(0x1a) };
  return e;
}
function fromEffects(fx, d, used) {
  const turn = (i) => { d[EFFECTS[i][1]] |= 1 << EFFECTS[i][2]; };
  if (fx.wah) { turn(0); used('wah', 'Wah as Dynamic filter'); }
  if (stagesOf(fx).some((s) => /comp|limit/i.test(s.type ?? ''))) { turn(1); used('dynamics', 'Dynamics as Compressor'); }
  if (fx.distortion) { const od = /over|\bod\b|tube|warm|crunch|clean/i.test(fx.distortion.type ?? ''); turn(od ? 2 : 3); d[od ? 9 : 12] = near(fx.distortion.drive ?? 0.5); used('distortion', `Distortion as ${od ? O : X}`); }
  const bands = (fx.eq?.bands ?? []).filter((b) => b?.gain);
  if (bands.length) { turn(5); for (const b of bands) d[/low/.test(b.kind ?? '') ? 18 : /high/.test(b.kind ?? '') ? 16 : 17] = clamp(50 + b.gain / 0.24, 0, 100); used('eq', 'EQ as Equalizer'); }
  for (const [k, m] of ['modulation', 'chorus'].map((k) => [k, fx[k]]).filter((x) => x[1])) {
    const phase = /phas/i.test(m.type ?? ''), at = phase ? 13 : 0x18; if (on(d, phase ? 4 : 7)) continue;
    turn(phase ? 4 : 7); d[at] = near(m.rate ?? 0.3); d[at + 1] = near(m.depth ?? 0.5); if (m.feedback !== undefined) d[phase ? 15 : 0x1c] = near(Math.abs(m.feedback)); if (!phase) d[0x1a] = near(m.level ?? 0.7); used(k, `Modulation as ${phase ? H : U}`);
  }
  if (fx.delay) { turn(6); TIME.set(d, clamp(msOf(fx.delay), 0, 1000)); d[0x17] = near(fx.delay.feedback ?? 0.3); d[20] = near(fx.delay.level ?? 0.5); used('delay', 'Delay as Digital delay'); }
}
const demo = (i) => { const d = init(), at = [[0, 2], [0, 4], [8, 8], [4, 0], [1, 2], [6, 8], [12, 1], [2, 6]][i % 8]; d[0] = at[0]; d[1] = at[1]; d[9] = 20 + (i % 70); d[12] = 90 - (i % 70); d[16] = 60; d[18] = 55; TIME.set(d, 80 + 7 * i); [...`Demo ${i + 1}`].forEach((c, k) => { d[NAME.at + k] = c.charCodeAt(0); }); return d; };

export default bossMe({
  id: 'roland-gp8', unit: 'Roland GP-8', model: 0x13, size: SIZE, width: 2, params, init, tag, toEffects, fromEffects, demo, name: NAME, programs: 128,
  banks: range(2).map((g) => [g, `Group ${'AB'[g]}`, 64 * g, 64]), slotLabel: (s) => `${'AB'[s >> 6]}-${((s >> 3) & 7) + 1}-${(s & 7) + 1}`,
  base: (s) => [0x40 | (s >> 1), (s & 1) << 6],
  locate: ([a, b]) => { const at = b & 63; if (at >= SIZE || (a < 64 && (a || b > 63))) return null; return { slot: a < 64 ? -1 : ((a & 63) << 1) | (b >> 6), at }; },
  layout: ['Effects', ...EFFECTS.map((e) => e[0]), PEDAL].map((group) => ({ group })),
  note: 'The patch that plays. The effects work in the order of the list.',
  storeNote: 'Store writes a patch into the memory of the unit.',
  coverage: 'Edits every setting of a patch and stores the 128 patches. Built from the owner\'s manual, not checked on a unit.',
  unitSetup: [
    { name: 'MIDI channel', value: 'the channel on this page', where: 'MIDI button, MIDI CHANNEL', need: 'reading, changes and storing.', required: true },
    { name: 'Selector switch', value: 'MIDI IN', where: 'rear panel', need: 'taking messages from the editor.', required: true },
  ],
});
