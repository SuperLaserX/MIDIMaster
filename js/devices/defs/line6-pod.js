// Line 6 POD (OS 1.x and 2.x), and what the POD Pro shares with it: the editor from its own OS; see docs/devices/line6-pod.md.
import { makePod, tools, clampTo, num, range } from './line6-pod-common.js';

export const SIZE = 71, F = { dist: 0, boost: 1, eq: 2, delay: 3, mod: 4, reverb: 5, gate: 6, bright: 7, amp: 8, drive: 9, drive2: 10, bass: 11, mid: 12, treble: 13, presence: 14, volume: 15, gateThr: 16, gateDecay: 17, wah: 18, time: 26, feedback: 34, extra: 35, delayLevel: 36, revType: 38, decay: 39, tone: 40, diffusion: 41, density: 42, revLevel: 43, cab: 44, air: 45, fx: 46, tweak: 47, at: 48, name: 55 };
export const AMPS = ['Tube Preamp', 'Line 6 Clean', 'Line 6 Crunch', 'Line 6 Drive', 'Line 6 Layer', 'Small Tweed', 'Tweed Blues', 'Black Panel', 'Modern Class A', 'Brit Class A', 'Brit Blues', 'Brit Classic', 'Brit Hi Gain', 'Rectified', 'Modern Hi Gain', 'Fuzz Box', 'Jazz Clean', 'Boutique #1', 'Boutique #2', 'Brit Class A #2', 'Brit Class A #3', 'Small Tweed #2', 'Black Panel #2', 'Boutique #3', 'California Crunch #1', 'California Crunch #2', 'Rectified #2', 'Modern Hi Gain #2', 'Line 6 Twang', 'Line 6 Crunch #2', 'Line 6 Blues', 'Line 6 Insane'], LAYER = 4;
export const CABS = ['1x8 Tweed Champ', '1x12 Tweed Deluxe', '1x12 AC-15', '1x12 Blackface Deluxe', '1x12 Line 6 Flextone', '2x12 Blackface Twin', '2x12 AC-30', '2x12 Matchless Chieftain', '2x12 POD custom', '4x10 Bassman', '4x10 POD custom', '4x12 Marshall V30', '4x12 Marshall 70s', '4x12 Marshall, off axis', '4x12 POD custom', 'No cabinet'];
export const EFFECTS = ['Chorus 2', 'Flanger 1', 'Rotary', 'Flanger 2', 'Delay + Chorus 1', 'Delay + Tremolo', 'Delay', 'Delay + Compressor', 'Chorus 1', 'Tremolo', 'Bypass', 'Compressor', 'Delay + Chorus 2', 'Delay + Flanger 1', 'Delay + Swell', 'Delay + Flanger 2'];
const RATIOS = ['Off', '1.4:1', '2:1', '3:1', '6:1', 'Infinite'], KIND = ['chorus', 'flanger', 'rotary', 'flanger', 'chorus', 'tremolo', '', 'compressor', 'chorus', 'tremolo', '', 'compressor', 'chorus', 'flanger', 'swell', 'flanger'];
export const kindOf = (d) => KIND[d[F.fx] & 15], sweeps = (d) => /chorus|flanger/.test(kindOf(d)), hasDelay = (d) => /^Delay/.test(EFFECTS[d[F.fx] & 15]);
const RATE = 31.2, word = (d, o) => d[o] << 8 | d[o + 1], put = (d, o, v) => { d[o] = v >> 8; d[o + 1] = v & 255; }, A = F.at;
/** The delay time in steps of 6 samples at 31.2 kHz (0-16383); a tapped time may lie between two. */
export const timeOf = (d) => clampTo(((d[F.time + 1] & 1) << 16 | word(d, F.time + 2)) / 6, 0, 16383), setTime = (d, v) => { const n = Math.max(1, v * 6); d[F.time] = 0; d[F.time + 1] = n >> 16; put(d, F.time + 2, n & 0xffff); };
const msText = (samples) => { const t = samples / RATE; return t >= 1000 ? `${(t / 1000).toFixed(3)} s` : `${t < 10 ? t.toFixed(2) : t.toFixed(1)} ms`; }, hzOf = (period) => `${(1000 / Math.max(1, period)).toFixed(period > 1000 ? 2 : 1)} Hz`;
const SPEED = (v) => Math.max(200, 50 * v), DEPTH = (v) => v * 2521 >> 10, PRE = (v) => Math.max(1, v * 24967 >> 12), ROTOR = (v) => 100 + 22 * v, TREM = (v) => Math.max(150, 25 * v);

const G = { amp: 'Amp', cab: 'Cabinet', gate: 'Noise gate', fx: 'Effect', delay: 'Delay', reverb: 'Reverb', wah: 'Wah', vol: 'Volume pedal' };
const { half, full, onoff, curve, threshold, pedals } = tools, only = (f) => ({ dynamic: (d) => ({ hidden: !f(d) }) }), as = (k) => only((d) => kindOf(d) === k);
/** A setting shown as its true value: `text` of the 16-bit number behind it. */
const timed = (key, label, o, cc, f, from, text, back, help, when, more) => { const p = curve(key, label, o, cc, f, from, G.fx, 'effects', help, { ...only(when), ...more }); p.format = (v) => text(f(v)); p.parse = (t) => { const v = num(t); return v === null ? null : p.near(back(v)); }; return p; };
const fromHz = (hz) => 1000 / Math.max(0.01, hz), fromMs = (ms) => ms * RATE;
/** Values an effect starts with when it is chosen: they share their places, so the last effect's would mean something else. */
function start(d, v) {
  d[F.fx] = v; d.fill(0, A, F.name); const k = kindOf(d); d[F.delay] = +hasDelay(d); d[F.mod] = +(!!k);
  if (k === 'chorus') { put(d, A, SPEED(v === 8 || v === 4 ? 30 : 16)); put(d, A + 2, DEPTH(20)); d[A + 4] = 64; put(d, A + 5, PRE(50)); } if (k === 'flanger') { put(d, A, SPEED(v === 1 || v === 13 ? 100 : 50)); put(d, A + 2, DEPTH(25)); d[A + 4] = 80; put(d, A + 5, PRE(4)); }
  if (k === 'rotary') { put(d, A + 1, ROTOR(3)); put(d, A + 3, ROTOR(55)); } if (k === 'tremolo') { put(d, A, TREM(10)); d[A + 2] = 90; } if (k === 'compressor') d[A] = 2; if (k === 'swell') d[A] = 20;
}
const params = (pro) => [
  { key: 'amp', label: 'Amp model', group: G.amp, section: 'amp', offset: F.amp, options: AMPS.map((t, i) => [i, t]), control: 'list', relayout: true, help: 'The other settings stay as they are. On the unit, the knob also loads the settings of the model' },
  { ...half('drive', 'Drive', F.drive, 13, G.amp, 'amp', 'Distortion of the amp'), set: (d, v) => { d[F.drive] = v; if (d[F.amp] !== LAYER) d[F.drive2] = v; } }, half('drive2', 'Drive 2', F.drive2, 20, G.amp, 'amp', 'Line 6 Layer is a clean and a distorted amp at once: the second drive', only((d) => d[F.amp] === LAYER)),
  half('bass', 'Bass', F.bass, 14, G.amp, 'amp', 'Tone control'), half('mid', 'Middle', F.mid, 15, G.amp, 'amp', 'Tone control'), half('treble', 'Treble', F.treble, 16, G.amp, 'amp', 'Tone control'), half('presence', 'Presence', F.presence, 21, G.amp, 'amp', 'The highest tone control. Presence boost sets it to the top', only((d) => !d[F.eq])), half('volume', 'Channel volume', F.volume, 17, G.amp, 'amp', 'Level of the program'),
  onoff('dist', 'Distortion boost', F.dist, 25, G.amp, 'amp', 'More distortion'), onoff('boost', 'Volume boost', F.boost, 26, G.amp, 'amp', 'About 4 dB more level'), onoff('eq', 'Presence boost', F.eq, 27, G.amp, 'amp', 'Presence at the top. Off: the Presence control works', { relayout: true }), onoff('bright', 'Bright', F.bright, 73, G.amp, 'amp', 'The bright switch of the amp'),
  { key: 'cab', label: 'Cabinet', group: G.cab, section: 'amp', offset: F.cab, options: CABS.map((t, i) => [i, t]), control: 'list', cc: (v) => [[71, v]], help: 'The speaker that is heard at the direct output and in the phones' }, half('air', 'Room', F.air, 72, G.cab, 'amp', 'A.I.R.: how much of the room around the microphone is heard'),
  ...(pro ? [half('extra', 'Dry level', F.extra, 9, G.cab, 'amp', 'Controller 9: a level from -12 to 0 dB next to the reverb. Only the POD Pro has it')] : []),
  onoff('gate', 'Gate', F.gate, 22, G.gate, 'amp', 'Closes when you do not play'), threshold(F.gateThr, G.gate, 'amp'), half('gateDecay', 'Decay', F.gateDecay, 24, G.gate, 'amp', 'How fast the gate closes'),

  { key: 'fx', label: 'Effect', group: G.fx, section: 'effects', get: (d) => d[F.fx], set: (d, v) => { if (d[F.fx] !== v) start(d, v); }, options: EFFECTS.map((t, i) => [i, t]), control: 'list', relayout: true, help: 'A new effect starts with settings of the editor. The delay and the reverb keep their own' },
  half('tweak', 'Effect tweak', F.tweak, 1, G.fx, 'effects', 'The knob of the same name', { macro: true }), onoff('mod', 'On', F.mod, 50, G.fx, 'effects', 'Switches the modulation part of the effect', only((d) => !!kindOf(d) && kindOf(d) !== 'compressor')),
  timed('speed', 'Speed', A, 51, SPEED, 4, hzOf, fromHz, 'How fast it moves', sweeps), timed('depth', 'Depth', A + 2, 52, DEPTH, 0, msText, fromMs, 'How far the delay moves', sweeps), full('modFb', 'Feedback', A + 4, 53, G.fx, 'effects', '0 and 127 are the strongest, with opposite phase; 64 is none', { ...only(sweeps), format: (v) => (v > 64 ? `+${v - 64}` : String(v - 64)), parse: (t) => { const v = num(t); return v === null ? null : clampTo(v + 64, 0, 127); } }), timed('pre', 'Pre-delay', A + 5, 54, PRE, 0, msText, fromMs, 'The delay that is moved', sweeps),
  { key: 'rotor', label: 'Rotor', group: G.fx, section: 'effects', offset: A, options: [[0, 'Slow'], [1, 'Fast']], cc: (v) => [[55, v ? 127 : 0]], help: 'Which of the two speeds is used', ...as('rotary') },
  timed('fast', 'Fast speed', A + 1, 56, ROTOR, 0, hzOf, fromHz, 'The slow speed is never faster than this one', (d) => kindOf(d) === 'rotary', { set: (d, v) => { put(d, A + 1, ROTOR(v)); if (word(d, A + 3) < ROTOR(v)) put(d, A + 3, ROTOR(v)); } }),
  timed('slow', 'Slow speed', A + 3, 57, ROTOR, 0, hzOf, fromHz, 'The fast speed is never slower than this one', (d) => kindOf(d) === 'rotary', { set: (d, v) => { put(d, A + 3, ROTOR(v)); if (word(d, A + 1) > ROTOR(v)) put(d, A + 1, ROTOR(v)); } }),
  timed('tremSpeed', 'Speed', A, 58, TREM, 6, hzOf, fromHz, 'How fast it moves', (d) => kindOf(d) === 'tremolo'), full('tremDepth', 'Depth', A + 2, 59, G.fx, 'effects', 'How far the level moves', as('tremolo')),
  { key: 'ratio', label: 'Ratio', group: G.fx, section: 'effects', offset: A, options: RATIOS.map((t, i) => [i, t]), cc: (v) => [[42, 22 * v + 11]], help: 'How much the compressor holds loud notes back', ...as('compressor') }, half('ramp', 'Ramp time', A, 49, G.fx, 'effects', 'How long a note takes to come in', as('swell')),

  onoff('delay', 'Delay', F.delay, 28, G.delay, 'effects', 'The delay can also run with an effect that does not name it'),
  { key: 'time', label: 'Time', group: G.delay, section: 'effects', min: 0, max: 16383, get: timeOf, set: setTime, cc: (v) => [[30, v >> 7], [62, v & 127]], format: (v) => msText(6 * v), parse: (t) => { const v = num(t); return v === null ? null : clampTo((/\d\s*s/i.test(t) && !/ms/i.test(t) ? v * 1000 : v) * RATE / 6, 0, 16383); }, help: 'Up to 3.15 seconds. Type milliseconds, or seconds with an s', fromCc: (d, c, x) => { const v = timeOf(d); setTime(d, c === 30 ? x << 7 | (v & 127) : (v & ~127) | x); } },
  half('feedback', 'Feedback', F.feedback, 32, G.delay, 'effects', 'How many repeats'), half('delayLevel', 'Level', F.delayLevel, 34, G.delay, 'effects', 'Level of the repeats'),
  onoff('reverb', 'Reverb', F.reverb, 36, G.reverb, 'effects', 'Switches the reverb'), { key: 'revType', label: 'Type', group: G.reverb, section: 'effects', offset: F.revType, options: [[0, 'Spring'], [1, 'Room']], cc: (v) => [[37, v ? 127 : 0]], help: 'Spring or room' },
  half('revLevel', 'Level', F.revLevel, 18, G.reverb, 'effects', 'The Reverb knob'), half('decay', 'Decay', F.decay, 38, G.reverb, 'effects', 'How long the reverb lasts'), half('tone', 'Tone', F.tone, 39, G.reverb, 'effects', 'How bright the reverb is'), half('diffusion', 'Diffusion', F.diffusion, 40, G.reverb, 'effects', 'How dense the first echoes are'), half('density', 'Density', F.density, 41, G.reverb, 'effects', 'How dense the reverb is'),
  ...pedals(F.wah, G, 'pedals'),
];

/** Only choices the unit has: it does not check a cabinet itself, and would read past its table. Odd amounts stay: the unit's own programs have some. */
function clean(d) {
  for (const o of [F.dist, F.boost, F.eq, F.delay, F.mod, F.reverb, F.gate, F.bright, F.revType]) d[o] = d[o] ? 1 : 0;
  if (d[F.amp] > 31) d[F.amp] = 31; if (d[F.cab] > 15) d[F.cab] = 15; if (d[F.fx] > 15) d[F.fx] = 10; if (d[F.gateThr] > 96) d[F.gateThr] = 96;
  for (const o of [F.drive, F.drive2, F.bass, F.mid, F.treble, F.presence, F.volume, F.gateDecay, F.feedback, F.extra, F.delayLevel, F.decay, F.tone, F.diffusion, F.density, F.revLevel, F.air, F.tweak]) if (d[o] > 63) d[o] = 63;
  const t = d[F.time] || d[F.time + 1] > 1 ? 0x1ffff : d[F.time + 1] << 16 | word(d, F.time + 2), n = clampTo(t, 1, 98303); d[F.time] = 0; d[F.time + 1] = n >> 16; put(d, F.time + 2, n & 0xffff);
  const k = kindOf(d), least = (o, v) => { if (word(d, o) < v) put(d, o, v); }; if (sweeps(d)) least(A, 200); if (k === 'rotary') { d[A] = d[A] ? 1 : 0; least(A + 1, 50); least(A + 3, 50); } if (k === 'tremolo') least(A, 25);
  if (k === 'compressor' && d[A] > 5) d[A] = 5; if (k === 'swell' && d[A] > 63) d[A] = 63; return d;
}
function init() {
  const d = new Uint8Array(SIZE); d.set([1, 30, 30, 32, 32, 32, 32, 40, 70, 20], F.amp); d.set([0, 0, 127, 0, 127, 0, 1], F.wah); setTime(d, 1820); d[F.feedback] = 16; d[F.delayLevel] = 24; d.set([28, 32, 32, 32, 10, 4, 24], F.decay); d[F.reverb] = 1; start(d, 10); return d;
}

// ------------------------------------------------------------------ translator
// The amp becomes effects.distortion, tone controls effects.eq, the effect chorus / flanger / tremolo / rotary / compressor, and the delay and the reverb their own.
const GAIN = [10, 5, 25, 45, 35, 10, 25, 10, 35, 25, 35, 45, 55, 60, 63, 55, 5, 15, 35, 25, 35, 15, 15, 45, 25, 45, 60, 63, 15, 35, 35, 63], TONES = [['bass', 'Bass', 100], ['mid', 'Middle', 600], ['treble', 'Treble', 3000], ['presence', 'Presence', 5000]];
function toCommon(d) {
  const k = kindOf(d), e = { distortion: { type: AMPS[d[F.amp]], drive: d[F.drive] / 63, level: d[F.volume] / 63 }, eq: { type: 'Tone', bands: TONES.map(([o, name, hz]) => ({ hz, name, gain: Math.round((d[F[o]] - 32) * 12 / 32) })), level: 1 } };
  if (d[F.mod] && k && k !== 'compressor' && k !== 'swell') {
    const m = k === 'tremolo' ? { type: 'TREMOLO', depth: d[A + 2] / 127, hz: 1000 / word(d, A), level: 1 } : k === 'rotary' ? { type: 'ROTARY', depth: 0.7, hz: 1000 / word(d, A + (d[A] ? 1 : 3)), level: 1 } : { type: k.toUpperCase(), depth: word(d, A + 2) / 312, hz: 1000 / word(d, A), feedback: Math.abs(d[A + 4] - 64) / 64, level: 1 };
    m.rate = clampTo(100 * Math.log(m.hz / 0.1) / Math.log(100), 0, 100) / 100; e.modulation = m; if (k === 'chorus') e.chorus = { ...m };
  }
  if (k === 'compressor' && d[A]) e.compressor = { type: 'Compressor', ratio: [1, 1.4, 2, 3, 6, 20][d[A]], level: 1 };
  if (d[F.delay]) e.delay = { type: 'DELAY', time: 6 * timeOf(d) / RATE, feedback: d[F.feedback] / 63, level: d[F.delayLevel] / 63 }; if (d[F.reverb]) e.reverb = { type: d[F.revType] ? 'ROOM' : 'SPRING', time: d[F.decay] / 63, level: d[F.revLevel] / 63 }; return e;
}
function fromCommon(fx, d, r, done) {
  const on = (e) => e && (e.level ?? 1) > 0, u = (v, or) => clampTo(63 * (Number.isFinite(v) ? v : or), 0, 63);
  if (on(fx.distortion)) { const e = fx.distortion, same = AMPS.findIndex((t) => t.toLowerCase() === String(e.type || '').toLowerCase()), want = u(e.drive, 0.4); d[F.amp] = same >= 0 ? same : /clean|jazz|acoustic/i.test(e.type) ? 1 : /fuzz/i.test(e.type) ? 15 : range(16).reduce((a, b) => (Math.abs(GAIN[b] - want) < Math.abs(GAIN[a] - want) ? b : a)); d[F.drive] = want; d[F.drive2] = want; r.approximated.push('Distortion: the nearest amp and its drive'); done('distortion'); }
  const src = (Array.isArray(fx.eq?.bands) ? fx.eq.bands : []).map((b) => ({ hz: b?.hz ?? b?.freq, gain: b?.gain })).filter((b) => b.hz > 0 && Number.isFinite(b.gain));
  if (src.length) { for (const [o, , hz] of TONES) d[F[o]] = clampTo(32 + 32 / 12 * src.reduce((a, b) => (Math.abs(Math.log(b.hz / hz)) < Math.abs(Math.log(a.hz / hz)) ? b : a)).gain, 0, 63); r.approximated.push('Equalizer: tone controls from the nearest bands'); done('eq'); }
  const m = on(fx.modulation) ? fx.modulation : on(fx.chorus) ? { type: 'CHORUS', ...fx.chorus } : null, c = on(fx.compressor) ? fx.compressor : null, dl = on(fx.delay) ? fx.delay : null, type = String(m?.type || ''), pick = m ? (/TREM|PAN/i.test(type) ? [9, 5] : /ROT/i.test(type) ? [2, 2] : /FLANG|PHAS/i.test(type) ? [1, 13] : [8, 4]) : c ? [11, 7] : dl ? [6, 6] : null;
  if (pick) {
    start(d, pick[+!!dl]); const hz = m?.hz ?? (Number.isFinite(m?.rate) ? 0.1 * 100 ** m.rate : 0.8), k = kindOf(d);
    if (k === 'tremolo') { put(d, A, clampTo(fromHz(hz), 150, 3175)); d[A + 2] = clampTo(127 * (m.depth ?? 0.6), 0, 127); } else if (k === 'rotary') { d[A] = +(hz > 2); put(d, d[A] ? A + 1 : A + 3, clampTo(fromHz(hz), 100, 2894)); } else if (m) { put(d, A, clampTo(fromHz(hz), 200, 6350)); put(d, A + 2, clampTo(312 * (m.depth ?? 0.3), 0, 312)); if (Number.isFinite(m.feedback)) d[A + 4] = clampTo(64 + 63 * m.feedback, 0, 127); }
    if (m) { r.approximated.push(`Modulation: ${EFFECTS[d[F.fx]]}`); done('modulation', 'chorus'); } if (c && !m) { const x = c.ratio ?? 3; d[A] = [1, 1.4, 2, 3, 6, 20].reduce((a, v, i, l) => (Math.abs(Math.log(v / x)) < Math.abs(Math.log(l[a] / x)) ? i : a), 1); r.approximated.push('Compressor: its ratio'); done('compressor'); }
  }
  if (dl) { d[F.delay] = 1; if (Number.isFinite(dl.time)) setTime(d, clampTo(dl.time * RATE / 6, 0, 16383)); d[F.feedback] = u(dl.feedback, 0.3); d[F.delayLevel] = u(dl.level, 0.4); r.approximated.push('Delay'); done('delay'); }
  if (on(fx.reverb)) { const e = fx.reverb; d[F.reverb] = 1; d[F.revType] = +!/SPRING/i.test(e.type || ''); if (Number.isFinite(e.time)) d[F.decay] = clampTo(63 * (e.time > 1 ? Math.min(1, e.time / 6) : e.time), 0, 63); d[F.revLevel] = u(e.level, 0.3); r.approximated.push('Reverb: type, length and level'); done('reverb'); }
}
/** OS 1.x has the first 28 amps only. */
const forVersion = (d, who) => { if (who && who.member === 1 && d[F.amp] > 27) d[F.amp] = [1, 2, 6, 14][d[F.amp] - 28]; return d; };

export const makeGuitar = (o) => makePod({
  type: 1, ver: 0, size: SIZE, family: 'line6-pod', params: params(!!o.pro), init, clean, toCommon, fromCommon, forVersion,
  sections: [{ key: 'amp', label: 'Amp' }, { key: 'effects', label: 'Effects' }, { key: 'pedals', label: 'Pedals' }],
  layout: [{ group: G.amp, wide: true }, { group: G.cab }, { group: G.gate }, { group: G.fx, wide: true }, { group: G.delay }, { group: G.reverb, wide: true }, { group: G.wah }, { group: G.vol }], groupInfo: {},
  note: 'Changes play at once and are not stored. Store keeps them. The effects and cabinets have names of the editor, because the OS has none.',
  demo: (n, d) => { d[F.amp] = n % 32; d[F.cab] = n % 16; d[F.drive] = d[F.drive2] = 10 + (n * 11) % 50; d[F.bass] = 20 + (n * 7) % 30; d[F.treble] = 20 + (n * 5) % 30; start(d, n % 16); setTime(d, 900 + 130 * n); d[F.revLevel] = (n * 3) % 40; },
  channelAt: 'The MIDI button', ...o,
  notes: ['Controllers 1, 12 and 19 (Effect tweak, amp model, effect) change several settings at once, as the knobs do. The editor sends the amp and the effect with the whole program.', 'Controllers 49 to 59 write into shared places: send only those of the chosen effect.', 'Controller 64 is Tap Tempo.', ...(o.notes || [])],
});
export const M = makeGuitar({
  id: 'line6-pod', unit: 'POD', identity: [0, 0, 0, 3, 0x30, 0x32, 0x33, 0x30],
  coverage: 'Edits every setting of a program: amp, tone, cabinet, gate, effect, delay, reverb, wah and volume pedal. A change plays at once. Reads, stores and loads the 36 programs, and follows changes on the panel. OS 1.4, 2.2 and 2.3; OS 1.x has 28 of the 32 amps. The names of the effects and cabinets are not in the OS: some may differ from the unit\'s papers. Checked with the unit\'s own OS in an emulator, not on hardware.',
});
export default M.def;
