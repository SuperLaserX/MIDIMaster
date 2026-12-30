// Korg Kaossilator Pro (2010) and Pro+ (2012): a synthesizer played on a touch pad, with 200 or 250 fixed programs, 8 program memories and
// four loop banks. kaossilator({ ... }) makes the editor of one of them. Everything here comes from the units' own programs, run in an
// emulator (tools/korg/kopro/machine.mjs, docs/devices/korg-kaossilator-pro.md).
// The messages: korg-kaoss-messages.js.
import { messages, channelOf as ch } from './korg-kaoss-messages.js';
import * as D from './korg-kaossilator-data.js';
import * as L from './korg-kaossilator-loop.js';
import { simulator } from './korg-kaossilator-sim.js';
import { translators } from './korg-kaossilator-translate.js';
import { playPage, banksPage } from './korg-kaoss-pages.js';
import { playOf, LOOPS } from './korg-kaossilator-pages.js';

/** U: { id, name, product (its byte in every message), programs, scales, version (its answer to an identity request) } */
export function kaossilator(U) {
  const { name, programs, scales } = U, X = messages(U, { size: D.MEMORY_SIZE, isMemory: (d) => D.isMemory(d, programs, scales), isGlobal: D.isGlobal, noun: 'loop', B: L, text: (head) => L.headText(L.readHead(head)) }), { talk, select } = X.parts;
  // ---------------------------------------------------------------- program memories
  const program = {
    key: 'program', page: 'Program memory', label: 'Program memory', icon: '◆', size: D.MEMORY_SIZE, cols: 2, params: D.memoryParams(U), init: D.initMemory, ...X.memoryObject,
    note: `A program plays at once. Scale, Key and Note Range count when a memory button of the ${name} calls the memory, with Program Load on All settings (Global page).`,
    groupInfo: { 'Also stored': { note: 'As the pad stood when the memory was stored. The unit does not bring back Hold and Program Volume.' } },
    generator: { exclude: (p) => p.readOnly },
    sendParam: (p, v, _d, ctx) => (p.key === 'program' ? select(v, ch(ctx)) : null),
    actions: [{ label: 'Init', title: 'The first program with a plain scale; nothing is stored', run: (api) => { const d = D.initMemory(); api.setData(d); api.send(select(d[0], ch(api.ctx))); } }],
    patchKinds: ['patch'], ...translators(U),
  };

  // ---------------------------------------------------------------- global settings
  const globalObj = {
    key: 'global', page: 'Global', label: 'Global', icon: '⚙', size: D.GLOBAL_SIZE, cols: 3, params: D.GLOBAL, init: D.initGlobal, ...X.globalObject,
    sections: [{ key: 'midi', label: 'MIDI' }, { key: 'unit', label: 'Unit' }, { key: 'control', label: 'External Control: pad' }, { key: 'buttons', label: 'External Control: buttons', rows: { match: /^(Loop bank [A-D]|Memory \d|Gate Arp|Pad Touch)$/, title: 'Buttons', head: 'Button', note: 'What the buttons send in External Control.' } }],
    groupInfo: { Pad: { note: 'External Control (SHIFT + PROGRAM MEMORY 8) plays other devices from the pad.' } }, nameField: { ...D.LIGHT_TEXT, section: 'unit', card: 'Pad text' },
  };

  const page = { ...U, talk, select, memory: program, play: playOf(name), bank: LOOPS };
  return {
    ...X.def, simulate: simulator(U),
    coverage: `Edits and stores the eight program memories and every global setting, with the assignments of External Control. Plays the pad, the gate and all ${programs.length} programs. Reads and writes the four loop banks as WAV files. Checked with its own program in an emulator, not on hardware.`,
    objects: [program, globalObj],
    pages: [{ key: 'play', label: 'Play', icon: '▣', view: (root, g) => playPage(root, g, page) }, { key: 'loops', label: 'Loops', icon: '∿', view: (root, g) => banksPage(root, g, page) }],
    midiNotes: [
      'Program change with bank select (CC 0 = 0, CC 32 = 0 or 1) selects a program.', 'The controllers of the pad, the volume and the gate, and the notes of the loop banks, are set on the Global page.',
      'The unit takes no notes to play its sounds: play them on the pad.', 'The unit forgets its loops when it is switched off.',
    ],
    _test: { ...X.parts, program, globalObj, U },
  };
}
