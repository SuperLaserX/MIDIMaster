// Yamaha MU5 (V1.00): its own SysEx protocol (model 44, not XG), the system settings and the 16 parts.
// docs/devices/yamaha-mu5.md.

export const YAMAHA = 0x43, MODEL = 0x44;
export const PARTS = 16, PART_SIZE = 22, SYSTEM_SIZE = 7, DRUM_BANK = 127, OFF = 16;
const PARTS_SIZE = PARTS * PART_SIZE;

export const VOICES = [
  'GrandPno/BritePno/E.Grand/HnkyTonk/E.Piano1/E.Piano2/Harpsi./Clavi./Celesta/Glocken/MusicBox/Vibes/Marimba/Xylophon/TubulBel/Dulcimer',
  'DrawOrgn/PercOrgn/RockOrgn/ChrchOrg/ReedOrgn/Acordion/Harmnica/TangoAcd/NylonGtr/SteelGtr/Jazz Gtr/CleanGtr/Mute.Gtr/Ovrdrive/Dist.Gtr/GtrHarmo',
  'Aco.Bass/FngrBass/PickBass/Fretless/SlapBas1/SlapBas2/SynBass1/SynBass2/Violin/Viola/Cello/ContraBs/Trem.Str/Pizz.Str/Harp/Timpani',
  'Strings1/Strings2/Syn.Str1/Syn.Str2/ChoirAah/VoiceOoh/SynVoice/Orch.Hit/Trumpet/Trombone/Tuba/Mute.Trp/Fr.Horn/BrasSect/SynBras1/SynBras2',
  'SprnoSax/Alto Sax/TenorSax/Bari.Sax/Oboe/Eng.Horn/Bassoon/Clarinet/Piccolo/Flute/Recorder/PanFlute/Bottle/Shakhchi/Whistle/Ocarina',
  'SquareLd/Saw.Lead/CaliopLd/Chiff Ld/CharanLd/Voice Ld/Fifth Ld/Bass &Ld/NewAgePd/Warm Pad/PolySyPd/ChoirPad/BowedPad/MetalPad/Halo Pad/SweepPad',
  'Rain/SoundTrk/Crystal/Atmosphr/Bright/Goblins/Echoes/SF/Sitar/Banjo/Shamisen/Koto/Kalimba/Bagpipe/Fiddle/Shanai',
  'TnklBell/Agogo/SteelDrm/WoodBlok/TaikoDrm/MelodTom/Syn.Drum/RevCymbl/FretNoiz/BrthNoiz/Seashore/Tweet/Telphone/Helicptr/Applause/Gunshot',
].join('/').split('/');
/** The drum kits by program; any other program chooses the first. */
export const KITS = { 0: 'Standard', 8: 'Room', 16: 'Rock', 24: 'Elctrnic', 25: 'Analog', 32: 'Jazz', 40: 'Brush', 48: 'Classic' };

const n3 = (v) => String(v).padStart(3, '0');
const dev = (ctx) => (ctx?.deviceId ?? 0) & 15;
/** The part numbers in the addresses: 0 is part 10, 1-9 are parts 1-9, A-F parts 11-16. */
export const blockOf = (part) => (part === 9 ? 0 : part < 9 ? part + 1 : part);
export const partOf = (block) => (block === 0 ? 9 : block < 10 ? block - 1 : block);
export const partLabel = (p) => `Part ${p + 1}`;

// ------------------------------------------------------------------ messages
const sum = (bytes) => (128 - (bytes.reduce((a, b) => a + b, 0) & 127)) & 127;
/** Data from an address on: F0 43 1n 44 aa bb cc data sum F7. */
export const message = (ctx, addr, data) => { const b = [...addr, ...data]; return [0xf0, YAMAHA, 0x10 | dev(ctx), MODEL, ...b, sum(b), 0xf7]; };
/** A request for `count` bytes from an address on. */
export const request = (ctx, addr, count) => { const b = [...addr, 0, count >> 7, count & 127]; return [0xf0, YAMAHA, 0x20 | dev(ctx), MODEL, ...b, sum(b), 0xf7]; };
export const isOwn = (raw) => raw?.length > 8 && raw[0] === 0xf0 && raw[1] === YAMAHA && raw[3] === MODEL && raw[raw.length - 1] === 0xf7;
/** { request, addr, data, ok (the sum is right) } or null. */
export function parse(raw) {
  if (!isOwn(raw)) return null;
  const kind = raw[2] & 0xf0;
  if (kind !== 0x10 && kind !== 0x20 && kind !== 0x30) return null;
  const body = Array.from(raw).slice(4, -1);
  return { request: kind !== 0x10, device: raw[2] & 15, addr: body.slice(0, 3), data: body.slice(3, -1), ok: (body.reduce((a, b) => a + b, 0) & 127) === 0 };
}
/** Where a message's bytes lie: { key, at } or null. */
export function placeOf([a, b, c]) {
  if (a === 0 && b === 0 && c < SYSTEM_SIZE) return { key: 'system', at: c };
  if (a === 2 && b < PARTS && c < PART_SIZE) return { key: 'parts', at: partOf(b) * PART_SIZE + c };
  return null;
}
/** Put the messages for an object into a copy of its data: { data, count }. */
export function applyMessages(key, msgs, base) {
  const data = Uint8Array.from(base);
  let count = 0;
  for (const raw of msgs) {
    const m = parse(raw), at = m && !m.request && m.ok ? placeOf(m.addr) : null;
    if (at?.key !== key) continue;
    data.set(m.data.slice(0, (key === 'parts' ? PART_SIZE : SYSTEM_SIZE) - (at.at % (key === 'parts' ? PART_SIZE : SYSTEM_SIZE))), at.at);
    count++;
  }
  return { data, count };
}
/** All 16 parts, in the unit's own order. */
export const partMessages = (d, ctx) => Array.from({ length: PARTS }, (_, b) => message(ctx, [2, b, 0], d.slice(partOf(b) * PART_SIZE, (partOf(b) + 1) * PART_SIZE)));
/** The system settings but the Device Number: another one than the editor's would end the connection. */
export const systemMessages = (d, ctx) => [message(ctx, [0, 0, 0], d.slice(0, 2)), message(ctx, [0, 0, 3], d.slice(3, 7))];
/** The system settings with every byte, as the unit sends them (files). */
export const systemDump = (d, ctx) => [message(ctx, [0, 0, 0], d)];

// ------------------------------------------------------------------ start values
export const systemInit = () => Uint8Array.from([8, 0, 0x10, 0x7f, 0x40, 0, 1]);
const PART = [0, 0, 0, 1, 1, 100, 64, 64, 0, 127, 8, 0, 0x42, 8, 64, 64, 64, 64, 0, 15, 64, 0];
export function partsInit() {
  const d = new Uint8Array(PARTS_SIZE);
  for (let p = 0; p < PARTS; p++) { d.set(PART, p * PART_SIZE); d[p * PART_SIZE + 2] = p; }
  d[9 * PART_SIZE] = DRUM_BANK;
  return d;
}

// ------------------------------------------------------------------ values
const signed = (v) => `${v > 64 ? '+' : ''}${v - 64}`;
const semis = (v) => `${signed(v)} semitones`;
const panText = (v) => (v < 64 ? `L${64 - v}` : v > 64 ? `R${v - 64}` : 'Center');
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const noteText = (v) => `${NOTES[v % 12]}${Math.floor(v / 12) - 2}`;
const cents = (v) => `${signed(v - 64)} cents`; // -100 (1Ch) to +100 (E4h), 80h: none
const OFF_ON = [[0, 'Off'], [1, 'On']];
const NIBBLES = (at) => ({ size: 2, min: 0x1c, max: 0xe4, format: cents, get: (d) => d[at] * 16 + d[at + 1], set: (d, v) => { d[at] = v >> 4; d[at + 1] = v & 15; } });

const voiceList = VOICES.map((n, i) => [i, `${n3(i + 1)} ${n}`]);
/** The program a drum part has after it was sent this one. */
export const kitOf = (pgm) => (KITS[pgm] ? pgm : 0);
const kitList = Object.entries(KITS).map(([p, n]) => [Number(p), `${n3(Number(p) + 1)} ${n}`]);
/** The name the display shows for a part's voice. */
export const voiceName = (bank, pgm) => (bank === DRUM_BANK ? KITS[pgm] ?? '' : bank ? 'Off' : VOICES[pgm]);
function voiceOptions(bank, pgm) {
  const l = bank === DRUM_BANK ? kitList : voiceList;
  return l.some(([v]) => v === pgm) ? l : [...l, [pgm, n3(pgm + 1)]];
}
const BANKS = [[0, 'Voices'], [DRUM_BANK, 'Drum kits']];

export const SYSTEM = [
  { key: 'tune', label: 'Master Tune', offset: 0, group: 'System', ...NIBBLES(0) },
  { key: 'volume', label: 'Master Volume', offset: 3, min: 0, max: 127, group: 'System' },
  { key: 'transpose', label: 'Master Transpose', offset: 4, min: 0x28, max: 0x58, format: semis, group: 'System' },
  { key: 'mute', label: 'Mute Lock', offset: 5, options: OFF_ON, control: 'switch', group: 'System', help: 'On: parts muted on the panel stay muted when a song sends the start-up message GM System On.' },
  { key: 'local', label: 'Local Control', offset: 6, options: OFF_ON, control: 'switch', group: 'System', help: 'On: the MU5\'s own keys play its voices. Off: they only send MIDI.' },
  { key: 'device', label: 'Device Number', offset: 2, options: [...Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]), [16, 'All']], control: 'list', group: 'System', readOnly: true, help: 'Set on the unit. If it is not All, choose the same number as the device ID on the Connect page.' },
];

const CHANNELS = [...Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]), [OFF, 'Off']];
// [byte, label, group, extra]
const PART_LIST = [
  [2, 'Receive Channel', 'Voice', { options: CHANNELS, control: 'list' }],
  [3, 'Receive Note Message', 'Voice', { options: OFF_ON, control: 'switch', help: 'Off: the part takes no notes.' }],
  [4, 'Mono/Poly', 'Voice', { options: [[0, 'Mono'], [1, 'Poly']] }],
  [5, 'Volume', 'Mix', {}],
  [6, 'Pan', 'Mix', { format: panText }],
  [7, 'Note Shift', 'Pitch and range', { min: 0x28, max: 0x58, format: semis }],
  [10, 'Tune', 'Pitch and range', { nibbles: true }],
  [8, 'Note Limit Low', 'Pitch and range', { format: noteText, control: 'list' }],
  [9, 'Note Limit High', 'Pitch and range', { format: noteText, control: 'list' }],
  [13, 'Velocity Sensitivity', 'Pitch and range', { max: 15 }],
  [14, 'EG Attack', 'Envelope and vibrato', { min: 0x39, max: 0x47, format: signed }],
  [15, 'EG Release', 'Envelope and vibrato', { min: 0x39, max: 0x47, format: signed }],
  [16, 'LFO Speed', 'Envelope and vibrato', { min: 0x39, max: 0x47, format: signed }],
  [17, 'LFO Depth', 'Envelope and vibrato', { min: 0x31, max: 0x4f, format: signed }],
  [18, 'LFO Delay', 'Envelope and vibrato', {}],
  [12, 'Pitch Bend Range', 'Controllers', { min: 0x28, max: 0x58, format: semis }],
  [19, 'Modulation Wheel LFO Depth', 'Controllers', { max: 15 }],
  [20, 'After Touch Pitch', 'Controllers', { min: 0x28, max: 0x58, format: semis }],
  [21, 'After Touch LFO Depth', 'Controllers', { max: 15 }],
];
export const PARAMS = Array.from({ length: PARTS }, (_, p) => {
  const o = p * PART_SIZE, base = { section: `p${p}`, part: p };
  return [
    {
      ...base, key: `p${p}_bank`, label: 'Bank', offset: o, min: 0, max: 127, group: 'Voice', control: 'list', options: p === 9 ? BANKS.slice(1) : BANKS, relayout: true, readOnly: p === 9,
      get: (d) => d[o], set: (d, v) => { d[o] = v; if (v === DRUM_BANK) d[o + 1] = kitOf(d[o + 1]); },
      help: p === 9 ? 'Part 10 always plays drum kits.' : undefined,
      dynamic: (d) => (BANKS.some(([v]) => v === d[o]) ? {} : { options: [...BANKS, [d[o], `Bank ${d[o]}: silent`]] }),
    },
    {
      ...base, key: `p${p}_voice`, label: 'Voice', offset: o + 1, min: 0, max: 127, group: 'Voice', control: 'list', options: voiceList,
      dynamic: (d) => ({ options: voiceOptions(d[o], d[o + 1]) }),
    },
    ...PART_LIST.map(([a, label, group, { nibbles, ...extra }]) => ({ ...base, key: `p${p}_${a}`, label, offset: o + a, min: 0, max: 127, group, ...(nibbles ? NIBBLES(o + a) : extra) })),
  ];
}).flat();

/** A live change: the bytes of one parameter. */
export function sendParam(p, _v, d, ctx) {
  const at = p.part === undefined ? [0, 0, p.offset] : [2, blockOf(p.part), p.offset % PART_SIZE];
  return message(ctx, at, d.slice(p.offset, p.offset + (p.size ?? 1)));
}
