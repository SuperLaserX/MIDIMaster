// Yamaha RS7000 Music Production Studio (OS 1.22, 2001): a sampler, tone generator and sequencer. Live over MIDI, one way: the 16 parts with
// their MIDI channels page and mixer, the three effects, the master effect, system settings, A/D input and master EQ (yamaha-rs7000-tg.js),
// and the section A-P of the style shown. The values go into the song or style the unit shows; nothing can be read back. Songs, styles,
// phrases, chains, samples and Utility settings travel only in files on its card or SCSI disk (yamaha-rs7000-files.js, -samples.js,
// -setup.js); their pages: yamaha-rs7000-ui.js. docs/devices/yamaha-rs7000.md.

import { h, toast, shortNote } from '../../core/ui/dom.js';
import * as X from './yamaha-rs7000-tg.js';
import * as TR from './yamaha-rs7000-translate.js';
import { rs7000Simulator } from './yamaha-rs7000-sim.js';

const ONE_WAY = 'The RS7000 sends nothing back: the page starts from the values of an empty style and shows what was last sent from here.';
const KEPT = 'The values go into the song or style shown and stay there.';
const KEPT_PARTS = `${KEPT} But in a style, a track set to the voice of its phrase gets that voice again when the style opens.`;

/** The pages on files, loaded when they open. */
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
      try { await g.client.send(X.sectionMessage(n)); g.rs7000Section = n; draw(); } catch (err) { g.error(err, 'Changing the section'); }
    };
    const box = h('div');
    const draw = () => box.replaceChildren(h('div.obj-top', h('h1', 'Sections'), shortNote('In pattern mode the RS7000 goes to the section you click, at its own next change point (Utility, Pattern Quantize). Start and stop it on the unit: with MIDI Sync at INTERNAL it takes no start message.')),
      h('div.card.fw-card', h('div.row', LETTERS.map((l, n) => h(`button.btn${g.rs7000Section === n ? '.primary' : ''}`, { 'aria-label': `Section ${l}`, disabled: !g.connected, onclick: () => send(n) }, l)))));
    draw(); root.append(box);
    return { destroy() { box.remove(); } };
  },
};
const PAGES = [SECTIONS,
  filePage('song', 'Song', '♫', () => import('./yamaha-rs7000-ui-song.js').then((m) => m.songPage)),
  filePage('pattern', 'Pattern', '▦', () => import('./yamaha-rs7000-ui-style.js').then((m) => m.patternPage)),
  filePage('phrases', 'Phrases', '♪', () => import('./yamaha-rs7000-ui-style.js').then((m) => m.phrasesPage)),
  filePage('chain', 'Pattern chain', '⛓', () => import('./yamaha-rs7000-ui-song.js').then((m) => m.chainPage)),
  filePage('samples', 'Samples', '∿', () => import('./yamaha-rs7000-ui-samples.js').then((m) => m.samplesPage)),
  filePage('setup', 'Setup', '⚙', () => import('./yamaha-rs7000-ui.js').then((m) => m.setupPage)),
  filePage('disk', 'Files', '▣', () => import('./yamaha-rs7000-ui.js').then((m) => m.diskPage)),
];

/** Messages the editor never sends to the RS7000: a text why, or null. */
function neverSend(raw) {
  if (raw?.[0] !== 0xf0 || raw[1] !== 0x43) return null;
  if ((raw[2] & 0xf0) === 0x10 && raw[3] === 0x18) return 'the message that starts the RS7000\'s test program, which holds its Factory Set';
  if (raw[2] === 0x7e && raw[4] > 15) return 'a section number the RS7000 does not have';
  return null;
}
const files = (key, more = {}) => ({
  sendAll: { memory: true, label: 'Send to RS7000', title: `Everything on this page. ${key === 'parts' ? KEPT_PARTS : KEPT}`, build: (d) => X.objectMessages(key, d), ...more },
  toSyx: (d) => X.objectMessages(key, d).flat(),
  fromSyx: (msgs) => { const r = X.applyMessages(key, msgs, X.INIT[key]()); return r.count ? r.data : null; },
});
const recognise = (raw) => X.isRs(raw) && !!X.placeOf(raw);
const LABELS = { system: 'System', master: 'Master effect', effects: 'Effects', parts: 'Parts 1-16' };
function libraryItems(msgs) {
  const items = new Map();
  for (const m of msgs) {
    const key = X.placeOf(m) ?? 'other';
    if (!items.has(key)) items.set(key, { key, label: LABELS[key] ?? 'Other messages', name: '', object: LABELS[key] ? key : null, msgs: [] });
    items.get(key).msgs.push(m);
  }
  return [...items.values()];
}

const def = {
  coverage: 'Sets the RS7000\'s tone generator live: the 16 parts (MIDI channels page, mixer), the three effects, the master effect, A/D input, master EQ and tuning, and changes the section of the style that plays. Songs, styles, phrases, pattern chains, samples and Utility settings are not reachable over MIDI: edit them in the RS7000\'s files, with MIDI file and WAV import and export. Checked with its own OS in an emulator, not with a real RS7000.',
  sysex: { manufacturer: [X.YAMAHA], deviceIdDefault: 0 }, deviceId: false,
  link: ({ output = '' } = {}) => ({ key: 'din', label: `MIDI IN ("${output}")`, short: 'MIDI IN', can: ['sysex', 'cc', 'nrpn', 'pc', 'notes', 'bend'], note: 'The RS7000 takes settings and answers none: the editor sends, nothing comes back.' }),
  linkNeeds: { reply: 'answers, which the RS7000 does not give' },
  gapAfter: (raw) => (X.isRs(raw) ? 10 : 0),
  unitSetup: [
    { name: 'MIDI Filter, Exclusive IN', value: 'on (not cut)', where: 'UTILITY', need: 'every page that sends live.', required: true, more: 'This is how it is delivered. Note, Control Change and Program Change IN must pass as well for playing from the editor.' },
    { name: 'Echo Back', value: 'THRU A or OFF', where: 'UTILITY, MIDI Setup 1/2', need: 'playing each part on its own channel.', more: 'THRU A is how it is delivered. With MONITOR(REC) every channel plays the selected track.' },
  ],
  recognise, isOwn: X.isRs, neverSend, libraryItems,
  simulate: () => rs7000Simulator(),
  pages: PAGES,
  groove: { pages: ['mixer'], mixer: { object: 'parts', label: (i) => X.partLabel(i) } },
  objects: [
    {
      key: 'parts', page: 'Parts', icon: '▦', label: 'Parts', size: X.PARTS * X.PART_SIZE, init: X.INIT.parts, params: X.PARAMS.parts, sendParam: X.sendParam, cols: 3,
      sections: Array.from({ length: X.PARTS }, (_, p) => ({ key: `p${p}`, label: X.partLabel(p) })), sectionLabel: 'Part',
      toCommon: TR.partsToCommon, fromCommon: TR.partsFromCommon,
      groupInfo: { 'LFO user wave': { note: 'The steps make one turn of the LFO, each a value from 0 to 127. They count with LFO Wave at USER.', steps: { lanes: { '': 'Value' }, hints: { '': 'What the LFO gives in this part of its turn' }, end: 'Step Count' } } },
      multi: {
        page: 'MIDI channels', label: 'Parts', count: X.PARTS, section: (i) => `p${i}`, partLabel: X.partLabel,
        columns: [
          { label: 'Bank', params: ['Bank'] }, { label: 'Voice', params: ['Voice'], role: 'patch' }, { label: 'Volume', params: ['Volume'], role: 'level' }, { label: 'Pan', params: ['Pan'], role: 'pan' },
          { label: 'Reverb', params: ['Reverb Send'], role: 'send' }, { label: 'Delay', params: ['Delay Send'], role: 'send' }, { label: 'Variation', params: ['Variation Send'], role: 'send' },
        ],
        note: 'Part 1 is always on channel 1, part 2 on channel 2, and so on. The tracks of a song or style play the same parts, unless Out Channel (TG) says another one.',
      },
      note: `${ONE_WAY} ${KEPT_PARTS}`, ...files('parts'),
    },
    {
      key: 'effects', page: 'Effects', icon: '≋', label: 'Effects', size: X.EFFECTS_SIZE, init: X.INIT.effects, params: X.PARAMS.effects, sendParam: X.sendParam, cols: 3,
      sections: Object.entries(X.FX).map(([key, x]) => ({ key, label: x.label })), sectionLabel: 'Effect',
      toCommon: TR.effectsToCommon, fromCommon: TR.effectsFromCommon, note: `${ONE_WAY} ${KEPT}`, ...files('effects'),
    },
    {
      key: 'master', page: 'Master effect', icon: '★', label: 'Master effect', size: X.MASTER_SIZE, init: X.INIT.master, params: X.PARAMS.master, sendParam: X.sendParam,
      note: `${ONE_WAY} First choose the same effect on the RS7000 (MASTER EFFECT, keys 1-8): no message changes it, and its settings go to the effect the unit shows.`,
      ...files('master', { title: 'The settings of the effect on this page, for the same effect on the unit.', question: (d) => `Is ${X.MASTER[d[0]][0]} chosen on the MASTER EFFECT page of the RS7000? Its settings go to the effect chosen there.` }),
    },
    { key: 'system', page: 'System', icon: '⚙', label: 'System', size: X.SYSTEM_SIZE, init: X.INIT.system, params: X.PARAMS.system, sendParam: X.sendParam, note: `${ONE_WAY} Volume and A/D input go into the song or style shown.`, ...files('system') },
  ],
  midiNotes: [
    'Bank select (CC 0, 32) with program change, volume 7, pan 10, reverb 91, delay 93, variation 94, cutoff 74, resonance 71, attack 73, decay 75, sustain 18, release 72, filter EG 80-83 and 19, LFO 76, 77, 17, 16 and portamento 5 go into the song or style shown, like the settings of these pages.',
    'Banks: 0 GM, 63 LSB 0-9 its own voices, 126 drum kits, 64 LSB 0 samples of the song or style, LSB 1 common samples.',
    'There are no bulk dumps and no requests. With Utility, MIDI Setup 2/2, TG Param Out at OUT A the RS7000 sends the same messages for what you change on its panel.',
  ],
};
def._test = { neverSend, libraryItems, recognise };
export default def;
