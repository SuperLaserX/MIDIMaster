// Roland GP-16 guitar effects processor (1989): from its owner's manual, MIDI implementation 1.01 and p. 14-54 (fromDocs, docs/devices/roland-gp8.md).
// Address of three bytes: 0 / 0 / setting: the patch that plays (then 0 / 0 / 75H lets the sound change), 1 / 0-127 / setting: memory. A dump of a bank, a
// group or all patches has 3, 5 or 7 in the first byte, a dump to verify 8 more. 117 bytes: the order of the effects, their switches, the settings, a name.

import { bossMe, P, list, signed, onOff, range, clamp, stagesOf, modulationOf, msOf, secondsOf } from './boss-me-multi.js';

const SIZE = 117, CHANGE = 0x75, FIFTY = signed(50), two = (d, i) => (d[i] << 7) | d[i + 1], put2 = (d, i, v) => { d[i] = v >> 7; d[i + 1] = v & 127; };
const pair = (i) => ({ size: 2, bytes: 2, get: (d) => two(d, i), set: (d, v) => put2(d, i, v) }), num = (t) => Number.parseFloat(t);
const Q = { format: (v) => (1 + v / 10).toFixed(1), parse: (t) => Math.round(num(t) * 10) - 10 }, DB = { format: (v) => `${v > 24 ? '+' : ''}${((v - 24) / 2).toFixed(1)} dB`, parse: (t) => Math.round(num(t) * 2) + 24 };
const steps = (a, b) => ({ help: `0 to 100 stand for ${a} to ${b}` }), THRU = { help: '0 to 199 stand for 500 Hz to 8 kHz, 200 is Thru', format: (v) => (v === 200 ? 'Thru' : String(v)), parse: (t) => (/t/i.test(t) ? 200 : Math.round(num(t))) };
const BALANCE = { format: (v) => `E ${Math.min(v, 100)} : D ${Math.min(200 - v, 100)}`, parse: (t) => { const m = /e\D*(\d+)\D*d\D*(\d+)/i.exec(t); return m ? (Number(m[1]) >= 100 ? 200 - Number(m[2]) : Number(m[1])) : num(t); }, help: 'E: shifted sound, D: direct sound' };
const DECAY = { format: (v) => `${(v < 46 ? 0.5 + v / 10 : 5.5 + (v - 46) / 2).toFixed(1)} s`, parse: (t) => { const x = num(t); return x <= 5.2 ? Math.round(x * 10) - 5 : Math.round((x - 5.5) * 2) + 46; } }, seconds = (v) => (v < 46 ? 0.5 + v / 10 : 5.5 + (v - 46) / 2);
const TWELVE = signed(12), MS = { unit: 'ms' };

/** The effects by their number in the order: name, the word on the unit, byte and bit of the switch. */
const EFFECTS = [['Compressor', 0x0e, 0], ['Distortion / overdrive', 0x0e, 1], ['Picking filter', 0x0e, 2], ['Step phaser', 0x0e, 3], ['Parametric equalizer', 0x0e, 4], ['Noise suppressor', 0x0e, 5],
  ['Short delay', 0x0e, 6], ['Chorus / flanger / pitch shifter / Space-D', 0x0d, 0], ['Auto panpot', 0x0d, 1], ['Tap delay', 0x0d, 2], ['Reverb', 0x0d, 3], ['Line out filter', 0x0d, 4]];
const [CO, DI, PF, PH, EQ, NS, SD, MO, AP, TD, RV, LF] = EFFECTS.map((e) => e[0]), DRIVES = ['Distortion', 'Overdrive'], MODES = ['Chorus', 'Flanger', 'Pitch shifter', 'Space-D'];
const ROOMS = ['Room 1', 'Room 2', 'Room 3', 'Hall 1', 'Hall 2', 'Hall 3', 'Plate 1', 'Plate 2', 'Spring 1', 'Spring 2'], PEDAL = 'Expression pedal', ORDER_A = 'Order, block A', ORDER_B = 'Order, block B', MAIN = 'Output';
const on = (d, i) => (d[EFFECTS[i][1]] >> EFFECTS[i][2]) & 1, drive = (d) => (d[0x0d] >> 6) & 1, mode = (d) => d[0x0c] & 3, od = (k) => ({ dynamic: (d) => ({ hidden: drive(d) !== k }) }), md = (k) => ({ dynamic: (d) => ({ hidden: mode(d) !== k }) });

const K = (at, group, label, more = {}, max = 100) => P(`b${at.toString(16)}`, at, group, label, max, more), KK = (at, group, label, max, more) => K(at, group, label, { ...pair(at), ...more }, max);
/** The settings of the effects, in the order in which the expression pedal counts them (0-70). */
const SOUND = [
  K(0x0f, CO, 'Tone', FIFTY), K(0x10, CO, 'Attack'), K(0x11, CO, 'Sustain'), K(0x12, CO, 'Level'),
  K(0x13, DI, 'Tone', { ...FIFTY, ...od(0) }), K(0x14, DI, 'Distortion', od(0)), K(0x15, DI, 'Level', od(0)), K(0x16, DI, 'Tone', { ...FIFTY, ...od(1) }), K(0x17, DI, 'Drive', od(1)), K(0x18, DI, 'Turbo', { ...onOff, ...od(1) }, 1), K(0x19, DI, 'Level', od(1)),
  K(0x1a, PF, 'Sensitivity'), K(0x1b, PF, 'Cutoff frequency'), K(0x1c, PF, 'Q', Q, 40), K(0x1d, PF, 'Direction', list('Up', 'Down'), 1),
  K(0x1e, PH, 'Rate'), K(0x1f, PH, 'Depth'), K(0x20, PH, 'Manual'), K(0x21, PH, 'Resonance'), K(0x22, PH, 'LFO step'),
  K(0x23, EQ, 'High frequency', steps('2 kHz', '8 kHz')), K(0x24, EQ, 'High level', DB, 48), K(0x25, EQ, 'High mid frequency', steps('500 Hz', '4 kHz')), K(0x26, EQ, 'High mid Q', Q, 40), K(0x27, EQ, 'High mid level', DB, 48),
  K(0x28, EQ, 'Low mid frequency', steps('125 Hz', '1 kHz')), K(0x29, EQ, 'Low mid Q', Q, 40), K(0x2a, EQ, 'Low mid level', DB, 48), K(0x2b, EQ, 'Low frequency', steps('60 Hz', '250 Hz')), K(0x2c, EQ, 'Low level', DB, 48), K(0x2d, EQ, 'Output level', DB, 48),
  K(0x2e, NS, 'Sensitivity'), K(0x2f, NS, 'Release'), K(0x30, NS, 'Level'), K(0x31, SD, 'Delay time', MS), K(0x32, SD, 'Effect level'),
  K(0x33, MO, 'Pre delay', { ...MS, ...md(0) }), K(0x34, MO, 'Rate', md(0)), K(0x35, MO, 'Depth', md(0)), K(0x36, MO, 'Effect level', md(0)), K(0x37, MO, 'Rate', md(1)), K(0x38, MO, 'Depth', md(1)), K(0x39, MO, 'Manual', md(1)), K(0x3a, MO, 'Resonance', md(1)),
  KK(0x3b, MO, 'Balance', 200, { ...BALANCE, ...md(2) }), K(0x3d, MO, 'Chromatic', { ...TWELVE, ...md(2) }, 24), K(0x3e, MO, 'Fine', { ...FIFTY, ...md(2) }), K(0x3f, MO, 'Feedback', md(2)), K(0x40, MO, 'Pre delay', { ...MS, ...md(2) }), K(0x41, MO, 'Space-D mode', { ...list('1', '2', '3', '4'), ...md(3) }, 3),
  K(0x42, AP, 'Rate'), K(0x43, AP, 'Depth'), K(0x44, AP, 'Mode', list('Panning', 'Tremolo'), 1),
  KK(0x45, TD, 'Center tap', 1200, MS), KK(0x47, TD, 'Left tap', 1200, MS), KK(0x49, TD, 'Right tap', 1200, MS), K(0x4b, TD, 'Center level'), K(0x4c, TD, 'Left level'), K(0x4d, TD, 'Right level'), K(0x4e, TD, 'Feedback'), KK(0x4f, TD, 'Cutoff', 200, THRU),
  K(0x51, RV, 'Decay', DECAY, 75), K(0x52, RV, 'Mode', list(...ROOMS), 9), KK(0x53, RV, 'Cutoff', 200, THRU), K(0x55, RV, 'Pre delay', MS), K(0x56, RV, 'Effect level'),
  K(0x57, LF, 'Presence'), K(0x58, LF, 'Treble'), K(0x59, LF, 'Middle'), K(0x5a, LF, 'Bass'), K(0x5b, MAIN, 'Master volume'),
];
/** What the expression pedal moves: its own range is the range of the setting; Chromatic takes 0-1200. */
const target = (d) => { const p = SOUND[d[0x5c]]; return !p ? null : p.offset === 0x3d ? { max: 1200, help: 'The unit shows -1200 to +1200, 0 to 1200 here' } : { max: p.max, ...(p.options ? { options: p.options, control: 'list' } : { format: p.format, parse: p.parse, unit: p.unit, help: p.help }) }; };
const end = (at, label) => KK(at, PEDAL, label, 1200, { dynamic: (d) => target(d) ?? { hidden: true } });
const wordOf = (p) => `${p.group === DI ? DRIVES[p.offset >= 0x16 ? 1 : 0] : p.group === MO ? MODES[p.offset < 0x37 ? 0 : p.offset < 0x3b ? 1 : p.offset < 0x41 ? 2 : 3] : p.group === MAIN ? '' : p.group}${p.group === MAIN ? '' : ': '}${p.label}`;
/** Position i of a block: a new effect there changes places with the one that was there. */
const place = (i, from, group) => ({ ...P(`o${i}`, from, group, `Position ${i - from + 1}`, from + 4), min: from, bytes: 5, options: range(5, from).map((n) => [n, EFFECTS[n][0]]), control: 'list', get: (d) => d[i],
  set: (d, v) => { const at = range(5, from).find((k) => d[k] === v), was = d[i]; if (at !== undefined && at !== i) d[at] = was; d[i] = v; } });
const params = [
  ...EFFECTS.map(([t, b, s], i) => ({ ...P(`on${i}`, b, 'Effects', t, 1, onOff), shift: s, bits: 1 })), SOUND.at(-1), K(0x63, MAIN, 'Output channel', list('Channel 1', 'Channel 2', 'Channels 1 and 2'), 2),
  { ...P('dmode', 0x0d, DI, 'Type', 1, { ...list(...DRIVES), relayout: true }), shift: 6, bits: 1 }, P('mmode', 0x0c, MO, 'Type', 3, { ...list(...MODES), relayout: true }), ...SOUND.slice(0, -1),
  ...range(5).map((i) => place(i, 0, ORDER_A)), ...range(5, 6).map((i) => place(i, 6, ORDER_B)),
  P('target', 0x5c, PEDAL, 'Moves', 127, { options: [[127, 'Off'], ...SOUND.map((p, i) => [i, wordOf(p)])], control: 'list', relayout: true, bytes: 7, set: (d, v) => { d[0x5c] = v; const t = target(d); for (const i of [0x5f, 0x61]) put2(d, i, Math.min(two(d, i), t?.max ?? 1200)); } }),
  P('device', 0x5d, PEDAL, 'Moved by', 1, { ...list('Pedal', 'LFO'), relayout: true, dynamic: (d) => ({ hidden: !SOUND[d[0x5c]] }) }), K(0x5e, PEDAL, 'LFO rate', { dynamic: (d) => ({ hidden: !SOUND[d[0x5c]] || d[0x5d] !== 1 }) }), end(0x5f, 'Maximum'), end(0x61, 'Minimum'),
];

const NAME = { at: 0x64, length: 16 };
const init = () => {
  const d = new Uint8Array(SIZE); d.set([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  for (const p of SOUND) if (p.max === 100) d[p.offset] = 50; else if (p.max === 48) d[p.offset] = 24;
  for (const [at, v] of Object.entries({ 0x1c: 10, 0x20: 50, 0x26: 0, 0x29: 0, 0x31: 30, 0x33: 10, 0x3d: 12, 0x40: 0, 0x51: 15, 0x52: 3, 0x55: 10, 0x3f: 0, 0x4e: 30, 0x5b: 70, 0x5c: 127, 0x63: 2 })) d[at] = v;
  put2(d, 0x3b, 100); put2(d, 0x45, 400); put2(d, 0x47, 200); put2(d, 0x49, 300); put2(d, 0x4f, 200); put2(d, 0x53, 200); put2(d, 0x5f, 100); d.fill(32, NAME.at, NAME.at + NAME.length); return d;
};
const word = (d, i) => (i === 1 ? DRIVES[drive(d)] : i === 7 ? MODES[mode(d)] : EFFECTS[i][0]), order = (d) => range(12).map((i) => d[i]).filter((i) => i < 12);
const tag = (d) => order(d).filter((i) => on(d, i)).map((i) => word(d, i)).join(' > ') || 'No effects', near = (x) => clamp(x * 100, 0, 100);
// the frequencies between the two ends are not in the manual: our estimate, even steps on a logarithmic scale
const BANDS = [['Low', 'lowshelf', 0x2b, 0x2c, 0, 60, 250], ['Low mid', 'peak', 0x28, 0x2a, 0x29, 125, 1000], ['High mid', 'peak', 0x25, 0x27, 0x26, 500, 4000], ['High', 'highshelf', 0x23, 0x24, 0, 2000, 8000]];

function toEffects(d) {
  const e = {}, n = (i) => d[i] / 100, stages = [], m = mode(d);
  if (on(d, 0)) stages.push({ type: 'compressor' }); if (on(d, 5)) stages.push({ type: 'gate' }); if (stages.length) e.dynamics = { type: stages[0].type, level: 1, stages };
  if (on(d, 1)) e.distortion = { type: DRIVES[drive(d)], drive: drive(d) ? n(0x17) : n(0x14), level: 1 };
  if (on(d, 2)) e.wah = { type: 'Auto wah', level: 1 };
  if (on(d, 3)) e.modulation = { type: 'Phaser', rate: n(0x1e), depth: n(0x1f), feedback: n(0x21), level: 1 };
  if (on(d, 4)) e.eq = { type: 'EQ', level: 1, bands: BANDS.map(([name, kind, f, g, q, lo, hi]) => ({ name, kind, hz: Math.round(lo * (hi / lo) ** n(f)), gain: (d[g] - 24) / 2, ...(q ? { q: 1 + d[q] / 10 } : {}) })) };
  if (on(d, 7)) { if (m === 2) e.pitch = { type: 'Pitch shifter', semitones: d[0x3d] - 12, cents: 100 * (d[0x3d] - 12) + d[0x3e] - 50, level: Math.min(1, two(d, 0x3b) / 100) }; else e.chorus = m === 0 ? { type: 'Chorus', rate: n(0x34), depth: n(0x35), level: n(0x36) } : m === 1 ? { type: 'Flanger', rate: n(0x37), depth: n(0x38), feedback: n(0x3a), level: 1 } : { type: 'Chorus', rate: 0.3, depth: (d[0x41] + 1) / 4, level: 0.7 }; }
  if (on(d, 9)) e.delay = { type: 'Delay', ms: two(d, 0x45), feedback: n(0x4e), level: Math.max(n(0x4b), n(0x4c), n(0x4d)) }; else if (on(d, 6)) e.delay = { type: 'Short delay', ms: d[0x31], feedback: 0, level: n(0x32) };
  if (on(d, 10)) e.reverb = { type: ROOMS[d[0x52]] ?? 'Hall 1', seconds: seconds(d[0x51]), level: n(0x56) };
  return e;
}
function fromEffects(fx, d, used) {
  const turn = (i) => { d[EFFECTS[i][1]] |= 1 << EFFECTS[i][2]; }, stages = stagesOf(fx), kind = (m) => { d[0x0c] = m; turn(7); };
  if (stages.some((s) => /comp|limit/i.test(s.type ?? ''))) { turn(0); used('dynamics', 'Dynamics as Compressor'); } if (stages.some((s) => /gate|suppress/i.test(s.type ?? ''))) { turn(5); used('dynamics', 'Gate as Noise suppressor'); }
  if (fx.distortion) { const o = /over|\bod\b|tube|warm|crunch|clean/i.test(fx.distortion.type ?? ''); turn(1); d[0x0d] = (d[0x0d] & 63) | (o ? 64 : 0); d[o ? 0x17 : 0x14] = near(fx.distortion.drive ?? 0.5); used('distortion', `Distortion as ${word(d, 1)}`); }
  if (fx.wah) { turn(2); used('wah', 'Wah as Picking filter'); }
  const bands = (fx.eq?.bands ?? []).filter((b) => b?.gain);
  if (bands.length) {
    const free = new Set(range(4)), pick = (b) => (/low/.test(b.kind ?? '') && free.has(0) ? 0 : /high/.test(b.kind ?? '') && free.has(3) ? 3 : [b.hz > 700 ? 2 : 1, b.hz > 700 ? 1 : 2].find((i) => free.has(i))); turn(4);
    for (const b of bands) { const i = pick(b); if (i === undefined) continue; free.delete(i); const [, , f, g, q, lo, hi] = BANDS[i]; d[g] = clamp(24 + 2 * b.gain, 0, 48); if (b.hz > 0) d[f] = near(Math.log(b.hz / lo) / Math.log(hi / lo)); if (q && b.q) d[q] = clamp(10 * b.q - 10, 0, 40); }
    used('eq', 'EQ as Parametric equalizer');
  }
  for (const [k, m] of ['modulation', 'chorus'].map((k) => [k, fx[k]]).filter((x) => x[1])) {
    const t = m.type ?? '';
    if (/phas/i.test(t)) { if (on(d, 3)) continue; turn(3); d[0x1e] = near(m.rate ?? 0.3); d[0x1f] = near(m.depth ?? 0.5); if (m.feedback !== undefined) d[0x21] = near(Math.abs(m.feedback)); d[0x22] = 0; used(k, `Modulation as ${PH}`); continue; }
    if (on(d, 7)) continue; const f = /flang/i.test(t), at = f ? 0x37 : 0x34; kind(f ? 1 : 0); d[at] = near(m.rate ?? 0.3); d[at + 1] = near(m.depth ?? 0.5); if (f) { if (m.feedback !== undefined) d[0x3a] = near(Math.abs(m.feedback)); } else d[0x36] = near(m.level ?? 0.5); used(k, `Modulation as ${word(d, 7)}`);
  }
  if (fx.pitch && !on(d, 7)) { const c = clamp(fx.pitch.cents ?? 100 * (fx.pitch.semitones ?? 0), -1200, 1200), s = Math.round(c / 100); kind(2); d[0x3d] = s + 12; d[0x3e] = clamp(50 + c - 100 * s, 0, 100); put2(d, 0x3b, clamp(100 * (fx.pitch.level ?? 0.5), 0, 200)); used('pitch', 'Pitch as Pitch shifter'); }
  if (fx.delay) { const ms = clamp(msOf(fx.delay), 0, 1200); turn(9); put2(d, 0x45, ms); put2(d, 0x47, Math.round(ms / 2)); put2(d, 0x49, Math.round(ms / 2)); d[0x4b] = near(fx.delay.level ?? 0.5); d[0x4c] = 0; d[0x4d] = 0; d[0x4e] = near(fx.delay.feedback ?? 0.3); used('delay', 'Delay as Tap delay'); }
  if (fx.reverb) { const t = fx.reverb.type ?? '', s = clamp(10 * secondsOf(fx.reverb), 5, 200); turn(10); d[0x52] = /spring/i.test(t) ? 8 : /plate/i.test(t) ? 6 : /room|ambien/i.test(t) ? 0 : 3; d[0x51] = s <= 52 ? Math.min(45, s - 5) : Math.round((s - 55) / 5) + 46; d[0x56] = near(fx.reverb.level ?? 0.5); used('reverb', `Reverb as ${ROOMS[d[0x52]]}`); }
}
const demo = (i) => { const d = init(); [d[0x0d], d[0x0e]] = [[8, 1], [1, 3], [64 | 5, 2], [12, 16], [9, 8], [1, 32 | 2], [2, 4], [16, 64 | 2]][i % 8]; d[0x0c] = i % 4; d[0x14] = 20 + (i % 70); d[0x17] = 90 - (i % 70); d[0x24] = 28; d[0x2c] = 30; d[0x52] = i % 10; if (i % 3 === 1) { d[2] = 3; d[3] = 2; } [...`Demo ${i + 1}`].forEach((c, k) => { d[NAME.at + k] = c.charCodeAt(0); }); return d; };
const CHANGED = (ctx) => [0xf0, 0x41, (ctx?.channel ?? 0) & 15, 0x2a, 0x12, 0, 0, CHANGE, 0, 128 - CHANGE, 0xf7];

export default bossMe({
  id: 'roland-gp16', unit: 'Roland GP-16', model: 0x2a, size: SIZE, width: 3, params, init, tag, toEffects, fromEffects, demo, name: NAME, programs: 128, after: (ctx) => [CHANGED(ctx)],
  banks: range(2).map((g) => [g, `Group ${'AB'[g]}`, 64 * g, 64]), slotLabel: (s) => `${'AB'[s >> 6]}-${((s >> 3) & 7) + 1}-${(s & 7) + 1}`,
  base: (s) => [1, s, 0], locate: ([a, p, at]) => { const k = a & 7; return a > 15 || at > 127 || (k && !(k & 1)) || (!k && p) || at >= SIZE ? null : { slot: k ? p : -1, at }; },
  layout: ['Effects', MAIN, ...EFFECTS.map((e) => e[0]), ORDER_A, ORDER_B, PEDAL].map((group) => ({ group })),
  groupInfo: { [ORDER_A]: { note: 'The noise suppressor is always the last of this block.' }, [ORDER_B]: { note: 'The line out filter is always the last of this block.' } },
  note: 'The patch that plays. Block A comes first, then block B.',
  storeNote: 'Before you store: SYSTEM, choose LOAD, press SYSTEM again. The unit must wait for data.',
  coverage: 'Edits every setting of a patch and stores the 128 patches. Built from the owner\'s manual, not checked on a unit.',
  unitSetup: [
    { name: 'MIDI receive channel', value: 'the channel on this page', where: 'SYSTEM button, FUNCTION', need: 'reading, changes and storing.', required: true },
    { name: 'MIDI transmit channel', value: 'the channel on this page', where: 'SYSTEM button, FUNCTION', need: 'reading dumps.' },
    { name: 'Bulk load', value: 'LOAD', where: 'SYSTEM button, FUNCTION, then SYSTEM', need: 'storing patches.', when: 'before you store' },
  ],
});
