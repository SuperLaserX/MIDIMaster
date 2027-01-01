// Korg Kaoss Pad KP3+ (2013) and KP3 (2006): an effects unit played on a touch pad, with 150 (KP3: 128) fixed effect programs, 8 program memories (each with a recorded
// pad motion) and four sample banks. kaossPad({ ... }) makes the editor. Everything here comes from the KP3+'s own program, run in an emulator
// (tools/korg/kopro/machine.mjs, docs/devices/korg-kaoss-pad-kp3.md); the KP3 comes from its MIDI implementation. The messages are those of the Kaossilator Pro: korg-kaoss-messages.js.
import { messages, channelOf as ch } from './korg-kaoss-messages.js';
import * as D from './korg-kaosspad-data.js';
import * as S from './korg-kaosspad-sample.js';
import { simulator } from './korg-kaosspad-sim.js';
import { translators } from './korg-kaosspad-translate.js';
import { playPage, banksPage } from './korg-kaoss-pages.js';
import { playOf, samplesOf, motionCard, changeMotion } from './korg-kaosspad-pages.js';

/** The menus of the unit: SHIFT and a memory button, turn PROGRAM/BPM; WRITE lights up when something changed, and stores it. */
const MENU = 'SHIFT + PROGRAM MEMORY', SETUP = [
  { name: 'GLCh', value: 'the channel selected here', where: `${MENU} 5, GLCh, then WRITE`, need: 'everything this editor sends and reads.', required: true },
  { name: 'SYSE', value: 'EnA', where: `${MENU} 4, SYSE, then WRITE`, need: 'everything this editor reads and stores.', required: true },
  { name: 'Prog, CC, notE', value: 'EnA', where: `${MENU} 4, then WRITE`, need: 'the page Play and selecting programs.' },
];

/** U: { id, name, product (its byte in every message), programs, version (its answer to an identity request), short: the older ID of one byte,
 *       motion: false: what a motion says is not known, menus: false: nor where its menus are, coverage } */
export function kaossPad(U) {
  const { name, programs, motion = true, menus = true } = U, B = U.short ? { ...S, ...S.shortBanks } : S, X = messages(U, { size: D.MEMORY_SIZE, isMemory: (d) => D.isMemory(d, programs, motion), isGlobal: D.isGlobal, noun: 'sample', B, text: (head) => S.headText(S.readHead(head)) }), { talk, select } = X.parts;
  const settings = (ctx) => (ctx?.loaded?.has?.('global') ? ctx.data?.global : null), live = (ctx, what, v) => { const n = D.liveCC(settings(ctx), what); return n === null ? null : [Uint8Array.from([0xb0 | ch(ctx), n, v])]; };
  const program = {
    key: 'program', page: 'Program memory', label: 'Program memory', icon: '◆', size: D.MEMORY_SIZE, cols: 2, params: D.memoryParams(U), init: D.initMemory, ...X.memoryObject,
    note: `Program, FX Depth and Hold change on the ${name} at once. ${motion ? 'The pad place and the motion count when a memory button calls the memory: store them first.' : 'The pad place counts when a memory button calls the memory: store it first. A recorded pad motion is kept as it is.'}`,
    ...(motion ? { groupInfo: { 'Pad motion': { note: 'Drag over the pad to draw a motion of up to four seconds. The button PAD MOTION plays it, over and over.', draw: motionCard } } } : {}),
    generator: { exclude: (p) => p.key === 'motion' },
    sendParam: (p, v, _d, ctx) => (p.key === 'program' ? select(v, ch(ctx)) : p.key === 'depth' ? live(ctx, 'depth', v) : p.key === 'hold' ? live(ctx, 'hold', v ? 127 : 0) : null),
    receive: (raw, d, ctx) => {
      if (raw[0] === (0xb0 | ch(ctx))) for (const [what, at, now] of [['depth', 6, raw[2]], ['hold', 1, raw[2] ? 1 : 0]]) if (raw[1] === D.liveCC(settings(ctx), what)) { if (d[at] === now) return null; const y = Uint8Array.from(d); y[at] = now; return y; }
      return X.programHeard(raw, d, ctx);
    },
    actions: [
      ...(motion ? [{ label: 'Clear motion', title: 'Take the pad motion out of this memory; Store writes it', run: (api) => changeMotion(api.g, api.data, []) }] : []),
      { label: 'Init', title: 'The first program with the pad in the middle and no motion; nothing is stored', run: (api) => { const d = D.initMemory(); api.setData(d); api.send(select(d[0], ch(api.ctx))); } },
    ],
    patchKinds: ['effect'], ...translators(U),
  };
  const globalObj = {
    key: 'global', page: 'Global', label: 'Global', icon: '⚙', size: D.GLOBAL_SIZE, cols: 3, params: D.GLOBAL, init: D.initGlobal, ...X.globalObject,
    sections: [{ key: 'midi', label: 'MIDI' }, { key: 'unit', label: 'Unit' }, { key: 'control', label: 'External Control: pad' }, { key: 'buttons', label: 'External Control: buttons', rows: { match: new RegExp(`^(${D.BUTTON_NAMES.join('|')})$`), title: 'Buttons', head: 'Button', note: 'What the buttons send in External Control.' } }],
    groupInfo: { Pad: { note: `External Control${menus ? ` (${MENU} 8)` : ''} plays other devices from the pad.` } }, nameField: { ...D.LIGHT_TEXT, section: 'unit', card: 'Pad text' },
  };
  const page = { ...U, talk, select, memory: program, play: playOf(name), bank: samplesOf(B) };
  return {
    ...X.def, unitSetup: menus ? SETUP : SETUP.map((x) => ({ ...x, where: 'the MIDI settings of the unit, then WRITE' })), simulate: simulator(U),
    coverage: U.coverage ?? `Edits and stores the eight program memories with their pad motions, and every global setting with the assignments of External Control. Plays the pad and all ${programs.length} programs. Reads and writes the four sample banks as WAV files. Checked with its own program in an emulator, not on hardware.`,
    objects: [program, globalObj],
    pages: [{ key: 'play', label: 'Play', icon: '▣', view: (root, g) => playPage(root, g, page) }, { key: 'samples', label: 'Samples', icon: '∿', view: (root, g) => banksPage(root, g, page) }],
    midiNotes: [
      programs.length > 128 ? 'Program change with bank select (CC 0 = 0, CC 32 = 0 or 1) selects a program.' : 'Program change selects a program.', 'The controllers of the pad, FX Depth, the level slider and Hold, and the notes of the sample banks, are set on the Global page.',
      'The unit forgets its samples when it is switched off, unless they are on its memory card.', 'No message reads or writes the FX Release and FX Depth that the unit keeps for each program.',
    ],
    _test: { ...X.parts, program, globalObj, U, B },
  };
}
