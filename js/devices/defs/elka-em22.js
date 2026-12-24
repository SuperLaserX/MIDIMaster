// Elka EM-22 (1987): analog synthesizer module, six voices of two DCOs, a filter and two five-stage envelopes; 64 presets in ROM (1-64), 32
// in its memory (65-96), 16 programs of two presets with how they play. Read from its own OS 3.1 (TMS7002) and checked by running it
// (tools/elka/em22/); docs/devices/elka-em22.md.
//
// F0 2F <what><channel> 06 <number> ...: asks for a preset (5n) or a program (3n), stores one (4n, 2n), chooses a program (6n). A store goes
// straight into the memory; there is no edit buffer and no message for one setting. A stored preset is heard once it is chosen again, and the
// unit does nothing when the preset it already plays is chosen: another one goes first.
import { programText, askFor, message, parse, what } from './elka-em22-messages.js';
import * as D from './elka-em22-data.js';
import { toCommon, fromCommon, nativeProgram } from './elka-em22-translate.js';

const { PARAMS, PROGRAM_PARAMS, G, PG, ROMS, INTERNAL, PROGRAMS, P, two } = D;
const NAME = 'EM-22';
const upTo = (n) => Array.from({ length: n }, (_, i) => i);
const chOf = (ctx) => (ctx?.channel ?? 0) & 15;
const pc = (ctx, n) => [0xc0 | chOf(ctx), n];
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

// ------------------------------------------------------------------ reading and storing: one kind each
const KINDS = {
  preset: { word: 'preset', size: D.PRESET, tidy: D.tidyPreset, name: (n) => two(n + 1), scratch: ROMS + INTERNAL - 1 },
  program: { word: 'program', size: D.PROGRAM, tidy: D.tidyProgram, name: (n) => `PR ${n + 1}`, scratch: PROGRAMS - 1 },
};
const read = async (api, kind, n) => api.request(askFor(kind, n, api.ctx), (raw) => { const m = parse(raw); return m?.kind === kind && m.number === n; }, (raw) => KINDS[kind].tidy(parse(raw).data));
const isThere = async (api, kind, n, d) => same(await read(api, kind, n), KINDS[kind].tidy(d));
const put = (kind, n, d, ctx) => message(kind, n, KINDS[kind].tidy(d), ctx);
/** A store by the user: into the place edits are heard through, it is also what comes back there. */
const keep = (kind, n, d, ctx) => { const s = stateOf(ctx)[kind]; if (s.hear && n === KINDS[kind].scratch) s.kept = KINDS[kind].tidy(d); return put(kind, n, d, ctx); };
const choosePreset = (n, ctx) => pc(ctx, n);
/** By its own message, which it always takes, and by program change, which also brings back what was changed on its panel. */
const chooseProgram = (n, ctx) => [[0xf0, 0x2f, 0x60 | chOf(ctx), 6, n, 0xf7], pc(ctx, 96 + n)];

// ------------------------------------------------------------------ hearing an edit: through the last place of the memory
const states = new WeakMap();
/** By what one open device keeps: its ctx is a new object at every use. */
const stateOf = (x) => { const c = x.ctx ?? x, k = c.loaded ?? c; if (!states.has(k)) states.set(k, { preset: { hear: false, kept: null }, program: { hear: false, kept: null } }); return states.get(k); };
const scratch = (kind) => `${KINDS[kind].word} ${KINDS[kind].name(KINDS[kind].scratch)}`;
function audition(kind, d, ctx) {
  const n = KINDS[kind].scratch;
  if (kind === 'preset') return [put(kind, n, d, ctx), choosePreset(n - 1, ctx), choosePreset(n, ctx)];
  // heard on the channel this page sends on, or the unit would stop listening to it
  const e = Uint8Array.from(d); e[P.ch1] = 2 * chOf(ctx) + 1; e[P.pc] = 1;
  return [put(kind, n, e, ctx), ...chooseProgram(n, ctx)];
}
async function hearOn(api, kind) {
  const s = stateOf(api.g)[kind];
  if (!(await api.confirm('Hear edits', `The ${NAME} has no edit buffer over MIDI. Every change here goes into ${scratch(kind)} and plays from there; what it holds now comes back when you stop.${kind === 'program' ? ' It plays on the channel chosen on the Connect page.' : ''} Stop before you close the browser, or the last edit stays there.`, 'Hear edits'))) return;
  s.kept = await read(api, kind, KINDS[kind].scratch);
  s.hear = true;
  api.g.leaveGuards?.set(`em22-${kind}`, { asks: () => s.hear, ask: async () => { hearOff(api, kind); return true; } });
  api.send(audition(kind, api.g.objectData?.[kind] ?? api.data, api.g.ctx));
  api.refresh?.();
}
function hearOff(api, kind) {
  const s = stateOf(api.g)[kind], n = KINDS[kind].scratch, ctx = api.g.ctx;
  const kept = s.kept; s.hear = false; s.kept = null; api.g.leaveGuards?.delete(`em22-${kind}`);
  // a program is not chosen again: its own channel may be another one
  api.send(kind === 'preset' ? [put(kind, n, kept, ctx), choosePreset(n - 1, ctx), choosePreset(n, ctx)] : [put(kind, n, kept, ctx)]);
  api.toast(`${scratch(kind)[0].toUpperCase()}${scratch(kind).slice(1)} is as it was.`, 'good', 3000);
  api.refresh?.();
}
const hearing = (kind) => ({
  actions: [
    { label: 'Hear edits', title: `Play every change at once, through ${scratch(kind)}`, needs: 'reply', available: (g) => !stateOf(g)[kind].hear, run: (api) => hearOn(api, kind) },
    { label: 'Stop hearing edits', title: `Put ${scratch(kind)} back as it was`, needs: 'sysex', available: (g) => stateOf(g)[kind].hear, run: async (api) => hearOff(api, kind) },
  ],
  warning: (ctx) => (stateOf(ctx)[kind].hear ? `${scratch(kind)[0].toUpperCase()}${scratch(kind).slice(1)} holds your edits until you press Stop hearing edits.` : 'Changes are not heard yet: press Hear edits.'),
  /** While edits are heard each change sends the whole thing (0.03 s); a newer change replaces one still waiting. */
  sendParam: (_p, _v, d, ctx) => (stateOf(ctx)[kind].hear ? audition(kind, d, ctx) : null),
});
const oneOf = (kind) => ({
  toSyx: (d, ctx) => put(kind, kind === 'preset' ? ROMS : 0, d, ctx),
  fromSyx: (msgs) => { const m = msgs.map(parse).find((x) => x?.kind === kind); return m ? KINDS[kind].tidy(m.data) : null; },
});

// ------------------------------------------------------------------ presets
const place = (b, i) => (b ? i : ROMS + i); // bank 0 its memory, bank 1 its ROM
const envelope = (n) => ({ rates: [`a${n}`, `d${n}`, `c${n}`, `r${n}`], levels: [1, `b${n}`, `s${n}`, 0], sustain: 2 });
const preset = {
  key: 'preset', page: 'Preset', icon: '◆', label: 'Preset', size: D.PRESET, init: D.initPreset, autoLoad: false, params: PARAMS, cols: 3, name: D.nameOf,
  layout: [G.d1, G.d2, G.mix, G.vcf, G.lfo, G.vca, G.e1, G.e2].map((group) => ({ group })),
  groupInfo: { [G.e1]: { note: 'Always the volume; also what is set to envelope 1.', envelope: envelope(1) }, [G.e2]: { note: 'Only what is set to envelope 2.', envelope: envelope(2) } },
  nameField: {
    length: 10, upper: true, allow: (c) => (c >= 32 && c < 91) || c === 95, help: 'Up to 10 capitals, digits and signs.',
    get: D.nameOf, set: D.setName, // goes with the next change or Store
  },
  note: 'Store keeps a preset in 65-96.',
  ...hearing('preset'), ...oneOf('preset'),
  generator: {
    parts: [{ key: 'osc', label: 'Oscillators', groups: [G.d1, G.d2, G.mix] }, { key: 'vcf', label: 'Filter', groups: [G.vcf] }, { key: 'env', label: 'Envelopes', groups: [G.e1, G.e2] }, { key: 'amp', label: 'LFO, VCA, chorus', groups: [G.lfo, G.vca] }],
    playInto: {
      slot: () => KINDS.preset.scratch, bank: 0, label: () => scratch('preset'),
      read: async (api, n) => stateOf(api.g).preset.kept ?? read(api, 'preset', n), write: (d, _n, ctx) => audition('preset', d, ctx),
    },
  },
  slots: {
    label: 'Presets', banks: [[0, 'Memory (65-96)'], [1, 'ROM (1-64)']], count: (b) => (b ? ROMS : INTERNAL), slotLabel: (b, i) => two(place(b, i) + 1), name: D.nameOf,
    writable: (b) => b === 0,
    fetch: (api, b, i) => read(api, 'preset', place(b, i)),
    fetchName: async (api, b, i) => D.nameOf(await read(api, 'preset', place(b, i))),
    recall: (b, i, ctx) => choosePreset(place(b, i), ctx),
    store: (b, i, ctx, d) => keep('preset', place(b, i), d, ctx),
    stored: (api, b, i, d) => isThere(api, 'preset', place(b, i), d),
    note: `Play needs MIDI PROG.CHANGE on in the program the ${NAME} plays.`,
  },
  toCommon, fromCommon,
};

// ------------------------------------------------------------------ programs
const soundName = (v) => (v <= ROMS ? D.ROM_NAMES[v - 1] : `Preset ${v}`);
const program = {
  key: 'program', page: 'Program', icon: '▤', label: 'Program', size: D.PROGRAM, init: D.initProgram, autoLoad: false, params: PROGRAM_PARAMS, cols: 2, name: () => '',
  namesFrom: ['preset'],
  layout: ['Sound 1', 'Sound 2', PG.split, PG.play, PG.midi].map((group) => ({ group })),
  ...hearing('program'), ...oneOf('program'), generator: false,
  multi: {
    page: 'MIDI channels', label: 'Sounds', count: 2, section: (n) => `s${n + 1}`, partLabel: (n) => `Sound ${n + 1}`,
    columns: [{ label: 'Preset', params: ['Preset'], role: 'patch' }, { label: 'Channel', params: ['MIDI Channel'], role: 'channel' }],
    channels: upTo(16).map((i) => [2 * i + 1, String(i + 1)]),
    on: (n, d) => n === 0 || !!d[P.split],
    note: 'Sound 2 plays only with the split on. Sound 1\'s channel is also the one for program changes and SysEx.',
  },
  slots: {
    label: 'Programs', banks: [[0, 'Programs']], count: PROGRAMS, slotLabel: (_b, i) => KINDS.program.name(i), name: (d) => `${soundName(d[P.sound1])}${d[P.split] ? ` + ${soundName(d[P.sound2])}` : ''}`,
    fetch: (api, _b, i) => read(api, 'program', i),
    recall: (_b, i, ctx) => chooseProgram(i, ctx),
    store: (_b, i, ctx, d) => keep('program', i, d, ctx),
    stored: (api, _b, i, d) => isThere(api, 'program', i, d),
    note: `A program has its own MIDI channel: after choosing one on another channel, the ${NAME} answers only there.`,
  },
  ...nativeProgram,
};

// ------------------------------------------------------------------ the unit's side of the messages, as the OS takes them
export function simulate() {
  const sound = (i, name) => { const d = D.setName(D.initPreset(), name), v = (n, k) => (i * n) % k; Object.entries({ 1: 2 + v(3, 14), 4: v(1, 4), 10: v(11, 64), 22: v(13, 64), 51: 30 + v(17, 90), 52: v(7, 90), 57: v(23, 128), 31: i % 3 ? 127 : 60, 36: 40 + v(5, 80), 47: i % 4 }).forEach(([k, x]) => { d[k] = x; }); return D.tidyPreset(d); };
  const st = {
    presets: [...D.ROM_NAMES.map((n, i) => sound(i, n)), ...upTo(INTERNAL).map((i) => sound(i + 7, `DEMO ${i + 1}`))],
    programs: upTo(PROGRAMS).map((i) => { const d = D.initProgram(); d[0] = 1 + ((i * 7) % 96); d[1] = 1 + ((i * 11) % 96); d[15] = i % 4 === 3 ? 1 : 0; return d; }), at: 0, sound: 1, edit: null,
  };
  const channel = () => D.SHOWN.half(st.now[P.ch1]) - 1; // -1: omni
  const choose = (n) => { st.at = n; st.now = st.programs[n].slice(); st.sound = st.now[0]; st.edit = st.presets[st.sound - 1].slice(); };
  choose(0);
  return {
    state: st,
    handle(b) {
      const c = b[0] & 15, mine = (x) => channel() < 0 || x === channel(), m = what(b);
      if (m && (m.cmd === 6 || mine(b[2] & 15))) {
        const list = m.kind === 'preset' ? st.presets : st.programs, back = { channel: Math.max(0, channel()) };
        if (m.cmd === 6) choose(m.number & 15);
        else if (m.ask) { if (list[m.number]) return [message(m.kind, m.number, list[m.number], back)]; } else if (m.data && (m.kind === 'program' ? m.number < 16 : m.number >= ROMS && m.number < 96)) list[m.number] = Uint8Array.from(m.data);
      } else if ((b[0] & 0xf0) === 0xc0 && mine(c) && st.now[P.pc]) {
        if (b[1] >= 96) choose(b[1] & 15); else if (st.sound !== b[1] + 1) { st.sound = b[1] + 1; st.edit = st.presets[b[1]].slice(); }
      }
      return null;
    },
  };
}

// ------------------------------------------------------------------ monitor text, library
const isOwn = (raw) => raw[0] === 0xf0 && raw[1] === 0x2f && raw[3] === 6;
function describe(raw) {
  const m = what(raw);
  if (!m) return isOwn(raw) ? `${NAME} message, incomplete` : null;
  if (m.cmd === 6) return `${NAME}: program ${programText(m.number)} chosen`;
  const at = `${m.kind} ${KINDS[m.kind].name(m.number)}`;
  return m.ask ? `Ask the ${NAME} for ${at}` : m.data ? `${NAME} ${at}${m.kind === 'preset' ? ` ${D.nameOf(D.tidyPreset(m.data))}` : ''}` : `${NAME} ${at}, incomplete`;
}
const libraryItems = (msgs) => msgs.flatMap((raw, k) => {
  const m = parse(raw);
  if (!m) return [];
  const data = KINDS[m.kind].tidy(m.data);
  return [{ key: String(k), label: `${m.kind === 'preset' ? 'Preset' : 'Program'} ${KINDS[m.kind].name(m.number)}`, name: m.kind === 'preset' ? D.nameOf(data) : '', object: m.kind, data, msgs: [raw] }];
});
const inRom = (raw) => { const m = parse(raw); return m?.kind === 'preset' && m.number < ROMS ? 'a ROM preset: store it into 65-96 from the Preset page' : null; };
const step = (kind, n, entry, more) => ({ label: `${kind === 'preset' ? 'Preset' : 'Program'} ${KINDS[kind].name(n)}`, bytes: (ctx) => askFor(kind, n, ctx), accept: (raw) => { const m = parse(raw); return m?.kind === kind && m.number === n; }, expect: 1, retry: 1, seconds: 0.06, entry, group: entry, ...more });
const DUMP = [
  ...upTo(INTERNAL).map((i) => step('preset', ROMS + i, 'Presets 65-96')), ...upTo(PROGRAMS).map((i) => step('program', i, 'Programs')),
  ...upTo(ROMS).map((i) => step('preset', i, 'ROM presets 1-64', { optional: true })),
];

const def = {
  simulate,
  coverage: `Edits all 60 settings and the name of a preset and everything a program holds, stores presets 65-96 and the 16 programs, reads the ROM presets, and plays every change while Hear edits is on. From its OS 3.1; checked against it in an emulator, not on a unit.`,
  sysex: { manufacturer: [0x2f] },
  deviceId: false, identity: false, // its messages carry the MIDI channel, and it answers no identity request
  unitSetup: [
    { name: 'MIDI', value: 'On (a button of the front panel)', required: true, need: 'everything: when it is off the unit drops all it receives.' },
    { name: 'LEFT SPLIT/FULL', value: 'the channel chosen here, or 00 (omni)', where: 'edit setting 69', required: true, need: 'reading, storing and playing.', more: 'Setting numbers: start editing, press - for PRESETS BANK, then type the number at WHICH PARAMETER? and enter it. It belongs to the program: store the program to keep it.' },
    { name: 'MIDI PROG.CHANGE', value: '1', where: 'edit setting 71', required: true, need: 'choosing presets from here, and Hear edits.', more: 'Also part of the program.' },
  ],
  recognise: (raw) => !!parse(raw),
  isOwn, isRequest: (raw) => !!what(raw)?.ask,
  describe, libraryItems,
  fullDump: DUMP,
  requests: [{ label: 'Preset 65', bytes: (ctx) => askFor('preset', ROMS, ctx) }, { label: 'Program PR 1', bytes: (ctx) => askFor('program', 0, ctx) }],
  // a dump carries the channel it was made on; the unit takes only its own
  rewriteOnSend: (raw, ctx) => { const m = parse(raw); return m ? [message(m.kind, m.number, m.data, ctx)] : null; },
  skipOnSend: inRom,
  sendQuestion: (msgs) => {
    const at = (kind) => msgs.map(parse).filter((m) => m?.kind === kind && !(kind === 'preset' && m.number < ROMS)).map((m) => KINDS[kind].name(m.number)), a = at('preset'), b = at('program');
    const say = (word, l) => (l.length ? `${word}${l.length > 1 ? 's' : ''} ${l.length > 4 ? `${l[0]} to ${l.at(-1)}` : l.join(', ')}` : '');
    return a.length + b.length ? `This replaces ${[say('preset', a), say('program', b)].filter(Boolean).join(' and ')} of the ${NAME}. Go on?` : null;
  },
  objects: [preset, program],
  midiNotes: [
    'Notes 36-108 with velocity, aftertouch, pitch bend; controllers 1 modulation, 7 volume, 64 sustain; 124 and 127 omni off, 125 omni on. All notes off (123) does nothing.',
    'Program change 1-96 chooses a preset, 97-112 a program (PR 1-16).',
    'A program sets the MIDI channels and which of these messages count.',
  ],
};
def._test = { stateOf, read, put, audition, hearOn, hearOff, preset, program, chooseProgram, choosePreset, KINDS };
export default def;
