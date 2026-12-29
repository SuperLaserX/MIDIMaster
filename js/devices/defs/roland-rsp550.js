// Roland RSP-550 stereo signal processor (1991): from its owner's manual, MIDI implementation 1.00 and p. 14-46, and its algorithm guide (fromDocs,
// docs/devices/roland-rsp550.md). Address of three bytes: 0 / 0-2 / n: system and program map, 2 / 0 / n: the program that plays, 3 / 0-127 / n and
// 4 / 0-31 / n: programs 1-160. 97 bytes a program; the algorithms are in roland-rsp550-data.js.

import { bossMe, range, clamp, stagesOf, modulationOf, msOf, secondsOf } from './boss-me-multi.js';
import { ALGOS } from './roland-rsp550-data.js';
import { programList } from '../generic/program-list.js';

const SIZE = 97, USERS = 160, PRESETS = ALGOS.length, MODEL = 0x38, ALG = 0x11, SW = 0x12, PAR = 0x13, CTL = 0x46, CHANGE = 0x60, NAME = { at: 0, length: 16 };
const BY = new Map(ALGOS.map((a) => [a.n, a])), algorithm = (d) => BY.get(d[ALG]) ?? ALGOS[0], ONOFF = [[0, 'Off'], [1, 'On']];
const low = (d, s) => (s.wide ? d[PAR + s.par] | (d[PAR + s.par + 1] << 7) : d[PAR + s.par]), put = (d, s, v) => { d[PAR + s.par] = v & 127; if (s.wide) d[PAR + s.par + 1] = v >> 7; };
const top = (s) => (s.view.options ? s.view.options.length - 1 : s.view.max), at = (bit) => (bit < 7 ? [SW + 1, bit] : [SW, bit - 7]);
const isOn = (d, head) => { const x = algorithm(d).switches.find(([h]) => h === head); if (!x) return true; const [b, n] = at(x[1]); return !!((d[b] >> n) & 1); };
const setOn = (d, head, on) => { const x = algorithm(d).switches.find(([h]) => h === head); if (!x) return; const [b, n] = at(x[1]); d[b] = (d[b] & ~(1 << n)) | (on ? 1 << n : 0); };

// ------------------------------------------------------------------ control assign: four of them, six bytes each from 47H
const C = (k) => CTL + 1 + 6 * k, targetOf = (d, k) => { const t = algorithm(d).targets; return t ? t[Math.min(d[C(k) + 1], t.length - 1)] : null; };
const word = (d, i) => (d[i] << 7) | d[i + 1], putWord = (d, i, v) => { d[i] = v >> 7; d[i + 1] = v & 127; };
const MODES = [[0, 'Off, then on'], [1, 'On, then off'], [2, 'On / off in turn']], span = (t) => (t.onOff ? [0, 2] : t.view.options ? [0, t.view.options.length - 1] : [t.view.min, t.view.max]);
const aim = (d, k, v) => { d[C(k) + 1] = v; const t = targetOf(d, k); if (!t) return; const [min, max] = span(t); putWord(d, C(k) + 2, t.onOff ? 2 : min); putWord(d, C(k) + 4, t.onOff ? 0 : max); };
const SOURCES = ['Control button / pedal', 'Pitch bender', 'Aftertouch', 'Note number', 'Velocity', ...range(32).map((i) => `CC ${i}`), ...range(57, 64).map((i) => `CC ${i}`)];

// ------------------------------------------------------------------ start values (our own)
const START = { db: 24, f: 6, c: 24, fi: 50, s: 50, ph: 18, lp: 14, hl: 2, hf: 5, df: 10, ho: 30, at: 10, rl: 30, r: 30, n: 100, b: 50, fb: 25, ms: 10, de: 15, nt: 2, hf1: 40, hf0: 15, bpm: 120 };
function begin(s) {
  if (/^RT/.test(s.kind)) return 20; if (/^T/.test(s.kind)) { const max = s.view.max, l = s.label; return /delay/i.test(l) ? (max === 600 ? 0 : 20) : l === 'Gate time' ? 200 : Math.min(max, 400 + 60 * (Number(/\d$/.exec(s.head)?.[0] ?? 1) - 1)); }
  if (s.kind !== 'p') return START[s.kind] ?? 0; const l = s.label;
  return /^(Direct|Total) level$/.test(l) ? 100 : /[Tt]remolo|Cross|Leftover|Accent/.test(l) ? 0 : 50;
}
function start(d, n) {
  const a = BY.get(n) ?? ALGOS[0]; d.fill(0, ALG); d[ALG] = a.n; d[SW + 1] = a.fixed; for (const s of a.settings) put(d, s, begin(s));
  for (const [h] of a.switches) setOn(d, h, !/^(Gate|Edge|Tap [3-8]|Pitch [2-4]|(Low|High) 2|Overdrive|Phaser|Panning|Vibrato|Flanger|Pitch)/.test(h) || h === 'Pitch 1'); if (a.targets) for (const k of range(4)) aim(d, k, 0); return d;
}
const init = (n = 24) => start(new Uint8Array(SIZE).fill(32, 0, 16), n);

// ------------------------------------------------------------------ settings of the page
const params = [{ key: 'algorithm', label: 'Algorithm', group: 'Algorithm', offset: ALG, bytes: CTL + 25 - ALG, options: ALGOS.map((a) => [a.n, a.name]), control: 'list', relayout: true, generator: false, set: (d, v) => { if (d[ALG] !== v) start(d, v); }, help: 'Another algorithm starts with its own settings' },
  { key: 'bypass', label: 'Bypass', group: 'Algorithm', offset: SW, shift: 6, bits: 1, options: ONOFF, control: 'switch', generator: false }];
for (const a of ALGOS) {
  const dynamic = (d) => (d[ALG] === a.n ? {} : { hidden: true });
  for (const [h, b] of a.switches) { const [offset, shift] = at(b); params.push({ key: `a${a.n}_on${b}`, label: 'Effect', group: h, offset, shift, bits: 1, options: ONOFF, control: 'switch', algo: a.n, dynamic }); }
  for (const s of a.settings) params.push({ key: `a${a.n}_${s.par}`, label: s.label, group: s.head, offset: PAR + s.par, ...s.view, ...(s.wide ? { size: 2, bytes: 2, get: (d) => low(d, s), set: (d, v) => put(d, s, v) } : {}), algo: a.n, dynamic });
}
for (const k of range(4)) {
  const group = `Control ${k + 1}`, own = (f) => (d) => (algorithm(d).targets ? f(d) : { hidden: true }), all = { group, generator: false };
  params.push({ ...all, key: `c${k}on`, label: 'Control', offset: CTL, shift: k, bits: 1, options: ONOFF, control: 'switch', dynamic: own(() => ({})) },
    { ...all, key: `c${k}src`, label: 'Controller', offset: C(k), options: SOURCES.map((t, i) => [i, t]), control: 'list', dynamic: own(() => ({})) },
    { ...all, key: `c${k}to`, label: 'Moves', offset: C(k) + 1, bytes: 5, options: range(26).map((i) => [i, `Setting ${i + 1}`]), control: 'list', relayout: true, set: (d, v) => { if (algorithm(d).targets && v < algorithm(d).targets.length) aim(d, k, v); }, dynamic: own((d) => ({ options: algorithm(d).targets.map((t, i) => [i, t.label]) })) },
    ...[['min', 'Minimum', 2], ['max', 'Maximum', 4]].map(([key, label, o]) => ({ ...all, key: `c${k}${key}`, label, offset: C(k) + o, size: 2, bytes: 2, min: 0, max: 4800, control: 'number', get: (d) => word(d, C(k) + o), set: (d, v) => putWord(d, C(k) + o, v),
      dynamic: own((d) => { const t = targetOf(d, k); return t.onOff ? (o === 2 ? { label: 'Switch', options: MODES, control: 'list', min: 0, max: 2 } : { hidden: true }) : { options: undefined, format: undefined, parse: undefined, ...t.view, ...(t.view.options ? {} : { control: 'number' }), help: 'A minimum above the maximum turns the direction round' }; }) })));
}
params.push({ key: 'tempo', label: 'Tempo from', group: 'Tempo control', offset: CTL, options: [[0, 'The setting'], [1, 'Control button / pedal'], [2, 'MIDI clock']], control: 'list', dynamic: (d) => (algorithm(d).targets ? { hidden: true } : {}) });
const HEADS = [...new Set(ALGOS.flatMap((a) => a.heads))];

// ------------------------------------------------------------------ the shared model
const tag = (d) => algorithm(d).name, has = (d, h) => algorithm(d).heads.includes(h) && isOn(d, h), find = (d, h, l) => algorithm(d).settings.find((s) => s.head === h && s.label === l);
const val = (d, h, l) => { const s = find(d, h, l); return s && low(d, s); }, HZ = [250, 315, 400, 500, 630, 800, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300];
// the manual gives only the ends of the reverb time: our estimate, even steps on a logarithmic scale
const reverbS = (v) => 0.1 * 4800 ** ((Math.max(1, v) - 1) / 246), reverbV = (s) => 1 + (246 * Math.log(clamp(s * 1000, 100, 480000) / 100)) / Math.log(4800);
const MOVES = [['Chorus', 'Chorus'], ['Low band', 'Chorus'], ['Phaser', 'Phaser'], ['Flanger', 'Flanger'], ['Vibrato', 'Vibrato'], ['Panning', 'Auto pan'], ['Modulation', 'Chorus']];
function toEffects(d) {
  const e = {}, pct = (h, l, o = 1) => { const v = val(d, h, l); return v === undefined ? o : Math.min(1, v / 100); }, first = (...h) => h.find((x) => has(d, x));
  if (has(d, 'Overdrive')) e.distortion = { type: 'Overdrive', drive: pct('Overdrive', 'Drive'), level: 1 };
  if (has(d, 'Equalizer')) { const g = (l) => (val(d, 'Equalizer', l) - 24) / 2; e.eq = { type: 'EQ', level: 1, bands: [{ name: 'Low', kind: 'lowshelf', hz: 100, gain: g('Low level') }, { name: 'Mid', kind: 'peak', hz: HZ[val(d, 'Equalizer', 'Mid frequency')] ?? 1000, q: 1, gain: g('Mid level') }, { name: 'High', kind: 'highshelf', hz: 10000, gain: g('High level') }] }; }
  const m = MOVES.find(([h]) => has(d, h)); if (m) e.modulation = { type: m[1], rate: pct(m[0], 'Rate', 0.3), depth: pct(m[0], 'Depth'), level: pct(m[0], 'Level') };
  else if (has(d, 'Space chorus') || has(d, 'Ensemble')) e.modulation = { type: 'Chorus', rate: 0.3, depth: 0.5, level: 1 }; else if (has(d, 'Rotary')) e.modulation = { type: 'Rotary', rate: pct('Rotary', val(d, 'Rotary', 'Speed') ? 'Horn speed fast' : 'Horn speed slow'), depth: 1, level: 1 };
  const ps = first('Pitch 1', 'Low 1', 'Pitch shifter'); if (ps) { const x = ps === 'Pitch shifter' ? ' 1' : '', cents = 100 * (val(d, ps, `Chromatic${x}`) - 24) + val(d, ps, `Fine${x}`) - 50; e.pitch = { type: 'Pitch shifter', cents, semitones: cents / 100, level: pct(ps, `Level${x}`) }; }
  const t = first('Delay', 'Tap 1'); if (t) { const bpm = val(d, t, 'Tempo'); e.delay = { type: 'Delay', ms: bpm ? Math.round((60000 / bpm) * [0.25, 1 / 3, 0.5, 0.75, 2 / 3, 1][val(d, t, 'Interval')]) : val(d, t, 'Time'), feedback: pct(t, 'Feedback', has(d, 'Feedback') ? pct('Feedback', 'Level') : 0), level: pct(t, 'Level') }; }
  const r = first('Reverb', 'Reverb 1', 'Gate reverb', 'Ambience'); if (r) { const s = val(d, r, 'Time') === undefined ? (val(d, r, 'Gate time') ?? 400) / 1000 : reverbS(val(d, r, 'Time')); e.reverb = { type: /Hall|Room|Plate|Gate|Ambience/.test(tag(d)) ? tag(d) : 'Reverb', seconds: Number(s.toFixed(2)), preDelayMs: val(d, r, 'Pre delay'), level: pct(r, 'Level') }; }
  return e;
}
function fromEffects(fx, d, used) {
  const live = (e) => (e && (e.level ?? 1) > 0 ? e : null), mod = modulationOf(fx), pitch = live(fx.pitch), delay = live(fx.delay), reverb = live(fx.reverb), od = live(fx.distortion), bands = (fx.eq?.bands ?? []).filter((b) => b?.gain), kind = String(mod?.[1].type ?? ''), room = String(reverb?.type ?? '');
  const n = !delay && !reverb && !pitch && (od || /rot/i.test(kind)) ? 39 : reverb && !delay && !mod && !pitch ? (/plate/i.test(room) ? 30 : /ambien/i.test(room) ? 15 : /gate/i.test(room) ? 16 : /room|chamber/i.test(room) ? 28 : 25)
    : pitch ? 8 : /flang/i.test(kind) ? 6 : /phas/i.test(kind) ? 9 : 7, name = d.slice(0, 16);
  start(d, n); d.set(name); const a = algorithm(d); for (const [h] of a.switches) setOn(d, h, false);
  const set = (h, l, v) => { const s = find(d, h, l); if (s && Number.isFinite(v)) put(d, s, clamp(v, s.view.min ?? 0, top(s))); }, use = (h, k, t) => { setOn(d, h, true); used(k, t); }, per = (v, o) => 100 * (v ?? o);
  if (od && n === 39) { use('Overdrive', 'distortion', 'Distortion as Overdrive'); set('Overdrive', 'Drive', per(od.drive, 0.5)); }
  if (bands.length && find(d, 'Equalizer', 'Low level')) { use('Equalizer', 'eq', 'EQ as Equalizer'); for (const b of bands) { const l = /low/.test(b.kind ?? '') ? 'Low' : /high/.test(b.kind ?? '') ? 'High' : 'Mid'; set('Equalizer', `${l} level`, 24 + 2 * b.gain); if (l === 'Mid' && b.hz > 0) set('Equalizer', 'Mid frequency', HZ.reduce((x, f, i) => (Math.abs(Math.log(f / b.hz)) < Math.abs(Math.log(HZ[x] / b.hz)) ? i : x), 0)); } }
  if (mod && n === 39 && /rot/i.test(kind)) { used(mod[0], 'Modulation as Rotary'); for (const l of ['fast', 'slow']) set('Rotary', `Horn speed ${l}`, per(mod[1].rate, 0.3)); }
  else if (mod && n !== 39) { const h = n === 6 ? 'Flanger' : n === 9 ? 'Phaser' : 'Chorus'; if (find(d, h, 'Rate')) { use(h, mod[0], `Modulation as ${h}`); set(h, 'Rate', per(mod[1].rate, 0.3)); set(h, 'Depth', per(mod[1].depth, 0.5)); set(h, 'Level', per(mod[1].level, 0.5)); } }
  if (pitch) { const c = clamp(pitch.cents ?? 100 * (pitch.semitones ?? 0), -2400, 2400), s = Math.round(c / 100); use('Pitch shifter', 'pitch', 'Pitch as Pitch shifter'); set('Pitch shifter', 'Chromatic 1', s + 24); set('Pitch shifter', 'Fine 1', 50 + c - 100 * s); set('Pitch shifter', 'Level 1', per(pitch.level, 0.5)); set('Pitch shifter', 'Level 2', 0); }
  if (delay) { use('Delay', 'delay', 'Delay as Delay'); set('Delay', 'Time', msOf(delay)); set('Delay', 'Feedback', per(delay.feedback, 0.3)); set('Delay', 'Level', per(delay.level, 0.5)); }
  if (reverb) { const h = a.heads.find((x) => /^(Reverb|Gate reverb|Ambience)$/.test(x)), s = secondsOf(reverb); use(h, 'reverb', `Reverb as ${n > 9 ? a.name : 'Reverb'}`); set(h, 'Time', reverbV(s)); set(h, 'Gate time', 1000 * s); set(h, 'Pre delay', reverb.preDelayMs); set(h, 'Level', per(reverb.level, 0.5)); }
}
const demo = (i) => { const d = init(ALGOS[(i * 7) % PRESETS].n); [...`Demo ${i + 1}`].forEach((c, k) => { d[k] = c.charCodeAt(0); }); const s = algorithm(d).settings[0]; put(d, s, clamp(begin(s) + (i % 5), s.view.min ?? 0, top(s))); return d; };

const LOAD = 'Memory Protect OFF, then the Bulk Load page', WHERE = 'SYSTEM button, PAGE buttons';
const base = bossMe({
  id: 'roland-rsp550', unit: 'Roland RSP-550', model: MODEL, size: SIZE, width: 3, params, init: () => init(), tag, toEffects, fromEffects, demo, name: NAME, programs: 128,
  after: (ctx) => [build(ctx, 0x12, [2, 0, CHANGE, 0])],
  banks: [[0, 'Programs 1-80', 0, 80], [1, 'Programs 81-160', 80, 80]], slotLabel: (s) => String(s + 1), temp: [2, 0, 0], base: (s) => (s < 128 ? [3, s, 0] : [4, s - 128, 0]),
  locate: ([a, p, n]) => (n >= SIZE ? null : a === 2 && !p ? { slot: -1, at: n } : a === 3 && p < 128 ? { slot: p, at: n } : a === 4 && p < 32 ? { slot: 128 + p, at: n } : null),
  layout: ['Algorithm', ...HEADS, 'Direct', 'Output', 'Tempo control', ...range(4).map((k) => `Control ${k + 1}`)].map((group) => ({ group })),
  groupInfo: { Algorithm: { note: 'An algorithm has its own effects and settings.' }, 'Control 1': { note: 'A pedal or a MIDI message moves one setting.' } },
  note: 'The program that plays: changes are heard at once.', storeNote: `Storing needs ${LOAD}. The presets 161-199 can not be read.`,
  coverage: 'Edits all 39 algorithms with their control assign, the program map and the system settings, and stores the 160 programs. Built from the owner\'s manual, not checked on a unit.',
  unitSetup: [
    { name: 'MIDI channel', value: 'the channel on this page', where: WHERE, need: 'reading, changes and storing.', required: true },
    { name: 'Bulk Load page', value: 'on the display', where: WHERE, need: 'storing programs and the system.', when: 'before you store', more: 'Set Memory Protect to OFF first. EXIT or SYSTEM leaves the page.' },
  ],
});
function build(ctx, cmd, body) { return [0xf0, 0x41, (ctx?.channel ?? 0) & 15, MODEL, cmd, ...body, (128 - (body.reduce((s, x) => s + x, 0) & 127)) & 127, 0xf7]; }

// ------------------------------------------------------------------ system: flags, foot switch range, program map. Data here: the three blocks one after the other
const BLOCKS = [[0, 5], [1, 128], [2, 128]], AT = [0, 5, 133], SYS = 261;
const ours = (m) => base.isOwn(m) && m[5] === 0 && m[6] < 3 && m[7] < BLOCKS[m[6]][1], answer = (b) => (m) => ours(m) && m[4] === 0x12 && m[6] === b && m[7] === 0 && m.length === 10 + BLOCKS[b][1];
const askSystem = (ctx) => BLOCKS.map(([b, n]) => build(ctx, 0x11, [0, b, 0, 0, n >> 7, n & 127])), sendSystem = (d, ctx) => BLOCKS.map(([b, n]) => build(ctx, 0x12, [0, b, 0, ...Array.from(d.slice(AT[b], AT[b] + n), (x) => x & 127)]));
const systemOf = (msgs) => { const d = new Uint8Array(SYS), got = new Set(); for (const m of msgs) for (const b of range(3)) if (answer(b)(m)) { d.set(m.slice(8, -2), AT[b]); got.add(b); } return got.size === 3 ? d : null; };
async function readSystem(api) { const msgs = []; for (const [b, ask] of askSystem(api.ctx).entries()) msgs.push(await api.request(ask, answer(b), (m) => Array.from(m))); return systemOf(msgs); }
const PROGRAMS = { ...programList({ object: 'patch', count: USERS + PRESETS, label: (v) => (v < USERS ? String(v + 1) : `${v + 1} ${ALGOS[v - USERS].name}`), slot: (v) => (v < 80 ? [0, v] : v < USERS ? [1, v - 80] : null) }), control: 'list' };
const pair = (i) => ({ offset: i, size: 2, get: (d) => word(d, i), set: (d, v) => putWord(d, i, v), ...PROGRAMS });
const SYSTEM = [
  { key: 'meter', label: 'Meter shows', group: 'Settings', offset: 0, shift: 6, bits: 1, options: [[0, 'Input'], [1, 'Output']] }, { key: 'pc', label: 'Program changes', group: 'Settings', offset: 0, shift: 5, bits: 1, options: ONOFF, control: 'switch' },
  { key: 'bypass', label: 'Bypass is', group: 'Settings', offset: 0, bits: 2, shift: 0, options: [[0, 'Circuit bypass'], [1, 'DSP through'], [3, 'Output mute']], control: 'list' },
  { key: 'last', label: 'Pedal: last program', group: 'Settings', ...pair(1) }, { key: 'first', label: 'Pedal: first program', group: 'Settings', ...pair(3) },
  ...range(128).map((i) => ({ key: `map${i}`, label: `Program ${i + 1}`, group: `Program changes ${32 * (i >> 5) + 1}-${32 * (i >> 5) + 32}`, section: 'map', ...pair(5 + 2 * i) })),
].map((p) => ({ section: 'set', ...p }));
const initSystem = () => { const d = new Uint8Array(SYS); d[0] = 0x20; putWord(d, 1, 159); range(128).forEach((i) => putWord(d, 5 + 2 * i, i)); return d; }, same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const system = {
  key: 'system', mainlib: false, page: 'System', icon: '⚙', label: 'System', size: SYS, cols: 4, notLive: true, namesFrom: ['patch'], init: initSystem, params: SYSTEM, sections: [{ key: 'set', label: 'Settings' }, { key: 'map', label: 'Program map' }], fetch: readSystem,
  note: `Changes stay here until you send them. Sending needs ${LOAD} on the RSP-550.`,
  actions: [{ label: 'Send to RSP-550', title: 'Replaces the program map and the system settings, and reads them back', run: async (api) => {
    if (!(await api.confirm('Send to RSP-550', 'Replace the program map and the system settings of the RSP-550?', 'Send', true))) return;
    const d = Uint8Array.from(api.data); await readSystem(api); for (const m of sendSystem(d, api.ctx)) await api.send(m); // nothing is written to a unit that does not answer
    await new Promise((r) => { setTimeout(r, api.g?.demo ? 5 : 300); }); if (!same(await readSystem(api), d)) throw new Error(`The RSP-550 did not take the settings. It needs ${LOAD}.`); api.toast?.('The RSP-550 has taken the settings', 'good');
  } }],
  toSyx: (d, ctx) => sendSystem(d, ctx).flat(), fromSyx: systemOf,
};

function simulate() {
  const sim = base.simulate(); sim.state.system = initSystem(); const patch = sim.handle, st = sim.state;
  return { state: st, handle(raw) {
    if ((raw[0] & 0xf0) === 0xc0) { const v = word(st.system, 5 + 2 * raw[1]); st.edit = v < USERS ? Uint8Array.from(st.mem[v]) : init(ALGOS[v - USERS].n); return []; }
    if (!ours(raw)) return patch(raw); const b = raw[6]; if (raw[4] === 0x11) return [Uint8Array.from(sendSystem(st.system, { channel: raw[2] })[b])];
    if (st.load) st.system.set(raw.slice(8, -2).slice(0, BLOCKS[b][1] - raw[7]), AT[b] + raw[7]); return [];
  } };
}
const TITLES = ['System settings', 'Program map 1-64', 'Program map 65-128'];
export default {
  ...base, simulate, objects: [...base.objects, system],
  recognise: (raw) => base.recognise(raw) || (ours(raw) && (raw[4] === 0x11 || answer(raw[6])(raw))),
  describe: (raw) => (ours(raw) ? `Roland RSP-550 ${raw[4] === 0x11 ? 'request: ' : ''}${TITLES[raw[6]][0].toLowerCase()}${TITLES[raw[6]].slice(1)}` : base.describe(raw)),
  skipOnSend: (raw) => (ours(raw) ? null : base.skipOnSend(raw)), gapAfter: (raw) => (ours(raw) && raw[4] === 0x12 ? 150 : base.gapAfter(raw)),
  libraryItems: (msgs) => { const list = msgs.filter((m) => ours(m) && m[4] === 0x12), data = systemOf(list); return [...base.libraryItems(msgs), ...(list.length ? [{ key: 'system', label: 'System', msgs: list, name: '', object: 'system', ...(data ? { data } : {}) }] : [])]; },
  fullDump: [...base.fullDump, ...range(3).map((b) => ({ label: TITLES[b], entry: 'System', group: 'System', bytes: (ctx) => askSystem(ctx)[b], accept: (raw) => answer(b)(raw), seconds: 0.2, timeout: 2500 }))],
  _test: { ...base._test, askSystem, sendSystem, SYSTEM, algorithm, isOn },
};
