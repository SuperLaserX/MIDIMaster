// Fender Cyber-Twin SE (guitar amplifier, 2005): from its owner's manual, appendices 1 to 5 (fromDocs, docs/devices/fender-cyber-twin-se.md).
//   F0 08 <id - 1> 12 05 <setting> <value> 7B F7   one setting; the knobs are controllers 102 to 118
//   F0 08 <id - 1> 12 <what> F7, <packets>, F0 08 <id - 1> 12 <what> 7B F7   a dump: 01 utilities, 02 one preset, 03 all presets
//   The manual does not say what is in a packet: dumps are kept whole. The amplifier does not tell its settings one by one.
import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy, clamp } from './translate-helpers.js';

const ID = 'fender-cyber-twin-se', UNIT = 'Fender Cyber-Twin SE', range = (n, from = 0) => Array.from({ length: n }, (_, i) => i + from), chan = (ctx) => (ctx?.channel ?? 0) & 15, dev = (ctx) => (ctx?.deviceId ?? 16) & 127;
const opts = (t, x = {}) => ({ options: t.split('|').map((s, i) => [i, s]), control: 'list', ...x });
export const FX = 'None|Mono Delay|Dotted 8/16 Delay|One-E-Da Delay|Ping Pong Delay|Swing Tap Delay|Tape Echo|Stereo Tape Echo|Stereo Flam Delay|Ducking Delay|Backwards Delay|Tremolo|Amp Tremolo|Auto Pan|Phaser|Vibratone|Pedal Wah|Touch Wah|Sine Chorus|Triangle Chorus|Sine Flange|Triangle Flange|Delay+Chorus|Delay+Flange|Delay+Phaser|Auto Swell+Chorus|Ultra-Clean+Chorus|Pitch Shift|Ring Mod+Delay|Auto Pan Delay|Fuzz|Resolver|Pedal Pitcher|Overdrive|Alienator|Pedal Wah+Delay|Touch Wah+Delay|Fuzz+Pedal Wah|Fuzz+Touch Wah|Fuzz+Delay|Octave+Tape Echo|Mid Boost+Tape Echo|Overdrive+Tape Echo'.split('|');
/** Level and the four values of each effect (manual p. 16-18). ~ 30 to 1450 ms, ^ 0.08 to 10 Hz, ? one of two, else 1.0 to 10.0. */
const D = 'Out level|~Delay time|Feedback|', E = 'Out level|~Echo time|Feedback|Wow and flutter|Brightness', T = 'Out level|^Rate|Depth|', LOW = '?Peak (LowQ or HighQ)';
export const VALS = [
  '', `${D}Brightness|In level`, `${D}Brightness|Stereo`, `${D}Brightness|Stereo`, `${D}Brightness|Stereo`, `${D}Brightness|Stereo`, E, E, `${D}Brightness|Stereo`, `${D}Release|Ducking threshold`, 'Out level|~Delay time|Forward feedback|Reverse feedback|Brightness',
  `${T}Offset|Shape`, `${T}Duty cycle|Shape`, `${T}Shape|Phase`, `${T}Feedback|Stereo`, 'Out level|^Rotor speed|Doppler|^Rotor speed 1|^Rotor speed 2', "Out level|Wah|Heel frequency|Toe frequency|?Sweep type (The Baby's Cryin' or The Real McCoy)", `Out level|Sensitivity|Minimum frequency|Maximum frequency|${LOW}`,
  `${T}Average delay|Phase`, `${T}Average delay|Phase`, `${T}Feedback|Phase`, `${T}Feedback|Phase`, 'Out level|~Delay time|Chorus depth|Delay feedback|^Chorus rate', 'Out level|~Delay time|Flange depth|Delay feedback|Flange rate', 'Out level|~Delay time|Phaser depth|Delay feedback|Phaser rate',
  'Out level|Swell attack time|Chorus depth|Swell sensitivity|^Chorus rate', 'Out level|*Chorus rate|Chorus depth|Body|Brilliance', 'Out level|Pitch|Detune|Feedback|Pre-delay', 'Out level|^Modulator frequency|Delay out level|~Delay time|Delay feedback', `${D}Brightness|In level`, 'Out level|Gain|Octave level|Low frequency|High frequency', 'Out level|Depth|Tone|Attack|Release',
  'Out level|Pitch|Pre-delay|Heel limit|Toe limit', 'Out level|Gain|Bass|Middle|Treble', 'Out level|Content|Heel range limit|Toe range limit|Shape', `${D}Wah|Brightness`, `Out level|~Delay time|Wah sensitivity|${LOW}|Delay feedback`, 'Out level|Gain|Wah|Heel frequency|Toe frequency', `Out level|Gain|Wah sensitivity|Octave level|${LOW}`,
  'Out level|Gain|Delay out level|~Delay time|Delay feedback', 'Octave out level|Echo out level|~Echo time|Echo feedback|Wow and flutter', 'Out level|Mid boost frequency|Echo out level|~Echo time|Echo feedback', 'Overdrive level|Gain|Echo out level|~Echo time|Echo feedback',
].map((t) => (t ? t.split('|') : []));
const PEDAL = 'Volume|Gain|Treble|Middle|Bass|Presence|Reverb|FX level|FX value 1|FX value 2|FX value 3|FX value 4|Master volume|Reverb input|Reverb tone|Reverb time|Reverb diffusion';

// ------------------------------------------------------------------ settings: number of the setting, or controller
const SETTINGS = [
  ['stack', 'Tone', 'Tone stack', opts('Tweed|Blackface|British|Modern|Neo British|Dyna-Touch'), 1], ['place', 'Tone', 'Tone stack position', opts('Pre-Distortion|Post-Distortion'), 1], ['drive', 'Drive', 'Drive circuitry', opts('Blackface Tube1|Blackface Tube2|Blackface Tube3|Tweed Tube1|Tweed Tube2|Tweed Tube3|Hot Rod Tube1|Hot Rod Tube2|Hot Rod Tube3|HMB Tube1|HMB Tube2|HMB Tube3|Dyna Touch 1|Dyna Touch 2|Dyna Touch 3|Extreme'), 0],
  ['fx', 'Effect', 'Effect', opts(FX.join('|'), { relayout: true }), 0], ['rtype', 'Reverb', 'Type', opts('Small Room|Large Room|Small Hall|Large Hall|Arena|Small Plate|Large Plate|Blackface Reverb|Gated Reverb|Small Ambience|Fender Reverb', { relayout: true }), 7], ['timbre', 'Tone', 'Timbre', opts('None|Full Body|Razor Edge|Bright & Light|Bass Booster|Drop Scoop|Super Bright|Squawk|Acoustic Scoop'), 0],
  ['phase', 'Output', 'Speaker phase', opts('Standard Polarity|Reverse Polarity|Left Rev Polarity|Right Rev Polarity'), 0], ['comp', 'Dynamics', 'Compressor', opts('Off|Low|Medium|High|Even Higher'), 0], ['ngdep', 'Dynamics', 'Noise gate depth', {}, 64], ['ngthr', 'Dynamics', 'Noise gate threshold', opts('Low|Medium|High'), 0],
  ['pedal', 'Pedal and controller', 'Expression pedal moves', opts(PEDAL), 0], ['ccto', 'Pedal and controller', 'MIDI controller moves', opts(PEDAL, { help: 'Its number is Cont Controller in the UTILITY menu, 11 from the factory' }), 0], ['byp', 'Pedal and controller', 'Bypass footswitch', opts('FX Input|Reverb Input|FX Output|Reverb Output|FX & Reverb Input|FX In & Reverb Out|FX Out & Reverb In|FX & Reverb Out|Vibro Fast/Slow'), 4],
].map(([key, group, label, x, def], id) => ({ key, group, label, x, def, id }));
const SWITCH = { control: 'switch', options: [[0, 'Off'], [127, 'On']] };
const KNOBS = [
  ['gain', 102, 'Drive', 'Gain', 40], ['volume', 103, 'Drive', 'Volume', 64], ['treble', 104, 'Tone', 'Treble', 64], ['middle', 105, 'Tone', 'Middle', 64], ['bass', 106, 'Tone', 'Bass', 64], ['presence', 107, 'Tone', 'Presence', 64], ['reverb', 108, 'Reverb', 'Reverb', 32],
  ['v0', 110, 'Effect', 'Level', 64], ['v1', 111, 'Effect', 'Value 1', 64], ['v2', 112, 'Effect', 'Value 2', 64], ['v3', 113, 'Effect', 'Value 3', 64], ['v4', 114, 'Effect', 'Value 4', 64],
  ['rin', 115, 'Reverb', 'Input level', 64], ['rtone', 116, 'Reverb', 'Tone', 64], ['rtime', 117, 'Reverb', 'Time', 64], ['rdiff', 118, 'Reverb', 'Diffusion', 64],
  ['bypass', 85, 'Output', 'Effect and reverb bypass', 0, SWITCH], ['hum', 86, 'Output', 'Hum reduction', 0, SWITCH], ['master', 109, 'Output', 'Master volume', 0, { help: 'At once as loud as you set it, up to the position of the knob on the amplifier. Send leaves it out' }],
].map(([key, cc, group, label, def, x = {}]) => ({ key, cc, group, label, def, x }));
const ROWS = [...SETTINGS, ...KNOBS], AT = Object.fromEntries(ROWS.map((r, i) => [r.key, i])), SIZE = ROWS.length;
/** The display shows a knob as 1.0 to 10.0. */
const SCALE = { format: (v) => (1 + (9 * v) / 127).toFixed(1), parse: (t) => { const n = Number.parseFloat(t); return Number.isFinite(n) ? clamp(((n - 1) * 127) / 9, 0, 127) : null; } }, RAW = { format: undefined, parse: undefined };
const KINDS = { '~': [RAW, '0 to 127 for 30 to 1450 ms'], '^': [RAW, '0 to 127 for 0.08 to 10 Hz'], '?': [RAW, 'One of two, by a low or a high value'], '*': [RAW, '0 to 127, from slow to fast'] };
const setting = (ctx, id, v) => [0xf0, 8, dev(ctx), 0x12, 5, id, v & 127, 0x7b, 0xf7], messageOf = (r, v, ctx) => (r.cc ? [0xb0 | chan(ctx), r.cc, v] : setting(ctx, r.id, v));
const valueOf = (r, v) => (r.x.options ? (r.x === SWITCH ? (v > 63 ? 127 : 0) : r.x.options.some(([n]) => n === v) ? v : null) : v & 127);
const init = () => Uint8Array.from(ROWS, (r) => r.def), all = (d, ctx, which = ROWS.filter((r) => r.key !== 'master')) => which.map((r) => messageOf(r, d[AT[r.key]], ctx));
function dynamicOf(key) {
  if (/^v\d$/.test(key)) return (d) => { const t = VALS[d[AT.fx]]?.[Number(key[1])]; if (!t) return { hidden: true }; const k = KINDS[t[0]]; return { hidden: false, label: k ? t.slice(1) : t, ...(k ? { ...k[0], help: k[1] } : { ...SCALE, help: '' }) }; };
  if (key === 'rin') return (d) => ({ label: d[AT.rtype] === 10 ? 'Dwell' : 'Input level' });
  if (key === 'rtone') return (d) => ({ label: d[AT.rtype] === 8 ? 'Shape' : 'Tone' });
  return null;
}
const params = ROWS.map((r, i) => ({ key: r.key, label: r.label, group: r.group, offset: i, ...(r.x.options ? {} : { min: 0, max: 127, control: 'knob', ...(r.cc && !/^v\d$/.test(r.key) || r.key === 'ngdep' ? SCALE : {}) }), ...r.x, ...(dynamicOf(r.key) ? { dynamic: dynamicOf(r.key) } : {}), send: (v, ctx) => Object.assign([messageOf(r, v, ctx)], { sendKey: r.key }) }));

// ------------------------------------------------------------------ messages of the amplifier
const WHAT = { 1: 'utility settings', 2: 'one preset', 3: 'all presets' };
/** {id, version, what, part: 'start' | 'packet' | 'end' | 'setting' | 'request'} or null. Version 11 is the first Cyber-Twin, whose presets the SE takes. */
function parse(m) {
  if (m?.[0] !== 0xf0 || m[1] !== 8 || m.at(-1) !== 0xf7 || m.length < 6 || ![0x11, 0x12, 0x21].includes(m[3])) return null; const base = { id: m[2], version: m[3], what: m[4] };
  if (m[4] === 4) return m.length === 12 && m[5] === 0x23 && WHAT[m[9]] ? { ...base, what: m[9], part: 'request' } : null;
  if (m[3] === 0x21) return null; if (m[4] === 5) return m.length === 9 && m[5] < 13 ? { ...base, part: 'setting', n: m[5], v: m[6] } : null;
  return WHAT[m[4]] ? { ...base, part: m.length === 6 ? 'start' : m.length === 7 && m[5] === 0x7b ? 'end' : 'packet' } : null;
}
const take = (raw, d) => { const p = parse(raw), r = p?.part === 'setting' ? SETTINGS[p.n] : (raw[0] & 0xf0) === 0xb0 ? KNOBS.find((x) => x.cc === (raw[1] === 7 ? 109 : raw[1])) : null, v = r ? valueOf(r, p ? p.v : raw[2]) : null; if (v === null) return null; const x = Uint8Array.from(d ?? init()); x[AT[r.key]] = v; return x; };
/** The manual prints 21 as the amplifier's number in the request, and 12 in all other messages: both are tried. */
const request = (ctx, what, version = 0x21) => [0xf0, 8, dev(ctx), version, 4, 0x23, 0, 0, 0, what, 0x7b, 0xf7];
/** The name in a preset packet, as in the first Cyber-Twin: groups of seven bytes after a byte with their high bits. '' when there is none. */
export function nameOf(msgs) { const m = msgs.find((x) => parse(x)?.part === 'packet' && x[4] === 2); if (!m || m.length < 28) return ''; const t = Array.from(m.slice(8, 27)).filter((_x, i) => i % 8).slice(0, 16); return t.length === 16 && t.every((x) => x > 31 && x < 127) ? String.fromCharCode(...t).trim() : ''; }

// ------------------------------------------------------------------ the shared model
const label = (r, v) => r.x.options.find(([n]) => n === v)?.[1] ?? '', at01 = (d, k) => d[AT[k]] / 127, FLAVOUR = { 11: 'Tremolo', 12: 'Tremolo', 13: 'Auto pan', 14: 'Phaser', 15: 'Rotary', 16: 'Wah', 17: 'Wah', 18: 'Chorus', 19: 'Chorus', 20: 'Flanger', 21: 'Flanger', 22: 'Chorus', 23: 'Flanger', 24: 'Phaser', 25: 'Chorus', 26: 'Chorus' };
function toCommon(d) {
  const t = d[AT.fx], v = (re) => { const i = VALS[t].findIndex((x) => re.test(x)); return i < 0 ? null : d[AT.v0 + i] / 127; }, effects = { distortion: { type: label(SETTINGS[2], d[AT.drive]), drive: at01(d, 'gain'), level: 1 } }, level = at01(d, 'v0');
  if (d[AT.comp]) effects.dynamics = { type: 'compressor', level: 1, stages: [{ type: 'compressor' }] }; if (d[AT.reverb]) effects.reverb = { type: label(SETTINGS[4], d[AT.rtype]), level: at01(d, 'reverb'), time: at01(d, 'rtime') };
  const time = v(/^~/); if (time !== null) effects.delay = { type: 'Delay', ms: Math.round(30 + 1420 * time), feedback: v(/feedback/i) ?? 0, level: v(/^(Delay|Echo) out/) ?? level };
  if (FLAVOUR[t]) effects.modulation = { type: FLAVOUR[t], rate: v(/rate|speed$/i) ?? 0.5, depth: v(/depth|doppler/i) ?? 0.5, level }; if (t === 27 || t === 32) effects.pitch = { type: 'Pitch shifter', cents: 100 * Math.round(48 * at01(d, 'v1') - 24), level };
  return { model: 1, kind: 'effect', name: [label(SETTINGS[2], d[AT.drive]), t ? FX[t] : ''].filter(Boolean).join(', '), effects, extra: { family: ID, model: ID, data: Array.from(d), match: hashBytes(d) } };
}
function fromCommon(c) {
  const r = emptyReport(), x = c?.extra; if (x?.family === ID && Array.isArray(x.data) && x.data.length === SIZE) { r.mapped.push('Settings (exact)'); return { data: Uint8Array.from(x.data), report: tidy(r) }; }
  const d = init(), fx = Object.fromEntries(Object.entries(c?.effects ?? {}).filter(([, e]) => e && (e.level ?? 1) > 0)), used = new Set(), to = (k, v) => { if (Number.isFinite(v)) d[AT[k]] = clamp(127 * v, 0, 127); }, find = (k, t, or) => { const n = ROWS[AT[k]].x.options.find(([, s]) => s === t)?.[0]; d[AT[k]] = n ?? or; };
  if (fx.distortion) { used.add('distortion'); find('drive', fx.distortion.type, 7); to('gain', fx.distortion.drive); r.approximated.push('Distortion as drive circuitry and gain'); } if (fx.dynamics && /comp|limit/i.test(JSON.stringify(fx.dynamics))) { used.add('dynamics'); d[AT.comp] = 2; r.approximated.push('Compressor at Medium'); }
  if (fx.reverb) { used.add('reverb'); const t = String(fx.reverb.type ?? ''); find('rtype', t, /gate|non|reverse/i.test(t) ? 8 : /plate/i.test(t) ? 5 : /spring/i.test(t) ? 7 : /room|ambien/i.test(t) ? 0 : 3); to('reverb', fx.reverb.level ?? 0.4); to('rtime', fx.reverb.time ?? (fx.reverb.seconds ?? 3) / 6); r.approximated.push('Reverb'); } else d[AT.reverb] = 0;
  const { delay, modulation: mod, pitch } = fx, m = String(mod?.type ?? ''), kind = /flang/i.test(m) ? 23 : /phas/i.test(m) ? 24 : /chor|uni-?v|ensem/i.test(m) ? 22 : 0, alone = { 22: 19, 23: 21, 24: 14 }[kind] ?? (/trem/i.test(m) ? 11 : /pan/i.test(m) ? 13 : /rot|lesl/i.test(m) ? 15 : /wah/i.test(m) ? 17 : 19);
  const t = delay && mod && kind ? kind : delay ? 1 : mod ? alone : pitch ? 27 : 0; d[AT.fx] = t; const put = (re, v) => { const i = VALS[t].findIndex((s) => re.test(s)); if (i >= 0) to(`v${i}`, v); };
  if (delay && t !== alone) { used.add('delay'); put(/^~/, ((delay.ms ?? 400) - 30) / 1420); put(/feedback/i, delay.feedback); to('v0', delay.level ?? 0.5); r.approximated.push('Delay'); if (delay.ms > 1450) r.approximated.push('Delay time cut to 1450 ms'); }
  if (mod && (t === kind || t === alone)) { used.add('modulation'); put(/rate|speed$/i, mod.rate); put(/depth|doppler/i, mod.depth); if (!delay) to('v0', mod.level ?? 0.5); r.approximated.push(`Modulation as ${FX[t]}`); } if (pitch && t === 27) { used.add('pitch'); to('v1', ((pitch.cents ?? 0) / 100 + 24) / 48); to('v0', pitch.level ?? 0.5); r.approximated.push('Pitch'); }
  for (const k of Object.keys(fx)) if (!used.has(k)) r.dropped.push(`${k[0].toUpperCase()}${k.slice(1)}`); if (!used.size) r.dropped.push('No effect here that this amplifier has'); return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ pages
const BANKS = [[2, "Player's Lounge P00 to P99"], [1, 'Custom Shop C00 to C99'], [3, 'Your Amp Collection A00 to A49']], LETTER = { 1: 'C', 2: 'P', 3: 'A' }, WAIT = 200;
const amp = {
  key: 'amp', page: 'Amplifier', icon: '◆', label: 'Amplifier', size: SIZE, cols: 3, init, name: (d) => toCommon(d).name, needs: ['sysex', 'cc'], autoLoad: false, fetchOnOpen: false, params, toCommon, fromCommon,
  layout: ['Drive', 'Tone', 'Reverb', 'Effect', 'Dynamics', 'Output', 'Pedal and controller'].map((group) => ({ group })), groupInfo: { Effect: { note: 'Time Change (Ramp or Step) of the delay effects is set on the amplifier.' } },
  note: 'Changes are heard at once. The amplifier does not tell its settings: after a preset is selected, this page still shows the old ones. To keep a sound, press SAVE on the amplifier.',
  receive: take, toSyx: (d, ctx) => all(d, ctx).flat(), fromSyx: (msgs) => { let d = null; for (const m of msgs) d = take(m, d) ?? d; return d; },
  sendAll: { label: 'Send to the amplifier', title: 'All settings of this page except Master volume (heard, not stored)', memory: false, build: (d, ctx) => all(d, ctx) },
  actions: [{ label: 'Tap', title: 'As the TAP button: click at least twice in time', run: async (api) => { await api.send([0xb0 | chan(api.ctx), 119, 127]); return false; } }],
  slots: { label: 'Presets', banks: BANKS, count: (b) => (Number(b) === 3 ? 50 : 100), slotLabel: (b, i) => `${LETTER[b]}${String(i).padStart(2, '0')}`, needs: 'pc', recallNeeds: 'pc', recall: (b, i, ctx) => [[0xb0 | chan(ctx), 0, 0], [0xb0 | chan(ctx), 32, Number(b)], [0xc0 | chan(ctx), i]], note: () => 'Selects a preset on the amplifier.' },
};
const HOLD = 1024, split = (d) => { const out = []; let from = 0; const n = (d[0] << 7) + d[1]; for (let i = 0; i < n; i++) if (d[2 + i] === 0xf7) { out.push(Array.from(d.slice(2 + from, 3 + i))); from = i + 1; } return out; };
/** A whole transfer (start, packets, end) as the data of the page, or null. */
function holdOf(msgs) { const own = msgs.filter((m) => { const p = parse(m); return p?.what === 2 && ['start', 'packet', 'end'].includes(p.part); }), a = own.findIndex((m) => parse(m).part === 'start'), b = own.findIndex((m, i) => i > a && parse(m).part === 'end'), flat = a < 0 || b < 0 || b === a + 1 ? [] : own.slice(a, b + 1).flatMap((m) => Array.from(m)); if (!flat.length || flat.length > HOLD - 2) return null; const d = new Uint8Array(HOLD); d.set([flat.length >> 7, flat.length & 127, ...flat]); return d; }
async function readPreset(api) {
  for (const version of [0x21, 0x12]) { const got = []; try { return await api.request(request(api.ctx, 2, version), (raw) => { if (parse(raw)?.what !== 2) return false; got.push(raw); return !!holdOf(got); }, () => holdOf(got)); } catch (e) { if (e?.cancelled) throw e; } }
  throw new Error('No answer from the amplifier. Check the cables and its SysEx Device ID (Connect page), or start MIDI DUMP - ANY PRESET on the amplifier.');
}
const taught = [], preset = {
  key: 'preset', page: 'Preset copy', icon: '▤', label: 'Preset copy', size: HOLD, cols: 1, init: () => new Uint8Array(HOLD), name: (d) => nameOf(split(d)), needs: ['sysex', 'reply'], autoLoad: false, fetchOnOpen: false, notLive: true, mainlib: false, generator: false,
  params: [{ key: 'state', offset: 0, group: 'Preset', label: 'Contents', control: 'text', readOnly: true, min: 0, max: 255, get: (d) => { const m = split(d); return m.length ? `${nameOf(m) || 'A preset without a readable name'}, ${m.flat().length} bytes` : 'Nothing read yet'; }, set: () => {} }], layout: [{ group: 'Preset', wide: true }],
  note: 'Copies the preset that plays as a whole. The manual does not say what is in it, so its settings are not shown here.', fetch: readPreset,
  receive: (raw) => { const p = parse(raw); if (p?.what !== 2 || !['start', 'packet', 'end'].includes(p.part)) return null; if (p.part === 'start') taught.length = 0; taught.push(raw); return holdOf(taught); },
  sendAll: { label: 'Send to the amplifier', title: "The amplifier then asks which Player's Lounge preset to replace", question: () => "The amplifier then asks on its display which preset of the Player's Lounge to replace. Choose it there, or press EXIT. Go on?", build: (d) => split(d) },
  toSyx: (d) => split(d).flat(), fromSyx: holdOf,
};

/** The demo amplifier: takes settings, sends a preset of its own making when asked. */
function simulate() {
  const st = { data: init(), bank: 0, preset: null, taken: [] }, pack = (nn, name) => { const t = [...name.padEnd(16)].map((c) => c.charCodeAt(0)), data = [...t, ...range(23)], body = [8, nn, 0x12, 2, 0, 0, 5]; for (let i = 0; i < data.length; i += 7) body.push(0, ...data.slice(i, i + 7)); return Uint8Array.from([0xf0, ...body, body.reduce((a, x) => a ^ x, 0), 0xf7]); };
  return { state: st, handle(raw) {
    if ((raw[0] & 0xf0) === 0xc0) { st.preset = [st.bank, raw[1]]; return []; } if ((raw[0] & 0xf0) === 0xb0 && raw[1] === 32) { st.bank = raw[2]; return []; } st.data = take(raw, st.data) ?? st.data; const p = parse(raw); if (!p || p.part === 'setting') return [];
    if (p.part !== 'request') { st.taken.push(raw); return []; } const at = (end) => Uint8Array.from([0xf0, 8, raw[2], 0x12, p.what, ...end, 0xf7]); return p.what === 2 ? [at([]), pack(raw[2], 'Demo preset'), at([0x7b])] : [];
  } };
}
const TOLD = { start: 'start of', packet: 'part of', end: 'end of', request: 'request for' };
export default {
  coverage: 'Sets all sound settings that MIDI reaches, selects presets, and copies presets and utility settings as a whole. The amplifier does not tell its settings one by one. Built from the owner\'s manual, not checked on an amplifier.',
  fromDocs: true, identity: false, minGap: 10, sysex: { manufacturer: [8], deviceIdDefault: 16 },
  unitSetup: [
    { name: 'MIDI Receive Ch', value: 'Omni, or the channel on this page', where: 'UTILITY button until it shows, then the data wheel', need: 'the knobs and selecting presets.', required: true },
    { name: 'SysEx Device ID', value: '17', where: 'UTILITY button until it shows, then the data wheel', need: 'the lists on the Amplifier page and presets.', required: true, more: '17 is 16 on this page: one less. Omni works too.' },
    { name: 'MIDI Transmit Ch', value: 'the channel on this page', where: 'UTILITY button until it shows, then the data wheel', need: 'seeing here how the knobs are turned.' },
    { name: 'Memory Protect', value: 'Off', where: 'UTILITY button until it shows, then the data wheel', need: 'SAVE on the amplifier.' },
  ],
  recognise: (raw) => !!parse(raw), isOwn: (raw) => !!parse(raw), isRequest: (raw) => parse(raw)?.part === 'request', describe: (raw) => { const p = parse(raw); return !p ? null : p.part === 'setting' ? `${UNIT} setting: ${SETTINGS[p.n].label}` : `${p.version === 0x11 ? 'Fender Cyber-Twin' : UNIT} ${TOLD[p.part]} a dump: ${WHAT[p.what]}`; },
  sendQuestion: (msgs) => { const w = new Set(msgs.map(parse).filter((p) => p?.part === 'packet').map((p) => p.what)); return w.has(3) ? "This replaces all 100 presets of the Player's Lounge. Go on?" : w.has(1) ? 'This replaces the utility settings of the amplifier. Go on?' : null; },
  gapAfter: (raw) => (['start', 'packet', 'end'].includes(parse(raw)?.part) ? WAIT : 0), simulate, objects: [amp, preset],
  libraryItems: (msgs) => { const out = []; let run = []; for (const m of msgs) { const p = parse(m); if (p?.what !== 2) continue; if (p.part === 'start') run = []; run.push(m); if (p.part === 'end') { const d = holdOf(run); if (d) out.push({ key: String(out.length), label: 'Preset copy', msgs: split(d), name: nameOf(run), object: 'preset', data: d }); run = []; } } return out; },
  panelDump: { text: 'press UTILITY until it shows MIDI DUMP - ALL PRESETS, then TAP', quiet: 5000 }, requests: [{ label: 'The preset that plays', bytes: (ctx) => request(ctx, 2) }, { label: 'Utility settings', bytes: (ctx) => request(ctx, 1) }],
  midiNotes: ['Bank 00 selects presets by the amplifier\'s own MIDI preset map.'],
  _test: { ROWS, AT, SETTINGS, KNOBS, parse, request, split, holdOf, all, setting },
};
