// Korg MEX-8000 (1980s): a box that keeps four banks for synthesizers without room of their own (DW-8000, EX-8000, DW-6000, DVP-1, Poly-800 II,
// EX-800, Poly-800 with the MDK). One page: read its whole memory, keep it as a file, send it back, take the sounds out of it.
// From its own program, run in an emulator (tools/korg/poly800/mex_board.mjs); docs/devices/korg-mex8000.md.
//
// - F0 42 3n 0D 40 <16384 bytes as low, high nibble> F7: the whole memory, only between two units set to copy to each other. Nothing asks for it:
//   LOAD on the unit sends it (always as channel 1), SAVE makes the unit wait for it (on its own channel).
// - No checksum and no answer. A dump that is too short is written as far as it goes, and no lamp tells it. So a send is read back.
// - Any other SysEx message ends the wait after SAVE.
import { toast, downloadBlob } from '../../core/ui/dom.js';
import { newSubName, deviceRef } from '../../core/mainlib/format.js';
import { writeSmf } from '../../core/midi/smf.js';
import * as DW8 from './korg-dw8000-params.js';
import * as DW6 from './korg-dw6000-params.js';
import * as DVP from './korg-dvp1-params.js';
import * as POLY from './korg-poly800-params.js';

const NAME = 'MEX-8000', SIZE = 0x4000, HEAD = 5, WIRE = HEAD + 2 * SIZE + 1;
/** Banks, their marks (bit 7: something is saved, the rest: for which synthesizer) and where the Poly-800 kind ends. */
const BANK = 0x1010, BANKS = 4, MARK = 0x3ffb, ENDS = 0x3ff1, RECORDED = 0x3fff, REC_END = 0x302f, ANY = 0xff;
/** Written by the unit when it has a memory: without it, it takes the banks for empty at power on. */
const SEAL = [[0x3ff9, 0x59], [0x3ffa, 0x4e]];
const upTo = (n) => Array.from({ length: n }, (_, i) => i);
/** The synthesizers in the order of the unit's switches 0-5. dw: 64 programs, each ended by F7. poly: the memory dump and its sum. */
const KINDS = [
  { id: 'korg-dw8000', name: 'DW-8000 or EX-8000', dw: DW8 }, { id: 'korg-dw6000', name: 'DW-6000', dw: DW6 }, { id: 'korg-dvp1', name: 'DVP-1', dw: DVP },
  { id: 'korg-poly800ii', name: 'Poly-800 II', poly: POLY.MODELS.ii }, { id: 'korg-ex800', name: 'EX-800', poly: POLY.MODELS.ex }, { id: 'korg-poly800', name: 'Poly-800 (MDK)', poly: POLY.MODELS.mdk },
];

// ------------------------------------------------------------------ the memory
const isOurs = (b) => !!b && b[0] === 0xf0 && b[1] === 0x42 && (b[2] & 0xf0) === 0x30 && b[3] === 0x0d && b[4] === 0x40;
export function dump(m, channel = 0) {
  if (m.length !== SIZE) throw new Error('not a whole memory');
  const o = new Uint8Array(WIRE); o.set([0xf0, 0x42, 0x30 | (channel & 15), 0x0d, 0x40]);
  m.forEach((v, i) => { o[HEAD + 2 * i] = v & 15; o[HEAD + 1 + 2 * i] = v >> 4; });
  o[WIRE - 1] = 0xf7;
  return o;
}
/** The memory in a message, or null: the length, the form of every byte and the unit's own mark are all there is to check. */
export function memoryOf(b) {
  if (!isOurs(b) || b.length !== WIRE || b[WIRE - 1] !== 0xf7) return null;
  const m = new Uint8Array(SIZE);
  for (let i = 0; i < SIZE; i++) { const l = b[HEAD + 2 * i], h = b[HEAD + 1 + 2 * i]; if ((l | h) > 15) return null; m[i] = l | (h << 4); }
  return SEAL.every(([a, v]) => m[a] === v) ? m : null;
}
/** What a bank holds: { kind: 'empty' | 'sounds' | 'message' | 'damaged', T (of KINDS), msgs (what the synthesizer takes) }. */
export function bankOf(m, k) {
  const mark = m[MARK + k], at = k * BANK;
  if (!(mark & 0x80)) return { kind: 'empty', msgs: [] };
  if (mark === ANY) {
    const end = m.indexOf(0xf7, at), body = m.subarray(at, end);
    return end < 0 || end >= at + BANK || body.some((v) => v > 127) ? { kind: 'damaged', msgs: [] } : { kind: 'message', msgs: [Uint8Array.from([0xf0, ...body, 0xf7])] };
  }
  const T = KINDS[mark & 0x7f]; if (!T) return { kind: 'damaged', msgs: [] };
  if (T.dw) {
    const { SIZE: n, PROGRAMS, M } = T.dw, data = upTo(PROGRAMS).map((i) => m.slice(at + i * (n + 1), at + i * (n + 1) + n));
    if (data.some((d, i) => d.some((v) => v > 127) || m[at + i * (n + 1) + n] !== 0xf7)) return { kind: 'damaged', T, msgs: [] };
    return { kind: 'sounds', T, count: PROGRAMS, msgs: data.flatMap((d, i) => [M.dump({ channel: 0 }, d), M.write({ channel: 0 }, i)]).map((x) => Uint8Array.from(x)) };
  }
  const L = T.poly, d = m.slice(at, at + L.size), end = ((m[ENDS + 2 * k] << 8) | m[ENDS + 1 + 2 * k]) - 0x8000;
  if (end !== at + L.size + 1 || m[at + L.size] !== (d.reduce((s, v) => s + v, 0) & 255)) return { kind: 'damaged', T, msgs: [] };
  return { kind: 'sounds', T, count: POLY.COUNT, msgs: [POLY.dump(L, d)] };
}
/** ms of one step of the note recording: 46296 cycles of the unit's 2 MHz clock. */
export const STEP_MS = 23.148;
/** The note recording, in the place of banks 1 to 3: { events: [{ tick, bytes }], notes, end (in steps) }, or null. */
export function recordingOf(m) {
  if (!(m[RECORDED] & 0x80)) return null;
  const events = []; let tick = 0, notes = 0;
  for (let i = 0; i < REC_END;) {
    if (m[i] === 0xf7) return { events, notes, end: tick };
    if (m[i] === 0xfe) { tick++; i++; continue; }
    const [note, vel] = [m[i] & 127, m[i + 1] & 127]; events.push({ tick, bytes: [vel ? 0x90 : 0x80, note, vel] }); if (vel) notes++; i += 2;
  }
  return null; // (no end: damaged)
}
export const recordingFile = (r) => writeSmf({ ppq: 24, tempo: Math.round(24 * STEP_MS * 1000), tracks: [{ name: `${NAME} recording`, events: r.events, end: r.end }] });
export function bankText(m, k) {
  if (k < 3 && m[RECORDED] & 0x80) return recordingOf(m) ? 'note recording' : 'note recording, damaged';
  const b = bankOf(m, k);
  return { empty: 'empty', sounds: `${b.T?.name}: ${b.count} programs`, message: `one SysEx message, ${b.msgs[0]?.length} bytes`, damaged: `${b.T ? `${b.T.name}: ` : ''}damaged` }[b.kind];
}
/** A memory with the given banks: [[bank 0-3, kind 0-5, 64 programs or the memory of a Poly-800 kind]]. */
export function makeMemory(list = []) {
  const m = new Uint8Array(SIZE); for (const [a, v] of SEAL) m[a] = v;
  for (const [k, t, data] of list) {
    const at = k * BANK, T = KINDS[t]; m[MARK + k] = 0x80 | t;
    if (T.dw) data.forEach((d, i) => m.set([...d, 0xf7], at + i * (T.dw.SIZE + 1)));
    else { m.set(data, at); m[at + data.length] = data.reduce((s, v) => s + v, 0) & 255; const end = 0x8000 + at + data.length + 1; m[ENDS + 2 * k] = end >> 8; m[ENDS + 1 + 2 * k] = end & 255; }
  }
  return m;
}

// ------------------------------------------------------------------ reading and sending: the buttons of the unit start both
const READ = `On the ${NAME}, set the model switches for another ${NAME}. Then press LOAD.`;
const chOf = (ctx) => (ctx?.channel ?? 0) & 15;
const WAIT = 120000;
const same = (a, b) => a.every((v, i) => v === b[i]);
/** Demo mode: as if the button was pressed. */
const pressed = (g) => { const tr = g.transport; if (tr?.sim?.dump && typeof tr._reply === 'function') tr.sim.dump().forEach((d) => tr._reply(d, 300)); };
async function listen(io, g) {
  const wait = io.waitFor(isOurs, WAIT); pressed(g);
  const raw = await wait;
  if (!raw) throw new Error(`Nothing arrived. ${READ}`);
  const m = memoryOf(raw);
  if (!m) throw new Error('The memory did not arrive whole. Press LOAD again after you select Get from device.');
  return m;
}
const transfer = async (g, opts) => (await import('../generic/dumpjob.js')).startTransfer(g, opts);
async function read(api) {
  const { g } = api;
  toast(READ, 'info', 9000);
  const m = await transfer(g, { title: 'Reading the memory', text: `${READ} The dump takes 12 seconds.`, direction: 'read', done: () => 'Memory read.', run: (io) => listen(io, g) });
  if (!m) throw Object.assign(new Error('Not read.'), { cancelled: true });
  return m;
}
const REPLACE = `This replaces all four banks of the ${NAME}. Read its memory first to keep them.`;
const READY = `Set the model switches for another ${NAME}, the protect switches off, and the MIDI channel to the one selected here. Press SAVE on the unit, then select Send.`;
async function send(api) {
  const { g } = api, m = Uint8Array.from(api.data), bad = upTo(BANKS).filter((k) => /damaged/.test(bankText(m, k)));
  if (!g.loadedKeys.has('memory')) { api.toast('First read a memory or import a file.', 'warn', 5000); return; }
  if (!(await api.confirm(`Send to the ${NAME}`, `${REPLACE} ${bad.length ? `Damaged here: bank ${bad.map((k) => k + 1).join(', ')}. ` : ''}${READY}`, 'Send', true))) return;
  const out = dump(m, chOf(g.ctx)), secs = Math.ceil(WIRE * 0.00032);
  let result = '';
  const ok = await transfer(g, {
    title: 'Sending the memory', text: `Do not touch the ${NAME}. Afterwards, press LOAD on it to compare.`, done: () => '', stopped: `Stopped. If the ${NAME} got only a part, send the memory again.`,
    run: async (io) => {
      io.send(out);
      if (!g.transport.sim) for (let s = 0; s < secs + 1; s++) { io.progress(s, secs + 1, 'Sending'); await io.wait(1000); }
      toast(`Sent. Now press LOAD on the ${NAME}: the editor compares its memory with this one.`, 'info', 12000);
      const back = await listen(io, g);
      result = same(m, back) ? 'same' : 'different';
      return true;
    },
  });
  if (!ok) return;
  if (result === 'same') api.toast('Sent and read back: the same.', 'good', 5000);
  else api.toast(`The ${NAME} read back different from what was sent. Send it again.`, 'warn', 12000);
  return result === 'same';
}

// ------------------------------------------------------------------ taking the banks out
const filled = (m) => (m[RECORDED] & 0x80 ? [3] : upTo(BANKS)).map((k) => [k, bankOf(m, k)]).filter(([, b]) => b.msgs.length);
const joined = (msgs) => { const o = new Uint8Array(msgs.reduce((n, x) => n + x.length, 0)); let at = 0; for (const x of msgs) { o.set(x, at); at += x.length; } return o; };
/** Each bank as patches of its own synthesizer: [{ bank, id, name, patches }]. */
export async function bankPatches(m) {
  const [{ getDevice, loadDef }, { patchFromObject, dataPatch }] = await Promise.all([import('../registry.js'), import('../patches.js')]), out = [];
  for (const [k, b] of filled(m)) {
    const file = `${NAME}, bank ${k + 1}`;
    if (!b.T) { out.push({ bank: k, id: null, name: 'SysEx message', patches: [dataPatch({ id: 'unknown', maker: '', model: 'Unknown device', type: 'oth' }, file, b.msgs, { source: { file } })] }); continue; }
    const entry = getDevice(b.T.id), def = await loadDef(b.T.id), obj = def.objects.find((o) => o.key === 'program');
    out.push({ bank: k, id: b.T.id, name: b.T.name, patches: def.libraryItems(b.msgs, {}).filter((x) => x.object === 'program').map((x) => patchFromObject(entry, def, obj, x.data, { name: x.label, source: { file, slot: x.label } })) });
  }
  return out;
}
const nothing = (api) => api.toast('No bank here holds sounds.', 'info', 4000);
async function toHead(api) {
  const list = await bankPatches(Uint8Array.from(api.data));
  if (!list.length) { nothing(api); return; }
  const lib = await api.g.host?.shell?.mainLibrary?.(); if (!lib) throw new Error('The Head Library could not be opened.');
  const { getDevice } = await import('../registry.js'); let n = 0;
  for (const x of list) {
    const entry = x.id && getDevice(x.id), sub = await lib.createSub(newSubName(`${NAME} bank ${x.bank + 1} (${x.name})`, { subs: lib.subs() }), entry ? { device: deviceRef(entry) } : {});
    await lib.addPatches(sub, x.patches, []); n += x.patches.length;
  }
  api.toast(`Head Library: ${n} patches added as ${list.length === 1 ? 'one sub-library' : `${list.length} sub-libraries`}.`, 'good', 6000);
}
async function toFiles(api) {
  const list = filled(api.data); if (!list.length) { nothing(api); return; }
  for (const [k, b] of list) downloadBlob(joined(b.msgs), `${NAME} bank ${k + 1}${b.T ? ` ${b.T.name.replace(/[()]/g, '')}` : ''}.syx`, 'application/octet-stream');
}
async function toMidi(api) {
  const r = recordingOf(api.data); if (!r) { api.toast('There is no note recording here.', 'info', 4000); return; }
  downloadBlob(recordingFile(r), `${NAME} recording.mid`, 'audio/midi');
}

const fact = (key, label, of, help) => ({ key, label, help, group: 'Memory', readOnly: true, offset: 0, size: 1, get: () => 0, set: () => {}, options: [[0, '']], dynamic: (d) => ({ options: [[0, of(d)]] }) });
const memory = {
  key: 'memory', page: 'Memory', icon: '▤', label: 'Memory', size: SIZE, init: () => makeMemory(), cols: 2, name: () => '', mainlib: false, notLive: true, autoLoad: false, fetchOnOpen: false, needs: 'sysex',
  params: [
    ...upTo(BANKS).map((k) => fact(`bank${k + 1}`, `Bank ${k + 1}`, (m) => bankText(m, k), 'The number is the one of its lamp, counted from 1.')),
    fact('recording', 'Note recording', (m) => { const r = recordingOf(m); return r ? `${r.notes} notes, ${Math.round((r.end * STEP_MS) / 1000)} seconds` : 'none'; }, 'It takes the place of banks 1 to 3.'),
  ],
  note: `The buttons of the ${NAME} start each transfer. To read, select Get from device, then press LOAD on the unit. To send, press SAVE on it first.`,
  fetch: read, receive: (raw) => (isOurs(raw) ? memoryOf(raw) : null),
  actions: [
    { label: `Send to the ${NAME}`, title: 'Send this memory, then compare it with what the unit has', needs: 'sysex', sends: true, run: send },
    { label: 'Banks to Head Library', title: 'The programs of each bank, as sounds of their own synthesizer', run: toHead },
    { label: 'Banks as .syx', title: 'One file for each bank, as its synthesizer takes it', run: toFiles },
    { label: 'Recording as MIDI file', title: 'The notes recorded on the unit', run: toMidi },
  ],
  toSyx: (d) => dump(d), fromSyx: (msgs) => { for (const b of msgs) { const m = memoryOf(b); if (m) return m; } return null; },
};

/** The unit's side: it takes a dump only after SAVE, on its own channel, and writes it as it arrives. */
export function simulate() {
  const vary = (P, i) => { const d = P.initProgram(), p = P.PARAMS.find((x) => x.key === 'cutoff'); if (p?.offset !== undefined) d[p.offset] = 20 + ((i * 7) % 40); return d; };
  const st = { memory: makeMemory([[0, 0, upTo(64).map((i) => vary(DW8, i))], [1, 4, POLY.initMemory(POLY.MODELS.ex)]]), waiting: true, channel: 0, error: false };
  return {
    state: st, dump: () => [dump(st.memory)],
    handle(b) {
      if (b[0] !== 0xf0 || !st.waiting) return null;
      if (!isOurs(b) || (b[2] & 15) !== st.channel) { st.error = true; return null; }
      for (let i = 0; i < Math.min(SIZE, (b.length - HEAD - 1) >> 1); i++) st.memory[i] = (b[HEAD + 2 * i] | (b[HEAD + 1 + 2 * i] << 4)) & 255;
      return null;
    },
  };
}

export default {
  simulate,
  coverage: `Reads the whole memory of the ${NAME}, keeps it as a file and sends it back. Shows its four banks and adds their sounds to the Head Library. The buttons of the unit start each transfer. Checked with its own program in an emulator, not on hardware.`,
  sysex: { manufacturer: [0x42], model: 0x0d }, deviceId: false, identity: false, keyboard: false, controllers: false, panic: false,
  deviceIds: ['korg-mex8000'], minGap: 2, gapAfter: (b) => (isOurs(b) ? 200 : 0),
  unitSetup: [
    { name: 'Model switches', where: 'DIP switches on the back', value: `the setting for another ${NAME}`, required: true, need: 'everything here.', more: 'For a synthesizer the unit sends and takes one bank only, in the messages of that synthesizer.' },
    { name: 'MIDI channel switches', where: 'DIP switches on the back', value: 'the channel selected here', required: true, need: 'sending a memory to it.', more: 'The unit always sends its own memory as channel 1.' },
    { name: 'Memory protect switches', where: 'DIP switches on the back', value: 'off, all four', required: true, need: 'sending a memory to it.', when: 'only to send', more: 'With one of them on, the unit refuses the memory.' },
  ],
  midiNotes: [
    'The unit answers nothing: LOAD sends its memory, SAVE makes it wait for one.',
    'After SAVE, any other SysEx message ends the wait, and the unit takes the selected bank for empty.',
    'A memory that breaks off is written as far as it came, and the unit shows no error.',
  ],
  recognise: isOurs, isOwn: isOurs, isRequest: () => false,
  describe: (b) => (isOurs(b) ? `${NAME} ${memoryOf(b) ? 'whole memory' : 'memory, damaged'}` : null),
  panelDump: { text: `set the model switches for another ${NAME}, then press LOAD`, quiet: 2000, expect: 1 },
  libraryItems: (msgs) => msgs.flatMap((raw, i) => { if (!isOurs(raw)) return []; const data = memoryOf(raw); return [data ? { key: `m${i}`, label: 'Whole memory', name: '', object: 'memory', data, msgs: [Uint8Array.from(raw)] } : { key: `x${i}`, label: 'Memory, damaged', name: '', object: null, msgs: [Uint8Array.from(raw)] }]; }),
  skipOnSend: (raw) => (isOurs(raw) && !memoryOf(raw) ? 'damaged memory' : null),
  rewriteOnSend: (raw, ctx) => { const m = memoryOf(raw); return m ? [dump(m, chOf(ctx))] : null; },
  sendQuestion: (msgs) => (msgs.some(isOurs) ? { title: `Send to the ${NAME}`, text: `${REPLACE} ${READY}`, ok: 'Send' } : null),
  objects: [memory],
};
export const _test = { memory, SIZE, KINDS };
