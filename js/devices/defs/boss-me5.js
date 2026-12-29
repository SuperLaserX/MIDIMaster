// Boss ME-5 guitar multiple effects (1988): from its owner's manual, MIDI implementation 1.00 and p. 25-41 (fromDocs, docs/devices/boss-me5.md).
// Address of two bytes: 000mggbb 0nnppppp. m 0: the patch that plays, 1: memory; group, bank and number 1-4; 26 settings.

import { bossMe, P, list, signed, onOff, range, clamp, stagesOf, modulationOf, msOf, secondsOf } from './boss-me-multi.js';

const SIZE = 26, D13 = ['0', '1.0', '1.5', '2.0', '2.5', '3.0', '3.5', '4.0', '4.5', '5.0', '5.5', '6.0', '7.0'];
const L13 = { format: (v) => D13[v] ?? String(v), parse: (t) => D13.reduce((b, x, i) => (Math.abs(x - Number.parseFloat(t)) < Math.abs(D13[b] - Number.parseFloat(t)) ? i : b), 0) };
const TENTH = { format: (v) => (v / 10).toFixed(1), parse: (t) => Math.round(Number.parseFloat(t) * 10) }, SIX = signed(6);
const EFFECTS = ['Compressor', 'Overdrive / distortion', 'Equalizer', 'Chorus / flanger', 'Reverb / delay'], SHORT = ['Compressor', '', 'Equalizer', '', ''];
const DRIVES = ['Normal overdrive', 'Strong overdrive', 'Distortion'], MODES = ['Chorus', 'Flanger 1', 'Flanger 2', 'Flanger 3', 'Flanger 4'], ROOMS = ['Room', 'Hall 1', 'Hall 2', 'Plate', 'Gated reverb', 'Delay'];
const [C, O, E, M, R] = EFFECTS, isDelay = (d) => d[20] === 5, on = (d, i) => (d[0] >> i) & 1;
const params = [
  ...EFFECTS.map((t, i) => ({ ...P(`on${i}`, 0, 'Effects', t, 1, onOff), shift: i, bits: 1 })), P('send', 19, 'Effects', 'Send / return', 1, onOff), P('gate', 18, 'Effects', 'Noise suppressor threshold', 7), P('master', 25, 'Effects', 'Master level', 70, { ...TENTH, help: '5.0 gives the level of the input' }),
  P('sustain', 1, C, 'Sustain', 12, L13), P('attack', 2, C, 'Attack', 7), P('ctone', 3, C, 'Tone', 12, SIX), P('clevel', 4, C, 'Level', 12, L13),
  P('dmode', 5, O, 'Mode', 2, list(...DRIVES)), P('drive', 6, O, 'Drive', 7), P('dlevel', 7, O, 'Level', 7),
  P('high', 8, E, 'High level', 12, SIX), P('midf', 9, E, 'Mid frequency', 2, list('0.5 kHz', '1.0 kHz', '2.0 kHz')), P('mid', 10, E, 'Mid level', 12, SIX), P('low', 11, E, 'Low level', 12, SIX), P('total', 12, E, 'Total level', 12, SIX),
  P('mmode', 13, M, 'Mode', 4, { ...list(...MODES), relayout: true }), P('rate', 14, M, 'Rate', 70, TENTH), P('depth', 15, M, 'Depth', 12, L13), P('res', 16, M, 'Resonance', 12, { ...L13, dynamic: (d) => ({ hidden: d[13] === 0 }) }), P('mlevel', 17, M, 'Effect level', 12, L13),
  P('rmode', 20, R, 'Mode', 5, { ...list(...ROOMS), relayout: true, set: (d, v) => { d[20] = v; if (v < 5) d[21] = Math.min(d[21], 15); } }),
  P('time', 21, R, 'Time', 49, { format: (v) => String(v + 1), parse: (t) => Number.parseInt(t, 10) - 1, dynamic: (d) => (isDelay(d) ? { label: 'Delay time, step', max: 49, help: 'The unit shows 0.1 to 50 for the 50 steps: 1 to 500 ms' } : { label: d[20] === 4 ? 'Gate time, step' : 'Time, step', max: 15, help: 'The unit shows 0 to 7.0 for the 16 steps' }) }),
  P('fb', 22, R, 'Delay feedback', 7, { dynamic: (d) => ({ hidden: !isDelay(d) }) }), P('rtone', 23, R, 'Tone', 7), P('rlevel', 24, R, 'Effect level', 12, L13),
].map((p) => (p.key === 'rmode' ? { ...p, bytes: 2 } : p));

const init = () => Uint8Array.from([0, 6, 3, 6, 9, 0, 3, 4, 6, 1, 6, 6, 6, 0, 30, 6, 0, 6, 2, 0, 1, 5, 2, 4, 5, 50]);
const word = (d, i) => SHORT[i] || (i === 1 ? DRIVES[d[5]] : i === 3 ? MODES[d[13]] : ROOMS[d[20]]) || '?';
const tag = (d) => range(5).filter((i) => on(d, i)).map((i) => word(d, i)).join(' > ') || 'No effects';
const near = (x, max) => clamp(x * max, 0, max), HZ = [500, 1000, 2000];
// times that the unit does not tell: our estimate, the steps rise evenly on a logarithmic scale
const delayMs = (v) => 500 ** (v / 49), delayStep = (ms) => clamp((49 * Math.log(clamp(ms, 1, 500))) / Math.log(500), 0, 49), reverbS = (v) => 0.3 + 0.35 * v;

function toEffects(d) {
  const e = {}, stages = [];
  if (on(d, 0)) stages.push({ type: 'compressor' }); if (d[18]) stages.push({ type: 'gate' }); if (stages.length) e.dynamics = { type: stages[0].type, level: 1, stages };
  if (on(d, 1)) e.distortion = { type: d[5] === 2 ? 'Distortion' : 'Overdrive', drive: d[6] / 7, level: 1 };
  if (on(d, 2)) e.eq = { type: 'EQ', level: 1, bands: [{ name: 'Low', kind: 'lowshelf', hz: 100, gain: d[11] * 2 - 12 }, { name: 'Mid', kind: 'peak', hz: HZ[d[9]] ?? 1000, q: 1, gain: d[10] * 2 - 12 }, { name: 'High', kind: 'highshelf', hz: 5000, gain: d[8] * 2 - 12 }] };
  if (on(d, 3)) e.modulation = { type: d[13] ? 'Flanger' : 'Chorus', rate: d[14] / 70, depth: d[15] / 12, level: d[17] / 12 };
  if (on(d, 4)) { if (isDelay(d)) e.delay = { type: 'Delay', ms: Math.round(delayMs(d[21])), feedback: d[22] / 7, level: d[24] / 12 }; else e.reverb = { type: ROOMS[d[20]], seconds: reverbS(d[21]), level: d[24] / 12 }; }
  return e;
}
function fromEffects(fx, d, used) {
  const turn = (i) => { d[0] |= 1 << i; }, stages = stagesOf(fx), mod = modulationOf(fx);
  if (stages.some((s) => /comp|limit/i.test(s.type ?? ''))) { turn(0); used('dynamics', 'Dynamics as Compressor'); } if (stages.some((s) => /gate|suppress/i.test(s.type ?? ''))) { d[18] = 4; used('dynamics', 'Gate as Noise suppressor'); } else d[18] = 0;
  if (fx.distortion) { turn(1); d[5] = /over|\bod\b|tube|warm|crunch|clean/i.test(fx.distortion.type ?? '') ? 0 : 2; d[6] = near(fx.distortion.drive ?? 0.5, 7); used('distortion', `Distortion as ${DRIVES[d[5]]}`); }
  const bands = (fx.eq?.bands ?? []).filter((b) => b?.gain);
  if (bands.length) { turn(2); const put = (i, b) => { d[i] = clamp(6 + b.gain / 2, 0, 12); }; for (const b of bands) { if (/low/.test(b.kind ?? '')) put(11, b); else if (/high/.test(b.kind ?? '')) put(8, b); else { put(10, b); if (b.hz > 0) d[9] = b.hz < 707 ? 0 : b.hz < 1414 ? 1 : 2; } } used('eq', 'EQ as Equalizer'); }
  if (mod) { const fl = /flang|phas/i.test(mod[1].type ?? ''); turn(3); d[13] = fl ? 1 : 0; d[14] = near(mod[1].rate ?? 0.4, 70); d[15] = near(mod[1].depth ?? 0.5, 12); d[17] = near(mod[1].level ?? 0.5, 12); used(mod[0], `Modulation as ${word(d, 3)}`); }
  if (fx.reverb && (!fx.delay || (fx.reverb.level ?? 1) >= (fx.delay.level ?? 1))) { const t = fx.reverb.type ?? ''; turn(4); d[20] = /gate/i.test(t) ? 4 : /plate/i.test(t) ? 3 : /room|ambien/i.test(t) ? 0 : 1; d[21] = clamp((secondsOf(fx.reverb) - 0.3) / 0.35, 0, 15); d[24] = near(fx.reverb.level ?? 0.5, 12); used('reverb', `Reverb as ${ROOMS[d[20]]}`); }
  else if (fx.delay) { turn(4); d[20] = 5; d[21] = delayStep(msOf(fx.delay)); d[22] = near(fx.delay.feedback ?? 0.3, 7); d[24] = near(fx.delay.level ?? 0.5, 12); used('delay', 'Delay as Delay'); }
}
const demo = (i) => { const d = init(); d[0] = [1, 2, 16, 8, 18, 9, 22, 26][i % 8]; d[5] = i % 3; d[8] = 9; d[11] = 8; d[13] = (i >> 1) % 5; d[20] = i % 6; d[21] = d[20] === 5 ? 20 + (i % 20) : i % 16; return d; };

export default bossMe({
  id: 'boss-me5', unit: 'Boss ME-5', model: 0x1f, size: SIZE, width: 2, params, init, tag, toEffects, fromEffects, demo, programs: 64,
  banks: range(4).map((g) => [g, `Group ${g + 1}`, 16 * g, 16]), slotLabel: (s) => `${(s >> 4) + 1}-${((s >> 2) & 3) + 1}-${(s & 3) + 1}`,
  base: (s) => [0x10 | (s >> 2), (s & 3) << 5],
  locate: ([a, b]) => { const at = b & 31; if (at >= SIZE || a > 31 || b > 127 || (a < 16 && (a || b > 31))) return null; return { slot: a < 16 ? -1 : ((a & 15) << 2) | (b >> 5), at }; },
  layout: ['Effects', ...EFFECTS].map((group) => ({ group })),
  note: 'The patch that plays: changes are heard at once.',
  storeNote: 'Patches have no names: Read names shows the effects that are on.',
  coverage: 'Edits every setting of a patch and stores the 64 patches. Built from the owner\'s manual, not checked on a unit.',
  unitSetup: [
    { name: 'MIDI channel', value: 'the channel on this page', where: 'MIDI button', need: 'reading, changes and storing.', required: true },
    { name: 'Play mode', value: 'on', where: 'PLAY button', need: 'taking patches from the editor.' },
  ],
});
