// Moog Mother-32 (firmware 2.0.1): one oscillator, a filter and a sequencer of 64 patterns with 32 steps. MIDI IN only.
// What it takes over MIDI, read in its firmware and run there (docs/devices/moog-mother-32.md):
// - controllers: 1, 2, 4, 7 values for the ASSIGN output, 5 glide time, 65 glide, 64 sustain, 120 / 123 notes off, RPN 0 bend range;
// - program change 1-64 a pattern, 71-86 what the ASSIGN output gives (the numbers as sent: 0 and the others do nothing);
// - notes: played; transpose a running pattern; go into a pattern step by step while the unit records; pitch bend, channel pressure, clock,
//   start, continue, stop, song position.
// Its SysEx (F0 04 14 <type> F7) is for service only and has no pattern data. Never send it: 00 firmware, 07, 10, 11 erases the firmware,
// 12 overwrites the memory, 13 starting values, 15 unknown (panel), 17 empties all 64 patterns.
import { noteName } from '../../core/music.js';
import { downloadBlob, pickFiles } from '../../core/ui/dom.js';
import { isSmf, smfNotes, smfTempo, writeSmf } from '../../core/midi/smf.js';

const range = (n) => Array.from({ length: n }, (_, i) => i), clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const ch = (ctx) => (ctx?.channel ?? 0) & 15, cc = (ctx, n, v) => [0xb0 | ch(ctx), n, v];

// ------------------------------------------------------------------ controls
const volts = { control: 'knob', min: 0, max: 127, format: (v) => `${((v * 10) / 127 - 5).toFixed(2)} V`, parse: (t) => { const x = parseFloat(String(t).replace(',', '.')); return Number.isFinite(x) ? clamp(Math.round(((x + 5) * 127) / 10), 0, 127) : null; } };
const onOff = { options: [[0, 'Off'], [127, 'On']], control: 'switch' };
const CONTROLS = [
  ...[1, 2, 4, 7].map((n) => ({ key: `cc${n}`, cc: n, group: 'ASSIGN output', label: `Value of CC ${n}`, help: `Voltage at the ASSIGN output when it gives MIDI CC ${n} (Settings page). CC ${n}`, ...volts })),
  { key: 'glide', cc: 5, group: 'Playing', label: 'Glide time', control: 'knob', min: 0, max: 127, help: 'From none to about 1 second. Takes the place of the GLIDE knob until the knob is turned. CC 5' },
  { key: 'glideOn', cc: 65, group: 'Playing', label: 'Glide', ...onOff, help: 'CC 65' },
  { key: 'sustain', cc: 64, group: 'Playing', label: 'Sustain', ...onOff, help: 'Holds the note after its key is up. CC 64' },
].map((p, i) => ({ ...p, offset: i }));
const initControls = () => Uint8Array.from([64, 64, 64, 64, 0, 0, 0]);

// ------------------------------------------------------------------ settings that MIDI reaches; the unit keeps both
const SOURCES = ['Accent', 'Clock', 'Clock / 2', 'Clock / 4', 'Step ramp', 'Step saw', 'Step triangle', 'Step random', 'Step 1 trigger', 'MIDI velocity', 'MIDI channel pressure', 'MIDI pitch bend', 'MIDI CC 1', 'MIDI CC 2', 'MIDI CC 4', 'MIDI CC 7'];
const PC_ASSIGN = 71;
const bendRange = (ctx, v) => [cc(ctx, 101, 0), cc(ctx, 100, 0), cc(ctx, 6, v), cc(ctx, 101, 127), cc(ctx, 100, 127)];
const SETTINGS = [
  { key: 'assign', group: 'Settings', label: 'ASSIGN output', offset: 0, options: SOURCES.map((s, i) => [i, `${i + 1} ${s}`]), control: 'list', help: `What the ASSIGN jack gives. Program changes ${PC_ASSIGN} to ${PC_ASSIGN + 15}` },
  { key: 'bend', group: 'Settings', label: 'Pitch bend range', offset: 1, options: range(13).map((i) => [i, i ? `${i} semitone${i > 1 ? 's' : ''}` : 'Off']), control: 'list', help: 'Not in the manual: RPN 0' },
];
const sendSetting = (p, v, ctx) => (p.key === 'assign' ? [[0xc0 | ch(ctx), PC_ASSIGN + v]] : bendRange(ctx, v));

// ------------------------------------------------------------------ a pattern: the last step, then note (255 a rest) and marks for 32 steps
export const STEPS = 32, REST = 255, SIZE = 1 + 2 * STEPS;
const ACCENT = 1, TIE = 2, TOP = 120, HIGH = 120, LOW = 64; // an accent comes from a velocity over 96
export const initPattern = () => { const d = new Uint8Array(SIZE); d[0] = 15; for (const s of range(STEPS)) d[1 + 2 * s] = 48; return d; };
const noteOf = (d, s) => d[1 + 2 * s], marks = (d, s) => d[2 + 2 * s];
/** A step can only be tied to a note right before it. */
const canTie = (d, s) => s > 0 && noteOf(d, s) !== REST && noteOf(d, s - 1) !== REST;
const mark = (s, bit) => ({ options: [[0, 'Off'], [1, 'On']], offset: 2 + 2 * s, get: (d) => (marks(d, s) & bit ? 1 : 0), set: (d, v) => { d[2 + 2 * s] = v ? marks(d, s) | bit : marks(d, s) & ~bit; } });
const SEMI = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
const parseNote = (t) => {
  const s = String(t).trim(); if (/^(rest|off|-+)?$/i.test(s)) return -1;
  const m = /^([a-g])(#|b)?(-?\d)$/i.exec(s), v = m ? SEMI[m[1].toLowerCase()] + (m[2] === '#' ? 1 : m[2] ? -1 : 0) + 12 * (Number(m[3]) + 1) : /^\d+$/.test(s) ? Number(s) : null;
  return v === null ? null : clamp(v, 0, TOP);
};
const PATTERN = [
  { key: 'length', group: 'Steps', label: 'Last step', offset: 0, options: range(STEPS).map((i) => [i, String(i + 1)]), control: 'list', help: 'The unit plays up to this step' },
  ...range(STEPS).flatMap((s) => [
    { key: `note${s + 1}`, label: `Step ${s + 1} Note`, offset: 1 + 2 * s, min: -1, max: TOP, control: 'knob', get: (d) => (noteOf(d, s) === REST ? -1 : noteOf(d, s)), set: (d, v) => { d[1 + 2 * s] = v < 0 ? REST : v; }, format: (v) => (v < 0 ? 'Rest' : noteName(v)), parse: parseNote, relayout: true },
    { key: `accent${s + 1}`, label: `Step ${s + 1} Accent`, ...mark(s, ACCENT), dynamic: (d) => ({ hidden: noteOf(d, s) === REST }) },
    { key: `tie${s + 1}`, label: `Step ${s + 1} Tie`, ...mark(s, TIE), dynamic: (d) => ({ hidden: !canTie(d, s) }) },
  ].map((p) => ({ ...p, group: 'Steps', send: () => null }))),
];
/** What enters the pattern while the unit records: {notes: messages} and {rests: how often to press REST}, in order. */
export function takes(d, ctx) {
  const out = [], put = (kind, x) => { const last = out.at(-1); if (last?.[kind] !== undefined) last[kind] = kind === 'rests' ? last.rests + 1 : [...last.notes, ...x]; else out.push({ [kind]: kind === 'rests' ? 1 : x }); };
  const on = 0x90 | ch(ctx), off = (n) => [0x80 | ch(ctx), n, 0];
  for (let s = 0, held = null; s <= d[0]; s++) {
    const n = noteOf(d, s); if (n === REST) { put('rests'); continue; }
    const tied = canTie(d, s) && marks(d, s) & TIE, more = s < d[0] && canTie(d, s + 1) && marks(d, s + 1) & TIE;
    put('notes', [[on, n, marks(d, s) & ACCENT ? HIGH : LOW], ...(tied ? [off(held)] : []), ...(more ? [] : [off(n)])]); held = n;
  }
  return out;
}
const PREPARE = 'Do this on the unit first: 1. Stop the sequencer. 2. SHIFT + KB: keyboard mode. 3. SHIFT + RESET + PATTERN: empty the pattern (changes that you did not save are lost). 4. SHIFT + REC: record. The notes then go in step by step, and you hear them.';
const FINISH = 'Press RUN/STOP to end the recording. To keep the pattern, save it on the unit: hold SHIFT + RUN/STOP for one second.';
async function record(api) {
  if (!api.needsConnection()) return false;
  const list = takes(api.data, api.ctx);
  if (!(await api.confirm('Record into the unit', PREPARE, 'It records: send'))) return false;
  for (const x of list) {
    if (x.notes) api.send(x.notes);
    else if (!(await api.confirm('Rest', `Press HOLD (REST) on the unit ${x.rests === 1 ? 'once' : `${x.rests} times`}, then go on.`, 'Go on'))) { api.toast('Stopped. The pattern in the unit has only the first steps.', 'warn'); return false; }
  }
  api.toast(FINISH, 'good', 15000); return true;
}
// ---- as a MIDI file: 1/16 steps, a tie is a note that goes on into the next one
const PPQ = 96, STEP = PPQ / 4;
export function patternToMidi(d) {
  const events = [];
  for (const s of range(d[0] + 1)) {
    const n = noteOf(d, s); if (n === REST) continue;
    const more = s < d[0] && canTie(d, s + 1) && marks(d, s + 1) & TIE;
    events.push({ tick: s * STEP, bytes: [0x90, n, marks(d, s) & ACCENT ? HIGH : LOW] }, { tick: s * STEP + (more ? STEP + 2 : STEP / 2), bytes: [0x80, n, 0] });
  }
  return writeSmf({ ppq: PPQ, tracks: [{ name: 'Mother-32', events, end: (d[0] + 1) * STEP }] });
}
/** The first 32 steps of 1/16 in a MIDI file, or null without a note. The highest note of a step counts. */
export function patternFromMidi(bytes) {
  if (!isSmf(bytes)) return null;
  const step = (smfTempo(bytes) ?? 500000) / 4e6, notes = [], open = new Map(), d = initPattern();
  for (const e of smfNotes(bytes)) {
    const k = `${e.channel}:${e.note}`;
    if (e.on) { const n = { note: e.note, velocity: e.velocity, at: e.time / step, end: e.time / step }; open.set(k, [...(open.get(k) ?? []), n]); notes.push(n); } else { const n = open.get(k)?.shift(); if (n) n.end = e.time / step; }
  }
  const at = notes.map((n) => ({ ...n, step: Math.round(n.at) })).filter((n) => n.step < STEPS && n.note <= TOP); if (!at.length) return null;
  for (const s of range(STEPS)) d[1 + 2 * s] = REST;
  for (const n of at.sort((a, b) => a.step - b.step || a.note - b.note)) {
    d[1 + 2 * n.step] = n.note; d[2 + 2 * n.step] = (n.velocity > 96 ? ACCENT : 0) | (at.some((x) => x.step === n.step - 1 && x.end > n.at + 0.01) ? TIE : 0);
  }
  d[0] = at.at(-1).step; for (const s of range(STEPS)) if (s > d[0]) d[1 + 2 * s] = 48;
  return d;
}

// ------------------------------------------------------------------ demo mode: a unit that records all the time
function simulate() {
  const st = { controls: initControls(), assign: 1, bend: 12, pattern: 0, run: false, rec: true, steps: [], held: [], rpn: [127, 127], transpose: 0 };
  return { state: st, handle(m) {
    if (m[0] === 0xfa || m[0] === 0xfb) st.run = true; if (m[0] === 0xfc) st.run = false;
    const kind = m[0] & 0xf0; if (kind === 0xf0) return [];
    if (kind === 0xc0) { if (m[1] >= 1 && m[1] <= 64) st.pattern = m[1] - 1; else if (m[1] >= PC_ASSIGN && m[1] < PC_ASSIGN + 16) st.assign = m[1] - PC_ASSIGN; }
    if (kind === 0xb0) {
      const p = CONTROLS.find((x) => x.cc === m[1]); if (p) st.controls[p.offset] = p.options ? (m[2] > 63 ? 127 : 0) : m[2];
      if (m[1] === 101) st.rpn[0] = m[2]; if (m[1] === 100) st.rpn[1] = m[2]; if (m[1] === 6 && !st.rpn[0] && !st.rpn[1] && m[2] < 13) st.bend = m[2]; if (m[1] === 120 || m[1] === 123) st.held = [];
    }
    if (kind === 0x90 && m[2]) {
      if (st.run) st.transpose = m[1] - 48; else if (st.rec) { const tie = st.held.length > 0; if (tie) st.steps.at(-1).gate = 8; st.steps.push({ note: m[1], accent: m[2] > 96, tie, gate: 4 }); }
      st.held.push(m[1]);
    } else if (kind === 0x80 || kind === 0x90) { const i = st.held.indexOf(m[1]); if (i >= 0) st.held.splice(i, 1); }
    return [];
  } };
}

const play = (label, title, b) => ({ label, title, sends: false, run: async (api) => { if (api.needsConnection()) await api.send([b]); return false; } });
const layoutOf = (params) => [...new Set(params.map((p) => p.group))].map((group) => ({ group }));
const patternName = (bank, i) => `Bank ${bank + 1}, pattern ${i + 1}`;
export default {
  coverage: 'Edits a pattern of 32 steps (notes, rests, accents, ties) and plays it into the unit while it records; chooses the 64 patterns; sets the ASSIGN output and the bend range; moves glide, sustain and the four voltages, for firmware 2.0.1. The unit has a MIDI IN only and sends nothing back: no pattern can be read. Its knobs, and the ratchet, gate length and swing of a pattern, do not use MIDI.',
  identity: false, deviceId: false, noSysex: true,
  simulate,
  ports: { output: /mother.?32/i },
  link: () => ({ key: 'din', label: 'MIDI IN', short: 'MIDI IN', can: ['cc', 'pc', 'notes', 'bend'], note: 'The unit has a MIDI IN only: the editor sends, nothing comes back.' }),
  linkNeeds: { reply: 'a MIDI OUT, which the Mother-32 does not have', sysex: 'SysEx data, which the Mother-32 does not have' },
  minGap: 2,
  unitSetup: [
    { name: 'MIDI channel', value: 'As the channel of this editor', where: 'Setup mode (SHIFT + RESET + SET END + step 8), page 2', need: 'everything the editor sends.', required: true, more: 'Moog delivers it on channel 1. Steps 1-8 are channels 1-8; SHIFT with a step is 9-16.' },
    { name: 'Follow MIDI Start Stop', value: 'On', where: 'Setup mode, page 8, step 2', need: 'Start, Continue and Stop of the editor.', more: 'Moog delivers it On.' },
  ],
  recognise: () => false, isOwn: () => false,
  describe: (raw) => {
    const kind = (raw?.[0] ?? 0) & 0xf0;
    if (kind === 0xc0) return raw[1] >= 1 && raw[1] <= 64 ? `Mother-32 ${patternName((raw[1] - 1) >> 3, (raw[1] - 1) & 7).toLowerCase()}` : raw[1] >= PC_ASSIGN && raw[1] < PC_ASSIGN + 16 ? `Mother-32 ASSIGN output: ${SOURCES[raw[1] - PC_ASSIGN]}` : null;
    if (kind !== 0xb0) return null;
    const p = CONTROLS.find((x) => x.cc === raw[1]); return p ? `Mother-32 ${p.label}: ${raw[2]}` : null;
  },
  objects: [
    {
      key: 'pattern', page: 'Pattern', icon: '▦', label: 'Pattern', size: SIZE, init: initPattern, params: PATTERN, cols: 3, mainlib: false, notLive: true, autoLoad: false, name: () => '',
      layout: [{ group: 'Steps', wide: true }],
      groupInfo: { Steps: { note: 'Up to 32 steps. The lowest Note is a rest.', steps: { end: (d) => d[0] + 1, zero: { Note: -1 }, height: 70, hints: { Accent: 'The unit plays the step louder and brighter', Tie: 'The step before is held into this one, and the pitch glides to it with the time of the GLIDE knob' } } } },
      note: 'The unit cannot send or load a pattern as data. It takes one as played notes while it records. GATE LENGTH on the unit sets the length of the steps. Ratchet and swing are set on the unit.',
      actions: [
        { label: 'Record into the unit', title: 'Play this pattern into the unit, step by step', sends: true, needs: 'notes', run: record },
        { label: 'Open a MIDI file', title: 'The first 32 steps of 1/16 notes, into the editor', run: async (api) => {
          const [file] = await pickFiles('.mid,.midi'); if (!file) return false;
          const d = patternFromMidi(new Uint8Array(await file.arrayBuffer())); if (!d) throw new Error(`${file.name} has no notes in its first 32 steps.`);
          api.setData(d); api.toast(`${d[0] + 1} steps are in the editor.`, 'info'); return false;
        } },
        { label: 'Save as a MIDI file', title: 'One step is a 1/16 note', run: async (api) => { downloadBlob(patternToMidi(api.data), 'mother-32-pattern.mid', 'audio/midi'); return false; } },
        { label: 'Init', title: '16 steps with one note', run: (api) => { api.setData(initPattern()); return false; } },
      ],
      slots: { label: 'Patterns of the unit', banks: range(8).map((b) => [b, `Bank ${b + 1}`]), count: 8, slotLabel: (_b, i) => `Pattern ${i + 1}`, writable: () => false, recallNeeds: 'pc', recall: (bank, i, ctx) => [[0xc0 | ch(ctx), bank * 8 + i + 1]] },
    },
    {
      key: 'controls', page: 'Controls', icon: '◉', label: 'Controls', size: CONTROLS.length, init: initControls, params: CONTROLS, cols: 3, mainlib: false, layout: layoutOf(CONTROLS), name: () => '',
      note: 'The unit cannot tell where its knobs stand: a value is right once you move it here.',
      sendParam: (p, v, _d, ctx) => cc(ctx, p.cc, v),
      sendAll: { label: 'Send all', title: 'All values of this page (not stored)', memory: false, needs: 'cc', build: (d, ctx) => CONTROLS.map((p) => cc(ctx, p.cc, d[p.offset])) },
      actions: [
        play('Start', 'Run the pattern from step 1 (MIDI Start)', 0xfa), play('Continue', 'Go on where it stopped (MIDI Continue)', 0xfb), play('Stop', 'MIDI Stop', 0xfc),
        { label: 'Transpose', title: 'Move the pattern that runs', sends: false, run: async (api) => {
          const x = await api.form('Transpose the running pattern', [{ key: 'by', label: 'By', type: 'select', value: '0', options: range(49).map((i) => { const v = 24 - i; return { value: String(v), label: v ? `${v > 0 ? '+' : ''}${v} semitones` : 'As written' }; }) }], 'Transpose', 'The unit does not store it. When the sequencer does not run, the unit plays a note instead.');
          if (!x || !api.needsConnection()) return false;
          const n = 48 + Number(x.by); api.send([[0x90 | ch(api.ctx), n, LOW], [0x80 | ch(api.ctx), n, 0]]); return false;
        } },
        { label: 'All notes off', title: 'Stop a note that hangs (controller 123)', sends: false, run: async (api) => { api.send([cc(api.ctx, 123, 0)]); return false; } },
      ],
    },
    {
      key: 'global', page: 'Settings', icon: '⚙', label: 'Settings', size: 2, init: () => Uint8Array.from([1, 12]), params: SETTINGS, cols: 3, mainlib: false, layout: layoutOf(SETTINGS), name: () => '',
      note: 'The unit keeps both and cannot tell what it has: this page starts with what Moog delivers. The other settings are in the Setup mode of the unit.',
      sendParam: (p, v, _d, ctx) => sendSetting(p, v, ctx),
      sendAll: { label: 'Send to the unit', title: 'The unit keeps both settings', memory: true, needs: 'cc', build: (d, ctx) => SETTINGS.flatMap((p) => sendSetting(p, d[p.offset], ctx)) },
    },
  ],
};
export const internals = { CONTROLS, SETTINGS, PATTERN, SOURCES };
