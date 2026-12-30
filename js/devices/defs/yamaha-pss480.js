// Yamaha PSS-480 / PSS-580 and PSS-680 (1988): PortaSound keyboards with a 2-operator FM synthesizer, 100 presets, 5 user voices, a
// Custom Drummer pattern, 5 accompaniment memories and 5 songs. From their own programs (65C02), run in an emulator
// (tools/yamaha/pss480_board.mjs); docs/devices/yamaha-pss480.md. Both have the same messages; yamaha-pss680.js is the second model.
//
// Over MIDI the unit takes each memory at any time and answers nothing; it sends all of them from its panel only. It has no edit buffer
// over MIDI: a voice is heard from its user memory, chosen by a program change.
import { emptyReport, COMMON_MODEL } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes } from './translate-helpers.js';
import { eg4Graph } from './yamaha-dx4.js';
import { firmwarePresets, withFirmware } from './firmware-presets.js';
import { keepOf, keepReads } from '../generic/groove/keep.js';
import * as M from './yamaha-pss480-format.js';
import * as V from './yamaha-pss480-voice.js';
import * as P from './yamaha-pss480-groove.js';
import { PRESETS } from './yamaha-pss480-data.js';

const { seq } = M, FAMILY = 'yamaha-pss480', SCRATCH = 4;
const chOf = (ctx) => (ctx?.channel ?? 0) & 15;
const pc = (ctx, n) => [0xc0 | chOf(ctx), n];
const opts = (l) => l.map((t, i) => [i, t]);
const clock = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const STEPS = 'press the MIDI transmit channel button twice, then +';
const PLACE = { voice: (i) => `voice bank ${i + 1}`, song: () => 'the song memory (all 5 songs)', accomp: (i) => `accompaniment memory ${i + 1}`, drums: () => 'the Custom Drummer pattern' };
const LABEL = { voice: (i) => `Voice bank ${i + 1}`, song: () => 'Songs 1-5', accomp: (i) => `Accompaniment ${i + 1}`, drums: () => 'Custom Drummer' };
const WORD = { voice: V.voiceWord, song: M.songWord, accomp: M.accompWord, drums: M.drumsWord };
const ALL = Object.entries(M.KINDS).flatMap(([kind, K]) => seq(K.count, (i) => [kind, i]));

/** The 100 presets in an image of the program ROM: as many voices as match the known ones. */
export function findPresets(image) {
  const size = 100 * M.VOICE;
  for (let at = 0; at + size <= image.length; at++) {
    if (V.identity(image.subarray(at, at + 32)) !== V.PRESET_0) continue;
    const n = seq(100).filter((i) => V.voiceWord(image.subarray(at + 32 * i, at + 32 * i + 32)) === PRESETS[i]).length;
    if (n > 90) return image.slice(at, at + size);
  }
  return null;
}

/** One model: { id, name, unit (for the file text) }. */
export function buildPss({ id, name: NAME, unit }) {
  // ---------------------------------------------------------------- the copy of the memory, a state per open device
  const states = new WeakMap();
  const fresh = () => ({ mem: new Map(), at: 0, waiting: null, hear: false, kept: null });
  const stateOf = (x) => { const key = x?.loadedKeys ?? x?.loaded ?? x; if (!states.has(key)) states.set(key, fresh()); return states.get(key); };
  const keyOf = (kind, i = 0) => `${kind}/${i}`;
  /** The copy stays when the device is opened again (groove/keep.js): the unit sends it from its panel only. */
  function mem(g) {
    const st = stateOf(g), K = keepOf(g), was = K.data.memory;
    if (was === st) return st;
    if (was) { if (!st.at) Object.assign(st, { mem: was.mem, at: was.at, old: true }); } else if (st.bound) Object.assign(st, { mem: new Map(), at: 0 }); // (another connection)
    st.bound = true; K.data.memory = st;
    return st;
  }
  const get = (st, kind, i) => st.mem.get(keyOf(kind, i));
  const whole = (st) => ALL.every(([k, i]) => get(st, k, i));
  const redraw = (g) => { g.emit?.('names', 'voice'); g.emit?.('groove-batch', { reload: true }); };
  function listen(api) {
    const st = stateOf(api.g);
    if (!st.waiting) st.waiting = hear(api).finally(() => { st.waiting = null; });
    return st.waiting;
  }
  function hear(api, first = 120000, next = 12000) {
    const tr = api.g?.transport, st = mem(api.g);
    if (!tr?.on) return Promise.reject(new Error('No MIDI input is open.'));
    api.toast?.(`On the ${NAME}: ${STEPS}. It sends for 5 seconds.`, 'info', 15000);
    return new Promise((resolve, reject) => {
      const got = new Map();
      let off = null, timer = null;
      const end = (f, x) => { clearTimeout(timer); off?.(); f(x); };
      const wait = (ms) => { clearTimeout(timer); timer = setTimeout(() => end(reject, new Error(got.size ? 'The memory arrived incomplete. Nothing was changed. Send it again.' : `Nothing arrived. On the ${NAME}: ${STEPS}.`)), ms); };
      wait(first);
      off = tr.on('sysex', (raw) => {
        if (!M.isData(raw)) return;
        const m = M.parse(raw);
        if (!m) { end(reject, new Error('The memory arrived damaged. Nothing was changed. Send it again.')); return; }
        got.set(keyOf(m.kind, m.i), m.data); wait(next);
        if (got.size < ALL.length) return;
        st.mem = got; st.at = Date.now(); st.old = false; redraw(api.g); end(resolve, st);
      });
      if (tr.sim?.panel && typeof tr._reply === 'function') tr.sim.panel().forEach((m) => tr._reply(m, 250)); // demo mode: as if the buttons were pressed
    });
  }
  const need = async (api) => { const st = mem(api.g); return whole(st) ? st : listen(api); };
  /** A stored item is in the editor's copy too; the message for the unit. */
  const put = (st, kind, i, d) => { st.mem.set(keyOf(kind, i), Uint8Array.from(d)); return M.message(kind, i, d); };
  const readAction = (after) => ({ label: 'Read memory', title: `Read it as the ${NAME} holds it now (${STEPS})`, needs: 'reply', run: async (api) => { const st = await listen(api); after?.(api, st); api.toast('Read.', 'good', 2500); api.refresh?.(); } });
  const fw = firmwarePresets({ id, unit, what: 'preset voices (00-99)', file: `the ${unit}'s program ROM (256 KB)`, size: 100 * M.VOICE, find: findPresets });

  // ---------------------------------------------------------------- voices
  const scratch = `voice bank ${SCRATCH + 1}`, audition = (d, ctx) => [M.message('voice', SCRATCH, V.tidyVoice(d)), pc(ctx, 100 + SCRATCH)];
  async function hearOn(api) {
    const st = mem(api.g);
    if (!(await api.confirm('Hear edits', `The ${NAME} has no edit buffer over MIDI. Every change here goes into ${scratch} and plays from there. What it holds now comes back when you stop. Stop before you close the browser, or the last edit stays there.${get(st, 'voice', SCRATCH) ? '' : ` It has to send its memory once first: ${STEPS}.`}`, 'Start'))) return;
    await need(api);
    st.hear = true; st.kept = get(st, 'voice', SCRATCH);
    api.g.leaveGuards?.set('pss480-voice', { asks: () => st.hear, ask: async () => { hearOff(api); return true; } });
    api.send(audition(api.g.objectData?.voice ?? api.data, api.g.ctx));
    api.refresh?.();
  }
  function hearOff(api) {
    const st = stateOf(api.g);
    st.hear = false; api.g.leaveGuards?.delete('pss480-voice');
    api.send(audition(get(st, 'voice', SCRATCH) ?? st.kept, api.g.ctx));
    api.toast('Voice bank 5 is as it was.', 'good', 3000);
    api.refresh?.();
  }
  const groupInfo = { [V.G.lamps]: { note: 'The unit takes these lamps from the voice when it is selected.' } };
  V.OPS.forEach(([, name], i) => {
    groupInfo[`${name}: ${V.G.env}`] = { envelope: false, draw: ({ data }) => {
      const [ar, d1, d2, sl, rr] = [data[6 + i] & 63, data[8 + i] & 63, data[10 + i] & 63, 15 - (data[12 + i] >> 4), data[12 + i] & 15];
      return eg4Graph({ ar: ar / 2, d1r: d1 / 2, d1l: sl, d2r: d2 / 2, rr }, `Attack ${ar}  Decay 1 ${d1}  Level ${sl}  Decay 2 ${d2}  Release ${rr}`);
    } };
  });
  const voice = {
    key: 'voice', page: 'Voice', icon: '◆', label: 'Voice', size: M.VOICE, init: V.initVoice, params: V.PARAMS, cols: 2, autoLoad: false, name: () => '',
    sections: [{ key: 'voice', label: 'Voice' }],
    layout: [V.G.fb, V.G.lamps, V.G.vib, ...V.OPS.flatMap(([, name]) => [V.G.level, V.G.freq, V.G.env, V.G.key].map((g) => `${name}: ${g}`))].map((group) => ({ group })),
    groupInfo,
    note: `Two operators: the modulator changes the tone of the carrier. Store keeps the voice in one of the 5 voice banks. Hear edits plays every change through ${scratch} and puts that back afterwards.`,
    sendParam: (_p, _v, d, ctx) => (stateOf(ctx).hear ? audition(d, ctx) : null),
    sendAll: { memory: true, label: 'Send to bank 5', title: `Put the voice into ${scratch} and select it`, build: (d, ctx) => { const st = stateOf(ctx); if (!st.hear) st.mem.set(keyOf('voice', SCRATCH), V.tidyVoice(d)); return audition(d, ctx); } },
    toSyx: (d) => M.message('voice', SCRATCH, V.tidyVoice(d)),
    fromSyx: (msgs) => { for (const r of msgs) { const m = M.parse(r); if (m?.kind === 'voice') return m.data; } return null; },
    actions: [
      readAction(),
      { label: 'Hear edits', title: `Play every change at once, through ${scratch}`, needs: 'sysex', available: (g) => !stateOf(g).hear, run: hearOn },
      { label: 'Stop hearing edits', title: `Put ${scratch} back as it was`, needs: 'sysex', available: (g) => stateOf(g).hear, run: async (api) => hearOff(api) },
    ],
    slots: {
      label: 'Voices', banks: [['u', 'Voice banks 1-5'], ['p', 'Presets 00-99']], count: (b) => (b === 'u' ? M.BANKS : 100), slotLabel: (b, i) => (b === 'u' ? `Bank ${i + 1}` : String(i).padStart(2, '0')),
      names: (b, ctx) => { if (b === 'p') return PRESETS; const st = stateOf(ctx); return get(st, 'voice', 0) ? seq(M.BANKS, (i) => { const d = get(st, 'voice', i); return d ? V.voiceWord(d) || 'Own voice' : ''; }) : null; },
      namesOnOpen: false, needs: 'reply', storeNeeds: 'sysex', name: V.voiceWord,
      scannable: (b) => b === 'u', writable: (b) => b === 'u', readable: (b) => b === 'u' || !!fw.whole(),
      scanBank: async (api, _b, onName) => { const st = await listen(api); seq(M.BANKS).forEach((i) => onName(i, V.voiceWord(get(st, 'voice', i)) || 'Own voice')); },
      scanNote: () => `After this, on the ${NAME}: ${STEPS}. It takes 5 seconds.`,
      fetch: async (api, b, i) => {
        if (b === 'u') return Uint8Array.from(get(await need(api), 'voice', i));
        const w = fw.whole();
        if (!w) throw new Error(`The ${NAME} does not send its presets. Load them from a copy of its firmware first (Load from firmware), or store the preset into a voice bank at the unit.`);
        return w.slice(32 * i, 32 * i + 32);
      },
      recall: (b, i, ctx) => pc(ctx, b === 'u' ? 100 + i : i),
      store: (_b, i, ctx, d) => put(stateOf(ctx), 'voice', i, V.tidyVoice(d)),
      storeQuestion: (_b, i, ctx) => { const st = stateOf(ctx), was = get(st, 'voice', i), w = was && V.voiceWord(was); return `Store into ${PLACE.voice(i)}? This replaces ${w ? `"${w}"` : 'the voice that is there'}${st.at ? ` (read at ${clock(st.at)})` : ''}.`; },
      note: (b) => (b === 'u' ? `Play selects the bank. Edit waits until the ${NAME} sends its memory once: ${STEPS}.` : 'Play selects the preset. Load from firmware makes the presets ready to edit.'),
    },
    toCommon: V.toCommon, fromCommon: V.fromCommon,
    generator: {
      exclude: ['vibOn', 'susOn'],
      playInto: { slot: () => SCRATCH, bank: 'u', label: () => scratch, read: async (api) => Uint8Array.from(get(await need(api), 'voice', SCRATCH)), write: (d, _slot, ctx) => { stateOf(ctx).mem.set(keyOf('voice', SCRATCH), V.tidyVoice(d)); return audition(d, ctx); } },
    },
  };

  // ---------------------------------------------------------------- the Custom Drummer pattern: what the grid does not show
  const level = (key, label, i, help) => ({ key, label, group: 'Levels', offset: M.LEVEL_AT + i, min: 0, max: 31, help });
  const drums = {
    key: 'drums', page: 'Pattern settings', icon: '▤', label: 'Custom Drummer pattern', size: M.DRUMS, init: M.initDrums, cols: 2, autoLoad: false, generator: false, notLive: true, name: () => '',
    params: [
      { key: 'beats', label: 'Length', group: 'Pattern', offset: 0, bits: 3, options: seq(8, (i) => [i, `${i + 1} beat${i ? 's' : ''}`]), help: 'Beats after the end stay in the pattern, unheard.' },
      { key: 'rec', label: 'Recording on the unit', group: 'Pattern', offset: 0, shift: 3, bits: 1, options: opts(['8 steps in a beat', '6 steps in a beat (triplets)']), help: 'Only for hits that you play on the keyboard. What is in the pattern stays. A pattern of one beat always goes out with triplets.' },
      level('hit', 'Hits', 0), level('roll', 'Rolls', 1), level('softHit', 'Soft hits', 2), level('softRoll', 'Soft rolls', 3),
    ],
    note: 'The length and the levels of the pattern. Its steps are on the Pattern page.',
    sendAll: { memory: true, label: `Send to ${NAME}`, title: 'Replace the Custom Drummer pattern', question: () => `This replaces the Custom Drummer pattern of the ${NAME} and stops its rhythm. Go on?`, build: (d, ctx) => put(stateOf(ctx), 'drums', 0, M.tidyDrums(d)) },
    toSyx: (d) => M.message('drums', 0, M.tidyDrums(d)),
    fromSyx: (msgs) => { for (const r of msgs) { const m = M.parse(r); if (m?.kind === 'drums') return M.tidyDrums(m.data); } return null; },
    actions: [readAction((api, st) => api.g.setObjectData?.('drums', M.tidyDrums(get(st, 'drums')), { fromUnit: true }))],
    toCommon: (d) => ({ model: COMMON_MODEL, kind: 'sequence', name: '', extra: { family: `${FAMILY}-drums`, model: FAMILY, drums: toBase64(d), match: hashBytes(d) } }),
    fromCommon: (c, base) => {
      const r = emptyReport(), d = c?.extra?.family === `${FAMILY}-drums` && c.extra.drums ? fromBase64(c.extra.drums) : null;
      if (d?.length === M.DRUMS) { r.mapped.push('the whole pattern'); return { data: M.tidyDrums(d), report: r }; }
      r.dropped.push('patterns of another model');
      return { data: Uint8Array.from(base?.length === M.DRUMS ? base : M.initDrums()), report: r };
    },
  };
  const kit = { key: 'r', label: 'Sounds', map: seq(P.LAST_SOUND, (i) => ({ note: P.FIRST_NOTE + 1 + i, sound: `Sound ${i + 1}`, pad: '', label: `Sound ${i + 1}` })), note: 'The keyboard has no names for the sounds in its memory. Click a name to hear it.' };
  const groove = {
    pages: ['pattern'], ppq: P.PPQ, parts: P.PARTS, kits: () => kit, kitsLocal: true,
    patterns: keepReads({
      label: 'Pattern', banks: [['u', 'Memory']], count: 1, slotLabel: () => 'Custom Drummer',
      note: `The one pattern of the Custom Drummer. In a beat a sound has 8 steps (1/32) or 6 (1/16 triplets). A roll sounds as long as its steps are side by side. The length and the levels are on the Pattern settings page. Get waits until the ${NAME} sends its memory once: ${STEPS}. Send replaces the pattern and stops the rhythm.`,
      read: async (api) => { mem(api.g); return P.toGroove(get(await listen(api), 'drums')); },
      open: (api) => { const d = get(mem(api.g), 'drums'); return d ? P.toGroove(d) : null; },
      age: (api) => { const st = mem(api.g); return get(st, 'drums') && st.at ? { text: `Read ${clock(st.at)}${st.old ? ', may be out of date' : ''}`, title: `To read again: Get, then on the ${NAME} ${STEPS}` } : null; },
      write: async (api, _b, _i, p) => {
        const { bytes, lines } = P.fromGroove(p);
        api.send([put(mem(api.g), 'drums', 0, bytes)]);
        if (api.g.loadedKeys?.has('drums')) api.g.setObjectData?.('drums', bytes, { fromUnit: true });
        return lines;
      },
      writable: () => true,
      empty: () => P.toGroove(M.initDrums()),
      grids: [[24, '1/4'], [12, '1/8'], [6, '1/16'], [3, '1/32'], [8, '1/8 triplet'], [4, '1/16 triplet']],
      lengths: [[1, '1 bar'], [2, '2 bars']],
      limits: { grid: 1, length: M.BEATS * P.PPQ, velocity: [1, 127], range: [P.FIRST_NOTE + 1, P.FIRST_NOTE + P.LAST_SOUND] },
      toSyx: (p) => M.message('drums', 0, P.fromGroove(p).bytes),
    }, { key: () => null, why: `Select Get, then on the ${NAME} ${STEPS}` }),
    audition: (_part, note, vel) => [[0x9f, note, vel], [0x8f, note, 0]],
    transport: { tempo: { min: 10, max: 220, step: 1 }, start: () => [[0xfa]], stop: () => [[0xfc]], clock: 'send', note: `Start and Stop run the rhythm of the ${NAME} at its own tempo. It plays this pattern when the Custom Drummer memory is on at the unit.` },
    preview: { label: 'Editor plays', unitLabel: `${NAME} plays`, note: 'The pattern as it is here, on the sounds of the keyboard. Soft hits and rolls have their levels only when the unit plays.', channel: () => 15 },
    record: { live: { sources: ['inputs'], note: 'Notes go into the part shown.' } },
  };

  // ---------------------------------------------------------------- demo mode: the unit's side, as its program does it
  function simulate() {
    const vary = (i) => { const d = V.initVoice(); d.set([1 + i, 1, 30 + 7 * i, 6, 0, 0, 60 - 4 * i, 50, 12, 10, 8 + 0x40 * (i & 3), 9, 0x36, 0x27, i << 3, 0x30], 0); d[21] = 10 * i; d[23] = i & 1 ? 0x80 : 0; return d; };
    const beat = M.initDrums();
    [[13, [0, 96]], [19, [48, 144]], [31, seq(16, (k) => 12 * k)]].forEach(([s, ticks], r) => { beat[M.SOUND_AT + r] = s; for (const t of ticks) beat[M.STEPS_AT + 8 * r + Math.floor(t / 24)] |= 0x80 >> (t % 24) / 3; });
    const start = () => ({ voice: seq(M.BANKS, vary), song: [new Uint8Array(M.SONG)], accomp: seq(M.BANKS, () => new Uint8Array(M.ACCOMP)), drums: [beat.slice()], voiceNow: 0, running: false });
    const st = start(), first = seq(M.BANKS, vary);
    return {
      state: st,
      panel: () => ALL.map(([k, i]) => M.message(k, i, st[k][i])),
      handle(b) {
        if (b[0] === 0xfa || b[0] === 0xfc) { st.running = b[0] === 0xfa; return null; }
        if ((b[0] & 0xf0) === 0xc0) { st.voiceNow = b[1]; return null; }
        if (!M.isData(b) || !(b[3] < 4)) return null;
        const m = M.parse(b), kind = ALL.map(([k]) => k).filter((k, i, l) => l.indexOf(k) === i)[b[3]], i = (b[4] << 4 | b[5]) % M.KINDS[kind].count;
        if (m) st[m.kind][m.i] = m.data;
        else st[kind][i] = kind === 'voice' ? first[i] : new Uint8Array(M.KINDS[kind].size); // (damaged: the unit empties the memory)
        st.running = false;
        return null;
      },
    };
  }

  // ---------------------------------------------------------------- monitor text, library
  function describe(raw) {
    if (!M.isData(raw)) return null;
    const m = M.parse(raw);
    if (!m) return `${NAME} data, damaged or cut short`;
    const w = WORD[m.kind](m.data);
    return `${NAME} ${LABEL[m.kind](m.i).toLowerCase()}${w ? ` (${w})` : ''}`;
  }
  const libraryItems = (msgs) => msgs.flatMap((raw, k) => {
    const m = M.parse(raw);
    if (!m) return [];
    const own = m.kind === 'voice' || m.kind === 'drums';
    return [{ key: String(k), label: LABEL[m.kind](m.i), name: m.kind === 'voice' ? V.voiceWord(m.data) : m.kind === 'drums' ? '' : WORD[m.kind](m.data), object: own ? m.kind : null, data: own ? m.data : undefined, msgs: [M.message(m.kind, m.i, m.data)] }];
  });
  /** What a send from outside the pages replaces. */
  function sendQuestion(msgs) {
    const list = [...new Set(msgs.map((r) => M.parse(r)).filter(Boolean).map((m) => PLACE[m.kind](m.i)))];
    if (!list.length) return null;
    const what = list.length === ALL.length ? 'the whole memory: 5 voices, 5 songs, 5 accompaniments and the Custom Drummer pattern' : list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list.at(-1)}` : list[0];
    return `This replaces ${what} of the ${NAME} and stops its rhythm. Go on?`;
  }

  const def = {
    simulate,
    coverage: `Edits all of the FM voice, more than the panel does, and stores it in the 5 voice banks. Edits the Custom Drummer pattern step by step. Songs and accompaniments are saved and put back whole, not edited. The ${NAME} sends its memory only from its panel: the editor says what to press. Checked with its own program in an emulator, not on hardware.`,
    credits: { text: 'Portasound JS, a free editor by Matt Montag, was used for reference and for the list of preset names. None of its code is here. Thanks to its author.', link: 'Portasound JS', href: 'https://github.com/mmontag/portasound-js' },
    sysex: { manufacturer: [0x43] },
    deviceId: false, identity: false, // its messages carry no number, and it answers nothing
    unitSetup: [
      { name: 'Memory dump', value: 'when the editor asks', where: 'MIDI transmit channel button twice, then +', need: 'reading voices, the pattern, songs and accompaniments.' },
      { name: 'Receive channels', value: 'the channel selected here, on', where: 'MIDI receive channel filter', need: 'selecting voices and playing.', more: 'All channels are on after power on. A minus before the number means off. Memories are taken on every channel.' },
      { name: 'Channel 16', value: 'on', where: 'MIDI receive channel filter', need: 'playing the percussion sounds from this editor.' },
    ],
    recognise: (raw) => !!M.parse(raw),
    isOwn: (raw) => M.isData(raw), isRequest: () => false,
    // a damaged message would empty a memory: nothing is sent then
    beforeWrite: async (_api, msgs) => { for (const raw of msgs) { const why = M.refuse(raw); if (why) throw new Error(why); } return true; },
    gapAfter: (m) => (m[0] === 0xf0 ? 10 : 0), // it needs no pause (measured in the emulator); a little air
    panelDump: { text: `${STEPS} (5 seconds)`, quiet: 5000, expect: ALL.length },
    describe, libraryItems, sendQuestion, groove,
    objects: [voice, drums],
    midiNotes: [
      `Voice: notes 36-96 (velocity has no effect), ${id === 'yamaha-pss680' ? 'pitch bend, ' : ''}controllers 1 vibrato, 64 sustain and 65 portamento as switches. Program change 0-99 presets, 100-104 voice banks 1-5.`,
      'Channel 16: notes 33-79 play the percussion sounds, program change 0-99 selects the rhythm. Start and Stop run it.',
      'In the sound source mode channels 1 to 15 each play their own voice, notes 24-108 with velocity, up to 12 notes at once.',
    ],
  };
  withFirmware(def, fw, ['voice']);
  def._test = { stateOf, fw, SCRATCH, id };
  return def;
}
export default buildPss({ id: 'yamaha-pss480', name: 'PSS-480', unit: 'PSS-480' });
