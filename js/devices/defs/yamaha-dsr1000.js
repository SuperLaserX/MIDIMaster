// Yamaha DSR-1000 (1987): a PortaTone keyboard with a 4-operator FM synthesizer, 40 user voices beside 60 presets, 16 user
// accompaniment patterns and a sequencer. From its own program (HD63B01Y), run in an emulator (tools/yamaha/dsr1000_emu.mjs), and its
// manual; docs/devices/yamaha-dsr1000.md. Not the DSR-2000: that is another program with more settings.
//
// Over MIDI the unit takes a voice, a pattern, the sequencer or its panel settings at any time and answers nothing; it sends them from its
// panel only (yamaha-dsr1000-format.js). It has no edit buffer over MIDI: a voice is heard from its user memory, chosen by a program change.
import { emptyReport, COMMON_MODEL } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes } from './translate-helpers.js';
import { ALGORITHMS4, eg4Graph } from './yamaha-dx4.js';
import { algorithmCard, algorithmGallery } from './yamaha-dx-draw.js';
import { voiceGenerator } from './yamaha-dx-voice.js';
import { withFirmware } from './firmware-presets.js';
import * as M from './yamaha-dsr1000-format.js';
import * as V from './yamaha-dsr1000-voice.js';
import * as S from './yamaha-dsr1000-memory.js';
import * as Q from './yamaha-dsr1000-sequence.js';
import { PRESETS, RHYTHMS } from './yamaha-dsr1000-data.js';
import { keepOf, keepReads } from '../generic/groove/keep.js';

const { seq, two, KINDS } = M, { stateOf } = S, { fw } = V;
const NAME = 'DSR-1000', ID = 'yamaha-dsr1000', FAMILY = 'yamaha-dsr1000';
const chOf = (ctx) => (ctx?.channel ?? 0) & 15;
const pc = (ctx, n) => [0xc0 | chOf(ctx), n];
const opts = (l) => l.map((t, i) => [i, t]);
const clock = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
/** What to press for each dump, and how long it takes. */
const DUMPS = {
  voices: { key: 11, word: 'user voices', seconds: 4 },
  all: { key: 12, word: 'whole memory', seconds: 13 },
  panel: { key: 10, word: 'panel settings', seconds: 0 },
};
export const dumpSteps = (what) => `hold MIDI MODE and press rhythm selector ${DUMPS[what].key}`;
const placeText = (kind, i) => (kind === 'voice' ? `user voice ${two(i)}` : kind === 'pattern' ? `pattern B${i + 1}` : 'the sequencer');

// ------------------------------------------------------------------ reading: the unit sends when its panel says so
const redraw = (g) => { g.emit?.('names', 'voice'); g.emit?.('names', 'pattern'); g.emit?.('groove-batch', { reload: true }); };
function listen(api, what) {
  const st = stateOf(api.g);
  if (st.waiting && st.waiting.what !== what) return Promise.reject(new Error(`The editor still waits for the ${DUMPS[st.waiting.what].word}: ${dumpSteps(st.waiting.what)}.`));
  if (!st.waiting) st.waiting = { what, done: hear(api, what).finally(() => { st.waiting = null; }) };
  return st.waiting.done;
}
function hear(api, what, first = 120000) {
  const tr = api.g?.transport, D = DUMPS[what], st = stateOf(api.g);
  if (!tr?.on) return Promise.reject(new Error('No MIDI input is open.'));
  api.toast?.(`On the ${NAME}: ${dumpSteps(what)}.${D.seconds ? ` It sends for ${D.seconds} seconds.` : ''}`, 'info', 15000);
  return new Promise((resolve, reject) => {
    let off = null;
    const end = (f, x) => { clearTimeout(timer); off?.(); f(x); };
    const timer = setTimeout(() => end(reject, new Error(`Nothing arrived. On the ${NAME}: ${dumpSteps(what)}.`)), first);
    off = tr.on('sysex', (raw) => {
      if (what === 'panel') { const d = M.parsePanel(raw); if (d) end(resolve, d); return; }
      const m = M.parse(raw);
      if (!m) return;
      const n = { voice: 0, pattern: 0, sequence: 0 };
      for (const b of m.blocks) n[b.kind]++;
      if (!m.ok || n.voice < M.VOICES || (what === 'all' && (n.pattern < M.PATTERNS || !n.sequence))) { end(reject, new Error(`The ${D.word} arrived incomplete. Nothing was changed. Send it again.`)); return; }
      S.take(st, m.blocks); redraw(api.g); end(resolve, st);
    });
    if (tr.sim?.panel && typeof tr._reply === 'function') tr.sim.panel(what).forEach((m) => tr._reply(m, 250)); // demo mode: as if the keys were pressed
  });
}
/** The copy of the memory stays when the device is opened again (groove/keep.js): the unit sends it from its panel only. */
function mem(g) {
  const st = stateOf(g), K = keepOf(g), was = K.data.memory;
  if (was === st) return st;
  if (was) { if (!st.at) Object.assign(st, { voice: was.voice, pattern: was.pattern, sequence: was.sequence, at: was.at, old: true }); }
  else if (st.bound) Object.assign(st, { voice: new Map(), pattern: new Map(), sequence: null, at: 0 }); // (another connection)
  st.bound = true; K.data.memory = st;
  return st;
}
const have = (st, kind) => (kind === 'sequence' ? !!st.sequence : st[kind].size === KINDS[kind].count);
const need = async (api, kind) => { const st = mem(api.g); return have(st, kind) ? st : listen(api, kind === 'voice' ? 'voices' : 'all'); };
/** A stored item is in the editor's copy too; the message for the unit. */
const put = (st, kind, i, d) => { const b = Uint8Array.from(d); if (kind === 'sequence') st.sequence = b; else st[kind].set(i, b); return M.message(kind, i, b); };
const readAction = (kind, label) => ({
  label, title: `Read it as the ${NAME} holds it now (${dumpSteps(kind === 'voice' ? 'voices' : 'all')})`, needs: 'reply',
  run: async (api) => { await listen(api, kind === 'voice' ? 'voices' : 'all'); api.toast('Read.', 'good', 2500); api.refresh?.(); },
});

/** Slots of a kind: the shared half of the voice and pattern pages. */
const memorySlots = (kind, word) => ({
  names: (_b, ctx) => { const m = stateOf(ctx)[kind]; return m.size ? seq(KINDS[kind].count, (i) => (m.has(i) ? word(m.get(i)) : '')) : null; },
  namesOnOpen: false, needs: 'reply', storeNeeds: 'sysex', name: word,
  scanBank: async (api, _b, onName) => { await listen(api, kind === 'voice' ? 'voices' : 'all'); stateOf(api.g)[kind].forEach((d, i) => onName(i, word(d))); },
  scanNote: () => `After this, on the ${NAME}: ${dumpSteps(kind === 'voice' ? 'voices' : 'all')}. It takes ${DUMPS[kind === 'voice' ? 'voices' : 'all'].seconds} seconds.`,
  storeQuestion: (_b, i, ctx) => { const st = stateOf(ctx); return `Store into ${placeText(kind, i)}? This replaces ${st[kind].has(i) ? `"${word(st[kind].get(i))}"` : 'what is there'}${st.at && st[kind].has(i) ? ` (read at ${clock(st.at)})` : ''}.`; },
});
/** Objects of another kind than a sound: they come back whole, nothing else becomes one. */
const native = (kind, field, size, start, what) => ({
  toCommon: (d) => ({ model: COMMON_MODEL, kind, name: '', extra: { family: `${FAMILY}-${field}`, model: FAMILY, [field]: toBase64(d), match: hashBytes(d) } }),
  fromCommon: (c, base) => {
    const r = emptyReport(), d = c?.extra?.family === `${FAMILY}-${field}` && c.extra[field] ? fromBase64(c.extra[field]) : null;
    if (d?.length === size) { r.mapped.push('all of it (its voices are numbers: they play what the unit has there)'); return { data: d, report: r }; }
    r.dropped.push(`${what} of another model`);
    return { data: Uint8Array.from(base?.length === size ? base : start()), report: r };
  },
});

// ------------------------------------------------------------------ voices
const SCRATCH = 39;
const scratch = `user voice ${SCRATCH}`;
const audition = (d, ctx) => [M.message('voice', SCRATCH, V.tidyVoice(d)), pc(ctx, SCRATCH)];
const HEAR = `The ${NAME} has no edit buffer over MIDI. Every change here goes into ${scratch} and plays from there.`;
async function hearOn(api) {
  const st = stateOf(api.g);
  if (!(await api.confirm('Hear edits', `${HEAR} What it holds now comes back when you stop. Stop before you close the browser, or the last edit stays there.${st.voice.has(SCRATCH) ? '' : ` It has to send its voices once first: ${dumpSteps('voices')}.`}`, 'Start'))) return;
  await need(api, 'voice');
  st.hear = true; st.kept = st.voice.get(SCRATCH);
  api.g.leaveGuards?.set('dsr1000-voice', { asks: () => st.hear, ask: async () => { hearOff(api); return true; } });
  api.send(audition(api.g.objectData?.voice ?? api.data, api.g.ctx));
  api.refresh?.();
}
function hearOff(api) {
  const st = stateOf(api.g);
  st.hear = false; api.g.leaveGuards?.delete('dsr1000-voice');
  api.send(audition(st.voice.get(SCRATCH) ?? st.kept, api.g.ctx));
  api.toast(`${scratch[0].toUpperCase()}${scratch.slice(1)} is as it was.`, 'good', 3000);
  api.refresh?.();
}
const opLevel = (d, op) => 1 - (d[5 + V.slotOf(op)] & 127) / 127;
const ALG_NOTE = 'The four operators and how they connect: carriers on the output line, the others modulate the operator below them; the accent loop is OP4\'s feedback.';
const groupInfo = {
  [V.G.alg]: { wide: true, note: ALG_NOTE, draw: ({ data }) => algorithmCard({ algorithms: ALGORITHMS4, current: data[0] & 7, level: (op) => opLevel(data, op) }) },
  [V.G.tone]: { note: 'The settings of the unit\'s VOICE DATA panel, 1 to 8 as its lamps.' },
  [V.G.from]: { note: 'The unit works out the panel\'s settings from this preset.' },
  [V.G.peg]: { note: 'The pitch goes from Start to Level 1, then to Level 2.' },
  [V.G.steps]: { note: 'What the unit keeps beside the panel\'s settings.' },
};
for (const op of [1, 2, 3, 4]) {
  const i = V.slotOf(op);
  groupInfo[`OP${op} EG`] = { envelope: false, draw: ({ data }) => { const [ar, d1r, d2r, sl, rr] = [data[9 + i] & 31, data[13 + i] & 31, data[17 + i] & 31, data[21 + i] >> 4, data[21 + i] & 15]; return eg4Graph({ ar, d1r, d1l: 15 - sl, d2r, rr }, `AR ${ar}  D1R ${d1r}  D1L ${sl}  D2R ${d2r}  RR ${rr}`); } };
  groupInfo[`OP${op} Brilliance and Decay`] = { note: 'How this operator follows Brilliance and Decay.' };
}
const voiceSlots = memorySlots('voice', V.voiceWord);
const voice = {
  key: 'voice', page: 'Voice', icon: '◆', label: 'Voice', size: M.VOICE, init: V.initVoice, params: V.PARAMS, cols: 2, autoLoad: false, name: () => '',
  sections: [{ key: 'panel', label: 'Panel' }, { key: 'fm', label: 'FM' }, ...[1, 2, 3, 4].map((op) => ({ key: `op${op}`, label: `OP${op}` }))],
  layout: [V.G.tone, V.G.env, V.G.vib, V.G.play, V.G.from, V.G.alg, V.G.lfo, V.G.peg, V.G.steps, ...[1, 2, 3, 4].flatMap((op) => ['Frequency', 'Level', 'EG', 'Key scaling', 'Brilliance and Decay'].map((x) => `OP${op} ${x}`))].map((group) => ({ group, ...(group === V.G.alg ? { wide: true } : {}) })),
  groupInfo,
  galleries: [algorithmGallery({ algorithms: ALGORITHMS4, param: 'alg', level: opLevel, note: `${ALG_NOTE} Shading: the voice's levels.` })],
  note: `Store keeps a voice in user voice 00-39. Hear edits plays every change through ${scratch} and puts that back afterwards. The unit has no names for voices.`,
  sendParam: (_p, _v, d, ctx) => (stateOf(ctx).hear ? audition(d, ctx) : null),
  sendAll: { memory: true, label: `Send to ${SCRATCH}`, title: `Put the voice into ${scratch} and select it`, build: (d, ctx) => { const st = stateOf(ctx); if (!st.hear) st.voice.set(SCRATCH, V.tidyVoice(d)); return audition(d, ctx); } },
  toSyx: (d) => M.message('voice', SCRATCH, V.tidyVoice(d)),
  fromSyx: (msgs) => { for (const r of msgs) { const b = M.parse(r)?.blocks.find((x) => x.kind === 'voice'); if (b) return b.data; } return null; },
  actions: [
    readAction('voice', 'Read voices'),
    { label: 'Hear edits', title: `Play every change at once, through ${scratch}`, needs: 'sysex', available: (g) => !stateOf(g).hear, run: hearOn },
    { label: 'Stop hearing edits', title: `Put ${scratch} back as it was`, needs: 'sysex', available: (g) => stateOf(g).hear, run: async (api) => hearOff(api) },
  ],
  slots: {
    ...voiceSlots,
    label: 'Voices', banks: [['u', 'User 00-39'], ['p', 'Presets 40-99']], count: (b) => (b === 'u' ? M.VOICES : PRESETS.length), slotLabel: (b, i) => (b === 'u' ? two(i) : String(V.FIRST_PRESET + i)),
    names: (b, ctx) => (b === 'p' ? PRESETS : voiceSlots.names(b, ctx)),
    scannable: (b) => b === 'u', writable: (b) => b === 'u', readable: (b) => b === 'u' || !!fw.whole(),
    fetch: async (api, b, i) => {
      if (b === 'u') return Uint8Array.from((await need(api, 'voice')).voice.get(i));
      const d = V.presetVoice(V.FIRST_PRESET + i);
      if (!d) throw new Error(`The ${NAME} does not send its presets. Load them from a copy of its firmware first (Load from firmware), or store the preset into a user voice at the unit.`);
      return d;
    },
    recall: (b, i, ctx) => pc(ctx, b === 'u' ? i : V.FIRST_PRESET + i),
    store: (_b, i, ctx, d) => put(stateOf(ctx), 'voice', i, V.tidyVoice(d)),
    note: (b) => (b === 'u' ? `Play selects the voice as the upper voice. Edit waits until the ${NAME} sends its voices once: ${dumpSteps('voices')}.` : 'Play selects the preset as the upper voice. Load from firmware makes the presets ready to edit.'),
  },
  toCommon: V.toCommon, fromCommon: V.fromCommon,
};
voice.generator = {
  ...voiceGenerator(voice, { algKey: 'alg', algorithms: ALGORITHMS4, algAt: 0, mask: 7, ops: 4 }, { exclude: ['from', 'specSet', 'atkSet', 'pmono', 'pbend', 'pvol', ...V.PARAMS.filter((p) => / Brilliance and Decay$/.test(p.group)).map((p) => p.key)] }),
  playInto: {
    slot: () => SCRATCH, bank: 'u', label: () => scratch,
    read: async (api) => Uint8Array.from((await need(api, 'voice')).voice.get(SCRATCH)),
    write: (d, _slot, ctx) => { stateOf(ctx).voice.set(SCRATCH, V.tidyVoice(d)); return audition(d, ctx); },
  },
};

// ------------------------------------------------------------------ patterns: what the grid does not show
const voiceChoices = (ctx) => { const m = ctx ? stateOf(ctx).voice : null; return seq(100, (n) => [n, n < 40 ? `${two(n)} ${m?.has(n) ? V.voiceWord(m.get(n)) : '(user voice)'}` : V.presetText(n)]); };
const SOUND_CHOICES = [...M.SOUNDS.map(([t], i) => [i, t]), [0xff, '-']];
const patternParams = [
  { key: 'style', label: 'Intro, fill in, ending', group: 'Pattern', offset: 0, bits: 4, options: opts(RHYTHMS.map((t, i) => `A${i + 1} ${t}`)), help: 'The preset rhythm whose intro, fill in and ending this pattern uses.' },
  { key: 'meter', label: 'Time', group: 'Pattern', offset: 0, options: M.METERS, get: (d) => d[0] & 0xc0, set: (d, v) => { d[0] = d[0] & 0x3f | v; }, bytes: [0], help: 'Steps that the new time does not have stay in the pattern, unheard.' },
  { key: 'bars', label: '2-Bar', group: 'Pattern', offset: 0, shift: 4, bits: 1, options: opts(['1 bar', '2 bars']) },
  ...seq(M.SLOTS, (i) => ({ key: `sound${i + 1}`, label: `Sound ${i + 1}`, group: 'Rhythm sounds', offset: 1 + i, options: SOUND_CHOICES, help: 'Another sound plays the same hits.' })),
  { key: 'chordVoice', label: 'Voice', group: 'Chord', offset: M.CHORD_AT + 1, options: voiceChoices(null), dynamic: (_d, ctx) => ({ options: voiceChoices(ctx) }) },
  { key: 'chordPorta', label: 'Portamento', group: 'Chord', offset: M.CHORD_AT, bits: 1, options: opts(['Off', 'On']) },
  { key: 'bassVoice', label: 'Voice', group: 'Bass', offset: M.BASS_AT + 1, options: voiceChoices(null), dynamic: (_d, ctx) => ({ options: voiceChoices(ctx) }) },
  { key: 'bassPorta', label: 'Portamento', group: 'Bass', offset: M.BASS_AT, bits: 1, options: opts(['Off', 'On']) },
];
export function patternWord(d) {
  const steps = M.stepsOf(d), hits = steps.reduce((n, s) => n + seq(M.SLOTS).filter((i) => M.hitAt(d, s, i)).length, 0);
  return `${M.METERS.find(([v]) => v === (d[0] & 0xc0))[1].split(' ')[0]}, ${M.barsOf(d)} bar${M.barsOf(d) > 1 ? 's' : ''}, ${hits ? `${hits} hits` : 'no hits'}`;
}
/** After a store the unit goes on with the new pattern when it is the one selected. */
function patternChanged(g, i, bytes) { const st = stateOf(g); if (st.open.pattern === i && g.loadedKeys?.has('pattern')) g.setObjectData?.('pattern', bytes, { fromUnit: true }); }
const patternSlots = memorySlots('pattern', patternWord);
const pattern = {
  key: 'pattern', page: 'Pattern settings', icon: '▤', label: 'Pattern', size: M.PATTERN, init: M.initPattern, params: patternParams, cols: 2, autoLoad: false, generator: false, notLive: true, name: () => '', namesFrom: ['voice'],
  note: 'The time, sounds and voices of a user pattern of bank B. Its steps are on the Pattern page. Store writes the whole pattern.',
  groupInfo: { 'Rhythm sounds': { note: 'A pattern plays six percussion sounds.' } },
  sendAll: { memory: true, label: 'Send to B16', title: 'Put the pattern into B16', build: (d, ctx) => put(stateOf(ctx), 'pattern', 15, M.tidyPattern(d)) },
  toSyx: (d) => M.message('pattern', 15, M.tidyPattern(d)),
  fromSyx: (msgs) => { for (const r of msgs) { const b = M.parse(r)?.blocks.find((x) => x.kind === 'pattern'); if (b) return b.data; } return null; },
  actions: [readAction('pattern', 'Read memory')],
  slots: {
    ...patternSlots,
    label: 'Bank B', banks: [['u', 'Bank B (user)']], count: M.PATTERNS, slotLabel: (_b, i) => `B${i + 1}`,
    fetch: async (api, _b, i) => { const st = await need(api, 'pattern'); st.open.pattern = i; return Uint8Array.from(st.pattern.get(i)); },
    // (a program change on channel 15 would do it too, but only in multi-channel receive: otherwise it selects a voice)
    recall: (_b, i, ctx) => { const d = M.tidyPanel(stateOf(ctx).panel ?? M.initPanel()); d[2] = 16 + i; stateOf(ctx).panel = d; return M.panelMessage(d); },
    store: (_b, i, ctx, d) => { const st = stateOf(ctx), b = M.tidyPattern(d); st.open.pattern = i; return put(st, 'pattern', i, b); },
    note: `Play selects the rhythm on the ${NAME}, with the other settings of the Panel page. Edit waits until it sends its memory once: ${dumpSteps('all')}.`,
  },
  ...native('sequence', 'pattern', M.PATTERN, M.initPattern, 'patterns'),
};

// ------------------------------------------------------------------ the sequencer
let edited = null; // the bytes a table's change makes, for the setting that takes them (one undo step each)
const print32 = (d) => { let x = 0x811c9dc5; for (const b of d) x = Math.imul(x ^ b, 0x01000193) >>> 0; return x; };
const trackCard = (track) => ({
  wide: true, envelope: false,
  note: `Beat: the beat and its ticks, 24 to a beat. Start: what the track begins with.${track === 'chord' ? ' A changed chord gets the notes of its kind from C2 up.' : ''}`,
  draw: ({ data, g, set }) => Q.trackTable(track, data, (next) => {
    if (!next) { g.emit?.('object', 'sequence'); return; } // (more rows)
    edited = next; set('events', print32(next)); g.emit?.('object', 'sequence');
  }, (text) => g.error?.(new Error(text), 'Sequencer')),
});
const sequence = {
  key: 'sequence', page: 'Sequencer', icon: '▦', label: 'Sequencer', size: M.SEQUENCE, init: M.initSequence, autoLoad: false, generator: false, notLive: true, name: () => '',
  sections: [{ key: 'rhythm', label: 'Rhythm track' }, { key: 'chord', label: 'Chord track' }],
  params: [
    { key: 'events', label: 'Events', group: 'Rhythm track', section: 'rhythm', offset: 0, min: 0, max: 0xffffffff, hidden: true, get: print32, set: (d, v) => { if (edited && print32(edited) === v) d.set(edited); }, bytes: seq(M.SEQUENCE) },
    ...['rhythm', 'chord'].flatMap((t, i) => [
      { key: `${t}Bars`, label: 'Length', group: `${t === 'rhythm' ? 'Rhythm' : 'Chord'} track`, section: t, offset: 2 * i, size: 2, min: 0, max: 4 * 999, readOnly: true, get: (d) => Math.ceil((M.readTrack(d, t)?.end ?? 0) / M.TICKS), format: (v) => `${v} beat${v === 1 ? '' : 's'}` },
      { key: `${t}Used`, label: 'Memory used', group: `${t === 'rhythm' ? 'Rhythm' : 'Chord'} track`, section: t, offset: 2 * i, size: 2, min: 0, max: 100, readOnly: true, get: (d) => Math.ceil((d[2 * i] << 8 | d[2 * i + 1]) * 100 / M.TRACK[t].most), format: (v) => `${v} %` },
    ]),
  ],
  layout: [{ group: 'Rhythm track', section: 'rhythm', wide: true }, { group: 'Chord track', section: 'chord', wide: true }],
  groupInfo: { 'Rhythm track': trackCard('rhythm'), 'Chord track': trackCard('chord') },
  note: 'What the sequencer recorder holds: rhythm changes, tempo, volumes and chords. The unit itself can only record it again. Stop the rhythm before Send.',
  sendAll: {
    memory: true, label: `Send to ${NAME}`, title: 'Replace what the sequencer holds',
    question: () => `This replaces everything in the sequencer of the ${NAME}. Stop its rhythm and sequencer first. Go on?`,
    build: (d, ctx) => { const b = M.tidySequence(d); if (!b) throw new Error('This sequence is damaged. It is not sent.'); return put(stateOf(ctx), 'sequence', 0, b); },
  },
  toSyx: (d) => M.message('sequence', 0, M.tidySequence(d) ?? M.initSequence()),
  fromSyx: (msgs) => { for (const r of msgs) { const b = M.parse(r)?.blocks.find((x) => x.kind === 'sequence'); if (b) return M.tidySequence(b.data); } return null; },
  actions: [{
    label: 'Read sequencer', title: `Read it as the ${NAME} holds it now (${dumpSteps('all')})`, needs: 'reply',
    run: async (api) => { const st = await listen(api, 'all'), d = M.tidySequence(st.sequence); if (!d) throw new Error(`The sequencer of the ${NAME} holds data that cannot be read. Nothing was changed.`); api.g.setObjectData('sequence', d, { fromUnit: true }); api.refresh?.(); },
  }],
  ...native('sequence', 'sequencer', M.SEQUENCE, M.initSequence, 'sequences'),
};

// ------------------------------------------------------------------ the panel settings ("registration")
const MODES = [[0x00, 'Normal'], [0x10, 'Split'], [0x08, 'Dual']];
const panelObj = {
  key: 'panel', page: 'Panel', icon: '⚙', label: 'Panel settings', size: M.PANEL, init: M.initPanel, cols: 3, autoLoad: false, generator: false, name: () => '', namesFrom: ['voice'],
  params: [
    { key: 'upper', label: 'Upper voice', group: 'Voices', offset: 0, options: voiceChoices(null), dynamic: (_d, ctx) => ({ options: voiceChoices(ctx) }) },
    { key: 'lower', label: 'Lower voice', group: 'Voices', offset: 1, options: voiceChoices(null), dynamic: (_d, ctx) => ({ options: voiceChoices(ctx) }), help: 'Heard in Split and Dual.' },
    { key: 'mode', label: 'Keyboard', group: 'Voices', offset: 5, options: MODES, get: (d) => (d[5] & 0x10 ? 0x10 : d[5] & 0x08), set: (d, v) => { d[5] = d[5] & 0x06 | v; }, bytes: [5], help: 'Works while Bass and Chord are off.' },
    { key: 'porta', label: 'Upper Portamento', group: 'Voices', offset: 4, shift: 7, bits: 1, options: opts(['Off', 'On']) },
    { key: 'rhythm', label: 'Rhythm', group: 'Accompaniment', offset: 2, options: seq(32, (i) => [i, i < 16 ? `A${i + 1} ${RHYTHMS[i]}` : `B${i - 15} user pattern`]) },
    { key: 'tempo', label: 'Tempo', group: 'Accompaniment', offset: 3, options: M.TEMPOS.map((bpm, i) => [(i + M.TEMPO_LOW) & 255, `${bpm} BPM`]) },
    { key: 'chord', label: 'Chord', group: 'Accompaniment', offset: 5, shift: 2, bits: 1, options: opts(['Off', 'On']) },
    { key: 'bass', label: 'Bass', group: 'Accompaniment', offset: 5, shift: 1, bits: 1, options: opts(['Off', 'On']) },
    { key: 'rest', label: 'Not used', group: 'Accompaniment', offset: 6, size: 2, min: 0, max: 0, hidden: true, readOnly: true },
  ],
  note: `Changes play at once and are not stored. The ${NAME} sends its own settings from its panel: ${dumpSteps('panel')}.`,
  sendParam: (_p, _v, d, ctx) => { stateOf(ctx).panel = Uint8Array.from(d); return M.panelMessage(d); },
  sendAll: { memory: false, label: `Send to ${NAME}`, title: 'Set the panel of the unit so', build: (d, ctx) => { stateOf(ctx).panel = Uint8Array.from(d); return M.panelMessage(d); } },
  receive: (raw) => { const d = M.parsePanel(raw); return d ? M.tidyPanel(d) : null; },
  toSyx: (d) => M.panelMessage(d),
  fromSyx: (msgs) => { for (const r of msgs) { const d = M.parsePanel(r); if (d) return M.tidyPanel(d); } return null; },
  actions: [{ label: 'Read panel', title: `Read the panel settings (${dumpSteps('panel')})`, needs: 'reply', run: async (api) => { const d = M.tidyPanel(await listen(api, 'panel')); stateOf(api.g).panel = d; api.g.setObjectData('panel', Uint8Array.from(d), { fromUnit: true }); api.refresh?.(); } }],
  toCommon: (d) => {
    const split = !!(d[5] & 0x10), dual = !split && !!(d[5] & 0x08);
    return {
      ...panelNative.toCommon(d), keyMode: split ? 'split' : dual ? 'dual' : 'single', tempo: M.TEMPOS[M.s8(d[3]) - M.TEMPO_LOW],
      parts: [{ on: true, program: d[0], bank: d[0] < 40 ? 'internal' : 'preset', patchName: PRESETS[d[0] - 40], low: 0, high: 127 }, { on: split || dual, program: d[1], bank: d[1] < 40 ? 'internal' : 'preset', patchName: PRESETS[d[1] - 40], low: 0, high: 127 }],
    };
  },
  fromCommon: (c, base) => {
    const out = panelNative.fromCommon(c, base);
    if (out.report.mapped.length) return { data: M.tidyPanel(out.data), report: out.report };
    const d = M.initPanel(), r = emptyReport();
    const mode = c?.keyMode; d[5] = mode === 'split' ? 0x10 : mode === 'dual' || mode === 'layer' ? 0x08 : 0;
    if (typeof c?.tempo === 'number') { const k = M.TEMPOS.reduce((b, x, i) => (Math.abs(x - c.tempo) < Math.abs(M.TEMPOS[b] - c.tempo) ? i : b), 0); d[3] = (k + M.TEMPO_LOW) & 255; r.approximated.push('the tempo, to the nearest of the unit\'s'); }
    r.mapped.push('split or dual'); r.approximated.push('the voices are left to choose (another instrument\'s program numbers do not apply)');
    if ((c?.parts ?? []).length > 2) r.dropped.push('parts after the second');
    return { data: d, report: r };
  },
};
const panelNative = native('performance', 'panel', M.PANEL, M.initPanel, 'performances');

// ------------------------------------------------------------------ the Pattern page: the steps
const kits = (key) => (key === 'c'
  ? { key, label: 'Chord', map: S.CHORD_CODES.map((label, i) => ({ note: S.CHORD0 + i, sound: label, pad: '', label })), note: 'Cells side by side hold the chord. Leave a step empty before it is struck again. The panel can enter Soft, Normal and Accent; the preset rhythms use the others too.' }
  : { key: 'r', label: 'Rhythm', map: M.SOUNDS.map(([label, note]) => ({ note, sound: label, pad: '', label })), note: 'A pattern plays six of these sounds, each hit soft, normal or accented.' });
const groove = {
  pages: ['pattern'], ppq: S.PPQ, parts: S.PARTS, kits, kitsLocal: true,
  patterns: keepReads({
    label: 'Pattern', banks: [['u', 'Bank B (user)']], count: M.PATTERNS, slotLabel: (_b, i) => `B${i + 1}`,
    note: `Steps are 1/32, or 1/16 triplets in 12/8 and 9/8. The time, the sounds and the voices of chord and bass are on the Pattern settings page. Get waits until the ${NAME} sends its memory once: ${dumpSteps('all')}. Send replaces the pattern.`,
    read: async (api, _b, i) => { mem(api.g); return S.toGroove((await listen(api, 'all')).pattern.get(i)); },
    open: (api, _b, i) => { const st = mem(api.g); return have(st, 'pattern') ? S.toGroove(st.pattern.get(i)) : null; },
    age: (api) => { const st = mem(api.g); return have(st, 'pattern') && st.at ? { text: `Read ${clock(st.at)}${st.old ? ', may be out of date' : ''}`, title: `To read again: Get, then ${dumpSteps('all')}` } : null; },
    write: async (api, _b, i, p) => {
      const st = stateOf(api.g), { bytes, lines } = S.fromGroove(p);
      api.send([put(st, 'pattern', i, bytes)]);
      patternChanged(api.g, i, bytes); api.g.emit?.('names', 'pattern');
      return lines;
    },
    writable: () => true,
    empty: () => S.toGroove(M.initPattern()),
    grids: [[24, '1/4'], [12, '1/8'], [6, '1/16'], [3, '1/32'], [8, '1/8 triplet'], [4, '1/16 triplet']],
    lengths: [[1, '1 bar'], [2, '2 bars']],
    limits: { grid: 1, length: 2 * 4 * S.PPQ, velocity: [1, 127], range: [S.BASS0, S.BASS0 + 30] },
    toSyx: (p, _b, i) => M.message('pattern', i, S.fromGroove(p).bytes),
  }, { key: () => null, why: `Select Get, then on the ${NAME} ${dumpSteps('all')}` }),
  audition: (part, note, vel) => (part.kind === 'drum' && part.key === 'r' ? [[0x9e, note, vel], [0x8e, note, 0]] : []),
  transport: {
    tempo: { min: 40, max: 280, step: 1 }, start: () => [[0xfa]], stop: () => [[0xfc]], clock: 'send',
    note: `The ${NAME} plays the rhythm selected on it, at its own tempo. Hold a chord in the lower keys to hear Chord and Bass. For the editor's tempo set its clock to external: MIDI MODE + rhythm selector 8.`,
  },
  preview: {
    label: 'Editor plays', unitLabel: `${NAME} plays`,
    note: `The rhythm as it is here, on the ${NAME}'s percussion sounds. Chord and Bass are heard only when the unit plays.`,
    warning: 'Needs multi-channel receive: MIDI MODE + rhythm selector 5. Without it the notes play the upper voice.',
    channel: (part) => (part.key === 'r' ? 14 : null),
  },
  record: { live: { sources: ['inputs'], note: 'Notes go into the part shown.' }, tracker: true },
};

// ------------------------------------------------------------------ demo mode: the unit's side, as its program does it
export function simulate() {
  const vary = (i) => { const d = V.initVoice(); d[0] = (i * 3) % 6 << 3 | i % 8; d[49] = 40 + i; d[5] = 30 + (i * 7) % 50; d[6] = 25 + (i * 5) % 60; d[7] = (i * 11) % 60; for (let o = 0; o < 4; o++) { d[1 + o] = 1 + ((i >> o) & 3); d[13 + o] = 4 + (i + o * 3) % 12; } return V.setPanel(V.tidyVoice(d), 'bril', i % 8); };
  const beat = (i) => {
    const d = M.initPattern(); d[0] = i % 16; d.set([6, 3, 2], 1);
    for (let s = 0; s < 32; s += 4) { M.setHit(d, s, 2, s % 8 ? 1 : 2); if (s % 16 === 0) M.setHit(d, s, 0, 3); if (s % 16 === 8) M.setHit(d, s, 1, 2); }
    if (i % 4 === 0) M.setHit(d, 28, 0, 2);
    for (const s of [8, 9, 24, 25]) M.setChord(d, s, 2);
    for (const [s, n] of [[0, 0], [16, 7]]) { M.setBass(d, s, 0x20 | n); for (let k = 1; k < 6; k++) M.setBass(d, s + k, n); M.setBass(d, s + 6, 0x3f); }
    return d;
  };
  const ev = (track, at, kind, value) => Q.changeEvent(track, { at }, { kind, value });
  const tune = M.buildSequence({
    rhythm: { events: [ev('rhythm', M.START, 'rhythm', 16), ev('rhythm', M.START, 'tempo', 0), ev('rhythm', M.START, 'volume', 100), ev('rhythm', 288, 'fill', 1)], end: 384 },
    chord: { events: [ev('chord', M.START, 'volume', 100), ev('chord', M.START, 'chord', 0x00), ...[0x19, 0x05, 0x27].map((v, i) => ev('chord', 96 * (i + 1), 'chord', v))], end: 384 },
  });
  const st = { voice: seq(M.VOICES, vary), pattern: seq(M.PATTERNS, beat), sequence: [tune], panel: M.initPanel(), upper: null, running: false };
  const whole = (kinds) => { const l = kinds.flatMap((k) => st[k].map((d, i) => M.message(k, i, d))); return Uint8Array.from([0xf0, 0x43, 0x73, 0x0e, 0x06, ...l.flatMap((m) => [...m.slice(5, -1)]), 0xf7]); };
  return {
    state: st,
    panel: (what) => (what === 'panel' ? [M.panelMessage(st.panel)] : [whole(what === 'all' ? ['voice', 'pattern', 'sequence'] : ['voice'])]),
    handle(b) {
      if (b[0] === 0xfa || b[0] === 0xfc) { st.running = b[0] === 0xfa; return null; }
      if ((b[0] & 0xf0) === 0xc0 && b[1] < 100) { { st.panel[0] = b[1]; st.upper = b[1] < 40 ? st.voice[b[1]].slice() : null; } return null; }
      const m = M.parse(b), p = M.parsePanel(b);
      if (p) { st.panel = M.tidyPanel(p); return null; }
      if (!m) return null;
      for (const x of m.blocks) st[x.kind][x.i] = x.data;
      // a block that breaks off: the unit clears the sequencer, or puts the factory patterns back
      if (!m.ok && b.includes(0x62, 5)) st.sequence[0] = M.initSequence();
      return null;
    },
  };
}

// ------------------------------------------------------------------ monitor text, library
const isPanel = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x43 && raw[3] === 0x7c && !!M.parsePanel(raw);
const COUNTED = [['voice', 'voice'], ['pattern', 'pattern'], ['sequence', 'sequencer']];
function describe(raw) {
  if (isPanel(raw)) return `${NAME} panel settings`;
  const m = M.parse(raw);
  if (!m) return null;
  if (!m.ok) return `${NAME} data, damaged or cut short`;
  const [one] = m.blocks;
  if (m.blocks.length === 1) return `${NAME} ${one.kind === 'voice' ? `user voice ${two(one.i)} (${V.voiceWord(one.data)})` : one.kind === 'pattern' ? `pattern B${one.i + 1}` : `sequencer (${Q.sequenceWord(one.data)})`}`;
  return `${NAME} ${COUNTED.map(([k, t]) => [m.blocks.filter((b) => b.kind === k).length, t]).filter(([n]) => n).map(([n, t]) => (t === 'sequencer' ? t : `${n} ${t}${n > 1 ? 's' : ''}`)).join(', ')}`;
}
const libraryItems = (msgs) => msgs.flatMap((raw, m) => {
  if (isPanel(raw)) { const d = M.tidyPanel(M.parsePanel(raw)); return [{ key: `${m}`, label: 'Panel settings', name: '', object: 'panel', data: d, msgs: [M.panelMessage(d)] }]; }
  const p = M.parse(raw);
  if (!p?.ok) return [];
  return p.blocks.map((b, k) => {
    const data = b.kind === 'sequence' ? M.tidySequence(b.data) : b.data, name = b.kind === 'voice' ? V.voiceWord(data) : '';
    return { key: `${m}-${k}`, label: b.kind === 'voice' ? `Voice ${two(b.i)}` : b.kind === 'pattern' ? `Pattern B${b.i + 1}` : 'Sequencer', name, object: data ? b.kind : null, data: data ?? undefined, msgs: [M.message(b.kind, b.i, b.data)] };
  });
});
/** What a send from outside the pages replaces. */
function sendQuestion(msgs) {
  const n = { voice: [], pattern: [], sequence: [] };
  for (const raw of msgs) for (const b of M.parse(raw)?.blocks ?? []) n[b.kind].push(b.i);
  const list = (l, f) => (l.length > 3 ? `${l.length} of them, ${f(Math.min(...l))} to ${f(Math.max(...l))}` : l.map(f).join(', ')), out = [];
  if (n.voice.length) out.push(`user voices (${list(n.voice, two)})`);
  if (n.pattern.length) out.push(`user patterns (${list(n.pattern, (i) => `B${i + 1}`)})`);
  if (n.sequence.length) out.push('the sequencer');
  return out.length ? `This replaces ${out.join(' and ')} of the ${NAME}. Stop its rhythm first. Go on?` : null;
}

const def = {
  simulate,
  coverage: `Edits the voices: the panel's settings and all of the FM sound behind them. Edits the 16 user patterns (rhythm, chord, bass), the sequencer event by event and the panel settings. The ${NAME} sends its memory only from its panel: the editor says what to press. Checked with its own program in an emulator, not on hardware.`,
  sysex: { manufacturer: [0x43] },
  deviceId: false, identity: false, // its messages carry no number, and it answers nothing
  unitSetup: [
    { name: 'MIDI MODE', value: 'off (lamp out)', where: 'MIDI MODE button', required: true, need: 'everything this editor sends.', more: 'While its lamp is lit the unit ignores this editor.' },
    { name: 'Receive channel', value: 'the channel selected here, or OMNI', where: 'MIDI MODE + rhythm selector 2, then one of the 16 lowest keys', required: true, need: 'selecting voices and playing.', more: 'The 17th key is OMNI, the setting after power on. Data is taken on every channel.' },
    { name: 'Voice data dump', value: 'when the editor asks', where: 'MIDI MODE + rhythm selector 11', need: 'reading the user voices.' },
    { name: 'Bulk data dump', value: 'when the editor asks', where: 'MIDI MODE + rhythm selector 12', need: 'reading patterns, sequencer and voices.' },
    { name: 'Multi-channel receive', value: 'on', where: 'MIDI MODE + rhythm selector 5', need: 'playing the percussion sounds from this editor.', more: 'Off after power on. When on, channels 1-4 play its four parts and channel 15 the percussion.' },
    { name: 'Rhythm and sequencer', value: 'stopped', where: 'STOP', need: 'sending patterns, the sequencer or a whole dump.' },
  ],
  recognise: (raw) => isPanel(raw) || !!M.parse(raw)?.ok,
  isOwn: (raw) => isPanel(raw) || M.isData(raw), isRequest: () => false,
  // a damaged block would clear the sequencer or the user patterns: nothing is sent then
  beforeWrite: async (_api, msgs) => { for (const raw of msgs) { const why = M.refuse(raw); if (why) throw new Error(why); } return true; },
  gapAfter: (m) => (m[0] === 0xf0 ? 10 : 0), // it needs no pause, its rhythm running or not (measured in the emulator); a little air
  panelDump: { text: `${dumpSteps('all')} (13 seconds)`, quiet: 3000, expect: 1 },
  describe, libraryItems, sendQuestion, groove,
  objects: [voice, pattern, sequence, panelObj],
  midiNotes: [
    'Upper voice: notes 36-96 with velocity, pitch bend, controllers 1 modulation, 7 volume, 64 sustain, 65 portamento, program change 0-99.',
    'Start and Stop run the rhythm. MIDI clock counts when the clock is external (MIDI MODE + rhythm selector 8).',
    'In multi-channel receive (MIDI MODE + rhythm selector 5) channels 1 to 4 play its four parts (4, 2, 1 and 1 notes at once). Channel 15 plays the percussion sounds on notes 72-93, with controller 7 rhythm volume and program change 0-31 for the rhythm.',
  ],
};
withFirmware(def, fw, ['voice']);
def._test = { stateOf, fw, listen, hearOn, hearOff, SCRATCH, ID };
export default def;
