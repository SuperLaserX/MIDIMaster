// Cheetah MS-6 (1988): analog synthesizer module, six voices of two DCOs, a filter and two envelopes; 320 preset tones (banks
// 1-5), 96 of the user's (6, 7), 64 performances of six instruments (8). Numbers only, no names. From its own OS 8 (HD63B03),
// run in an emulator (tools/cheetah/ms6_board.mjs); docs/devices/cheetah-ms6.md.
//
// Over MIDI: notes, a few controllers, program changes, and two SysEx messages, all tones and all performances
// (cheetah-ms6-memory.js). The unit sends them from its panel only and answers nothing; it takes them at any time. A message
// with the first k places leaves the rest alone, so storing place k sends places 1 to k from the editor's copy, and a sound
// is heard by putting it into the first place and choosing that.
import * as M from './cheetah-ms6-memory.js';
import { PARAMS, G, toCommon, fromCommon, nativePerf } from './cheetah-ms6-translate.js';
import { firmwarePresets, withFirmware } from './firmware-presets.js';

const { stateOf, itemAt, KINDS } = M;
const NAME = 'MS-6';
const KEYS = { tones: '7 1', perfs: '7 2' }, SHOWS = { tones: 'St', perfs: 'SP' }, BANK_OF = { tones: 'Bank 6', perfs: 'Bank 8' };
export const dumpSteps = (kind) => `on Bank 8 press PLAY/EDIT, ${KEYS[kind]} (it shows ${SHOWS[kind]}), then VALUE UP`;
const SECONDS = { tones: 4, perfs: 2 };
const upTo = (n) => Array.from({ length: n }, (_, i) => i);
const chOf = (ctx) => (ctx?.channel ?? 0) & 15;
const pc = (ctx, n) => [0xc0 | chOf(ctx), n];
const clock = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

// ------------------------------------------------------------------ the presets of banks 1-5: read from the user's firmware
const fw = firmwarePresets({
  id: 'cheetah-ms6', unit: NAME, what: 'preset tones (banks 1-5)', file: "the MS-6's program EPROM (32 KB)",
  size: M.ROM_BANKS * M.BANK * M.TONE, find: M.findRomTones,
});
const romTone = (bank, i) => { const t = fw.tables(), at = ((bank - 1) * M.BANK + i) * M.TONE; return t ? M.tidyTone(t.slice(at, at + M.TONE)) : null; };
/** The manual's voice list: what the presets are, by bank and number. */
const VOICES = [[[88, 'Strings']], [[58, 'Pianos, clavinets'], [88, 'Brass']], [[38, 'Organs'], [58, 'Effects, vox'], [88, 'Strings, brass']], [[68, 'Bass'], [88, 'Sync, lead']],
  [[24, 'Wave mixes'], [44, 'Percussion, effects'], [58, 'Solos'], [68, 'Harpsichords'], [88, 'Synth brass']]];
export const romWord = (bank, i) => VOICES[bank - 1].find(([to]) => Number(M.number(i)) <= to)[1];

// ------------------------------------------------------------------ reading: the unit sends when its panel says so
function listen(api, kind) {
  const s = stateOf(api.g)[kind];
  return (s.waiting ??= hear(api, kind).then((d) => { M.take(s, kind, d); redraw(api.g); return s; }).finally(() => { s.waiting = null; }));
}
function hear(api, kind, first = 120000) {
  const tr = api.g?.transport, K = KINDS[kind];
  if (!tr?.on) return Promise.reject(new Error('No MIDI input is open to receive the memory.'));
  api.toast?.(`On the ${NAME}: ${dumpSteps(kind)}.`, 'info', 15000);
  return new Promise((resolve, reject) => {
    let off = null;
    const timer = setTimeout(() => { off?.(); reject(new Error(`Nothing arrived. On the ${NAME}: ${dumpSteps(kind)}.`)); }, first);
    off = tr.on('sysex', (raw) => {
      if (!M.isOwn(raw) || raw[4] !== K.code) return;
      clearTimeout(timer); off?.();
      if (M.isFull(raw, kind)) resolve(M.bytesOf(raw)); else reject(new Error(`The ${K.word}s arrived incomplete. Nothing was changed. Send them again.`));
    });
    if (tr.sim?.panel && typeof tr._reply === 'function') tr._reply(tr.sim.panel(kind), 250); // demo mode: as if the keys were pressed
  });
}
const redraw = (g) => ['tone', 'performance'].forEach((k) => g.emit?.('names', k));
const need = async (api, kind) => { const s = stateOf(api.g)[kind]; return s.copy ? s : listen(api, kind); };

// ------------------------------------------------------------------ storing
/** Changes kept while the memory was not read: read it, put them in, send. */
async function sendChanges(api, kind) {
  const s = stateOf(api.g)[kind], K = KINDS[kind], places = [...s.edits.keys()].sort((a, b) => a - b);
  if (!places.length) { api.toast('No changes to send: Store sends at once when the memory was read.', 'info', 4000); return; }
  if (!(await api.confirm('Send changes', `Puts ${places.map(K.name).slice(0, 6).join(', ')}${places.length > 6 ? ' ...' : ''} into the ${NAME}. First it sends its ${K.word}s: ${dumpSteps(kind)}.`, 'Continue'))) return;
  const edits = new Map(s.edits);
  await listen(api, kind);
  for (const [i, b] of edits) s.edits.set(i, b);
  const msg = M.flush(s, kind);
  if (msg) api.send([msg]);
  redraw(api.g); api.toast(`Sent: ${places.length} ${K.word}${places.length > 1 ? 's' : ''}.`, 'good', 3000);
}
/** Slots of one kind: the shared half of the two object pages. */
const memorySlots = (kind, index, word) => {
  const K = KINDS[kind];
  return {
    names: (b, ctx) => {
      const s = stateOf(ctx)[kind];
      return s.copy || s.edits.size ? upTo(M.BANK).map((i) => index(b, i)).filter((k) => k < K.count).map((k) => `${s.copy || s.edits.has(k) ? word(itemAt(s, kind, k)) : ''}${s.edits.has(k) ? ' (not sent)' : ''}`) : null;
    },
    namesOnOpen: false, needs: 'reply', storeNeeds: 'sysex',
    scanBank: async (api, b, onName) => { const s = await listen(api, kind); upTo(M.BANK).map((i) => [i, index(b, i)]).filter(([, k]) => k < K.count).forEach(([i, k]) => onName(i, word(itemAt(s, kind, k)))); },
    scanNote: () => `After this, on the ${NAME}: ${dumpSteps(kind)}. It takes ${SECONDS[kind]} seconds.`,
    fetch: async (api, b, i) => Uint8Array.from(itemAt(await need(api, kind), kind, index(b, i))),
    store: (b, i, ctx, d) => M.put(stateOf(ctx)[kind], kind, index(b, i), d),
    storeQuestion: (b, i, ctx) => {
      const s = stateOf(ctx)[kind], k = index(b, i), here = `Store into ${K.word} ${K.name(k)}? This replaces what is there.`;
      if (s.copy) return k ? `${here} The ${NAME} only takes ${K.word}s from ${K.name(0)} on, so all up to ${K.name(k)} are sent again, as read at ${clock(s.at)}. Changes made on the ${NAME} since then are lost.` : here;
      return k ? `The ${NAME}'s ${K.word}s have not been read, so this stays in the editor until you press Send changes.` : here;
    },
  };
};

// ------------------------------------------------------------------ hearing an edit: through the first place of the memory
const scratch = (kind) => `${KINDS[kind].word} ${KINDS[kind].name(0)}`;
const objectOf = { tones: 'tone', perfs: 'performance' };
const audition = (kind, d, ctx) => [M.message(kind, M.tidy[kind](d)), pc(ctx, 0)];
async function hearOn(api, kind) {
  const s = stateOf(api.g)[kind], K = KINDS[kind];
  if (!(await api.confirm('Hear edits', `The ${NAME} has no edit buffer over MIDI. Every change here goes into ${scratch(kind)} and plays from there; what it holds now comes back when you stop. Stop before you close the browser, or the last edit stays there. Put the ${NAME} on ${BANK_OF[kind]}.${s.copy ? '' : ` It has to send its ${K.word}s once first: ${dumpSteps(kind)}.`}`, 'Start'))) return;
  await need(api, kind);
  s.hear = true;
  api.g.leaveGuards?.set(`ms6-${kind}`, { asks: () => s.hear, ask: async () => { hearOff(api, kind); return true; } });
  api.send(audition(kind, api.g.objectData?.[objectOf[kind]] ?? api.data, api.g.ctx));
  api.refresh?.();
}
function hearOff(api, kind) {
  const s = stateOf(api.g)[kind];
  s.hear = false; api.g.leaveGuards?.delete(`ms6-${kind}`);
  api.send(audition(kind, itemAt(s, kind, 0), api.g.ctx));
  api.toast(`${scratch(kind)} is as it was.`, 'good', 3000);
  api.refresh?.();
}
const actionsOf = (kind) => [
  { label: `Read ${KINDS[kind].word}s`, title: `Read them again, as the ${NAME} holds them now (${dumpSteps(kind)})`, needs: 'reply', run: async (api) => { await listen(api, kind); api.toast(`${KINDS[kind].count} ${KINDS[kind].word}s read.`, 'good', 3000); api.refresh?.(); } },
  { label: 'Hear edits', title: `Play every change at once, through ${scratch(kind)}`, needs: 'sysex', available: (g) => !stateOf(g)[kind].hear, run: (api) => hearOn(api, kind) },
  { label: 'Stop hearing edits', title: `Put ${scratch(kind)} back as it was`, needs: 'sysex', available: (g) => stateOf(g)[kind].hear, run: async (api) => hearOff(api, kind) },
  { label: 'Send changes', title: `Read the ${NAME}, put in what is marked "not sent", send it back`, needs: 'sysex', available: (g) => stateOf(g)[kind].edits.size > 0, run: (api) => sendChanges(api, kind) },
];
/** While edits are heard each change sends the whole thing (0.05 s); a newer change replaces one still waiting. */
const live = (kind) => (_p, _v, d, ctx) => (stateOf(ctx)[kind].hear ? audition(kind, d, ctx) : null);

// ------------------------------------------------------------------ tones
const optionText = (key, d) => { const p = PARAMS.find((x) => x.key === key), v = (d[p.offset] >> p.shift) & 15; return (p.options.find(([x]) => x === v)?.[1] ?? '').slice(2); };
export const toneWord = (d) => `${optionText('shapeA', d)} + ${optionText('shapeB', d)}, cutoff ${d[18]}`;
const toneIndex = (b, i) => b * M.BANK + i;
const toneSlots = memorySlots('tones', toneIndex, toneWord);
const tone = {
  key: 'tone', page: 'Tone', icon: '◆', label: 'Tone', size: M.TONE, init: M.initTone, autoLoad: false, params: PARAMS, cols: 3, name: () => '',
  layout: [G.a, G.b, G.mix, G.filter, G.lfo, G.vca, G.e1, G.e2].map((group) => ({ group })),
  groupInfo: {
    [G.e1]: { note: 'Always the volume; also what is set to envelope 1.', envelope: { keys: { attack: 'a1', decay: 'd1', sustain: 's1', release: 'r1' } } },
    [G.e2]: { note: 'Only what is set to envelope 2.', envelope: { keys: { attack: 'a2', decay: 'd2', sustain: 's2', release: 'r2' } } },
  },
  note: `Store keeps a tone in bank 6 or 7. The ${NAME} takes no single settings over MIDI: Hear edits plays every change through ${scratch('tones')} and puts that back afterwards.`,
  sendParam: live('tones'), actions: actionsOf('tones'),
  toSyx: (d) => M.message('tones', M.tidyTone(d)),
  fromSyx: (msgs) => { const m = msgs.find((x) => M.kindOf(x) === 'tones'); return m ? M.tidyTone(M.bytesOf(m).slice(0, M.TONE)) : null; },
  generator: {
    playInto: {
      slot: () => 0, bank: 0, label: () => scratch('tones'),
      read: async (api) => { const s = stateOf(api.g).tones; if (!s.copy || s.into) await listen(api, 'tones'); return Uint8Array.from(itemAt(s, 'tones', 0)); },
      write: (d, _slot, ctx) => { const s = stateOf(ctx).tones; s.into = true; s.copy?.set(M.tidyTone(d), 0); return audition('tones', d, ctx); },
    },
    note: `Put the ${NAME} on Bank 6 to hear the results.`,
  },
  slots: {
    ...toneSlots,
    label: 'Tones', banks: [[0, 'Bank 6'], [1, 'Bank 7'], ...upTo(M.ROM_BANKS).map((n) => [-1 - n, `Bank ${n + 1} (presets)`])],
    count: (b) => (b === 1 ? 32 : M.BANK), slotLabel: (b, i) => `${b < 0 ? -b : 6 + b}-${M.number(i)}`, name: toneWord,
    names: (b, ctx) => (b < 0 ? upTo(M.BANK).map((i) => romWord(-b, i)) : toneSlots.names(b, ctx)),
    readable: (b) => b >= 0 || !!fw.tables(),
    writable: (b) => b >= 0,
    fetch: async (api, b, i) => {
      if (b >= 0) return M.tidyTone(await toneSlots.fetch(api, b, i));
      const d = romTone(-b, i);
      if (!d) throw new Error(`The ${NAME} does not send its presets. Load them from a copy of its firmware first (Load from firmware).`);
      return d;
    },
    // 64 on is the next bank: with the unit on bank 6 every tone of the user's can be chosen
    recall: (b, i, ctx) => pc(ctx, b < 0 ? i : toneIndex(b, i)),
    note: (b) => (b < 0 ? `Play: put the ${NAME} on Bank ${-b} first, no message chooses a bank. It does not send its presets; Load from firmware reads them from a file.`
      : `Play: put the ${NAME} on Bank 6 first, no message chooses a bank. Edit waits until it sends its tones once: ${dumpSteps('tones')}.`),
  },
  toCommon, fromCommon,
};

// ------------------------------------------------------------------ performances: six instruments
const NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const noteName = (v) => `${NOTE[v % 12]}${Math.floor(v / 12) - 2}`; // the display's octaves: 60 is C3
const NOTES = upTo(96).map((i) => [i + 24, noteName(i + 24)]);
const BANKS = [...upTo(6).map((i) => [i + 1, String(i + 1)]), [7, '7 (not on the panel)']];
const TONE_VALUES = upTo(M.BANK).map((i) => ((i >> 3) + 1) << 4 | ((i & 7) + 1));
const toneChoices = (bank, ctx) => {
  const s = ctx ? stateOf(ctx).tones : null;
  return TONE_VALUES.slice(0, bank === 7 ? 32 : 64).map((v, i) => {
    const k = (bank - 6) * M.BANK + i, word = bank < 6 ? romWord(bank, i) : s?.copy || s?.edits.has(k) ? toneWord(itemAt(s, 'tones', k)) : '';
    return [v, `${M.number(i)}${word ? ` ${word}` : ''}`];
  });
};
const others = (d, n) => upTo(M.PARTS).filter((k) => k !== n).reduce((sum, k) => sum + Math.min(M.PARTS, d[k * M.PART + 1] & 15), 0);
const instrument = (n) => {
  const at = n * M.PART, f = (key, label, offset, more) => ({ key: `${key}${n}`, label, group: `Instrument ${n + 1}`, section: `i${n}`, offset: at + offset, size: 1, ...more, help: `${more.help ? `${more.help} ` : ''}Panel: ${n + 1}${more.number}.` });
  return [
    f('bank', 'Bank', 1, { number: 1, shift: 4, bits: 4, options: BANKS, relayout: true }),
    f('tone', 'Tone', 0, { number: 2, options: toneChoices(6), dynamic: (d, ctx) => ({ options: toneChoices(d[at + 1] >> 4, ctx) }) }),
    f('voices', 'Voices', 1, { number: 3, shift: 0, bits: 4, min: 0, max: M.PARTS, relayout: true, dynamic: (d) => ({ max: Math.max(d[at + 1] & 15, M.PARTS - others(d, n)) }), help: 'Six in all, over the six instruments. 0 is off.' }),
    f('channel', 'MIDI Channel', 4, { number: 6, shift: 0, bits: 4, options: upTo(16).map((v) => [v, String(v + 1)]) }),
    f('low', 'Bottom Limit', 2, { number: 4, options: NOTES }), f('high', 'Top Limit', 3, { number: 5, options: NOTES }),
    f('level', 'Volume', 4, { number: 7, shift: 4, bits: 4, min: 0, max: 15 }),
  ];
};
export const PERF_PARAMS = upTo(M.PARTS).flatMap(instrument);
export const perfWord = (d) => upTo(M.PARTS).filter((n) => d[n * M.PART + 1] & 15).map((n) => `${d[n * M.PART + 1] >> 4}-${d[n * M.PART].toString(16)} x${d[n * M.PART + 1] & 15}`).join(', ') || 'no voices';
const performance = {
  key: 'performance', page: 'Performance', icon: '▤', label: 'Performance', size: M.PERF, init: M.initPerf, autoLoad: false, params: PERF_PARAMS, cols: 2, name: () => '',
  namesFrom: ['tone'],
  sections: upTo(M.PARTS).map((n) => ({ key: `i${n}`, label: `Instrument ${n + 1}` })),
  note: `Six instruments share the six voices. Hear edits plays every change through ${scratch('perfs')} and puts that back afterwards.`,
  sendParam: live('perfs'), actions: actionsOf('perfs'), generator: false,
  multi: {
    page: 'MIDI channels', label: 'Instruments', count: M.PARTS, section: (n) => `i${n}`, partLabel: (n) => `Instrument ${n + 1}`,
    columns: [{ label: 'Bank', params: ['Bank'] }, { label: 'Tone', params: ['Tone'], role: 'patch' }, { label: 'Voices', params: ['Voices'] }, { label: 'Channel', params: ['MIDI Channel'], role: 'channel' }, { label: 'Range', params: ['Bottom Limit', 'Top Limit'] }, { label: 'Volume', params: ['Volume'] }],
    on: (n, d) => (d[n * M.PART + 1] & 15) > 0,
    note: 'Heard while Hear edits is on, or once the performance is stored. An instrument with no voices is off.',
  },
  toSyx: (d) => M.message('perfs', M.tidyPerf(d)),
  fromSyx: (msgs) => { const m = msgs.find((x) => M.kindOf(x) === 'perfs'); return m ? M.tidyPerf(M.bytesOf(m).slice(0, M.PERF)) : null; },
  slots: {
    ...memorySlots('perfs', (_b, i) => i, perfWord),
    label: 'Performances', banks: [[0, 'Bank 8']], count: M.PERFS, slotLabel: (_b, i) => KINDS.perfs.name(i), name: perfWord,
    recall: (_b, i, ctx) => pc(ctx, i),
    note: `Play: put the ${NAME} on Bank 8 first, no message chooses a bank. Edit waits until it sends its performances once: ${dumpSteps('perfs')}.`,
  },
  ...nativePerf(M.PERF, M.initPerf),
};

// ------------------------------------------------------------------ the unit's side of the messages, as the OS takes them
export function simulate() {
  const vary = (i) => { const d = M.initTone(); d[0] = (i % 3) << 4 | ((i >> 2) % 3); d[2] = (1 + (i % 2)) << 4 | (1 + ((i >> 1) % 2)); d[11] = (i * 5) % 12; d[18] = 25 + ((i * 11) % 70); d[19] = (i * 7) % 45; d[21] = (i * 9) % 50; d[25] = (i % 5) * 6; d[28] = 8 + ((i * 3) % 30); return M.tidyTone(d); };
  const perf = (i) => M.tidyPerf(upTo(M.PARTS).flatMap((p) => [TONE_VALUES[(i * 3 + p * 5) % 64], (i & 1 && p < 3 ? 0x62 : p ? 0x60 : i & 1 ? 0x62 : 0x66), 24, 119, 0xf0 | p]));
  const st = { ch: 0, bank: 6, at: 0, tones: Uint8Array.from(upTo(M.TONES).flatMap((i) => [...vary(i)])), perfs: Uint8Array.from(upTo(M.PERFS).flatMap((i) => [...perf(i)])), edit: null };
  const load = () => { st.edit = st.bank === 8 ? M.partFrom('perfs', st.perfs, st.at) : st.bank > 5 ? M.partFrom('tones', st.tones, (st.bank - 6) * 64 + st.at) : null; };
  load();
  return {
    state: st,
    panel: (kind) => M.message(kind, st[kind]),
    handle(b) {
      const kind = M.kindOf(b);
      if (kind) st[kind].set(M.bytesOf(b));
      else if (b[0] === (0xc0 | st.ch)) { if (st.bank !== 8) st.bank = b[1] > 63 && st.bank === 6 ? 7 : b[1] < 64 && st.bank === 7 ? 6 : st.bank; st.at = Math.min(b[1] & 63, st.bank === 7 ? 31 : 63); load(); }
      return null;
    },
  };
}

// ------------------------------------------------------------------ monitor text, library
const countOf = (raw, kind) => (raw.length - 6) / (2 * KINDS[kind].size);
const span = (raw, kind) => { const n = countOf(raw, kind), K = KINDS[kind]; return n === 1 ? `${K.word} ${K.name(0)}` : `${K.word}s ${K.name(0)} to ${K.name(n - 1)}`; };
const describe = (raw) => { if (!M.isOwn(raw)) return null; const kind = M.kindOf(raw); return kind ? `${NAME} ${span(raw, kind)}` : `${NAME} message, incomplete`; };
const libraryItems = (msgs) => msgs.flatMap((raw, m) => {
  const kind = M.kindOf(raw);
  if (!kind) return [];
  const K = KINDS[kind], d = M.bytesOf(raw);
  return upTo(countOf(raw, kind)).map((i) => { const data = M.tidy[kind](M.partFrom(kind, d, i)); return { key: `${m}-${i}`, label: `${kind === 'tones' ? 'Tone' : 'Performance'} ${K.name(i)}`, name: '', object: objectOf[kind], data, msgs: [M.message(kind, data)] }; });
});
/** What a send from outside the pages replaces. The copy is read again afterwards, unless it is just what is sent. */
function sendQuestion(msgs, ctx) {
  const lines = [];
  for (const raw of msgs) {
    const kind = M.kindOf(raw), s = kind && stateOf(ctx)[kind];
    if (!kind) continue;
    const d = M.bytesOf(raw);
    if (s.copy && M.same(s.copy.subarray(0, d.length), d)) continue;
    s.copy = null; lines.push(span(raw, kind));
  }
  return lines.length ? `This replaces ${lines.join(' and ')} of the ${NAME}. Go on?` : null;
}

const def = {
  simulate,
  coverage: `Edits all 59 settings of a tone and the six instruments of a performance, stores banks 6, 7 and 8, and plays every change while Hear edits is on. The ${NAME} sends its memory only from its panel: the editor says what to press. From its OS 8; checked against that OS running in an emulator, not on a real ${NAME}.`,
  sysex: { manufacturer: [0x36] },
  deviceId: false, identity: false, // its messages carry no number, and it answers nothing
  unitSetup: [
    { name: 'Bank', value: '6 for tones, 8 for performances', where: 'BANK until the first digit shows it', required: true, need: 'hearing what is chosen or edited here.', more: 'No MIDI message chooses a bank. On Bank 6 program changes 65-96 reach Bank 7.' },
    { name: 'Basic MIDI channel', value: 'the channel chosen here, or 0 (omni)', where: 'Bank 8, PLAY/EDIT, 8 1, VALUE UP or DOWN', required: true, need: 'choosing tones and performances.', more: 'The instruments of a performance play on their own channels.' },
    { name: 'Save tones / performances', value: 'when the editor asks', where: 'Bank 8, PLAY/EDIT, 7 1 (tones) or 7 2 (performances), VALUE UP', need: 'reading the memory: Edit, and Store past the first place.', more: 'It shows St or SP, then dn when it is done. Storing needs nothing on the unit.' },
  ],
  recognise: (raw) => !!M.kindOf(raw),
  isOwn: M.isOwn, isRequest: () => false,
  panelDump: { text: `${dumpSteps('tones')}; when dn shows, press 7 2 and VALUE UP for the performances`, quiet: 30000, expect: 2 },
  describe, libraryItems, sendQuestion,
  objects: [tone, performance],
  midiNotes: [
    'Notes 24-119 with velocity, pitch bend, channel pressure; controllers 1 modulation, 7 volume, 64 sustain pedal, 123 all notes off, 124 omni off, 125 omni on.',
    'Omni off sets the basic channel to 1.',
    'Program change 1-64 chooses 11-88 of the bank shown, 65-128 the same numbers of the next bank.',
    'With MIDI overflow on (Bank 8, 8 2) notes past the sixth voice go out again on MIDI OUT.',
  ],
};
withFirmware(def, fw, ['tone']);
def._test = { stateOf, fw, listen, sendChanges, hearOn, hearOff, tone, performance, toneChoices };
export default def;
