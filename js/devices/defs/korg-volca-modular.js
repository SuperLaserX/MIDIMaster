// Korg volca modular (1.08): ten knobs, 16 patterns of 16 steps with scale, micro tuning and motion. MIDI IN only: nothing is
// read back. Everything is from its own program, run in an emulator (docs/devices/korg-volca-modular.md,
// tests/korg-volca-modular*.test.js).
import * as M from './korg-volca-modular-data.js';
import { withFirmware } from './firmware-presets.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes, tidy } from './translate-helpers.js';

const { NAME, upTo, PATTERNS, KNOBS, msg } = M, u8 = (l) => Uint8Array.from(l), CAN = ['sysex', 'cc', 'notes'], FAMILY = 'korg-volca-modular', ch = (ctx) => ctx?.channel ?? 0;

/** Demo mode: the unit's memories, the pattern it plays and its knobs. */
export function simulate() {
  const st = { patterns: upTo(PATTERNS).map(() => M.initPattern()), pattern: M.initPattern(), knobs: M.initKnobs(), notes: [], playing: false };
  const one = (b) => {
    const m = M.parse(b); if (m) { if (m.n === null) { st.pattern = m.data; st.playing = false; } else st.patterns[m.n] = m.data; return; }
    if (b[0] === 0xfa || b[0] === 0xfb) st.playing = true; if (b[0] === 0xfc) st.playing = false; if (b[0] >= 0xf0) return;
    if ((b[0] & 0xf0) === 0xb0) { const i = KNOBS.findIndex((x) => x[3] === b[1]); if (i >= 0) st.knobs[i] = b[2]; } if ((b[0] & 0xf0) === 0x90 && b[2]) st.notes.push([b[1], b[2]]);
  };
  return { state: st, handle(b) { if (b[0] === 0xf0) one(b); else for (let i = 0; i < b.length;) { let n = 1; while (i + n < b.length && b[i + n] < 128) n++; one(b.slice(i, i + n)); i += n; } return null; } };
}

const knobs = {
  key: 'knobs', page: 'Knobs', icon: '◆', label: 'Knobs', size: KNOBS.length, cols: 3, needs: 'cc', init: M.initKnobs, params: M.knobParams(), name: () => '',
  layout: ['Source', 'Envelope', 'Rise and Fall', 'Low Pass Gates', 'Space Out'].map((group) => ({ group })),
  note: `The ten knobs of the ${NAME}, heard at once. It cannot send where they stand, so this shows what the editor sent last. Patch cables and the small knobs are not reached by MIDI.`,
  sendParam: (p, _v, d, ctx) => msg.knob(p.offset, d[p.offset], ch(ctx)),
  sendAll: { label: 'Send all', title: 'All ten knobs', memory: false, build: (d, ctx) => upTo(KNOBS.length).map((i) => msg.knob(i, d[i], ch(ctx))) },
  toSyx: null, mainlib: false,
};
const toCommon = (d) => ({ model: COMMON_MODEL, kind: 'sequence', name: `${NAME} pattern`, extra: { family: FAMILY, pattern: toBase64(d), match: hashBytes(d) } });
function fromCommon(c, was) {
  const r = emptyReport(), mine = c?.extra?.family === FAMILY && c.extra.pattern ? fromBase64(c.extra.pattern) : null; if (M.isPattern(mine)) { r.mapped.push('the whole pattern'); return { data: mine, report: r, choices: [] }; }
  r.dropped.push('a pattern of another unit'); return { data: u8(M.isPattern(was) ? was : M.initPattern()), report: tidy(r), choices: [] };
}
const pattern = {
  key: 'pattern', page: 'Pattern', icon: '♫', label: 'Pattern', size: M.PATTERN, cols: 3, notLive: true, needs: 'sysex', init: M.initPattern, params: M.patternParams(), name: () => '',
  layout: [{ group: 'Pattern' }, { group: 'Steps', wide: true }, { group: 'Motion', wide: true }, { group: 'Micro Tuning' }],
  groupInfo: { Steps: { wide: true, pattern: M.stepsGrid, note: 'Note: one of the 16 keys, in the scale of the pattern.' }, Motion: { wide: true, pattern: M.motionGrid, note: 'Four values a step. None: the setting of the knob.' } },
  note: `Send puts the pattern into the ${NAME} as the one being played, and stops it. Store writes it into a memory; select the pattern on the unit to hear it.`,
  sendAll: { label: 'Send', title: 'The whole pattern as the one being played (not stored)', memory: false, build: (d, ctx) => [msg.pattern(d, ch(ctx))] },
  slots: {
    label: 'Pattern memories', banks: [[0, 'Patterns']], count: PATTERNS, slotLabel: (_b, i) => `Pattern ${i + 1}`, storeNeeds: 'sysex', store: (_b, i, ctx, d) => [msg.store(i, d, ch(ctx))],
    note: () => `Store writes into the memory of the ${NAME}. What was there cannot be read first.`,
  },
  actions: [
    { label: 'Play', title: 'Start its sequencer (MIDI Start)', run: (api) => api.send([0xfa]) }, { label: 'Stop', title: 'Stop its sequencer (MIDI Stop)', run: (api) => api.send([0xfc]) },
    {
      label: 'Factory pattern...', title: 'A factory pattern, from your copy of the system update',
      run: async (api) => {
        if (!M.factoryPattern(0)) { api.toast?.('Open the system update first: Load from firmware.', 'warn'); return; }
        const pick = await api.form('Factory pattern', [{ key: 'n', label: 'Pattern', type: 'select', value: '0', options: upTo(PATTERNS).map((n) => ({ value: String(n), label: String(n + 1) })) }], 'Load'); if (pick) api.setData(M.factoryPattern(Number(pick.n)));
      },
    },
    { label: 'Init', title: 'An empty pattern', run: (api) => api.setData(M.initPattern()) },
  ],
  toSyx: (d) => [msg.pattern(d)], fromSyx: (l) => l.map(M.parse).find(Boolean)?.data ?? null, toCommon, fromCommon,
};

function describe(raw) {
  if (!raw?.length) return null; const m = M.parse(raw); if (m) return m.n === null ? `${NAME} pattern` : `${NAME} pattern ${m.n + 1}`;
  return M.isOwn(raw) ? `${NAME} message ${raw[6]?.toString(16).toUpperCase()}h` : null;
}
const def = {
  simulate,
  unitSetup: [
    { name: 'MIDI input', value: 'Fitted', where: 'Not on the panel', need: 'everything.', required: true, more: 'Korg sells the volca modular without a MIDI jack, and its manual has no MIDI settings. Its program does take MIDI. A unit needs an added MIDI input to use this editor.' },
    { name: 'MIDI channel', value: '1, or the one you choose above', where: '{power} Switch on holding MEMORY, then a step button', need: 'everything: patterns too.', required: true, more: 'Not in the manual.' },
    { name: 'MIDI RX ShortMessage', value: 'On', where: '{power} Switch on holding FUNC', need: 'the knobs and notes.', required: true, more: 'On from the factory. Not in the manual.' },
  ],
  coverage: `Edits the ten knobs live, and every step, tie, motion and tuning of a pattern; sends it to play or stores it in one of the 16 memories. Korg fits no MIDI jack: only a unit with an added MIDI input can use this. Nothing is read back.`,
  minGap: 20, linkNeeds: { reply: `a MIDI OUT, which the ${NAME} does not have` }, ports: { output: /volca ?modular/i },
  link: ({ output = '' } = {}) => ({ key: 'din', label: `MIDI IN ("${output}")`, short: 'MIDI IN', can: CAN, note: `The ${NAME} has a MIDI IN only: the editor sends, nothing comes back.` }),
  isOwn: M.isOwn, recognise: (raw) => !!M.parse(raw), describe,
  // the unit checks neither the length nor the content of a pattern, so only whole ones go out
  skipOnSend: (b) => (b[0] !== 0xf0 || M.parse(b) ? null : 'not a whole pattern of the volca modular'),
  sendQuestion: (l) => { const m = l.map(M.parse).filter((x) => x && x.n !== null); return m.length ? `This replaces pattern ${m.map((x) => x.n + 1).join(', ')} in the memory of the ${NAME}. What is there now cannot be read first.` : null; },
  deviceId: false, deviceIds: ['korg-volca-modular'],
  libraryItems: (l) => l.map((m, i) => { const x = M.parse(m); return x ? { key: String(i), label: `Pattern ${(x.n ?? i) + 1}`, name: '', object: 'pattern', data: x.data, msgs: [m] } : { key: String(i), label: `Message ${i + 1}`, name: '', msgs: [m] }; }),
  objects: [knobs, pattern],
};
export default withFirmware(def, M.firmware, ['pattern']);
export const _test = { knobs, pattern };
