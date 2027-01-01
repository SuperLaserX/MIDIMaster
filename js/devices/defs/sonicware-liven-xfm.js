// Sonicware Liven XFM (2022): its FM sounds, sound banks and patterns by SysEx, and the controllers of its tracks and pattern. From its
// own system 3.0.46, run in an emulator: docs/devices/sonicware-liven-xfm.md.
//
// The unit answers no request: a sound, a bank or a pattern is sent from its own panel, so every read says what to press and waits. A
// sound goes to the unit whole with every change (216 bytes): it takes it while it is in its sound editing mode.
import { h } from '../../core/ui/dom.js';
import * as D from './sonicware-liven-xfm-data.js';
import * as P from './sonicware-liven-xfm-params.js';
import * as M from './sonicware-liven-xfm-control.js';
import * as S from './sonicware-liven-xfm-steps.js';
import { algorithmSvg } from './yamaha-dx-draw.js';
import { simulateAll } from './cc-unknown.js';
import { toCommon, fromCommon } from './sonicware-liven-xfm-translate.js';

const { KIND } = D, EDIT = 'sound editing mode';
const HOW = {
  sound: 'On the Liven XFM: hold FUNC and press EDIT, choose the sound, press OK, then press MIDI EXPORT.', bank: 'On the Liven XFM: hold FUNC and press EDIT, choose the bank, then press MIDI EXPORT.',
  pattern: 'On the Liven XFM: hold FUNC and press DATA, choose P.EXP, turn VALUE to PTN, then press OK.',
};
/** Waits for a transfer that the user starts on the unit. */
function waitFor(api, what) {
  const tr = api.g?.transport; if (!tr?.on) return Promise.reject(new Error('Select the MIDI input on the Connect page first.'));
  api.toast?.(`${HOW[what]} Waiting for it...`, 'info', 20000);
  return new Promise((resolve, reject) => {
    const c = D.collector(); let off = null, tick = null, until = Date.now() + 60000; const end = (f, v) => { clearInterval(tick); off?.(); f(v); };
    tick = setInterval(() => { if (Date.now() > until) end(reject, new Error(`Nothing arrived. ${HOW[what]}`)); }, 250);
    off = tr.on('sysex', (raw) => { if (!D.isTransfer(raw)) return; until = Date.now() + 10000; const t = c.take(raw); if (!t) return; if (t.error) end(reject, new Error(`${t.error} Start it again.`)); else if (t.kind === KIND[what]) end(resolve, t.data); });
    if (tr.sim?.panel && typeof tr._reply === 'function') tr.sim.panel(what).forEach((m) => tr._reply(m, 300)); // the demo's panel
  });
}
/** receive() of an object: the data of a whole transfer of its kind. */
const receiver = (kind, decode) => { const c = D.collector(); return (raw) => { const t = c.take(raw); return t && !t.error && t.kind === kind ? decode(t.data) : null; }; };
const first = (kind, decode) => (msgs) => { const t = D.transfers(msgs).find((x) => x.kind === kind); return t ? decode(t.data) : null; };
const pattern = D.decodePattern;
const soundMsgs = (d) => D.frames(KIND.sound, D.encodeSound(d)), bankMsgs = (d) => D.frames(KIND.bank, D.encodeBank(d)), patternMsgs = (d) => D.frames(KIND.pattern, D.encodePattern(d));
const nameField = (get, set) => ({ length: 7, upper: true, fit: D.fitName, allow: (c) => /[A-Z0-9 .]/.test(String.fromCharCode(c)), get, set, help: 'Four places, with a dot between them where you want one' });

// ---------------------------------------------------------------- a sound
const picture = (alg, d, more = {}) => algorithmSvg(alg, { level: (op) => d[0x16 + 4 * (op - 1)] / 127, title: 'The lowest row is heard. Shading: the operator levels.', ...more });
const whole = (_p, _v, d) => soundMsgs(d);
const sound = {
  key: 'sound', page: 'Sound', icon: '♫', label: 'Sound', size: D.SOUND, init: D.initSound, params: P.SOUND_PARAMS, sections: P.SECTIONS, cols: 3,
  layout: [{ group: 'Algorithm' }, { group: 'Mixer' }, { group: 'Pitch envelope', wide: true }, ...[1, 2, 3, 4].flatMap((n) => [{ group: `OP${n} Oscillator` }, { group: `OP${n} Input` }, { group: `OP${n} Envelope`, wide: true }, { group: `OP${n} Keyboard` }])],
  groupInfo: { ...P.ENVELOPES, Algorithm: { draw: ({ data }) => h('div.dx-alg', picture(P.ownDrawing(data), data)) }, 'OP1 Input': { note: 'What modulates this operator.' }, 'OP2 Input': { note: 'What modulates this operator.' }, 'OP3 Input': { note: 'What modulates this operator.' }, 'OP4 Input': { note: 'What modulates this operator.' } },
  galleries: [{ key: 'algorithm', page: 'Algorithm', icon: '⋔', param: 'algorithm', after: 'voice', note: 'The lowest row is heard. A choice sets the feedbacks to 0.', choosable: (v) => v < 16, label: (v) => `AL${String(v + 1).padStart(2, '0')}${v === 1 ? ' (OP4 also into OP2)' : ''}`, draw: ({ value, data }) => picture(P.ALGORITHMS[value], data, { scale: 0.85 }) }],
  name: D.soundName, setName: D.setSoundName, nameField: nameField(D.soundName, D.setSoundName), autoLoad: false, fetchOnOpen: false,
  note: `Put the Liven XFM into its ${EDIT}: changes then play at once. To keep a sound, save it there. Get from device waits until you start the export on the unit.`,
  fetch: async (api) => D.decodeSound(await waitFor(api, 'sound')), receive: receiver(KIND.sound, D.decodeSound), sendParam: whole,
  sendAll: { label: 'Send to the sound being edited', title: `The whole sound. The unit takes it in its ${EDIT} only and does not save it`, memory: false, build: soundMsgs },
  toSyx: soundMsgs, fromSyx: first(KIND.sound, D.decodeSound), generator: true, toCommon, fromCommon,
  actions: [{ label: 'Init', title: 'OP1 alone, as the unit starts a sound', run: (api) => { const d = D.initSound(); api.setData(d); api.send(soundMsgs(d)); } }],
};

// ---------------------------------------------------------------- a bank of 16 sounds
const titleOf = (d, i) => `${i + 1}: ${D.soundName(D.soundOf(d, i)) || '(no name)'}`, places = Array.from({ length: D.SOUNDS }, (_, i) => i);
const bank = {
  key: 'bank', mainlib: false, page: 'Sound bank', icon: '▤', label: 'Sound bank', size: D.BANK, init: D.initBank, notLive: true, autoLoad: false, fetchOnOpen: false,
  params: [{ key: 'place', label: 'Sound', group: 'Sounds', offset: D.PLACE, min: 0, max: D.SOUNDS - 1, control: 'list', options: places.map((i) => [i, String(i + 1)]), dynamic: (d) => ({ options: places.map((i) => [i, titleOf(d, i)]) }) }], layout: [{ group: 'Sounds', wide: true }],
  groupInfo: { Sounds: { draw: ({ data, set }) => h('div.row.wrap', places.map((i) => h(`button.btn${data[D.PLACE] === i ? '.primary' : ''}`, { 'aria-pressed': String(data[D.PLACE] === i), onclick: () => set('place', i) }, titleOf(data, i)))) } },
  name: D.bankName, setName: D.setBankName, nameField: nameField(D.bankName, D.setBankName), note: 'The 16 sounds of a bank. The unit sends and takes a bank as a whole.',
  fetch: async (api) => D.decodeBank(await waitFor(api, 'bank')), receive: receiver(KIND.bank, D.decodeBank), toSyx: bankMsgs, fromSyx: first(KIND.bank, D.decodeBank),
  sendAll: { label: 'Send the bank', title: 'Hold FUNC, press EDIT and choose the bank first. The unit shows SAVE and replaces that bank when you press OK', memory: false, build: bankMsgs },
  actions: [
    { label: 'Open the sound', sends: false, title: 'The chosen sound, on the Sound page', run: async (api) => { api.g.setObjectData('sound', D.soundOf(api.data, api.data[D.PLACE]), { unsent: true }); api.toast('The sound is on the Sound page.', 'good', 2500); } },
    { label: 'Replace the sound', sends: false, title: 'The sound of the Sound page takes the chosen place', run: async (api) => { api.setData(D.putSound(Uint8Array.from(api.data), api.data[D.PLACE], api.g.objectData.sound ?? D.initSound())); } },
  ],
};

// ---------------------------------------------------------------- a pattern
const pat = {
  key: 'pattern', mainlib: false, page: 'Pattern', icon: '▦', label: 'Pattern', size: D.PATTERN + D.VIEW, init: P.initPattern, params: [...P.PATTERN_PARAMS, ...S.PARAMS], cols: 3,
  sections: [{ key: 'steps', label: 'Steps' }, { key: 'pattern', label: 'Pattern' }, ...[1, 2, 3, 4].map((n) => ({ key: `t${n}`, label: `Track ${n}` }))], layout: [{ group: 'Shown' }, { group: 'Steps', wide: true }, { group: 'Pattern' }, { group: 'Effect' }, ...P.TRACK_LAYOUT],
  groupInfo: { Steps: S.GRID, Shown: { note: 'The track and the 16 steps below.' } }, notLive: true, autoLoad: false, fetchOnOpen: false,
  name: D.patternName, setName: D.setPatternName, nameField: nameField(D.patternName, D.setPatternName),
  note: 'The whole pattern: its steps, its settings and those of the four tracks. Read the pattern before you change it.',
  fetch: async (api) => pattern(await waitFor(api, 'pattern')), receive: receiver(KIND.pattern, pattern), toSyx: patternMsgs, fromSyx: first(KIND.pattern, pattern),
  sendAll: { label: 'Send to the current pattern', title: 'Replaces the pattern that is chosen on the unit, steps too. The unit does not save it', memory: false, build: patternMsgs },
};
const live = M.livePage({ unit: 'Liven XFM', key: 'live', page: 'Tracks and effect', icon: '◆', label: 'Tracks and effect', plainAction: false, mainlib: false, generator: false, navGroup: 'sounds' });

// ---------------------------------------------------------------- demo mode
function demoSound(name, alg, set) { const d = D.setSoundName(P.setAlgorithm(D.initSound(), alg), name); set(d); return d; }
export const demoSounds = () => [
  demoSound('BELL', 3, (d) => { P.setRatio(d, 1, 350); P.setRatio(d, 2, 141); d[0x16] = 63; d[0x1a] = 40; d.set([0, 90, 100, 90], 0x24); d.set([127, 40, 0, 0], 0x28); }),
  demoSound('B.ASS', 0, (d) => { P.setFeedback(d, 3, 250); d[0x1a] = 50; d.set([0, 60, 80, 20], 0x2c); d.set([127, 30, 0, 0], 0x30); }), demoSound('ORGN', 11, (d) => { [100, 200, 300, 400].forEach((r, i) => P.setRatio(d, i, r)); }),
];
export function demoPattern() {
  const d = D.setPatternName(P.initPattern(), 'DEMO'); [[0, 0, 36, 1], [0, 6, 36, 2], [0, 10, 43, 1], [1, 0, 60, 4], [1, 0, 64, 4], [1, 8, 62, 4], [2, 4, 72, 1], [2, 12, 74, 3]].forEach(([t, s, v, len]) => { const n = S.noteOf(d, t, s, 0) < 0 ? 0 : 1; S.setNote(d, t, s, n, v); S.setLength(d, t, s, n, len); });
  d[S.stepAt(0, 6) + S.LOCKS + 4] = 90; return d; // (a lock: the filter cutoff)
}
function simulate() {
  const cc = simulateAll({ live: M.live }), state = { ...cc.state, sound: demoSounds()[0], bank: demoSounds().reduce((b, s, i) => D.putSound(b, i, s), D.setBankName(D.initBank(), 'DEMO')), pattern: demoPattern() }, c = D.collector();
  return { state, panel: (what) => ({ sound: () => soundMsgs(state.sound), bank: () => bankMsgs(state.bank), pattern: () => patternMsgs(state.pattern) })[what](),
    handle(m) { if (!D.isOwn(m)) return cc.handle(m); const t = c.take(m); if (t && !t.error) { if (t.kind === KIND.sound) state.sound = D.decodeSound(t.data); if (t.kind === KIND.bank) state.bank = D.decodeBank(t.data); if (t.kind === KIND.pattern) state.pattern = pattern(t.data); } return []; } };
}

// ---------------------------------------------------------------- the Branch Library
const what = (t) => (t.kind === KIND.sound ? ['Sound', 'sound', D.decodeSound, D.soundName] : t.kind === KIND.bank ? ['Sound bank', 'bank', D.decodeBank, D.bankName] : t.kind === KIND.pattern ? ['Pattern', 'pattern', pattern, D.patternName] : null);
function libraryItems(msgs) {
  return D.transfers(msgs).flatMap((t, n) => {
    const w = what(t); if (!w) return []; const [label, object, decode, name] = w, data = decode(t.data), own = { key: `${n}`, label, name: name(data), object, data, msgs: t.msgs };
    return object !== 'bank' ? [own] : [own, ...Array.from({ length: D.SOUNDS }, (_, i) => { const s = D.soundOf(data, i); return { key: `${n}.${i}`, label: `Sound ${i + 1}`, name: D.soundName(s), object: 'sound', data: s, msgs: soundMsgs(s) }; })];
  });
}
const MENU = 'FUNC + MIDI CH', MIDI = 'FUNC + MIDI';
export default {
  simulate, sysex: { manufacturer: [0x00, 0x48, 0x04], model: [0x00, 0x00, 0x03] }, deviceId: false, identity: false, sds: false, minGap: 2,
  unitSetup: [
    { name: 'T1.CH to T4.CH', value: '1 to 4', where: MENU, need: 'the tracks.', required: true, more: 'The unit starts this way.' }, { name: 'PT.CH', value: '5', where: MENU, need: 'the pattern level and the effect.', required: true, more: 'The unit starts this way.' },
    { name: 'TX.CC', value: 'ON', where: MIDI, need: 'following the knobs of the unit.' }, { name: 'Sound editing mode', value: 'on', where: 'FUNC + EDIT, choose a sound, then OK', need: 'the Sound page.', more: 'In the normal mode the unit leaves a sound out.' },
  ],
  panelDump: { text: `press MIDI EXPORT on a sound or a bank in the ${EDIT}, or choose P.EXP with FUNC + DATA for a pattern. For all user data hold TRACK 4 while you switch the unit on, choose EXPT, then press OK (about 15 minutes)`, quiet: 5000 },
  recognise: D.isTransfer, isOwn: D.isOwn, isRequest: () => false, requests: [], neverSend: (m) => (D.isUpdate(m) ? 'This is a system update of the unit: this editor does not send it.' : null),
  describe: (m) => (D.isUpdate(m) ? 'Liven XFM system update' : D.isTransfer(m) ? `Liven XFM data, ${['start', 'data', 'end'][m[8] - 1]}` : null), libraryItems,
  sendQuestion: (msgs) => { const t = D.transfers(msgs); return t.some((x) => x.kind === KIND.all) ? { title: 'All user data', ok: 'Send', text: 'This replaces every sound and pattern of the Liven XFM.', more: 'The unit must wait for it: hold TRACK 4 while you switch it on, choose IMPT, then press OK.' } : t.some((x) => x.kind === KIND.pattern) ? { title: 'Pattern', ok: 'Send', text: 'This replaces the pattern that is chosen on the unit. The unit does not save it.' } : null; },
  objects: [sound, bank, pat, live],
  midiNotes: ['A program change selects a pattern when RX.PC is on and the clock source is MIDI.', 'The sounds that a track plays are the first parameters of its engine.'],
  coverage: 'Every setting of a sound, live in the sound editing mode; banks of 16 sounds; whole patterns: 64 steps on four tracks with six notes each, ties and parameter locks, the settings of the tracks, tempo and effect; the controllers of the tracks, the effect and the pattern, both ways. Not checked on hardware: checked with its own system 3.0.46 in an emulator.',
};
