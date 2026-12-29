// Korg volca drum (1.14): six parts of two layers each, a wave guide, 16 steps with motion. MIDI IN only: nothing is read back.
// Everything is from its own program, run in an emulator (docs/devices/korg-volca-drum.md, tests/korg-volca-drum*.test.js).
import * as V from './korg-volca-drum-data.js';
import * as T from './korg-volca-drum-translate.js';
import { withFirmware } from './firmware-presets.js';

const { NAME, upTo, PARTS, MEMORIES, msg } = V, u8 = (l) => Uint8Array.from(l), CAN = ['sysex', 'cc', 'notes', 'pc'];

/** Demo mode: the unit's memories and the kit and program it plays. */
export function simulate() {
  const st = { kits: upTo(MEMORIES).map(() => V.initKit()), programs: upTo(MEMORIES).map((n) => V.initProgram(n)), notes: [], playing: false }; st.kit = u8(st.kits[0]); st.program = u8(st.programs[0]);
  const one = (b) => {
    const s = b[0], m = s === 0xf0 && b[2] === 0x30 ? V.parse(b) : null, ch = s & 15;
    if (m && m.n < MEMORIES) st[m.kind === 'kit' ? 'kits' : 'programs'][m.n] = m.data;
    if (s === 0xfa || s === 0xfb) st.playing = true; if (s === 0xfc) st.playing = false; if (s >= 0xf0 || ch >= PARTS) return;
    if ((s & 0xf0) === 0xc0) { const n = Math.min(15, b[1]); st.program = u8(st.programs[n]); if (st.program[5] < MEMORIES) st.kit = u8(st.kits[st.program[5]]); }
    if ((s & 0xf0) === 0xb0) V.takeCC(st.kit, ch, b[1], b[2]); if ((s & 0xf0) === 0x90 && b[2]) st.notes.push([ch, b[1], b[2]]);
  };
  return { state: st, handle(b) { if (b[0] === 0xf0) { one(b); return null; } for (let i = 0; i < b.length;) { let n = 1; while (i + n < b.length && b[i + n] < 128) n++; one(b.slice(i, i + n)); i += n; } return null; } };
}

const link = ({ output = '' } = {}) => ({ key: 'din', label: `MIDI IN ("${output}")`, short: 'MIDI IN', can: CAN, note: `The ${NAME} has a MIDI IN only: the editor sends, nothing comes back.` });
const memory = (what) => ({ label: `${what} memories`, banks: [[0, `${what}s`]], count: MEMORIES, slotLabel: (_b, i) => `${what} ${i + 1}`, storeNeeds: 'sysex', note: () => `Store writes into the memory of the ${NAME} at once. What was there cannot be read first.` });
const PLAY = [
  { label: 'Play', title: 'Start its sequencer (MIDI Start)', run: (api) => api.send([0xfa]) },
  { label: 'Stop', title: 'Stop its sequencer (MIDI Stop)', run: (api) => api.send([0xfc]) },
];
const factory = (what, get) => ({
  label: `Factory ${what}...`, title: `A factory ${what}, from your copy of the system update`,
  run: async (api) => {
    if (!get(0)) { api.toast?.('Open the system update first: Load from firmware.', 'warn'); return; }
    const pick = await api.form(`Factory ${what}`, [{ key: 'n', label: what[0].toUpperCase() + what.slice(1), type: 'select', value: '0', options: upTo(MEMORIES).map((n) => ({ value: String(n), label: String(n + 1) })) }], 'Load'); if (pick) api.setData(get(Number(pick.n)));
  },
});
const sound = upTo(PARTS).flatMap((n) => [1, 2].map((l) => ({ group: `Part ${n + 1} Layer ${l}` })).concat({ group: `Part ${n + 1} Sound` }));
const kitObject = {
  key: 'kit', page: 'Kit', icon: '◆', label: 'Kit', size: V.KIT, cols: 3, patchKinds: ['rhythm'], init: V.initKit, params: V.kitParams(), name: () => '',
  sections: [...upTo(PARTS).map((n) => ({ key: `p${n}`, label: `Part ${n + 1}` })), { key: 'wave', label: 'Wave Guide' }], layout: [...sound, { group: 'Wave Guide' }],
  note: `The kit of the ${NAME}, heard at once. It cannot send its own, so this shows what the editor sent last. Live values go in steps of two; Store keeps them exactly.`,
  needs: 'cc',
  sendParam: (p, _v, d) => (p.key.endsWith('quant') ? [4, 11].map((id) => V.partAt(Number(p.key[1])) + id).reduce((l, o) => [...l, V.kitMessage(d, o)], [V.kitMessage(d, p.offset)]) : V.kitMessage(d, p.offset)),
  sendAll: { label: 'Send the kit', title: 'All settings as the kit being played (not stored)', memory: false, build: (d) => V.kitMessages(d) },
  slots: { ...memory('Kit'), store: (_b, i, _ctx, d) => [msg.kit(i, d)] },
  multi: { page: false, label: 'Parts', count: PARTS, section: (i) => `p${i}`, partLabel: (i) => `Part ${i + 1}` },
  actions: [factory('kit', V.factoryKit), { label: 'Init', title: 'A simple kit to start from', run: (api) => api.setData(V.initKit()) }],
  toSyx: (d) => msg.kit(0, d), fromSyx: (l) => l.map(V.parse).find((x) => x?.kind === 'kit')?.data ?? null, toCommon: T.kitToCommon, fromCommon: T.kitFromCommon,
};
const programObject = {
  key: 'program', page: 'Program', icon: '♫', label: 'Program', size: V.PROGRAM, cols: 2, notLive: true, needs: 'sysex', init: V.initProgram, params: V.programParams(), name: () => '',
  sections: [{ key: 'program', label: 'Program' }, ...upTo(PARTS).map((n) => ({ key: `p${n}`, label: `Part ${n + 1}` })), { key: 'wave', label: 'Wave Guide' }],
  layout: [{ group: 'Program' }, { group: 'Mute' }, { group: 'Choke' }, ...upTo(PARTS).flatMap((n) => [{ group: `Steps Part ${n + 1}`, wide: true }, { group: `Motion Part ${n + 1}`, wide: true }]), { group: 'Motion Wave Guide', wide: true }],
  groupInfo: {
    ...Object.fromEntries(upTo(PARTS).flatMap((n) => [[`Steps Part ${n + 1}`, { wide: true, pattern: V.stepsGrid(n) }], [`Motion Part ${n + 1}`, { wide: true, pattern: V.motionGrid(V.partRows(n)), note: 'Two values a step. None: the setting of the kit.' }]])),
    'Motion Wave Guide': { wide: true, pattern: V.motionGrid(V.waveRows), note: 'Two values a step. None: the setting of the kit.' },
  },
  note: `The steps and motion of the ${NAME}. Store writes a whole program into a memory; select the program again to hear it.`,
  slots: { ...memory('Program'), recallNeeds: 'pc', recall: (_b, i) => [[0xc0, i]], store: (_b, i, _ctx, d) => [msg.program(i, d)] },
  actions: [...PLAY, factory('program', V.factoryProgram), { label: 'Init', title: 'An empty program', run: (api) => api.setData(V.initProgram()) }],
  toSyx: (d) => msg.program(d[4] & 15, d), fromSyx: (l) => l.map(V.parse).find((x) => x?.kind === 'program')?.data ?? null, toCommon: T.programToCommon, fromCommon: T.programFromCommon,
};

function describe(raw) {
  if (!raw?.length) return null; const m = V.parse(raw); if (m) return `${NAME} ${m.kind} ${m.n + 1}`;
  if (V.isOwn(raw)) return `${NAME} message ${raw[6]?.toString(16).toUpperCase()}h`; return null;
}
const def = {
  simulate,
  unitSetup: [
    { name: 'MIDI channel', value: 'Split', where: '{power} Switch on holding REC', need: 'the parts on channels 1 to 6.', required: true, more: 'Split from the factory: no step button is lit. If one is lit, press it to go back to Split.' },
    { name: 'MIDI RX ShortMessage', value: 'On', where: '{power} Switch on holding FUNC, step button 7 lit, then REC', need: 'the settings of the kit and program changes.', required: true, more: 'On from the factory.' },
  ],
  coverage: `Edits every setting of a kit live, every step and motion of a program, and writes both into the 16 memories. The ${NAME} has no MIDI OUT: nothing is read back.`,
  minGap: 20, link, linkNeeds: { reply: `a MIDI OUT, which the ${NAME} does not have` }, ports: { output: /volca ?drum/i },
  isOwn: V.isOwn, recognise: (raw) => !!V.parse(raw), describe,
  // only whole kits and programs go out; its requests and test messages do not
  skipOnSend: (b) => (b[0] !== 0xf0 ? null : !V.isOwn(b) ? 'not a volca drum message' : (V.parse(b)?.n ?? 99) < MEMORIES ? null : 'not a whole kit or program'),
  rewriteOnSend: (b) => { if (b[0] !== 0xf0 || !V.isOwn(b) || b[2] === 0x30) return null; const c = u8(b); c[2] = 0x30; return [c]; },
  sendQuestion: (l) => { const m = l.map(V.parse).filter(Boolean); return m.length ? `This replaces ${m.map((x) => `${x.kind} ${x.n + 1}`).join(', ')} in the memory of the ${NAME}. What is there now cannot be read first.` : null; },
  deviceId: false, deviceIds: ['korg-volca-drum'],
  libraryItems: (l) => l.map((m, i) => { const x = V.parse(m); return x ? { key: String(i), label: `${x.kind === 'kit' ? 'Kit' : 'Program'} ${x.n + 1}`, name: '', object: x.kind, data: x.data, msgs: [m] } : { key: String(i), label: `Message ${i + 1}`, name: '', msgs: [m] }; }),
  objects: [kitObject, programObject],
};
export default withFirmware(def, V.firmware, ['kit', 'program']);
export const _test = { link, CAN, kitObject, programObject };
