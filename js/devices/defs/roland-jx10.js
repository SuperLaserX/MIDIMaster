// Roland JX-10 (Super JX). From the unit's own operating system (2.30), run in an emulator; docs/devices/roland-jx10.md.
//
// - Its System Exclusive carries one thing: the whole memory cartridge (M-64C), read or written with a handshake. No single
//   setting, tone or patch goes in or out, and its internal memory only by copying it to the cartridge on the panel.
// - So the editor reads the cartridge once, works on that copy and writes it back whole; a program change then plays a patch.
import { compatibleIds } from '../../core/mainlib/compatible.js';
import { firmwarePresets, withFirmware } from './firmware-presets.js';
import { startTransfer, joinMsgs } from '../generic/dumpjob.js';
import * as T from './roland-jx-tone.js';
import * as S from './roland-superjx.js';

const { TONE } = T, { OP, TONES, PATCHES, cartMsg } = S, NAME = 'JX-10';
const chOf = (ctx) => (ctx?.channel ?? 0) & 15;
const TNAME = S.names(T.NAME, `${T.CHARS}<>`), PNAME = S.names(S.PNAME, `${T.CHARS}<>`);

// ------------------------------------------------------------------ the copy of the cartridge
const states = new WeakMap();
const stateOf = (x) => { const key = x?.loadedKeys ?? x?.loaded ?? x; if (!states.has(key)) states.set(key, { image: null, arriving: null }); return states.get(key); };
const imageOf = (x) => (x ? stateOf(x).image : null);

/** Every message the JX-10 sends, in order: next(ms) -> message or null. */
function inbox(g) {
  const queue = []; let wake = null;
  const off = g.transport.on('sysex', (raw) => { if (S.isOwn(raw)) { queue.push(Uint8Array.from(raw)); wake?.(); } });
  return { off, next: async (io, ms) => {
    const until = performance.now() + ms;
    while (!queue.length) {
      if (io.signal.aborted) throw new Error('Stopped.');
      const left = until - performance.now(); if (left <= 0) return null;
      await new Promise((resolve) => { const t = setTimeout(resolve, Math.min(left, 250)); wake = () => { clearTimeout(t); resolve(); }; }); wake = null;
    }
    return queue.shift();
  } };
}
const SILENT = `No answer. In the ${NAME}'s MIDI settings, SYSTEM EXCLUSIVE must be ON and UPPER CHANNEL the channel chosen here; a cartridge must be in.`;
/** The whole cartridge, about 70 seconds. null when it was stopped or failed (said by then). */
async function readCart(g) {
  if (!g?.transport?.on) throw new Error('No MIDI input is open.');
  if (g.job) throw new Error(`${g.job.title} is still running.`);
  const image = await startTransfer(g, {
    title: 'Reading the cartridge', direction: 'read', text: 'About 70 seconds.', leave: 'The cartridge is being read. Leave and stop?', done: (t) => `${NAME}: cartridge read (${t}).`,
    run: async (io) => {
      const box = inbox(g), ch = chOf(g.ctx), blocks = [];
      try {
        io.send(cartMsg(OP.RQD, ch));
        while (true) {
          const raw = await box.next(io, 5000);
          if (!raw) throw new Error(blocks.length ? `The ${NAME} stopped after ${blocks.length} of ${S.BLOCKS} parts. Nothing was kept.` : SILENT);
          if (raw[2] === OP.ERR || raw[2] === OP.RJC) throw new Error(`The ${NAME} refused. Nothing was kept.`);
          if (raw[2] === OP.DAT) {
            const b = S.blockOf(raw); if (!b) throw new Error('A damaged part came. Nothing was kept: read again.');
            blocks.push(b); io.tally(raw.length); io.progress(blocks.length, S.BLOCKS, 'cartridge');
          } else if (raw[2] !== OP.EOD) continue;
          io.send(cartMsg(OP.ACK, ch));
          if (raw[2] === OP.EOD) break;
        }
        if (blocks.length !== S.BLOCKS) throw new Error(`Only ${blocks.length} of ${S.BLOCKS} parts came. Nothing was kept.`);
        const im = new Uint8Array(S.CART); blocks.forEach((b, i) => im.set(b, i * S.BLOCK));
        if (!S.isCart(im)) throw new Error(`This cartridge holds no tones and patches of a ${NAME}. Copy the internal memory to it on the ${NAME} first.`);
        await io.wait(g.transport.sim ? 0 : 2200); // it takes nothing while its display says COMPLETE
        return im;
      } finally { box.off(); }
    },
  });
  if (image) keep(g, image);
  return image;
}
const toneAt = (im, i) => T.tidyTone(S.cartTone(im, i)), patchAt = (im, i) => S.unpack(S.cartPatch(im, i));
/** The copy, and the names in the lists. */
function keep(g, image) {
  stateOf(g).image = image;
  T.upTo(TONES).forEach((i) => g.setSlotName?.('tone', 0, i, T.getName(toneAt(image, i)).trim()));
  T.upTo(PATCHES).forEach((i) => g.setSlotName?.('patch', 0, i, S.patchName(patchAt(image, i)).trim()));
}
async function need(g) { const im = imageOf(g) ?? await readCart(g); if (!im) throw new Error('The cartridge was not read.'); return im; }

// ------------------------------------------------------------------ pages
const fw = firmwarePresets({ id: 'roland-jx10', unit: NAME, what: 'preset tones', why: `The ${NAME} does not send its presets.`, file: `the ${NAME}'s program EPROM (ROM A, 32 KB)`, size: S.PRESETS * TONE, find: S.findPresets });
const preset = (i) => { const t = fw.tables(); if (!t) throw new Error(`The ${NAME} does not send its presets: use Load from firmware.`); return T.tidyTone(t.subarray(TONE * i, TONE * i + TONE)); };
const NOTE = `The ${NAME} takes no single changes: store into the cartridge, then press Play on the Patch page to hear it.`;
const written = (ctx, image) => { stateOf(ctx).image = image; return S.cartMsgs(chOf(ctx), image); };
const readAgain = { label: 'Read the cartridge', title: 'All tones and patches, about 70 seconds', needs: 'reply', run: async (api) => { await readCart(api.g); api.refresh?.(); } };
const question = (what) => `This replaces ${what}. The whole cartridge is written again (7 seconds): it must be the one that was read here, with its PROTECT switch OFF, or nothing is stored.`;
const common = {
  notLive: true, autoLoad: false, fetchOnOpen: false, actions: [readAgain],
};
const slotsOf = (key, more) => ({
  namesOnOpen: false, needs: 'reply', storeNeeds: 'sysex', recallNeeds: 'channel',
  scanBank: async (api, _b, onName) => { const im = imageOf(api.g) ?? await readCart(api.g); if (im) T.upTo(key === 'tone' ? TONES : PATCHES).forEach((i) => onName(i, (key === 'tone' ? T.getName(toneAt(im, i)) : S.patchName(patchAt(im, i))).trim())); },
  scanNote: () => 'The whole cartridge is read once, about 70 seconds.',
  note: () => `Read the cartridge first. To edit the internal memory, copy it to the cartridge on the ${NAME}, and back when you are done.`, ...more,
});
const tone = {
  ...common, key: 'tone', page: 'Tone', icon: '◆', label: 'Tone', size: TONE, init: T.initTone, name: T.getName, params: S.TONE_PARAMS, cols: 3, layout: T.PG800, groupInfo: T.GROUP_INFO, note: NOTE,
  nameField: { length: T.NAME, chars: `${T.CHARS}<>`, get: TNAME.get, set: TNAME.set, help: 'Up to 10 capital letters, numbers, spaces and - . * / \\ < >' },
  slots: slotsOf('tone', {
    label: 'Tones', count: TONES, banks: [[0, 'Cartridge 1-50'], [1, 'Preset 51-100']], slotLabel: (b, i) => String(50 * b + i + 1), name: T.getName,
    writable: (b, ctx) => b === 0 && !!imageOf(ctx), names: (b) => (b ? S.PRESET_NAMES : null),
    fetch: async (api, b, i) => (b ? preset(i) : toneAt(await need(api.g), i)),
    store: (b, i, ctx, d) => (b || !imageOf(ctx) ? null : written(ctx, S.withTone(imageOf(ctx), i, T.tidyTone(d)))),
    storeQuestion: (_b, i) => question(`tone ${i + 1} of the cartridge`),
  }),
  toCommon: T.toCommon, fromCommon: T.fromCommon,
};
const patch = {
  ...common, key: 'patch', page: 'Patch', icon: '▤', label: 'Patch', kind: 'performance', size: S.PATCH, init: S.initPatch, name: S.patchName, cols: 2, namesFrom: ['tone'], generator: false,
  params: S.patchParams({ upper: ['UPPER', 'Upper'], lower: ['LOWER', 'Lower'], balance: 'UPPER/LOWER', jx10: true }),
  layout: S.patchLayout('Upper', 'Lower', true), note: NOTE,
  groupInfo: { [S.PG.send]: { note: `What the ${NAME} sends to other instruments with this patch.` } },
  nameField: { length: S.PNAME, chars: `${T.CHARS}<>`, get: PNAME.get, set: PNAME.set, help: 'Up to 18 capital letters, numbers, spaces and - . * / \\ < >' },
  slots: slotsOf('patch', {
    label: 'Patches', count: PATCHES, banks: [[0, 'Cartridge']], slotLabel: (_b, i) => `C-${S.patchLabel(i)}`, name: S.patchName, writable: (_b, ctx) => !!imageOf(ctx),
    fetch: async (api, _b, i) => patchAt(await need(api.g), i),
    recall: (_b, i, ctx) => [0xc0 | chOf(ctx), 64 + i],
    store: (_b, i, ctx, d) => (imageOf(ctx) ? written(ctx, S.withPatch(imageOf(ctx), i, S.pack(S.tidyPatch(d)))) : null),
    storeQuestion: (_b, i) => question(`patch C-${S.patchLabel(i)}`),
  }),
  toCommon: S.patchToCommon, fromCommon: S.patchFromCommon(true, `${T.CHARS}<>`),
};

// ------------------------------------------------------------------ the unit's side of the messages, for demo mode
function simulate() {
  const st = { ch: 0, cart: S.demoCart(), playing: 0, protect: false, sending: null, taking: null };
  const say = (...m) => [Uint8Array.from(cartMsg(...m))];
  return {
    state: st,
    handle(b) {
      if (b[0] === (0xc0 | st.ch)) { st.playing = b[1]; return null; }
      if (!S.isOwn(b) || b[3] !== st.ch) return null;
      const block = (k) => { if (k >= S.BLOCKS) { st.sending = null; return say(OP.EOD, st.ch); } st.sending = k; return [Uint8Array.from(S.cartMsgs(st.ch, st.cart)[k + 1])]; };
      switch (b[2]) {
        case OP.RQD: return block(0);
        case OP.ACK: return st.sending === null ? null : block(st.sending + 1);
        case OP.WSD: st.taking = 0; return say(OP.ACK, st.ch);
        case OP.DAT: { const d = S.blockOf(b); if (st.taking === null) return null; if (!d) return say(OP.ERR, st.ch); if (!st.protect) st.cart.set(d, S.BLOCK * st.taking); st.taking++; return say(OP.ACK, st.ch); }
        case OP.EOD: if (st.taking === null) return null; st.taking = null; return say(OP.ACK, st.ch);
        default: return null;
      }
    },
  };
}

// ------------------------------------------------------------------ monitor text, library
const WORD = { [OP.WSD]: 'the cartridge follows', [OP.RQD]: 'send the cartridge', [OP.DAT]: 'part of the cartridge', [OP.ACK]: 'received', [OP.EOD]: 'end of the cartridge', [OP.ERR]: 'error', [OP.RJC]: 'refused' };
function describe(raw) {
  if (!S.isOwn(raw)) return null;
  const x = S.storeOf(raw), ch = ` (channel ${(raw[3] & 15) + 1})`;
  return x ? `Super JX ${x.kind} ${x.kind === 'tone' ? x.i + 1 : S.patchLabel(x.i)} "${(x.kind === 'tone' ? T.getName(x.data) : S.patchName(x.data)).trim()}"${ch}` : `${NAME}: ${WORD[raw[2]] ?? 'message'}${ch}`;
}
/** The tones and patches of cartridges, and of an MKS-70's bulk dump. */
export function libraryItems(msgs) {
  const out = S.cartImages(msgs).flatMap((im, k, all) => S.cartItems(im, 0, `c${k}`, all.length > 1 ? `Cartridge ${k + 1},` : 'Cartridge'));
  msgs.forEach((m, k) => { const x = S.storeOf(m); if (x) out.push({ key: `s${k}`, label: x.kind === 'tone' ? `Tone ${x.i + 1}` : `Patch ${S.patchLabel(x.i)}`, name: (x.kind === 'tone' ? T.getName(x.data) : S.patchName(x.data)).trim(), object: x.kind, data: x.data, msgs: [m] }); });
  return out;
}
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

const def = {
  simulate,
  coverage: `Edits all settings of the tones and patches of the memory cartridge (M-64C), with their names, and stores them. The ${NAME} takes no single changes over MIDI, only the whole cartridge. From its own operating system (2.30); checked against that running in an emulator, not on a real ${NAME}.`,
  sysex: { manufacturer: [0x41] },
  deviceId: false, identity: false, // the messages carry the MIDI channel; no answer to an identity request
  deviceIds: compatibleIds('roland-jx10'),
  // measured in the emulator: a part is in the cartridge 85 ms after it came; nothing is taken for about 2 s after the end
  gapAfter: (b) => (b[0] !== 0xf0 ? ((b[0] & 0xf0) === 0xc0 ? 20 : 0) : b[2] === OP.EOD ? 2200 : b[2] === OP.DAT ? 30 : 60),
  unitSetup: [
    { name: 'UPPER CHANNEL', value: 'the channel chosen here', where: 'MIDI settings, 20 on the display', required: true, need: 'everything this editor does.' },
    { name: 'SYSTEM EXCLUSIVE', value: 'ON', where: 'MIDI settings, 11 on the display', required: true, need: 'reading and writing the cartridge.' },
    { name: 'PATCH MEMORY CH', value: 'the channel chosen here', where: 'MIDI settings, 10 on the display', need: 'choosing patches from here.' },
    { name: 'Memory cartridge', value: 'an M-64C in the slot', where: 'PROTECT switch OFF for storing', required: true, need: 'everything this editor does.', more: 'COPY INTERNAL MEMORY TO CARTRIDGE and COPY CARTRIDGE TO INTERNAL MEMORY on the display bring sounds out and back.' },
  ],
  recognise: (raw) => S.isOwn(raw) && (!!S.blockOf(raw) || !!S.storeOf(raw)), isOwn: S.isOwn, isRequest: (raw) => raw?.[2] === OP.RQD,
  completeDump: async (g) => {
    const image = await readCart(g);
    if (!image) return;
    await g.host.library.put({ device: g.entry.id, name: 'Cartridge', bytes: joinMsgs(S.cartMsgs(chOf(g.ctx), image).map((m) => Uint8Array.from(m))), kind: 'sysex', notes: `${NAME} cartridge, ${new Date().toLocaleString()}: 50 tones, 64 patches` });
    g.emit?.('library');
  },
  completeDumpTitle: 'Read the whole cartridge (about 70 seconds) and save it in the Branch Library',
  describe, libraryItems,
  /** Whatever goes: one whole image, the last one of the list or the one read here, with the single sounds put into it. */
  tidySend: (msgs, ctx) => {
    const stores = msgs.map(S.storeOf).filter(Boolean), base = S.cartImages(msgs).at(-1) ?? imageOf(ctx), rest = msgs.filter((m) => !S.isOwn(m));
    if (!base || !msgs.some((m) => S.isOwn(m))) return rest;
    const im = stores.reduce((o, x) => (x.kind === 'tone' ? S.withTone(o, x.i, x.data) : S.withPatch(o, x.i, S.pack(x.data))), base);
    return [...S.cartMsgs(chOf(ctx), im), ...rest].map((m) => Uint8Array.from(m));
  },
  skipOnSend: (raw, ctx) => (S.storeOf(raw) && !imageOf(ctx) ? 'sounds: read the cartridge first (Tone page), then send again' : null),
  sendQuestion: (msgs, ctx) => {
    const im = S.cartImages(msgs).at(-1), have = imageOf(ctx);
    if (!im || (have && same(im, have))) return null; // a store: asked already
    return `This writes the whole cartridge in the ${NAME}: all 50 tones and 64 patches on it are replaced. Its PROTECT switch must be OFF. It takes 7 seconds. Go on?`;
  },
  /** Each part is confirmed; the end puts the image into the copy kept here. */
  awaitOnSend: (raw, ctx) => {
    if (!S.isOwn(raw) || ![OP.WSD, OP.DAT, OP.EOD].includes(raw[2])) return null;
    const s = stateOf(ctx), list = raw[2] === OP.WSD ? (s.arriving = []) : s.arriving ?? [];
    if (raw[2] === OP.DAT) list.push(raw);
    return { timeout: 3000, answer: (r) => S.isOwn(r) && [OP.ACK, OP.ERR, OP.RJC].includes(r[2]), ok: (r) => { const good = r[2] === OP.ACK; if (good && raw[2] === OP.EOD) { s.image = S.cartImages(list)[0] ?? s.image; s.arriving = null; } return good; } };
  },
  objects: [tone, patch],
  midiNotes: [
    'Program change on the PATCH MEMORY CH: 1-64 the internal patches A1-H8, 65-128 the cartridge\'s.',
    'Program change on the UPPER and LOWER CHANNEL, when they differ from it: tones 1-100 of that half.',
    'Controllers, bender and aftertouch can be switched on and off for each half in the MIDI settings.',
  ],
  _test: { stateOf, fw },
};
withFirmware(def, fw, ['tone']);
export default def;
