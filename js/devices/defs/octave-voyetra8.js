// Octave-Plateau Voyetra Eight (1983-86): two programs of 40 bytes play, left and right, and a step sets how. Both program versions with MIDI: revision 4
// sends halves of bytes and takes single changes, revision 3 packs 7 bytes in 8 and takes whole edit buffers. Checked by running both programs
// (tools/voyetra/check.mjs). Messages, bytes, faults of the unit: docs/devices/octave-voyetra8.md.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { programList } from '../generic/program-list.js';
import { hashBytes } from './translate-helpers.js';
import * as P from './octave-voyetra8-data.js';
import { simulate } from './octave-voyetra8-sim.js';
import { FAMILY, programToCommon, programFromCommon } from './octave-voyetra8-translate.js';

const { G, SG, TG, two, upTo } = P, KEPT = 'midimaster:octave-voyetra8:revision', u8 = (b) => Uint8Array.from(b), PROTECT = 'MEMORY PROTECT on the back must be off.';

// ------------------------------------------------------------------ which revision, which side
const unit = { rev: 0, left: 0, step: 0 };
try { const v = Number(globalThis.localStorage?.getItem(KEPT)); if (v === 3 || v === 4) unit.rev = v; } catch { /* not kept */ }
function setRev(v, g) { unit.rev = v; try { globalThis.localStorage?.setItem(KEPT, String(v)); } catch { /* not kept */ } const d = g?.objectData?.unit; if (d && d[0] !== v) { const o = u8(d); o[0] = v; g.setObjectData?.('unit', o); } }
const buffer = () => (unit.left ? P.LEFT : P.RIGHT), needRev = () => { if (!unit.rev) throw new Error('First select Get from device, or the revision on the Unit page: the two revisions take different messages.'); return unit.rev; };
const last = (r) => { const m = (r?.messages || []).at(-1); return u8(m?.raw ?? m ?? []); };
async function read(api, kind, slot) {
  const is = (raw) => { const m = P.parse(raw); return m?.kind === kind && m.slot === slot; };
  const m = P.parse(last(await api.g.client.request(P.request(kind, slot), { collect: (_m, raw) => is(raw), complete: (l) => l.length > 0, timeout: 1500 })));
  if (!m) throw new Error('The answer did not arrive whole. Read it again.');
  if (m.rev !== unit.rev) setRev(m.rev, api.g); return m.bytes;
}
/** Only revision 4 has a version message; revision 3 is known by how it packs a program. */
async function find(api) {
  try { if (last(await api.g.client.request(u8(P.VERSION), { collect: (_m, raw) => raw[0] === 0xf0 && raw[1] === 3 && raw[2] === 0x0f, complete: (l) => l.length > 0, timeout: 700 })).length) { setRev(4, api.g); return 4; } } catch { /* revision 3, or no answer at all */ }
  await read(api, 'program', P.RIGHT); return unit.rev;
}

// ------------------------------------------------------------------ program
const env = (n) => ({ envelope: { keys: Object.fromEntries(['attack', 'decay', 'sustain', 'release'].map((k) => [k, `${k}${n}`])) } });
const slots = (kind, more) => ({
  banks: [[0, more.label]], count: P.SLOTS, slotLabel: (_b, i) => two(i), names: () => upTo(P.SLOTS).map(() => ''), needs: ['sysex', 'reply'], storeNeeds: 'sysex', recallNeeds: 'sysex',
  fetch: (api, _b, i) => read(api, kind, i), store: (_b, i, _ctx, d) => [P.dump(kind, i, d, needRev())], stored: async (api, _b, i, d) => (await read(api, kind, i)).every((v, k) => v === d[k]), ...more,
});
const program = {
  key: 'program', page: 'Program', icon: '◆', label: 'Program', size: P.PROGRAM, init: P.initProgram, params: P.PARAMS, cols: 4, name: () => '', get notLive() { return !unit.rev; }, autoLoad: true, needs: ['sysex', 'reply'],
  layout: Object.values(G).map((group) => ({ group })),
  groupInfo: { [G.env1]: { ...env(1), note: 'Moves the filter.' }, [G.env2]: { ...env(2), note: 'The loudness.' }, ...Object.fromEntries([G.a, G.b, G.c, G.d].map((g) => [g, { note: 'With no controller on, the bank works all the time.' }])) },
  note: () => (unit.rev ? `Shows the ${unit.left ? 'left' : 'right'} program that plays; the Unit page selects the side. Changes are heard at once, and Store keeps them.` : 'Changes stay here until the editor knows the revision of the unit: select Get from device.'),
  sendParam: (p, _v, d) => (unit.rev === 4 ? (p.bytes ?? [p.offset]).map((at) => P.change(buffer(), at, d[at])) : unit.rev === 3 ? [P.dump('program', buffer(), d, 3)] : []),
  sendAll: { label: 'Send to the unit', memory: false, build: (d) => [P.dump('program', buffer(), d, needRev())] },
  fetch: (api) => read(api, 'program', buffer()),
  slots: slots('program', { label: 'Programs', note: () => `Programs have numbers only. ${PROTECT}`, recall: (_b, i) => P.callProgram(unit.left, i) }),
  toSyx: (d) => P.dump('program', P.RIGHT, d, unit.rev || 4), fromSyx: (msgs) => msgs.map(P.parse).find((m) => m?.kind === 'program')?.bytes ?? null,
  generator: { parts: [{ key: 'osc', label: 'Oscillators', groups: [G.vco1, G.vco2, G.mix] }, { key: 'filter', label: 'Filter', groups: [G.filter, G.env1] }, { key: 'env', label: 'Loudness', groups: [G.env2, G.times] }, { key: 'lfo', label: 'LFOs', groups: [G.lfo1, G.lfo2] }, { key: 'mod', label: 'Modulation banks', groups: [G.a, G.b, G.c, G.d, G.velocity] }] },
  toCommon: programToCommon, fromCommon: programFromCommon,
};

// ------------------------------------------------------------------ step
const whole = (family, key, what, size, init, kind) => ({
  toCommon: (d) => ({ model: COMMON_MODEL, kind, name: '', extra: { family, [key]: toBase64(d), match: hashBytes(d) } }),
  fromCommon: (c, base) => { const r = emptyReport(), d = c?.extra?.family === family && fromBase64(c.extra[key]); if (d?.length === size) { r.mapped.push('all of it'); return { data: d, report: r }; } r.dropped.push(what); return { data: u8(base ?? init()), report: r }; },
});
const step = {
  key: 'step', navGroup: 'sounds', page: 'Steps', icon: '▦', label: 'Step', size: P.STEP, init: P.initStep, params: P.stepParams(programList({ object: 'program', values: upTo(P.SLOTS) })), namesFrom: 'program', cols: 4, name: () => '', notLive: true, autoLoad: false, needs: ['sysex', 'reply'],
  layout: Object.values(SG).map((group) => ({ group })),
  groupInfo: { [SG.arpL]: { note: 'For Split.' }, [SG.trimR]: { envelope: false, note: 'Added to the settings of the program when the step is called.' }, [SG.trimL]: { envelope: false, note: 'Added to the settings of the program when the step is called.' } },
  note: 'A step calls two programs and sets how they play. The unit does not send the step that plays: Store one, then select it to hear it.',
  fetch: (api) => read(api, 'step', unit.step),
  slots: { ...slots('step', { label: 'Steps', note: () => `Steps have numbers only. ${PROTECT}`, recall: (_b, i) => [P.callStep(i)] }), fetch: (api, _b, i) => { unit.step = i; return read(api, 'step', i); } },
  toSyx: (d) => P.dump('step', 0, d, unit.rev || 4), fromSyx: (msgs) => msgs.map(P.parse).find((m) => m?.kind === 'step')?.bytes ?? null,
  ...whole(`${FAMILY}-step`, 'step', 'a step holds numbers of programs in the unit: translate its programs one by one', P.STEP, P.initStep, 'performance'),
};

// ------------------------------------------------------------------ velocity and footswitches (revision 4 takes them and never sends them)
const touch = {
  key: 'touch', navGroup: 'unit', page: 'Velocity and pedals', icon: '⌁', label: 'Velocity and pedals', size: P.TOUCH, init: P.initTouch, params: P.TOUCH_PARAMS, cols: 4, name: () => '', notLive: true, autoLoad: false, needs: 'sysex',
  layout: [TG.taper, TG.clip, ...new Set(P.TOUCH_PARAMS.map((p) => p.group).filter((g) => g !== TG.taper && g !== TG.clip))].map((group) => ({ group })),
  groupInfo: { [TG.taper]: { note: 'The velocity of the 15 key speeds, for programs with Taper: User.', steps: false }, [TG.clip]: { note: 'For programs with Clip VCA or Clip modulation banks.' } },
  note: 'Revision 4 only. The unit takes these and never sends them, so this page shows start values, not what is in the unit.',
  sendAll: { label: 'Send to the unit', memory: true, question: 'This replaces the user velocity taper, the clip points and the footswitches in the unit. They cannot be read first.', build: (d) => { if (needRev() !== 4) throw new Error('Revision 3 does not take these.'); return [P.touchMsg(d)]; } },
  toSyx: P.touchMsg, fromSyx: (msgs) => msgs.map(P.parseTouch).find(Boolean) ?? null,
  ...whole(`${FAMILY}-touch`, 'touch', 'settings of another instrument', P.TOUCH, P.initTouch, 'sequence'),
};

// ------------------------------------------------------------------ unit
const send = (api, list) => api.send(list), press = (code) => [P.button(P.NORMAL + code)];
const unitPage = {
  key: 'unit', page: 'Unit', icon: '⚙', label: 'Unit', size: 2, cols: 2, mainlib: false, name: () => '', init: () => u8([unit.rev, unit.left]), autoLoad: false, needs: 'sysex',
  params: [
    { key: 'rev', group: 'Unit', label: 'Revision', offset: 0, size: 1, min: 0, options: [[0, 'Not known'], [3, 'Revision 3'], [4, 'Revision 4']], help: 'Found by itself at each read.', send: (v) => { setRev(v); return []; } },
    { key: 'left', group: 'Unit', label: 'Program page edits', offset: 1, size: 1, min: 0, options: [[0, 'Right program'], [1, 'Left program']], help: 'Left is heard in Split and Layer. After a change here, select Get from device on the Program page.', send: (v) => { unit.left = v; return []; } },
  ],
  note: 'These two are kept here. The buttons above press the buttons of the unit.',
  actions: [
    { label: 'Find the revision', title: 'Ask the unit', needs: ['sysex', 'reply'], run: async (api) => { const v = await find(api); api.toast(`Revision ${v}.`, 'good', 3000); } },
    { label: 'Press a button', title: 'Press a button of the panel', needs: 'sysex', run: async (api) => { const r = await api.form('Press a button', [{ key: 'b', label: 'Button', type: 'select', value: '6', options: P.BUTTONS.map(([v, l]) => ({ value: String(v), label: l })) }], 'Press'); if (r) send(api, press(Number(r.b))); } },
    { label: 'Normal page', title: 'Leave Edit, MIDI and the other pages of the panel', needs: 'sysex', run: (api) => send(api, [P.NORMAL_PAGE]) },
    { label: 'Autotune', title: 'Tune the voices', needs: 'sysex', run: (api) => send(api, press(30)) },
    { label: 'Null program', title: 'The simplest sound, in the side selected above (CALL with A440 held)', needs: 'sysex', run: (api) => send(api, [P.NORMAL_PAGE, P.button(unit.left ? 33 : 32)]) },
    { label: 'Keyboard on', title: 'Revision 4: play from the keyboard', needs: 'sysex', run: (api) => send(api, [P.keyboard(true)]) },
    { label: 'Keyboard off', title: 'Revision 4: play from the rear CV and gate jacks', needs: 'sysex', run: (api) => send(api, [P.keyboard(false)]) },
  ],
};

// ------------------------------------------------------------------ monitor, files
const place = (m) => (m.kind === 'program' && m.slot >= P.RIGHT ? `${m.slot === P.LEFT ? 'left' : 'right'} program that plays` : `${m.kind} ${two(m.slot)}`), own = (raw) => raw?.[0] === 0xf0 && raw[1] === 3 && (P.parse(raw) !== null || P.parseTouch(raw) !== null || LABEL[raw[2] & 63] !== undefined);
const nameOf = (code) => { const n = code & 63, b = P.PEDAL.find(([v]) => v === n); return `${b?.[1] ?? n}${code & P.NORMAL ? '' : ' with A440'}`; };
const LABEL = { 0: (b) => `call step ${two(b[3])}`, 3: (b) => `keyboard ${b[3] ? 'off' : 'on'}`, 6: (b) => `request ${b[3] >= P.RIGHT ? 'the program that plays' : `program ${two(b[3])}`}`, 7: (b) => `request step ${two(b[3])}`, 8: () => 'new data', 9: () => 'normal page', 10: (b) => `change byte ${b[5]} of ${b[4] >= P.RIGHT ? 'the program that plays' : `program ${two(b[4])}`}`, 11: (b) => `button ${nameOf(b[4])}`, 12: (b) => `received ${b[3]}`, 14: () => 'request the version', 15: () => 'version' };
const describe = (raw) => { if (!own(raw)) return null; const m = P.parse(raw); return `Voyetra ${m ? place(m) : P.parseTouch(raw) ? 'velocity and pedals' : LABEL[raw[2] & 63](raw)}`; };
const libraryItems = (msgs) => msgs.flatMap((raw, k) => { const m = P.parse(raw), t = !m && P.parseTouch(raw); return m ? [{ key: `m${k}`, label: place(m)[0].toUpperCase() + place(m).slice(1), name: '', object: m.kind, data: m.bytes, msgs: [u8(raw)] }] : t ? [{ key: `m${k}`, label: 'Velocity and pedals', name: '', object: 'touch', data: t, msgs: [u8(raw)] }] : []; });
const each = (kind, label) => upTo(P.SLOTS).map((i) => ({ label: `${label} ${two(i)}`, bytes: () => P.request(kind, i), entry: `${label}s`, group: `${label}s`, expect: 1, accept: (raw) => { const m = P.parse(raw); return m?.kind === kind && m.slot === i; }, timeout: 1500, retry: 1, seconds: kind === 'program' ? 0.09 : 0.07 }));

export default {
  simulate,
  coverage: 'Edits every setting of a program and of a step, reads and stores them, and presses the buttons of the panel. Changes to a program are heard at once. Revision 4 also takes the velocity tapers and footswitches. MIDI switches, tuning and the sequencer do not go over MIDI.',
  sysex: { manufacturer: [3] }, deviceId: false, identity: false, minGap: 1,
  // it takes a message only when it is done with the one before (30 ms after a single change, up to 0.18 s after an edit buffer), and has room for 127 bytes
  gapAfter: (b) => { if (b[0] !== 0xf0 || b[1] !== 3) return 0; const c = b[2] & 63; return c === 1 || c === 2 ? P.waitAfter(b, unit.rev) : c === 0x16 ? 150 : c === 6 || c === 7 || c === 14 ? 0 : 60; },
  unitSetup: [
    { name: 'MIDI MISC', value: 'On', where: 'Hold A440 and press DOWN, then FORWARD to MIDI MISC', need: 'everything here: programs, steps and buttons.', more: 'DOWN leaves the MIDI page. Revision 3 has the same switch.' },
    { name: 'MEMORY PROTECT', value: 'Off', where: 'The switch on the back', when: 'Before Store', need: 'storing programs and steps.', more: 'The program that plays can be changed with it on.' },
    { name: 'MIDI KEYBOARD, BEND ENABLE', value: 'On', where: 'The same MIDI page', need: 'notes, controllers and pitch bend.', more: 'Channels: on the MIDI page press CALL RIGHT or STEP ENABLE, then two digits. The right and left side have a channel each.' },
  ],
  midiNotes: [
    'The connectors on the unit are XLR: it needs adapter cables.',
    'Revision 4: a program change selects a program, or a step when STEP/PROG is on. Revision 3 does not take program changes.',
    'Four controller numbers can be set on the unit, for the joystick right and left, pressure and the filter pedal. CC 64 is the damper, CC 120 to 127 are mode messages.',
    'Tune Request runs the autotune.',
  ],
  recognise: own, isOwn: own, isRequest: (raw) => own(raw) && [6, 7, 14].includes(raw[2] & 63), describe, libraryItems,
  // a program for the other revision is packed again; the unit sends without the flag that makes it take a message
  rewriteOnSend: (raw) => { const m = P.parse(raw); return m ? [P.dump(m.kind, m.slot, m.bytes, unit.rev || m.rev)] : null; },
  skipOnSend: (raw) => {
    if (raw[0] === 0xff) return 'System Reset (it restarts the unit)';
    if (raw[0] !== 0xf0 || raw[1] !== 3) return null;
    if (!P.rightLength(raw)) return 'damaged message (the unit takes the next ones as the rest of it)';
    const c = raw[2] & 63;
    if (c === 10 && raw[4] < P.RIGHT) return 'change of a stored program (the unit writes over its first byte instead)';
    if (c === 11 && P.NEVER.has(raw[4] & 63)) return `button ${P.NEVER.get(raw[4] & 63)}`;
    if (c === 0x16 && unit.rev === 3) return 'velocity and pedals (revision 4 only)';
    return null;
  },
  sendQuestion: (msgs) => { const n = { program: 0, step: 0 }; for (const m of msgs.map(P.parse)) if (m && m.slot < P.SLOTS) n[m.kind]++; const what = Object.entries(n).filter(([, k]) => k > 0).map(([w, k]) => `${k} ${w}${k > 1 ? 's' : ''}`); return n.program + n.step > 1 ? { title: 'Replace the memory', text: `This replaces ${what.join(' and ')} in the unit. ${PROTECT}`, ok: 'Replace' } : null; },
  objects: [program, step, touch, unitPage],
  requests: [{ label: 'Program that plays, right', bytes: () => P.request('program', P.RIGHT) }, { label: 'Program that plays, left', bytes: () => P.request('program', P.LEFT) }, { label: 'Version (revision 4)', bytes: () => u8(P.VERSION) }],
  fullDump: [...each('program', 'Program'), ...each('step', 'Step')],
};
export const _test = { unit, setRev, find, read };
