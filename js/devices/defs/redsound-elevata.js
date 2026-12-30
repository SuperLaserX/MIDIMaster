// Red Sound eleVAta (2001): virtual analog synthesizer module, 16 voices of two oscillators, two LFOs, two envelopes and a filter,
// eight parts, 128 programs and 80 multis of the user's beside the factory's. From its own OS 1.13 (H8/3002), run in an emulator
// (tools/redsound/elevata_emu.mjs); docs/devices/redsound-elevata.md.
//
// The unit answers no request: it sends from its UTILITY menu. It takes the sound and the multi of the moment at any time, and
// keeps them when SAVE is pressed. Its memory can only be written as a whole (redsound-elevata-memory.js).
import * as M from './redsound-elevata-memory.js';
import { SOUND_PARAMS, MULTI_PARAMS, GLOBAL_PARAMS, G, CHANNELS, OSC } from './redsound-elevata-data.js';
import { toCommon, fromCommon, native } from './redsound-elevata-translate.js';
import { firmwarePresets, withFirmware } from './firmware-presets.js';

const { stateOf, itemAt, KINDS, PROG, PARTS, FIRST } = M;
const NAME = 'eleVAta';
const DUMPS = { sound: 'VOICSYSE', multi: 'MULTSYSE', all: 'ALL SYSE' };
export const dumpSteps = (what) => `press the UTILITY MENU button, go to ${DUMPS[what]} with LAST and NEXT, then turn VALUE until it shows SENT`;
const upTo = (n) => Array.from({ length: n }, (_, i) => i);
const chOf = (ctx) => (ctx?.channel ?? 0) & 15;
const cc = (ctx, n, v) => [0xb0 | chOf(ctx), n, v];
const choose = (ctx, n, rom = 0) => [cc(ctx, 32, rom), [0xc0 | chOf(ctx), n]];
const clock = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

const fw = firmwarePresets({
  id: 'redsound-elevata', unit: NAME, what: 'factory programs', file: "the eleVAta's program EPROM (128 KB)",
  size: M.FACTORY, find: M.findFactory,
});
const factory = (i) => { const t = fw.tables(); return t ? t.slice(i * M.SOUND, (i + 1) * M.SOUND) : null; };

// ------------------------------------------------------------------ reading: the unit sends when its menu says so
const redraw = (g) => ['program', 'multi', 'global'].forEach((k) => g.emit?.('names', k));
/** The next dump of a kind from the unit: its messages, taken apart. */
function hear(api, what, first = 120000, quiet = 5000) {
  const tr = api.g?.transport, last = { sound: 3, multi: 1, all: 5 }[what], got = [], raws = [];
  if (!tr?.on) return Promise.reject(new Error('No MIDI input is open to receive it.'));
  api.toast?.(`On the ${NAME}: ${dumpSteps(what)}.`, 'info', 15000);
  return new Promise((resolve, reject) => {
    let off = null, timer = null;
    const end = (f, x) => { clearTimeout(timer); off?.(); f(x); };
    const arm = (ms, text) => { clearTimeout(timer); timer = setTimeout(() => end(reject, new Error(text)), ms); };
    arm(first, `Nothing arrived. On the ${NAME}: ${dumpSteps(what)}.`);
    off = tr.on('sysex', (raw) => {
      const m = M.parse(raw);
      if (!m) return;
      got.push(m); raws.push(Uint8Array.from(raw));
      if (m.type === last && (what !== 'sound' || m.n === M.SELECTED)) end(resolve, { got, raws }); else arm(quiet, 'The dump stopped before its end. Nothing was changed. Send it again.');
    });
    if (tr.sim?.panel && typeof tr._reply === 'function') tr.sim.panel(what).forEach((x, i) => tr._reply(x, 250 + i)); // demo mode: as if the menu was used
  });
}
function listen(api) {
  const s = stateOf(api.g);
  return (s.waiting ??= hear(api, 'all').then(({ raws }) => {
    const m = M.memoryOf(raws);
    if (!m) throw new Error('The memory arrived incomplete. Nothing was changed. Send it again.');
    M.take(s, m); api.g.setObjectData?.('global', itemAt(s, 'global', 0), { fromUnit: true }); redraw(api.g);
    return s;
  }).finally(() => { s.waiting = null; }));
}
const need = async (api) => { const s = stateOf(api.g); return s.copy ? s : listen(api); };

// ------------------------------------------------------------------ storing
const TIME = `It takes about two minutes, and the ${NAME} counts the numbers as it writes. Do not switch it off.`;
/** Read the memory, put in what waits, and write the whole of it back. True when it was sent. */
async function sendChanges(api) {
  const s = stateOf(api.g), list = M.waitingOf(s);
  if (!list.length) { api.toast('Nothing waits to be sent.', 'info', 4000); return false; }
  const names = `${list.slice(0, 6).map((x) => x.name).join(', ')}${list.length > 6 ? ` and ${list.length - 6} more` : ''}`;
  if (!(await api.confirm('Send changes', `Puts ${names} into the ${NAME}. It only takes its memory as a whole: first it sends all of it (${dumpSteps('all')}), then all of it goes back with the changes. ${TIME}`, 'Continue'))) return false;
  const kept = Object.fromEntries(Object.entries(s.edits).map(([k, m]) => [k, new Map(m)]));
  await listen(api);
  for (const [k, m] of Object.entries(kept)) for (const [i, d] of m) s.edits[k].set(i, d);
  api.send(M.setMessages(M.flush(s)));
  redraw(api.g); api.toast(`Sent: ${names}. Wait until the ${NAME} stops counting.`, 'good', 8000);
  return true;
}
/** Slots of one kind. `at(bank, i)`: its place, or null for a place of the factory's. */
const memorySlots = (kind, at, word) => ({
  names: (b, ctx) => {
    const s = stateOf(ctx);
    if (!s.copy && !s.edits[kind].size) return null;
    return upTo(64).map((i) => at(b, i)).filter((k) => k !== null && k < KINDS[kind].count).map((k) => `${M.known(s, kind, k) ? word(itemAt(s, kind, k)) : ''}${s.edits[kind].has(k) ? ' (not sent)' : ''}`);
  },
  namesOnOpen: false, needs: 'reply', storeNeeds: 'sysex',
  scanBank: async (api, b, onName) => { const s = await listen(api); upTo(64).map((i) => [i, at(b, i)]).filter(([, k]) => k !== null && k < KINDS[kind].count).forEach(([i, k]) => onName(i, word(itemAt(s, kind, k)))); },
  scanNote: () => `After this, on the ${NAME}: ${dumpSteps('all')}. It takes 20 seconds.`,
  fetch: async (api, b, i) => { const k = at(b, i); return Uint8Array.from(itemAt(M.known(stateOf(api.g), kind, k) ? stateOf(api.g) : await need(api), kind, k)); },
  store: (b, i, ctx, d) => { M.put(stateOf(ctx), kind, at(b, i), KINDS[kind].tidy(d)); return null; },
  storeQuestion: (b, i, ctx) => {
    const s = stateOf(ctx), k = at(b, i);
    return `${KINDS[kind].name(k)}${s.copy ? ` (as read at ${clock(s.at)}: ${word(itemAt(s, kind, k))})` : ''}: the editor keeps this until you press Send changes. To keep only this one, press Keep on the unit instead.`;
  },
});
const readMemory = { label: 'Read memory', title: `All programs, multis and global settings, as the ${NAME} sends them (${dumpSteps('all')})`, needs: 'reply', run: async (api) => { await listen(api); api.toast('The memory was read.', 'good', 3000); api.refresh?.(); } };
const sendWaiting = { label: 'Send changes', title: 'Write what is marked "not sent" into the memory', needs: 'sysex', sends: false, available: (g) => M.waitingOf(stateOf(g)).length > 0, run: sendChanges };

// ------------------------------------------------------------------ programs
const labelOf = (key, d) => { const p = SOUND_PARAMS.find((x) => x.key === key); return p.options.find(([v]) => v === ((d[p.offset] >> p.shift) & ((1 << p.bits) - 1)))?.[1] ?? ''; };
const shape = (d, n) => { const s = labelOf(`src${n}`, d); return s !== OSC[0][1] ? s.replace(/ \(.*/, '') : d[0x19 + n] < 43 ? 'Saw' : d[0x19 + n] < 85 ? 'Saw/square' : 'Square'; };
export const soundWord = (d) => `${[d[0x22] < 127 && shape(d, 1), d[0x22] > 0 && shape(d, 2)].filter(Boolean).join(' + ')}, ${d[0x2d] >> 6 ? `${labelOf('type', d).toLowerCase()} ${d[0x27]}` : 'no filter'}`;
/** The controllers its knobs send, by the byte they move. Bit 7 of a byte is a setting of its own and stays. */
const CCS = { 7: M.LEVEL, 10: M.PAN, 28: 0x2f, 29: 0x30, 30: 0x22, 31: 0x24, 33: 0x23, 34: 0x25, 35: 0x27, 36: 0x28, 37: 0x29, 38: 0x2a, 39: 0x2b, 51: 0, 52: 2, 55: 1, 56: 3 };
for (const i of [0, 1, 2, 3]) { CCS[43 + i] = 6 + 2 * i; CCS[47 + i] = 7 + 2 * i; }
[0x10, 0x1f, 0x12, 0x15, 0x17, 0x1a, 0x1c].forEach((at, i) => { const n = [65, 70, 72, 74, 76, 78, 80][i]; CCS[n] = at; CCS[n + 1] = at + 1; });
function hearSound(raw, d, ctx) {
  const m = M.parse(raw), o = Uint8Array.from(d);
  if (m) { if (m.type !== 3 || m.n !== M.SELECTED) return null; o.set(m.data); return o; }
  if (raw[0] !== (0xb0 | chOf(ctx))) return null;
  const n = raw[1], v = raw[2];
  if (n === 53 || n === 57) { if (v > 6) return null; const at = n === 53 ? 4 : 5; o[at] = (o[at] & 0xf8) | v; return o; }
  if (n === 54 || n === 58) { if (v > 15) return null; const at = n === 54 ? 4 : 5; o[at] = (o[at] & 15) | v << 4; return o; }
  if (!(n in CCS)) return null;
  o[CCS[n]] = (o[CCS[n]] & 0x80) | v;
  return o;
}
const wholeSound = (d, ctx) => [M.soundMessage(d), cc(ctx, 7, d[M.LEVEL] & 127), cc(ctx, 10, d[M.PAN] & 127)];
const places = (kind) => upTo(KINDS[kind].count).map((i) => ({ value: String(i), label: KINDS[kind].name(i) }));
const PRESS = `Then press SAVE on the ${NAME} once. What the place holds now is replaced.`;
const keepProgram = {
  label: 'Keep on the unit', title: `Put this sound on a program's place, then press SAVE on the ${NAME}`, needs: 'sysex', sends: true,
  run: async (api) => {
    const v = await api.form('Keep on the unit', [{ key: 'n', label: 'Program', type: 'select', options: places('progs'), value: '0' }], 'Send', PRESS);
    if (!v) return false;
    const i = Number(v.n), d = Uint8Array.from(api.data);
    api.send([...choose(api.ctx, i), ...wholeSound(d, api.ctx)]);
    const s = stateOf(api.g), at = i * M.SOUND;
    s.edits.progs.delete(i);
    if (s.copy) { s.copy.progs.set(d.slice(0, PROG), at); s.copy.progs.set(d.slice(M.LEVEL, M.PAN + 1), at + M.LEVEL); }
    redraw(api.g);
    api.toast(`Now press SAVE on the ${NAME} once: ${KINDS.progs.name(i)} then holds this sound.`, 'info', 15000);
    return true;
  },
};
const progAt = (b, i) => (b < 2 ? b * 64 + i : null);
const progSlots = memorySlots('progs', progAt, soundWord);
const program = {
  key: 'program', page: 'Program', icon: '◆', label: 'Program', size: M.SOUND, init: M.initSound, autoLoad: false, params: SOUND_PARAMS, cols: 3, name: () => '',
  layout: [G.osc, G.o1, G.o2, G.mix, G.filter, G.l1, G.l2, G.e1, G.e2, G.porta, G.amp, G.keys, G.matrix, G.panel].map((group) => ({ group })),
  groupInfo: {
    [G.e1]: { note: 'Always the volume; also what is set to envelope 1.', envelope: { keys: { attack: 'a1', decay: 'd1', sustain: 's1', release: 'r1' } } },
    [G.e2]: { envelope: { keys: { attack: 'a2', decay: 'd2', sustain: 's2', release: 'r2' } } },
    [G.keys]: { note: `Output, polyphony, transpose and note range can only be set on the ${NAME} itself, or for a part on the Multi page.` },
    [G.panel]: { note: 'What the knobs and the AUDITION button do while this sound is selected.' },
  },
  note: `Changes are heard at once, in Multi mode on the part selected on the ${NAME}. Its knobs move this page too. Level and Pan are for Program mode; the Multi page has them for the parts.`,
  sendParam: (p, _v, d, ctx) => (p.offset === M.LEVEL ? cc(ctx, 7, d[M.LEVEL] & 127) : p.offset === M.PAN ? cc(ctx, 10, d[M.PAN] & 127) : M.soundMessage(d)),
  sendAll: { label: 'Send', title: `Send the whole sound: heard, not kept`, build: wholeSound, memory: false },
  receive: hearSound,
  actions: [
    { label: 'Read sound', title: `The sound the ${NAME} plays now (${dumpSteps('sound')})`, needs: 'reply', run: async (api) => { const { got } = await hear(api, 'sound'), d = Uint8Array.from(api.data); d.set(got.at(-1).data); api.setData(d); api.toast('The sound was read.', 'good', 3000); } },
    keepProgram, readMemory, sendWaiting,
  ],
  toSyx: (d) => M.soundMessage(d),
  fromSyx: (msgs) => { const m = msgs.map(M.parse).find((x) => x?.type === 3 || x?.type === 4); if (!m) return null; const d = M.initSound(); d.set(m.data); return d; },
  generator: { normalise: false, fix: (d) => M.tidySound(d) },
  slots: {
    ...progSlots, label: 'Programs',
    banks: [[0, 'User 1-64'], [1, 'User 65-128'], [2, 'Factory 1-64'], [3, 'Factory 65-128']], count: 64,
    slotLabel: (b, i) => (b < 2 ? KINDS.progs.name(progAt(b, i)) : `PROG ${(b - 2) * 64 + i + 1}`), name: soundWord,
    names: (b, ctx) => (b < 2 ? progSlots.names(b, ctx) : fw.tables() ? upTo(64).map((i) => soundWord(factory((b - 2) * 64 + i))) : null),
    readable: (b) => b < 2 || !!fw.tables(), writable: (b) => b < 2,
    fetch: async (api, b, i) => {
      if (b < 2) return progSlots.fetch(api, b, i);
      const d = factory((b - 2) * 64 + i);
      if (!d) throw new Error(`The ${NAME} does not send its factory programs. Load them from a copy of its firmware first (Load from firmware).`);
      return d;
    },
    recall: (b, i, ctx) => choose(ctx, (b & 1) * 64 + i, b >> 1),
    note: (b) => (b < 2 ? `Play works in Program mode. Edit waits until the ${NAME} has sent its memory once.` : `Play works in Program mode. The ${NAME} does not send these; Load from firmware reads them from a file.`),
  },
  toCommon, fromCommon,
};

// ------------------------------------------------------------------ multis
const progName = (v) => (v < 128 ? `${v + 1}*` : String(v - 127));
export const multiWord = (d) => upTo(PARTS).filter((p) => d[p * 8 + 1]).map((p) => progName(d[0x40 + p])).join(', ') || 'no voices';
const multiAt = (b, i) => (b === 1 ? 64 + i : b === 0 ? i : null);
const multiSlots = memorySlots('multis', multiAt, multiWord);
const multi = {
  key: 'multi', page: 'Multi', icon: '▤', label: 'Multi', size: M.MULTI, init: M.initMulti, autoLoad: false, params: MULTI_PARAMS, cols: 2, name: () => '',
  sections: [...upTo(PARTS).map((n) => ({ key: `p${n + 1}`, label: `Part ${n + 1}` })), { key: 'common', label: 'Arpeggiator and Effect' }],
  note: `Put the ${NAME} in Multi mode (MODE button). Changes are heard at once; another program loads after a short silence.`,
  sendParam: (p, _v, d, ctx) => (p.offset >= 0x40 && p.offset < 0x48 ? M.loadMulti(d, chOf(ctx), [p.offset - 0x40]) : M.multiMessage(d)),
  sendAll: { label: 'Send', title: 'Send the multi and load its eight programs: heard, not kept', build: (d, ctx) => M.loadMulti(d, chOf(ctx)), memory: false },
  receive: (raw) => { const m = M.parse(raw); return m?.type === 1 ? m.data : null; },
  actions: [
    { label: 'Read multi', title: `The multi the ${NAME} plays now (${dumpSteps('multi')})`, needs: 'reply', run: async (api) => { const { got } = await hear(api, 'multi'); api.setData(got.at(-1).data); api.toast('The multi was read.', 'good', 3000); } },
    {
      label: 'Keep on the unit', title: `Put this multi on a place, then press SAVE on the ${NAME}`, needs: 'sysex', sends: true,
      run: async (api) => {
        const v = await api.form('Keep on the unit', [{ key: 'n', label: 'Multi', type: 'select', options: places('multis'), value: '0' }], 'Send', PRESS);
        if (!v) return false;
        const i = Number(v.n), d = Uint8Array.from(api.data), s = stateOf(api.g);
        api.send([...choose(api.ctx, FIRST + i).slice(1), ...M.loadMulti(d, chOf(api.ctx))]);
        s.copy?.multis.set(d, i * M.MULTI); s.edits.multis.delete(i); redraw(api.g);
        api.toast(`Now press SAVE on the ${NAME} once, in Multi mode: ${KINDS.multis.name(i)} then holds this multi.`, 'info', 15000);
        return true;
      },
    },
    readMemory, sendWaiting,
  ],
  toSyx: (d) => M.multiMessage(d),
  fromSyx: (msgs) => msgs.map(M.parse).find((x) => x?.type === 1 || x?.type === 2)?.data ?? null,
  generator: false,
  multi: {
    page: 'MIDI channels', label: 'Parts', count: PARTS, section: (n) => `p${n + 1}`, partLabel: (n) => `Part ${n + 1}`, channels: CHANNELS,
    columns: [{ label: 'Program', params: ['Program'], role: 'patch' }, { label: 'Channel', params: ['MIDI Channel'], role: 'channel' }, { label: 'Voices', params: ['Polyphony'] }, { label: 'Level', params: ['Level'] }, { label: 'Range', params: ['Lowest Note', 'Highest Note'] }],
    on: (n, d) => d[n * 8 + 1] > 0,
    note: 'A part with no voices is off. Program changes on the MIDI channel of the unit itself choose another multi.',
  },
  slots: {
    ...multiSlots, label: 'Multis', banks: [[0, 'User 11-74'], [1, 'User 75-90'], [2, 'Factory 1-10']], count: (b) => [64, 16, 10][b],
    slotLabel: (b, i) => (b === 2 ? `MULT ${i + 1}` : KINDS.multis.name(multiAt(b, i))), name: multiWord,
    readable: (b) => b < 2, writable: (b) => b < 2,
    fetch: async (api, b, i) => { if (b === 2) throw new Error(`The ${NAME} does not send its factory multis. Play one and press Read multi.`); return multiSlots.fetch(api, b, i); },
    recall: (b, i, ctx) => choose(ctx, b === 2 ? i : FIRST + multiAt(b, i)).slice(1),
    note: (b) => (b < 2 ? `Play works in Multi mode. Edit waits until the ${NAME} has sent its memory once.` : 'Play works in Multi mode. Read multi then brings it here.'),
  },
  ...native('multi', M.MULTI, M.initMulti),
};

// ------------------------------------------------------------------ global settings
const global = {
  key: 'global', page: 'Global', icon: '⚙', label: 'Global', size: M.GLOBAL, init: M.initGlobal, autoLoad: false, params: GLOBAL_PARAMS, cols: 2, name: () => '', notLive: true, generator: false, mainlib: false,
  groupInfo: { Arpeggiator: { note: 'For Program mode. A multi has its own.' }, Effect: { note: 'For Program mode. A multi has its own.' } },
  note: `The ${NAME} only takes these together with its whole memory. Read the memory first; Send with the memory then writes all of it back with your changes.`,
  actions: [
    readMemory,
    { label: 'Send with the memory', title: 'Write these settings, and the whole memory with them', needs: 'sysex', sends: true, run: async (api) => { M.put(stateOf(api.g), 'global', 0, M.tidyGlobal(api.data)); const ok = await sendChanges(api); if (!ok) stateOf(api.g).edits.global.clear(); return ok; } },
  ],
};

// ------------------------------------------------------------------ the unit's side of the messages, as the OS takes them
export function simulate() {
  const vary = (i) => { const d = M.initSound(); d[0x1a] = (i * 37) & 127; d[0x1b] = (i * 11) & 127; d[0x21] = (i % 7 === 3 ? 2 : 0) << 5 | (i % 4 === 1 ? 2 : 0); d[0x22] = (i * 23) & 127; d[0x27] = 40 + ((i * 13) % 80); d[0x2a] = (i * 9) % 70; d[0x06] = (i % 5) * 18; d[0x0c] = (i * 3) % 60; return d; };
  const mult = (i) => { const d = M.initMulti(); for (const p of upTo(PARTS)) d[0x40 + p] = (i * 5 + p) & 127; return d; };
  const mem = M.emptyMemory();
  upTo(M.PROGS).forEach((i) => mem.progs.set(vary(i), i * M.SOUND)); upTo(M.MULTIS).forEach((i) => mem.multis.set(mult(i), i * M.MULTI)); mem.global.set(M.initGlobal());
  const work = { progs: mem.progs.slice(), multis: mem.multis.slice(), global: mem.global.slice() };
  const st = { mem, work, sound: vary(0), multi: mult(0), rom: 0, ch: 0 };
  return {
    state: st,
    panel: (what) => (what === 'sound' ? [M.soundMessage(st.sound)] : what === 'multi' ? [M.multiMessage(st.multi)] : M.setMessages(st.mem)),
    handle(b) {
      const m = M.parse(b);
      if (m?.type === 3) { if (m.n === M.SELECTED) st.sound.set(m.data); } else if (m?.type === 1) st.multi.set(m.data);
      else if (m?.type === 2) st.work.multis.set(m.data, (m.n - FIRST) * M.MULTI); else if (m?.type === 4) st.work.progs.set(m.data, m.n * M.SOUND);
      else if (m?.type === 5) st.mem = { progs: st.work.progs.slice(), multis: st.work.multis.slice(), global: m.data.slice() };
      else if (b[0] === (0xb0 | st.ch)) { if (b[1] === 32) st.rom = b[2] & 1; else st.sound = hearSound(b, st.sound, { channel: st.ch }) ?? st.sound; }
      else if (b[0] === (0xc0 | st.ch) && !st.rom) st.sound = st.mem.progs.slice(b[1] * M.SOUND, (b[1] + 1) * M.SOUND);
      return null;
    },
  };
}

// ------------------------------------------------------------------ files, the Branch Library, monitor text
const describe = (raw) => {
  if (!M.isOwn(raw)) return null;
  const m = M.parse(raw);
  if (!m) return `${NAME} message, incomplete`;
  return `${NAME} ${[null, 'multi of the moment', KINDS.multis.name(m.n - FIRST), m.n === M.SELECTED ? 'sound of the moment' : `sound of part ${m.n + 1}`, KINDS.progs.name(m.n), 'global settings (starts the writing of the memory)'][m.type]}`;
};
const libraryItems = (msgs) => msgs.flatMap((raw, i) => {
  const m = M.parse(raw);
  if (!m) return [];
  if (m.type === 3 || m.type === 4) { const d = M.initSound(); d.set(m.data); return [{ key: String(i), label: m.type === 4 ? KINDS.progs.name(m.n) : m.n === M.SELECTED ? 'Sound' : `Part ${m.n + 1}`, name: '', object: 'program', data: d, msgs: [M.soundMessage(d)] }]; }
  if (m.type === 5) return [];
  return [{ key: String(i), label: m.type === 2 ? KINDS.multis.name(m.n - FIRST) : 'Multi', name: '', object: 'multi', data: m.data, msgs: [M.multiMessage(m.data)] }];
});
/** What may go of a list: stored places only as the complete set (see redsound-elevata-memory.js), a multi with its programs. */
function tidySend(msgs, ctx) {
  const all = msgs.map((raw) => [raw, M.parse(raw)]), stored = (m) => m && [2, 4, 5].includes(m.type), set = M.memoryOf(msgs);
  const now = all.filter(([, m]) => !stored(m)), parts = now.some(([, m]) => m?.type === 3 && m.n < PARTS);
  const out = now.flatMap(([raw, m]) => (m?.type === 1 && !parts ? M.loadMulti(m.data, chOf(ctx)) : [raw]));
  return set ? [...out, ...M.setMessages(set)] : out;
}
const skipOnSend = (raw) => (M.isOwn(raw) && !M.parse(raw) ? 'incomplete' : null);
/** Asked before the whole memory goes from outside the pages; the editor's copy is read again afterwards. */
function sendQuestion(msgs, ctx) {
  if (!M.memoryOf(msgs)) return null;
  stateOf(ctx).copy = null;
  return `This replaces all 128 programs, all 80 multis and the global settings of the ${NAME}. ${TIME}`;
}

const def = {
  simulate,
  coverage: `Edits every setting of a program and of the eight parts of a multi, heard at once. Its knobs move the page. The ${NAME} sends its memory from its UTILITY menu: the editor says what to press. One sound is kept with SAVE on the unit, more with Send changes. Checked with its own OS 1.13 in an emulator, not on hardware.`,
  sysex: { manufacturer: [0x00, 0x20, 0x3b] },
  deviceId: false, identity: false, // its messages carry no number, and it answers nothing
  unitSetup: [
    { name: 'MIDI channel (MLCH)', value: 'the channel selected here', where: 'UTILITY MENU button, NEXT to MLCH, turn VALUE', required: true, need: 'choosing programs and multis, Level, Pan and following its knobs.' },
    { name: 'Mode', value: 'Program or Multi mode, as the page open here', where: 'MODE button', required: true, need: 'hearing the page you edit.', more: 'The indicator of MODE is on in Multi mode.' },
    { name: 'SysEx dump', value: 'when the editor asks', where: 'UTILITY MENU button, VOICSYSE, MULTSYSE or ALL SYSE, turn VALUE', need: 'reading a sound, a multi or the memory.', more: 'It shows SENT when the dump is done.' },
  ],
  recognise: (raw) => !!M.parse(raw),
  isOwn: M.isOwn, isRequest: () => false,
  // ms after a message has arrived: a multi is loaded, a program, a place of the memory taken
  gapAfter: (b, ctx) => ((b[0] & 0xf0) === 0xc0 ? ((b[0] & 15) === chOf(ctx) ? 400 : 60) : M.isOwn(b) ? 10 : 0),
  panelDump: { text: dumpSteps('all'), quiet: 30000, expect: M.SET },
  describe, libraryItems, tidySend, skipOnSend, sendQuestion,
  objects: [program, multi, global],
  midiNotes: [
    'Notes, pitch bend, channel pressure; controllers 1 modulation, 2 breath, 26 and 27 joystick, 23 and 24 external joystick, 64 sustain pedal.',
    'Every knob sends and takes a controller: 7 level, 10 pan, 30-39 mixer and filter, 43-50 envelopes, 51-58 LFOs, 65-81 oscillators.',
    'Controller 32 chooses the bank (0 user, 1 factory); the program change that follows chooses the program. In Multi mode a program change 1-90 on the unit\'s own channel chooses a multi.',
    'A complete send fills the factory places too until the unit is switched off.',
  ],
};
withFirmware(def, fw, ['program']);
def._test = { stateOf, fw, listen, sendChanges, hear, program, multi, global, tidySend, hearSound, CCS };
export default def;
