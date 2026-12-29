// Roland SP-404MKII (sampler and groovebox). Over MIDI it takes notes for its pads, the effect of each bus with the six knobs and
// the switch of that effect, the volumes and the crossfader, its looper and program changes for its patterns: no System Exclusive, no
// request, no bank. Everything here is what the plain half of its OS 5.52 does with a message, run in an emulator, next to Roland's
// reference; the other half is encrypted and was left alone (docs/devices/roland-sp-404mkii.md, tools/roland/sp404mk2).
//   effects   on channels 1-4 (BUS 1-4) and 5 (INPUT FX): 83 the effect, 16-18 and 80-82 Ctrl 1-6, 19 the switch
//   a knob    0-127 over the values of its list, or over 0-255 in the unit; the page keeps the controller value
//   Direct FX what 1-5 select on BUS 1 and 2 is a setting of the unit, so their knobs have no names and no first values here
import { readParam, writeParam, formatParam } from '../../core/model/memmap.js';
import { emptyReport, unit as toUnit, fromUnit } from '../../core/mainlib/common.js';
import { table, controlObject, wholeTranslator, airDef, transport, onOff, limit } from './roland-air-control.js';
import { effectKind, tidy } from './translate-helpers.js';
import { EFFECTS, SELECT, textOf, isKnob, entriesOf, helpOf } from './roland-sp404mk2-data.js';

const UNIT = 'SP-404MKII', FAMILY = 'roland-sp-404mkii', KNOBS = [1, 2, 3, 4, 5, 6], KNOB_CC = [16, 17, 18, 80, 81, 82], SWITCH = 19, SELECT_CC = 83;
/** ms after an effect is selected, before its knobs. Not measured on a unit. */
const SELECT_PAUSE = 30;
const BUSES = [['b1', 'Bus 1', 'bus12'], ['b2', 'Bus 2', 'bus12'], ['b3', 'Bus 3', 'bus34'], ['b4', 'Bus 4', 'bus34'], ['in', 'Input FX', 'input']].map(([key, label, list], channel) => ({ key, label, list: SELECT[list], channel }));
const FIRST = { b1: 15, b2: 22, b3: 0, b4: 0, in: 0 }; // the page starts with these; the unit cannot tell what it has now

// ------------------------------------------------------------------ what a knob means
const sayAll = new Map(), said = (t) => { if (!sayAll.has(t)) sayAll.set(t, Array.from({ length: 128 }, (_, v) => textOf(t, v))); return sayAll.get(t); };
const plain = (s) => String(s).toLowerCase().replace(/\s+/g, ''), numberOf = (s) => { const m = /^\s*([-+]?\d+(?:\.\d+)?)/.exec(s); return m ? Number(m[1]) : null; };
/** The controller value whose text is the typed one, or the nearest number. */
function parse(t, typed) {
  const l = said(t), want = plain(typed), at = l.findIndex((s) => plain(s) === want), n = numberOf(typed); if (at >= 0) return at; if (n === null) return null;
  let best = null, gap = Infinity; l.forEach((s, v) => { const x = numberOf(s); if (x !== null && Math.abs(x - n) < gap) { gap = Math.abs(x - n); best = v; } }); return best;
}
const effectAt = (bus, n) => EFFECTS[bus.list[n]] ?? null, isDirect = (bus, n) => bus.list[n] === null;
const knobOf = (bus, n, k) => effectAt(bus, n)?.[k] ?? null;
const syncAt = (bus, n) => KNOBS.find((k) => knobOf(bus, n, k)?.[0] === 'SYNC');
const views = new Map();
/** The way knob k shows itself: hidden without a meaning, a list with the held value in its entry, or a knob with the texts of the unit. */
function viewOf(bus, d) {
  const n = get(d, `${bus.key}fx`), s = syncAt(bus, n), sync = s !== undefined && get(d, `${bus.key}k${s}`) > 63;
  return (k) => {
    if (isDirect(bus, n)) return { label: `Ctrl ${k}`, help: 'What it does depends on the effect that the unit has for this number.', control: 'knob' };
    const x = knobOf(bus, n, k); if (!x) return { hidden: true };
    const t = sync && x[3] !== undefined ? x[3] : x[2], held = isKnob(t) ? '' : get(d, `${bus.key}k${k}`), id = `${bus.list[n]} ${k} ${t} ${held}`;
    if (!views.has(id)) {
      const v = { label: x[0], help: helpOf(EFFECTS[bus.list[n]][0], x[0]) };
      views.set(id, isKnob(t) ? { ...v, control: 'knob', format: (y) => textOf(t, y), parse: (y) => parse(t, y) } : { ...v, control: textOf(t, 127) === 'ON' ? 'switch' : 'select', options: entriesOf(t).map(([a, b, name], i, all) => [held >= a && held <= b ? held : i === 0 ? a : i === all.length - 1 ? b : (a + b) >> 1, name]) });
    }
    return views.get(id);
  };
}
const firstOf = (bus, n, k) => knobOf(bus, n, k)?.[1] ?? 64;
/** The first values of an effect. The unit switches it on at the same time on BUS 1 and 2; the page does it on every bus. */
function start(bus, d, n) { for (const k of KNOBS) writeParam(d, P(`${bus.key}k${k}`), firstOf(bus, n, k)); if (n) writeParam(d, P(`${bus.key}on`), 1); }

// ------------------------------------------------------------------ the page of the effects
const effectOptions = (bus) => ({ options: bus.list.map((t, n) => [n, t === 0 ? 'OFF' : t === null ? `${n} Direct FX ${n}` : `${n} ${EFFECTS[t][0]}`]) });
const T = table(BUSES.flatMap((bus) => {
  const { key, label } = bus, more = (cc) => ({ cc, bus, section: key }), first = FIRST[key];
  return [
    [`${key}fx`, 'Effect', label, effectOptions(bus), first, 'The effect of this bus. Its knobs then start with the first values of the unit.', { ...more(SELECT_CC), relayout: true, after: (d, v) => start(bus, d, v) }],
    [`${key}on`, 'Switch', label, onOff, first ? 1 : 0, 'Switches the effect on.', { ...more(SWITCH), how: 'switch' }],
    ...KNOBS.map((k) => [`${key}k${k}`, `Ctrl ${k}`, label, 127, firstOf(bus, first, k), 'What it does depends on the effect.', { ...more(KNOB_CC[k - 1]), knob: k, dynamic: (d) => viewOf(bus, d)(k) }]),
  ];
}));
const P = (key) => T.by.get(key), get = (d, key) => readParam(d, P(key));
const cc = (channel, number, value) => [0xb0 | channel, number, value];
const at = new Map(T.params.map((p) => [`${p.bus.channel} ${p.cc}`, p]));
const outOf = (p, d) => { const v = get(d, p.key); return cc(p.bus.channel, p.cc, p.how === 'switch' ? (v ? 127 : 0) : v); };
/** The knobs of a bus that have a meaning; those of a Direct FX go out only when they are turned. */
const knobsOut = (bus, d) => KNOBS.filter((k) => knobOf(bus, get(d, `${bus.key}fx`), k)).map((k) => outOf(P(`${bus.key}k${k}`), d));
const busOut = (bus, d) => [outOf(P(`${bus.key}fx`), d), ...knobsOut(bus, d), outOf(P(`${bus.key}on`), d)];
const whole = (d) => BUSES.flatMap((bus) => busOut(bus, d));
/** An effect goes out with its knobs. from is given when a whole new sound replaces another one: then with the values of d, else with the first ones. */
function sendParam(p, v, d, _ctx, from) {
  if (p.cc !== SELECT_CC) return outOf(p, d);
  if (from !== undefined) return busOut(p.bus, d);
  const x = Uint8Array.from(d); start(p.bus, x, v); return busOut(p.bus, x);
}
/** The unit sends its knobs from some of its screens, with the same controllers. */
function receive(m, d) {
  const p = (m[0] & 0xf0) === 0xb0 ? at.get(`${m[0] & 15} ${m[1]}`) : null; if (!p) return null;
  const v = p.how === 'switch' ? Number(m[2] > 63) : m[2]; if (v > p.max || get(d, p.key) === v) return null;
  const out = Uint8Array.from(d); writeParam(out, p, v); p.after?.(out, v); return out;
}

// ------------------------------------------------------------------ the shared model
const KIND = { reverb: 'Reverb', delay: 'TimeCtrlDly', chorus: 'Chorus', flanger: 'Flanger', phaser: 'Phaser', tremolo: 'Tremolo/Pan', rotary: 'Chorus', distortion: 'Distortion', eq: 'Equalizer', compressor: 'Compressor', wah: 'Wah' };
const REVERBS = ['Reverb', 'SX Reverb', 'Ha-Dou'], DELAYS = ['TimeCtrlDly', 'Sync Delay', 'Tape Echo', 'SX Delay', 'Ko-Da-Ma', 'Zan-Zou', 'Cloud Delay', 'DJFX Delay'];
const knobNamed = (bus, n, ...names) => { for (const name of names) { const k = KNOBS.find((i) => knobOf(bus, n, i)?.[0] === name); if (k) return k; } return null; };
const LEVEL = ['LEVEL', 'BALANCE'];
const same = wholeTranslator(FAMILY, 'effect', () => T.init(), 'SP-404MKII effects');
function toCommon(d) {
  const effects = {};
  for (const bus of BUSES) {
    const n = get(d, `${bus.key}fx`), type = effectAt(bus, n)?.[0]; if (!type || !get(d, `${bus.key}on`)) continue;
    const amount = (...l) => { const k = knobNamed(bus, n, ...l); return k ? toUnit(get(d, `${bus.key}k${k}`)) : undefined; };
    if (REVERBS.includes(type)) effects.reverb ??= { type, level: amount(...LEVEL), time: amount('TIME') };
    else if (DELAYS.includes(type)) effects.delay ??= { type, level: amount(...LEVEL), time: amount('TIME', 'WINDOW'), feedback: amount('FEEDBACK') };
    else if (!effects.modulation) { effects.modulation = { type, level: amount(...LEVEL) ?? 1, rate: amount('RATE', 'SPEED'), depth: amount('DEPTH') }; if (/Chorus$/.test(type)) effects.chorus = { ...effects.modulation }; }
  }
  return { ...same.toCommon(d), effects };
}
function fromCommon(c, base) {
  const own = same.fromCommon(c, base), r = emptyReport(); if (own.report.mapped.length) return own;
  const d = T.init(), fx = c?.effects ?? {}, free = BUSES.slice(0, 4), wanted = [['modulation', fx.modulation ?? fx.chorus], ['delay', fx.delay], ['reverb', fx.reverb]].filter(([, e]) => e && (e.level ?? 1) > 0);
  for (const bus of BUSES) { writeParam(d, P(`${bus.key}fx`), 0); start(bus, d, 0); writeParam(d, P(`${bus.key}on`), 0); }
  for (const [what, e] of wanted) {
    const kind = what === 'modulation' ? effectKind(e.type ?? 'chorus') : what, word = String(e.type ?? '').toLowerCase(), bus = free.shift();
    const named = (name) => bus.list.findIndex((t) => t && EFFECTS[t][0].toLowerCase() === String(name).toLowerCase()), n = named(word) > 0 ? named(word) : named(KIND[kind] ?? '');
    if (n <= 0) { r.dropped.push(`effect ${e.type}`); free.unshift(bus); continue; }
    writeParam(d, P(`${bus.key}fx`), n); start(bus, d, n);
    const set = (v, ...l) => { const k = knobNamed(bus, n, ...l); if (k && Number.isFinite(v)) writeParam(d, P(`${bus.key}k${k}`), fromUnit(v)); };
    set(e.level, ...LEVEL); set(e.time, 'TIME', 'WINDOW'); set(e.feedback, 'FEEDBACK'); set(e.rate, 'RATE', 'SPEED'); set(e.depth, 'DEPTH'); r.approximated.push(what);
  }
  if (!wanted.length) r.dropped.push('a sound without effects: every bus is off');
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ patterns, mixer, looper
const BANKS = 'ABCDEFGHIJ', PADS = 16, patternName = (n) => `${BANKS[n >> 4]}${n % PADS + 1}`;
/** The speed of the looper in percent, from the code of the unit. */
const speedOf = (v) => 1 + Math.floor(v * 198 / 127);
const C = table([
  ['pattern', 'Pattern', 'Patterns', { options: Array.from({ length: BANKS.length * PADS }, (_, n) => [n, patternName(n)]) }, 0, 'Selects a pattern on the unit. A program change goes out on the channel of its bank.'],
  ['ch1', 'CH1 volume', 'Mixer', 127, 127, 'The volume of CH1 in DJ MODE.', { cc: 7, channel: 0 }],
  ['ch2', 'CH2 volume', 'Mixer', 127, 127, 'The volume of CH2 in DJ MODE.', { cc: 7, channel: 1 }],
  ['patVol', 'Pattern volume', 'Mixer', 127, 127, 'The volume of the patterns.', { cc: 7, channel: 2 }],
  ['fader', 'Crossfader', 'Mixer', 127, 64, 'Moves from CH1 to CH2 in DJ MODE.', { cc: 8, channel: 0 }],
  ['speed', 'Speed', 'Looper', 127, 64, 'The speed of the loop. It acts after it passes the speed that the unit has.', { cc: 90, channel: 0, format: (v) => `${speedOf(v)} %`, parse: (s) => { const n = numberOf(s); return n === null ? null : limit(Math.ceil((n - 1) * 127 / 198), 0, 127); } }],
]);
const fromC = new Map(C.params.filter((p) => p.cc !== undefined).map((p) => [`${p.channel} ${p.cc}`, p]));
const controlOut = (p, d) => { const v = readParam(d, p); return p.key === 'pattern' ? [0xc0 | v >> 4, v % PADS] : cc(p.channel, p.cc, v); };
const mixerOut = (d) => C.params.filter((p) => p.group === 'Mixer').map((p) => controlOut(p, d));
const press = (label, title, number, icon) => ({ label, title, sends: true, ...(icon ? { icon } : {}), run: async (api) => { await api.send(cc(0, number, 127)); return true; } });
const LOOPER = { 85: 'stop all', 86: 'reset speed', 87: 'delete', 88: 'REC', 89: 'RESAMPLE', 90: 'speed', 91: 'undo' };
const control = {
  ...controlObject(UNIT, C), key: 'control', page: 'Control', icon: '◎', label: 'Control', mainlib: false, generator: false, toCommon: undefined, fromCommon: undefined,
  layout: ['Patterns', 'Mixer', 'Looper'].map((group) => ({ group })),
  groupInfo: { Looper: { note: 'The buttons of this page work while the looper is open. Set "MARK Function" to Looper, then press [MARK] on the unit.' } },
  actions: [
    press('Loop record', 'Presses [REC] of the looper: starts to record, then plays the loop', 88), press('Loop overdub', 'Presses [RESAMPLE] of the looper: records on top of the loop', 89),
    press('Loop undo', 'Takes back the last recording of the looper. Click again to bring it back', 91), press('Reset speed', 'Sets the speed of the loop to 100 %', 86), press('Stop all', 'Stops all samples and the loop, as four quick presses of [EXIT]. The recorded loop is not deleted', 85), ...transport(UNIT),
  ],
  sendParam: (p, _v, d) => controlOut(p, d), toSyx: mixerOut, sendAll: { label: 'Send mixer', title: `Sends the volumes and the crossfader to the ${UNIT}`, memory: false, build: mixerOut },
  receive: (m, d) => {
    const s = m[0] & 0xf0, ch = m[0] & 15, out = Uint8Array.from(d);
    if (s === 0xc0 && ch < BANKS.length && m[1] < PADS) { const n = ch * PADS + m[1]; if (readParam(d, C.by.get('pattern')) === n) return null; writeParam(out, C.by.get('pattern'), n); return out; }
    const p = s === 0xb0 ? fromC.get(`${ch} ${m[1]}`) : null; if (!p || readParam(d, p) === m[2]) return null; writeParam(out, p, m[2]); return out;
  },
};

// ------------------------------------------------------------------ messages by name, the demo unit
const NOTE = 36;
/** The pad of a note in MIDI mode A: the lowest row of pads, 13-16, has the lowest notes. */
export const padOf = (channel, note) => (channel < BANKS.length && note >= NOTE && note < NOTE + PADS ? `${BANKS[channel]}${13 - ((note - NOTE) >> 2) * 4 + (note - NOTE) % 4}` : null);
function describe(m) {
  const s = m?.[0] & 0xf0, ch = m?.[0] & 15;
  if (s === 0xb0) {
    const p = at.get(`${ch} ${m[1]}`), c = fromC.get(`${ch} ${m[1]}`);
    if (p?.cc === SELECT_CC) return m[2] <= p.max ? `${UNIT} ${p.group}: ${formatParam(p, m[2])}` : null;
    if (p) return `${UNIT} ${p.group} ${p.how === 'switch' ? `switch: ${m[2] > 63 ? 'ON' : 'OFF'}` : `Ctrl ${p.knob}: ${m[2]}`}`;
    if (c) return `${UNIT} ${c.key === 'speed' ? 'looper speed' : c.label}: ${formatParam(c, m[2])}`;
    return ch === 0 && LOOPER[m[1]] ? `${UNIT} looper: ${LOOPER[m[1]]}` : null;
  }
  if (s === 0xc0) return ch < BANKS.length && m[1] < PADS ? `${UNIT} pattern ${patternName(ch * PADS + m[1])}` : null;
  if ((s === 0x90 || s === 0x80) && padOf(ch, m[1])) return `${UNIT} pad ${padOf(ch, m[1])} ${s === 0x90 && m[2] ? 'on' : 'off'}`;
  return null;
}
/** A unit in memory: the effect, switch and knobs of the buses, the mixer, the pattern and the pads. It has no answer to anything. */
function simulate() {
  const st = { bus: BUSES.map(() => ({ fx: 0, on: 0, knobs: KNOBS.map(() => 64) })), mixer: {}, pattern: null, held: new Set(), loop: [], running: false };
  return { state: st, handle(b) {
    if (b[0] === 0xfa || b[0] === 0xfb) st.running = true; if (b[0] === 0xfc) st.running = false; if (b[0] >= 0xf0) return null;
    const s = b[0] & 0xf0, ch = b[0] & 15, pad = padOf(ch, b[1]);
    if (s === 0x90 && b[2] && pad) st.held.add(pad); else if ((s === 0x80 || s === 0x90) && pad) st.held.delete(pad);
    if (s === 0xc0 && ch < BANKS.length && b[1] < PADS) st.pattern = patternName(ch * PADS + b[1]);
    if (s !== 0xb0) return null;
    const p = at.get(`${ch} ${b[1]}`), c = fromC.get(`${ch} ${b[1]}`);
    if (c) st.mixer[c.key] = b[2]; else if (ch === 0 && LOOPER[b[1]] && b[2] === 127) st.loop.push(LOOPER[b[1]]);
    if (!p) return null; const x = st.bus[ch];
    if (p.cc === SWITCH) x.on = Number(b[2] > 63); else if (p.knob) x.knobs[p.knob - 1] = b[2];
    else if (b[2] <= p.max) { x.fx = b[2]; if (effectAt(p.bus, b[2])) x.knobs = KNOBS.map((k) => firstOf(p.bus, b[2], k)); if (ch < 2) x.on = Number(b[2] > 0); }
    return null;
  } };
}

const effects = controlObject(UNIT, T, {
  key: 'effects', page: 'Effects', icon: '◆', label: 'Effects', sections: BUSES.map(({ key, label }) => ({ key, label })), sectionLabel: 'Bus', layout: BUSES.map(({ label }) => ({ group: label })),
  note: 'Click Send all first: the unit cannot send the effects it has now. Each bus has its own MIDI channel, 1-5.',
  sendParam, receive, toSyx: whole, sendAll: { label: 'Send all', title: `Sends the effects of all buses to the ${UNIT}`, memory: false, build: whole },
  generator: { parts: BUSES.map(({ key, label }) => ({ key, label, sections: [key] })) }, toCommon, fromCommon,
});
const MIDI = 'Hold [SHIFT], press pad [13], select SYSTEM, turn [CTRL 3] to MIDI', base = airDef({ unit: UNIT, pages: [effects, control] });
export default {
  ...base, simulate, describe, noSysex: true, sds: false, controllers: false,
  link: (ports) => ({ ...base.link(ports), can: ['cc', 'notes', 'pc', 'bend'], note: `The ${UNIT} takes notes for its pads, controllers for its effects and program changes for its patterns. Its MIDI channels are fixed. Samples and projects stay on the unit.` }),
  linkNeeds: { sysex: `System Exclusive, which the ${UNIT} does not have`, reply: `messages to read its memories, which the ${UNIT} does not have` },
  neverCC: [87], // deletes the recorded loop
  gapAfter: (b) => ((b[0] & 0xf0) === 0xb0 && b[1] === SELECT_CC ? SELECT_PAUSE : 0),
  coverage: 'Edits the effects of all five buses, pattern select, DJ volumes and looper. Not covered: samples, projects and other settings. The unit has no MIDI messages for them. Checked with the readable half of its OS 5.52, not on hardware.',
  ports: { input: /SP-?404 ?MK ?(II|2)/i, output: /SP-?404 ?MK ?(II|2)/i },
  unitSetup: [
    { name: 'MIDI Mode', value: 'A', where: MIDI, need: 'notes for the pads.', required: true, more: 'With mode B, two channels play all ten banks.' },
    { name: 'PC Rx', value: 'ON', where: MIDI, need: 'pattern select.' },
    { name: 'MIDI Sync', value: 'Auto, or the connection that you use', where: MIDI, need: 'Play and Stop.' },
    { name: 'MARK Function', value: 'Looper', where: 'Hold [SHIFT], press pad [13], select SYSTEM', need: 'the looper buttons.', more: 'Then press [MARK] to open the looper.' },
  ],
  midiNotes: ['Channels 1-10 play the pads of banks A-J with notes 36 to 51. Note 36 is pad 13, note 51 is pad 4.', 'Channel 11 plays the Vocoder of INPUT FX. Channel 16 plays the last pad in semitones.', 'The knobs send controllers from some screens only.'],
  _test: { BUSES, T, C, firstOf, viewOf, knobOf, KNOB_CC },
};
