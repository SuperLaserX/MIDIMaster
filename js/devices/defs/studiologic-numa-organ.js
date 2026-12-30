// Studiologic Numa Organ (panel program 3.5). The controllers come from the maker's manual, the presets and their messages from the
// program, run in an emulator (tools/studiologic/numaorg_emu.mjs); docs/devices/studiologic-numa-organ.md.
//
// Each controller goes straight to the sound processor: it is heard, but the unit does not take it over as the state of its panel, so
// STORE on the unit does not keep it. A preset as System Exclusive goes to the memory, only while the unit is in the mode that the two
// Transpose buttons switch on, and only at USB. In that mode the Preset button sends all 11 presets. There is no request.
import { emptyReport, COMMON_MODEL } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes, tidy, clamp } from './translate-helpers.js';

const seq = (n, f = (i) => i) => Array.from({ length: n }, (_, i) => f(i)), opts = (l) => l.map((t, i) => [i, t]);
const FAMILY = 'studiologic-numa-organ', PRESETS = 11, SIZE = 32, NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const note = (v) => `${NOTE[v % 12]}${Math.floor(v / 12) - 1}`, eighths = (v) => String(Math.round((v * 80) / 127) / 10);
const cc = (ch, c, v) => [0xb0 | ch, c, v & 127];
export const MODE_STEPS = 'hold both TRANSPOSE buttons until they blink', DUMP_STEPS = `${MODE_STEPS}, then press PRESET`;

// ---------------------------------------------------------------- a preset: 32 bytes
const R = { upper: 0, lower: 9, pedal: 18, split: 20, pedalLower: 21, octUp: 22, vibrato: 23, percussion: 24, drive: 25, click: 26, leakage: 27, rotary: 28, reverb: 29, model: 30, mark: 31 };
const HEAD = [0xf0, 0x00, 0x20, 0x1a, 0x40, 0x01];
/** The message of preset n (0-10): groups of seven bytes, each after a byte with their high bits, then the exclusive-or of all. */
export function toMessage(n, d) {
  const out = []; for (let i = 0; i < SIZE; i += 7) { const g = Array.from(d.slice(i, i + 7)); out.push(g.reduce((m, b, j) => m | ((b >> 7) << (6 - j)), 0), ...g.map((b) => b & 127)); }
  return [...HEAD, n, ...out, out.reduce((x, b) => x ^ b, 0), 0xf7];
}
export function fromMessage(raw) {
  if (raw?.length !== HEAD.length + 1 + 37 + 2 || HEAD.some((b, i) => raw[i] !== b) || raw[6] >= PRESETS || raw[raw.length - 1] !== 0xf7) return null;
  const m = Array.from(raw).slice(7, 44), d = new Uint8Array(SIZE); if (m.some((b) => b > 127) || m.reduce((x, b) => x ^ b, 0) !== raw[44]) return null;
  for (let i = 0, at = 0; i < SIZE; i += 7) { const high = m[at++]; for (let j = 0; j < 7 && i + j < SIZE; j++) d[i + j] = m[at++] | ((high >> (6 - j)) & 1) << 7; }
  return { n: raw[6], data: d };
}
/** An own sound: the first three drawbars of each manual. */
function init() {
  const d = new Uint8Array(SIZE); d.fill(127, 0, 3); d.fill(127, 9, 12); d.fill(127, 18, 20);
  d[R.split] = 59; d[R.vibrato] = 0x14; d[R.rotary] = 1; d[R.mark] = 0x55; return d;
}
const FEET = ["16'", "5 1/3'", "8'", "4'", "2 2/3'", "2'", "1 3/5'", "1 1/3'", "1'"];
/** [code in a preset, name, controller value], in the order V1 to C3. */
const VIBRATO = [[0x12, 'V1', 18], [0x15, 'V2', 36], [0x10, 'V3', 58], [0x13, 'C1', 79], [0x14, 'C2', 100], [0x11, 'C3', 122]];
const P = [], add = (key, label, group, offset, x = {}) => P.push({ key, label, group, offset, min: 0, max: 127, ...x });
const bars = (key, group, ch, at, feet) => feet.forEach((f, i) => add(`${key}${i}`, f, group, at + i, { control: 'drawbar', step: i, format: eighths, msgs: (d) => [cc(ch, 12 + i, d[at + i])] }));
const bit = (at, n) => ({ offset: undefined, max: 1, get: (d) => (d[at] >> n) & 1, set: (d, v) => { d[at] = v ? d[at] | (1 << n) : d[at] & ~(1 << n); } });
const sw = (l = ['Off', 'On']) => ({ options: opts(l), max: 1, control: 'switch' }), STORED = { help: 'Not a live control: you hear it when you choose the stored preset on the unit.' };
bars('upper', 'Upper', 0, R.upper, FEET); bars('lower', 'Lower', 1, R.lower, FEET); bars('pedal', 'Pedal', 2, R.pedal, ["16'", "8'"]);
add('vibUpper', 'Upper', 'Vibrato and chorus', undefined, { ...sw(), ...bit(R.vibrato, 7), msgs: (d) => [cc(0, 95, d[R.vibrato] & 128 ? 127 : 0)] });
add('vibLower', 'Lower', 'Vibrato and chorus', undefined, { ...sw(), ...bit(R.vibrato, 6), msgs: (d) => [1, 2].map((ch) => cc(ch, 95, d[R.vibrato] & 64 ? 127 : 0)), help: 'Also for the pedal.' });
add('vibType', 'Type', 'Vibrato and chorus', undefined, { max: 5, options: VIBRATO.map(([, t], i) => [i, t]), get: (d) => Math.max(0, VIBRATO.findIndex(([c]) => c === (d[R.vibrato] & 63))), set: (d, v) => { d[R.vibrato] = (d[R.vibrato] & 0xc0) | VIBRATO[v][0]; }, msgs: (d) => [cc(0, 93, (VIBRATO.find(([c]) => c === (d[R.vibrato] & 63)) ?? VIBRATO[0])[2])] });
const perc = (key, label, n, c, l, on = 127, off = 0) => add(key, label, 'Percussion', undefined, { options: opts(l), ...bit(R.percussion, n), ...(l[0] === 'Off' ? { control: 'switch' } : {}), msgs: (d) => [cc(0, c, (d[R.percussion] >> n) & 1 ? on : off)] });
perc('percOn', 'Percussion', 3, 73, ['Off', 'On']); perc('percSoft', 'Volume', 2, 71, ['Normal', 'Soft']); perc('percFast', 'Decay', 1, 70, ['Slow', 'Fast'], 0x5a, 0x1b); perc('percThird', 'Harmonic', 0, 72, ['2nd', '3rd']);
const knob = (key, label, c) => add(key, label, 'Effects', R[key], { msgs: (d) => [cc(0, c, d[R[key]])] });
knob('reverb', 'Reverb', 9); knob('drive', 'Drive', 91); knob('click', 'Key click', 89); knob('leakage', 'Leakage', 90);
add('model', 'Organ model', 'Sound', R.model, { max: 6, options: seq(7, (i) => [i, `${i + 1} (${'CDEFGAB'[i]})`]), msgs: (d) => [[0xc0, d[R.model]]], help: 'On the unit: hold PRESET for a few seconds, then press this white key in the lowest octave.' });
add('rotary', 'Rotary speaker', 'Sound', R.rotary, { ...sw(), ...STORED });
add('splitOn', 'Split', 'Keyboard', undefined, { ...sw(), ...bit(R.split, 7), ...STORED });
add('point', 'Split point', 'Keyboard', undefined, { min: 36, max: 96, format: note, get: (d) => d[R.split] & 127, set: (d, v) => { d[R.split] = (d[R.split] & 128) | v; }, help: 'The highest key of the lower manual. You hear it when you choose the stored preset on the unit.' });
add('octUp', 'Octave up', 'Keyboard', R.octUp, { ...sw(), help: `The lower manual, one octave higher. ${STORED.help}` });
add('pedalLower', 'Pedal to lower', 'Keyboard', R.pedalLower, { ...sw(), help: `The lower manual plays the pedal sound too. ${STORED.help}` });
for (const p of P) if (p.options) { p.min = 0; p.max = p.options.length - 1; }
/** Values that the unit can hold (it takes 0 for a value above 127, and the first model for a number above 6). */
function check(d) {
  for (const [a, b] of [[0, 20], [R.drive, R.rotary], [R.reverb, R.model]]) for (let i = a; i < b; i++) if (d[i] > 127) d[i] = 0;
  for (const k of ['rotary', 'octUp', 'pedalLower']) d[R[k]] = d[R[k]] ? 1 : 0;
  d[R.split] = (d[R.split] & 128) | clamp(d[R.split] & 127, 36, 96); d[R.percussion] &= 15; if (d[R.model] > 6) d[R.model] = 0;
  if (!VIBRATO.some(([c]) => c === (d[R.vibrato] & 63))) d[R.vibrato] = (d[R.vibrato] & 0xc0) | 0x12;
  d[R.mark] = 0x55; return d;
}
const live = (d) => P.filter((p) => p.msgs).flatMap((p) => p.msgs(d));
const nameOf = (d) => `${[0, 9].map((a) => Array.from(d.slice(a, a + 9), (v) => Math.round(v / 15.875)).join('')).join(' / ')}`;
/** The drawbars of the panel, which the unit sends while FATAR DYNAMIC TOUCH is lit or blinks. */
function receive(raw, data) {
  const ch = raw[0] & 15, i = raw[1] - 12; if ((raw[0] & 0xf0) !== 0xb0 || i < 0 || i > (ch === 2 ? 1 : 8) || ch > 2) return null;
  const d = Uint8Array.from(data); d[[R.upper, R.lower, R.pedal][ch] + i] = raw[2]; return d;
}

// ---------------------------------------------------------------- the dump that the panel starts
const states = new WeakMap(), none = {}, heard = { g: null, off: null };
/** The presets read or stored in this session. */
function bankOf(ctx) { const key = ctx?.data ?? none; if (!states.has(key)) states.set(key, new Map()); return states.get(key); }
/** Keeps the presets of a dump when one comes. Called from def.status, which runs when a connection opens. */
function follow(g) {
  if (heard.g === g) return; heard.off?.(); Object.assign(heard, { g, off: null }); if (!g?.transport?.on) return; let timer = null;
  const off = g.transport.on('sysex', (raw) => { const p = fromMessage(raw); if (!p) return; bankOf(g.ctx).set(p.n, check(p.data)); timer ??= setTimeout(() => { timer = null; g.emit?.('names', 'preset'); }, 300); });
  heard.off = () => { off?.(); clearTimeout(timer); };
}
function listen(g, { first, start }) {
  return new Promise((resolve, reject) => {
    const got = new Map(); let timer, off;
    const end = (done) => { clearTimeout(timer); off?.(); done(); };
    const wait = (ms) => { clearTimeout(timer); timer = setTimeout(() => end(() => (got.size ? resolve(got) : reject(new Error(`No presets came. On the unit, ${DUMP_STEPS}.`)))), ms); };
    off = g.transport.on('sysex', (raw) => { const p = fromMessage(raw); if (!p) return; got.set(p.n, check(p.data)); if (got.size === PRESETS) end(() => resolve(got)); else wait(4000); });
    wait(first); start?.();
  });
}
async function fetchAll(api) {
  const { g } = api, sim = g.transport.sim; if (!sim) api.toast?.(`On the Numa Organ, ${DUMP_STEPS}.`, '', 15000);
  const got = await listen(g, { first: sim ? 3000 : 90000, start: sim ? () => { for (const m of sim.dump()) setTimeout(() => g.transport.emit('sysex', Uint8Array.from(m)), 1); } : null });
  for (const [n, d] of got) bankOf(api.ctx).set(n, d); g.emit?.('names', 'preset');
  return Uint8Array.from(got.get(0) ?? [...got.values()][0]);
}

// ---------------------------------------------------------------- unit page: not part of a preset
const UNIT = [
  { key: 'speed', label: 'Rotary speed', group: 'Rotary speaker', cc: 68, options: [[0, 'Slow'], [64, 'Brake'], [127, 'Fast']], start: 0 },
  { key: 'level', label: 'Volume', group: 'Output', cc: 7, start: 100 },
  { key: 'expression', label: 'Expression', group: 'Output', cc: 11, start: 127 },
  { key: 'bass', label: 'Bass', group: 'Output', cc: 103, start: 64 },
  { key: 'treble', label: 'Treble', group: 'Output', cc: 104, start: 64 },
  { key: 'tune', label: 'Tune', group: 'Tuning', cc: 102, min: 1, start: 64, format: (v) => `${v > 64 ? '+' : ''}${Math.round(((v - 64) * 99) / 63)} cents`, help: 'As drawbars 1 and 2 do in the tune mode of the unit.' },
].map((p, i) => ({ min: 0, max: 127, offset: i, ...p }));
const initUnit = () => Uint8Array.from(UNIT.map((p) => p.start));

// ---------------------------------------------------------------- library: the upper manual as nine sine partials
const SEMIS = [-12, 7, 0, 12, 19, 24, 28, 31, 36];
function toCommon(d) {
  const at = P.find((p) => p.key === 'vibType').get(d), on = d[R.vibrato] & 128;
  return {
    model: COMMON_MODEL, kind: 'patch', name: `Organ ${nameOf(d).split(' ')[0]}`, voice: { mode: 'poly', octave: 0 },
    osc: SEMIS.map((s, i) => ({ on: d[i] > 0, wave: 'sine', coarse: s, fine: 0, level: d[i] / 127 })),
    amp: { level: 1, lfo1: 0, lfo2: 0, pan: 'off', env: { attack: 0, decay: 0, sustain: 1, release: 0 } },
    effects: {
      ...(on ? { modulation: { type: at < 3 ? 'vibrato' : 'chorus', rate: 0.5, level: ((at % 3) + 1) / 3 } } : {}), ...(d[R.drive] ? { distortion: { type: 'overdrive', level: d[R.drive] / 127 } } : {}),
      ...(d[R.rotary] ? { rotary: { type: 'rotary', level: 1, rate: 0.2 } } : {}), ...(d[R.reverb] ? { reverb: { type: 'Spring', level: d[R.reverb] / 127 } } : {}),
    },
    extra: { family: FAMILY, model: FAMILY, data: toBase64(d), match: hashBytes(d) },
  };
}
function fromCommon(c, base) {
  const r = emptyReport(), d = Uint8Array.from(base?.length === SIZE ? base : init());
  if (c?.extra?.family === FAMILY && c.extra.data) { const raw = fromBase64(c.extra.data); if (raw.length === SIZE) { r.mapped.push('every setting'); return { data: check(Uint8Array.from(raw)), report: r }; } }
  const all = (c?.osc ?? []).filter((o) => o && o.on !== false && (o.level ?? 1) > 0), v = Array(9).fill(0); let far = false, used = 0;
  for (const o of all) {
    if (/^(rom|sample):/.test(o.wave ?? '') || o.wave === 'noise') { r.dropped.push(o.wave === 'noise' ? 'Noise' : o.wave.replace(/^\w+:/, '')); continue; }
    const semi = Number.isFinite(o.coarse) ? o.coarse : 0, i = SEMIS.reduce((a, s, n) => (Math.abs(s - semi) < Math.abs(SEMIS[a] - semi) ? n : a), 0);
    if (SEMIS[i] !== semi || o.wave !== 'sine') far = true; v[i] = Math.max(v[i], clamp(Math.round(127 * Math.min(1, o.level ?? 1)), 0, 127)); used++;
  }
  if (used) { v.forEach((x, i) => { d[i] = x; }); (far ? r.approximated : r.mapped).push(far ? 'oscillators: as drawbars' : 'drawbars'); } else { d.set([127, 127, 127, 0, 0, 0, 0, 0, 0]); r.approximated.push('the sound: as a plain organ'); }
  const e = c?.effects ?? {}, lev = (x) => clamp(Math.round(127 * Math.min(1, x?.level ?? 0)), 0, 127);
  d[R.reverb] = lev(e.reverb); if (e.reverb?.level) r.approximated.push('reverb: the amount only'); d[R.drive] = lev(e.distortion); d[R.rotary] = e.rotary ? 1 : 0;
  const m = e.modulation; d[R.vibrato] = (d[R.vibrato] & 0x40) | (m ? 0x80 : 0) | VIBRATO[(m && !/chorus/i.test(m.type ?? '') ? 0 : 3) + (m ? clamp(Math.ceil((m.level ?? 1) * 3) - 1, 0, 2) : 1)][0];
  if (m) r.approximated.push(`${m.type ?? 'modulation'}: the nearest vibrato or chorus`);
  for (const k of ['delay', 'multi']) if (e[k]?.level) r.dropped.push(e[k].type ? `${k}: ${e[k].type}` : k);
  if (c?.filter) r.dropped.push('filter'); if (c?.amp?.env && (c.amp.env.attack > 0.05 || c.amp.env.sustain < 0.95)) r.dropped.push('amplifier envelope');
  return { data: d, report: tidy(r) };
}

// ---------------------------------------------------------------- demo mode: the unit's side, as its program does it
function simulate() {
  const make = (i) => { const d = init(); for (let k = 0; k < 9; k++) { d[k] = k < 3 || (k + i) % 3 === 0 ? 127 - 12 * ((k * i) % 5) : 0; d[9 + k] = k === 2 ? 127 : k % 2 ? 0 : 40; } d[R.percussion] = i % 16; d[R.reverb] = 10 * i; d[R.model] = i % 7; return d; };
  const st = { bank: seq(PRESETS, make), sound: init(), unit: {}, mode: true };
  return {
    state: st, dump: () => st.bank.map((d, n) => toMessage(n, d)),
    handle(raw) {
      const b = Array.from(raw), p = fromMessage(b), ch = b[0] & 15; if (p) { if (st.mode) st.bank[p.n] = p.data; return []; }
      if (b[0] === 0xc0) st.sound[R.model] = b[1]; if ((b[0] & 0xf0) !== 0xb0) return [];
      const d = receive(b, st.sound), u = UNIT.find((x) => x.cc === b[1]); if (d) st.sound = d; else if (ch === 0 && u) st.unit[u.key] = b[2];
      const on = b[2] > 63, set = (at, n) => { st.sound[at] = on ? st.sound[at] | (1 << n) : st.sound[at] & ~(1 << n); };
      if (b[1] === 95 && ch < 2) set(R.vibrato, 7 - ch); if (ch) return [];
      if (b[1] === 93) st.sound[R.vibrato] = (st.sound[R.vibrato] & 0xc0) | (VIBRATO.find(([, , v]) => v === b[2])?.[0] ?? 0x12);
      const bitOf = { 73: 3, 71: 2, 70: 1, 72: 0 }[b[1]]; if (bitOf !== undefined) set(R.percussion, bitOf);
      const at = { 9: R.reverb, 91: R.drive, 89: R.click, 90: R.leakage }[b[1]]; if (at) st.sound[at] = b[2];
      return [];
    },
  };
}

// ---------------------------------------------------------------- the editor
const label = (n) => String(n + 1);
const preset = {
  key: 'preset', page: 'Preset', icon: '♪', label: 'Preset', size: SIZE, cols: 3, init, params: P, name: nameOf, receive,
  layout: ['Upper', 'Lower', 'Pedal', 'Vibrato and chorus', 'Percussion', 'Effects', 'Sound', 'Keyboard'].map((group) => ({ group })),
  fetchOnOpen: false, readNeedsButton: 'start the dump on the unit', fetch: fetchAll,
  note: 'You hear the drawbars, vibrato, percussion, effects and organ model at once. The other settings are heard from a stored preset.',
  sendParam: (p, _v, d) => (p.msgs ? p.msgs(d) : []),
  sendAll: { label: 'Send all', title: 'All live settings to the Numa Organ. Nothing is stored', memory: false, build: live },
  toSyx: (d) => [toMessage(0, d)], fromSyx: (msgs) => { for (const m of msgs) { const p = fromMessage(m); if (p) return check(p.data); } return null; },
  generator: { exclude: (p) => /^(splitOn|point|octUp|pedalLower|rotary)$/.test(p.key) },
  slots: {
    label: 'Presets', banks: [[0, 'Presets']], count: PRESETS, slotLabel: (_b, i) => label(i), name: nameOf, scannable: () => false,
    names: (_b, ctx) => { const bank = bankOf(ctx); return bank.size ? seq(PRESETS, (i) => (bank.has(i) ? nameOf(bank.get(i)) : null)) : null; },
    fetch: async (api, _b, i) => { const d = bankOf(api.ctx).get(i); if (!d) throw new Error('Click Get from device and start the dump on the unit first.'); return Uint8Array.from(d); },
    store: (_b, i, ctx, d) => { bankOf(ctx).set(i, Uint8Array.from(d)); return [toMessage(i, d)]; },
    storeQuestion: (_b, i) => `Replace preset ${label(i)} of the Numa Organ? First, ${MODE_STEPS}: without this mode the unit ignores the message.`,
    note: () => `To store or read, ${MODE_STEPS} on the unit. Press them again to leave this mode, then choose the preset on the unit.`,
  },
  toCommon, fromCommon,
};
const unit = {
  key: 'unit', page: 'Unit', icon: '⚙', label: 'Unit settings', size: UNIT.length, cols: 4, init: initUnit, params: UNIT, mainlib: false, autoLoad: false, name: () => '',
  sendParam: (p, v) => [cc(0, p.cc, v)],
  receive: (raw, data) => { if (raw[0] !== 0xb0 || raw[1] !== 7) return null; const d = Uint8Array.from(data); d[1] = raw[2]; return d; },
  note: 'These values are not part of a preset. The tuning lasts until you switch the unit off.',
  sendAll: { label: 'Send all', title: 'All values of this page to the Numa Organ. Nothing is stored', memory: false, build: (d) => UNIT.map((p) => cc(0, p.cc, d[p.offset])) },
};
const own = (raw) => raw?.[0] === 0xf0 && raw[1] === 0 && raw[2] === 0x20 && raw[3] === 0x1a;
const SERVICE = [79, 84, 107, 109]; // the program sends these to its sound processor at the start or in its tune mode; what they do is not known
export default {
  sysex: { manufacturer: [0x00, 0x20, 0x1a] }, deviceId: false, identity: false, sds: false, defaultChannel: 0, minGap: 2,
  gapAfter: (b) => (b[0] === 0xf0 ? 120 : 0), // it writes each preset to its memory
  coverage: 'Edits all settings of a preset: the drawbars of the three manuals, vibrato, percussion, effects, organ model, rotary speaker and split. Stores and reads the 11 presets while the unit is in its transfer mode. Also rotary speed, volume, expression, bass, treble and tuning.',
  unitSetup: [
    { name: 'Connection', value: 'USB', need: 'storing and reading presets.', required: true, more: 'The MIDI IN socket takes the live controls, but no System Exclusive messages.' },
    { name: 'TRANSPOSE - and +', value: 'Both blink', where: 'Hold both buttons for a few seconds', need: 'storing and reading presets.', more: 'Press them again to leave this mode. In this mode, drawbars 1 and 2 of the unit change its tuning.' },
    { name: 'FATAR DYNAMIC TOUCH', value: 'Blinking', where: 'Press the button until it blinks', need: 'the page to follow the drawbars and the volume of the unit.', more: 'With the button lit, the unit sends them too, but its own sound is off.' },
  ],
  simulate, status: (g) => { follow(g); return []; }, panelDump: { text: DUMP_STEPS, quiet: 4000, expect: PRESETS },
  recognise: (raw) => !!fromMessage(raw), isOwn: (raw) => !!fromMessage(raw), isRequest: () => false,
  describe: (raw) => { const p = fromMessage(raw); return p ? `Numa Organ preset ${label(p.n)}: ${nameOf(p.data)}` : null; },
  libraryItems: (msgs) => msgs.map((m) => fromMessage(m)).filter(Boolean).map(({ n, data }) => { const d = check(data); return { key: `p${n}`, label: `Preset ${label(n)}`, name: nameOf(d), object: 'preset', data: d, msgs: [toMessage(n, d)] }; }),
  sendQuestion: (msgs) => { const l = msgs.map((m) => fromMessage(m)).filter(Boolean); return l.length ? `This replaces ${l.length === 1 ? `preset ${label(l[0].n)}` : `${l.length} presets`} of the Numa Organ. First, ${MODE_STEPS}.` : null; },
  neverSend: (raw) => (own(raw) && !fromMessage(raw) ? 'a message that is not a whole preset of the Numa Organ' : (raw?.[0] & 0xf0) === 0xb0 && (raw[0] & 15) < 3 && SERVICE.includes(raw[1]) ? 'a service controller of the Numa Organ' : null),
  objects: [preset, unit],
  midiNotes: [
    'Channel 1: upper manual and common controls. Channel 2: lower manual. Channel 3: pedal. The channels are fixed.',
    'Drawbars: controllers 12 to 20 (pedal: 12 and 13). Vibrato: 95 and 93. Percussion: 73, 71, 70, 72. Reverb 9, drive 91, key click 89, leakage 90.',
    'Preset: F0 00 20 1A 40 01, number 0-10, 37 bytes, their exclusive-or, F7. Only at USB, and only while both TRANSPOSE buttons blink.',
  ],
  _test: { R, P, UNIT, VIBRATO, init, initUnit, check, live, receive, bankOf, follow },
};
