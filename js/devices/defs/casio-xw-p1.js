// Casio XW-P1, OS 1.11: performances, the five kinds of tone, effects, step sequences, chains, arpeggios, phrases and settings.
// Messages: casio-xw-p1-codec.js; parameters: -params.js, -seq.js; docs/devices/casio-xw-p1.md.

import * as X from './casio-xw-p1-codec.js';
import * as D from './casio-xw-p1-data.js';
import * as P from './casio-xw-p1-params.js';
import * as Q from './casio-xw-p1-seq.js';
import { simulate } from './casio-xw-p1-sim.js';
import { toneTranslator, performanceToCommon, performanceFromCommon } from './casio-xw-p1-translate.js';

const { CAT, CMD, MEM } = X;
const USER = 0, PRESET = 100; // slot banks: user places from 0, presets from 100
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const two = (v) => String(v).padStart(2, '0');
const place = (v) => `${Math.floor(v / 10)}-${v % 10}`;
const list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

// ---------------------------------------------------------------- reading
/** Reads go one after the other: the unit has one session at a time. */
let line = Promise.resolve();
const inTurn = (f) => { const r = line.then(f, f); line = r.catch(() => {}); return r; };
const EXPECT = { [CAT.phrase]: null };
async function readSet(api, cat, mem, number) {
  const { client } = api.g;
  client.send(X.endSession()); client.send(X.session(X.SESSION.sendHandshake));
  const r = await client.request(X.request(cat, mem, number), {
    collect: (_m, raw) => { const m = X.parse(raw); return !!m && (((m.cmd === CMD.bulk || m.cmd === CMD.setEnd) && m.cat === cat && m.mem === mem && m.number === number) || (m.cmd === CMD.error && m.code > 0) || m.cmd === CMD.reject); },
    complete: (l) => X.parse(l.at(-1).raw).cmd !== CMD.bulk,
    timeout: 3000, quiet: 2000,
  });
  const s = X.sets(r.messages.map((m) => m.raw)).find((x) => x.complete);
  if (!s) throw new Error('This place holds nothing the unit sends.');
  if (!s.good || (EXPECT[cat] === undefined && s.data.length !== X.SIZE[cat]) || (cat === CAT.phrase && !Q.isPhrase(s.data))) throw new Error('The data arrived damaged. Read it again.');
  return s.data;
}
const read = (api, ...at) => inTurn(() => readSet(api, ...at));
const TEXT = { [CAT.performance]: 0x96, [CAT.tone]: 0x07, [CAT.dsp]: 0 };
/** The name alone, by the message for one parameter. */
async function readName(api, cat, mem, number) {
  const r = await api.g.client.request(X.askParam({ cat, mem, number, param: TEXT[cat] }, 16), { match: (_m, raw) => { const p = X.readParamMessage(raw); return !!p && p.cmd === CMD.set && p.cat === cat && p.mem === mem && p.number === number && p.param === TEXT[cat]; }, timeout: 2000 });
  return String.fromCharCode(...X.readParamMessage(r.raw ?? r).values(7)).replace(/\0/g, ' ').trim();
}
const scanNames = (cat, first, count) => async (api, _b, onName) => { for (let i = 0; i < count; i++) onName(i, await inTurn(() => readName(api, cat, MEM.user, first + i))); };

// ---------------------------------------------------------------- writing
/** The messages for a changed parameter: its places, each with the number stored there now. */
const single = (p, d) => p.fields.map((f) => X.setParam(f.at, P.stored(d, f), f.bits));
const nameMessage = (cat, field, at) => (d) => X.setParam({ cat, param: TEXT[cat] }, Array.from(d.slice(at, at + field.length)), 7);
const selectTone = (n) => X.setParam({ cat: CAT.performance, param: 0x69 }, n, 14);
const selectPerformance = (n) => X.setParam({ cat: CAT.setup, param: 0 }, n, 8);

// ---------------------------------------------------------------- starting data
const text = (d, field, t) => field.set(d, t);
function initTone(k) {
  const d = new Uint8Array(P.WRAP + X.SIZE[k.cat]), set = (label, v, group) => { for (const p of P.TONES[k.key].params) if (p.label === label && (!group || group.test(p.group))) (p.set ? p.set(d, v) : P.put(d, p.fields[0], v + (p.bias || 0))); };
  P.put(d, P.WRAPPER.type, k.type); P.put(d, P.WRAPPER.content, k.contents); d[4] |= 1; d[59] = 64; d[38] = 40;
  text(d, P.TONE_NAME, 'Init'); text(d, P.EFFECT_NAME, k.type === 5 ? 'Bypass' : 'Delay');
  for (const p of P.TONES[k.key].params) if (p.bias) P.put(d, p.fields[0], p.bias); // 0 on the display
  set('Volume', 127, /^Tone$/); set('Reverb send', 40, /^Tone$/); set('Type', k.type === 5 ? 128 : 10, /^Effect$/);
  const c = d.subarray(P.WRAP);
  if (k.key === 'solo') {
    P.BLOCKS.forEach((_n, b) => { const o = 62 * b, w = P.TONES.solo.params.find((p) => p.label === 'Wave' && p.section === `b${b}`); if (w) w.set(d, [7, 7, 326, 326, 0, 312][b]); if (b < 2 || b > 3) c[o] |= 2; c[o + 25] = 60; });
    set('On', 1, /Synth 1/); set('Detune', 0); set('Key follow base', 60); set('Cutoff', 15, /: Filter$/); set('Cutoff', 127, /^Total/); set('Attack level', 127, /(Filter|Amp) envelope|Total filter envelope/); set('Sustain level', 127, /(Filter|Amp) envelope|Total filter envelope/); set('Volume', 127, /Amp$/); set('Original key', 60);
    set('Depth', 127, /^LFO/); set('Rate', 64, /^LFO/); set('Mic / Inst level', 100); set('Trigger threshold', 30);
  } else if (k.key === 'hex') {
    for (let b = 0; b < 6; b++) { const g = new RegExp(`^Layer ${b + 1}`); set('PCM wave', 326, g); set('Reverb send', 127, g); set('Highest key', 127, g); set('Highest velocity', 127, g); }
    set('On', 1, /Layer 1/); set('Rate', 64, /LFO/);
  } else if (k.key === 'organ') { set("8'", 8); set('Decay', 60, /Perc/); set('Vibrato rate', 60); } else if (k.key === 'pcm') {
    // eight waves by key and velocity, which no page shows: one over the whole range here; then neutral settings
    for (let w = 0; w < 8; w++) c.set([w ? 0 : 132, 0, 0, 127, 0, 127], 6 * w);
    c.set([64, 0, 32, 128, 74, 74, 64, 0, 32, 128, 64, 64, 0, 64, 64, 64, 0, 64, 64, 64, 64, 127, 127, 0, 0, 0x5e, 2, 3], 48);
  } else for (let n = 0; n < 128; n++) { for (let s = 0; s < 4; s++) c[22 * n + 4 * s + 2] = 127; c[22 * n + 18] = 128; c[22 * n + 19] = 64; c[22 * n + 20] = 127; c[22 * n + 21] = 96; }
  return d;
}
/** Bytes no page shows, as an empty performance of the unit has them. */
const UNSHOWN = [[1, 2], [2, 64], [3, 127], [4, 64], ...range(16, (i) => [12 * i + 12, 127]), [198, 253], [199, 1], [200, 64], [203, 20], [204, 64], [206, 201], [207, 64], [208, 32], [209, 127], [214, 6], [218, 3], [250, 64], [255, 64], [260, 64], [265, 64], [286, 72]];
function initPerformance() {
  const d = new Uint8Array(X.SIZE[CAT.performance]);
  for (const [i, v] of UNSHOWN) d[i] = v;
  for (const p of P.PERFORMANCE) {
    const v = { 'Part on': 1, Volume: 100, 'Fine tune': 0, 'Bend range': 2, 'Reverb send': 40, 'MIDI Out': 1, 'USB Out': 1, 'Own sound': 1, 'Highest key': 127, 'Bend range up': 2, 'Bend range down': 2, Tempo: 120, 'Velocity with touch off': 100, Touch: 1, Level: 64, Time: 64, Rate: 64, Type: 0, Sends: 0 }[p.label] ?? 0;
    const part = p.at.blocks[0] ?? 0, x = p.label === 'Tone' ? [200, 280, 440, 380, 200, 280, 380, 540, 540, 540, 540, 540, 425, 461, 463, 459][part] : p.label === 'Receive channel' ? part + 1 : p.label === 'Send channel' ? part : p.label === 'Zone on' ? (part ? 0 : 1) : p.group === 'Controllers of this zone' ? 1 : /^Knob/.test(p.group) && p.label === 'Sends' ? [74, 71, 73, 72][part] : v;
    if (p.set) p.set(d, x); else P.put(d, p.fields[0], x + (p.bias || 0));
  }
  return text(d, P.PERFORMANCE_NAME, 'Init');
}
function initDsp() { const d = new Uint8Array(X.SIZE[CAT.dsp]).fill(64, 20, 28); d[16] = 40; P.DSP[0].set(d, 10); return text(d, P.DSP_NAME, 'Init'); }
function initSetup() { const d = new Uint8Array(X.SIZE[CAT.setup]); for (const p of P.SETUP) P.put(d, p.fields[0], ({ Tuning: 512, Contrast: 9, 'Device ID': 127, 'Local control': 1, 'MIDI In': 1, 'USB In': 1, 'Auto power off': 1 }[p.label] ?? 0) + (p.bias || 0)); return d; }
const INIT = { ...Object.fromEntries(P.KINDS.map((k) => [k.key, () => initTone(k)])), performance: initPerformance, dsp: initDsp, setup: initSetup };

// ---------------------------------------------------------------- tones
/** A tone's own effect, laid out as an effect of its own. The unit fills it from the running effect when a session ends. */
const EFFECT_AT = 22;
/** The message lists of a tone: to the edit memory, or to a user place (n: its number). */
const editTone = (k, d) => [selectTone(k.preset[0][0]), ...X.writeSet(CAT.tone, MEM.edit, 0, d.slice(0, P.WRAP)), ...X.writeSet(CAT.dsp, MEM.edit, 0, d.slice(EFFECT_AT, P.WRAP)), ...X.writeSet(k.cat, MEM.edit, 0, d.slice(P.WRAP))];
// The unit checks the waves of a stored Hex Layer against the list of the kind of tone it has on: with another kind it
// changes them, so a Hex Layer tone is chosen first.
function storeTone(k, n, d) {
  const w = d.slice(0, P.WRAP), c = P.contentOf(n);
  P.put(w, P.WRAPPER.type, k.type); P.put(w, P.WRAPPER.content, c);
  return [...(k.key === 'hex' ? [selectTone(k.preset[0][0])] : []), ...X.writeSet(k.cat, MEM.user, c - k.contents, d.slice(P.WRAP)), ...X.writeSet(CAT.tone, MEM.user, n, w)];
}
const joinTone = (w, c) => { const d = new Uint8Array(w.length + c.length); d.set(w); d.set(c, w.length); return d; };
async function fetchTone(api, k, mem, n) {
  return inTurn(async () => {
    const w = await readSet(api, CAT.tone, mem, n), type = P.stored(w, P.WRAPPER.type);
    if (type !== k.type) throw new Error(`${mem === MEM.edit ? 'The unit has another kind of tone on' : 'This place holds another kind of tone'}: ${P.KINDS.find((x) => x.type === type)?.label ?? 'unknown'}.`);
    if (mem === MEM.edit) return joinTone(w, await readSet(api, k.cat, MEM.edit, 0));
    const c = P.stored(w, P.WRAPPER.content), user = c >= k.contents;
    return joinTone(w, await readSet(api, k.cat, user ? MEM.user : MEM.preset, user ? c - k.contents : c));
  });
}
const SECTIONS = {
  solo: [{ key: 'tone', label: 'Tone' }, ...P.BLOCKS.map((l, b) => ({ key: `b${b}`, label: l })), { key: 'total', label: 'Total filter' }, { key: 'lfo', label: 'LFOs' }, { key: 'ctl', label: 'Controllers' }, { key: 'effect', label: 'Effect' }],
  hex: [{ key: 'tone', label: 'Tone' }, ...range(6, (b) => ({ key: `l${b}`, label: `Layer ${b + 1}` })), { key: 'lfo', label: 'LFOs' }],
  drums: [{ key: 'keys', label: 'Keys' }, { key: 'tone', label: 'Tone' }, { key: 'lfo', label: 'LFOs' }],
};
const NOTES = {
  solo: 'One note at a time, on part 1 only. Changes are heard while a Solo Synth tone is on.', hex: 'Six PCM waves at once, on part 1 only. Changes are heard while a Hex Layer tone is on.', organ: 'On part 1 only. Changes are heard while a Drawbar Organ tone is on.',
  pcm: 'Changes are heard while a PCM tone is on. The waves of a tone cannot be changed: start from a tone that has them.', drums: 'Changes are heard while a drum kit is on.',
};
const ICONS = { solo: '◆', hex: '⬡', organ: '≡', pcm: '♪', drums: '◎' };
function toneObject(k) {
  const { params, info } = P.TONES[k.key], tr = toneTranslator(k.key, INIT[k.key]), presetNames = (b) => { const r = k.preset[b - PRESET]; return range(r[3], (i) => D.TONE_NAMES[r[0] + i]); };
  const run = (b) => (b >= PRESET ? k.preset[b - PRESET] : k.user[b]), number = (b, i) => run(b)[0] + i, tone = (b, i) => number(b, i) + (b >= PRESET ? 0 : P.USER_FIRST);
  const nameOf = (d) => P.TONE_NAME.get(d).trim(), effectName = { ...P.EFFECT_NAME, label: 'Effect name', ...(SECTIONS[k.key] ? { section: k.key === 'solo' ? 'effect' : 'tone' } : {}), card: 'Effect name', send: (d) => X.setParam({ cat: CAT.tone, param: 9 }, Array.from(d.slice(22, 38)), 7) };
  return {
    key: k.key, page: k.label, icon: ICONS[k.key], label: k.label, size: P.WRAP + X.SIZE[k.cat], init: INIT[k.key], params, ...(SECTIONS[k.key] ? { sections: SECTIONS[k.key] } : {}), groupInfo: info, cols: 2,
    note: NOTES[k.key], name: nameOf, setName: (d, n) => P.TONE_NAME.set(d, n), nameField: [{ ...P.TONE_NAME, send: nameMessage(CAT.tone, P.TONE_NAME, 5) }, effectName],
    fetch: (api) => fetchTone(api, k, MEM.edit, 0), fetchOnOpen: false,
    sendParam: (p, _v, d) => single(p, d),
    sendAll: { label: 'Send to unit', title: `Select a ${k.label} tone on the unit and put this one in its edit memory; nothing is stored`, build: (d) => editTone(k, d) },
    toSyx: (d) => editTone(k, d), fromSyx: (msgs) => tonesIn(msgs).find((x) => x.kind === k)?.data ?? null,
    actions: [{ label: 'Init', title: 'A plain tone to start from', run: (api) => { const d = INIT[k.key](); api.setData(d); api.send(editTone(k, d)); } }],
    ...(k.key === 'drums' ? { kit: {
      section: 'keys', label: 'Keys', channel: (_m, g) => g.ctx?.channel ?? 0, playTitle: 'The kit has to be on that channel\'s part',
      maps: (d) => [{ key: 'kit', label: nameOf(d), kit: { label: nameOf(d), notes: instrumentsOf(d) } }].map((m) => (m.kit.notes.length ? m : { ...m, kit: null })), // an empty kit shows every key
      columns: P.DRUM_COLUMNS.map((c) => ({ key: c.key, label: c.label, ...(c.split ? { help: 'Up to four instruments, by velocity: each plays up to its own' } : {}) })), param: (_m, col, n) => DRUM_PARAM.get(`k${n}${col}`),
    } } : {}),
    slots: {
      label: 'Tones', banks: [...k.user.map((r, b) => [b, `${r[1]}:U`]), ...k.preset.map((r, b) => [PRESET + b, `${r[1]}:P`])], count: (b) => run(b)[3], slotLabel: (b, i) => { const r = run(b); return `${r[1]}:${b >= PRESET ? 'P' : 'U'}${two(r[2] + i)}`; },
      name: nameOf, writable: (b) => b < PRESET, names: (b) => (b >= PRESET ? presetNames(b) : null), autoNames: k.user.map((_r, b) => b),
      recall: (b, i) => selectTone(tone(b, i)),
      scanBank: (api, b, onName) => scanNames(CAT.tone, run(b)[0], run(b)[3])(api, b, onName),
      fetch: async (api, b, i) => { const d = await fetchTone(api, k, b >= PRESET ? MEM.preset : MEM.user, number(b, i)); api.send(selectTone(tone(b, i))); return d; },
      store: (b, i, _ctx, d) => [...storeTone(k, number(b, i), d), selectTone(tone(b, i))],
      stored: async (api, b, i, d) => { const x = await fetchTone(api, k, MEM.user, number(b, i)), w = d.slice(); P.put(w, P.WRAPPER.type, k.type); P.put(w, P.WRAPPER.content, P.contentOf(number(b, i))); return same(x, w); },
    },
    toCommon: tr.toCommon, fromCommon: tr.fromCommon, generator: { exclude: k.key === 'drums' ? ['Keys'] : [] },
  };
}
/** The keys of a kit that play something, with the name of their first instrument. */
const instrumentsOf = (d) => range(128, (n) => [n, P.drumOf(d, n)]).filter(([, l]) => l && l !== 'Blank Inst').map(([note, label]) => ({ note, label }));
const DRUM_PARAM = new Map(P.TONES.drums.params.map((p) => [p.key, p]));
const tones = P.KINDS.map(toneObject);
P.TONES.drums.info.Keys = { note: 'Each key plays up to four instruments, selected by velocity.' };

// ---------------------------------------------------------------- performances
const performanceParams = P.PERFORMANCE, SEQUENCE_OF = 0xa1;
const coming = [];
const performance = {
  key: 'performance', page: 'Performance', icon: '▦', label: 'Performance', size: X.SIZE[CAT.performance], init: initPerformance, params: performanceParams, cols: 2, namesFrom: [...P.KINDS.map((k) => k.key), 'dsp', 'sequence', 'arpeggio', 'phrase'],
  sections: [{ key: 'parts', label: 'Parts' }, ...P.PARTS.map((label, i) => ({ key: `p${i}`, label })), { key: 'ctl', label: 'Controllers' }, { key: 'fx', label: 'Effects' }, { key: 'seq', label: 'Sequencers' }],
  note: 'Changes are heard at once in Performance mode. Store keeps them.',
  name: (d) => P.PERFORMANCE_NAME.get(d).trim(), setName: (d, n) => P.PERFORMANCE_NAME.set(d, n), nameField: { ...P.PERFORMANCE_NAME, send: nameMessage(CAT.performance, P.PERFORMANCE_NAME, 232) },
  groupInfo: { 'Keyboard zone': { note: 'Where the keyboard plays this part.' }, 'Sent to other instruments': { note: 'What the zone sends when the performance is selected.' }, 'Step sequencer': { note: 'It plays parts 8 to 16. Selecting a sequence, or this performance, sets those parts from the sequence\'s mixer.' } },
  multi: {
    tab: 'parts', label: 'Parts', count: 16, section: (i) => `p${i}`, partLabel: (i) => (i > 3 && i < 7 ? P.PARTS[i] : `${i + 1} ${P.PARTS[i]}`), channels: range(16, (c) => [c + 1, String(c + 1)]),
    columns: [{ label: 'On', params: ['Part on'], role: 'on' }, { label: 'Channel', params: ['Receive channel'], role: 'channel' }, { label: 'Tone', params: ['Tone'], role: 'patch' }, { label: 'Volume', params: ['Volume'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Reverb', params: ['Reverb send'] }],
    note: 'Part 1 takes any tone, the others PCM tones and drum kits. Parts 8 to 16 follow the mixer of the step sequence.',
  },
  fetch: (api) => read(api, CAT.performance, MEM.edit, 0), autoLoad: true,
  // a new tone brings its own sends into the part: the performance's follow it
  // a chosen step sequence brings its mixer into the parts: they are read back
  sendParam: (p, _v, d) => (p.at.param === SEQUENCE_OF ? [...single(p, d), X.endSession(), X.session(X.SESSION.sendHandshake), X.request(CAT.performance, MEM.edit, 0)] : p.tone ? [...single(p, d), ...P.partSends(p.at.blocks[0] ?? 0).map((f) => X.setParam(f.at, P.stored(d, f), f.bits))] : single(p, d)),
  receive: (raw) => {
    const m = X.parse(raw); if (m?.cat !== CAT.performance || m.mem !== MEM.edit || (m.cmd !== CMD.bulk && m.cmd !== CMD.setEnd)) return null;
    coming.push(raw); if (m.cmd !== CMD.setEnd) return null;
    return setIn(coming.splice(0), CAT.performance);
  },
  sendAll: { label: 'Send to unit', title: 'Put this performance in the unit\'s edit memory; nothing is stored', build: (d) => X.writeSet(CAT.performance, MEM.edit, 0, d) },
  toSyx: (d) => X.writeSet(CAT.performance, MEM.edit, 0, d), fromSyx: (msgs) => setIn(msgs, CAT.performance),
  actions: [{ label: 'Init', title: 'A plain performance to start from', run: (api) => { const d = initPerformance(); api.setData(d); api.send(X.writeSet(CAT.performance, MEM.edit, 0, d)); } }],
  slots: {
    label: 'Performances', banks: [[USER, 'User'], [PRESET, 'Preset']], count: 100, slotLabel: (b, i) => `${b === PRESET ? 'P' : 'U'}:${place(i)}`, name: (d) => P.PERFORMANCE_NAME.get(d).trim(), writable: (b) => b === USER, names: (b) => (b === PRESET ? D.PERFORMANCE_NAMES : null), autoNames: [USER],
    recall: (b, i) => selectPerformance(b === PRESET ? i : 100 + i), scanBank: scanNames(CAT.performance, 0, 100),
    // as it plays: the unit sets parts 8 to 16 from the sequence's mixer when a performance is chosen
    fetch: async (api, b, i) => {
      const d = await read(api, CAT.performance, b === PRESET ? MEM.preset : MEM.user, i); api.send(selectPerformance(b === PRESET ? i : 100 + i));
      const now = await read(api, CAT.performance, MEM.edit, 0);
      return same(now.slice(232, 248), d.slice(232, 248)) ? now : d;
    },
    store: (b, i, _ctx, d) => [...X.writeSet(CAT.performance, MEM.user, i, d), selectPerformance(100 + i)],
    stored: async (api, _b, i, d) => same(await read(api, CAT.performance, MEM.user, i), d),
  },
  toCommon: performanceToCommon, fromCommon: (c, base) => performanceFromCommon(c, base, initPerformance),
};

// ---------------------------------------------------------------- effects
const selectDsp = (n) => X.setParam({ cat: CAT.performance, param: 0x83 }, n, 8);
const dsp = {
  key: 'dsp', page: 'Effects', icon: '✦', label: 'Effect', size: X.SIZE[CAT.dsp], init: initDsp, params: P.DSP, mainlib: false,
  note: 'Changes are heard at once on the DSP line. A performance picks one of these under Effects.',
  name: (d) => P.DSP_NAME.get(d).trim(), setName: (d, n) => P.DSP_NAME.set(d, n), nameField: { ...P.DSP_NAME, send: nameMessage(CAT.dsp, P.DSP_NAME, 0) },
  fetch: (api) => read(api, CAT.dsp, MEM.edit, 0), sendParam: (p, _v, d) => single(p, d),
  sendAll: { label: 'Send to unit', title: 'Put this effect in the unit\'s edit memory; nothing is stored', build: (d) => X.writeSet(CAT.dsp, MEM.edit, 0, d) },
  toSyx: (d) => X.writeSet(CAT.dsp, MEM.edit, 0, d), fromSyx: (msgs) => setIn(msgs, CAT.dsp),
  slots: {
    label: 'Effects', banks: [[USER, 'User'], [PRESET, 'Preset']], count: 100, slotLabel: (b, i) => `${b === PRESET ? 'P' : 'U'}:${place(i)}`, name: (d) => P.DSP_NAME.get(d).trim(), writable: (b) => b === USER, names: (b) => (b === PRESET ? D.DSP_NAMES : null), autoNames: [USER],
    recall: (b, i) => selectDsp(1 + i + (b === PRESET ? 0 : 100)), scanBank: scanNames(CAT.dsp, 0, 100),
    fetch: async (api, b, i) => { const d = await read(api, CAT.dsp, b === PRESET ? MEM.preset : MEM.user, i); api.send(selectDsp(1 + i + (b === PRESET ? 0 : 100))); return d; },
    store: (_b, i, _ctx, d) => X.writeSet(CAT.dsp, MEM.user, i, d), stored: async (api, _b, i, d) => same(await read(api, CAT.dsp, MEM.user, i), d),
  },
};

// ---------------------------------------------------------------- what the unit takes whole only
/** The place an object was opened from: files go back there. */
const opened = {};
function wholeObject({ key, page, icon, label, cat, field, nameAt, init, spec, note, slow }) {
  const toPlace = (i, d) => X.writeSet(cat, MEM.user, i, d), name = (d) => field.get(d).trim();
  return {
    key, page, icon, label, size: X.SIZE[cat], notLive: true, mainlib: false, init, ...spec, note, name, setName: (d, n) => field.set(d, n), nameField: { ...field, at: nameAt },
    toSyx: (d) => toPlace(opened[key] ?? 0, d), fromSyx: (msgs) => setIn(msgs, cat),
    actions: [{ label: 'Init', title: `An empty ${label.toLowerCase()} to start from`, run: (api) => api.setData(init()) }],
    slots: {
      label: page, banks: [[USER, 'User']], count: 100, slotLabel: (_b, i) => `U:${place(i)}`, name, writable: () => true, ...(slow ? { namesOnOpen: false, scanNote: () => 'Reads every sequence whole, to find its name: about five minutes over MIDI.' } : {}),
      scanBank: async (api, _b, onName) => { for (let i = 0; i < 100; i++) onName(i, name(await read(api, cat, MEM.user, i))); },
      fetch: async (api, _b, i) => { const d = await read(api, cat, MEM.user, i); opened[key] = i; return d; },
      store: (_b, i, _ctx, d) => { opened[key] = i; return toPlace(i, d); }, stored: async (api, _b, i, d) => same(await read(api, cat, MEM.user, i), d),
    },
  };
}
const HELD = 'The unit takes it whole: Store it, then select it there. Its presets cannot be read.';
const sequence = wholeObject({ key: 'sequence', page: 'Step sequences', icon: '▤', label: 'Step sequence', cat: CAT.sequence, field: Q.SEQUENCE_NAME, init: Q.initSequence, spec: { ...Q.SEQUENCE, namesFrom: P.KINDS.map((k) => k.key) }, note: HELD, slow: true });
const chain = wholeObject({ key: 'chain', page: 'Chains', icon: '⛓', label: 'Chain', cat: CAT.chain, field: Q.CHAIN_NAME, init: Q.initChain, spec: { ...Q.CHAIN, namesFrom: ['sequence'] }, note: 'Step sequences in a row. The unit takes it whole: Store it, then select it there.' });
const arpeggio = wholeObject({ key: 'arpeggio', page: 'Arpeggios', icon: '⋰', label: 'Arpeggio', cat: CAT.arpeggio, field: Q.ARPEGGIO_NAME, init: Q.initArpeggio, spec: Q.ARPEGGIO, note: HELD });
const phrase = wholeObject({ key: 'phrase', page: 'Phrases', icon: '∿', label: 'Phrase', cat: CAT.phrase, field: Q.PHRASE_NAME, init: Q.initPhrase, spec: Q.PHRASE, note: 'Recorded on the unit; its notes stay as they are here. The unit takes it whole: Store it, then select it there.' });

const setup = {
  key: 'setup', page: 'Settings', icon: '⚙', label: 'Settings', size: X.SIZE[CAT.setup], init: initSetup, params: P.SETUP, mainlib: false, autoLoad: true, cols: 3,
  fetch: (api) => read(api, CAT.setup, MEM.edit, 0), sendParam: (p, _v, d) => single(p, d),
  sendAll: { label: 'Send to unit', title: 'Send every setting on this page', build: (d) => P.SETUP.flatMap((p) => single(p, d)) },
  toSyx: (d) => P.SETUP.flatMap((p) => single(p, d)),
  fromSyx: (msgs) => { const s = setIn(msgs, CAT.setup); if (s) return s; const d = initSetup(); let any = false; for (const raw of msgs) { const m = X.readParamMessage(raw), p = m?.cat === CAT.setup && P.SETUP.find((x) => x.at.param === m.param); if (p) { any = true; P.put(d, p.fields[0], m.values(p.bits)[0]); } } return any ? d : null; },
};

// ---------------------------------------------------------------- files and dumps
const goodSets = (msgs) => X.sets(msgs.filter((m) => X.parse(m))).filter((s) => s.complete && s.good && (s.cat === CAT.phrase ? Q.isPhrase(s.data) : s.data.length === X.SIZE[s.cat]));
const setIn = (msgs, cat) => goodSets(msgs).find((s) => s.cat === cat)?.data ?? null;
const OBJECT = { [CAT.performance]: performance, [CAT.dsp]: dsp, [CAT.sequence]: sequence, [CAT.chain]: chain, [CAT.arpeggio]: arpeggio, [CAT.phrase]: phrase };
/** The tones in a list of messages: a wrapper with the content it points at. */
function tonesIn(msgs) {
  const all = goodSets(msgs), contents = new Map(all.filter((s) => P.KINDS.some((k) => k.cat === s.cat)).map((s) => [`${s.cat}:${s.mem}:${s.number}`, s])), out = [];
  for (const w of all) {
    if (w.cat !== CAT.tone) continue;
    const kind = P.KINDS.find((k) => k.type === P.stored(w.data, P.WRAPPER.type)); if (!kind) continue;
    const n = P.stored(w.data, P.WRAPPER.content), c = contents.get(w.mem === MEM.edit ? `${kind.cat}:0:0` : `${kind.cat}:2:${n - kind.contents}`);
    const own = w.mem === MEM.edit ? all.filter((s) => s.cat === CAT.dsp && s.mem === MEM.edit && same(s.data, w.data.slice(EFFECT_AT))) : [];
    if (c) out.push({ kind, data: joinTone(w.data, c.data), number: w.mem === MEM.user ? w.number : null, sets: [w, c, ...own] });
  }
  return out;
}
function libraryItems(msgs) {
  const out = [], done = new Set(), add = (label, name, object, data, m) => out.push({ key: String(out.length), label, name, ...(object ? { object, data } : {}), msgs: m });
  for (const t of tonesIn(msgs)) {
    const user = t.number !== null && P.kindOfUser(t.number) === t.kind; t.sets.forEach((s) => done.add(s.raws[0]));
    add(user ? `Tone ${P.userLabel(t.number)}` : `${t.kind.label} tone`, P.TONE_NAME.get(t.data).trim(), t.kind.key, t.data, user ? storeTone(t.kind, t.number, t.data) : editTone(t.kind, t.data));
  }
  for (const s of goodSets(msgs)) {
    if (done.has(s.raws[0])) continue;
    const o = OBJECT[s.cat];
    if (o) add(s.mem === MEM.user ? `${o.label} U:${place(s.number)}` : o.label, o.name(s.data), o.key, s.data, X.writeSet(s.cat, s.mem === MEM.user ? MEM.user : MEM.edit, s.mem === MEM.user ? s.number : 0, s.data));
    else if (s.cat === CAT.setup) add('Settings', 'Settings', 'setup', s.data, setup.toSyx(s.data));
  }
  if (!out.length) { const d = setup.fromSyx(msgs); if (d) add('Settings', 'Settings', 'setup', d, setup.toSyx(d)); }
  return out;
}
/** What a list of messages leaves the app as: whole good sets for the user or edit memory, each in a session of its own. */
function tidySend(msgs) {
  const out = []; let run = [], on = null; const hex = P.KINDS.find((k) => k.key === 'hex');
  const choose = (raw) => { const p = X.readParamMessage(raw); if (p?.cat === CAT.performance && p.param === 0x69 && !p.blocks[0]) on = p.values(14)[0]; else if (p?.cat === CAT.setup) on = null; };
  const flush = () => {
    const good = goodSets(run);
    for (const s of good) if (s.cat === CAT.setup) out.push(...setup.toSyx(s.data)); else if ((s.mem === MEM.user && s.number < (s.cat === CAT.tone ? P.USER_TONES : 100)) || s.mem === MEM.edit) {
      if (s.cat === CAT.hex && s.mem === MEM.user && on !== hex.preset[0][0]) { out.push(selectTone(hex.preset[0][0])); on = hex.preset[0][0]; }
      out.push(...X.writeSet(s.cat, s.mem, s.number, s.data));
    }
    run = [];
  };
  for (const raw of msgs) { const m = X.parse(raw); if (!m || (m.cmd === CMD.set && settable(raw))) { flush(); out.push(raw); if (m) choose(raw); } else run.push(raw); }
  flush();
  return out;
}
/** Single settings that may leave a file: those the editor itself sends. */
function settable(raw) { const m = X.readParamMessage(raw); return !!m && m.mem === MEM.edit && ([...P.KINDS.map((k) => k.cat), CAT.tone, CAT.performance, CAT.dsp].includes(m.cat) || (m.cat === CAT.setup && (m.param === 0 || P.SETUP.some((p) => p.at.param === m.param)))); }
function skipOnSend(raw) {
  const m = X.parse(raw);
  if (!m) return 'message the editor does not know';
  if (m.cmd === CMD.set) return settable(raw) ? null : 'setting the editor does not know';
  if ([CMD.ask, CMD.request, CMD.askBulk, CMD.ack, CMD.wait, CMD.reject, CMD.error].includes(m.cmd)) return 'answer or request';
  return null;
}

const KIND = { [CAT.performance]: 'performance', [CAT.tone]: 'tone', [CAT.pcm]: 'PCM tone data', [CAT.drums]: 'drum kit data', [CAT.organ]: 'drawbar data', [CAT.hex]: 'Hex Layer data', [CAT.solo]: 'Solo Synth data', [CAT.dsp]: 'effect', [CAT.sequence]: 'step sequence', [CAT.chain]: 'chain', [CAT.arpeggio]: 'arpeggio', [CAT.phrase]: 'phrase', [CAT.setup]: 'settings' };
function describe(raw) {
  const m = X.parse(raw); if (!m) return null;
  const what = () => `${KIND[m.cat] ?? `category ${m.cat}`}${m.mem === MEM.edit ? ' (edit memory)' : ` ${m.mem === MEM.preset ? 'preset' : 'user'} ${m.number}`}`;
  const t = { [CMD.ask]: () => `asks a setting of ${what()}`, [CMD.set]: () => `setting ${X.readParamMessage(raw)?.param ?? ''} of ${what()}`, [CMD.request]: () => `request ${what()}`, [CMD.askBulk]: () => `request ${what()}`, [CMD.data]: () => `${what()}, ${m.data?.length ?? 0} bytes${m.crc === false ? ' (damaged)' : ''}`,
    [CMD.session]: () => (m.code & 1 ? 'opens a session: data to the unit' : 'opens a session: data from the unit'), [CMD.ack]: () => `received ${what()}`, [CMD.reject]: () => `refused ${what()}`, [CMD.setEnd]: () => `end of ${what()}`, [CMD.end]: () => 'ends the session', [CMD.error]: () => (m.code ? `error ${m.code}` : 'still waiting'), [CMD.wait]: () => 'busy' };
  t[CMD.bulk] = t[CMD.data];
  return `XW-P1 ${t[m.cmd]?.() ?? 'message'}`;
}
/** The pause after a message: the unit loads a chosen tone, and writes its flash at the end of a session. */
function gapAfter(raw) {
  const m = X.parse(raw); if (!m) return 0;
  if (m.cmd === CMD.session) return 30;
  if (m.cmd === CMD.bulk) return m.mem === MEM.user ? 60 : 20;
  if (m.cmd === CMD.setEnd) return m.mem === MEM.user ? 100 : 40;
  if (m.cmd === CMD.end) return m.cat && m.mem === MEM.user ? 1500 : 30;
  if (m.cmd === CMD.set) { const p = X.readParamMessage(raw); if ((m.cat === CAT.performance && [0x69, 0x83, SEQUENCE_OF].includes(p?.param)) || (m.cat === CAT.organ && p?.param === 5) || (m.cat === CAT.setup && p?.param === 0)) return 150; }
  return 0;
}
const dumpSet = (entry, label, cat, number, mem = MEM.user) => {
  const size = X.SIZE[cat] ?? 300;
  return { entry, group: entry, label, bytes: () => [X.endSession(), X.session(X.SESSION.sendHandshake), X.request(cat, mem, number)], timeout: 3000, quiet: 2500, seconds: 0.25 + size * 0.0005, retry: 1,
    accept: (raw) => { const m = X.parse(raw); return !!m && (m.cmd === CMD.bulk || m.cmd === CMD.setEnd) && m.cat === cat && m.mem === mem && m.number === number; }, expect: (l) => l.length > 0 && X.parse(l.at(-1)).cmd === CMD.setEnd };
};
const DUMP = [
  ...P.KINDS.flatMap((k) => k.user.flatMap((r) => range(r[3], (i) => { const n = r[0] + i, label = `Tone ${P.userLabel(n)}`, entry = `${k.label} tones`; return [dumpSet(entry, label, CAT.tone, n), dumpSet(entry, `${label}, sound`, k.cat, P.contentOf(n) - k.contents)]; }).flat())),
  ...[[performance, CAT.performance, 'Performances'], [dsp, CAT.dsp, 'Effects'], [sequence, CAT.sequence, 'Step sequences'], [chain, CAT.chain, 'Chains'], [arpeggio, CAT.arpeggio, 'Arpeggios'], [phrase, CAT.phrase, 'Phrases']].flatMap(([o, cat, entry]) => range(100, (i) => dumpSet(entry, `${o.label} U:${place(i)}`, cat, i))),
  dumpSet('Settings', 'Settings', CAT.setup, 0, MEM.edit),
];

/** Demo sounds of our own. */
function demo(key, i) {
  if (key === 'sequence') {
    const d = Q.SEQUENCE_NAME.set(Q.initSequence(), 'Demo Groove'), on = (t, steps, v = 110) => { for (const s of steps) d[256 * t + s] = v; };
    on(3, [0, 4, 8, 12], 120); on(4, [4, 12]); on(5, [2, 6, 10, 14], 80); on(0, [0, 3, 6, 10, 12]); [36, 36, 36, 39, 36, 36, 43, 36, 36, 36, 41, 36, 34, 36, 36, 36].forEach((n, s) => { d[16 + s] = n; });
    for (const s of [0, 8]) d[0x800 + s] = 90;
    return d;
  }
  const d = INIT[key](), params = P.TONES[key].params, set = (label, group, v) => { const p = params.find((x) => x.label === label && x.group === group); if (p.set) p.set(d, v); else P.put(d, p.fields[0], v + (p.bias || 0)); };
  if (key === 'solo') { set('Wave', 'Synth 1: Oscillator', [7, 19, 13][i]); set('On', 'Synth 2: Oscillator', 1); set('Detune', 'Synth 2: Oscillator', 12); set('Cutoff', 'Total filter', [90, 50, 70][i]); set('Resonance', 'Total filter', 40); set('Envelope depth', 'Total filter envelope', 20); set('Decay time', 'Total filter envelope', 70); set('Attack time', 'Synth 1: Amp envelope', i === 2 ? 90 : 0); }
  if (key === 'hex') { set('On', 'Layer 2', 1); set('PCM wave', 'Layer 2', 340 + 7 * i); set('Pan', 'Layer 2', 30); }
  if (key === 'organ') { set("16'", 'Drawbars', 8); set("5 1/3'", 'Drawbars', i ? 8 : 4); if (i) for (const b of ["4'", "2'", "1'"]) set(b, 'Drawbars', 7); else set('Third', 'Percussion', 1); }
  if (key === 'drums') [36, 38, 42, 46, 49].forEach((k, n) => P.put(d, DRUM_PARAM.get(`k${k}i0`).fields[0], P.DRUM_CHOICES[1 + 30 * n][0]));
  return d;
}

export default {
  coverage: 'Edits performances with their 16 parts, all five kinds of tone, effects, step sequences, chains, arpeggios, phrases and settings. Reads and stores the whole user memory. Checked with its own OS 1.11 in an emulator, not on hardware.',
  sysex: { manufacturer: [0x44] }, deviceId: false, identity: false,
  gapAfter, answer: X.answer, simulate: () => simulate({ init: INIT, demo }),
  unitSetup: [
    { name: 'MIDI In', value: 'On', when: 'on the MIDI sockets', where: 'SETTING: MIDI', need: 'everything this editor reads and sends.', required: true, more: 'On when the unit is new.' },
    { name: 'USB In', value: 'On', when: 'over USB', where: 'SETTING: MIDI', need: 'everything this editor reads and sends.', required: true, more: 'On when the unit is new.' },
  ],
  describe, isOwn: (raw) => !!X.parse(raw), isRequest: (raw) => [CMD.ask, CMD.request, CMD.askBulk].includes(X.parse(raw)?.cmd),
  recognise: (raw) => { const m = X.parse(raw); return !!m && (((m.cmd === CMD.bulk || m.cmd === CMD.data || m.cmd === CMD.setEnd) && m.cat in KIND) || (m.cmd === CMD.set && settable(raw))); },
  libraryItems, tidySend, skipOnSend,
  objects: [performance, ...tones, dsp, sequence, chain, arpeggio, phrase, setup],
  requests: [{ label: 'Settings', bytes: () => [X.endSession(), X.session(X.SESSION.sendHandshake), X.request(CAT.setup, MEM.edit, 0)] }],
  fullDump: DUMP,
};
