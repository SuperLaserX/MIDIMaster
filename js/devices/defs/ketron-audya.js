// Ketron Audya: an arranger keyboard. Its 16 GM parts, its keyboard parts, effects, master settings, microphone, Voicetron, notes of the grooves and
// panel buttons. It does not send its settings. From its manual, checked in its own OS 5.4C in an emulator: docs/devices/ketron-audya.md.
// Settings: ketron-audya-params.js. Messages: ketron-audya-codec.js. Sounds: ketron-audya-data.js. Buttons: ketron-audya-panel.js.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { fromBase64, toBase64 } from '../../core/mainlib/format.js';
import { clamp, hashBytes, nearestName, tidy } from './translate-helpers.js';
import { BANKS, DRUMS, GROOVE } from './ketron-audya-data.js';
import * as P from './ketron-audya-params.js';
import * as C from './ketron-audya-codec.js';
import * as B from './ketron-audya-panel.js';

const UNIT = 'Audya', { PAGES, upTo } = P, KEYS = Object.keys(PAGES);
const TITLE = { gm: 'GM parts', keyboard: 'Keyboard parts', effects: 'Effects', master: 'Master', micro: 'Microphone', voicetron: 'Voicetron', drums: 'Groove notes' };
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
B.setRegistrationAt(PAGES.keyboard.at(P.KEYBOARD.findIndex((p) => p.title === 'Registration'), 'rx'));

// ---------------------------------------------------------------- files
/** The pages in a list of messages: a page needs half of its settings at least. */
function pagesIn(msgs) {
  const read = (input) => { const u = new C.Unit(input); for (const raw of msgs) u.handle(raw); return u; }, gm = read('gm'), keyboard = read('keyboard');
  return KEYS.flatMap((k) => { const u = k === 'keyboard' ? keyboard : gm; return 2 * [...u.set].filter((x) => x.startsWith(`${k}|`)).length >= PAGES[k].wires.length ? [{ key: k, data: u.pages[k] }] : []; });
}
const libraryItems = (msgs) => pagesIn(msgs).map(({ key, data }) => ({ key, label: TITLE[key], name: '', object: key, data, msgs: C.allOf(key, data) }));

// ---------------------------------------------------------------- pages
const startAction = (key) => ({ label: 'Start values', title: `${TITLE[key]}: this page and the unit go to the same start values`, sends: true, run: async (api) => {
  const d = PAGES[key].init(); if (!(await api.confirm('Start values', `${TITLE[key]} of the ${UNIT} and of this page go to the start values. The unit forgets them when it is switched off.`, 'Send'))) return false;
  api.send(C.allOf(key, d)); api.g.setObjectData(key, d); return true;
} });
const NOTE = `The ${UNIT} cannot send its settings. Click Start values to begin with the values shown here.`;
const page = (key, x) => {
  const im = PAGES[key];
  return {
    key, page: TITLE[key], label: TITLE[key], size: im.size, init: () => im.init(), params: im.params, groupInfo: im.info, cols: 3, autoLoad: false, name: () => '', actions: [startAction(key)],
    sendParam: (p, _v, d) => C.messagesOf(key, p.wire, d),
    sendAll: { label: 'Send to unit', memory: false, title: `Put this page on the ${UNIT} now. It keeps nothing at power off`, build: (d) => C.allOf(key, d) },
    toSyx: (d) => C.allOf(key, d), fromSyx: (msgs) => pagesIn(msgs).find((s) => s.key === key)?.data ?? null, ...x,
  };
};

// ---------------------------------------------------------------- the parts and the shared model of the Head Library
const FAMILY = 'ketron-audya', num = (v) => typeof v === 'number' && Number.isFinite(v);
const VOICES = [...BANKS.keys()].filter((k) => BANKS[k].kind === 'voice' && BANKS[k].all).flatMap((k) => BANKS[k].sounds.map(([v, l]) => ({ k, v, name: l.slice(4) })));
function translator(key) {
  const im = PAGES[key], AT = im.parts.map((_, i) => Object.fromEntries(['bank', 'sound', 'volume', 'pan', 'coarse', 'fine', 'rx'].map((k) => [k, im.at(i, k)]))), full = [...AT.keys()].filter((i) => im.parts[i].kind === 'gm' || im.parts[i].kind === 'sound'), drum = [...AT.keys()].filter((i) => im.parts[i].kind === 'drum');
  const nameOf = (o, d) => BANKS[d[o.bank]]?.sounds.find(([x]) => x === d[o.sound])?.[1].slice(4) ?? '';
  return {
    toCommon: (d) => ({
      model: COMMON_MODEL, kind: 'performance', name: '', keyMode: 'multi',
      parts: AT.filter((o) => o.bank !== undefined).map((o) => ({ on: d[o.rx] > 0, channel: Math.max(0, d[o.rx] - 1), drum: !!BANKS[d[o.bank]] && BANKS[d[o.bank]].kind !== 'voice', bank: d[o.bank], program: d[o.sound], name: nameOf(o, d), level: d[o.volume] / 127, pan: o.pan === undefined ? 0 : Math.max(-1, (d[o.pan] - 64) / 63), transpose: o.coarse === undefined ? 0 : d[o.coarse] - 64, fine: o.fine === undefined ? 0 : Math.round((d[o.fine] - 64) * 100 / 64) })),
      extra: { family: FAMILY, model: `${FAMILY}/${key}`, parts: toBase64(Uint8Array.from(d)), match: hashBytes(Array.from(d)) },
    }),
    fromCommon(c, base) {
      const r = emptyReport(), own = c?.extra?.model === `${FAMILY}/${key}` && c.extra.parts ? fromBase64(c.extra.parts) : null;
      if (own?.length === im.size) { r.mapped.push('every setting'); return { data: own, report: r }; }
      const d = base?.length === im.size ? Uint8Array.from(base) : im.init(), list = (c?.parts ?? []).filter((p) => p && p.on !== false), drums = list.filter((p) => p.drum), voices = list.filter((p) => !p.drum); let found = 0, asked = 0;
      const put = (p, i) => {
        const o = AT[i]; if (num(p.level)) d[o.volume] = clamp(Math.round(p.level * 127), 0, 127); if (num(p.pan)) d[o.pan] = clamp(Math.round(p.pan * 63) + 64, 0, 127);
        if (num(p.transpose) && o.coarse !== undefined) d[o.coarse] = clamp(p.transpose + 64, 40, 88); if (num(p.fine) && o.fine !== undefined) d[o.fine] = clamp(Math.round(p.fine * 0.64) + 64, 0, 127);
        if (p.drum) return; asked++; const n = p.name ? nearestName(p.name, VOICES.map((v) => v.name)) : -1; if (n >= 0) { d[o.bank] = VOICES[n].k; d[o.sound] = VOICES[n].v; found++; }
      };
      voices.slice(0, full.length).forEach((p, k) => put(p, full[k])); drums.slice(0, drum.length).forEach((p, k) => put(p, drum[k]));
      if (list.length) r.mapped.push('Parts: volume, pan, tuning'); else r.approximated.push('The parts stay as they are');
      if (found) r.approximated.push(`Sounds: ${found} with the nearest name`); if (found < asked) r.dropped.push(`Sounds of ${asked - found} part(s): no name to go by`);
      if (voices.length > full.length || drums.length > drum.length) r.dropped.push(`Parts beyond ${full.length}, and drum parts beyond ${drum.length}`);
      return { data: d, report: tidy(r) };
    },
  };
}
const partSection = (i) => `p${i}`, col = (label, param, role) => ({ label, params: [param], ...(role ? { role } : {}) });
const partsObject = (key, icon, note, multiNote) => {
  const im = PAGES[key], title = (i) => im.parts[i].title;
  return page(key, {
    icon, note: `${note} ${NOTE}`, sections: [{ key: 'all', label: 'Parts' }, ...im.parts.map((p, i) => ({ key: partSection(i), label: p.title }))],
    multi: { tab: 'all', label: 'Parts', count: im.parts.length, section: partSection, partLabel: title, on: (i, d) => d[im.rx[i]] > 0, note: multiNote,
      columns: [col('Receive', 'Receive', 'channel'), col('Send', 'Send'), col('Bank', 'Bank'), col('Sound', 'Sound'), col('Volume', 'Volume'), col('Pan', 'Pan'), col('Reverb', 'Reverb send'), col('Effect', 'Effect send')] },
    ...translator(key),
  });
};
const objects = [
  partsObject('gm', '▥', 'Connect the MIDI input that the unit uses for GM: IN 1 at the start.', 'One part at a time can play the Voicetron. Part 10 always has drums.'),
  partsObject('keyboard', '☷', 'Use the keyboard input, IN 2 at the start: on the GM input, this page changes the GM parts.', `The ${UNIT} cannot send its settings. The banks Presets 4, Voice lists, Drawbars and Instruments show numbers only: their names are on its disk.`),
  page('effects', { icon: '◎', note: NOTE, mainlib: false }),
  page('master', { icon: '⚙', note: NOTE, mainlib: false }),
  page('micro', { icon: '⇥', note: NOTE, mainlib: false }),
  page('voicetron', { icon: '✳', note: `First give the Voicetron a channel: a GM part with the bank Voicetron, or the keyboard part Voicetron. ${NOTE}`, mainlib: false, sections: [{ key: 'main', label: 'Main' }, { key: 'lead', label: 'Lead' }, { key: 'harmony', label: 'Harmony' }, { key: 'fx', label: 'Effects' }] }),
  page('drums', { icon: '◍', note: `Pitch, level, pan and sends of each note of a GM part with a sound of the bank Grooves. The unit takes them for no other bank. ${NOTE}`, mainlib: false,
    sections: [{ key: 'set', label: 'Groove part' }, ...P.octaves.map((o) => ({ key: P.drumSection(o), label: P.drumGroup(o) }))], layout: [{ group: 'Groove part' }, ...P.octaves.map((o) => ({ group: P.drumGroup(o), wide: true, rows: PAGES.drums.rows(o) }))] }),
];

// ---------------------------------------------------------------- monitor, what must not go out
const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x26 && [0x79, 0x7b, 0x7c].includes(raw[2]);
const known = (raw) => new C.Unit('gm').handle(raw);
const wireName = new Map(['effects', 'master', 'micro', 'voicetron'].flatMap((k) => PAGES[k].wires.map((w) => { const l = PAGES[k].params.filter((p) => p.wire === w); return [w.key, `${TITLE[k]}, ${l[0].group}: ${l.length > 3 ? 'all' : l.map((p) => p.label).join(', ')}`]; })));
const partTitle = (key, id) => PAGES[key].parts.find((p) => p.id === id)?.title ?? `part ${id}`, channelText = (v) => (v ? `channel ${v}` : 'Off');
function describe(raw) {
  const press = C.parsePress(raw), no = C.blocked(raw);
  if (press) { const name = press.kind === 'button' ? B.buttonName.get(press.n) ?? C.NO_BUTTON.get(press.n) : B.footName.get(press.n); return `${UNIT} ${press.kind === 'button' ? 'button' : 'foot switch'} ${name ?? press.n ?? 'without a function'} ${press.on ? 'pressed' : 'released'}`; }
  if (no && isOwn(raw)) return `${UNIT} loads a style by name`;
  const p = C.parse(raw); if (!p) return null; const { code, sub, data } = p;
  if (sub === 0) {
    if (code === 0x12 || code === 0x18) return `${UNIT} GM ${partTitle('gm', data[0])}: ${code === 0x12 ? 'receives on' : 'sends on'} ${channelText(data[1])}`;
    if (code === 0x13 || code === 0x19) return `${UNIT} ${partTitle('keyboard', data[0])}: ${code === 0x13 ? 'receives on' : 'sends on'} ${channelText(data[1])}`;
    if (code === 0x1a) return `${UNIT} GM ${partTitle('gm', data[0])}: key shift ${data[1] - 64}`;
    if (code === 0x0f || code === 0x33) return `${UNIT} GM ${partTitle('gm', data[0])}: ${data[1] ? (code === 0x0f ? 'drums' : 'Voicetron') : 'voice'}`;
    if (code === 0x0b) return `${UNIT} MIDI file ${data[0] * 100 + data[1]}`; if (code === 0x0a) return `${UNIT} ${wireName.get('scale')}`;
    if (code === 0x40 && wireName.has(`bar${data[0] - 0x40}`)) return `${UNIT} ${wireName.get(`bar${data[0] - 0x40}`)} = ${data[1]}`;
  }
  const name = wireName.get(`${sub === 3 ? 'y' : 'x'}${code}`); return name && (sub === 0 || sub === 3) ? `${UNIT} ${name} = ${data.join(', ')}` : `${UNIT} message ${code}, unknown`;
}
function simulate() { const u = new C.Unit(); return { state: u, handle(b) { u.handle(b); return null; } }; }

const def = {
  sendOnly: true, identity: false, deviceId: false, sysex: { manufacturer: [0x26] }, minGap: 2,
  coverage: 'Edits the 16 GM parts, all keyboard parts, the effects, the master settings, the microphone, the Voicetron and the notes of the grooves, and presses the buttons of the panel. The Audya cannot send its settings, so the pages show what was sent. Buttons that can save, delete, format or record are left out. Checked in its own OS 5.4C in an emulator, not on a unit.',
  link: ({ output = '' } = {}) => ({ key: 'din', label: `MIDI IN ("${output}")`, short: 'MIDI IN', can: ['sysex', 'cc', 'pc', 'notes', 'bend'], note: `The ${UNIT} has two MIDI inputs: one for the GM parts, one for the keyboard parts. It does not send its settings.` }),
  linkNeeds: { reply: `an answer, which the ${UNIT} does not give` },
  unitSetup: [
    { name: 'MIDI PORT IN GM', value: 'the MIDI IN that your cable uses', where: 'GM PARTS page, UTILITY (USER 5), F5', need: 'the GM parts.', required: true, more: 'At the start, IN 1 has the GM parts and IN 2 the keyboard parts.' },
    { name: 'MIDI PORT IN KEYB', value: 'the MIDI IN that your cable uses', where: 'MENU, MIDI (F2), UTILITY (F4), F5', need: 'the keyboard parts.', when: 'Page Keyboard parts' },
    { name: 'Exclusive Msg, Tabs Exc. Msg', value: '-', where: 'MENU, MIDI (F2), FILTER PROG.CHANGE RX (F7), F6 Global', need: 'the settings and buttons on the keyboard input.', when: 'Page Keyboard parts', more: 'At the start, the unit filters the buttons on this input. The GM input takes them.' },
  ],
  describe, isOwn, isRequest: () => false, recognise: (raw) => isOwn(raw) && known(raw), neverSend: C.blocked, skipOnSend: (raw) => C.blocked(raw) ?? (isOwn(raw) && !known(raw) ? 'a setting that the editor does not know' : null),
  libraryItems, simulate, objects, pages: [{ key: 'panel', label: 'Panel', icon: '▣', view: B.panelPage }],
  midiNotes: [
    'Bank select is controller 0 alone. Bank 4 has the grooves and makes a GM part a drum part.',
    'F0 26 7B 0F and 33 make a GM part a voice, drum or Voicetron part. They set its bank to 0, so they go before the bank.',
    'The reverb level and the style reverb level have 16 steps, though the manual says 0 to 127. Song numbers go to 255, not to 9999.',
    'Key shift goes to 36 semitones up and down. Block 98 of the Voicetron (NRPN) sets Micro 2: it is not in the manual.',
    'The settings of single notes (NRPN 24 to 30) work only on GM parts with bank 4. Part 10 takes only the fine tuning, and the keyboard drum parts take none.',
    'Never sent: the buttons Save, Enter, Disk, Record, User and F1 to F15, the foot functions 126 and 127, and loading a style by name.',
  ],
};
def._test = { ...C, ...P, BUTTONS: B.BUTTONS, FEET: B.FEET, BANKS, DRUMS, GROOVE, pagesIn, same };
export default def;
