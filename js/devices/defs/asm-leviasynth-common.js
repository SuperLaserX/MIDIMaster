// ASM Leviasynth Keyboard and Desktop: sounds with their sequences, Multis, live changes. Built from ASM's owner's manual
// 1.2.1 and its SysEx Specification 1.2.0; the unit's program is encrypted and was not opened. docs/devices/asm-leviasynth.md.
//
// Stored sounds go over the unit's USB serial port (-link.js). A change plays at once where the manual gives it a controller;
// everything else goes with Store: nothing reads or writes the sound being edited.

import { toast } from '../../core/ui/dom.js';
import { algorithmTile } from './yamaha-dx-draw.js';
import * as X from './asm-leviasynth-codec.js';
import * as P from './asm-leviasynth-params.js';
import * as S from './asm-leviasynth-sound.js';
import { ALGORITHMS } from './asm-leviasynth-data.js';
import { soundToCommon, soundFromCommon } from './asm-leviasynth-translate.js';
import { linkOf, ready, linkAvailable, TYPE_NAME } from './asm-leviasynth-link.js';
import { completeDump, linkPage, FILES, readFile } from './asm-leviasynth-library.js';
import { simulate } from './asm-leviasynth-sim.js';

const ch = (ctx) => (ctx?.channel ?? 0) & 15;
export const MULTI_BANK_CC = 18;
/** Bank select and program change (manual p. 151); a Multi is bank 18-22. */
export const select = (bank, slot, ctx) => [[0xb0 | ch(ctx), 0, 0], [0xb0 | ch(ctx), 32, bank], [0xc0 | ch(ctx), slot]];

const editors = new WeakMap(); // an editor's objectData -> the editor
const editorOf = (ctx) => (ctx?.data ? editors.get(ctx.data) ?? null : null);
/** Follows the knobs of the unit while its Parameter TX is on CC. */
function follow(g) {
  if (g.objectData) editors.set(g.objectData, g);
  if (g.leviaFollows || !g.transport?.on) return; g.leviaFollows = true; let timer = null;
  const off = g.transport.on('midi', (m) => {
    const d = g.objectData?.sound; if ((m[0] & 0xf0) !== 0xb0 || !d || !P.applyCc(d, m[1], m[2])) return;
    timer ??= setTimeout(() => { timer = null; g.emit?.('object', 'sound'); }, 80);
  });
  g.offs?.push(() => { off?.(); clearTimeout(timer); });
}

const envelope = (s, sustain = 'EnvSustain') => { const k = (n) => `${s}${n}`; return { keys: { delay: k('EnvDelay'), attack: k('EnvAttack'), hold: k('EnvHold'), decay: k('EnvDecay'), sustain: k(sustain), release: k('EnvRelease') } }; };
for (const p of P.PARAMS) if (p.cc === undefined) { p.stored = true; p.generator = false; }

/** One bank of names or places, read in one go. */
async function readBank(g, places, each, stop) { const L = await ready(g); await L.transfer(async () => { for (const [i, p] of places.entries()) { if (stop?.()) return; each(i, await L.get(p)); } }); }
/** A store over the link; what fails is said and `stored` answers false. */
const failed = new WeakSet();
const store = (place) => (b, i, ctx, d) => {
  const g = editorOf(ctx); if (!g) return [];
  const L = linkOf(g); L.lastStore = ready(g).then((l) => l.store([{ ...place(b), slot: i, data: Uint8Array.from(d) }])).then((bad) => !bad.length, (err) => { if (err.code !== 'none' && !failed.has(err)) { failed.add(err); toast(err.message, 'warn', 9000); } return false; });
  return [];
};
const stored = (bank) => async (api, b, i) => { const ok = await linkOf(api.g).lastStore; if (ok) try { await api.send(select(bank(b), i, api.ctx)); } catch { /* no MIDI port: the unit is not asked to open it */ } return !!ok; };

const sound = {
  key: 'sound', page: 'Sound', icon: '◆', label: 'Sound', init: S.initPatch, params: P.PARAMS, sections: P.SECTIONS, layout: P.LAYOUT, cols: 3,
  groupInfo: {
    ...Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8].flatMap((o) => [[`Envelope ${o}`, { envelope: envelope(`o${o}`) }], ...(o === 1 ? [['Oscillator 1', { note: 'Wave names follow the list in the manual.' }]] : [])])),
    ...Object.fromEntries([1, 2, 3, 4, 5].map((e) => [`ENV ${e}`, { envelope: envelope(`e${e}`), ...(e < 4 ? { note: ['Moves the digital filter.', 'Moves the analog filter.', 'The amplifier\'s envelope.'][e - 1] } : {}) }])),
    ...Object.fromEntries([1, 2, 3, 4, 5].map((n) => [`LFO ${n} steps`, {
      pattern: ({ data }) => ({ length: 64, stepLabel: (i) => String(i + 1), lanes: [{ label: 'Level', kind: 'bar', min: 0, max: 1024, zero: 512, end: () => P.get(data, `Lfo[${n - 1}].LfoSteps`), header: [P.BY_KEY.get(`l${n}LfoSteps`), P.BY_KEY.get(`l${n}LfoSemiLock`)], steps: Array.from({ length: 64 }, (_, s) => P.BY_KEY.get(`l${n}LfoStep${s}`)) }] }),
    }])),
    Algorithm: { draw: ({ data }) => algorithmTile(P.algorithmOf(data), { on: (o) => !P.get(data, `Op[${o - 1}].Mute`) }) },
    'Custom algorithm': { note: 'Direct out, on the page of each oscillator, makes it a carrier. OSC 1 is always one.' },
    'Mod matrix': { note: 'Names follow the order of the manual. A number shows a target that ASM has not named.' },
    Quantize: { note: 'The unit keeps these. ASM has not published what the numbers mean.' },
  },
  galleries: [{ key: 'algorithm', page: 'Algorithm', icon: '⋔', param: 'AlgoSelect', note: 'Bottom row: carriers. Lines: modulation.', after: 'algo', label: (v) => `Algorithm ${v}`, draw: ({ value }) => algorithmTile(ALGORITHMS[value - 1]) }],
  emptySection: (s) => (s === 'steps' ? 'No LFO is set to Step.' : 'Nothing to set here.'),
  note: 'Open a sound with Edit in the list. Settings with a controller play at once, in 128 steps; the exact value and all others go with Store.',
  name: S.soundName, setName: (d, n) => S.NAME.set(d, n), nameField: [S.NAME, S.CATEGORY, S.AUTHOR, ...S.MACROS],
  sendParam: (p, _v, d, ctx) => { const m = P.ccOf(p, d, ch(ctx)); return m ? [m] : null; },
  receive: (() => { let pieces = []; return (raw) => { const p = X.parseDump(raw); if (!p) return null; pieces = p.part ? [...pieces, raw] : [raw]; const x = p.whole ? null : X.joinDumps(pieces)[0]; if (!x) return null; pieces = []; return X.contentOf(x)?.sound ?? null; }; })(),
  fromSyx: (msgs) => dumps(msgs).find((x) => x.object === 'sound')?.data ?? null,
  slots: {
    label: 'Sounds', banks: Array.from({ length: X.BANKS }, (_, b) => [b, b < X.UPPER ? `Bank ${X.bankName(b)}` : `Multi ${X.bankName(b).slice(0, 2)}, ${b < X.LOWER ? 'Upper' : 'Lower'}`]), count: X.SLOTS, slotLabel: X.slotName, name: S.soundName, writable: () => true,
    needs: 'link', storeNeeds: 'link', recallNeeds: null, recall: (b, i, ctx) => select(b, i, ctx), namesOnOpen: false,
    note: 'The list and Store use the USB link. Store reads the place first, keeps it in the Branch Library and checks the result.',
    storeQuestion: (b, i, _ctx, d) => `Store the sound into ${X.slotName(b, i)}? What is there is kept in the Branch Library first.${b < X.LOWER && !X.hasSeq(d) ? ' This sound has no sequence: the sequence of that place is deleted.' : b >= X.LOWER && X.hasSeq(d) ? ' Lower sounds have no sequence of their own: it is left out.' : ''}`,
    scanBank: (api, b, onName, stop) => readBank(api.g, Array.from({ length: X.SLOTS }, (_, slot) => ({ bank: b, slot })), (i, d) => onName(i, S.soundName(d)), stop),
    fetch: async (api, b, i) => { const d = await (await ready(api.g)).read(b, i); try { await api.send(select(b, i, api.ctx)); } catch { /* no MIDI port */ } return d; },
    store: store((bank) => ({ bank })), stored: stored((b) => b),
  },
  toCommon: soundToCommon, fromCommon: soundFromCommon,
  generator: { send: 'params' },
};

const multi = {
  key: 'multi', page: 'Multi', icon: '⧉', label: 'Multi', size: X.MULTI, init: S.initMulti, params: P.MULTI_PARAMS, cols: 2, mainlib: false, needs: 'link',
  note: 'A Multi plays the sounds of the same number in its Upper and Lower banks. Its volumes, zones and other settings are kept as they are: ASM has not published which value is which.',
  name: S.multiTitle, setName: (d, n) => S.MULTI_NAME.set(d, n), nameField: S.MULTI_NAME,
  sendParam: () => null,
  slots: {
    label: 'Multis', banks: Array.from({ length: X.MULTI_BANKS }, (_, b) => [b, `Bank M${b + 1}`]), count: X.SLOTS, slotLabel: X.multiName, name: S.multiTitle, writable: () => true,
    needs: 'link', storeNeeds: 'link', recallNeeds: null, recall: (b, i, ctx) => select(MULTI_BANK_CC + b, i, ctx), namesOnOpen: false,
    storeQuestion: (b, i) => `Store the settings of the Multi into ${X.multiName(b, i)}? What is there is kept in the Branch Library first. Its two sounds stay as they are.`,
    scanBank: (api, b, onName, stop) => readBank(api.g, Array.from({ length: X.SLOTS }, (_, slot) => ({ multi: b, slot })), (i, d) => onName(i, S.multiTitle(d)), stop),
    fetch: async (api, b, i) => { const d = await (await ready(api.g)).readMulti(b, i); try { await api.send(select(MULTI_BANK_CC + b, i, api.ctx)); } catch { /* no MIDI port */ } return d; },
    store: store((b) => ({ multi: b })), stored: stored((b) => MULTI_BANK_CC + b),
  },
};
for (const p of multi.params) p.stored = true;

// ------------------------------------------------------------------ dumps that the unit sends over MIDI
/** What a list of messages holds: [{object, label, name, data, msgs}]. */
function dumps(msgs) {
  const out = [];
  for (const x of X.joinDumps(msgs.map((m) => Uint8Array.from(m)))) {
    const c = X.contentOf(x); if (!c || x.slot >= X.SLOTS) continue; const add = (object, label, name, data) => out.push({ object, label, name, data, msgs: x.raws });
    if (c.sound) { add('sound', `Sound ${x.slotBank < X.SINGLES ? X.slotName(x.slotBank, x.slot) : ''}`.trim(), S.soundName(c.sound), c.sound); continue; }
    const at = X.multiName((x.slotBank + X.MULTI_BANKS - X.UPPER) % X.MULTI_BANKS, x.slot);
    add('multi', `Multi ${at}`, S.multiTitle(c.multi), c.multi); add('sound', `${at} Upper`, S.soundName(c.upper), c.upper); add('sound', `${at} Lower`, S.soundName(c.lower), c.lower);
  }
  return out;
}
const isDump = (raw) => !!X.parseDump(raw);
const can = () => ['cc', 'pc', 'notes', 'bend', 'aftertouch', ...(linkAvailable() ? ['link'] : [])];

/** type: 5 Keyboard, 6 Desktop (ASM's machine type). */
export function leviasynthDefinition(type) {
  const model = type - 4;
  return {
    leviaType: type,
    simulate,
    unitSetup: [
      { name: 'Parameter RX', value: 'CC', where: 'MIDI Parameters: page 3', need: 'changes made here to be heard at once.', required: true, more: 'Parameter TX on CC lets this page follow the unit\'s knobs.' },
      { name: 'Pgm Change RX', value: 'On', where: 'MIDI Parameters: page 3', need: 'opening a sound from its list.' },
      { name: 'Memory Protect', value: 'Off', where: 'Master Settings: page 1', need: 'Store.', more: 'If the unit refuses a store, the editor says so when it reads the place back.' },
    ],
    coverage: 'Over the USB link (Chrome, Edge or the desktop app): reads, edits and stores the 2304 sounds with their sequences and the 640 Multis. Over MIDI: 86 controllers live, sound selection, and the dumps that the unit sends. Built from ASM\'s documents; not checked with the unit\'s encrypted program or on hardware.',
    sysex: { manufacturer: [0x00, 0x20, 0x2b] },
    deviceId: false, identity: false, speedTest: { only: true },
    link: () => ({ key: 'any', label: 'MIDI or USB', can: can(), note: 'MIDI carries controllers and the choice of sounds. Sounds are read and stored over the USB link page.' }),
    linkNeeds: { link: 'Chrome, Edge or the desktop app, for the USB link', reply: 'a message the Leviasynth does not have', sysex: 'a message the Leviasynth does not have' },
    status: (g) => { follow(g); return []; },
    describe: (raw) => { const x = X.parseDump(raw); if (x) return `Leviasynth ${TYPE_NAME[x.model + 4] ?? ''} ${x.whole ? 'bank dump, ' : ''}${X.STATES[x.kind] && !x.whole ? X.STATES[x.kind] : 'sound'} ${x.slotBank < X.SINGLES ? X.slotName(x.slotBank, x.slot) : X.multiName((x.slotBank - X.UPPER) % 5, x.slot)}, piece ${x.part + 1} of ${x.parts}`.replace(/ +/g, ' '); return null; },
    recognise: isDump, isOwn: isDump,
    deviceIds: ['asm-leviasynth-keyboard', 'asm-leviasynth-desktop'],
    libraryItems: (msgs) => { const l = dumps(msgs); return l.length ? l.map((x, i) => ({ key: String(i), ...x })) : msgs.map((m, i) => ({ key: String(i), label: 'Message', name: '', msgs: [m] })); },
    // the unit applies a dump and saves it at once at the place that is selected on it, without an answer
    skipOnSend: (raw) => (isDump(raw) ? 'the unit would store it at the place selected on it, with no copy: open the sound and use Store' : 'message the editor does not know'),
    files: FILES, readFile, completeDump, completeDumpTitle: 'Every sound and Multi, a bank an entry, over the USB link',
    pages: [{ key: 'link', label: 'USB link', icon: '⇄', view: linkPage }],
    objects: [{ ...sound, toSyx: (d) => X.dumpSound(d, { model }) }, multi],
  };
}
