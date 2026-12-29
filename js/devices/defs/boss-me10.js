// Boss ME-10 guitar multiple effects (1992): from its owner's manual, MIDI implementation 1.00 and p. 24-53 (fromDocs, docs/devices/boss-me10.md).
// Address of three bytes: 0 / 0 / setting: the patch that plays (then 0 / 0 / 38H lets the sound change), 1 / 0-127 / setting: memory, 2 / 0 / setting:
// the settings of Manual mode. 56 settings; 11H, 34H and 36H are not used.

import { bossMe, P, list, signed, onOff, range, clamp, stagesOf, modulationOf, msOf, secondsOf } from './boss-me-multi.js';

const SIZE = 56, CHANGE = 0x38, FIFTY = signed(50), TWELVE = signed(12), CUT = { format: (v) => String(v - 12), parse: (t) => Number.parseInt(t, 10) + 12 };
const DRIVES = ['Overdrive 1', 'Overdrive 2', 'Distortion 1', 'Distortion 2'], MODES = ['Phaser', 'Flanger', 'Pitch shifter'], ROOMS = ['Hall 1', 'Hall 2', 'Room 1', 'Room 2', 'Plate 1', 'Plate 2'], FREQS = ['200 Hz', '250 Hz', '315 Hz', '400 Hz', '500 Hz', '630 Hz', '800 Hz', '1.00 kHz', '1.25 kHz', '1.60 kHz', '2.00 kHz'];
const HZ = FREQS.map((t) => Number.parseFloat(t) * (/k/.test(t) ? 1000 : 1));
/** The switches: name, byte, bit. */
const SWITCHES = [['Compressor', 0, 6], ['Overdrive / distortion', 0, 5], ['Noise suppressor', 0, 4], ['Send / return', 0, 3], ['Equalizer / wah', 0, 2], ['Phaser / flanger / pitch shifter', 0, 1], ['Delay', 0, 0], ['Chorus', 1, 6], ['Reverb', 1, 5], ['Guitar amp simulator', 1, 4]];
const [C, O, N, , E, M, D, CH, R] = SWITCHES.map((s) => s[0]), on = (d, i) => (d[SWITCHES[i][1]] >> SWITCHES[i][2]) & 1;
const drive = (d) => d[2] & 3, wah = (d) => (d[3] >> 5) & 1, mode = (d) => (d[3] >> 3) & 3, room = (d) => d[3] & 7, two = (d, i) => (d[i] << 7) | d[i + 1];
const pair = (i) => ({ size: 2, bytes: 2, get: (d) => two(d, i), set: (d, v) => { d[i] = v >> 7; d[i + 1] = v & 127; } });
const DELAY = { format: (v) => (v < 999 ? `${v + 1} ms` : `${(1 + (v - 999) / 100).toFixed(2)} s`), parse: (t) => { const x = Number.parseFloat(t), ms = /ms/.test(t) || !/s/.test(t) ? x : 1000 * x; return ms < 1000 ? Math.round(ms) - 1 : 999 + Math.round((ms - 1000) / 10); } };
const shown = (k) => ({ dynamic: (d) => ({ hidden: mode(d) !== k }) }), eq = (w) => ({ dynamic: (d) => ({ hidden: wah(d) !== w }) });
/** What expression pedal 1 moves: name, highest value, display. */
const F = FIFTY, TARGETS = [['Off', 0], [`${C}: Sustain`, 100], [`${C}: Attack`, 100], [`${C}: Tone`, 100, F], [`${C}: Level`, 100], ['Drive: Mode', 3, { options: DRIVES.map((x, i) => [i, x]), control: 'list' }], ['Drive: Drive', 100], ['Drive: Tone', 100, F], ['Drive: Level', 100], ['Wah: Pedal', 100],
  ...['Manual', 'Rate', 'Depth', 'Resonance', 'Effect level'].map((x) => [`Phaser: ${x}`, 100]), ...['Rate', 'Depth', 'Resonance', 'Effect level'].map((x) => [`Flanger: ${x}`, 100]),
  ['Pitch shifter: Chromatic', 120, { help: 'The unit shows -12 to +12 for 0 to 120' }], ['Pitch shifter: Feedback', 100], ['Pitch shifter: Mix balance', 100, F], ['Delay: Time', 120, { help: 'The unit shows 1 ms to 1.20 s for 0 to 120' }], ['Delay: Feedback', 100], ['Delay: Effect level', 100],
  ['Chorus: Rate', 100], ['Chorus: Depth', 100], ['Chorus: Effect level', 100], ['Reverb: Time', 100], ['Reverb: Effect level', 100], ['Master level', 100]];
const PEDAL = 'Expression pedal 1', end = (k, at, label) => P(k, at, PEDAL, label, 120, { dynamic: (d) => { const [, max, x] = TARGETS[d[0x33]] ?? ['', 120]; return max ? { max, ...x } : { hidden: true }; } });
const five = (k, at, g, m) => ['Manual', 'Rate', 'Depth', 'Resonance', 'Effect level'].map((t, i) => P(`${k}${i}`, at + i, g, t, 100, shown(m)));
const params = [
  ...SWITCHES.map(([t, b, s], i) => ({ ...P(`on${i}`, b, 'Effects', t, 1, onOff), shift: s, bits: 1 })), P('master', 0x32, 'Effects', 'Master level', 100),
  P('sustain', 4, C, 'Sustain', 100), P('attack', 5, C, 'Attack', 100), P('ctone', 6, C, 'Tone', 100, FIFTY), P('clevel', 7, C, 'Level', 100),
  { ...P('dmode', 2, O, 'Mode', 3, list(...DRIVES)), shift: 0, bits: 2 }, P('drive', 8, O, 'Drive', 100), P('dtone', 9, O, 'Tone', 100, FIFTY), P('dlevel', 10, O, 'Level', 100),
  P('gate', 11, N, 'Threshold', 100),
  { ...P('emode', 3, E, 'Mode', 1, { ...list('Equalizer', 'Wah'), relayout: true }), shift: 5, bits: 1 }, P('high', 12, E, 'High level', 24, { ...TWELVE, ...eq(0) }), P('midf', 13, E, 'Mid frequency', 10, { ...list(...FREQS), ...eq(0) }), P('mid', 14, E, 'Mid level', 24, { ...TWELVE, ...eq(0) }), P('low', 15, E, 'Low level', 24, { ...TWELVE, ...eq(0) }), P('total', 16, E, 'Total level', 24, { ...TWELVE, ...eq(0) }), P('wah', 18, E, 'Wah pedal', 100, eq(1)),
  { ...P('mmode', 3, M, 'Mode', 2, { ...list(...MODES), relayout: true }), shift: 3, bits: 2 }, ...five('ph', 0x13, M, 0), ...five('fl', 0x18, M, 1),
  P('ppre', 0x1d, M, 'Pre delay', 100, shown(2)), P('chrom', 0x1e, M, 'Chromatic', 24, { ...TWELVE, ...shown(2) }), P('fine', 0x1f, M, 'Fine', 100, { ...FIFTY, ...shown(2) }), P('pfb', 0x20, M, 'Feedback', 100, shown(2)), P('pmix', 0x21, M, 'Mix balance', 100, { ...FIFTY, ...shown(2) }),
  P('time', 0x22, D, 'Time', 1019, { ...DELAY, ...pair(0x22) }), P('dfb', 0x24, D, 'Feedback', 100), P('hcut', 0x25, D, 'High cut', 12, CUT), P('lcut', 0x26, D, 'Low cut', 12, CUT), P('delev', 0x27, D, 'Effect level', 100),
  P('cpre', 0x28, CH, 'Pre delay', 60), P('crate', 0x29, CH, 'Rate', 100), P('cdepth', 0x2a, CH, 'Depth', 100), P('chtone', 0x2b, CH, 'Tone', 24, TWELVE), P('chlev', 0x2c, CH, 'Effect level', 100),
  { ...P('rmode', 3, R, 'Mode', 5, list(...ROOMS)), shift: 0, bits: 3 }, P('rpre', 0x2d, R, 'Pre delay', 150, pair(0x2d)), P('rtime', 0x2f, R, 'Time', 100), P('rtone', 0x30, R, 'Tone', 24, TWELVE), P('rlev', 0x31, R, 'Effect level', 100),
  P('target', 0x33, PEDAL, 'Moves', 30, { ...list(...TARGETS.map((t) => t[0])), relayout: true, bytes: 5, set: (d, v) => { d[0x33] = v; for (const i of [0x35, 0x37]) d[i] = Math.min(d[i], TARGETS[v]?.[1] ?? 120); } }), end('pmax', 0x35, 'Maximum'), end('pmin', 0x37, 'Minimum'),
];

const init = () => { const d = new Uint8Array(SIZE); d.set([0, 0, 0, 0, 50, 50, 50, 50, 40, 50, 50, 30, 12, 7, 12, 12, 12, 0, 50]); d.set([50, 30, 50, 30, 80, 50, 30, 50, 30, 80, 0, 12, 50, 0, 50], 0x13); d.set([3, 15, 30, 12, 12, 40, 10, 30, 50, 12, 50, 0, 20, 40, 12, 35, 80], 0x22); return d; };
const word = (d, i) => (i === 1 ? DRIVES[drive(d)] : i === 4 ? (wah(d) ? 'Wah' : 'Equalizer') : i === 5 ? MODES[mode(d)] ?? '?' : i === 8 ? ROOMS[room(d)] ?? 'Reverb' : SWITCHES[i][0]);
const tag = (d) => range(10).filter((i) => on(d, i) && ![2, 3].includes(i)).map((i) => word(d, i)).join(', ') || 'No effects';
const near = (x) => clamp(x * 100, 0, 100);

function toEffects(d) {
  const e = {}, stages = [], u = (i) => Math.min(1, d[i] / 100), m = mode(d);
  if (on(d, 0)) stages.push({ type: 'compressor' }); if (on(d, 2)) stages.push({ type: 'gate' }); if (stages.length) e.dynamics = { type: stages[0].type, level: 1, stages };
  if (on(d, 1)) e.distortion = { type: drive(d) > 1 ? 'Distortion' : 'Overdrive', drive: u(8), level: 1 };
  if (on(d, 4) && !wah(d)) e.eq = { type: 'EQ', level: 1, bands: [{ name: 'Low', kind: 'lowshelf', hz: 100, gain: d[15] - 12 }, { name: 'Mid', kind: 'peak', hz: HZ[d[13]] ?? 1000, q: 1, gain: d[14] - 12 }, { name: 'High', kind: 'highshelf', hz: 5000, gain: d[12] - 12 }] };
  if (on(d, 4) && wah(d)) e.wah = { type: 'Wah', level: 1 };
  if (on(d, 5)) { if (m === 2) e.pitch = { type: 'Pitch shifter', cents: 100 * (d[0x1e] - 12) + d[0x1f] - 50, level: u(0x21) }; else { const at = m ? 0x18 : 0x13; e.modulation = { type: MODES[m] ?? 'Flanger', rate: u(at + 1), depth: u(at + 2), feedback: u(at + 3), level: u(at + 4) }; } }
  if (on(d, 7)) e.chorus = { type: 'Chorus', rate: u(0x29), depth: u(0x2a), level: u(0x2c) };
  if (on(d, 6)) { const v = two(d, 0x22); e.delay = { type: 'Delay', ms: v < 999 ? v + 1 : 1000 + 10 * (v - 999), feedback: u(0x24), level: u(0x27) }; }
  if (on(d, 8)) e.reverb = { type: ROOMS[room(d)] ?? 'Reverb', seconds: 0.3 + d[0x2f] / 10, level: u(0x31) }; // the unit gives no seconds: our estimate
  return e;
}
function fromEffects(fx, d, used) {
  const turn = (i) => { d[SWITCHES[i][1]] |= 1 << SWITCHES[i][2]; }, stages = stagesOf(fx);
  if (stages.some((s) => /comp|limit/i.test(s.type ?? ''))) { turn(0); used('dynamics', 'Dynamics as Compressor'); } if (stages.some((s) => /gate|suppress/i.test(s.type ?? ''))) { turn(2); used('dynamics', 'Gate as Noise suppressor'); }
  if (fx.distortion) { turn(1); d[2] = /over|\bod\b|tube|warm|crunch|clean/i.test(fx.distortion.type ?? '') ? 0 : 2; d[8] = near(fx.distortion.drive ?? 0.5); used('distortion', `Distortion as ${DRIVES[d[2]]}`); }
  const bands = (fx.eq?.bands ?? []).filter((b) => b?.gain);
  if (bands.length) { turn(4); const put = (i, b) => { d[i] = clamp(12 + b.gain, 0, 24); }; for (const b of bands) { if (/low/.test(b.kind ?? '')) put(15, b); else if (/high/.test(b.kind ?? '')) put(12, b); else { put(14, b); if (b.hz > 0) d[13] = HZ.reduce((n, f, i) => (Math.abs(Math.log(f / b.hz)) < Math.abs(Math.log(HZ[n] / b.hz)) ? i : n), 0); } } used('eq', 'EQ as Equalizer'); }
  else if (fx.wah) { turn(4); d[3] |= 32; used('wah', 'Wah as Wah'); }
  const put = (m) => { d[3] = (d[3] & ~24) | (m << 3); turn(5); };
  for (const k of ['modulation', 'chorus']) {
    const x = fx[k]; if (!x) continue; const t = x.type ?? k;
    if (/flang|phas/i.test(t) && !on(d, 5)) { const m = /flang/i.test(t) ? 1 : 0, at = m ? 0x18 : 0x13; put(m); d[at + 1] = near(x.rate ?? 0.3); d[at + 2] = near(x.depth ?? 0.5); if (x.feedback !== undefined) d[at + 3] = near(x.feedback); d[at + 4] = near(x.level ?? 0.8); used(k, `Modulation as ${MODES[m]}`); }
    else if (!on(d, 7)) { turn(7); d[0x29] = near(x.rate ?? 0.3); d[0x2a] = near(x.depth ?? 0.5); d[0x2c] = near(x.level ?? 0.5); used(k, 'Modulation as Chorus'); }
  }
  if (fx.pitch && !on(d, 5)) { const c = clamp(fx.pitch.cents ?? 100 * (fx.pitch.semitones ?? 0), -1250, 1250), s = clamp(c / 100, -12, 12); put(2); d[0x1e] = s + 12; d[0x1f] = clamp(50 + c - 100 * s, 0, 100); d[0x21] = near(fx.pitch.level ?? 0.5); used('pitch', 'Pitch as Pitch shifter'); }
  if (fx.delay) { const ms = clamp(msOf(fx.delay), 1, 1200), v = ms < 1000 ? ms - 1 : 999 + Math.round((ms - 1000) / 10); turn(6); d[0x22] = v >> 7; d[0x23] = v & 127; d[0x24] = near(fx.delay.feedback ?? 0.3); d[0x27] = near(fx.delay.level ?? 0.5); used('delay', 'Delay as Delay'); }
  if (fx.reverb) { const t = fx.reverb.type ?? ''; turn(8); d[3] = (d[3] & ~7) | (/plate/i.test(t) ? 4 : /room|ambien/i.test(t) ? 2 : 0); d[0x2f] = clamp((secondsOf(fx.reverb) - 0.3) * 10, 0, 100); d[0x31] = near(fx.reverb.level ?? 0.5); used('reverb', `Reverb as ${ROOMS[room(d)]}`); }
}
const demo = (i) => { const d = init(); const [a, b] = [[64, 0], [32, 32], [2, 96], [1, 32], [34, 16], [4, 64], [33, 0], [0, 96]][i % 8]; d[0] = a; d[1] = b; d[2] = i % 4; d[3] = ((i % 3) << 3) | (i % 6); d[8] = 20 + (i % 60); d[12] = 16; d[15] = 14; return d; };

export default bossMe({
  id: 'boss-me10', unit: 'Boss ME-10', model: 0x49, size: SIZE, width: 3, params, init, tag, toEffects, fromEffects, demo, programs: 128, after: (ctx) => [CHANGED(ctx)],
  banks: [...range(4).map((g) => [g, `Group ${g + 1}`, 32 * g, 32]), [4, 'Manual mode', 128, 1]], slotLabel: (s) => (s > 127 ? 'Manual' : `${(s >> 5) + 1}-${((s >> 2) & 7) + 1}-${(s & 3) + 1}`),
  base: (s) => (s > 127 ? [2, 0, 0] : [1, s, 0]),
  locate: ([a, b, c]) => (a > 2 || c >= SIZE || (a !== 1 && b) ? null : { slot: a === 0 ? -1 : a === 1 ? b : 128, at: c }),
  layout: [...new Set(params.map((p) => p.group))].map((group) => ({ group })),
  note: 'The patch that plays: changes are heard at once. If nothing changes, press MIDI on the unit twice, so that it shows Ld.',
  storeNote: 'Storing needs Ld on the display of the unit: press MIDI twice. Patches have no names: Read names shows the effects that are on.',
  coverage: 'Edits every setting of a patch and the pedal, stores the 128 patches and the settings of Manual mode. Built from the owner\'s manual, not checked on a unit.',
  unitSetup: [
    { name: 'MIDI channel', value: 'the channel on this page', where: 'MIDI button, then the dial', need: 'reading, changes and storing.', required: true },
    { name: 'Bulk load mode', value: 'Ld on the display', where: 'PLAY, then MIDI two times', need: 'storing patches.', required: true, more: 'PLAY leaves it. The manual says that the unit takes data only in this mode, so changes may need it too.' },
  ],
});
/** The message that lets the sound follow the settings that were sent. */
function CHANGED(ctx) { return [0xf0, 0x41, (ctx?.channel ?? 0) & 15, 0x49, 0x12, 0, 0, CHANGE, 0, 128 - CHANGE, 0xf7]; }
