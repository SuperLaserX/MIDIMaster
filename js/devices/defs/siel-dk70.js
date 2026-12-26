// Siel DK-70 (1986): 100 programs, one or two oscillators for each key, a filter, three envelopes, and a sequencer of two tracks.
// The unit has no names. Its program, run in an emulator, shows what it takes (docs/devices/siel-dk70.md,
// tests/siel-dk70*.test.js): programs and the sequencer as SysEx by number, and every setting as a controller.
//   A program that is written does not change the sound that plays: the program has to be selected again.
//   Written data is not checked: the exact length is what keeps it in its place, and other lengths are not sent.
import * as D from './siel-dk70-data.js';
import { simulate } from './siel-dk70-sim.js';
import { toCommon, fromCommon } from './siel-dk70-translate.js';
import { partsDump } from '../generic/partsdump.js';

const { NAME, PROGRAMS, SIZE, SEQ, BY_KEY, progName, channel } = D, FAMILY = 'siel-dk70', upTo = (n) => Array.from({ length: n }, (_, i) => i);
const select = (ctx, n) => Uint8Array.from([0xc0 | channel(ctx), n]);
const BANKS = [[0, 'Factory 00 to 39', 0, 40], [1, 'User 40 to 49', 40, 10], [2, 'Cartridge 50 to 99', 50, 50]];
const numberOf = (b, i) => BANKS[b][2] + i;
const none = (d) => d.every((x) => x === 255);

// the program the unit is on, as far as it was heard or sent here
const on = { n: 0, zeros: new Set() }, note = (n, d = null) => { on.n = n; on.zeros = new Set(d ? D.zeros(d) : []); return n; };

async function readProgram(api, n) {
  const d = await api.request(Uint8Array.from(D.request(n)), (b) => D.isProgram(b) && b[3] === n, D.programOf);
  if (n === on.n) note(n, d);
  if (n >= 50 && none(d)) throw new Error(`The ${NAME} has no cartridge in it.`);
  return d;
}
const WAVE = ['Off', 'Square', 'Saw'];
function programWord(d) {
  if (!d || none(d)) return '';
  const v = (k) => BY_KEY.get(k).get(d);
  return `${WAVE[v('p62')]}${v('p08') === 2 ? ' double' : ''}, cutoff ${v('p71')}`;
}

// ------------------------------------------------------------------ programs
const eg = (n) => { const k = (i) => `p${progName(n + i)}`; return { envelope: { times: [0, 1, 3, 5].map(k), levels: [1, k(2), k(4), 0], start: 0, sustain: 2 } }; };
const STORE_AT = 'Only 40 to 99 can be written.';
const program = {
  key: 'program', page: 'Program', icon: '◆', label: 'Program', size: SIZE, cols: 2, init: D.initProgram, name: () => '', params: D.PARAMS,
  needs: ['sysex', 'reply'],
  layout: D.GROUPS.map((group) => ({ group })),
  groupInfo: { 'Amplifier A': eg(1), 'Amplifier B': eg(11), Filter: eg(31) },
  target: { label: 'Program', title: 'The program that Get selects on the unit and reads', options: () => upTo(PROGRAMS).map((n) => [n, progName(n)]), value: () => on.n, set: (v) => { note(Number(v)); } },
  note: `Changes are heard at once and are lost when another program is selected. Store keeps them. Get reads the stored program: changes made on the ${NAME}'s panel are not sent and are lost. While you edit, the display of the unit shows the setting that changes.`,
  fetch: (api) => { const { n } = on; api.send([select(api.ctx, n)]); return readProgram(api, n); },
  sendParam: (p, _v, d, ctx) => D.valueMessages(ctx, p, p.get(d), on.zeros.delete(p.key)),
  sendAll: { label: `Send to the ${NAME}`, title: 'All settings, heard at once and not stored (about one second)', memory: false, needs: 'cc', build: (d, ctx) => { on.zeros.clear(); return D.editMessages(ctx, d); } },
  toSyx: (d) => D.programMessage(Math.max(40, on.n), d),
  fromSyx: (msgs) => { const m = msgs.find(D.isProgram); return m ? D.programOf(m) : null; },
  receive: (raw) => { if ((raw[0] & 0xf0) === 0xc0 && raw[1] < PROGRAMS) note(raw[1]); return null; },
  actions: [{ label: 'Init', title: 'A plain sound to start from (not sent until you change something or press Send)', run: (api) => api.setData(D.initProgram()) }],
  generator: { shorter: 'time', discrete: ['p62', 'p63', 'p08', 'p21'] },
  slots: {
    label: 'Programs', banks: BANKS.map(([b, t]) => [b, t]), count: (b) => BANKS[b][3], slotLabel: (b, i) => progName(numberOf(b, i)), name: programWord, namesOnOpen: false, needs: ['sysex', 'reply'], storeNeeds: 'sysex', recallNeeds: 'pc',
    writable: (b) => b > 0,
    note: (b) => `The ${NAME} has no names: Read names shows the waves and the cutoff. ${b === 0 ? STORE_AT : b === 2 ? 'These programs need a RAM cartridge in the unit.' : ''}`,
    recall: (b, i, ctx) => select(ctx, note(numberOf(b, i))),
    fetch: (api, b, i) => readProgram(api, numberOf(b, i)),
    store: (b, i, ctx, d) => { const n = numberOf(b, i); return n < 40 ? [] : [D.programMessage(n, d), select(ctx, note(n, d))]; },
    storeQuestion: (b, i) => `Store in program ${progName(numberOf(b, i))}? What it holds is replaced, and the unit changes to it. The write protection of the ${NAME} does not stop this.`,
    stored: async (api, b, i, d) => {
      let got = null; try { got = await readProgram(api, numberOf(b, i)); } catch (err) { if (err?.cancelled) throw err; }
      const kept = !!got && got.every((x, k) => x === d[k]);
      if (!kept && b === 2) api.toast?.('Is a RAM cartridge in the unit? A ROM cartridge keeps its own programs.', 'warn', 6000);
      return kept;
    },
  },
  toCommon, fromCommon,
};

// ------------------------------------------------------------------ playing
const cc = (ctx, n, v) => [0xb0 | channel(ctx), n, v], chd = (ctx, v) => (v === 2 ? cc(ctx, 67, 127) : cc(ctx, 66, v ? 127 : 0));
const PLAY = [
  { key: 'depth', label: 'Depth', cc: 65, options: D.ON_OFF, control: 'switch', help: 'Brings in the modulation of the LFOs whose delay mode is Manual.' },
  { key: 'hold', label: 'Chord / hold', options: [[0, 'Off'], [1, 'Hold'], [2, 'Chord']], help: 'Hold: the keys keep sounding. Chord: one key plays the chord that is held.' },
  { key: 'damper', label: 'Damper pedal', cc: 64, options: D.ON_OFF, control: 'switch', help: 'For the amplifiers with Damper pedal on.' },
];
const playMessage = (ctx, i, v) => (PLAY[i].cc ? cc(ctx, PLAY[i].cc, v ? 127 : 0) : chd(ctx, v));
const mode = (label, title, n, v = 0) => ({ label, title, run: (api) => api.send([cc(api.ctx, n, v)]) });
const play = {
  key: 'playing', page: 'Play', icon: '♪', label: 'Play', size: 3, cols: 2, needs: 'cc', mainlib: false, init: () => new Uint8Array(3), name: () => '',
  params: PLAY.map((p, i) => ({ ...p, group: 'Playing', offset: i })),
  note: 'Not over MIDI: master volume and tune, the sequencer tempo, and parameters 91 to 99. Use the panel for these. The unit does not say how the switches on this page are set until you press one of its buttons.',
  sendParam: (p, v, _d, ctx) => [playMessage(ctx, p.offset, v)],
  sendAll: { label: 'Send', title: 'The switches of this page', memory: false, build: (d, ctx) => PLAY.map((_p, i) => playMessage(ctx, i, d[i])) },
  receive: (raw, d) => {
    if ((raw[0] & 0xf0) !== 0xb0 || raw[1] < 64 || raw[1] > 67 || !d) return null;
    const e = Uint8Array.from(d), down = raw[2] >= 64;
    if (raw[1] > 65) e[1] = down ? raw[1] - 65 : 0; else e[raw[1] === 65 ? 0 : 2] = down ? 1 : 0;
    return e;
  },
  actions: [
    mode('All notes off', 'Stops all notes', 123),
    mode('Local on', 'The keyboard plays the sounds of the unit', 122, 127), mode('Local off', 'The keyboard plays only what is on MIDI OUT', 122),
    mode('Omni on', 'The unit takes all MIDI channels (parameter 93 at 1)', 125), mode('Omni off', 'The unit takes only the channel of parameter 94 (parameter 93 at 0)', 124),
  ],
  toSyx: null,
};

// ------------------------------------------------------------------ files, texts, the complete dump
const written = (msgs) => msgs.filter((m) => D.isProgram(m) || D.isSequence(m));
const what = (n) => (n === SEQ ? 'Sequencer' : `Program ${progName(n)}`);
const libraryItems = (msgs) => msgs.flatMap((raw, k) => (D.isProgram(raw) ? [{ key: String(k), label: what(raw[3]), name: '', object: 'program', data: D.programOf(raw), msgs: [Uint8Array.from(raw)] }] : D.isSequence(raw) ? [{ key: String(k), label: 'Sequencer', name: '', msgs: [Uint8Array.from(raw)] }] : []));
function skipOnSend(raw) {
  if (raw[0] === 0xff) return 'restarts the unit';
  if (raw[0] !== 0xf0 || D.isRequest(raw) || D.isSequence(raw)) return null;
  if (D.isProgram(raw)) return raw[3] < 40 ? `factory program ${progName(raw[3])}: the unit cannot replace it` : null;
  return raw[1] === 0x21 ? `not complete: the ${NAME} would write it over other memory` : null;
}
function sendQuestion(msgs) {
  const w = written(msgs).map((m) => m[3]).filter((n) => n >= 40); if (!w.length) return null;
  const p = w.filter((n) => n !== SEQ).map(progName), parts = [p.length ? `program${p.length > 1 ? 's' : ''} ${p.length > 6 ? `${p[0]} to ${p.at(-1)} (${p.length})` : p.join(', ')}` : null, w.includes(SEQ) ? 'the sequencer memory' : null].filter(Boolean);
  return `This replaces ${parts.join(' and ')} of the ${NAME}.${w.includes(SEQ) ? ' Stop its sequencer first.' : ''} Go on?`;
}
const dumpSpec = (g) => {
  const ask = async (n, match) => { const r = await g.client.request(Uint8Array.from(D.request(n)), { match: (_m, b) => match(b) && b[3] === n, timeout: n === SEQ ? 4000 : 1500 }); return Uint8Array.from(r.raw ?? r); };
  let cartridge = true;
  const place = (n) => ({ label: what(n), read: async () => { if (n >= 50 && !cartridge) return null; const m = await ask(n, D.isProgram); if (n < 50 || !none(D.programOf(m))) return m; cartridge = false; return null; } });
  return {
    name: 'Complete dump', what: 'the user programs, the cartridge and the sequencer', notes: 'Programs 40 to 49, the cartridge (50 to 99) and the sequencer.', text: `The user programs, the cartridge when there is one, and the sequencer. Stop the sequencer of the ${NAME} first.`,
    plan: async () => { cartridge = true; return [...upTo(10).map((i) => place(40 + i)), ...upTo(50).map((i) => place(50 + i)), { label: 'Sequencer', read: () => ask(SEQ, D.isSequence) }]; },
  };
};
const BY_CC = new Map(D.PARAMS.map((p) => [D.ccOf(p.num), p.label]));
function describe(b) {
  if (D.isRequest(b)) return `${NAME}: request ${what(b[3]).toLowerCase()}`;
  if (D.isProgram(b) || D.isSequence(b)) return `${NAME}: ${what(b[3]).toLowerCase()}`;
  if ((b[0] & 0xf0) !== 0xb0) return null;
  return BY_CC.has(b[1]) ? `${NAME} ${BY_CC.get(b[1])}` : null;
}
const isOwn = (b) => D.isRequest(b) || D.isProgram(b) || D.isSequence(b);

export default {
  simulate: () => simulate(),
  coverage: `Edits all ${D.PARAMS.length} settings of a program live. Reads the 100 programs and stores 40 to 99. Reads, edits and sends the sequencer. Checked with its own program in an emulator, not yet on hardware.`,
  sysex: { manufacturer: [0x21], model: [] },
  deviceId: false, identity: false, deviceIds: [FAMILY], // the messages carry no channel, and the unit does not answer an identity request
  isOwn, recognise: isOwn, isRequest: D.isRequest,
  unitSetup: [
    { name: 'INT EXT button', value: 'the EXT lamp lit', where: 'Panel', required: true, need: 'live editing and program changes.', more: 'With EXT alone the keys and program buttons of the unit work only on MIDI OUT. Press the button until EXT and INT are lit to use both.' },
    { name: 'MIDI channel', value: 'the channel selected here', where: 'Parameter 94', required: true, need: 'live editing.', more: 'Or set parameter 93 (omni mode) to 1: the unit then takes all channels.' },
    { name: 'Dynamics RX', value: '1', where: 'Parameter 98', need: 'notes from MIDI with their velocity.', when: 'to play it with velocity' },
    { name: 'Sequencer clock', value: '3', where: 'Parameter 92', need: 'Start and Stop on the Sequence page.', when: 'to start the sequencer here' },
  ],
  // the unit holds 15 controllers and carries out each one in a few ms; a big step of the cutoff takes up to 40 ms
  gapAfter: (raw) => ((raw[0] & 0xf0) === 0xb0 || (raw[0] & 0xf0) === 0xc0 ? 10 : raw[0] === 0xf0 ? 10 : 0),
  skipOnSend, sendQuestion, describe, libraryItems,
  objects: [program, play],
  pages: [{
    key: 'sequence', label: 'Sequence', icon: '♫',
    view: (root, g) => { let v = null, gone = false; import('./siel-dk80-sequence-view.js').then((m) => { if (!gone) v = m.sequenceView(root, g, D); }).catch((err) => g.error(err, 'Sequence page')); return { destroy: () => { gone = true; v?.destroy?.(); } }; },
  }],
  completeDump: (g) => partsDump(g, dumpSpec(g)), missingParts: (g, entry) => partsDump(g, dumpSpec(g), entry),
  midiNotes: [
    'Notes 36 to 96 (others move by octaves), pitch bend. Controllers 12 to 63 (the settings), 64 damper, 65 depth, 66 hold, 67 chord, 122 local, 123 to 127 modes. MIDI clock, Start and Stop.',
    'It takes no after touch or modulation wheel.',
    `The ${NAME} sends program changes, but not the changes made on its panel.`,
  ],
};
export const _test = { program, play, on, dumpSpec, programWord, select };
