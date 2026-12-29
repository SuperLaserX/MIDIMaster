// Oxford Synthesiser Company OSCar with MIDI (software M1A, 1984, and M2, 1985): a two-oscillator mono synth with 36 voices, 5 waveforms of 24
// harmonics and 22 sequences. The unit sends its memories only from its panel and answers nothing. It writes what arrives from the start of the
// memory, however long it is: voice n is stored by sending voices 0 ... n again. Checked by running both programs (tools/oscar/check.mjs);
// messages, memory and limits: docs/devices/oxford-oscar.md.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { h, svg } from '../../core/ui/dom.js';
import { hashBytes } from './translate-helpers.js';
import * as P from './oxford-oscar-data.js';
import { simulate } from './oxford-oscar-sim.js';
import { FAMILY, voiceToCommon, voiceFromCommon } from './oxford-oscar-translate.js';

const { KIND, G, EV, upTo } = P, chOf = (ctx) => (ctx?.channel ?? 0) & 15, pc = (ctx, i) => [0xc0 | chOf(ctx), i], notesOff = (ctx) => [0xb0 | chOf(ctx), 123, 0];
const SOFT = { none: 0, m2: 1, m1a: 2 }, SOFT_KEY = [null, 'm2', 'm1a'], KEPT = 'midimaster:oxford-oscar:software', KEEP = 600000;
const DUMP = 'Hold INSERT, press STORE, release both, then press SPACE';

// ------------------------------------------------------------------ what the unit sent from its panel: kept 10 minutes, changed with every store
const unit = { tr: null, mem: {}, at: {}, software: SOFT.none, live: false, own: [] };
try { const v = Number(globalThis.localStorage?.getItem(KEPT)); if (v === 1 || v === 2) unit.software = v; } catch { /* not kept */ }
function setSoftware(v, g) { unit.software = v; try { globalThis.localStorage?.setItem(KEPT, String(v)); } catch { /* not kept */ } const d = g?.objectData?.unit; if (d && d[0] !== v) { const o = Uint8Array.from(d); o[0] = v; g.setObjectData?.('unit', o); } }
const kept = (kind) => (unit.mem[kind] && Date.now() - unit.at[kind] < KEEP ? unit.mem[kind] : null);
function take(raw, g) {
  const m = P.parse(raw); if (!m?.whole) return null;
  if (m.kind === KIND.sequences) setSoftware(m.bytes.length === P.SEQ_SIZE.m2 ? SOFT.m2 : SOFT.m1a, g);
  unit.mem[m.kind] = m.bytes; unit.at[m.kind] = Date.now();
  return m.kind;
}
/** Another MIDI port: what was read belongs to the unit before. */
function on(g) { const tr = g?.transport; if (tr && tr !== unit.tr) { unit.tr = tr; unit.mem = {}; unit.at = {}; } }
/** Waits until the unit sends the memory `kind`; the others that come with it are kept too. */
async function listenDump(api, kind, { first = 60000, quiet = 1500 } = {}) {
  on(api.g); const tr = api.g?.transport;
  if (kept(kind)) return kept(kind);
  if (!tr?.on) throw new Error('No MIDI input is open to receive the memory.');
  api.toast?.(`On the OSCar: ${DUMP[0].toLowerCase()}${DUMP.slice(1)}.`, 'info', 9000);
  return new Promise((resolve, reject) => {
    let off = null; const got = new Set();
    let timer = setTimeout(() => { off?.(); reject(new Error(`Nothing arrived. ${DUMP} on the OSCar, and check the cable from its MIDI OUT.`)); }, first);
    off = tr.on('sysex', (raw) => {
      const k = take(raw, api.g); if (!k) return;
      got.add(k); clearTimeout(timer);
      const done = () => { off(); if (kept(kind)) resolve(kept(kind)); else reject(new Error('The OSCar sent another memory. Press STORE in the first step: it sends all three.')); };
      if (got.size === 3) done(); else timer = setTimeout(done, quiet + 600);
    });
    if (tr.sim?.dump && typeof tr._reply === 'function') tr.sim.dump().forEach((m, i) => tr._reply(m, 200 + 60 * i)); // demo mode: as if the buttons were pressed
  });
}
/** Slots 0 ... i as one message, with `d` in slot i. */
function prefix(kind, size, i, d) {
  const m = kept(kind); if (!m && i > 0) throw new Error(`First select Edit: the editor needs what the OSCar holds before ${kind === KIND.voices ? `voice ${P.voiceLabel(i)}` : `waveform ${P.waveLabel(i)}`}, because it stores from the first one on.`);
  const o = m ? m.slice(0, (i + 1) * size) : new Uint8Array(size); o.set(d, i * size); if (m) m.set(d, i * size);
  return P.message(kind, o);
}
const usesUser = (d) => [P.switchAt(d, 0), P.switchAt(d, 3)].filter((w) => w > 10).length;
const slotsOf = (kind, size, count, more) => ({
  banks: [[0, more.label]], count, names: () => upTo(count).map(() => ''), needs: 'reply', storeNeeds: 'sysex', ...more,
  fetch: async (api, _b, i) => (await listenDump(api, kind)).slice(i * size, (i + 1) * size),
  scanBank: async (api) => { await listenDump(api, kind); }, scanNote: () => `The unit sends its memory only from its panel. ${DUMP}.`,
});

// ------------------------------------------------------------------ voice
const env = (n) => ({ envelope: { keys: Object.fromEntries(['attack', 'decay', 'sustain', 'release'].map((k) => [k, `${k}${n}`])) } });
const playVoice = (d, ctx) => [P.message(KIND.voices, d), pc(ctx, 0)];
const voice = {
  key: 'voice', page: 'Voice', icon: '◆', label: 'Voice', size: P.VOICE, init: P.initVoice, params: P.PARAMS, cols: 4, name: () => '', get notLive() { return !unit.live; }, autoLoad: false, fetchOnOpen: false, needs: 'sysex',
  layout: Object.values(G).map((group) => ({ group })),
  groupInfo: { [G.env1]: { ...env(1), note: 'The loudness.' }, [G.env2]: { ...env(2), note: 'Moves the filter.' }, [G.filter]: { note: 'Two filters in a row, with one Q.' } },
  note: (_ctx, g) => { on(g); return unit.live ? 'Each change goes to voice -1 of the OSCar and plays from there. What was in voice -1 is replaced.' : 'Changes stay here: the OSCar takes whole voices only. Select "Play in voice -1" to hear them, or switch on Play changes on the Unit page.'; },
  sendParam: (_p, _v, d, ctx) => (unit.live ? playVoice(d, ctx) : []),
  sendAll: { label: 'Play in voice -1', memory: true, question: 'This replaces voice -1 of the OSCar and selects it. "Put back voice -1" brings the old one back when it was read before.', build: (d, ctx) => playVoice(d, ctx) },
  actions: [{ label: 'Put back voice -1', title: 'Send voice -1 as it was read from the unit', needs: 'sysex', sends: true, run: async (api) => {
    on(api.g); const m = kept(KIND.voices); if (!m) { api.toast('Voice -1 was not read in the last 10 minutes, so there is nothing to put back.', 'warn', 5000); return; }
    for (const b of playVoice(m.subarray(0, P.VOICE), api.ctx)) await api.g.client.send(Uint8Array.from(b)); api.toast('Voice -1 is back.', 'good', 2500);
  } }],
  fetch: async (api) => (await listenDump(api, KIND.voices)).slice(0, P.VOICE),
  slots: slotsOf(KIND.voices, P.VOICE, P.VOICES, {
    label: 'Voices', slotLabel: (_b, i) => P.voiceLabel(i), note: () => `Voices have numbers only: -1 to -12 and 1 to 24. Edit waits until the unit sends them, and keeps them for 10 minutes. ${DUMP}.`,
    recall: (_b, i, ctx) => [pc(ctx, i)], recallNeeds: 'pc',
    storeQuestion: (_b, i) => `Store it into voice ${P.voiceLabel(i)}? ${i ? `The OSCar takes voices only from the first one on: voices -1 to ${P.voiceLabel(i - 1)} are sent again as they were read. Changes made on the unit since then are lost.` : 'This replaces what is there.'}`,
    store: (_b, i, ctx, d) => [prefix(KIND.voices, P.VOICE, i, d), pc(ctx, i)],
  }),
  toSyx: (d) => P.message(KIND.voices, d),
  fromSyx: (msgs) => { for (const raw of msgs) { const m = P.parse(raw); if (m?.kind === KIND.voices && m.bytes.length >= P.VOICE) return m.bytes.slice(0, P.VOICE); } return null; },
  generator: { send: 'none', parts: [{ key: 'osc', label: 'Oscillators', groups: [G.osc, G.osc2, G.mix] }, { key: 'filter', label: 'Filter', groups: [G.filter, G.env2] }, { key: 'env', label: 'Volume envelope', groups: [G.env1] }, { key: 'lfo', label: 'LFO', groups: [G.lfo] }] },
  toCommon: voiceToCommon, fromCommon: voiceFromCommon,
};

// ------------------------------------------------------------------ waveforms
const picture = ({ data }) => { const y = P.waveSamples(data), all = [...y, ...y.map((v) => 255 - v).reverse()]; return h('div.osc-wave', svg('svg', { viewBox: '0 0 256 104', width: '100%', height: 110, role: 'img', 'aria-label': 'One cycle of the waveform', preserveAspectRatio: 'none' }, svg('line', { x1: 0, y1: 52, x2: 256, y2: 52, stroke: 'currentColor', 'stroke-opacity': 0.25 }), svg('polyline', { points: all.map((v, i) => `${i},${(102 - (v * 100) / 255).toFixed(1)}`).join(' '), fill: 'none', stroke: 'var(--accent)', 'stroke-width': 1.5, 'vector-effect': 'non-scaling-stroke' }))); };
const waveform = {
  key: 'waveform', page: 'Waveforms', icon: '∿', label: 'Waveform', size: P.WAVE, init: P.initWave, params: P.waveParams, cols: 1, name: () => '', notLive: true, autoLoad: false, fetchOnOpen: false, needs: 'sysex',
  layout: [{ group: 'Harmonics' }],
  groupInfo: { Harmonics: { draw: picture, note: (d) => (P.waveSamples(d).filter((v) => v === 0 || v === 255).length > 2 ? 'The tops are cut off: turn some harmonics down.' : 'Harmonic 1 is the pitch of the key.') } },
  note: 'The five waveforms User -8 to -12, each from 24 harmonics. The unit works one out when it selects a voice, about half a second each. After Store, select another waveform or voice first, then this one again.',
  fetch: async (api) => (await listenDump(api, KIND.waves)).slice(0, P.WAVE),
  slots: slotsOf(KIND.waves, P.WAVE, P.WAVES, {
    label: 'Waveforms', slotLabel: (_b, i) => P.waveLabel(i), note: () => `Edit waits until the unit sends its memory. ${DUMP}.`,
    storeQuestion: (_b, i) => `Store it into waveform ${P.waveLabel(i)}? ${i ? `Waveforms -8 to ${P.waveLabel(i - 1)} are sent again as they were read.` : 'This replaces what is there.'}`,
    store: (_b, i, ctx, d) => [prefix(KIND.waves, P.WAVE, i, d), notesOff(ctx)],
  }),
  toSyx: (d) => P.message(KIND.waves, d),
  fromSyx: (msgs) => { for (const raw of msgs) { const m = P.parse(raw); if (m?.kind === KIND.waves && m.bytes.length >= P.WAVE) return m.bytes.slice(0, P.WAVE); } return null; },
  toCommon: (d) => ({ model: COMMON_MODEL, kind: 'wave', name: '', extra: { family: `${FAMILY}-wave`, wave: toBase64(d), match: hashBytes(d) } }),
  fromCommon: (c, base) => { const r = emptyReport(), d = c?.extra?.family === `${FAMILY}-wave` && fromBase64(c.extra.wave); if (d?.length === P.WAVE) { r.mapped.push('all of it'); return { data: d, report: r }; } r.dropped.push('a waveform of another instrument'); return { data: Uint8Array.from(base ?? P.initWave()), report: r }; },
};

// ------------------------------------------------------------------ sequences: the lists follow each other in one memory, so all 22 go back together
const swOf = () => SOFT_KEY[unit.software] ?? 'm2';
const listNow = () => { const m = kept(KIND.sequences); return m && P.sequencesOf(m, m.length === P.SEQ_SIZE.m2 ? 'm2' : 'm1a'); };
export function checkSequence(d, i) {
  const ev = P.eventsOf(d);
  if (!P.isChain(i) && ev.some(([k]) => k === EV.voice || k === EV.sequence)) throw new Error(`Sequences 1 to 12 take notes, rests and repeats only. Store this one into 15 to 24: ${P.seqLabel(i)} cannot hold voices or other sequences.`);
}
const change = (api, events) => { if (events.length > P.MOST) { api.toast(`A sequence holds ${P.MOST} events.`, 'warn', 4000); return; } api.g.setObjectData('sequence', P.seqOf(events)); };
const asked = async (api, title, text, ok, last, many) => { const r = await api.form(title, [{ key: 'at', label: text, type: 'number', value: String(last), min: 1, max: last }, ...(many ? [{ key: 'n', label: 'How many', type: 'number', value: '1', min: 1, max: P.MOST }] : [])], ok); if (!r) return null; const at = Math.round(Number(r.at)), n = many ? Math.round(Number(r.n)) : 1; return at >= 1 && at <= last && n >= 1 ? { at, n } : null; };
const sequence = {
  key: 'sequence', page: 'Sequences', icon: '▤', label: 'Sequence', size: P.SEQ_LEN, init: P.startSeq, params: P.seqParams, cols: 4, name: () => '', notLive: true, autoLoad: false, fetchOnOpen: false, needs: 'sysex',
  sections: upTo(4).map((i) => ({ key: `p${i}`, label: `Events ${i * P.PAGE + 1}-${Math.min(P.MOST, (i + 1) * P.PAGE)}` })), emptySection: () => 'No events here.',
  layout: [{ group: 'Sequence' }, ...upTo(P.MOST).map((i) => ({ group: `Event ${i + 1}` }))],
  note: 'Each event is one step of TEMPO: change Events, or insert and delete some. Legato joins a note to the one before it; the same pitch makes it longer. "Play so often" repeats the event before it. Sequences 15 to 24 can also select voices and play sequences 1 to 12.',
  actions: [
    { label: 'Insert events', title: 'Put notes in at a place', run: async (api) => { const ev = P.eventsOf(api.data), r = await asked(api, 'Insert events', 'Before event number', 'Insert', ev.length + 1, true); if (r) change(api, [...ev.slice(0, r.at - 1), ...upTo(r.n).map(() => [EV.note, 60]), ...ev.slice(r.at - 1)]); } },
    { label: 'Delete events', title: 'Take events out', run: async (api) => { const ev = P.eventsOf(api.data); if (!ev.length) { api.toast('This sequence is empty.', 'info', 2500); return; } const r = await asked(api, 'Delete events', 'From event number', 'Delete', ev.length, true); if (r) change(api, [...ev.slice(0, r.at - 1), ...ev.slice(r.at - 1 + r.n)]); } },
  ],
  fetch: async (api) => { await listenDump(api, KIND.sequences); return listNow()[0]; },
  slots: { ...slotsOf(KIND.sequences, 0, P.SEQS, {
    label: 'Sequences', slotLabel: (_b, i) => P.seqLabel(i), note: () => { const l = listNow(); return `Edit waits until the unit sends its memory. ${DUMP}.${l ? ` ${P.used(l)} of ${P.room(swOf())} events are used.` : ''}`; },
    storeQuestion: (_b, i) => `Store it into sequence ${P.seqLabel(i)}? The OSCar takes all 22 sequences together: the others are sent again as they were read. Stop the sequencer first.`,
    store: (_b, i, ctx, d) => {
      checkSequence(d, i); const list = listNow(); if (!list) throw new Error('First select Edit: the editor needs all sequences of the OSCar, because it stores them together.');
      list[i] = Uint8Array.from(d); const sw = swOf(), b = P.sequenceBytes(list, sw), m = new Uint8Array(P.SEQ_SIZE[sw]); m.set(b); unit.mem[KIND.sequences] = m;
      return [P.message(KIND.sequences, b), notesOff(ctx)];
    },
  }), names: () => { const l = listNow(); return upTo(P.SEQS).map((i) => (l ? (l[i][0] ? `${l[i][0]} event${l[i][0] > 1 ? 's' : ''}` : 'empty') : '')); }, fetch: async (api, _b, i) => { await listenDump(api, KIND.sequences); return listNow()[i]; } },
  fromSyx: (msgs) => { for (const raw of msgs) { const m = P.parse(raw); if (m?.kind === KIND.sequences && m.whole) return P.sequencesOf(m.bytes, m.bytes.length === P.SEQ_SIZE.m2 ? 'm2' : 'm1a').find((d) => d[0]) ?? P.initSeq(); } return null; },
  toCommon: (d) => ({ model: COMMON_MODEL, kind: 'sequence', name: '', extra: { family: `${FAMILY}-sequence`, sequence: toBase64(d.slice(0, 1 + 2 * d[0])), match: hashBytes(d.slice(0, 1 + 2 * d[0])) } }),
  fromCommon: (c, base) => { const r = emptyReport(), d = c?.extra?.family === `${FAMILY}-sequence` && fromBase64(c.extra.sequence); if (d?.length) { r.mapped.push('all of it'); const o = P.initSeq(); o.set(d.subarray(0, P.SEQ_LEN)); return { data: o, report: r }; } r.dropped.push('a sequence of another instrument'); return { data: Uint8Array.from(base ?? P.initSeq()), report: r }; },
};

// ------------------------------------------------------------------ unit
const unitPage = {
  key: 'unit', page: 'Unit', icon: '⚙', label: 'Unit', size: 2, cols: 2, mainlib: false, name: () => '', init: () => Uint8Array.from([unit.software, unit.live ? 1 : 0]), autoLoad: false, needs: 'cc',
  params: [
    { key: 'software', group: 'Unit', label: 'Software', offset: 0, size: 1, min: 0, options: [[SOFT.none, 'Not known'], [SOFT.m2, 'M2 (1985)'], [SOFT.m1a, 'M1A (1984)']], help: 'Found by itself when the unit sends its sequences. The two write notes differently.', send: (v) => { setSoftware(v); return []; } },
    { key: 'live', group: 'Unit', label: 'Play changes', offset: 1, size: 1, min: 0, options: [[0, 'Off'], [1, 'In voice -1']], help: 'Each change on the Voice page goes to voice -1 and plays from there. It replaces voice -1.', send: (v) => { unit.live = v === 1; return []; } },
  ],
  note: 'The unit does not send these: they are kept here.',
  actions: [
    { label: 'All notes off', title: 'CC 123', needs: 'cc', run: (api) => api.send([notesOff(api.ctx)]) },
    { label: 'Omni on', title: 'CC 125: take every channel', needs: 'cc', run: (api) => api.send([[0xb0 | chOf(api.ctx), 125, 0]]) },
    { label: 'Omni off', title: 'CC 124: take only the channel of the unit', needs: 'cc', run: (api) => api.send([[0xb0 | chOf(api.ctx), 124, 0]]) },
  ],
};

// ------------------------------------------------------------------ monitor, files
const WORD = { [KIND.waves]: 'waveforms', [KIND.voices]: 'voices', [KIND.sequences]: 'sequences' };
const swOfDump = (m) => (m.bytes.length === P.SEQ_SIZE.m2 ? 'm2' : 'm1a');
const describe = (raw) => { const m = P.parse(raw); return m ? `OSCar ${WORD[m.kind]}${m.whole ? '' : `, the first ${m.bytes.length} bytes`}` : null; };
const libraryItems = (msgs) => msgs.flatMap((raw, k) => {
  const m = P.parse(raw); if (!m) return [];
  const all = { key: `m${k}`, label: `All ${WORD[m.kind]}${m.whole ? '' : ', damaged'}`, name: '', object: null, msgs: [Uint8Array.from(raw)] }; if (!m.whole) return [all];
  if (m.kind === KIND.sequences) return [all, ...P.sequencesOf(m.bytes, swOfDump(m)).flatMap((data, i) => (data[0] ? [{ key: `m${k}s${i}`, label: `Sequence ${P.seqLabel(i)}`, name: '', object: 'sequence', data, msgs: [] }] : []))];
  const v = m.kind === KIND.voices, size = v ? P.VOICE : P.WAVE;
  return [all, ...upTo(m.bytes.length / size).map((i) => ({ key: `m${k}s${i}`, label: v ? `Voice ${P.voiceLabel(i)}` : `Waveform ${P.waveLabel(i)}`, name: '', object: v ? 'voice' : 'waveform', data: m.bytes.slice(i * size, (i + 1) * size), msgs: [] }))];
});

export default {
  simulate,
  coverage: 'Edits every setting of a voice, the 24 harmonics of the five waveforms and the events of the 22 sequences, reads them when the unit sends them from its panel, and stores them. A change is heard through voice -1. TEMPO and the switches of the panel do not go over MIDI.',
  sysex: { manufacturer: [0x2b] }, deviceId: false, identity: false, minGap: 1,
  // it is away from MIDI while it works out a waveform of its own (0.45 s each) after it selects a voice
  gapAfter: (b) => {
    if (b[0] === 0xf0) { const m = P.parse(b); if (m?.kind === KIND.voices) unit.own = upTo(Math.floor(m.bytes.length / P.VOICE)).map((i) => usesUser(m.bytes.subarray(i * P.VOICE))); return 0; }
    if ((b[0] & 0xf0) !== 0xc0) return 0;
    if (unit.tr?.sim) return 0;
    const m = kept(KIND.voices), n = b[1] < unit.own.length ? unit.own[b[1]] : m && b[1] < P.VOICES ? usesUser(m.subarray(b[1] * P.VOICE)) : 2;
    return 120 + 480 * n;
  },
  unitSetup: [
    { name: 'Program changes', value: 'On', where: 'Hold SPACE and press key -9 (switches)', when: 'After each power on', need: 'selecting voices and hearing changes from here.', more: 'They are off after power on. The same keys switch them off again.' },
    { name: 'MIDI channel', value: 'The channel selected here', where: 'Hold SPACE and press key 1 to 16', need: 'program changes, notes and controllers.', more: 'After power on it is channel 1 with omni on: it takes every channel. SPACE and key -2 switches omni.' },
    { name: 'TRIGGERING and FUNCTION', value: 'SGL or MULT, and NORM', where: 'The two switches on the panel', need: 'Triggering and Function of a voice.', more: 'In any other position the switches count, not the voice.' },
    { name: 'MIDI OUT', value: 'connected', where: 'Its MIDI OUT to the MIDI IN of the computer', need: 'reading.', more: `The unit sends its memory only from its panel. ${DUMP}.` },
  ],
  midiNotes: [
    'CC 1 modulation wheel, pitch bend, CC 123 to 127. No velocity and no pressure.',
    'Program changes 0 to 11 select voices -1 to -12, 12 to 35 select 1 to 24.',
    'M2 takes the MIDI clock with Start, Continue and Stop: hold SPACE and press key 20 to switch it.',
    'It takes no notes while a memory arrives (all voices: 0.8 seconds).',
    'Hold INSERT and press VOICE, SEQ or a WAVEFORM button, then SPACE, to send only one memory.',
  ],
  recognise: (raw) => P.parse(raw) !== null, isOwn: (raw) => P.parse(raw) !== null, isRequest: () => false,
  panelDump: { text: DUMP, quiet: 20000, expect: 3 },
  describe, libraryItems,
  skipOnSend: (raw) => {
    if (raw[0] === 0xff) return 'System Reset (it restarts an OSCar with software M2)';
    if ((raw[0] & 0xf0) === 0xc0 && raw[1] >= P.VOICES) return 'program change above 35 (the OSCar reads past its memory)';
    if (raw[0] !== 0xf0 || raw[1] !== 0x2b) return null;
    const m = P.parse(raw); if (!m?.whole) return 'damaged dump';
    if (m.kind !== KIND.sequences || SOFT_KEY[unit.software] === swOfDump(m)) return null;
    return unit.software ? `sequences of software ${swOfDump(m) === 'm2' ? 'M2' : 'M1A'} (store them one by one)` : 'sequences (first select the software on the Unit page)';
  },
  sendQuestion: (msgs) => { const what = [...new Set(msgs.map((raw) => P.parse(raw)).filter(Boolean).map((m) => WORD[m.kind]))]; return what.length ? { title: 'Replace the memory', text: `This replaces all ${what.join(', all ')} of the OSCar. Stop its sequencer first.`, ok: 'Replace' } : null; },
  // M1A can miss the end of a dump and restarts then, unless another message follows it at once
  afterSend: async (api, msgs) => { if (msgs.some((m) => P.parse(m))) { await api.g.client.send(Uint8Array.from(notesOff(api.ctx))); for (const m of msgs) take(m, api.g); } return { lost: [], unread: [] }; },
  restore: async (g) => { on(g); },
  objects: [voice, waveform, sequence, unitPage],
};
export const _test = { unit, listenDump, kept, on, take, setSoftware };
