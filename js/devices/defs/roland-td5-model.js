// Roland TD-5 (1994): its addresses, settings and first values, from the MIDI implementation and instrument list of its French owner's manual (V1.00, 22 June 1994).
// Messages: roland-td-early-model.js; docs/devices/roland-td-5.md. No DOM.
//   00 pp 00 xx  patch pp: reverb type     00 pp tt xx  its heads (01-08) and rims (09-10)     01 00 bb xx  instruments of the other notes
//   02 00 tt xx  trigger input tt     03 00 00 xx  system
import { tdModel, instruments, upTo, options, ONOFF, centre, one, noteText, triggerRows } from './roland-td-early-model.js';

const LISTS = [
  ['KICK', 'Big|BigLow|BigLowAmb|Dance|Dry|House|Maple1|Maple2|MondoVerb|MondoVrbAmb|Mute|Pillow|Rap|Real|RealAmb|Reverb|ReverbAmb|Room1|Room1Amb|Room2|Solid|SolidAmb|VerbSolid|VrbSolidAmb|Wood|TR-808|TR-909|909Hard'],
  ['SNARE', 'Dynamic1|Dynamic1Amb|Dynamic2|Acoustic1|Acoustic2|Attack|Bong|Bounce|BounceAmb|Chipper|Clap!|Dance1|Dance2|Dopin\'1|Dopin\'2|Fat|Hip|House|HouseDopin\'|Hard|HardAmb|HardRock|L.A.Fat1|L.A.Fat1Amb|L.A.Fat2|L.A.Hard|L.A.HardAmb|Light|Loose1|Loose2|Loreal1|Loreal2|Maple|Rockabilly|Rocker|Rockin\'|Rockin\'Amb|RockRimShot|RocRmShtAmb|Ring|RingLight|Real1|Real2|Reggae|Rock1|Rock1Amb|Rock2|Roll|Tambrn!|Tight|TR-808|TR-909|BrushRoll|BrushSlap1|BrushSlap2|BrushSwish|BrushComb|Side Stick|Hall Stick|MassiveStik'],
  ['TOM', 'Dynamic1|Dynamic2|Dynamic3|DynamicAmb1|DynamicAmb2|DynamicAmb3|Real1|Real2|Real3|RealAmb1|RealAmb2|RealAmb3|Dry1|Dry2|Dry3|Rock1|Rock2|Rock3|Room1|Room2|Room3|RoomAmb1|RoomAmb2|RoomAmb3|Classic1|Classic2|Classic3|ClassicAmb1|ClassicAmb2|ClassicAmb3|Snapper1|Snapper2|Snapper3|BrushSlap1|BrushSlap2|BrushSlap3|TR-808'],
  ['HI-HAT', 'Groovy1|Groovy2|Rock1|Rock2|Real1|Real2|RockLight|Bright|Radio|Unber|Brush|TR-808'],
  ['CYMBAL', 'Crash1|Crash2|Crash3|Crash4|Crash-Crash|Splash-Crash|CrashSwell|Chinese1|Chinese2|Splash|Ride|RideBell|Ride-RdBell|SizzleRide|BrushRide|TR-808'],
  ['PERCUSSION', 'BongoHigh|BongoLow|BongoLo-Hi|CongaHOp-HMt|CongaComb|CongaLowOpen|CongaHiMute|CongaHiSlap|Cowbell|Claves|GuiroLong|GuiroShort|GuiroLg-Sh|Maracas|Shaker|Tambourine1|Tambourine2|TimbaleHigh|TimbaleLow|Vibra-Slap|Agogo1|Agogo2|Cabasa|CuicaMute|CuicaOpen|WhistleLong|WhistleShort|WhistleLg-Sh|TriangleMute|TriangleOpen|TriMute-Open|WoodBlock1|WoodBlock2|TalkingDrum|Taiko|TR-808Clap1|TR-808Clap2|808Cowbell1|808Cowbell2'],
  ['EFFECT', 'Snaps|Ti-Ta|Asiantones|Trimsine|Major|Noise1|Noise2|Bomb|Metal|MetalStick|Random1|Random2|Random3|Falldown|ReverseKick|ReverseSnare|ReverseCymbl|ReverseAm'],
].map(([g, t]) => [g, t.split('|')]);
let count = 0;
export const GROUPS = LISTS.map(([g, l]) => { const first = count; count += l.length; return [g, first]; });
/** The unit shows a letter and the number in its group (K01); names alone repeat between the groups. */
export const INSTS = LISTS.flatMap(([g, l]) => l.map((n, i) => `${{ CYMBAL: 'C', PERCUSSION: 'P', EFFECT: 'E', 'HI-HAT': 'H' }[g] ?? g[0]}${String(i + 1).padStart(2, '0')} ${n}`));
export const I = instruments(INSTS, GROUPS);
export const PATCHES = 32, SOUND = 7, TRIG = 8;
export const PADS = ['KICK', 'SNARE', 'HI-HAT', 'CRASH', 'TOM 1', 'TOM 2', 'TOM 3', 'RIDE'];
/** The notes of the pads: [head, rim]. They are fixed; the hi-hat plays 42 closed, 44 pedal, 46 open, its rim 22 and 26. */
export const PAD_NOTES = [[36, 35], [38, 40], [46, 26], [49, 52], [48, 50], [45, 47], [41, 43], [51, 53]];
/** The notes of the instruments that no pad plays, in the order of their addresses. */
export const EXTRA_NOTES = [...upTo(8).map((i) => 27 + i), 37, 39, ...upTo(34).map((i) => 54 + i)];

// ---------------------------------------------------------------- a sound: seven bytes
export const instAt = (d, at) => (d[at] << 4) | d[at + 1], putInst = (d, at, n) => { d[at] = n >> 4; d[at + 1] = n & 15; };
const LEVEL = { min: 0, max: 15 };
export const PAN = [...upTo(7).map((i) => `L${7 - i}`), 'CTR', ...upTo(7).map((i) => `R${i + 1}`), 'RND', 'ALT'].map((t, i) => [i, t]);
const ROWS = [
  [2, 'Level', LEVEL], [3, 'Pan', { options: PAN, help: 'RND: another place at each hit. ALT: left and right in turn' }],
  [4, 'Pitch', { min: 0x2d, max: 0x53, format: (v) => (v > 64 ? `+${(v - 64) * 5}` : String((v - 64) * 5)), parse: (t) => Math.round(Number(t) / 5) + 64, help: '10 is a semitone' }], [5, 'Decay', centre(0x21, 0x5f, 64)], [6, 'Reverb level', LEVEL],
];
const voice = (key, at, group, section) => [
  ...I.voice(key, at, group, section, { size: 2, get: (d) => instAt(d, at), set: (d, n) => putInst(d, at, n) }).map((p) => ({ ...p, format: p.key.endsWith('.0') ? I.name : p.format })), ...ROWS.map(([i, label, more]) => one(`${key}.${i}`, label, at + i, group, section, more)),
];
const plain = (list) => list.map((p) => (p.key.endsWith('.0') ? { ...p, dynamic: (d) => ({ options: p.dynamic(d).options.map(([n]) => [n, I.name(n)]) }) } : p));

/** The sounds of a patch: a head and a rim for each pad. */
export const SOUNDS = PADS.flatMap((n, pad) => [0, 1].map((rim) => ({ pad, rim, at: 1 + (pad + 8 * rim) * SOUND, label: `${n}${rim ? ' RIM' : ''}`, note: PAD_NOTES[pad][rim] })));
export const REVERBS = 'OFF|RM1|RM2|HL1|HL2|PLT|TRE|DL1|DL2|DL3|DL4|DL5|DL6|DL7|DL8|DL9|FB1|FB2|FB3|FB4|FB5';
export const KIT_PARAMS = [
  one('reverb', 'Reverb type', 0, 'Reverb', 'reverb', { options: options(REVERBS), help: 'RM: room, HL: hall, 1 bright and 2 soft. PLT: plate, TRE: tremolo, DL: one delay, FB: delay from side to side with repeats' }),
  ...SOUNDS.flatMap((s, i) => plain(voice(`s${i}`, s.at, s.label, `p${s.pad}`))),
];
const KEYS = new Map(KIT_PARAMS.map((p) => [p.key, p]));
export const soundParam = (s, at) => KEYS.get(`s${s}.${at}`) ?? null;
export const EXTRA_PARAMS = EXTRA_NOTES.flatMap((note, i) => plain(voice(`n${i}`, i * SOUND, `Note ${noteText(note)}`, 'notes')));
const EXTRA_KEYS = new Map(EXTRA_PARAMS.map((p) => [p.key, p]));
export const extraParam = (note, at) => EXTRA_KEYS.get(`n${EXTRA_NOTES.indexOf(note)}.${at}`) ?? null;

// ---------------------------------------------------------------- triggers, system
const TRIG_ROWS = triggerRows('OFF|30|40|50|60|70|80');
export const TRIG_PARAMS = PADS.flatMap((name, p) => [
  one(`t${p}.0`, 'Trigger type', p * TRIG, name, 't', { options: options('PD5|PD7|PD9|P1|P2|KD5|K1|K2|KIK|SNR|TOM|FLR'), help: 'The pad connected here. The TD-5 sets the last four values below with it: read again after a change' }),
  ...TRIG_ROWS.map(([label, more], i) => one(`t${p}.${i + 1}`, label, p * TRIG + 1 + i, name, 't', more)),
]);
export const SETUP_PARAMS = [
  one('x3', 'Sound', 3, 'Metronome', 'x', { options: options('VCE voice|CLI click|CLA claves|WBK wood block|TRI triangle|COW cowbell|CGA conga|TLK talking drum|MRC maracas|CAB cabasa|CUI cuica|AGG agogo|TMB tambourine|SNP snaps|909 snare|808 cowbell') }), one('x4', 'Level', 4, 'Metronome', 'x', LEVEL),
  one('x5', 'Pan', 5, 'Metronome', 'x', { options: [...PAN.slice(0, 15), [15, 'PHO']], help: 'PHO: in the phones only' }), one('x6', 'Beat', 6, 'Metronome', 'x', { options: options('1/4|2/4|3/4|4/4|5/4|6/4|7/4|2/8|4/8|6/8|8/8|TR1|TR2|TR3|TR4') }),
  one('x0', 'MIDI sync', 0, 'MIDI', 'x', { options: ONOFF, help: 'Must be OFF while data goes to the TD-5' }), one('x1', 'Program change', 1, 'MIDI', 'x', { options: options('OFF|RCE|TRS|R-T'), help: 'RCE: receive, TRS: send, R-T: both' }), one('x2', 'FD-7 control', 2, 'MIDI', 'x', { options: options('FOT (4)|MOD (1)|HLD (64)|GN1 (16)|GN2 (17)'), help: 'The controller of the hi-hat pedal' }),
  one('x7', 'Acoustic trigger', 7, 'Triggers', 'x', { options: ONOFF, help: 'For triggers on acoustic drums' }),
];

// ---------------------------------------------------------------- objects
const pairs = (first, n) => upTo(n).map((i) => [first + i * SOUND, 2]);
export const M = tdModel({
  name: 'TD-5', model: [0x6e],
  objects: {
    kit: { count: PATCHES, word: 'patch', runs: pairs(1, 16), blocks: (n) => [[[0, n, 0], 1], ...upTo(16).map((t) => [[0, n, t + 1], SOUND])] },
    extra: { count: 1, word: 'instruments of the other notes', runs: pairs(0, EXTRA_NOTES.length), blocks: () => EXTRA_NOTES.map((_, i) => [[1, 0, i], SOUND]) },
    trig: { count: 1, word: 'triggers', blocks: () => PADS.map((_, i) => [[2, 0, i], TRIG]) },
    setup: { count: 1, word: 'system', blocks: () => [[[3, 0, 0], 8]] },
  },
});

// ---------------------------------------------------------------- first values: our own, not the unit's
const first = (g, i = 0) => GROUPS.find(([t]) => t === g)[1] + i;
const FIRST = [[first('KICK'), first('KICK', 1)], [first('SNARE'), first('SNARE', 57)], [first('HI-HAT'), first('HI-HAT')], [first('CYMBAL'), first('CYMBAL', 9)], [first('TOM'), first('TOM')], [first('TOM', 1), first('TOM', 1)], [first('TOM', 2), first('TOM', 2)], [first('CYMBAL', 10), first('CYMBAL', 11)]];
function sound(d, at, inst) { putInst(d, at, inst); d.set([12, 7, 64, 64, 4], at + 2); }
export function firstKit() { const d = new Uint8Array(M.objects.kit.size); d[0] = 1; for (const s of SOUNDS) sound(d, s.at, FIRST[s.pad][s.rim]); return d; }
export function firstExtra() { const d = new Uint8Array(M.objects.extra.size); EXTRA_NOTES.forEach((n, i) => sound(d, i * SOUND, n === 37 ? first('SNARE', 57) : n === 39 ? first('PERCUSSION', 35) : first('PERCUSSION', i % 39))); return d; }
export function firstTrig() { const d = new Uint8Array(M.objects.trig.size); PADS.forEach((_, p) => d.set([p ? 1 : 5, 7, 3, 0, 10, 2, 2, 0], p * TRIG)); return d; }
export const firstSetup = () => Uint8Array.from([0, 3, 0, 1, 10, 7, 3, 0]);
const GM = [[[35, 36], 'KICK', 0], [[37], 'SNARE', 57], [[38, 39, 40], 'SNARE', 0], [[41, 43], 'TOM', 2], [[45, 47], 'TOM', 1], [[48, 50], 'TOM', 0], [[42, 44, 46], 'HI-HAT', 0], [[49, 52, 55, 57], 'CYMBAL', 0], [[51, 53, 59], 'CYMBAL', 10]];
export const forNote = (note) => { const g = GM.find(([n]) => n.includes(note)); return g ? first(g[1], g[2]) : first('PERCUSSION'); };
