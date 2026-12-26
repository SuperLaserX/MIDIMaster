// Yamaha RM1x Sequence Remixer (OS 1.13, 1999): a sequencer with an XG tone generator. Live over MIDI, one way: the 16 parts with their
// MIDI channels page and mixer, the effects, master settings and low boost (yamaha-rm1x-xg.js), and the section A-P of the style shown.
// The values go into the song or pattern the unit shows; nothing can be read back. Songs, styles, phrases, chains and Utility settings
// travel only in disk files (yamaha-rm1x-files.js, -setup.js); their pages: yamaha-rm1x-ui.js. docs/devices/yamaha-rm1x.md.

import { h, toast, shortNote } from '../../core/ui/dom.js';
import * as X from './yamaha-rm1x-xg.js';
import * as TR from './yamaha-rm1x-translate.js';
import { rm1xSimulator } from './yamaha-rm1x-sim.js';

const ONE_WAY = 'The RM1x sends nothing back: the page starts from the values of an empty song and shows what was last sent from here.';
const KEPT = 'In song mode the values go into the song shown and stay there.';
const KEPT_FX = `${KEPT} A user style keeps them too; a preset style forgets them when you leave it.`;
const KEPT_PARTS = `${KEPT} In pattern mode most of them last only until the pattern is opened again.`;

/** The pages on disk files, loaded when they open. */
const filePage = (key, label, icon, load) => ({
  key: `files-${key}`, label, icon,
  view(root, g) {
    let page = null, gone = false;
    load().then((view) => { if (!gone) page = view(root, g); }).catch((err) => g.error(err, `Opening the ${label} page`));
    return { destroy() { gone = true; page?.destroy?.(); } };
  },
});
const LETTERS = [...'ABCDEFGHIJKLMNOP'];
const SECTIONS = {
  key: 'sections', label: 'Sections', icon: '▶',
  view(root, g) {
    const send = async (n) => {
      if (!g.connected) { toast('First select the MIDI output on the Connect page.', 'warn'); return; }
      try { await g.client.send(X.sectionMessage(n)); g.rm1xSection = n; draw(); } catch (err) { g.error(err, 'Changing the section'); }
    };
    const box = h('div');
    const draw = () => box.replaceChildren(h('div.obj-top', h('h1', 'Sections'), shortNote('In pattern mode the RM1x goes to the section you click, at its own next change point (Utility, Pattern Quantize). Start and stop it on the unit: with MIDI Sync at INTR it takes no start message.')),
      h('div.card.fw-card', h('div.row', LETTERS.map((l, n) => h(`button.btn${g.rm1xSection === n ? '.primary' : ''}`, { 'aria-label': `Section ${l}`, disabled: !g.connected, onclick: () => send(n) }, l)))));
    draw(); root.append(box);
    return { destroy() { box.remove(); } };
  },
};
const PAGES = [SECTIONS,
  filePage('song', 'Song', '♫', () => import('./yamaha-rm1x-ui-song.js').then((m) => m.songPage)),
  filePage('pattern', 'Pattern', '▦', () => import('./yamaha-rm1x-ui-style.js').then((m) => m.patternPage)),
  filePage('phrases', 'Phrases', '♪', () => import('./yamaha-rm1x-ui-style.js').then((m) => m.phrasesPage)),
  filePage('chain', 'Pattern chain', '⛓', () => import('./yamaha-rm1x-ui-song.js').then((m) => m.chainPage)),
  filePage('setup', 'Setup', '⚙', () => import('./yamaha-rm1x-ui.js').then((m) => m.setupPage)),
  filePage('disk', 'Disk', '▣', () => import('./yamaha-rm1x-ui.js').then((m) => m.diskPage)),
];

/** Messages the editor never sends to the RM1x: a text why, or null. */
function neverSend(raw) {
  if (raw?.[0] !== 0xf0 || raw[1] !== 0x43) return null;
  if ((raw[2] & 0xf0) === 0x10 && raw[3] === 0x18) return raw[5] === 1 ? 'a message that makes the RM1x send its display' : 'the message that starts the RM1x\'s test program, which holds its Factory Set';
  if (raw[2] === 0x7e && raw[4] > 15) return 'a section number the RM1x does not have, which disturbs it';
  return null;
}
const files = (key) => ({
  sendAll: { memory: true, label: 'Send to RM1x', title: `Everything on this page. ${key === 'parts' ? KEPT_PARTS : KEPT_FX}`, build: (d, ctx) => X.objectMessages(key, d, ctx) },
  toSyx: (d, ctx) => X.objectMessages(key, d, ctx).flat(),
  fromSyx: (msgs) => { const r = X.applyMessages(key, msgs, X.INIT[key]()); return r.count ? r.data : null; },
});
const recognise = (raw) => { const m = X.parseXg(raw); return !!m && !m.bulk && !!X.placeOf(m.addr); };
const LABELS = { system: 'System', effects: 'Effects', parts: 'Parts 1-16' };
function libraryItems(msgs) {
  const items = new Map();
  for (const m of msgs) {
    const key = X.placeOf(X.parseXg(m)?.addr)?.key ?? 'other';
    if (!items.has(key)) items.set(key, { key, label: LABELS[key] ?? 'Other messages', name: '', object: LABELS[key] ? key : null, msgs: [] });
    items.get(key).msgs.push(m);
  }
  return [...items.values()];
}

const def = {
  coverage: 'Sets the RM1x\'s tone generator live: the 16 parts (MIDI channels page, mixer), the three effects, master settings and low boost, and changes the section of the style that plays. Songs, user styles, phrases, pattern chains and Utility settings are not reachable over MIDI: edit them in the RM1x\'s disk files and floppy images, with MIDI file import and export. Checked with its own OS in an emulator, not with a real RM1x.',
  sysex: { manufacturer: [X.YAMAHA], deviceIdDefault: 0 }, deviceId: false,
  link: ({ output = '' } = {}) => ({ key: 'din', label: `MIDI IN ("${output}")`, short: 'MIDI IN', can: ['sysex', 'cc', 'nrpn', 'pc', 'notes', 'bend'], note: 'The RM1x takes settings and answers none: the editor sends, nothing comes back.' }),
  linkNeeds: { reply: 'answers, which the RM1x does not give' },
  gapAfter: (raw) => (X.isXg(raw) ? 10 : 0),
  unitSetup: [
    { name: 'MIDI Filter, Exclusive IN', value: 'on (not cut)', where: 'UTILITY', need: 'every page that sends live.', required: true, more: 'This is how it is delivered. Note, Control Change and Program Change IN must pass as well for playing from the editor.' },
    { name: 'Echo Back', value: 'THRU or OFF', where: 'UTILITY', need: 'playing each part on its own channel.', more: 'THRU is how it is delivered. With RecM every channel plays the selected track.' },
  ],
  recognise, isOwn: X.isXg, neverSend, libraryItems,
  simulate: () => rm1xSimulator(),
  pages: PAGES,
  groove: { pages: ['mixer'], mixer: { object: 'parts', label: (i) => X.partLabel(i) } },
  objects: [
    {
      key: 'system', page: 'System', icon: '⚙', label: 'System', size: X.SYSTEM_SIZE, init: X.systemInit, params: X.PARAMS.system, sendParam: X.sendParam,
      note: `${ONE_WAY} The low boost goes into the song or user style shown.`, ...files('system'),
    },
    {
      key: 'effects', page: 'Effects', icon: '≋', label: 'Effects', size: X.EFFECTS_SIZE, init: X.effectsInit, params: X.PARAMS.effects, sendParam: X.sendParam, cols: 3,
      sections: [{ key: 'reverb', label: 'Reverb' }, { key: 'chorus', label: 'Chorus' }, { key: 'variation', label: 'Variation' }], sectionLabel: 'Effect',
      toCommon: TR.effectsToCommon, fromCommon: TR.effectsFromCommon,
      note: `${ONE_WAY} ${KEPT_FX}`,
      groupInfo: { 'Not on the unit\'s screens': { note: 'The RM1x passes these to its tone generator but does not keep them in the song.' } },
      ...files('effects'),
    },
    {
      key: 'parts', page: 'Parts', icon: '▦', label: 'Parts', size: X.PARTS * X.PART_SIZE, init: X.partsInit, params: X.PARAMS.parts, sendParam: X.sendParam, cols: 3,
      sections: Array.from({ length: X.PARTS }, (_, p) => ({ key: `p${p}`, label: X.partLabel(p) })), sectionLabel: 'Part',
      toCommon: TR.partsToCommon, fromCommon: TR.partsFromCommon,
      groupInfo: { [X.LIVE_ONLY]: { note: 'The RM1x plays with these, but they are gone with another song or voice.' } },
      multi: {
        page: 'MIDI channels', label: 'Parts', count: X.PARTS, section: (i) => `p${i}`, partLabel: X.partLabel,
        columns: [
          { label: 'Bank', params: ['Bank'] }, { label: 'Voice', params: ['Voice'], role: 'patch' }, { label: 'Volume', params: ['Volume'], role: 'level' }, { label: 'Pan', params: ['Pan'], role: 'pan' },
          { label: 'Reverb', params: ['Reverb Send'], role: 'send' }, { label: 'Chorus', params: ['Chorus Send'], role: 'send' }, { label: 'Variation', params: ['Variation Send'], role: 'send' },
        ],
        note: 'Part 1 is always on channel 1, part 2 on channel 2, and so on. The tracks of a song or pattern play the same parts, unless Out Channel (To TG) says another one.',
      },
      note: `${ONE_WAY} ${KEPT_PARTS}`, ...files('parts'),
    },
  ],
  midiNotes: [
    'Bank select (CC 0, 32) with program change, volume 7, pan 10, reverb 91, chorus 93, variation 94, cutoff 74, resonance 71, attack 73, decay 75, release 72, portamento 65 and 5 go into the song shown, like the settings of these pages.',
    'Kits: bank 126, programs 1-46 (bank 127: GM Drum). Its own voices: bank 63, LSB 0-6. GM voices: bank 0.',
    'Bulk dumps, requests and drum setup messages (30-31) are ignored.',
  ],
};
def._test = { neverSend, libraryItems, recognise };
export default def;
