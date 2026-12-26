// Korg volca sample (1.42): ten parts with a sample each, 16 steps with accent and motion, 100 samples. MIDI IN only: nothing is
// read back. Samples, and patterns into the memory, go as sound into SYNC IN. Everything is from its own program, run in an
// emulator, and from the sample format Korg published (docs/devices/korg-volca-sample.md, tests/korg-volca-sample*.test.js).
import * as S from './korg-volca-sample-data.js';
import { soundWav } from './korg-volca-sample-sound.js';
import { withFirmware } from './firmware-presets.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { downloadBlob } from '../../core/ui/dom.js';

const { NAME, upTo, PARTS, PATTERNS, LIVE, msg } = S, u8 = (l) => Uint8Array.from(l), CAN = ['sysex', 'cc', 'notes'], FAMILY = 'korg-volca-sample';

/** Demo mode: the pattern the unit plays and its live controls. */
export function simulate() {
  const st = { pattern: S.initPattern(), parts: S.initParts(), notes: [], playing: false };
  const one = (b) => {
    const m = S.parse(b); if (m) { if (m.n === null) { st.pattern = m.data; st.parts = S.partsOf(m.data); } return; }
    if (b[0] === 0xfa || b[0] === 0xfb) st.playing = true; if (b[0] === 0xfc) st.playing = false; if (b[0] >= 0xf0) return;
    if ((b[0] & 0xf0) === 0xb0) S.takeCC(st.parts, b[0] & 15, b[1], b[2]); if ((b[0] & 0xf0) === 0x90 && b[2] && (b[0] & 15) < PARTS) st.notes.push([b[0] & 15, b[1], b[2]]);
  };
  return { state: st, handle(b) { if (b[0] === 0xf0) one(b); else for (let i = 0; i < b.length;) { let n = 1; while (i + n < b.length && b[i + n] < 128) n++; one(b.slice(i, i + n)); i += n; } return null; } };
}

const patternName = 'Pattern';
const partsObject = {
  key: 'parts', page: 'Parts', icon: '◆', label: 'Parts', size: LIVE * PARTS, cols: 4, needs: 'cc', init: S.initParts, params: S.partParams(), name: () => '',
  sections: upTo(PARTS).map((n) => ({ key: `p${n}`, label: `Part ${n + 1}` })), layout: upTo(PARTS).flatMap(S.partGroups),
  note: `The knobs of the ten parts, heard at once. The ${NAME} cannot send where they stand, so this shows what the editor sent last.`,
  sendParam: (p, _v, d) => msg.knob(p.offset, d[p.offset]),
  sendAll: { label: 'Send all', title: 'All knobs of all parts', memory: false, build: (d) => upTo(LIVE * PARTS).map((o) => msg.knob(o, d[o])) },
  actions: [{ label: 'From the pattern', title: 'The knobs as the page Pattern has them. Nothing is sent', run: (api) => { const d = api.g.objectData?.pattern; if (S.isPattern(d)) api.setData(S.partsOf(d)); } }],
  multi: { page: false, label: 'Parts', count: PARTS, section: (i) => `p${i}`, partLabel: (i) => `Part ${i + 1}` },
  toSyx: null, mainlib: false,
};
const toCommon = (d) => ({ model: COMMON_MODEL, kind: 'sequence', name: `${NAME} pattern`, extra: { family: FAMILY, pattern: toBase64(d), match: hashBytes(d) } });
function fromCommon(c, was) {
  const r = emptyReport(), mine = c?.extra?.family === FAMILY && c.extra.pattern ? fromBase64(c.extra.pattern) : null; if (S.isPattern(mine)) { r.mapped.push('the whole pattern'); return { data: mine, report: r, choices: [] }; }
  r.dropped.push('a pattern of another unit'); return { data: u8(S.isPattern(was) ? was : S.initPattern()), report: tidy(r), choices: [] };
}
const PLAY = [
  { label: 'Play', title: 'Start its sequencer (MIDI Start)', run: (api) => api.send([0xfa]) },
  { label: 'Stop', title: 'Stop its sequencer (MIDI Stop)', run: (api) => api.send([0xfc]) },
];
const choose = async (api, title, label, options, button) => { const r = await api.form(title, [{ key: 'n', label, type: 'select', value: '0', options: options.map((t, i) => ({ value: String(i), label: t })) }], button); return r ? Number(r.n) : null; };
const patternObject = {
  key: 'pattern', page: 'Pattern', icon: '♫', label: patternName, size: S.PATTERN, cols: 3, notLive: true, needs: 'sysex', init: S.initPattern, params: S.patternParams(), name: () => '',
  sections: [{ key: 'pattern', label: 'Pattern' }, ...upTo(PARTS).map((n) => ({ key: `p${n}`, label: `Part ${n + 1}` }))],
  layout: [{ group: 'Active Steps', wide: true }, ...upTo(PARTS).flatMap((n) => [{ group: `Steps Part ${n + 1}`, wide: true }, { group: `Part ${n + 1}` }, { group: `Part ${n + 1} Sound` }, { group: `Motion Part ${n + 1}`, wide: true }])],
  groupInfo: {
    'Active Steps': { wide: true, pattern: S.activeGrid },
    ...Object.fromEntries(upTo(PARTS).flatMap((n) => [[`Steps Part ${n + 1}`, { wide: true, pattern: S.stepsGrid(n) }], [`Motion Part ${n + 1}`, { wide: true, pattern: S.motionGrid(n), note: 'None: the setting of the knob. Level, Pan and Speed slide from Start to End.' }]])),
  },
  note: `Send puts the pattern into the ${NAME} as the one being played. It is not stored: store it on the unit, or use Sound for memory.`,
  sendAll: { label: 'Send', title: 'The whole pattern as the one being played (not stored)', memory: false, build: (d) => [msg.pattern(d)] },
  actions: [...PLAY,
    { label: 'Knobs from Parts', title: 'The knobs as the page Parts has them, into this pattern', run: (api) => { const l = api.g.objectData?.parts; if (l) api.setData(S.putParts(api.data, l)); } },
    {
      label: 'Sound for memory...', title: 'A WAV file that writes this pattern into a memory, through SYNC IN',
      run: async (api) => {
        const n = await choose(api, 'Sound for memory', 'Pattern on the unit', upTo(PATTERNS).map((i) => String(i + 1)), 'Save WAV'); if (n === null) return;
        downloadBlob(soundWav([{ pattern: n, data: api.data }]), `volca sample pattern ${n + 1}.wav`, 'audio/wav'); api.toast?.(`Play it into SYNC IN. It replaces pattern ${n + 1} of the ${NAME}.`, 'info', 8000);
      },
    },
    { label: 'Factory pattern...', title: 'A factory pattern, from your copy of the system update', run: async (api) => { if (!S.factoryPattern(0)) { api.toast?.('Open the system update first: Load from firmware.', 'warn'); return; } const n = await choose(api, 'Factory pattern', patternName, S.FACTORY, 'Load'); if (n !== null) api.setData(S.factoryPattern(n)); } },
    { label: 'Init', title: 'An empty pattern', run: (api) => api.setData(S.initPattern()) },
  ],
  toSyx: (d) => [msg.pattern(d)], fromSyx: (l) => l.map(S.parse).find(Boolean)?.data ?? null, toCommon, fromCommon,
};

function describe(raw) {
  if (!raw?.length) return null; const m = S.parse(raw); if (m) return m.n === null ? `${NAME} pattern` : `${NAME} pattern ${m.n + 1}`;
  return S.isOwn(raw) ? `${NAME} message ${raw[6]?.toString(16).toUpperCase()}h` : null;
}
const def = {
  simulate,
  unitSetup: [{ name: 'MIDI RX ShortMessage', value: 'On', where: '{power} Switch on holding FUNC', need: 'the knobs of the parts and notes. Parts 1 to 10 have channels 1 to 10.', required: true, more: 'On from the factory.' }],
  coverage: `Edits the knobs of the ten parts live, sends whole patterns with steps, accents and motion, and makes the sound that loads samples (from WAV files) and patterns into its memory. The ${NAME} has no MIDI OUT: nothing is read back.`,
  minGap: 20, linkNeeds: { reply: `a MIDI OUT, which the ${NAME} does not have` }, ports: { output: /volca ?sample/i },
  link: ({ output = '' } = {}) => ({ key: 'din', label: `MIDI IN ("${output}")`, short: 'MIDI IN', can: CAN, note: `The ${NAME} has a MIDI IN only: the editor sends, nothing comes back.` }),
  isOwn: S.isOwn, recognise: (raw) => !!S.parse(raw), describe,
  // only a whole pattern as the one being played goes out: 4C is answered but stores nothing
  skipOnSend: (b) => (b[0] !== 0xf0 || S.parse(b)?.n === null ? null : 'not a pattern of the volca sample'),
  rewriteOnSend: (b) => { const m = b[0] === 0xf0 ? S.parse(b) : null; return m && m.n !== null ? [msg.pattern(m.data)] : null; },
  deviceId: false, sds: false, deviceIds: ['korg-volca-sample'],
  libraryItems: (l) => l.map((m, i) => { const x = S.parse(m); return x ? { key: String(i), label: `Pattern ${(x.n ?? i) + 1}`, name: '', object: 'pattern', data: x.data, msgs: [m] } : { key: String(i), label: `Message ${i + 1}`, name: '', msgs: [m] }; }),
  objects: [partsObject, patternObject],
  pages: [{
    key: 'samples', label: 'Samples', icon: '∿',
    view: (root, g) => {
      let v = null, gone = false; import('./korg-volca-sample-page.js').then((m) => { if (!gone) v = m.samplesPage(root, g); }).catch((err) => g.error?.(err, 'Samples'));
      return { destroy: () => { gone = true; v?.destroy?.(); } };
    },
  }],
};
export default withFirmware(def, S.firmware, ['pattern']);
export const _test = { partsObject, patternObject };
