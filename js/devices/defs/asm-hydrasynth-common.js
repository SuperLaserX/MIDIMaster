// ASM Hydrasynth Explorer, Desktop, Keyboard, Deluxe: sounds, favourites and user scales. One patch format for all.
// Messages: asm-hydrasynth-codec.js; parameters: -params.js; docs/devices/asm-hydrasynth.md.
//
// No message reads the sound being edited, so the page starts from a stored one (or from the unit's own Send Patch).
// A change goes as its NRPN; what has none goes with the whole sound into the edit buffer.

import { byteName } from '../generic/namefield.js';
import { programChoices } from '../generic/program-list.js';
import { noteName } from '../../core/ui/stepgrid.js';
import * as X from './asm-hydrasynth-codec.js';
import * as P from './asm-hydrasynth-params.js';
import { soundToCommon, soundFromCommon } from './asm-hydrasynth-translate.js';
import { simulate } from './asm-hydrasynth-sim.js';
import { multiObject, multiFrom, multiName, MULTI, MULTI_BANKS, MULTI_NAME } from './asm-hydrasynth-multi.js';

const { CMD, KEEP } = X;
const NAME_HELP = '16 characters: letters, digits and signs';
/** A name of up to 16 characters closed by a 0. */
const textAt = (at, length = X.NAME_LENGTH) => {
  const n = byteName({ at, length, pad: 0 });
  return { ...n, help: NAME_HELP, get: (d) => { const z = d.subarray(at, at + length).indexOf(0); return n.get(z < 0 ? d : Uint8Array.from(d, (v, i) => (i >= at + z && i < at + length ? 0 : v))); }, set: (d, t) => { n.set(d, t); d[at + length] = 0; return d; } };
};
const NAME = textAt(X.NAME_AT);
const NO_NAME = 65535; // no favourite
export const patchName = (d) => NAME.get(d).trim();

/** Waits for the whole answer `want` to a message; its pieces are acknowledged by def.answer. */
async function ask(api, message, want, timeout = 3000) {
  const r = await api.g.client.request(message, {
    collect: (_m, raw) => { const m = X.parse(raw); return !!m && (m.cmd === CMD.piece || m.cmd === want); },
    complete: (l) => X.join(l.map((m) => m.raw)).some((m) => m.cmd === want),
    timeout, quiet: 2000,
  });
  return X.join(r.messages.map((m) => m.raw)).find((m) => m.cmd === want).data;
}
const readPatch = async (api, message, bank, slot, patchFrom) => {
  const a = await ask(api, message, CMD.read + 1);
  const d = a[0] === bank && a[1] === slot ? patchFrom(a.slice(2)) : null;
  if (!d) throw new Error(`${X.slotName(bank, slot)} holds no patch.`);
  return d;
};

/** midiPage: where Param RX is; ribbon: the model has one (its settings are part of every patch); deluxe: 16 voices, Multis. */
export function hydrasynthDefinition({ midiPage, ribbon = false, deluxe = false }) {
  const BANKS = deluxe ? X.DELUXE_BANKS : X.BANKS;
  const FAVOURITES = deluxe ? 128 : 32;
  const M = X.messagesFor(BANKS, 2 * FAVOURITES);
  const panelPatch = (raw) => X.panelPatch(raw, BANKS);
  const unit = { scale: 0 };
  const params = P.PARAMS.filter((p) => (ribbon || !p.ribbon) && (deluxe || !p.deluxe)).map((p) => (deluxe && p.key === 'p4' ? { ...p, max: 16 } : p));
  // filter 1 type 10 is a second Vowel: every OS makes it 16 when the patch is opened
  const patchFrom = (raw) => { const d = X.patchFrom(raw, deluxe ? 16 : 8); if (d && X.get(d, 142) === 10) X.set(d, 142, 16); return d; };
  // the other models leave the offsets of voices 9-16 at 0, which is as far down as they go
  const voices = (d) => { if (deluxe && d && Array.from({ length: 8 }, (_, i) => X.get(d, 1122 + i)).every((v) => v === 0)) for (let i = 1122; i < 1130; i++) X.set(d, i, 128); return d; };
  const initPatch = () => voices(X.initPatch(ribbon));

  // ---------------------------------------------------------------- sound
  const names = [{ ...NAME, send: (d) => M.load(d) }, ...Array.from({ length: 8 }, (_, m) => {
    const t = textAt(X.MACRO.name + 17 * m);
    return { ...t, label: `Macro ${m + 1}`, section: 'macros', card: 'Own names', set: (d, text) => { t.set(d, text); d[X.MACRO.list + 2 * m + 1] = 1; return d; }, send: (d) => M.load(d) };
  })];
  const loadAll = (d) => { P.forget(d); return M.load(d); };
  // the Deluxe refuses the source of a route without a target: it goes with the target
  const change = (p, d, ch) => {
    const own = P.changeOf(p, d, ch);
    if (!deluxe || p.route === undefined || p.part === 'depth' || !own) return own;
    if (!X.word(d, X.MATRIX.target + 2 * p.route)) return p.part === 'source' ? [] : own;
    if (p.part === 'source' || !X.word(d, X.MATRIX.source + 2 * p.route)) return own;
    const source = P.nrpnOf(P.BY_KEY.get(`src${p.route + 1}`), d, ch);
    return source && [...own, ...source];
  };
  const envelope = (e) => { const p = (k) => `p${227 + 14 * e + k}`; return { keys: { delay: p(5), attack: p(0), hold: p(6), decay: p(1), sustain: p(2), release: p(3) } }; };
  const sound = {
    key: 'sound', page: 'Sound', icon: '◆', label: 'Sound', size: X.PATCH, init: initPatch, params, sections: P.SECTIONS, layout: P.LAYOUT.filter((c) => ribbon || c.group !== 'Ribbon'), cols: 2,
    groupInfo: {
      ...Object.fromEntries(Array.from({ length: 5 }, (_, e) => [`Envelope ${e + 1}`, { envelope: envelope(e), ...(e === 0 ? { note: 'Moves filter 1 and 2.' } : e === 1 ? { note: 'The amplifier\'s envelope. Always starts with a note.' } : {}) }])),
      ...Object.fromEntries(Array.from({ length: 5 }, (_, n) => [`LFO ${n + 1} steps`, {
        pattern: ({ data }) => ({
          length: 64, stepLabel: (i) => String(i + 1),
          lanes: [{
            label: 'Level', kind: 'bar', min: 0, max: 1024, zero: 512, end: () => X.get(data, 305 + 19 * n),
            header: [P.BY_KEY.get(`p${305 + 19 * n}`), P.BY_KEY.get(`p${1079 + n}`)], steps: Array.from({ length: 64 }, (_v, s) => P.BY_KEY.get(`p${P.stepIndex(n, s)}`)),
          }],
        }),
      }])),
      'Voice modulation': { note: 'What the matrix source Voice modulation gives for each voice.' },
      'Mod matrix': { note: 'Off takes a route out: the whole sound is sent then.' },
    },
    emptySection: (s) => (s === 'steps' ? 'No LFO is set to Step.' : 'Nothing to set here.'),
    note: 'Open a sound with Edit in the list. The sound being edited on the unit can only be sent from there: System Setup, MIDI, Send Patch.' + (deluxe ? ' In Multi mode the unit opens no sound from here: select Single on it first.' : ''),
    name: patchName, setName: (d, n) => NAME.set(d, n), nameField: names,
    sendParam: (p, _v, d, ctx) => change(p, d, ctx?.channel ?? 0) ?? loadAll(d),
    sendAll: { label: 'Send to edit buffer', title: 'Send the whole sound; nothing is stored', build: (d) => loadAll(d) },
    toSyx: (d) => M.load(d),
    fromSyx: (msgs) => soundsIn(msgs)[0]?.data ?? null,
    receive: (raw) => { const x = panelPatch(raw); return x?.data && x.number === null ? patchFrom(x.data) : null; },
    actions: [{ label: 'Init', title: 'The unit\'s own starting sound', run: (api) => { const d = initPatch(); api.setData(d); api.send(M.load(d)); } }],
    slots: {
      label: 'Patches', banks: Array.from({ length: BANKS }, (_, b) => [b, `Bank ${X.bankName(b)}`]), count: X.SLOTS, slotLabel: X.slotName, name: patchName, writable: () => true, autoNames: [0],
      recall: (b, i) => M.select(b, i),
      scanBank: async (api, b, onName) => {
        const a = await ask(api, M.names(b), CMD.names + 1);
        for (let i = 0; i < X.SLOTS; i++) onName(i, textAt(1 + 18 * i).get(a).trim());
      },
      fetch: async (api, b, i) => { const d = await readPatch(api, M.read(b, i), b, i, patchFrom); api.send(M.select(b, i)); return d; },
      // `bank` keeps A-H; a Multi's sounds go to flash with everything else, or with their Multi
      store: (b, i, _ctx, d) => [...M.write(b, i, d), M.store(b < X.BANKS ? KEEP.bank : KEEP.all)],
    },
    toCommon: soundToCommon, fromCommon: (c, base, ...x) => voices(soundFromCommon(c, base ?? initPatch(), ...x)),
    generator: { exclude: ['Key and scale', 'Own names'] },
  };
  for (const p of sound.params) if (p.noNrpn || p.whole) p.sendKey = 'whole';

  // ---------------------------------------------------------------- favourites
  const place = (n) => X.slotName(n >> 7, n & 127);
  const PLACES = BANKS * X.SLOTS; // the Deluxe's Multis are numbered on from its sounds
  const choices = (ctx) => [[NO_NAME, 'None'], ...programChoices(ctx, { object: 'sound', count: PLACES, label: place, slot: (n) => [n >> 7, n & 127] }),
    ...(deluxe ? programChoices(ctx, { object: 'multi', count: MULTI_BANKS * X.SLOTS, label: (n) => multiName(n >> 7, n & 127), slot: (n) => [n >> 7, n & 127] }).map(([v, l, ...rest]) => [v + PLACES, l, ...rest]) : [])];
  const favourites = {
    key: 'favourites', page: 'Favourites', icon: '★', label: 'Favourites', size: 2 * FAVOURITES, cols: 4, autoLoad: true, mainlib: false, namesFrom: deluxe ? ['sound', 'multi'] : ['sound'],
    init: () => new Uint8Array(2 * FAVOURITES).fill(255),
    params: Array.from({ length: FAVOURITES }, (_, i) => ({ key: `f${i + 1}`, label: `Favourite ${i + 1}`, group: `Page ${(i >> 3) + 1}`, offset: 2 * i, size: 2, littleEndian: true, control: 'list', options: choices(null), dynamic: (_d, ctx) => ({ options: choices(ctx) }) })),
    note: 'Changes are used at once. Store keeps them when the unit is switched off.',
    fetch: (api) => ask(api, M.favourites(), CMD.favourites + 1),
    sendParam: (_p, _v, d) => M.setFavourites(d),
    sendAll: { label: 'Send to unit', title: `Replace the unit's ${FAVOURITES} favourites`, build: (d) => M.setFavourites(d) },
    toSyx: (d) => M.setFavourites(d),
    fromSyx: (msgs) => X.join(msgs).find((m) => isFavourites(m))?.data.slice(0, 2 * FAVOURITES) ?? null,
    actions: [{ label: 'Store', title: 'Keep the favourites and user scales in the unit', run: (api) => api.send(M.store(KEEP.settings)) }],
  };

  // ---------------------------------------------------------------- user scales
  const SCALE_NAME = textAt(0);
  const tune = (k) => ({
    key: `k${k}`, label: noteName(k), group: `Octave ${Math.floor(k / 12) - 1}`, offset: 17 + 4 * k, size: 4, littleEndian: true, signed: true, min: -240000, max: 240000,
    format: (v) => `${v > 0 ? '+' : ''}${(v / 100).toFixed(2)} ct`, parse: (t) => { const n = Number.parseFloat(String(t).replace('−', '-')); return Number.isFinite(n) ? Math.round(100 * n) : null; },
  });
  const scaleMsgs = (d) => M.setScale(unit.scale, d);
  const equal = () => { const d = new Uint8Array(X.SCALE); return SCALE_NAME.set(d, `Micro#${unit.scale + 1}`); };
  const scales = {
    key: 'scale', page: 'User scales', icon: '♮', label: 'User scale', size: X.SCALE, init: equal, params: Array.from({ length: 128 }, (_, k) => tune(k)), cols: 3, mainlib: false, autoLoad: true,
    target: { label: 'Scale', options: () => Array.from({ length: 32 }, (_, n) => [n, `User scale ${n + 1}`]), value: () => unit.scale, set: (v) => { unit.scale = Number(v); } },
    note: 'How far each key sounds from equal temperament. A sound uses the scale selected under Voice, Scale.',
    name: (d) => SCALE_NAME.get(d).trim(), setName: (d, n) => SCALE_NAME.set(d, n), nameField: { ...SCALE_NAME, send: scaleMsgs },
    fetch: async (api) => { const n = unit.scale; const a = await ask(api, M.scale(n), CMD.scale + 1); if (a[0] !== n || a.length !== X.SCALE + 1) throw new Error(`User scale ${n + 1} was not read.`); return a.slice(1); },
    sendParam: (_p, _v, d) => scaleMsgs(d),
    sendAll: { label: 'Send to unit', title: 'Replace the selected scale in the unit', build: scaleMsgs },
    toSyx: scaleMsgs,
    fromSyx: (msgs) => X.join(msgs).find(isScale)?.data.slice(1) ?? null,
    actions: [
      { label: 'Repeat octave 4', title: 'Copy the tuning of C4 to B4 to every octave', run: (api) => { const d = Uint8Array.from(api.data); for (let k = 0; k < 128; k++) X.writeScale(d, k, X.readScale(d, 60 + (k % 12))); api.setData(d); api.send(scaleMsgs(d)); } },
      { label: 'Equal temperament', title: 'Set every key to 0', run: (api) => { const d = Uint8Array.from(api.data); d.fill(0, 17); api.setData(d); api.send(scaleMsgs(d)); } },
      { label: 'Store', title: 'Keep the favourites and user scales in the unit', run: (api) => api.send(M.store(KEEP.settings)) },
    ],
  };
  for (const o of [favourites, scales]) for (const p of o.params) p.sendKey = 'whole';

  // ---------------------------------------------------------------- Multis (Deluxe)
  const readMulti = async (api, b, i) => {
    const a = await ask(api, M.multi(b, i), CMD.multi + 1);
    const d = a[0] === b && a[1] === i ? multiFrom(a.slice(2)) : null;
    if (!d) throw new Error(`${multiName(b, i)} holds no Multi.`);
    return d;
  };
  const multis = !deluxe ? null : multiObject({
    read: readMulti,
    names: async (api, b, onName) => { const a = await ask(api, M.multiNames(b), CMD.names + 1); for (let i = 0; i < X.SLOTS; i++) onName(i, textAt(1 + 18 * i).get(a).trim()); },
    // after a Multi, `bank` keeps the Multis with the Upper and Lower sounds of that bank
    write: (b, i, d) => [...M.setMulti(b, i, d), M.store(KEEP.bank)],
    select: (b, i, ctx) => { const ch = ctx?.channel ?? 0; return [[0xb0 | ch, 0, 0], [0xb0 | ch, 32, BANKS + b], [0xc0 | ch, i]]; },
  });

  // ---------------------------------------------------------------- files and dumps
  const isSound = (m) => ((m.cmd === CMD.read + 1 || m.cmd === CMD.write) && m.data.length === X.PATCH + 2 && m.data[0] < BANKS && m.data[1] < X.SLOTS) || (m.cmd === CMD.load && m.data.length === X.PATCH);
  const isScale = (m) => (m.cmd === CMD.scale + 1 || m.cmd === CMD.setScale) && m.data.length === X.SCALE + 1 && m.data[0] < 32;
  const isFavourites = (m) => (m.cmd === CMD.favourites + 1 || m.cmd === CMD.setFavourites) && m.data.length >= 2 * FAVOURITES;
  const isMulti = (m) => deluxe && (m.cmd === CMD.multi + 1 || m.cmd === CMD.setMulti) && m.data.length === MULTI + 2 && m.data[0] < MULTI_BANKS && m.data[1] < X.SLOTS;
  /** The sounds in a list of messages: [{data, place: null | [bank, slot], raws}]. */
  function soundsIn(msgs) {
    const out = [];
    for (const m of X.join(msgs)) {
      if (m.cmd !== null) { if (isSound(m)) { const at = m.cmd === CMD.load ? 0 : 2; const data = voices(patchFrom(m.data.slice(at))); if (data) out.push({ data, place: at ? [m.data[0], m.data[1]] : null, raws: m.raws }); } continue; }
      const x = panelPatch(m.raws[0]);
      const data = x?.data ? voices(patchFrom(x.data)) : null;
      if (data) out.push({ data, place: x.number === null ? null : [x.number >> 7, x.number & 127], raws: m.raws });
    }
    return out;
  }
  function libraryItems(msgs) {
    const out = [];
    for (const m of X.join(msgs)) {
      const key = String(out.length);
      const [s] = soundsIn(m.raws);
      if (s) out.push({ key, label: s.place ? `Sound ${X.slotName(...s.place)}` : 'Sound', name: patchName(s.data), object: 'sound', data: s.data, msgs: s.place ? M.write(...s.place, s.data) : M.load(s.data) });
      else if (m.cmd !== null && isScale(m)) out.push({ key, label: `User scale ${m.data[0] + 1}`, name: SCALE_NAME.get(m.data.slice(1)).trim(), object: 'scale', data: m.data.slice(1), msgs: M.setScale(m.data[0], m.data.slice(1)) });
      else if (m.cmd !== null && isFavourites(m)) out.push({ key, label: 'Favourites', name: 'Favourites', object: 'favourites', data: m.data.slice(0, 2 * FAVOURITES), msgs: M.setFavourites(m.data.slice(0, 2 * FAVOURITES)) });
      else if (m.cmd !== null && isMulti(m) && multiFrom(m.data.slice(2))) { const d = multiFrom(m.data.slice(2)); out.push({ key, label: `Multi ${multiName(m.data[0], m.data[1])}`, name: MULTI_NAME.get(d).trim(), object: 'multi', data: d, msgs: M.setMulti(m.data[0], m.data[1], d) }); }
      else if (!panelPatch(m.raws[0])?.end) out.push({ key, label: 'Message', name: '', msgs: m.raws });
    }
    return out;
  }

  const WRITES = { [CMD.read + 1]: CMD.write, [CMD.scale + 1]: CMD.setScale, [CMD.favourites + 1]: CMD.setFavourites, ...(deluxe ? { [CMD.multi + 1]: CMD.setMulti } : {}) };
  const SENDS = new Set([CMD.write, CMD.load, CMD.setScale, CMD.setFavourites, CMD.store, ...(deluxe ? [CMD.setMulti] : [])]);
  /** The command a message starts, or null (a later piece, another message). */
  const starts = (raw) => { const m = X.parse(raw); const p = X.pieceOf(m); return p ? (p.part ? null : p.bytes[0] | (p.bytes[1] << 8)) : m?.cmd ?? null; };
  const last = (raw) => { const p = X.pieceOf(X.parse(raw)); return !p || p.part === p.parts - 1; };

  const bankText = (b) => (b & 128 ? `M${(b & 127) + 1}` : X.bankName(b));
  const TEXT = {
    [CMD.hello]: () => 'hello', [CMD.names]: (d) => `request names of bank ${bankText(d[0])}`, [CMD.names + 1]: (d) => `names of bank ${bankText(d[0])}`, [CMD.multi]: (d) => `request Multi ${multiName(d[0], d[1])}`,
    [CMD.read]: (d) => `request patch ${X.slotName(d[0], d[1])}`, [CMD.select]: (d) => `select patch ${X.slotName(d[0], d[1])}`, [CMD.store]: () => 'store to flash', [CMD.version]: () => 'request version',
    [CMD.favourites]: () => 'request favourites', [CMD.favourites + 1]: () => 'favourites', [CMD.setFavourites]: () => 'set favourites', [CMD.scale]: (d) => `request user scale ${d[0] + 1}`,
  };
  const STARTS = { [CMD.read + 1]: 'patch', [CMD.write]: 'write patch', [CMD.load]: 'sound for the edit buffer', [CMD.scale + 1]: 'user scale', [CMD.setScale]: 'write user scale', [CMD.names + 1]: 'names', [CMD.multi + 1]: 'Multi', [CMD.setMulti]: 'write Multi', [CMD.favourites + 1]: 'favourites', [CMD.setFavourites]: 'set favourites' };
  function describe(raw) {
    const x = panelPatch(raw);
    if (x) return `Hydrasynth ${x.end ? 'end of Send All' : `patch "${patchName(x.data)}"${x.number === null ? '' : ` ${place(x.number)}`}`}`;
    const m = X.parse(raw);
    if (!m) return null;
    const p = X.pieceOf(m);
    if (p) return `Hydrasynth ${p.part ? '' : `${STARTS[starts(raw)] ?? 'message'}, `}piece ${p.part + 1} of ${p.parts}`;
    if (m.cmd === CMD.piece + 1) return `Hydrasynth piece ${m.data[0] + 1} received`;
    return `Hydrasynth ${TEXT[m.cmd]?.(m.data) ?? (m.cmd & 1 ? 'answer' : 'message')}`;
  }

  // The unit reads a message at a time and hands the longer jobs to its main loop.
  const pause = (raw) => {
    if (raw[0] !== 0xf0) return 0;
    const m = X.parse(raw);
    if (!m) return 0;
    if (m.cmd === CMD.store) return m.data[0] === KEEP.all ? (deluxe ? 15000 : 6000) : 2500;
    if (m.cmd === CMD.select) return 200;
    return m.cmd === CMD.piece ? (last(raw) ? 150 : 20) : 0;
  };
  const many = (n, f) => Array.from({ length: n }, (_, i) => f(i));
  const step = (entry, label, message, want, pieces, seconds) => ({
    entry, label, group: entry, bytes: () => message, expect: pieces, timeout: 2500, seconds,
    accept: (raw) => { const m = X.parse(raw); return !!m && (pieces > 1 ? X.pieceOf(m)?.parts === pieces : m.cmd === want); },
  });
  const SCALE_PIECES = Math.ceil((X.SCALE + 3) / X.PIECE);

  /** Follows the knobs of the unit while its Param TX is on NRPN. */
  function follow(api) {
    const { g } = api;
    if (g.hydraFollows || !g.transport?.on) return;
    g.hydraFollows = true;
    const cc = new Map(); let timer = null;
    const off = g.transport.on('midi', (m) => {
      if ((m[0] & 0xf0) !== 0xb0 || ![6, 38, 98, 99].includes(m[1])) return;
      const s = cc.get(m[0]) ?? {}; cc.set(m[0], s); s[m[1]] = m[2];
      if (m[1] !== 38 || s[99] === undefined || s[98] === undefined || s[6] === undefined) return;
      const d = g.objectData?.sound;
      if (d && P.applyNrpn(d, s[99], s[98], s[6], m[2]) && !timer) timer = setTimeout(() => { timer = null; g.emit?.('object', 'sound'); }, 80);
    });
    g.offs?.push(() => { off?.(); clearTimeout(timer); });
  }

  return {
    gapAfter: pause,
    answer: X.answer,
    simulate: () => simulate({ banks: BANKS, favourites: FAVOURITES, ribbon }),
    unitSetup: [{ name: 'Param RX', value: 'NRPN', where: `System Setup, MIDI: Page ${midiPage}`, need: 'changes made here to be heard at once.', more: `Param TX on NRPN lets this page follow the unit's knobs.${deluxe ? ' In Multi mode the Global channel reaches both parts, RX Lo or RX Up (Page 5) one.' : ''}` },
      ...(deluxe ? [{ name: 'PgmChgRX', value: 'On', where: `System Setup, MIDI: Page ${midiPage}`, need: 'opening a Multi from its list.' }] : [])],
    coverage: deluxe ? 'Edits every parameter of a sound. Reads and stores the 1024 patches and the 640 Multis with their sounds. Sets the 128 favourites and the 32 user scales. Checked with its own OS in an emulator, not on hardware.' : 'Edits every parameter of a sound. Reads and stores the 1024 patches. Sets the 32 favourites and the 32 user scales. Checked with its own OS in an emulator, not on hardware.',
    sysex: { manufacturer: [0x00, 0x20, 0x2b] },
    deviceId: false, identity: false,
    describe,
    recognise: (raw) => { const x = panelPatch(raw); return x ? !!x.data : [CMD.read + 1, CMD.write, CMD.load, CMD.scale + 1, CMD.setScale, CMD.favourites + 1, CMD.setFavourites, ...(deluxe ? [CMD.multi + 1, CMD.setMulti] : [])].includes(starts(raw)); },
    isOwn: (raw) => !!X.parse(raw) || !!panelPatch(raw),
    isRequest: (raw) => { const m = X.parse(raw); return !!m && [CMD.hello, CMD.names, CMD.read, CMD.favourites, CMD.scale, CMD.version, CMD.multi].includes(m.cmd); },
    deviceIds: ['asm-hydrasynth-explorer', 'asm-hydrasynth-desktop', 'asm-hydrasynth-keyboard', 'asm-hydrasynth-deluxe'],
    libraryItems,
    // stored answers become the messages that write them back; a patch sent from the panel goes to its place or the edit buffer
    rewriteOnSend: (raw) => {
      const x = panelPatch(raw);
      if (x?.data) { const d = voices(patchFrom(x.data)); return !d ? null : x.number === null ? M.load(d) : M.write(x.number >> 7, x.number & 127, d); }
      const to = WRITES[starts(raw)];
      if (to === undefined) return null;
      const m = X.parse(raw); const p = X.pieceOf(m);
      return [p ? X.frame([CMD.piece, 0, p.part, p.parts, to & 255, to >> 8, ...p.bytes.slice(2)]) : X.frame([to & 255, to >> 8, ...m.data])];
    },
    skipOnSend: (raw) => {
      if (panelPatch(raw)?.end) return 'end mark';
      const m = X.parse(raw);
      if (!m) return panelPatch(raw) ? 'patch of an unknown version' : 'message the editor does not know';
      const p = X.pieceOf(m);
      if (p?.part) return null;
      const cmd = starts(raw);
      if (!SENDS.has(cmd)) return 'answer or request';
      const at = p ? p.bytes.slice(2) : m.data;
      return (cmd === CMD.write && !(at[0] < BANKS && at[1] < X.SLOTS)) || (cmd === CMD.setMulti && !(at[0] < MULTI_BANKS && at[1] < X.SLOTS)) ? 'patch for a place that does not exist' : null;
    },
    // what was written goes to flash once, after the last of it
    tidySend: (list) => {
      // patches of the other models: the Deluxe's voices 9-16 in the middle
      const msgs = !deluxe ? list : X.join(list).flatMap((m) => {
        if (m.cmd !== CMD.write || m.data.length !== X.PATCH + 2) return m.raws;
        const d = m.data.slice(2); const was = X.get(d, 1122); voices(d);
        return was === X.get(d, 1122) ? m.raws : M.write(m.data[0], m.data[1], d);
      });
      const isStore = (raw) => X.parse(raw)?.cmd === CMD.store;
      const banks = new Set(); const multiBanks = new Set(); let settings = false;
      const out = msgs.filter((raw) => !isStore(raw));
      for (const raw of out) {
        const cmd = starts(raw);
        if (cmd === CMD.setMulti) multiBanks.add(X.pieceOf(X.parse(raw)).bytes[2]);
        if (cmd === CMD.write) banks.add(X.pieceOf(X.parse(raw)).bytes[2]);
        if (cmd === CMD.setScale || cmd === CMD.setFavourites) settings = true;
      }
      // `bank` keeps one bank of A-H, or one bank of Multis with their sounds (after a Multi only)
      const apart = [...banks].some((b) => b >= X.BANKS && !multiBanks.has((b - X.BANKS) % MULTI_BANKS));
      const plain = [...banks].filter((b) => b < X.BANKS);
      if (apart || plain.length + multiBanks.size > 1 || (banks.size + multiBanks.size && settings)) out.push(M.store(KEEP.all)); else if (multiBanks.size) out.push(M.store(KEEP.bank)); else if (banks.size) out.push(M.store(KEEP.bank)); else if (settings) out.push(M.store(KEEP.settings));
      return out;
    },
    awaitOnSend: (raw) => {
      const m = X.parse(raw);
      if (!m) return null;
      const p = X.pieceOf(m);
      if (p) return { answer: (a) => { const x = X.parse(a); return x?.cmd === CMD.piece + 1 && x.data[0] === p.part; }, timeout: 3000 };
      return m.cmd === CMD.store ? { answer: (a) => X.parse(a)?.cmd === CMD.store + 1, timeout: deluxe ? 180000 : 60000 } : null;
    },
    connectTasks: [{ label: 'Following the unit\'s knobs', run: follow }],
    objects: [sound, ...(multis ? [multis] : []), favourites, scales],
    requests: [
      { label: 'Favourites', bytes: () => M.favourites() }, { label: 'Version', bytes: () => M.version() },
    ],
    fullDump: [
      ...many(BANKS * X.SLOTS, (n) => step(`Bank ${X.bankName(n >> 7)}`, `Patch ${place(n)}`, M.read(n >> 7, n & 127), CMD.read + 1, X.PIECES, 0.6)),
      ...many(32, (n) => step('User scales', `User scale ${n + 1}`, M.scale(n), CMD.scale + 1, SCALE_PIECES, 0.3)),
      ...(deluxe ? many(MULTI_BANKS * X.SLOTS, (n) => step(`Bank M${(n >> 7) + 1}`, `Multi ${multiName(n >> 7, n & 127)}`, M.multi(n >> 7, n & 127), CMD.multi + 1, 2, 0.1)) : []),
      step('Favourites', 'Favourites', M.favourites(), CMD.favourites + 1, deluxe ? 3 : 1, 0.1),
    ],
  };
}
