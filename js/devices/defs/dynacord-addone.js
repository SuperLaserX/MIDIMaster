// Dynacord ADD-one (1986): a rack of eight drum voices, programs 000-127 of eight channels each. Read from its own software
// version 2.22 (6809), run in an emulator (tools/dynacord/addone_board.mjs); no unit was connected. Bytes and messages are in
// dynacord-addone-data.js; docs/devices/dynacord-addone.md.
//
// - It sends any program, its global settings and its chain when asked, and stores each at once when sent (unless its MEMORY
//   PROTECT switch is on). There is no message for one setting and none for the program being played.
// - A program sent is heard once it is chosen. So an edit is heard by writing program 127 and choosing it; what was there is
//   read first and goes back when Hear edits is stopped (not after each change: choosing takes 0.1 s, but 0.16 s more for
//   every sound the unit does not have, and a program arriving meanwhile would be lost).
// - Sounds in its RAM board travel by the MIDI Sample Dump Standard: dynacord-addone-samples.js.
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import * as M from './dynacord-addone-data.js';
import { samplesPage, simulateSounds } from './dynacord-addone-samples.js';

const { CMD, three, upTo } = M;
const SCRATCH = 127, NAME = 'Add One';
const pc = (ctx, n) => [0xc0 | ((ctx?.channel ?? 0) & 15), n];
const states = new WeakMap();
/** back: what program 127 held before edits were heard through it (null: it holds its own). */
const stateOf = (x) => { const key = x?.loadedKeys ?? x?.loaded ?? x; if (!states.has(key)) states.set(key, { back: null }); return states.get(key); };
const keep = (g, s) => g.host?.device?.update?.({ addOneBack: s.back ? toBase64(s.back) : null });
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const read = (api, n) => api.request(M.askMsg(CMD.askProgram, n), (m) => M.programOf(m)?.n === n, (m) => M.programOf(m).data);
const play = (d, ctx) => [M.programMsg(SCRATCH, d), pc(ctx, SCRATCH)];
const live = (d, ctx) => (stateOf(ctx).back ? play(d, ctx) : null);

async function hearOn(api) {
  const s = stateOf(api.g);
  if (!(await api.confirm('Hear edits', `The ${NAME} has no edit buffer over MIDI. Each change is written to program ${SCRATCH} and played from there, about half a second later. What it holds now is read first and goes back with Stop hearing edits.`, 'Start'))) return;
  s.back = await read(api, SCRATCH);
  keep(api.g, s);
  api.send(play(api.g.objectData?.program ?? api.data ?? M.initProgram(), api.g.ctx));
  api.refresh?.();
}
async function hearOff(api) {
  const s = stateOf(api.g), d = s.back;
  for (let i = 0; !same(await read(api, SCRATCH).catch((err) => { if (err?.cancelled) throw err; return []; }), d); i++) { // (asked first: it answers when the last change is worked off)
    if (i === 3) throw new Error(`Program ${SCRATCH} did not go back. Is MEMORY PROTECT on? Try again.`);
    api.send([M.programMsg(SCRATCH, d)]);
  }
  s.back = null; keep(api.g, s);
  api.refresh?.();
}
async function copyChannel(api) {
  const options = upTo(M.CHANNELS).map((c) => ({ value: c, label: `${c + 1}: ${M.soundText(api.data, c)}` })), yes = [{ value: 1, label: 'Yes' }, { value: 0, label: 'No' }];
  const f = await api.form('Copy channel', [{ key: 'from', label: 'From', type: 'select', value: 0, options }, { key: 'to', label: 'To', type: 'select', value: 1, options }, { key: 'sound', label: 'Sound and trigger input too', type: 'select', value: 0, options: yes }, { key: 'midi', label: 'MIDI settings too', type: 'select', value: 0, options: yes }], 'Copy', 'This replaces the second channel, in the editor only.');
  if (!f || Number(f.from) === Number(f.to)) return;
  const d = M.copyChannel(api.data, Number(f.from), Number(f.to), { sound: !!Number(f.sound), midi: !!Number(f.midi) }), out = live(d, api.g.ctx);
  api.setData(d);
  if (out) api.send(out, 'program:copy');
}

const program = {
  key: 'program', page: 'Program', icon: '◆', label: 'Program', size: M.PROGRAM, init: M.initProgram, autoLoad: false, name: () => '', category: () => 'drums', patchKinds: ['rhythm'],
  params: M.PARAMS, cols: 3, sections: M.SECTIONS, layout: M.LAYOUT, groupInfo: Object.fromEntries(upTo(M.CHANNELS).map((c) => [`${c + 1} ${M.G.env}`, { envelope: { keys: { attack: `c${c + 1}.eAttack`, hold: `c${c + 1}.eHold`, decay: `c${c + 1}.eDecay` } } }])),
  nameField: upTo(M.CHANNELS).map((c) => ({
    label: 'Sound name', card: `${c + 1} Sound name`, section: `ch${c + 1}`, part: c, length: 3, help: 'Three characters, as the unit shows the sound, mostly capitals (BDR, SNA)',
    get: (d) => M.soundName(d, c), set: (d, t) => M.setSoundName(d, c, t), send: (d, ctx) => live(d, ctx),
  })),
  note: `The ${NAME} takes no single settings over MIDI: Hear edits plays every change through program ${SCRATCH}. Store keeps it.`,
  warning: (ctx) => (ctx && stateOf(ctx).back ? null : 'Changes stay in the editor until Hear edits, Send or Store.'),
  sendParam: (_p, _v, d, ctx) => live(d, ctx),
  sendAll: { label: 'Send', title: `Write program ${SCRATCH} and select it`, build: play, question: (_d, ctx) => (stateOf(ctx).back ? null : `This overwrites program ${SCRATCH} of the ${NAME}. With Hear edits on, it is put back at the end. Go on?`) },
  actions: [
    { label: 'Hear edits', title: `Play every change, through program ${SCRATCH}`, needs: 'reply', available: (g) => !stateOf(g).back, run: hearOn },
    { label: 'Stop hearing edits', title: `Put back what program ${SCRATCH} held; changes stay in the editor`, needs: 'reply', available: (g) => !!stateOf(g).back, run: hearOff },
    { label: 'Init', title: 'Every channel as the unit resets it', run: (api) => { const d = M.initProgram(), out = live(d, api.g.ctx); api.setData(d); if (out) api.send(out); } },
    { label: 'Copy channel…', title: 'One channel onto another', run: copyChannel },
  ],
  toSyx: (d) => M.programMsg(SCRATCH, d),
  fromSyx: (msgs) => { for (const m of msgs) { const x = M.programOf(m); if (x) return x.data; } return null; },
  generator: { send: 'all' }, toCommon: M.toCommon, fromCommon: M.fromCommon,
  slots: {
    label: 'Programs', banks: [[0, 'Programs 000-127']], count: M.PROGRAMS, slotLabel: (_b, i) => three(i), name: M.programWord, namesOnOpen: false, needs: 'reply', storeNeeds: 'sysex',
    fetch: (api, _b, i) => (i === SCRATCH && stateOf(api.g).back ? Uint8Array.from(stateOf(api.g).back) : read(api, i)),
    store: (_b, i, ctx, d) => { const s = stateOf(ctx); if (i === SCRATCH && s.back) s.back = Uint8Array.from(d); return M.programMsg(i, d); },
    stored: async (api, _b, i, d) => same(await read(api, i), d),
    storeQuestion: (_b, i) => `Store into program ${three(i)}? This replaces what is there.`,
    recall: (_b, i, ctx) => pc(ctx, i),
    note: 'Programs have numbers only; the words are the sounds of the eight channels.',
  },
  multi: {
    page: 'MIDI channels', label: 'Channels', count: M.CHANNELS, section: (i) => `ch${i + 1}`, partLabel: (i) => `Channel ${i + 1}`, channels: upTo(16).map((n) => [n + 1, String(n + 1)]),
    columns: [{ label: 'Sound', role: 'name' }, ...[['No.', 'Sound number'], ['Input', 'Trigger input']].map(([label, p]) => ({ label, params: [p] })), { label: 'MIDI channel', params: ['MIDI channel'], role: 'channel' }, ...['Low key', 'High key', 'Pitch from keys', 'Volume', 'Panning'].map((p) => ({ label: p, params: [p] }))],
    note: 'Channels on one MIDI channel and key sound together.',
  },
};
/** Global settings and the chain: one message each, stored at once. */
const single = (key, ask, of, build, more) => ({
  key, mainlib: false, generator: false, autoLoad: true, request: () => M.askMsg(ask), match: (m) => !!of(m), decode: of,
  warning: (ctx) => (ctx?.loaded?.has?.(key) ? null : 'Get from device first: changes are sent only then.'), note: 'The unit keeps each change at once.',
  sendParam: (_p, _v, d, ctx) => (ctx?.loaded?.has?.(key) ? build(d) : null), toSyx: (d) => build(d), fromSyx: (msgs) => { for (const m of msgs) { const d = of(m); if (d) return d; } return null; },
  sendAll: { label: 'Send', title: 'Send all of it; the unit keeps it at once', build: (d) => build(d), question: () => `This replaces the ${key === 'chain' ? 'chain' : 'global settings'} of the ${NAME}. Go on?` }, ...more,
});
const global = single('global', CMD.askGlobal, M.globalOf, M.globalMsg, {
  page: 'Global', icon: '⚙', label: 'Global', size: M.GLOBAL, init: M.initGlobal, params: M.GLOBAL_PARAMS, cols: 3, sections: [{ key: 'audio', label: 'Audio trigger' }, { key: 'tables', label: 'Dynamics tables' }], layout: M.GLOBAL_LAYOUT, groupInfo: M.TABLE_INFO,
});
const chain = single('chain', CMD.askChain, M.chainOf, M.chainMsg, {
  page: 'Chain', icon: '⇄', label: 'Chain', size: M.STEPS, init: M.initChain, params: M.CHAIN_PARAMS, cols: 4, sections: M.CHAIN_SECTIONS, layout: [...new Set(M.CHAIN_PARAMS.map((p) => p.group))].map((group) => ({ group })), namesFrom: ['program'],
  actions: [{ label: 'In order', title: 'Step 1 plays program 000, and so on', run: (api) => api.setData(M.initChain()) }],
});

// ------------------------------------------------------------------ the unit's side of the messages, for demo mode
function simulate() {
  const vary = (n) => {
    const d = M.initProgram();
    for (let c = 0; c < M.CHANNELS; c++) {
      M.write(d, c, 'number', 1 + ((n + c * 3) % 9)); M.write(d, c, 'pitch', ((n * 7 + c * 5) % 25) - 12); M.write(d, c, 'pan', c < 2 ? 0 : ((n + c * 3) % 13) - 6); M.write(d, c, 'volume', c < 2 ? 50 : 40);
      M.write(d, c, 'low', [36, 38, 45, 48, 49, 56, 57, 60][c]); M.write(d, c, 'high', [36, 38, 45, 48, 49, 56, 57, 60][c]); M.write(d, c, 'filter', -((n * c) % 30));
    }
    return d;
  };
  const st = { programs: upTo(M.PROGRAMS).map(vary), global: M.initGlobal(), chain: M.initChain(), at: 0, protect: false };
  st.playing = st.programs[0].slice();
  const sounds = simulateSounds();
  return {
    state: st, sounds: sounds.list,
    handle(raw) {
      const b = Array.from(raw);
      if ((b[0] & 0xf0) === 0xc0) { st.at = b[1]; st.playing = st.programs[st.at].slice(); return null; }
      if (b[1] === 0x7e) return sounds.handle(b);
      if (!M.isAddOne(b)) return null;
      const p = M.programOf(b), g = M.globalOf(b), c = M.chainOf(b), out = (...l) => l.map((m) => Uint8Array.from(m));
      if (p || g || c) { if (st.protect) return null; if (p) st.programs[p.n] = p.data; if (g) st.global = g; if (c) st.chain = c; return null; }
      switch (b[3]) {
        case CMD.askProgram: return b[4] < 128 ? out(M.programMsg(b[4], st.programs[b[4]])) : null;
        case CMD.askGlobal: return out(M.globalMsg(st.global));
        case CMD.askChain: return out(M.chainMsg(st.chain));
        case CMD.askAll: return out(...st.programs.map((d, n) => M.programMsg(n, d)), M.globalMsg(st.global), M.chainMsg(st.chain));
        default: return null;
      }
    },
  };
}

const WHAT = ['request: program', 'program', 'request: global settings', 'global settings', 'request: chain', 'chain', 'request: everything'];
const useful = (m) => M.programOf(m) || M.globalOf(m) || M.chainOf(m);
export default {
  simulate,
  coverage: 'Edits every setting of a program\'s eight channels, the dynamics tables, audio trigger settings and the chain. Reads, stores with a check and dumps all 128 programs. Edits are heard through program 127, which is put back. Sounds in RAM go to WAV files and back. Not covered: Omni, Program change, Basic channel (in no message). Checked with its own OS 2.22 in an emulator, not on hardware.',
  sysex: { manufacturer: [0x30] },
  deviceId: false, identity: false, // its messages carry no ID; no answer to an identity request
  deviceIds: ['dynacord-addone'],
  // (a program is worked off in 0.1 s, chosen in 0.1 s, or 0.27 s with a sound the unit does not have; it takes 430 bytes ahead)
  gapAfter: (b) => ((b[0] & 0xf0) === 0xc0 ? 270 : M.isAddOne(b) && b.length > 100 ? 60 : 0),
  unitSetup: [
    { name: 'MEMORY PROTECT', value: 'off', where: 'the switch on the unit', required: true, need: 'storing, hearing edits, the global settings and the chain.', more: 'With it on, whatever is sent is ignored without a word.' },
    { name: 'PROGRAM CHANGE', value: 'ON', where: 'MIDI, PAGE 3', required: true, need: 'selecting programs and hearing edits from here.' },
    { name: 'BASIC CHAN', value: 'the channel selected here', where: 'MIDI, PAGE 3', need: 'selecting programs, unless OMNI is ON.' },
  ],
  recognise: (raw) => !!useful(raw), isOwn: M.isAddOne, isRequest: (raw) => M.isAddOne(raw) && [CMD.askProgram, CMD.askGlobal, CMD.askChain, CMD.askAll].includes(raw[3]),
  describe: (raw) => { if (!M.isAddOne(raw)) return null; const p = M.programOf(raw); return `Dynacord ADD-one ${WHAT[raw[3]]}${p ? ` ${three(p.n)}: ${M.programWord(p.data)}` : raw[3] === CMD.askProgram ? ` ${three(raw[4])}` : ''}`; },
  libraryItems: (msgs) => msgs.flatMap((m, i) => {
    const p = M.programOf(m), g = M.globalOf(m), c = M.chainOf(m);
    return p ? [{ key: String(i), label: `Program ${three(p.n)}`, name: '', object: 'program', data: p.data, msgs: [m] }] : g ? [{ key: String(i), label: 'Global settings', name: '', object: 'global', data: g, msgs: [m] }] : c ? [{ key: String(i), label: 'Chain', name: '', object: 'chain', data: c, msgs: [m] }] : [];
  }),
  skipOnSend: (raw) => (M.isAddOne(raw) && !useful(raw) ? 'not a whole program, global or chain message' : null),
  sendQuestion: (msgs, ctx) => {
    const list = [...new Map(msgs.map(M.programOf).filter(Boolean).map((p) => [p.n, p.data]))].sort((a, b) => a[0] - b[0]), s = stateOf(ctx), last = list.find(([n]) => n === SCRATCH);
    const what = [list.length === 1 ? `program ${three(list[0][0])}` : list.length ? `${list.length} programs (${list.slice(0, 8).map(([n]) => three(n)).join(', ')}${list.length > 8 ? ' ...' : ''})` : '', msgs.some(M.globalOf) ? 'the global settings' : '', msgs.some(M.chainOf) ? 'the chain' : ''].filter(Boolean);
    if (last && s.back) s.back = Uint8Array.from(last[1]); // what goes back later
    return what.length ? `This replaces ${what.join(' and ')} of the ${NAME}. Go on?` : null;
  },
  // edits that were still being heard when the app was closed: program 127 is put back by Stop hearing edits
  restore: async (g) => { const t = g.host?.device?.value?.addOneBack, d = t ? fromBase64(t) : null; if (d?.length === M.PROGRAM) stateOf(g).back = d; },
  fullDump: [
    ...upTo(M.PROGRAMS).map((n) => ({ label: `Program ${three(n)}`, bytes: () => M.askMsg(CMD.askProgram, n), expect: 1, timeout: 2500, retry: 1, seconds: 0.25, accept: (m) => M.programOf(m)?.n === n, entry: 'Programs' })),
    { label: 'Global settings', bytes: () => M.askMsg(CMD.askGlobal), expect: 1, timeout: 2500, seconds: 0.1, accept: (m) => !!M.globalOf(m), entry: 'Global settings' },
    { label: 'Chain', bytes: () => M.askMsg(CMD.askChain), expect: 1, timeout: 2500, seconds: 0.1, accept: (m) => !!M.chainOf(m), entry: 'Chain' },
  ],
  objects: [program, global, chain],
  pages: [samplesPage],
  midiNotes: [
    'Notes with velocity play the channels on their MIDI channel between Low key and High key; the pitch and modulation wheels change what each channel says.',
    'Program change 0-127 selects programs 000-127; the unit sends one when its program knob is turned.',
    'A sound the unit does not have is replaced by another and named on its display.',
  ],
  _test: { stateOf, play, hearOn, hearOff },
};
