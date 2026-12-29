// Korg volca FM (1.07): 32 programs, which are DX7 voices, eleven knobs and a sequence of 16 steps with three notes and motion.
// MIDI IN only: nothing is read back. Everything is from its own program, run in an emulator (docs/devices/korg-volca-fm.md,
// tests/korg-volca-fm*.test.js).
import * as F from './korg-volca-fm-data.js';
import { buildDX, BANK_KEY, isVoiceBulk, isBankBulk, vcedToVmem, vmemToVced } from './yamaha-dx.js';
import { DX7_FW, DX7_LABELS, DX7_HELP } from './yamaha-dx7.js';
import { parseBulk } from './yamaha-dx-sysex.js';
import { initVoice, initBank, OPON, VOICE_SIZE } from './yamaha-dx-voice.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { withFirmware } from './firmware-presets.js';

const { NAME, upTo, msg } = F, u8 = (l) => Uint8Array.from(l), CAN = ['sysex', 'cc', 'notes'], FAMILY = 'korg-volca-fm', ch = (ctx) => ctx?.channel ?? 0;
/** A single voice as the unit takes it: F0 43 00 00 01 1B, 155 bytes, one more, F7. */
const isSingle = (b) => b?.[0] === 0xf0 && b[1] === 0x43 && !b[2] && !b[3] && b[4] === 1 && b[5] === 0x1b && b.length === 163 && b[162] === 0xf7;

/** Demo mode: the unit's programs, the voice, the knobs and the sequence it plays. */
export function simulate() {
  const st = { bank: initBank(DX7_FW.INIT), voice: initVoice(DX7_FW.INIT), sequence: F.initSequence(), knobs: F.initKnobs(), notes: [], playing: false };
  const one = (b) => {
    if (isSingle(b)) { st.voice = Uint8Array.from([...b.slice(6, 161), F.turnSwitches(b[161] & 63)]); return; }
    if (b[0] === 0xf0 && b[1] === 0x43 && !b[2] && b[3] === 9) { const k = parseBulk(b); if (k?.data.length === 4096) st.bank = u8(k.data); return; }
    const m = F.parse(b); if (m) { st.sequence = m.data; st.playing = false; return; }
    if (b[0] === 0xfa || b[0] === 0xfb) st.playing = true; if (b[0] === 0xfc) st.playing = false; if (b[0] >= 0xf0) return;
    if ((b[0] & 0xf0) === 0xb0) { const k = F.KNOBS.findIndex((x) => x[2] === b[1]); if (k >= 0) st.knobs[k] = b[2]; } if ((b[0] & 0xf0) === 0x90 && b[2]) st.notes.push([b[1], b[2]]);
  };
  return { state: st, handle(b) { if (b[0] === 0xf0) one(b); else for (let i = 0; i < b.length;) { let n = 1; while (i + n < b.length && b[i + n] < 128) n++; one(b.slice(i, i + n)); i += n; } return null; } };
}

const dx = buildDX({
  id: 'korg-volca-fm', name: NAME, fw: DX7_FW, labels: DX7_LABELS, help: DX7_HELP, requests: false, functionParams: null,
  notes: { voice: `The voice of the ${NAME}, heard at once with each change. It cannot send its own. Left Curve arrives as -LIN; Send bank keeps it.` },
});
const base = dx.objects[0], voiceMsg = (d) => msg.voice(d, F.turnSwitches(d[OPON] & 63)), bankMsg = (b) => u8([0xf0, 0x43, 0, 9, 0x20, 0, ...b, (128 - b.reduce((x, y) => x + y, 0) % 128) % 128, 0xf7]);
const bankOf = (ctx) => (ctx?.data ? ctx.data[BANK_KEY] ??= initBank(DX7_FW.INIT) : initBank(DX7_FW.INIT));
const keep = (label) => base.actions.find((a) => a.label.startsWith(label));
const voiceObject = {
  ...base, page: 'Program', label: 'Program', needs: 'sysex',
  sendParam: (_p, _v, d) => voiceMsg(d), nameField: { ...base.nameField, send: (d) => voiceMsg(d) },
  sendAll: { label: 'Send', title: 'Send the whole voice (not stored: SAVE on the unit keeps it)', memory: false, build: (d) => [voiceMsg(d)] },
  toSyx: (d) => [base.toSyx(d, { channel: 0 })[0]], receive: undefined,
  actions: [
    keep('Init'), keep('Bank file'),
    { label: 'Factory programs', title: 'The 32 factory programs as the bank of the editor, from your copy of the system update', run: (api) => { const b = F.factoryBank(); if (!b) { api.toast?.('Open the system update first: Load from firmware.', 'warn'); return; } api.g.objectData[BANK_KEY] = b; api.toast?.('Factory programs opened. Nothing is sent.', 'info'); api.setData(u8(api.data)); } },
    {
      label: 'Send bank', title: `Replaces all 32 programs of the ${NAME}`,
      run: async (api) => { if (!(await api.confirm('Send bank', `Replace all 32 programs of the ${NAME} with the bank of the editor? What is there now cannot be read first.`))) return; api.send(bankMsg(bankOf(api.ctx))); },
    },
  ],
  slots: {
    label: 'Programs', banks: [[0, 'Bank of the editor']], count: 32, slotLabel: (_b, i) => `Program ${i + 1}`, storeNeeds: 'sysex',
    names: (_b, ctx) => { const b = bankOf(ctx); return upTo(32).map((i) => String.fromCharCode(...b.subarray(i * 128 + 118, i * 128 + 128))); }, name: base.slots.name,
    note: () => `The bank the editor holds, not the programs of the ${NAME}: those cannot be read. Send bank puts all 32 into it.`,
    storeQuestion: (_b, i) => `Put this voice into program ${i + 1} of the editor's bank? Send bank sends the bank.`,
    fetch: async (api, _b, i) => { const v = new Uint8Array(VOICE_SIZE); v.set(vmemToVced(bankOf(api.ctx).subarray(i * 128, i * 128 + 128))); v[OPON] = 63; return v; },
    store: (_b, i, ctx, d) => { bankOf(ctx).set(vcedToVmem(d), i * 128); return []; },
  },
};
const PLAY = [
  { label: 'Play', title: 'Start its sequencer (MIDI Start)', run: (api) => api.send([0xfa]) },
  { label: 'Stop', title: 'Stop its sequencer (MIDI Stop)', run: (api) => api.send([0xfc]) },
];
const knobs = {
  key: 'knobs', page: 'Knobs', icon: '◇', label: 'Knobs', size: 11, cols: 4, needs: 'cc', init: F.initKnobs, params: F.knobParams(), name: () => '',
  layout: [{ group: 'Voice' }, { group: 'Envelopes' }, { group: 'LFO' }, { group: 'Arpeggiator' }],
  note: `The knobs of the ${NAME}, on top of the program. It cannot send where they stand, so this shows what the editor sent last.`,
  sendParam: (p, _v, d, ctx) => msg.knob(p.offset, d[p.offset], ch(ctx)),
  sendAll: { label: 'Send all', title: 'All eleven knobs', memory: false, build: (d, ctx) => upTo(11).map((k) => msg.knob(k, d[k], ch(ctx))) },
  toSyx: null, mainlib: false,
};
const seqToCommon = (d) => ({ model: COMMON_MODEL, kind: 'sequence', name: `${NAME} sequence`, extra: { family: FAMILY, sequence: toBase64(d), match: hashBytes(d) } });
function seqFromCommon(c, was) {
  const r = emptyReport(), mine = c?.extra?.family === FAMILY && c.extra.sequence ? fromBase64(c.extra.sequence) : null; if (F.isSequence(mine)) { r.mapped.push('the whole sequence'); return { data: mine, report: r, choices: [] }; }
  r.dropped.push('a pattern of another unit'); return { data: u8(F.isSequence(was) ? was : F.initSequence()), report: tidy(r), choices: [] };
}
const sequence = {
  key: 'sequence', page: 'Sequence', icon: '♫', label: 'Sequence', size: F.SEQUENCE, cols: 3, notLive: true, needs: 'sysex', init: F.initSequence, params: F.sequenceParams(), name: () => '',
  layout: [{ group: 'Sequence' }, { group: 'Steps', wide: true }, { group: 'Motion', wide: true }],
  groupInfo: { Steps: { wide: true, pattern: F.stepsGrid }, Motion: { wide: true, pattern: F.motionGrid, note: 'Five values a step. None: the setting of the knob.' } },
  note: `Send puts the sequence into the ${NAME} and stops it. It is not stored: SAVE on the unit keeps it.`,
  sendAll: { label: 'Send', title: 'The whole sequence as the one being played (not stored)', memory: false, build: (d, ctx) => [msg.sequence(d, ch(ctx))] },
  actions: [...PLAY, {
    label: 'Factory sequence...', title: 'A factory sequence, from your copy of the system update',
    run: async (api) => {
      if (!F.factorySequence(0)) { api.toast?.('Open the system update first: Load from firmware.', 'warn'); return; }
      const pick = await api.form('Factory sequence', [{ key: 'n', label: 'Sequence', type: 'select', value: '0', options: upTo(16).map((n) => ({ value: String(n), label: String(n + 1) })) }], 'Load'); if (pick) api.setData(F.factorySequence(Number(pick.n)));
    },
  }, { label: 'Init', title: 'An empty sequence', run: (api) => api.setData(F.initSequence()) }],
  toSyx: (d) => [msg.sequence(d)], fromSyx: (l) => l.map(F.parse).find(Boolean)?.data ?? null, toCommon: seqToCommon, fromCommon: seqFromCommon,
};

function describe(raw) {
  if (!raw?.length) return null; if (F.parse(raw)) return `${NAME} sequence`; if (F.isOwn(raw)) return `${NAME} message ${raw[6]?.toString(16).toUpperCase()}h`;
  return isSingle(raw) ? `${NAME} program` : dx.describe(raw);
}
const def = {
  simulate,
  unitSetup: [
    { name: 'MIDI channel', value: '1, or the one you choose above', where: '{power} Switch on holding MEMORY, then a step button', need: 'the knobs and notes. Programs always go, on every channel.' },
    { name: 'MIDI RX ShortMessage', value: 'MdShrt On', where: '{power} Switch on holding FUNC, keyboard button 7 lit, then REC', need: 'the knobs and notes.', required: true, more: 'On from the factory.' },
  ],
  coverage: `Edits programs (every setting of the DX7 voice) and the eleven knobs live, and sends sequences with every step, note and motion, and all 32 programs at once. The ${NAME} has no MIDI OUT: nothing is read back.`,
  minGap: 20, linkNeeds: { reply: `a MIDI OUT, which the ${NAME} does not have` }, ports: { output: /volca ?fm/i },
  link: ({ output = '' } = {}) => ({ key: 'din', label: `MIDI IN ("${output}")`, short: 'MIDI IN', can: CAN, note: `The ${NAME} has a MIDI IN only: the editor sends, nothing comes back.` }),
  isOwn: (r) => F.isOwn(r) || isSingle(r) || isVoiceBulk(r) || isBankBulk(r), recognise: (r) => !!F.parse(r) || isSingle(r) || isVoiceBulk(r) || isBankBulk(r), describe,
  // the unit takes voices with 43 00 only, and the byte after a single voice as operator switches, not as a checksum
  rewriteOnSend: (b) => { if (b[0] !== 0xf0 || b[1] !== 0x43 || b[2] > 15) return null; if (isVoiceBulk(b)) return [msg.voice(u8(b).slice(6, 161))]; if (b[2]) { const c = u8(b); c[2] = 0; return [c]; } return null; },
  skipOnSend: (b) => (b[0] !== 0xf0 || isSingle(b) || isVoiceBulk(b) || isBankBulk(b) || F.parse(b)?.n === null ? null : 'not a program, bank or sequence of the volca FM'),
  sendQuestion: (l) => (l.some(isBankBulk) ? `This replaces all 32 programs of the ${NAME}. What is there now cannot be read first.` : null),
  deviceId: false, deviceIds: ['korg-volca-fm'],
  libraryItems: (l) => l.flatMap((m, i) => (F.parse(m) ? [{ key: `s${i}`, label: `Sequence ${i + 1}`, name: '', object: 'sequence', data: F.parse(m).data, msgs: [m] }] : dx.libraryItems([m]).map((x) => ({ ...x, key: `${i}-${x.key}` })))),
  objects: [voiceObject, knobs, sequence],
};
export default withFirmware(def, F.firmware, ['voice', 'sequence']);
export const _test = { voiceMsg, bankMsg, isSingle, voiceObject, knobs, sequence };
