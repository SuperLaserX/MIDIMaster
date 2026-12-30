// Ketron SD7, SD9, SD40, SD60 and SD90: arranger keyboards and modules with one program, MediaJay. Their GM parts, keyboard parts, effects, EFX,
// microphone, Voicetron, drum notes and panel. They do not send their settings. Everything is from that program, which ran in an
// emulator: docs/devices/ketron-sd9.md. Settings: ketron-sd-params.js. Messages: ketron-sd-codec.js. Panel: ketron-sd-panel.js.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { fromBase64, toBase64 } from '../../core/mainlib/format.js';
import { clamp, hashBytes, nearestName, tidy } from './translate-helpers.js';
import * as P from './ketron-sd-params.js';
import * as M from './ketron-sd-codec.js';
import * as B from './ketron-sd-panel.js';

const KEYS = ['gm', 'keyboard', 'effects', 'efx', 'micro', 'voicetron', 'drums'], FAMILY = 'ketron-sd', num = (v) => typeof v === 'number' && Number.isFinite(v);
const TITLE = { gm: 'GM parts', keyboard: 'Keyboard parts', effects: 'Effects', efx: 'EFX', micro: 'Microphone', voicetron: 'Voicetron', drums: 'Drum notes' };
const KEYBOARD_INPUT = ['keyboard', 'micro', 'voicetron'];

/** Files, Head Library and names of messages of one unit. */
function toolsOf(id) {
  const S = P.setOf(id), { PAGES, BANKS } = S, C = { ...M, ...M.codec(S) };
  // ---------------------------------------------------------------- files
  /** The pages in a list of messages: a page needs half of its settings. The parts of the two inputs differ in the messages of the effects that only one of them has. */
  function pagesIn(msgs) {
    const read = (input) => { const u = new C.Unit(input); for (const raw of msgs) u.handle(raw); return u; }, gm = read('gm'), keyboard = read('keyboard');
    return KEYS.flatMap((k) => {
      const u = KEYBOARD_INPUT.includes(k) ? keyboard : gm, keys = [...u.set].filter((x) => x.startsWith(`${k}|`)), mark = k === 'gm' ? ':x26' : k === 'keyboard' ? ':efx' : '';
      return 2 * keys.length >= PAGES[k].wires.length && keys.some((x) => x.endsWith(mark)) ? [{ key: k, data: u.pages[k] }] : [];
    });
  }
  const libraryItems = (msgs) => pagesIn(msgs).map(({ key, data }) => ({ key, label: TITLE[key], name: '', object: key, data, msgs: C.allOf(key, data, true) }));

  // ---------------------------------------------------------------- the parts and the shared model of the Head Library
  /** The sounds with a name that a voice part can have: [bank, program, name]. */
  const NAMED = BANKS.flatMap((b, k) => (b.takes === 'v' ? b.sounds.map(([v, n]) => [k, v, n.slice(4)]) : [])), soundName = (d, at) => (BANKS[d[at]]?.sounds.find(([v]) => v === d[at + 1])?.[1].slice(4) ?? '');
  function translator(key) {
    const im = PAGES[key], AT = im.parts.map((p, i) => ({ ...Object.fromEntries(['bank', 'volume', 'pan', 'coarse', 'fine'].map((k) => [k, im.at(i, k)])), kind: p.kind }));
    const voice = AT.filter((o) => o.kind === 'voice'), drum = AT.filter((o) => o.kind === 'drum');
    return {
      toCommon: (d) => { const channels = im.channels(d); return {
        model: COMMON_MODEL, kind: 'performance', name: '', keyMode: 'multi',
        parts: AT.map((o, i) => ({ on: channels[i] > 0, channel: Math.max(0, channels[i] - 1), drum: o.kind === 'drum' || d[o.bank] === P.GROOVE, bank: o.bank === undefined ? 0 : BANKS[d[o.bank]]?.bank ?? 0, program: o.bank === undefined ? 0 : d[o.bank + 1], name: o.bank === undefined ? '' : soundName(d, o.bank), level: d[o.volume] / 127, pan: Math.max(-1, (d[o.pan] - 64) / 63), transpose: o.coarse === undefined ? 0 : d[o.coarse] - 64, fine: o.fine === undefined ? 0 : Math.round((d[o.fine] - 64) * 100 / 64) })),
        extra: { family: FAMILY, model: `${FAMILY}/${key}`, parts: toBase64(Uint8Array.from(d)), match: hashBytes(Array.from(d)) },
      }; },
      fromCommon(c, base) {
        const r = emptyReport(), own = c?.extra?.model === `${FAMILY}/${key}` && c.extra.parts ? fromBase64(c.extra.parts) : null;
        if (own?.length === im.size) { r.mapped.push('every setting'); return { data: own, report: r }; }
        const d = base?.length === im.size ? Uint8Array.from(base) : im.init(), l = (c?.parts ?? []).filter((p) => p && p.on !== false), drums = l.filter((p) => p.drum), voices = l.filter((p) => !p.drum); let found = 0, asked = 0;
        const put = (p, o) => {
          if (num(p.level)) d[o.volume] = clamp(Math.round(p.level * 127), 0, 127); if (num(p.pan)) d[o.pan] = clamp(Math.round(p.pan * 63) + 64, 0, 127);
          if (num(p.transpose)) d[o.coarse] = clamp(p.transpose + 64, 40, 88); if (num(p.fine)) d[o.fine] = clamp(Math.round(p.fine * 0.64) + 64, 0, 127);
          if (p.drum) return; asked++; const n = p.name ? nearestName(p.name, NAMED.map(([, , x]) => x)) : -1; if (n >= 0) { [d[o.bank], d[o.bank + 1]] = NAMED[n]; found++; }
        };
        voices.slice(0, voice.length).forEach((p, i) => put(p, voice[i])); drums.slice(0, drum.length).forEach((p, i) => put(p, drum[i]));
        if (l.length) r.mapped.push('Parts: volume, pan, tuning'); else r.approximated.push('The parts stay as they are');
        if (found) r.approximated.push(`Sounds: ${found} with the nearest name`); if (found < asked) r.dropped.push(`Sounds of ${asked - found} part(s): no name to go by`);
        if (voices.length > voice.length || drums.length > drum.length) r.dropped.push(`Parts beyond ${voice.length}, and drum parts beyond ${drum.length}`);
        return { data: d, report: tidy(r) };
      },
    };
  }

  // ---------------------------------------------------------------- monitor
  const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x26 && [0x79, 0x7b, 0x7c].includes(raw[2]);
  const known = (raw) => new C.Unit('gm').handle(raw);
  const wireName = new Map(['effects', 'efx', 'micro', 'voicetron'].flatMap((k) => PAGES[k].params.filter((p) => !p.wire.local).map((p) => [p.wire.key, `${p.group}: ${p.label}`])));
  function describe(raw, unit) {
    const press = C.parsePress(raw), p = C.parse(raw);
    if (press) { const button = press.kind === 'button', name = (button ? B.buttonName : B.footName).get(press.n) ?? (button ? C.NO_BUTTON : C.NO_FOOT).get(press.n) ?? 'with an unknown number'; return `${unit} ${button ? 'button' : 'foot switch'} ${name} ${press.on ? 'pressed' : 'released'}`; }
    if (!p) return null; const { code, sub, data: [a, b] } = p, state = b ? 'On' : 'Off';
    if (sub === 5 && code === 0x39) return `${unit} MIDI reset`;
    if (sub === 5 && code === 26) return `${unit} GM part ${a + 1} on EFX 2: ${state}`; if (sub === 0 && code === 51) return `${unit} GM part ${a + 1} drives the Voicetron: ${state}`;
    if (sub === 5 && [25, 27, 28].includes(code)) { const part = P.KEYBOARD.find((x) => x.efx?.[0] === code && x.efx[1] === a); return `${unit} ${part?.title ?? `part ${a}`} on EFX ${code === 25 ? 1 : 2}: ${state}`; }
    const name = wireName.get(sub === 5 ? (b === undefined ? `s${code}` : `s${code}.${b}`) : sub === 0 ? `z${code}` : ''); return name ? `${unit} ${name} = ${a}` : `${unit} message ${code}, unknown`;
  }
  function simulate() { const u = new C.Unit(); return { state: u, handle(b) { u.handle(b); return null; } }; }
  return { S, C, pagesIn, libraryItems, translator, isOwn, known, describe, simulate };
}

/** One definition for all: `unit` is the name, `version` the program that was read. */
export function ketronSd({ unit, version }) {
  const { S, C, pagesIn, libraryItems, translator, isOwn, known, describe, simulate } = toolsOf(unit), { PAGES } = S;
  const note = `The ${unit} cannot send its settings. Click Start values to begin with the values shown here.`;
  const startAction = (key) => ({ label: 'Start values', title: `${TITLE[key]}: this page and the unit go to the same start values`, sends: true, run: async (api) => {
    const d = PAGES[key].init(); if (!(await api.confirm('Start values', `${TITLE[key]} of the ${unit} and of this page go to the start values.`, 'Send'))) return false;
    api.send(C.allOf(key, d)); api.g.setObjectData(key, d); return true;
  } });
  const page = (key, x) => {
    const im = PAGES[key];
    return {
      key, page: TITLE[key], label: TITLE[key], size: im.size, init: () => im.init(), params: im.params, groupInfo: im.info, cols: 3, autoLoad: false, name: () => '', actions: [startAction(key)],
      sendParam: (p, _v, d) => C.messagesOf(key, p.wire, d),
      sendAll: { label: 'Send to unit', memory: false, title: `Put this page on the ${unit} now. Presets are not sent`, build: (d) => C.allOf(key, d) },
      toSyx: (d) => C.allOf(key, d, true), fromSyx: (msgs) => pagesIn(msgs).find((s) => s.key === key)?.data ?? null, ...x,
    };
  };
  const col = (label, param, role) => ({ label, params: [param], ...(role ? { role } : {}) });
  const partsObject = (key, icon, text, multiNote) => {
    const im = PAGES[key], gm = key === 'gm', section = (i) => `p${i}`;
    return page(key, {
      icon, note: `${text} ${note}`, sections: [{ key: 'all', label: 'Parts' }, ...im.parts.map((p, i) => ({ key: section(i), label: p.title }))],
      multi: { tab: 'all', label: 'Parts', count: im.parts.length, section, partLabel: (i) => im.parts[i].title, on: (i, d) => im.channels(d)[i] > 0, note: multiNote,
        columns: [...(gm ? [] : [col('Channel', 'Channel', 'channel')]), col('Bank', 'Bank'), col('Sound', 'Sound'), col('Volume', 'Volume'), col('Pan', 'Pan'), col('Reverb', 'Reverb'), col('Chorus', 'Chorus')] },
      ...translator(key),
    });
  };
  const efxGroups = (k) => [P.efxGroup(k), ...P.BLOCKS.map(([, name]) => P.efxGroup(k, name))];
  const objects = [
    partsObject('gm', '▥', 'Use the GM input: MIDI IN 1.', 'Part 1 is on channel 1, part 16 on channel 16. Part 10 has drums. The bank Grooves makes another part a drum part. Each other bank makes it a voice part again.'),
    partsObject('keyboard', '☷', 'Use the keyboard input: MIDI IN 2. On the GM input, this page changes the GM parts.', 'The channels are the start values of the unit. Set other channels on the unit and here. Parts with the same channel change together.'),
    page('effects', { icon: '◎', note: `Use the GM input: MIDI IN 1. ${note}`, mainlib: false }),
    page('efx', { icon: '✦', note: `Use the GM input: MIDI IN 1. ${note}`, mainlib: false, sections: [{ key: 'efx1', label: 'EFX 1' }, { key: 'efx2', label: 'EFX 2' }, { key: 'hq', label: 'HQ distortion' }], layout: [...efxGroups(0), ...efxGroups(1), P.HQ_GROUP, P.HQ_TONE].map((group) => ({ group })) }),
    page('micro', { icon: '⇥', note: `Use the keyboard input: MIDI IN 2. ${note}`, mainlib: false }),
    page('voicetron', { icon: '✳', note: `Use the keyboard input: MIDI IN 2. ${note}`, mainlib: false }),
    page('drums', { icon: '◍', note: `Pitch, level, pan and sends of each note of a GM part with drums. Use the GM input: MIDI IN 1. ${note}`, mainlib: false,
      sections: [{ key: 'set', label: 'Drum part' }, ...P.octaves.map((o) => ({ key: P.drumSection(o), label: P.drumGroup(o) }))], layout: [{ group: 'Drum part' }, ...P.octaves.map((o) => ({ group: P.drumGroup(o), wide: true, rows: PAGES.drums.rows(o) }))] }),
  ];
  const MENU = 'MENU, MIDI';
  const def = {
    sendOnly: true, identity: false, deviceId: false, sysex: { manufacturer: [0x26] }, minGap: 2,
    coverage: `Edits the 16 GM parts, the keyboard parts, reverb, chorus, global EQ, both EFX, the HQ distortion, the microphone, the Voicetron and the notes of the drums. Sounds, drum sets and presets have the names of Ketron's own tables. It calls styles, voices and registrations and presses the buttons and foot switch functions. The ${unit} cannot send its settings, so the pages show what was sent. Grooves, RAM sounds and user sounds have numbers: their names are in the unit. Buttons that can save, delete, format or record are left out. Checked in the program of the ${unit} itself (MediaJay ${version}) in an emulator, not on a unit.`,
    link: ({ output = '' } = {}) => ({ key: 'din', label: `MIDI IN ("${output}")`, short: 'MIDI IN', can: ['sysex', 'cc', 'pc', 'notes', 'bend'], note: `The ${unit} has two MIDI inputs: IN 1 for the GM parts, IN 2 for the keyboard parts. It does not send its settings.` }),
    linkNeeds: { reply: `an answer, which the ${unit} does not give` },
    unitSetup: [
      { name: 'MIDI IN 1 (GM)', value: 'your cable, for the GM parts and effects', where: 'Rear panel', need: 'the pages GM parts, Effects, EFX, Drum notes and the panel.', required: true, more: 'MIDI IN 2 (KEY) has the keyboard parts, the microphone and the Voicetron.' },
      { name: 'USB MIDI GM or USB MIDI KEYB', value: 'on, if you use the USB cable', where: MENU, need: 'the connection over USB.', when: 'USB cable', more: 'USB MIDI GM is for the GM parts, USB MIDI KEYB for the keyboard parts.' },
      { name: 'FILTER', value: 'SysEx, NRPN and Program Change not filtered', where: `${MENU}, GM PART or ARRANGER KEYBOARD`, need: 'the settings, sounds and buttons.', more: 'At the start, the keyboard input filters the buttons ("Tabs"). The GM input takes them.' },
    ],
    describe: (raw) => describe(raw, unit), isOwn, isRequest: () => false, recognise: (raw) => isOwn(raw) && known(raw), neverSend: C.blocked, skipOnSend: (raw) => C.blocked(raw) ?? (isOwn(raw) && !known(raw) ? 'a setting that the editor does not know' : null),
    libraryItems, simulate, objects, pages: [{ key: 'panel', label: 'Panel', icon: '▣', view: B.panelPage(unit) }],
    midiNotes: [
      `Bank select is controller 0 alone. The unit waits for the program change after it. Voice parts take ${S.BANKS.filter((b) => b.takes.includes('v')).map((b) => `${b.bank} (${b.label})`).join(', ')}.`,
      'Drum parts take the bank 0: the programs 0 to 63 are the drum sets.',
      'Right takes the preset voices as banks 0 to 2, user voices as banks 30 to 33, the voice list as bank 8, and styles as banks 40 to 59.',
      'EFX 1 is NRPN 58 (MSB), EFX 2 is 59, the HQ distortion 61, the mixer 55 and 56: on channel 1 of the GM input. They are not in the manual.',
      'The microphone is NRPN 112 and the Voicetron is NRPN 96 and 99, on the channel of the part Micro. They are not in the manual.',
      'F0 26 7B with the numbers 0A and 0E: the presets of the chorus and equalizer of EFX 1 cannot be called, because the unit takes these numbers for other messages. 0E resets the GM parts.',
      'The bank Grooves (4) makes a part a drum part. F0 26 7B 33 00 with the part and 00 makes a GM part a voice part again. A keyboard part stays a drum part until a GM reset (F0 7E 7F 09 01 F7).',
      'GS messages with the address 40 1x 1A and 1B (velocity) and 40 2x (what the controllers change) go to the GM parts on MIDI IN 1 and to the keyboard parts on MIDI IN 2. They are not in the manual.',
      'EFX 2 for a part: F0 26 7B with the numbers 1A (GM part), 1C (style part) and 1B (Second voice). Ketron\'s table calls these EFX 1, but the program of the unit uses EFX 2.',
      'In F0 26 7B, the value 127 turns a switch the other way round. The editor sends 1 for On.',
      'Never sent: the buttons Save, Enter, Disk, Record, User and F1 to F15, and the foot functions Enter, Record and Text Record.',
    ],
  };
  def._test = { ...P, ...S, ...C, BUTTONS: B.BUTTONS, FEET: B.FEET, pagesIn };
  return def;
}
