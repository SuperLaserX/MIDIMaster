// Casio CZ-230S (1986): a preset keyboard with the CZ-101's phase-distortion tones, 8 notes of one line or 4 of two, a rhythm
// section and no editing on its panel. 100 tones; MIDI can replace 96-99. MONO mode: four one-note channels.
//
// Checked against the unit's whole OS in an emulator (tools/casio/cz230s_machine.mjs), not on a real unit:
// docs/devices/casio-cz230s.md.
//
// - SysEx (receiver 0xDB8A): `F0 44 00 00 7n`, n the unit's channel, then
//     10 pp 7n 31 F7          asks for tone pp (00-63), as on the CZ-101
//     20 pp <256 nibbles> F7  stores tone pp, 60-63 only (96-99), answered in 27 ms; a part playing it gets it at once, a
//                             held note too. There is no edit buffer
//     40 / 41 v               bend range, transpose. Nothing else.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import { TONE_SIZE, TONE_PARAMS, TONE_SECTIONS, TONE_LAYOUT, TONE_GROUPINFO, LINES, BY_KEY, fixDirections, initTone, toneToCommon, toneFromCommon } from './casio-cz-tone.js';
import { requestTone, storeTone, decodeTone, isToneReply, isToneStore, isAck, setting, transposeByte } from './casio-cz101.js';

/** The 100 tones as the manual lists them (p. 12) and the panel prints them. */
export const TONE_NAMES = [
  'BRASS ENS.1', 'BRASS ENS.2', 'BRASS ENS.3', 'SYMPHONIC ENS.1', 'SYMPHONIC ENS.2', 'SYMPHONIC ENS.3', 'STRING ENS.1', 'STRING ENS.2', 'SYNTH.ENS.1', 'SYNTH.ENS.2',
  'LIGHT HARP', 'MARS SOUND', 'SOUTHERN WING', 'MAGICAL WIND', 'FUNKY HORN', 'SLAP HORN', 'SWEET STRINGS', 'LIGHT ATTACK', 'SYNTH.HARP', 'METALLIC SOUND',
  'JAZZ ORGAN 1', 'JAZZ ORGAN 2', 'PIPE ORGAN 1', 'PIPE ORGAN 2', 'ACCORDION', 'FEMALE CHORUS', 'MALE CHORUS', 'SPACE VOICE 1', 'SPACE VOICE 2', 'WAH VOICE',
  'TRUMPET', 'FLUTE', 'WHISTLE', 'VIOLIN', 'CELLO', 'BLUES HARMONICA', 'SHAKUHACHI', 'KOTO', 'SHAMISEN', 'QANUN',
  'SYNTH.REED', 'PEARL DROP', 'DOUBLE REED', 'MEOW ATTACK', 'SOFT ATTACK', 'FANTASY 1', 'FANTASY 2', 'PLUNK EXTEND', 'SLASH REED', 'SYNTH.SITAR',
  'PIANO 1', 'PIANO 2', 'PIANO 3', 'HONKY-TONK PIANO', 'ELEC.PIANO', 'HARPSICHORD 1', 'HARPSICHORD 2', 'SYNTH.CLAVI', 'METAL HONKY-TONK', 'DOUBLE ATTACK',
  'BELLS', 'CARILLON', 'SYNTH.CELESTA', 'SYNTH.VIB.1', 'SYNTH.VIB.2', 'SYNTH.VIB.3', 'BELL-LYRA', 'XYLOPHONE', 'SOFT XYLOPHONE', 'MARIMBA',
  'ACO.GUITAR 1', 'ACO.GUITAR 2', 'SEMIACO.GUITAR', 'FEEDBACK', 'ELEC.GUITAR 1', 'ELEC.GUITAR 2', 'ELEC.BASS 1', 'ELEC.BASS 2', 'SLAP BASS', 'METALLIC BASS',
  'SYNTH.DRUMS 1', 'SYNTH.DRUMS 2', 'SYNTH.DRUMS 3', 'SYNTH.CLAPPER', 'TAMBOURINE', 'COWBELL', 'CONGA', 'TABLA', 'AFRO-PERCUSSION', 'STEEL DRUM',
  'MOTORCYCLE', 'JET ROAR', 'EXPLOSION', 'TYPHOON SOUND', 'CAVERNOUS SOUND', 'SCRATCH SOUND', 'COMPUTER SOUND', 'LASER GUN', 'MIRACLE', 'SWEEP',
];
export const FIRST_RAM = 96;
const BANKS = [[FIRST_RAM, 'Rewritable 96-99'], [0, 'Preset 00-95']];
const two = (n) => String(n).padStart(2, '0');
/** 96-99 are named as the unit leaves them after an initialization: they may hold something else. */
export const toneLabel = (pp) => (pp < FIRST_RAM ? `${two(pp)} ${TONE_NAMES[pp]}` : `${two(pp)} (${TONE_NAMES[pp]})`);
const PROGRAMS = TONE_NAMES.map((_, i) => [i, toneLabel(i)]);

// ------------------------------------------------------------------ messages
const chOf = (ctx) => (ctx?.channel ?? 0) & 15;
const isCz = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x44 && raw[2] === 0 && raw[3] === 0 && (raw[4] & 0xf0) === 0x70;
const pc = (ch, pp) => [0xc0 | (ch & 15), pp];
const cc = (ch, n, v) => [0xb0 | (ch & 15), n, v];

// ------------------------------------------------------------------ the settings that MIDI can set
// The unit reports none of them: the page is the editor's own copy. "place" is the editor's: which tone edits go to.
export const PLAY_SIZE = 6 + 4 * 2;
const B = { place: 0, mono: 1, key: 2, bend: 3, portTime: 4, local: 5 };
const partAt = (i, k) => 6 + 2 * i + k; // k: 0 tone, 1 portamento
export function initPlay() { const d = new Uint8Array(PLAY_SIZE); d.set([99, 0, 5, 2, 30, 1]); d[partAt(0, 0)] = 99; return d; }
/** The tone that edits are sent to (96-99). */
export const placeOf = (ctx) => { const v = ctx?.data?.play?.[B.place]; return v >= FIRST_RAM && v < 100 ? v : 99; };
const KEYS = ['G', 'Ab', 'A', 'Bb', 'B', 'C', 'C#', 'D', 'Eb', 'E', 'F', 'F#'];
const onOff = [[0, 'Off'], [1, 'On']];
const common = { section: 'common', size: 1 };
const inMono = (d) => ({ hidden: !d[B.mono] });
export const PLAY_PARAMS = [
  { ...common, key: 'place', label: 'Edits go to tone', group: 'Editing', offset: B.place, options: PROGRAMS.slice(FIRST_RAM), help: 'The unit has no edit buffer: the Tone page overwrites this tone with every change.' },
  { ...common, key: 'mono', label: 'Unit mode', group: 'Mode', offset: B.mono, options: [[0, 'Normal'], [1, 'MONO']], relayout: true, help: 'Select how the unit was switched on: MONO needs SOLO held while switching the power on. Four channels, one note each.' },
  { ...common, key: 'key', label: 'Transpose', group: 'Pitch', offset: B.key, options: KEYS.map((n, i) => [i, i === 5 ? 'C (0)' : `${n} (${i > 5 ? '+' : ''}${i - 5})`]) },
  { ...common, key: 'bend', label: 'Bend Range', group: 'Pitch', offset: B.bend, min: 0, max: 12, help: 'Semitones.' },
  { ...common, key: 'portTime', label: 'Portamento Time', group: 'Play', offset: B.portTime, min: 0, max: 99, help: 'CC 5. One value for all parts.' },
  { ...common, key: 'local', label: 'Keyboard (Local)', group: 'Play', offset: B.local, options: onOff, control: 'switch', help: 'CC 122. Off: the keyboard plays MIDI only.' },
  ...Array.from({ length: 4 }, (_, i) => [
    { key: `tone${i}`, label: 'Tone', offset: partAt(i, 0), options: PROGRAMS },
    { key: `port${i}`, label: 'Portamento', offset: partAt(i, 1), options: onOff, control: 'switch', help: 'CC 65.' },
    { key: `ch${i}`, label: 'Channel', offset: 0, readOnly: true, options: Array.from({ length: 20 }, (_, c) => [c, c < 16 ? String(c + 1) : 'None']), get: () => i, set: () => {}, help: 'Follows the unit\'s MIDI channel, which only its panel sets.' },
  ].map((p) => ({ size: 1, section: `p${i + 1}`, group: `Part ${i + 1}`, part: i, ...p,
    dynamic: (d, ctx) => ({ ...(p.key.startsWith('ch') ? { options: [[i, chOf(ctx) + i < 16 ? String(chOf(ctx) + i + 1) : 'None (past 16)']] } : {}), ...(i ? inMono(d) : {}) }) }))).flat(),
];
const partsOf = (d, ch) => (d[B.mono] ? [0, 1, 2, 3] : [0]).filter((i) => ch + i < 16);
export function playMessage(p, d, ctx) {
  const ch = chOf(ctx);
  const i = p.part;
  if (i != null) return !partsOf(d, ch).includes(i) ? null : p.key.startsWith('tone') ? pc(ch + i, d[partAt(i, 0)]) : cc(ch + i, 65, d[partAt(i, 1)] ? 127 : 0);
  switch (p.key) {
    case 'key': return setting(ch, 0x41, transposeByte(d[B.key]));
    case 'bend': return setting(ch, 0x40, d[B.bend]);
    case 'portTime': return cc(ch, 5, d[B.portTime]);
    case 'local': return cc(ch, 122, d[B.local] ? 127 : 0);
    default: return null; // the edit place is the editor's, the mode the panel's
  }
}
export const allSettings = (d, ctx) => PLAY_PARAMS.filter((p) => !p.readOnly).map((p) => playMessage(p, d, ctx)).filter(Boolean);

const PLAY_FAMILY = 'casio-cz230s-play';
const playToCommon = (d) => ({
  model: COMMON_MODEL, kind: 'performance', keyMode: d[B.mono] ? 'multi' : 'single',
  parts: (d[B.mono] ? [0, 1, 2, 3] : [0]).map((i) => ({ on: true, channel: i, program: d[partAt(i, 0)] })),
  extra: { family: PLAY_FAMILY, model: PLAY_FAMILY, play: toBase64(d), match: hashBytes(d) },
});
function playFromCommon(c, base) {
  const d = Uint8Array.from(base);
  const r = emptyReport();
  if (c.extra?.family === PLAY_FAMILY && c.extra.play) { d.set(fromBase64(c.extra.play).subarray(0, PLAY_SIZE)); r.mapped.push('the parts and settings (same model)'); return { data: d, report: r }; }
  const parts = (c.parts || []).filter((p) => p && p.on !== false);
  d[B.mono] = c.keyMode === 'multi' || parts.length > 2 ? 1 : 0;
  r.mapped.push(d[B.mono] ? 'parts (MONO mode, one note each)' : 'one tone');
  if (/split|dual|layer/.test(c.keyMode || '')) r.dropped.push('split / layer (the unit has none)');
  if (parts.length > 4) r.dropped.push(`parts 5-${parts.length} (four channels)`);
  if (parts.length) r.approximated.push('part tones: choose them (program numbers differ between instruments)');
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ demo mode
/** The unit's side of the messages, as its OS answers them. */
export function simulate() {
  const st = { ch: 0, mono: false, parts: [0, 0, 0, 0], bend: 2, key: 0, portTime: 30, port: [false, false, false, false], local: true, tones: [] };
  for (let n = 0; n < 100; n++) { const d = initTone(); const set = (k, v) => BY_KEY.get(k).set(d, v); set('wave1a', 1 + (n % 8)); set('dcw1R2', 30 + ((n * 7) % 60)); set('dca1R1', 99 - ((n * 5) % 50)); set('line', n % 4); set('detFine', (n * 3) % 20); st.tones.push(d); }
  return {
    state: st,
    handle(b) {
      if (!b.length) return null;
      const s = b[0] & 0xf0, part = (b[0] & 15) - st.ch;
      if (s === 0xc0) { if (part >= 0 && part < (st.mono ? 4 : 1) ) st.parts[part] = b[1] < 100 ? b[1] : 0; return null; }
      if (s === 0xb0) { if (part >= 0 && part < (st.mono ? 4 : 1)) { if (b[1] === 5) st.portTime = Math.min(99, b[2]); if (b[1] === 65) st.port[part] = b[2] === 127; if (b[1] === 122) st.local = b[2] === 127; } return null; }
      if (!isCz(b) || (b[4] & 15) !== st.ch) return null;
      const h = [0xf0, 0x44, 0, 0, 0x70 | st.ch, 0x30];
      if (b[5] === 0x10 && b.length === 10 && b[6] < 100) return [[...h, ...Array.from(st.tones[b[6]]).flatMap((x) => [x & 15, x >> 4]), 0xf7]];
      if (isToneStore(b)) { const { pp, data } = decodeTone(b); if (pp < FIRST_RAM || pp > 99) return null; st.tones[pp] = data; return [[...h, 0xf7]]; }
      if (b[5] === 0x40) st.bend = Math.min(12, b[6]);
      if (b[5] === 0x41) st.key = b[6] & 0x40 ? -Math.min(5, b[6] & 15) : Math.min(6, b[6] & 15);
      return null;
    },
  };
}

// ------------------------------------------------------------------ the editor
const readTone = (api, pp) => api.request(requestTone(chOf(api.ctx), pp), isToneReply, (raw) => decodeTone(raw).data);

export default {
  simulate,
  coverage: 'Edits every setting of the tones 96-99, which the unit itself cannot do. Reads all 100 tones. Selects tones for the four MONO channels, and sets transpose, bend range and portamento. Checked with its own OS in an emulator, not on hardware.',
  sysex: { manufacturer: [0x44], deviceIdDefault: 0 },
  deviceId: false, identity: false, // the messages carry the MIDI channel, and an identity request is not answered
  minGap: 20,
  gapAfter: (b) => (b[0] !== 0xf0 || b[1] !== 0x44 ? 0 : b[5] === 0x20 ? 60 : 0),
  deviceIds: ['casio-cz230s'],
  unitSetup: [
    { name: 'MIDI ON/OFF', value: 'ON', where: 'Switch on the back', need: 'everything this editor does.', required: true },
    { name: 'MIDI CH', value: 'The channel selected here', where: 'MIDI CH button, then the VALUE buttons', need: 'everything this editor does.', required: true },
    { name: 'RHYTHM MODE', value: 'PATTERN PLAY or SONG PLAY', where: 'RHYTHM MODE selector', need: 'MIDI: the unit ignores it in pattern and song memory.', required: true },
    { name: 'MONO mode', value: 'On', where: 'Hold SOLO while switching the power on', need: 'a tone for each MIDI channel.', when: 'for several channels' },
  ],
  recognise: (raw) => isToneReply(raw) || isToneStore(raw),
  isOwn: (raw) => isCz(raw) && [0x10, 0x20, 0x30, 0x40, 0x41].includes(raw[5]),
  isRequest: (raw) => isCz(raw) && raw[5] === 0x10,
  describe: (raw) => {
    if (!isCz(raw)) return null;
    const ch = ` (channel ${(raw[4] & 15) + 1})`;
    const at = raw[6] < 100 ? toneLabel(raw[6]) : raw[6];
    if (isToneReply(raw)) return `CZ tone, the unit's answer${ch}`;
    if (isToneStore(raw)) return `CZ tone for ${at}${ch}`;
    if (raw[5] === 0x10) return `CZ request: ${at}${ch}`;
    if (isAck(raw)) return `CZ acknowledge${ch}`;
    return { 0x40: `CZ bend range ${raw[6]}${ch}`, 0x41: `CZ transpose${ch}` }[raw[5]] || null;
  },
  libraryItems: (msgs) => msgs.flatMap((m, i) => {
    if (!isToneReply(m) && !isToneStore(m)) return [];
    const { pp, data } = decodeTone(m);
    const known = pp != null && pp < 100;
    return [{ key: String(i), label: known ? `Tone ${two(pp)}` : 'Tone', name: known && pp < FIRST_RAM ? TONE_NAMES[pp] : '', object: 'tone', data, msgs: [m] }];
  }),
  // an answer does not say which tone it holds: a complete dump keeps each as the message that stores it
  afterFullDump: async ({ g, results }) => {
    for (const r of results) if (r.step?.pp != null && r.messages?.length) { r.messages = [Uint8Array.from(storeTone(chOf(g?.ctx), r.step.pp, decodeTone(r.messages[0]).data))]; r.count = 1; }
  },
  // sent back: on the channel in use now; a tone with no place, or another CZ's, goes to the tone being edited
  rewriteOnSend: (raw, ctx) => { if (!isToneReply(raw) && !isToneStore(raw)) return null; const { pp, data } = decodeTone(raw); return [storeTone(chOf(ctx), pp >= FIRST_RAM && pp < 100 ? pp : placeOf(ctx), data)]; },
  skipOnSend: (raw) => (isToneStore(raw) && raw[6] < FIRST_RAM ? 'tones 00-95 (they are in ROM)' : null),
  awaitOnSend: (raw) => (isToneStore(raw) ? { answer: isAck, ok: isAck, timeout: 1500 } : null),
  speedTest: { target: { object: 'tone', whole: true, label: 'Tone' } },
  objects: [
    {
      key: 'tone', page: 'Tone', icon: '◆', label: 'Tone', size: TONE_SIZE, init: initTone, params: TONE_PARAMS, cols: 3,
      sections: TONE_SECTIONS, layout: TONE_LAYOUT, groupInfo: { ...TONE_GROUPINFO, Vibrato: { note: 'Part of the tone. The unit takes no mod wheel over MIDI.' } }, name: () => '', autoLoad: true,
      fetch: (api) => readTone(api, placeOf(api.ctx)),
      // no message for one setting and no edit buffer: each change stores the tone into its place, 96-99
      sendParam: (p, v, data, ctx) => storeTone(chOf(ctx), placeOf(ctx), data),
      sendAll: { memory: true, label: 'Send to the edited tone', build: (data, ctx) => storeTone(chOf(ctx), placeOf(ctx), data) },
      actions: [{ label: 'Choose it on the unit', title: 'Select the tone that edits go to, so that changes are heard', run: (api) => api.send(pc(chOf(api.ctx), placeOf(api.ctx))) }],
      toSyx: (data, ctx) => storeTone(chOf(ctx), placeOf(ctx), data),
      fromSyx: (msgs) => { for (const m of msgs) if (isToneReply(m) || isToneStore(m)) return decodeTone(m).data; return null; },
      generator: { send: 'all', fix: (d) => { for (const L of LINES) for (const o of [L.dca, L.dcw, L.dco]) fixDirections(d, o); return d; } },
      slots: {
        label: 'Tones', banks: BANKS, count: (b) => (b === FIRST_RAM ? 4 : FIRST_RAM), slotLabel: (b, i) => two(b + i), names: (b) => (b === 0 ? TONE_NAMES.slice(0, FIRST_RAM) : TONE_NAMES.slice(FIRST_RAM).map((n) => `(${n})`)),
        scannable: () => false, // the unit sends no names
        fetch: (api, b, i) => readTone(api, b + i),
        store: (b, i, ctx, data) => storeTone(chOf(ctx), b + i, data),
        storeQuestion: (b, i) => `Store the tone into ${toneLabel(b + i)}? This replaces what is there.`,
        recall: (b, i, ctx) => pc(chOf(ctx), b + i),
        writable: (b) => b === FIRST_RAM,
        note: (b) => (b === 0 ? 'These tones are in ROM.' : 'In brackets: the tones an initialization puts back.'),
      },
      note: 'Every change overwrites one of the tones 96-99 (Play settings, "Edits go to tone"; 99 at first): the unit has no edit buffer.',
      toCommon: toneToCommon, fromCommon: toneFromCommon,
    },
    {
      key: 'play', page: 'Play settings', icon: '▦', label: 'Play settings', size: PLAY_SIZE, init: initPlay, params: PLAY_PARAMS, cols: 3, name: () => '',
      sections: [{ key: 'common', label: 'Common' }, ...[1, 2, 3, 4].map((n) => ({ key: `p${n}`, label: `Part ${n}` }))],
      sendParam: (p, v, data, ctx) => playMessage(p, data, ctx),
      actions: [{ label: 'Send all', title: 'Send every value on this page to the unit', run: (api) => api.send(allSettings(api.data, api.ctx)) }],
      note: 'The unit cannot report these: the values are the editor\'s until you change or send them. Rhythms, volumes and tuning are on its panel only.',
      toCommon: playToCommon, fromCommon: playFromCommon,
      multi: {
        page: 'MIDI channels', label: 'Parts', count: (d) => (d?.[B.mono] ? 4 : 1), section: (i) => `p${i + 1}`, partLabel: (i) => `Part ${i + 1}`,
        columns: [{ label: 'Tone', params: ['Tone'], role: 'patch' }, { label: 'MIDI channel', params: ['Channel'] }, { label: 'Portamento', params: ['Portamento'] }], // the channels follow the unit's
        mode: { param: 'Unit mode', value: 1, note: 'Four channels play only in MONO mode: hold SOLO while switching the unit on.', button: 'The unit is in MONO mode' },
        note: 'Part 1 is on the unit\'s channel, parts 2-4 on the next three, one note each.',
      },
    },
  ],
  requests: [{ label: 'The tone being edited', bytes: (ctx) => requestTone(chOf(ctx), placeOf(ctx)) }],
  fullDump: BANKS.flatMap(([base]) => Array.from({ length: base ? 4 : FIRST_RAM }, (_, i) => ({
    label: `Tone ${toneLabel(base + i)}`, pp: base + i, bytes: (ctx) => requestTone(chOf(ctx), base + i), expect: 1, timeout: 3000, retry: 1, seconds: 0.25, accept: isToneReply,
    ...(base ? {} : { group: 'ROM tones 00-95', optional: true }), entry: base ? 'Tones 96-99' : 'ROM tones 00-95',
  }))),
};
export const _test = { B, partAt, initPlay, PLAY_PARAMS };
