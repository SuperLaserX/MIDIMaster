// The Clavinova and PSR units' own messages (F0 43 73 01 and F0 43 7E) beside XG: Organ Flutes and Natural Voice settings of a channel, the parts of the
// vocal harmony, style sections, chords and the clock. The unit takes them and sends some from its panel; none can be asked for.
import { checksum } from './yamaha-xg-core.js';
import { lateSettings } from './yamaha-xg-arranger-late.js';

const range = (n) => Array.from({ length: n }, (_, i) => i), CH = range(16).map((c) => [c, `Channel ${c + 1}`]);
const own = (...bytes) => [0xf0, 0x43, 0x73, 1, ...bytes, 0xf7];
export const isOwnMessage = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x43 && ((raw[2] === 0x73 && raw[3] === 1) || raw[2] === 0x7e);

/** Messages of the late units (their programs, docs/devices/yamaha-psr-s950.md) that must never go out: why, or null. The model byte can have 7F before it. */
export function stopsUnit(raw) {
  if (raw?.[0] === 0xf0 && raw[1] === 0x43 && (raw[2] & 0xf0) === 0x10 && raw[3] === 0x47) return 'a message that writes tables in the unit\'s memory without a check of their length';
  if (raw?.[0] !== 0xf0 || raw[1] !== 0x43 || raw[2] !== 0x73) return null;
  let i = 3; while (raw[i] === 0x7f) i++;
  if (raw[i + 1] === 0x60) return 'the message that restarts the unit';
  if (raw[i + 1] === 0x52) return 'a message of the unit\'s key exchange';
  if (raw[i + 1] === 0x51 && raw[i + 2] === 9) return 'a maker\'s test that writes files on the unit\'s drive';
  return raw[i + 1] === 0x50 && raw[i + 2] === 0x16 ? 'a message that stops the unit with an error' : null;
}

// ------------------------------------------------------------------ Organ Flutes and Natural Voices, by channel
const FEET = ["1'", "1 1/3'", "1 3/5'", "2'", "2 2/3'", "4'", "5 1/3'", "8'", "16'"], ATTACK = ["Attack 2'", "Attack 2 2/3'", "Attack 4'"];
/** Organ Flutes: byte 0 of a channel says whether the page knows its settings (read from the panel or set here); 1-17 the bulk's bytes; 18-21 the depths. */
const STRIDE = 32, ORGAN = 17, DEPTH_AT = 18, SWITCH_AT = 24, KNOWN = 1;
const organBulk = (d, ch) => { const at = ch * STRIDE, data = [...d.subarray(at + 1, at + 1 + ORGAN), 0, 0, 0, 0]; return own(6, 0x0b, 0, 0, 1, 6, ch, ...data, checksum(data)); };

/** spec: { drawbars: the highest footage value, volume: the highest volume (0: no Organ Flutes), noFoot: a footage it has not, wave: the name of the second wave, wave3: of the third,
 *  depths: [[byte, label, max, start]...] of 50 11 0n, depthNames: { page, label, group, note } the texts for them, volumeMax: volume 0 is the full level, switches: true for Glide and the realtime control (PSR-8000) } */
export function voicePage(spec, name) {
  const { drawbars = 0, volume = 9, noFoot = null, wave = 'Vintage', wave3 = null, depths = [], volumeMax = false, switches = false, depthNames = { page: 'Natural voices', label: 'Natural Voices', group: 'Natural Voices', note: 'For a channel that plays a Natural Voice.' } } = spec;
  const SWITCHES = switches ? [['Glide', [0x51, 0], [[0, 'Off'], [127, 'On']], 'The same as the pedal switch with the function Glide.'], ['Volume, Expression, Pan', [0x45], [[127, 'At once'], [0, 'From the next note']], 'When a change of these three is heard.']] : [];
  const params = range(16).flatMap((ch) => {
    const at = ch * STRIDE, section = `c${ch}`, organ = (o, label, group, extra) => ({ key: `c${ch}o${o}`, label, offset: at + 1 + o, min: 0, max: drawbars, section, group, organ: ch, ...extra });
    return [
      ...(drawbars ? [
        ...FEET.map((f, i) => organ(i, f, 'Footage', { control: 'fader', hidden: f === noFoot })).filter((p) => !p.hidden).reverse(), organ(16, 'Volume', 'Footage', { control: 'fader', min: volumeMax ? 0 : 1, max: volume, ...(volumeMax ? { format: (v) => (v ? String(v) : 'Max') } : {}) }), ...ATTACK.map((f, i) => organ(9 + i, f, 'Attack')).reverse(), organ(12, 'Attack Length', 'Attack'),
        organ(14, 'Attack Mode', 'Attack', { max: 1, options: [[0, 'Each'], [1, 'First']] }), organ(13, 'Response', 'Sound'), organ(15, 'Wave Variation', 'Sound', { max: wave3 ? 2 : 1, options: [[0, 'Sine'], [1, wave], ...(wave3 ? [[2, wave3]] : [])] }),
      ].map(({ hidden, ...p }) => p) : []),
      ...depths.map(([byte, label, max], i) => ({ key: `c${ch}d${byte}`, label, offset: at + DEPTH_AT + i, min: 0, max, section, group: depthNames.group, depth: byte, channel: ch })),
      ...SWITCHES.map(([label, bytes, options, help], i) => ({ key: `c${ch}s${i}`, label, offset: at + SWITCH_AT + i, min: 0, max: 127, options, section, group: 'Channel', sub: bytes, channel: ch, help })),
    ];
  });
  const init = () => { const d = new Uint8Array(16 * STRIDE); range(16).forEach((ch) => { const o = ch * STRIDE; d.set([0, 0, 0, 0, 0, 0, 0, drawbars, drawbars, 0, 0, 0, 0, 0, 0, 0, volume], o + 1); depths.forEach(([, , , start], i) => { d[o + DEPTH_AT + i] = start; }); SWITCHES.forEach(([, , options], i) => { d[o + SWITCH_AT + i] = options[0][0]; }); }); return d; };
  const messages = (d) => range(16).filter((ch) => d[ch * STRIDE] & KNOWN && drawbars).map((ch) => organBulk(d, ch));
  function receive(raw, base) {
    if (!isOwnMessage(raw) || raw[2] !== 0x73) return null;
    const d = Uint8Array.from(base), b = Array.from(raw.slice(4, -1));
    if (drawbars && b[0] === 6 && b[1] === 0x0b && b.length >= 7 + ORGAN && b[6] < 16) { d.set(b.slice(7, 7 + ORGAN), b[6] * STRIDE + 1); d[b[6] * STRIDE] |= KNOWN; return d; }
    const s = b[0] === 0x11 ? SWITCHES.findIndex(([, bytes]) => bytes.length === b.length - 3 && bytes.every((x, k) => b[2 + k] === x)) : -1;
    if (s >= 0) { d[(b[1] & 15) * STRIDE + SWITCH_AT + s] = b.at(-1); return d; }
    const i = b[0] === 0x50 && b[1] === 0x11 ? depths.findIndex(([x]) => x === b[3]) : -1;
    if (i < 0) return null;
    d[(b[2] & 15) * STRIDE + DEPTH_AT + i] = b[4]; return d;
  }
  return {
    key: 'voices', page: !drawbars ? depthNames.page : depths.length ? 'Organ and piano' : 'Organ Flutes', icon: '♬', label: !drawbars ? depthNames.label : depths.length ? 'Organ Flutes and Natural Voices' : 'Organ Flutes', size: 16 * STRIDE, mainlib: false, generator: false, autoLoad: false, cols: 3, init, params, receive,
    sections: range(16).map((ch) => ({ key: `c${ch}`, label: `Channel ${ch + 1}` })), sectionLabel: 'Channel', name: () => '',
    sendParam: (p, v, d, _ctx) => { if (p.sub) return own(0x11, p.channel, ...p.sub, v); if (p.depth !== undefined) return own(0x50, 0x11, p.channel, p.depth, v); d[p.organ * STRIDE] |= KNOWN; return organBulk(d, p.organ); },
    note: `Live over MIDI. The ${name} does not tell these settings: the page shows what was set here or came from its panel.`,
    groupInfo: { Footage: { note: 'For a channel that plays an Organ Flutes voice. A change sends all settings of the channel.' }, [depthNames.group]: { note: depthNames.note } },
    toSyx: (d) => messages(d).flat(), fromSyx: (msgs) => { let d = init(), any = false; for (const m of msgs) { const n = receive(m, d); if (n) { d = n; any = true; } } return any ? d : null; },
  };
}

// ------------------------------------------------------------------ the page Panel: style, chord, clock, vocal harmony parts
export const SECTIONS = [[127, 'None yet'], ...['A', 'B', 'C', 'D'].map((l, i) => [i, `Intro ${l}`]), ...['A', 'B', 'C', 'D'].map((l, i) => [8 + i, `Main ${l}`]), ...['AA', 'BB', 'CC', 'DD'].map((l, i) => [16 + i, `Fill In ${l}`]), [24, 'Break Fill'], ...['A', 'B', 'C', 'D'].map((l, i) => [32 + i, `Ending ${l}`])];
const TYPES = ['Maj', 'Maj6', 'Maj7', 'Maj7(#11)', 'Maj(9)', 'Maj7(9)', 'Maj6(9)', 'aug', 'min', 'min6', 'min7', 'min7b5', 'min(9)', 'min7(9)', 'min7(11)', 'minMaj7', 'minMaj7(9)', 'dim', 'dim7', '7th', '7sus4', '7b5', '7(9)', '7(#11)', '7(13)', '7(b9)', '7(b13)', '7(#9)', 'Maj7aug', '7aug', '1+8', '1+5', 'sus4', '1+2+5', 'cc'].map((t, i) => [i, t]);
const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'], ROOTS = LETTERS.flatMap((l, i) => [[0x20 | (i + 1), `${l}b`], [0x30 | (i + 1), l], [0x40 | (i + 1), `${l}#`]]);
const AT = { section: 0, root: 1, type: 2, bass: 3, bassType: 4, clock: 5, note: 6, notePart: 7, vocoder: 8, ledChannel: 9, led: 10, reverb: 11, chorus: 12, variation: 13, rotor: 14, tempo: 15, vhReverb: 17, vhChorus: 18, doc: 19, size: 20, partOn: 20, octave: 24, styleGroup: 28, style: 29 };
/** The PSR-8000 has two of each section and fill-ins between them. */
const SECTIONS_AB = [[127, 'None yet'], ...['Intro', 'Main'].flatMap((n, i) => ['A', 'B'].map((l, k) => [i * 8 + k, `${n} ${l}`])), [16, 'Fill In AA'], [17, 'Fill In BB'], [24, 'Fill In AB'], [25, 'Fill In BA'], [32, 'Ending A'], [33, 'Ending B']];
const MICROS = 60000000, tempoBytes = (bpm) => { const t = Math.min(0xffffff, Math.round(MICROS / bpm)); return [(t >> 21) & 7, (t >> 14) & 127, (t >> 7) & 127, t & 127]; };
/** Harmony/Echo of the late units (F0 43 73 01 50 04 and 51 04, in no document), the names as the units write them. Each type: [MSB, LSB, name]; the last three have a speed in the LSB. */
const HE_TYPES = [[0, 0, 'STANDARD DUET'], [1, 0, 'STANDARD TRIO'], [2, 0, 'FULL CHORD'], [0, 1, 'ROCK DUET'], [0, 2, 'COUNTRY DUET'], [1, 1, 'COUNTRY TRIO'], [3, 0, 'BLOCK'], [4, 0, '4-WAY CLOSE1'], [4, 1, '4-WAY CLOSE2'], [5, 0, '4-WAY OPEN'], [6, 0, '1+5'], [7, 0, 'OCTAVE'], [8, 0, 'STRUM'], [9, 0, 'MULTI ASSIGN'], [10, 0, 'ECHO', [4, 6, 8, 12]], [11, 0, 'TREMOLO', [8, 12, 16, 32]], [12, 0, 'TRILL', [12, 16, 24, 32]]];
const HE = { on: 31, type: 32, speed: 33, volume: 34, assign: 35, chordOnly: 36, touch: 37, size: 38 }, HE_BYTES = { 0: 'on', 2: 'assign', 3: 'chordOnly', 4: 'touch', 5: 'volume' }, MULTI_ASSIGN = 13;
function harmonyEcho(p) {
  const at = (key, label, extra, send) => p(`he${key}`, label, 'Harmony/Echo', { offset: HE[key], ...extra }, send), set = (n) => (v) => own(0x50, 4, 0, n, v), type = (_v, _c, d) => { const [m, l, , speeds] = HE_TYPES[d[HE.type]]; return own(0x51, 4, 0, 0, 2, m, speeds ? d[HE.speed] : l); };
  const yes = [[0, 'Off'], [127, 'On']];
  return [
    at('on', 'Harmony/Echo', { options: yes, control: 'switch', help: 'The same as the button on the unit.' }, set(0)), at('type', 'Type', { options: HE_TYPES.map(([, , t], i) => [i, t]) }, type),
    at('speed', 'Speed', { max: 3, options: range(4).map((i) => [i, String(i + 1)]), dynamic: (d) => { const s = HE_TYPES[d[HE.type]]?.[3]; return s ? { options: s.map((x, i) => [i, String(x)]) } : { hidden: true }; }, help: 'The note length: 8 = an eighth note.' }, type),
    at('volume', 'Volume', { control: undefined }, set(5)), at('assign', 'Assign', { options: [[16, 'AUTO'], [17, 'MULTI'], [0, 'R1'], [1, 'R2']], dynamic: (d) => (d[HE.type] === MULTI_ASSIGN ? { hidden: true } : {}), help: 'The keyboard part that plays the added notes.' }, set(2)),
    at('chordOnly', 'Chord Note Only', { options: yes, control: 'switch', dynamic: (d) => (d[HE.type] >= MULTI_ASSIGN ? { hidden: true } : {}), help: 'Only a note of the chord gets the added notes.' }, set(3)), at('touch', 'Touch Limit', { control: undefined, help: 'The effect works from this key velocity on.' }, set(4)),
  ];
}
/** What a message says about Harmony/Echo: d with it, or null. */
function readHarmonyEcho(b, d) {
  if (b[0] === 0x50) { const k = HE_BYTES[b[3]]; if (b.length !== 5 || b[2] || !k || (k === 'assign' && ![0, 1, 16, 17].includes(b[4]))) return null; d[HE[k]] = k === 'on' || k === 'chordOnly' ? (b[4] ? 127 : 0) : b[4]; return d; }
  if (b[2] || b[3] || b[4] !== 2 || b.length !== 7) return null;
  const i = HE_TYPES.findIndex(([m, l, , s]) => m === b[5] && (s ? b[6] < 4 : l === b[6])); if (i < 0) return null;
  d[HE.type] = i; if (HE_TYPES[i][3]) d[HE.speed] = b[6]; return d;
}
/** The page's settings; spec: { harmony, led: true where it has key lights, natural: the CVP-209 generation's Natural Voice effects, chords: false for a unit
 *  that takes no chords, clock: false for one without a message for its clock, sections: its own list of style sections, volumeMode: true for one that has the realtime control of a channel's volume and no other settings of a channel,
 *  styles: [[folder, names]...] of the program's styles in the order of its numbers (43 73 01 11 0n 16, in no document),
 *  panelParts: [[number, name, true for one that is always on]...] the keyboard parts whose switch and octave it takes (F0 43 73 01 50 08, in no document),
 *  harmonyEcho: true for one that takes the Harmony/Echo settings, panelMore: the unit's facts for the other settings of the late units (yamaha-xg-arranger-late.js), only with harmonyEcho } */
export function panelPage(spec, name) {
  const late = spec.panelMore ? lateSettings(spec.panelMore) : null;
  const p = (key, label, group, extra, send) => ({ key, label, group, offset: AT[key], min: 0, max: 127, control: 'list', send, ...extra });
  const chord = (_v, _c, d) => [0xf0, 0x43, 0x7e, 2, d[AT.root], d[AT.type], d[AT.bass], d[AT.bassType], 0xf7], clock = [[0, 'Not set'], [2, 'Internal'], [3, 'External (MIDI)']];
  const STYLE = (spec.styles ?? []).flatMap(([, names], g) => names.map((n) => [g, n])).map(([g, n], i) => ({ group: g, option: [i + 1, `${String(i + 1).padStart(3, '0')} ${n}`] })), NONE = [0, 'None yet'];
  const params = [
    ...(spec.styles ? [
      p('styleGroup', 'Style Folder', 'Style', { options: spec.styles.map(([n], i) => [i, n]), help: 'Shows the styles of this folder. It sends nothing.', set: (d, v) => { d[AT.styleGroup] = v; d[AT.style] = 0; d[AT.style + 1] = 0; }, get: (d) => d[AT.styleGroup] }, () => []),
      p('style', 'Style', 'Style', { size: 2, max: STYLE.length, options: [NONE, ...STYLE.map((x) => x.option)], dynamic: (d) => ({ options: [NONE, ...STYLE.filter((x) => x.group === d[AT.styleGroup]).map((x) => x.option)] }), get: (d) => d[AT.style] * 128 + d[AT.style + 1], set: (d, v) => { d[AT.style] = v >> 7; d[AT.style + 1] = v & 127; if (v) d[AT.styleGroup] = STYLE[v - 1].group; }, help: 'Selects the style on the unit. The unit sets the tempo of the style.' }, (v) => (v ? own(0x11, 0, 0x16, ((v - 1) * 2) >> 7, ((v - 1) * 2) & 127) : [])),
    ] : []),
    p('section', 'Section', 'Style', { options: spec.sections ?? (spec.sectionsAB ? SECTIONS_AB : SECTIONS), help: 'Switches the style to this section.' }, (v) => (v === 127 ? [] : [0xf0, 0x43, 0x7e, 0, v, 0x7f, 0xf7])),
    p('tempo', 'Tempo', 'Style', { size: 2, min: 20, max: 500, control: 'number', format: (v) => `${v} BPM`, help: 'Sets the internal clock.', get: (d) => d[AT.tempo] * 128 + d[AT.tempo + 1], set: (d, v) => { d[AT.tempo] = v >> 7; d[AT.tempo + 1] = v & 127; } }, (v) => [0xf0, 0x43, 0x7e, 1, ...tempoBytes(v), 0xf7]),
    ...(spec.clock === false ? [] : [p('clock', 'Clock', 'Style', { options: clock, help: `External: the ${name} follows the clock it receives.` }, (v) => (v ? own(v) : []))]),
    ...(spec.chords === false ? [] : [p('root', 'Chord Root', 'Chord', { options: ROOTS }, chord), p('type', 'Chord Type', 'Chord', { options: TYPES }, chord), p('bass', 'Bass Note', 'Chord', { options: [[127, 'None'], ...ROOTS] }, chord), p('bassType', 'Bass Chord Type', 'Chord', { options: [[127, 'None'], ...TYPES] }, chord)]),
    ...(spec.harmony ? [
      p('note', 'Pitch to Note', 'Vocal harmony', { max: 1, options: [[0, 'Off'], [1, 'On']], control: 'switch', help: 'The voice at the microphone plays the part below.' }, (v) => own(0x11, 0, 0x50, 0, v)), p('notePart', 'Pitch to Note Part', 'Vocal harmony', { options: spec.harmonyParts.map((l, i) => (Array.isArray(l) ? l : [[0, 1, 2, 4][i], l])) }, (v) => own(0x11, 0, 0x50, 1, v)),
      p('vocoder', 'Harmony Part', 'Vocal harmony', { options: [[0, 'Off'], [1, 'Upper'], [2, 'Lower']], help: 'The keys that make the harmony.' }, (v) => own(0x11, 0, 0x50, 0x10, v)),
      ...(spec.harmonyDepths ? [p('vhReverb', 'Harmony Reverb Depth', 'Vocal harmony', { control: undefined, help: 'Reverb on the harmony voices only.' }, (v) => own(0x11, 0, 0x50, 0x11, v)), p('vhChorus', 'Harmony Chorus Depth', 'Vocal harmony', { control: undefined, help: 'Chorus on the harmony voices only.' }, (v) => own(0x11, 0, 0x50, 0x12, v))] : []),
    ] : []),
    ...(spec.docPlay ? [p('doc', 'DOC Playback', 'Playback', { options: [[0, 'Not set'], [0x13, 'Off'], [0x14, 'On']], help: 'The voice order DOC, for songs made for other Yamaha instruments.' }, (v) => (v ? own(v) : []))] : []),
    ...(spec.natural ? [
      p('reverb', 'Reverb Type', 'Natural Voices', { options: ['Room', 'Hall 1', 'Hall 2', 'Stage', 'Plate'].map((t, i) => [i, t]) }, (v) => own(0x31, 0, 0, v)), p('chorus', 'Chorus Type', 'Natural Voices', { options: ['Chorus', 'Celeste', 'Flanger'].map((t, i) => [i, t]) }, (v) => own(0x31, 0, 1, v)),
      p('variation', 'Variation Type', 'Natural Voices', { options: ['Delay LCR', 'Delay LR', 'Echo', 'Cross Delay', 'Symphonic', 'Rotary Speaker', 'Tremolo', 'Vibe Rotor', 'Auto Pan', 'Phaser', 'Auto Wah', 'Sound Board Rev', 'Off'].map((t, i) => [i, t]) }, (v) => own(0x31, 0, 2, v)),
      p('rotor', 'Vibe Rotor', 'Natural Voices', { options: [[0, 'Off'], [127, 'On']], control: 'switch', help: 'Works while the variation type is Vibe Rotor.' }, (v) => own(0x31, 0, 8, v)),
    ] : []),
    ...(spec.panelParts ?? []).flatMap(([n, l, stays], i) => (stays ? [] : [
      p(`part${n}`, l, 'Keyboard parts', { offset: AT.partOn + i, options: [[0, 'Off'], [127, 'On']], control: 'switch', help: 'The same as the button of this part.' }, (v) => own(0x50, 8, n, 0, v))])),
    ...(spec.panelParts ?? []).map(([n, l], i) =>
      p(`octave${n}`, `${l} Octave`, 'Keyboard parts', { offset: AT.octave + i, options: range(5).map((k) => [0x3e + k, k > 2 ? `+${k - 2}` : String(k - 2)]) }, (v) => own(0x50, 8, n, 3, v))),
    ...(spec.harmonyEcho ? harmonyEcho(p) : []),
    ...(late?.params ?? []),
    ...(spec.volumeMode ? [
      p('ledChannel', 'Channel', 'Volume of a held note', { max: 15, options: CH }, (_v, _c, d) => own(0x11, d[AT.ledChannel], 0x45, d[AT.led])),
      p('led', 'Volume, Expression, Pan', 'Volume of a held note', { options: [[127, 'At once'], [0, 'From the next note']], help: 'When this channel plays a change of these three.' }, (v, _c, d) => own(0x11, d[AT.ledChannel], 0x45, v)),
    ] : []),
    ...(spec.led ? [
      p('ledChannel', 'Channel', 'Key lights', { max: 15, options: CH }, (_v, _c, d) => own(0x11, d[AT.ledChannel], 0x47, d[AT.led])),
      p('led', 'Mode', 'Key lights', { options: spec.led.map((t, i) => [i, t]), help: 'The notes that this channel receives turn the key lights on and off.' }, (v, _c, d) => own(0x11, d[AT.ledChannel], 0x47, v)),
    ] : []),
  ];
  const size = late ? late.size : spec.harmonyEcho ? HE.size : spec.styles ? 31 : spec.panelParts ? 28 : AT.size;
  const init = () => { const d = new Uint8Array(size); if (spec.panelParts) { d[AT.partOn] = 127; d.fill(0x40, AT.octave, 28); } d[AT.section] = 127; d[AT.root] = 0x31; d[AT.bass] = 127; d[AT.bassType] = 127; d[AT.variation] = 12; d[AT.tempo + 1] = 120; if (spec.volumeMode) d[AT.led] = 127; if (spec.harmonyEcho) { d[HE.volume] = 100; d[HE.assign] = 16; } late?.init(d); return d; };
  function receive(raw, base) {
    if (!isOwnMessage(raw)) return null;
    const d = Uint8Array.from(base), b = Array.from(raw.slice(raw[2] === 0x7e ? 3 : 4, -1)), set = (k, v) => { d[AT[k]] = v; return d; };
    if (raw[2] === 0x7e) { if (!b[0]) return b[2] ? set('section', spec.sectionsAB && b[1] & 7 ? (b[1] & 0x78) | 1 : b[1]) : null; if (b[0] === 1 && b.length === 5) { const t = b[1] * 0x200000 + b[2] * 0x4000 + b[3] * 128 + b[4]; if (!t) return null; const v = Math.max(20, Math.min(500, Math.round(MICROS / t))); d[AT.tempo] = v >> 7; d[AT.tempo + 1] = v & 127; return d; } if (b[0] !== 2 || spec.chords === false) return null; d.set(b.slice(1, 5), AT.root); return d; }
    if (b.length === 1 && (b[0] === 2 || b[0] === 3)) return spec.clock === false ? null : set('clock', b[0]);
    if (b.length === 1 && spec.docPlay && (b[0] === 0x13 || b[0] === 0x14)) return set('doc', b[0]);
    if (b[0] === 0x11 && b[2] === 0x16 && spec.styles) { const i = (b[3] * 128 + b[4]) >> 1; if (!STYLE[i]) return null; d[AT.style] = (i + 1) >> 7; d[AT.style + 1] = (i + 1) & 127; d[AT.styleGroup] = STYLE[i].group; return d; }
    if (b[0] === 0x11 && b[2] === 0x50) { const k = { 0: 'note', 1: 'notePart', 16: 'vocoder', ...(spec.harmonyDepths ? { 17: 'vhReverb', 18: 'vhChorus' } : {}) }[b[3]]; return k && spec.harmony ? set(k, b[4]) : null; }
    if (spec.volumeMode && b[0] === 0x11 && b[2] === 0x45) { d[AT.ledChannel] = b[1] & 15; d[AT.led] = b[3] ? 127 : 0; return d; }
    if (spec.harmonyEcho && (b[0] === 0x50 || b[0] === 0x51) && b[1] === 4) return readHarmonyEcho(b, d);
    if (late && (b[0] === 0x50 || b[0] === 0x51) && b[1] !== 8) return late.read(b, d);
    if (b[0] === 0x50 && b[1] === 8 && spec.panelParts) { const i = spec.panelParts.findIndex(([n]) => n === b[2]); if (i < 0 || (b[3] !== 0 && b[3] !== 3)) return null; d[(b[3] ? AT.octave : AT.partOn) + i] = b[3] ? b[4] : b[4] ? 127 : 0; return d; }
    if (b[0] === 0x31) { const k = { 0: 'reverb', 1: 'chorus', 2: 'variation', 8: 'rotor' }[b[2]]; return k && spec.natural ? set(k, b[3]) : null; }
    return null;
  }
  return {
    key: 'panel', page: 'Panel', icon: '♪', label: 'Panel functions', size, mainlib: false, generator: false, autoLoad: false, cols: 3, init, params, receive, name: () => '',
    note: `Live over MIDI. The ${name} does not tell these settings: the page shows what was set here or came from its panel.`,
  };
}
export const _test = { organBulk, HE_TYPES };
