// Sequential Circuits Prophet VS (1986): eight voices of vector synthesis (four digital wave oscillators mixed by the
// joystick and a five-point mix envelope), analog filters, three looping envelopes, two LFOs, a modulation matrix,
// chorus, arpeggiator, split / double modes; 100 programs, 32 user waves. From its v1.2 OS (a 68000 image; ranges and
// value texts read off its own display while it ran in an emulator, tools/sequential/vs_params.py) and Vector
// Surgeon's parameter list; docs/devices/sequential-prophet-vs.md, docs/devices/sequential-prophet-vs-handoff.md.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import { mixEnvelopeDraw } from './sequential-prophet-vs-ui.js';
import { programList } from '../generic/program-list.js';
import {
  PROGRAM_SIZE, NAME_CHARS, WIDTHS, SIGNED, getField, setField, SOURCES, getRoute, setRoute, ENABLE, requestFrame, BANK, WAVES,
  programFrame, isProgram, isBank, isWaves, decodeProgram, bankPrograms, nrpnValue, nrpn,
} from './sequential-prophet-vs-format.js';
import { vsWavetables } from './sequential-prophet-vs-wavetable.js';

export * from './sequential-prophet-vs-format.js';

// ------------------------------------------------------------------ value texts (the VS's display)
const WAVE_NAMES = ['Sine', 'Saw', 'Square', 'Bell 1', 'Bell 2', 'Mellow Bell 1', 'Bell 3', 'Bell 4', 'Reed 1', 'Reed 2', 'Reed 3', 'Reed 4',
  'Bell 5', 'HP Saw', 'Hi BP Saw', 'Hi BP Square', 'Voice', 'Accordion', 'Mellow Bell 2', 'Lifeless Saw', 'Bright Wave 1', 'Bright Wave 2',
  'Bright Wave 3', 'Medium Wave 1', 'Inharmonic Bell 1', 'Medium Wave 2', 'Bell 6', 'Mellow Bell 3', 'Bell 7', 'Bright Wave 4', 'Bright Wave 5',
  'Mellow Bell 4', 'Bell 8', 'Church Organ', 'Bright Wave 6', 'Mellow Wave 1', 'Mellow Wave 2', 'Bright Wave 7', 'Clarinet', 'Mellow Wave 3',
  'Mellow Wave 4', 'Sax', 'Mellow Wave 5', 'Cheesy Wave 1', 'Cheesy Wave 2', 'Cheesy Wave 3', 'Cheesy Wave 4', 'Cheesy Wave 5', 'Cheesy Wave 6',
  'Harmonica 1', 'Harmonica 2', 'Mellow Wave 5', 'Nasal 1', 'Nasal 2', 'Bright Wave 8', 'Bright Wave 9', 'Bright Wave 10', 'Mellow Bell 5',
  'Mellow Bell 6', 'Inharmonic Bell 2', 'Nasal 3', 'Bright Wave 11', 'Mellow Bell 7', 'Mellow Wave 6', 'Super Mellow 1', 'Mellow Wave 7',
  'Cheesy Wave 7', 'Sparkle Pad', 'Bell 9', 'Nasal 4', 'Nasal 5', 'Cheesy Wave 8', 'Cheesy Wave 9', 'Cheesy Wave 10', 'Cheesy Wave 11',
  'Cheesy Wave 12', 'Cheesy Wave 13', 'Bright Wave 12', 'Bright Wave 13', 'Cheesy Wave 13', 'Cheesy Wave 14', 'Spectrum', 'Mellow Bell 8',
  'Cheesy Wave 15', 'Super Mellow 2', 'Super Mellow 3', 'Planetarium', '5th Reed', 'Octave Wave', '5th Tri + Harm', '5th Pulse + Harm',
  '5th Square + Harm', 'Mellow Wave 8', 'Inharmonic Bell 3', 'Silence', 'White Noise'];
// "WAVE# n" on the display; the names (ROM waves 32-127) are Vector Surgeon's, waves 0-31 the user (RAM / cartridge) waves
export const WAVES_LIST = Array.from({ length: 128 }, (_, n) => [n, `${n} ${n < 32 ? `User ${n + 1}` : WAVE_NAMES[n - 32]}`]);
const named = (list) => list.map((l, i) => [i, l]);
// codes a list does not reach (factory programs hold some: arp mode 3, scan 7, LFO 2 shape 5): a program change keeps
// them in the edit buffer; the parameter's page shows the first entry and selecting it there sets that (the emulator)
const readsAs = (list, bits) => [...list, ...Array.from({ length: (1 << bits) - list.length }, (_, i) => [list.length + i, `${list.length + i} (shown as ${list[0][1]})`])];
const LFO_SHAPES = readsAs(named(['TRIANGLE', 'SQUARE', 'SAWTOOTH', 'RAMP', 'RANDOM']), 3);
// LOOP: the LCD's 0x7E / 0x7F are arrows: forward loops (0-→3) and back-and-forth (0←→3) (the ROM's 0x1CA3)
const LOOPS = readsAs(named(['OFF', '0→3', '1→3', '2→3', '0↔3', '1↔3', '2↔3']), 3);
const REPEATS = [[0, 'C'], ...Array.from({ length: 7 }, (_, i) => [i + 1, String(i + 1)])];
const KEY_MODES = readsAs(named(['Single', 'Split', 'Double']), 2); // no display text: the mode LEDs (0x35D8 / 0x21C0: 1 split, 2 double)
const CHORUS = named(['Off', 'Right', 'Left', 'Left+Right']); // the chorus latch bits (0x3D7C); names: Vector Surgeon
const OFF_ON = named(['OFF', 'ON']);
const noteName = (n) => `${['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][n % 12]}${Math.floor(n / 12) - 2}`; // C3 = 60
const signed = (v) => (v > 0 ? `+${v}` : String(v));

// ------------------------------------------------------------------ the parameters (field number = NRPN number)
// [field, key, label, group, opts]: opts.n = the values the OS's slider gives (NRPN), opts.off = its offset (bipolar),
// opts.options / format; live: false where the OS takes no NRPN for it
const OSC = ['A', 'B', 'C', 'D'];
const ENVS = [['amp', 'Amp Envelope', 19, 23, 24, 28], ['fil', 'Filter Envelope', 30, 34, 35, 40]];
const P = [];
OSC.forEach((o, i) => {
  P.push([i, `wave${o}`, 'Wave', `Oscillator ${o}`, { n: 128, options: WAVES_LIST, help: `The display's WAVE#. 0-31 are the user waves (RAM or cartridge), 32-127 the ROM waves (names from Vector Surgeon).` }]);
  P.push([4 + i, `coarse${o}`, 'Frequency', `Oscillator ${o}`, { n: 25, help: 'Semitones: the display\'s FREQUENCY xx.yy is this and Fine.' }]);
  P.push([8 + i, `fine${o}`, 'Fine', `Oscillator ${o}`, { n: 100 }]);
});
P.push([12, 'cutoff', 'Cutoff', 'Filter', { n: 100 }], [13, 'resonance', 'Resonance', 'Filter', { n: 100 }], [14, 'filEnvAmt', 'Env Amount', 'Filter', { n: 100 }]);
P.push([15, 'lfo1Shape', 'Shape', 'LFO 1', { n: 5, options: LFO_SHAPES }], [16, 'lfo2Shape', 'Shape', 'LFO 2', { n: 5, options: LFO_SHAPES }]);
P.push([17, 'lfo1Rate', 'Rate', 'LFO 1', { n: 100 }], [18, 'lfo2Rate', 'Rate', 'LFO 2', { n: 100 }]);
for (const [k, g, rate, alt, level, loop] of ENVS) {
  for (let i = 0; i < 4; i++) P.push([rate + i, `${k}Rate${i + 1}`, `Rate ${i + 1}`, g, { n: 100 }]);
  P.push([alt, `${k}AltRelease`, 'Alt. Release', g, { n: 100, help: 'The release rate used instead of rate 4 (the panel\'s ALT. RELEASE).' }]);
  const levels = k === 'amp' ? 4 : 5; // the amp envelope's point 4 is always 0 (LEVEL=0 on the display)
  for (let i = 0; i < levels; i++) P.push([level + i, `${k}Level${i}`, `Level ${i}`, g, { n: 100 }]);
  P.push([loop, `${k}Loop`, 'Loop', g, { n: 7, options: LOOPS }], [loop + 1, `${k}Repeat`, 'Repeat', g, { n: 8, options: REPEATS, help: 'C: the loop repeats while the key is held. Shown only with a loop.' }]);
}
for (let i = 0; i < 4; i++) P.push([42 + i, `mixRate${i + 1}`, `Rate ${i + 1}`, 'Mix Envelope', { n: 100 }]);
P.push([46, 'mixAltRelease', 'Alt. Release', 'Mix Envelope', { n: 100 }]);
for (let i = 0; i < 5; i++) P.push([47 + i, `mixX${i}`, `X Level ${i}`, 'Mix Envelope', { n: 128, off: 64, format: signed, help: 'The joystick X position of the point (A-C axis); the display shows the resulting a / b / c / d mix.' }]);
for (let i = 0; i < 5; i++) P.push([52 + i, `mixY${i}`, `Y Level ${i}`, 'Mix Envelope', { n: 128, off: 64, format: signed, help: 'The joystick Y position of the point (B-D axis).' }]);
P.push([57, 'mixLoop', 'Loop', 'Mix Envelope', { n: 7, options: LOOPS }], [58, 'mixRepeat', 'Repeat', 'Mix Envelope', { n: 8, options: REPEATS }]);
P.push([59, 'keyMode', 'Keyboard Mode', 'Keyboard', { n: 4, options: KEY_MODES }]);
P.push([60, 'splitPoint', 'Split Point', 'Keyboard', { live: false, max: 127, format: noteName, help: 'The key the split starts at (set on the unit by pressing it; the display shows C1 for anything below C1).' }]);
P.push([61, 'linkProgram', 'Link Program', 'Keyboard', { n: 100, max: 99, linked: true, program: true, help: 'The second program of a split or double.' }]);
P.push([62, 'doubleDetune', 'Double Detune', 'Keyboard', { n: 32, linked: true }], [63, 'doubleDelay', 'Double Delay', 'Keyboard', { n: 128, linked: true, format: (v) => `${String(v * 4).padStart(3, '0')} ms` }]);
P.push([64, 'unisonDetune', 'Unison', 'Keyboard', { n: 8, options: [[0, 'OFF'], ...Array.from({ length: 7 }, (_, i) => [i + 1, `ON, detune ${i + 1}`])] }]);
P.push([65, 'glide', 'Glide', 'Keyboard', { n: 100 }]);
P.push([66, 'chorus', 'Chorus', 'Chorus', { live: false, options: CHORUS }], [67, 'chorusRate', 'Rate', 'Chorus', { n: 100 }], [68, 'chorusDepth', 'Depth', 'Chorus', { n: 100 }]);
P.push([69, 'volume', 'Volume', 'Program', { n: 100 }]);
for (let i = 0; i < 8; i++) P.push([70 + i, `pan${i + 1}`, `Voice ${i + 1} Pan`, 'Pan', { n: 127, off: 63, format: signed }]);
for (let i = 0; i < 8; i++) P.push([78 + i, `name${i + 1}`, `Name ${i + 1}`, 'Name', { n: 32, options: [...NAME_CHARS].map((c, k) => [k, c === ' ' ? '(space)' : c]) }]);
P.push([86, 'arpRate', 'Rate', 'Arpeggiator', { live: false, help: 'Set on the unit (the OS takes no NRPN for it); travels with the program.' }]);
P.push([87, 'arpMode', 'Mode', 'Arpeggiator', { n: 3, options: readsAs(named(['NORMAL', 'AUTO-LATCH', 'EXTEND']), 2) }]);
P.push([88, 'arpScan', 'Scan', 'Arpeggiator', { n: 6, options: readsAs(named(['UP', 'DOWN', 'UP/DOWN', 'ASSIGN', 'REVERSE', 'RANDOM']), 3) }]);
P.push([89, 'arpOctaves', 'Octaves', 'Arpeggiator', { n: 4, options: named(['1', '2', '3', '4']) }]);
P.push([90, 'arpRepeats', 'Repeats', 'Arpeggiator', { n: 4, options: named(['1', '2', '3', '4']) }]);
P.push([91, 'arpSplit', 'Split', 'Arpeggiator', { n: 4, options: named(['OFF', 'RIGHT', 'LEFT', 'DUAL']) }]);
P.push([92, 'arpVoicing', 'Voicing', 'Arpeggiator', { n: 2, options: named(['MONO', 'POLY']) }]);
P.push([93, 'arpVelocity', 'Velocity', 'Arpeggiator', { n: 2, options: OFF_ON }], [94, 'arpLayer', 'Layer', 'Arpeggiator', { n: 2, options: OFF_ON }], [95, 'arpRests', 'Rests', 'Arpeggiator', { n: 2, options: OFF_ON }]);
SOURCES.forEach(([src], s) => {
  const f = 96 + s;
  if (s < 6) P.push([f, `amount${s}`, `${src} Amount`, 'Modulation', s < 2 ? { n: 100 } : { n: 199, off: 99, format: signed }]);
});
// The range is the field's own (what a program can hold: some factory programs hold values above the panel's, e.g.
// amp levels of 121 where the slider stops at 99); the help says where the panel stops.
export const PARAMS = P.map(([f, key, label, group, o]) => {
  const w = WIDTHS[f];
  const signedField = SIGNED.has(f);
  const min = signedField ? -(1 << (w - 1)) : 0;
  const max = signedField ? (1 << (w - 1)) - 1 : (1 << w) - 1;
  const panel = o.n ? [-(o.off ?? 0), o.n - 1 - (o.off ?? 0)] : null;
  const panelNote = panel && !o.options && (panel[0] !== min || panel[1] !== max) ? ` The panel sets ${panel[0]} to ${panel[1]}.` : '';
  return {
    key, label, group, number: f, offset: 0, size: 1, nrpn: o.live === false ? null : { n: o.n, off: o.off ?? 0 }, linked: !!o.linked,
    ...(o.program ? programList({ object: 'program', count: 100 }) : o.options ? { options: o.options } : { min, max: o.max ?? max, control: 'knob' }), ...(o.format ? { format: o.format } : {}),
    ...(o.help || panelNote ? { help: `${o.help ?? ''}${panelNote}`.trim() } : {}),
    get: (d) => getField(d, f), set: (d, v) => setField(d, f, v),
  };
});
// the routing switches: "S: <source> D: <destination> ON / OFF" on the display
export const ROUTES = SOURCES.flatMap(([src, dests], s) => dests.map((dst, k) => ({
  key: `route${s}_${k}`, label: dst, group: `${src} to`, number: 0x100 + (s << 4) + k, offset: 0, size: 1, options: OFF_ON, control: 'switch', route: [s, k],
  get: (d) => (getRoute(d, s) >> k) & 1, set: (d, v) => setRoute(d, s, v ? getRoute(d, s) | (1 << k) : getRoute(d, s) & ~(1 << k)),
})));
const ALL = [...PARAMS, ...ROUTES];
const BY_KEY = new Map(ALL.map((p) => [p.key, p]));

// ------------------------------------------------------------------ live edits
/** The NRPN messages that set one parameter on the unit (null where the OS takes none). The link program and the
 *  double mode's detune and delay only in a split or double program: in Single mode the OS's handler restarts the
 *  unit (0x4012 calls its callback twice; the first leaves A6 at 0). */
export function liveMessages(p, v, d, ch = 0) {
  if (p.route) return nrpn(ch, (p.route[0] << 4) | p.route[1], 1, v ? 255 : 0);
  if (!p.nrpn) return null;
  if (p.linked && !getField(d, 59)) return null;
  return nrpn(ch, p.number, 0, nrpnValue(v, p.nrpn.n, p.nrpn.off));
}

/** The name: the eight name fields, characters of the VS's set (A-Z, 1-5, space). */
export const nameOf = (d) => Array.from({ length: 8 }, (_, i) => NAME_CHARS[getField(d, 78 + i) & 31]).join('');
export function setName(d, text) {
  const t = String(text ?? '').toUpperCase();
  for (let i = 0; i < 8; i++) { const k = NAME_CHARS.indexOf(t[i] ?? ' '); setField(d, 78 + i, k < 0 ? 31 : k); }
  return d;
}

/** A plain program: all four oscillators on the sine, the mix at A, the filter open, the amp envelope full. */
export function initProgram() {
  const d = new Uint8Array(PROGRAM_SIZE);
  for (const o of OSC) BY_KEY.get(`wave${o}`).set(d, 32);
  for (const [k, v] of [['cutoff', 99], ['ampLevel0', 0], ['ampLevel1', 99], ['ampLevel2', 99], ['ampLevel3', 99], ['ampRate1', 0], ['ampRate4', 10], ['volume', 80], ['mixX0', -64], ['mixX1', -64], ['mixX2', -64], ['mixX3', -64], ['mixX4', -64]]) BY_KEY.get(k).set(d, v);
  return setName(d, 'INIT');
}

// ------------------------------------------------------------------ translator (family "sequential-prophet-vs")
const FAMILY = 'sequential-prophet-vs';
const u = (n, max) => Math.round((n / max) * 1000) / 1000;
const waveKind = (w) => (w === 32 ? 'sine' : w === 33 ? 'saw' : w === 34 ? 'square' : w === 127 ? 'noise' : 'wavetable');
function toCommon(d) {
  const g = (k) => BY_KEY.get(k).get(d);
  // the mix at the start: X (A-C) and Y (B-D) of point 0 as the four oscillators' levels
  const x = (g('mixX0') + 64) / 127, y = (g('mixY0') + 64) / 127;
  const lv = [(1 - x) / 2, (1 - y) / 2, x / 2, y / 2].map((v) => Math.round(v * 1000) / 1000);
  const env = (k) => ({ attack: u(99 - g(`${k}Rate1`), 99), decay: u(99 - g(`${k}Rate2`), 99), sustain: u(g(`${k}Level3`), 99), release: u(99 - g(`${k}Rate4`), 99) });
  return {
    model: COMMON_MODEL, kind: 'patch', name: nameOf(d).trim(),
    voice: { mode: g('unisonDetune') ? 'unison' : 'poly', portamento: { on: g('glide') > 0, time: u(g('glide'), 99) } },
    osc: OSC.map((o, i) => ({ wave: waveKind(g(`wave${o}`)), wavetable: g(`wave${o}`), coarse: g(`coarse${o}`), fine: g(`fine${o}`), level: lv[i] })),
    filter: { type: 'lpf', slope: 24, cutoff: u(g('cutoff'), 99), resonance: u(g('resonance'), 99), envDepth: u(g('filEnvAmt'), 99), env: env('fil') },
    amp: { level: u(g('volume'), 99), env: env('amp') },
    lfo: [0, 1].map((i) => ({ wave: ['triangle', 'square', 'saw', 'ramp', 'random'][g(`lfo${i + 1}Shape`)], rate: u(g(`lfo${i + 1}Rate`), 99), depth: u(g(`amount${i}`), 99) })),
    effects: { chorus: { level: g('chorus') ? 1 : 0, rate: u(g('chorusRate'), 99), depth: u(g('chorusDepth'), 99) } },
    extra: { family: FAMILY, model: FAMILY, program: toBase64(d), match: hashBytes(d) },
  };
}
function fromCommon(c, base) {
  const d = Uint8Array.from(base);
  const r = emptyReport();
  if (c.extra?.family === FAMILY && c.extra.program) { d.set(fromBase64(c.extra.program).subarray(0, PROGRAM_SIZE)); r.mapped.push('the whole program (same family)'); return { data: d, report: r }; }
  const set = (k, v01, what, max = 99) => { if (!Number.isFinite(v01)) return; BY_KEY.get(k).set(d, Math.max(0, Math.min(max, Math.round(v01 * max)))); if (what) r.mapped.push(what); };
  const oscs = (c.osc || []).filter((o) => o && o.on !== false).slice(0, 4);
  let low = false;
  oscs.forEach((o, i) => {
    const w = o.wave === 'noise' ? 127 : /saw/.test(o.wave) ? 33 : /square|pulse/.test(o.wave) ? 34 : Number.isInteger(o.wavetable) && c.extra?.family === FAMILY ? o.wavetable : 32;
    BY_KEY.get(`wave${OSC[i]}`).set(d, w);
    if (Number.isFinite(o.coarse)) {
      BY_KEY.get(`coarse${OSC[i]}`).set(d, Math.max(0, Math.min(24, Math.round(o.coarse))));
      if (o.coarse < 0) low = true;
    }
    if (Number.isFinite(o.fine)) BY_KEY.get(`fine${OSC[i]}`).set(d, Math.max(0, Math.min(99, Math.round(o.fine))));
    r.mapped.push(`oscillator ${OSC[i]}`);
  });
  if (oscs.length && oscs.some((o) => o.wave !== 'sine' && o.wave !== 'saw' && o.wave !== 'square' && o.wave !== 'pulse' && o.wave !== 'noise')) r.approximated.push('waves without a ROM match -> the sine');
  if (low) r.approximated.push('pitch below the key (the unit starts at the key\'s own pitch)');
  if ((c.osc || []).length > 4) r.dropped.push(`oscillators 5-${c.osc.length}`);
  const f = c.filter || {};
  set('cutoff', f.cutoff, 'cutoff'); set('resonance', f.resonance, 'resonance');
  if (f.envDepth != null) set('filEnvAmt', Math.abs(f.envDepth), 'filter envelope depth');
  for (const [k, e] of [['fil', f.env], ['amp', c.amp?.env]]) {
    if (!e) continue;
    if (e.attack != null) set(`${k}Rate1`, 1 - e.attack); if (e.decay != null) set(`${k}Rate2`, 1 - e.decay);
    if (e.sustain != null) set(`${k}Level3`, e.sustain); if (e.release != null) set(`${k}Rate4`, 1 - e.release);
    r.mapped.push(`${k === 'amp' ? 'amp' : 'filter'} envelope (as rates and levels)`);
  }
  if (c.amp?.level != null) set('volume', c.amp.level, 'level');
  (c.lfo || []).slice(0, 2).forEach((l, i) => { if (l?.rate != null) set(`lfo${i + 1}Rate`, l.rate, `LFO ${i + 1} rate`); });
  if (c.voice?.portamento) set('glide', c.voice.portamento.on === false ? 0 : c.voice.portamento.time, 'glide');
  if (c.voice?.mode) { BY_KEY.get('unisonDetune').set(d, c.voice.mode === 'unison' ? 3 : 0); r.mapped.push('voice mode'); }
  if (c.name) setName(d, c.name);
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ demo mode
function simulate() {
  const st = { slots: Array.from({ length: 100 }, (_, i) => { const d = initProgram(); BY_KEY.get('cutoff').set(d, (i * 7) % 100); return setName(d, `PROG ${String(i).padStart(2, '0')}`.replace(/[06789]/g, (c) => ({ 0: 'O', 6: 'G', 7: 'T', 8: 'B', 9: 'G' }[c]))); }), waves: new Uint8Array(32 * 192) };
  return {
    state: st,
    handle(b) {
      if (b[0] !== 0xf0 || b[1] !== 0x01) return null;
      if (b.length === 5 && b[2] === 0x00) {
        if (b[3] < 100) return [programFrame(st.slots[b[3]], b[3])];
        if (b[3] === WAVES) return [[0xf0, 0x01, 0x0a, WAVES, ...Array.from(st.waves).flatMap((x, i) => (i % 2 ? [] : [(x >> 4) & 15, x & 15, st.waves[i + 1] >> 4, st.waves[i + 1] & 15])), 0xf7]];
        return [bankFrameOf(st.slots)];
      }
      if (isProgram(b)) { const { pp, data } = decodeProgram(b); st.slots[pp] = data; }
      else if (isBank(b)) st.slots = bankPrograms(b);
      return null;
    },
  };
}
const bankFrameOf = (slots) => { const all = new Uint8Array(8200); slots.forEach((p, i) => all.set(p, 82 * i)); return [0xf0, 0x01, 0x0a, BANK, ...nibblesOf(all), 0xf7]; };
const nibblesOf = (bytes) => { const out = []; for (let i = 0; i < bytes.length; i += 2) { const w = (bytes[i] << 8) | bytes[i + 1]; out.push((w >> 12) & 15, (w >> 8) & 15, (w >> 4) & 15, w & 15); } return out; };

// ------------------------------------------------------------------ the memory (0x5378: program change 126 / 127)
// Program change 126 selects the cartridge (when one is in), 127 the internal memory; requests answer from the memory
// selected (0x57E2, 0x5852), dumps always go to the internal memory (0x4BF6). Needs MIDI PROGRAMS on receive (B819).
export const memorySelect = (ch, cart) => [0xc0 | (ch & 15), cart ? 126 : 127];
/** Read from a memory: the cartridge selected first, the internal memory again after. */
export async function fromMemory(api, bank, read) {
  if (!bank) return read();
  const ch = api.ctx?.channel ?? 0;
  api.send([ENABLE, memorySelect(ch, true)]);
  try { return await read(); } finally { api.send([memorySelect(ch, false)]); }
}

// ------------------------------------------------------------------ what the VS sends on its own (0x56A0, 0x579E)
// With MIDI PARAMETERS on transmit the VS sends every panel edit as NRPN (98, 99, 38, 6: the 8-bit slider value; a
// routing switch with 99 = 1 and 98 = source << 4 | destination); its PROGRAM DUMP sends a program. The editor follows.
export function makeReceiver() {
  const st = { num: 0, msb: 0, lsb: 0 };
  return (raw, data) => {
    if (isProgram(raw)) return decodeProgram(raw).data;
    if (raw?.length !== 3 || (raw[0] & 0xf0) !== 0xb0) return null;
    const [, c, v] = raw;
    if (c === 98) { st.num = v; return null; }
    if (c === 99) { st.msb = v; return null; }
    if (c === 38) { st.lsb = v; return null; }
    if (c !== 6) return null;
    const v8 = (v << 1) | ((st.lsb >> 6) & 1);
    const d = Uint8Array.from(data);
    if (st.msb) {
      const r = ROUTES.find((x) => x.route[0] === st.num >> 4 && x.route[1] === (st.num & 15));
      if (!r) return null;
      r.set(d, v8 >= 128 ? 1 : 0);
      return d;
    }
    const p = PARAMS.find((x) => x.number === st.num);
    if (!p?.nrpn) return null;
    p.set(d, Math.floor((v8 * p.nrpn.n) / 256) - p.nrpn.off);
    return d;
  };
}

// ------------------------------------------------------------------ tools (Vector Surgeon's actions and meta parameters)
export const TOOLS = [
  ['ampADSR', 'Amp envelope as an ADSR', () => ({ ampLevel0: 0, ampLevel1: 99, ampRate2: 0, ampLevel2: 99 })],
  ['ampAHDSR', 'Amp envelope as an AHDSR', () => ({ ampLevel0: 0, ampLevel1: 99, ampLevel2: 99 })],
  ['filADSR', 'Filter envelope as an ADSR', () => ({ filLevel0: 0, filLevel1: 99, filRate2: 0, filLevel2: 99, filLevel4: 0 })],
  ['filAHDSR', 'Filter envelope as an AHDSR', () => ({ filLevel0: 0, filLevel1: 99, filLevel2: 99, filLevel4: 0 })],
  ['centreMix', 'Centre the mix envelope', () => Object.fromEntries([0, 1, 2, 3, 4].flatMap((i) => [[`mixX${i}`, 0], [`mixY${i}`, 0]]))],
  ['centrePan', 'Centre the voice pans', () => Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8].map((i) => [`pan${i}`, 0]))],
  ['detune', 'Detune the oscillators (fine 0, 2, 4, 8)', () => ({ fineA: 0, fineB: 2, fineC: 4, fineD: 8 })],
  ['allWaves', 'Oscillators B, C and D on oscillator A\'s wave', (d) => { const w = BY_KEY.get('waveA').get(d); return { waveB: w, waveC: w, waveD: w }; }],
];
/** A tool's changes applied to a copy of the data: { data, changed: [param] }. */
export function applyTool(id, data) {
  const d = Uint8Array.from(data);
  const t = TOOLS.find(([k]) => k === id);
  const changed = [];
  for (const [k, v] of Object.entries(t[2](d))) { const p = BY_KEY.get(k); if (p.get(d) !== v) { p.set(d, v); changed.push(p); } }
  return { data: d, changed };
}

// ------------------------------------------------------------------ vary (Vector Surgeon's Vary window)
// 100 programs made from one: each row changes one parameter in every copy. Vector Surgeon's transforms: Random
// (min..max), Set (a value), PatchValue (another parameter's value), PatchNumber (the copy's number 0-99),
// ROMPatchNumber (the number + 32, at most 127: a ROM wave); its meta parameter Wave sets the four waves.
export const VARY_WAYS = [['random', 'Random'], ['set', 'Set to'], ['copy', 'Copy from'], ['number', 'Program number'], ['romNumber', 'Program number + 32']];
export const VARY_WAVE = { key: 'wave', label: 'Wave (all four)', group: 'Oscillators', keys: ['waveA', 'waveB', 'waveC', 'waveD'] };
/** The range a parameter can be varied over: its list, the panel's range, else the field's. */
export function varyRange(p) {
  if (p === VARY_WAVE || p.key === 'wave') return [0, 127];
  if (p.options) { const vs = p.options.map(([v]) => v); return [Math.min(...vs), Math.max(...vs)]; }
  if (p.nrpn) return [-p.nrpn.off, p.nrpn.n - 1 - p.nrpn.off];
  return [p.min, p.max];
}
/** 100 programs from src; rows [{key, way, min, max, value, from}] (key 'wave' = all four waves). */
export function varyBank(src, rows, rnd = Math.random) {
  return Array.from({ length: 100 }, (_, i) => {
    const d = Uint8Array.from(src);
    for (const r of rows) {
      const p = r.key === 'wave' ? VARY_WAVE : BY_KEY.get(r.key);
      if (!p) continue;
      const [lo, hi] = varyRange(p);
      const cl = (v) => Math.max(lo, Math.min(hi, Math.round(v)));
      let v;
      if (r.way === 'random') { const a = cl(Math.min(r.min ?? lo, r.max ?? hi)), b = cl(Math.max(r.min ?? lo, r.max ?? hi)); v = a + Math.floor(rnd() * (b - a + 1)); }
      else if (r.way === 'set') v = cl(r.value ?? 0);
      else if (r.way === 'copy') { const f = r.from === 'wave' ? BY_KEY.get('waveA') : BY_KEY.get(r.from); if (!f) continue; v = cl(f.get(d)); }
      else if (r.way === 'number') v = cl(i);
      else if (r.way === 'romNumber') v = cl(Math.min(i + 32, 127));
      else continue;
      for (const k of p.keys || [p.key]) BY_KEY.get(k).set(d, v);
    }
    return d;
  });
}
export const VARY_PARAMS = [VARY_WAVE, ...ALL.filter((p) => p.group !== 'Name')];

const LAYOUT = ['Oscillator A', 'Oscillator B', 'Oscillator C', 'Oscillator D', 'Mix Envelope', 'Filter', 'Filter Envelope', 'Amp Envelope', 'LFO 1', 'LFO 2',
  'Modulation', ...SOURCES.map(([s]) => `${s} to`), 'Keyboard', 'Chorus', 'Arpeggiator', 'Program', 'Pan'].map((group) => ({ group }));
const pp2 = (i) => String(i).padStart(2, '0');

export default {
  credits: 'With ideas and concepts adopted from Vector Surgeon. Thanks to its maker, Jason Proctor.',
  simulate,
  coverage: 'Edits the Prophet VS programs (every parameter, live both ways), the 32 user waves (draw, import, send by sample dump) and the bank; reads the cartridge. Vary makes 100 programs from one. Checked with its own OS v1.2 in an emulator, not on hardware.',
  sysex: { manufacturer: [0x01], deviceIdDefault: 0 },
  minGap: 20,
  // Measure speed (generic/speedtest.js): its edit buffer cannot be read, so the test writes internal program 99 (the
  // slot Send uses), kept first and put back
  speedTest: { slot: { object: 'program', bank: 0, index: 99, label: 'Program 99' } },
  recognise: (raw) => isProgram(raw) || isBank(raw) || isWaves(raw),
  isOwn: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x01 && raw.length >= 4 && [0x00, 0x0a, 0x7e].includes(raw[2]),
  isRequest: (raw) => raw?.length === 5 && raw[0] === 0xf0 && raw[1] === 0x01 && raw[2] === 0x00,
  deviceIds: ['sequential-prophetvs'],
  // the shared wavetable tools (core/wavetable/hook.js) on the user waves 0-31
  wavetables: vsWavetables(),
  // Vector Surgeon's other windows (sequential-prophet-vs-pages.js, loaded when opened): the user waves, the bank and Vary
  pages: [['waves', 'Waves', '∿', 'wavesView'], ['bank', 'Bank', '▦', 'bankView'], ['vary', 'Vary', '⚄', 'varyView']].map(([key, label, icon, fn]) => ({
    key, label, icon,
    view: (root, g) => {
      let v = null;
      import('./sequential-prophet-vs-pages.js').then((m) => { v = m[fn](root, g); }).catch((err) => g.error(err, `${label} page`));
      return { destroy: () => v?.destroy?.() };
    },
  })),
  describe: (raw) => {
    if (raw?.[0] !== 0xf0 || raw[1] !== 0x01) return null;
    if (raw.length === 5 && raw[2] === 0x00) return `Prophet VS request: ${raw[3] < 100 ? `program ${pp2(raw[3])}` : raw[3] === WAVES ? 'user waves' : 'all programs'}`;
    if (raw.length === 4 && raw[2] === 0x7e) return 'Prophet VS: MIDI options on';
    if (isProgram(raw)) return `Prophet VS program ${pp2(raw[3])} ${nameOf(decodeProgram(raw).data).trim()}`;
    if (isBank(raw)) return 'Prophet VS: all 100 programs';
    if (isWaves(raw)) return 'Prophet VS: the 32 user waves';
    return null;
  },
  libraryItems: (msgs) => msgs.flatMap((m, i) => {
    if (isProgram(m)) { const { pp, data } = decodeProgram(m); return [{ key: String(i), label: `Program ${pp2(pp)}`, name: nameOf(data).trim(), object: 'program', data, msgs: [m] }]; }
    if (isBank(m)) return bankPrograms(m).map((data, k) => ({ key: `${i}:${k}`, label: `Program ${pp2(k)}`, name: nameOf(data).trim(), object: 'program', data, msgs: [programFrame(data, k)] }));
    if (isWaves(m)) return [{ key: String(i), label: 'User waves', name: '', msgs: [m] }];
    return [];
  }),
  objects: [
    {
      key: 'program', page: 'Program', icon: '◆', label: 'Program', size: PROGRAM_SIZE, init: initProgram, params: ALL, cols: 3, layout: LAYOUT,
      namesFrom: ['program'], // the link program list shows the names read
      name: (d) => nameOf(d).trim(),
      nameField: {
        length: 8, chars: NAME_CHARS, upper: true, group: 'Name', get: (d) => nameOf(d).trimEnd(), set: (d, t) => setName(Uint8Array.from(d), t),
        send: (d, ctx) => Array.from({ length: 8 }, (_, i) => nrpn(ctx?.channel ?? 0, 78 + i, 0, nrpnValue(getField(d, 78 + i), 32))).flat(),
        help: 'Letters A-Z, digits 1-5 and space (the VS\'s character set)',
      },
      enable: ENABLE,
      sendParam: (p, v, data, ctx) => { const m = liveMessages(p, v, data, ctx?.channel ?? 0); return m ? [ENABLE, ...m] : null; },
      receive: makeReceiver(),
      groupInfo: {
        'Amp Envelope': { envelope: { times: ['ampRate1', 'ampRate2', 'ampRate3', 'ampRate4'], levels: ['ampLevel1', 'ampLevel2', 'ampLevel3', 0], start: 'ampLevel0', sustain: 2, label: 'Amp' } },
        'Filter Envelope': { envelope: { times: ['filRate1', 'filRate2', 'filRate3', 'filRate4'], levels: ['filLevel1', 'filLevel2', 'filLevel3', 'filLevel4'], start: 'filLevel0', sustain: 2, label: 'Filter' } },
        'Mix Envelope': { draw: mixEnvelopeDraw, wide: true, note: 'Five points of the joystick (X: A to C, Y: B to D), reached at the four rates; the loop runs from its first point to point 3.' },
      },
      actions: [{
        label: 'Tools...', title: 'Vector Surgeon\'s one-step changes: envelopes as ADSR or AHDSR, centre the mix or the pans, detune, one wave for all',
        run: async (api) => {
          const r = await api.form('Tools', [{ key: 'tool', type: 'select', label: 'Change', value: TOOLS[0][0], options: TOOLS.map(([value, label]) => ({ value, label })) }], 'Apply');
          if (!r) return;
          const { data, changed } = applyTool(r.tool, api.data);
          api.setData(data);
          const out = changed.flatMap((p) => liveMessages(p, p.get(data), data, api.ctx?.channel ?? 0) || []);
          if (out.length) api.send([ENABLE, ...out]);
          api.toast(changed.length ? `${changed.length} value${changed.length > 1 ? 's' : ''} changed` : 'Nothing to change', 'good', 2000);
        },
      }],
      warning: () => 'Live changes turn the VS\'s MIDI receive options on (F0 01 7E F7). Split point, chorus and arpeggiator rate go only with Send.',
      sendAll: { memory: true, label: 'Send (writes program 99 and selects it)', build: (data, ctx) => [programFrame(data, 99), [0xc0 | ((ctx?.channel ?? 0) & 15), 99]] },
      toSyx: (data) => programFrame(data, 99),
      fromSyx: (msgs) => { for (const m of msgs) if (isProgram(m)) return decodeProgram(m).data; return null; },
      slots: {
        label: 'Programs', banks: [[0, 'Internal'], [1, 'Cartridge']], count: 100, slotLabel: (b, i) => pp2(i), needs: 'reply',
        fetch: (api, b, i) => fromMemory(api, b, () => api.request(requestFrame(i), (raw) => isProgram(raw) && raw[3] === i, (raw) => decodeProgram(raw).data)),
        fetchName: (api, b, i) => fromMemory(api, b, () => api.request(requestFrame(i), (raw) => isProgram(raw) && raw[3] === i, (raw) => nameOf(decodeProgram(raw).data).trim())),
        store: (b, i, ctx, data) => programFrame(data, i),
        recall: (b, i, ctx) => [memorySelect(ctx?.channel ?? 0, b), [0xc0 | ((ctx?.channel ?? 0) & 15), i]],
        writable: (b) => b === 0,
        note: (b) => (b ? 'A cartridge in the VS: its programs are read, played, copied (MIDI cannot write a cartridge). Without one the VS answers with its internal programs.' : 'Edit reads a program; Store writes it into the VS; Play selects it.'),
      },
      toCommon, fromCommon,
    },
  ],
  requests: [
    { label: 'All 100 programs', bytes: () => requestFrame(BANK), needs: 'reply' },
    { label: 'User waves', bytes: () => requestFrame(WAVES), needs: 'reply' },
  ],
  fullDump: [
    { label: 'All 100 programs', bytes: () => requestFrame(BANK), expect: 1, timeout: 15000, seconds: 6, accept: isBank, entry: 'Programs' },
    { label: 'User waves', bytes: () => requestFrame(WAVES), expect: 1, timeout: 15000, seconds: 5, accept: isWaves, entry: 'User waves' },
  ],
};

export const _test = { P, BY_KEY, simulate, toCommon, fromCommon };
