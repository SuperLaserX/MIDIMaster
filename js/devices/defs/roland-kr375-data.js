// Roland KR-375 and HP-555G: tones, drum sets and effects from their MIDI Implementations of March and January 1998 (docs/devices/roland-kr375.md).
// One sound source with nearly the same lists: SHARED holds what both have, KR and HP what only one has or names otherwise.
import { smallEffects } from './roland-kr17.js';
import { TONES } from './roland-e500-data.js';

const names = (text) => text.split('|').map((x) => { const m = /^(\d+):(.*)$/.exec(x); return m ? [Number(m[1]), m[2]] : [0, x]; }).filter(([, n]) => n);
/** "program name|CC 0:name/...", programs counted from 1, to [program from 0, CC 0, CC 32, name]. */
export const rows = (lsb, text) => text.split('/').flatMap((x) => { const [, pc, rest] = /^(\d+) (.*)$/.exec(x); return names(rest).map(([msb, name]) => [Number(pc) - 1, msb, lsb, name]); });
export const SHARED = [
  [64, "1 |8:Grand Piano1|16:UprightPiano/2 |8:Grand Piano2/3 |8:Rock Piano/4 |8:Honky-tonk 1/5 |8:Soft E.Piano|16:E.Piano 1|24:Sine Rhodes/6 Hard E.Piano|8:St.FM EP|16:E.Piano 2"
    + "/7 Harpsichord1|8:Harpsichord2/8 Analog Clav./12 Vibraphone/13 |8:Barafon/16 Santur/17 |32:VS Organ/18 Jazz Organ 1|8:Jazz Organ 3|32:Jazz Organ 2/19 Rock Organ 1"
    + "/20 Organ Flute|8:Trem.Flute|16:Theater Org./21 Digi Church/22 Accordion/23 Harmonica/25 Nylon Guitar|16:Nylon Gt.o|32:Nylon Gt.2/26 Steel Guitar|8:12str Guitar"
    + "/27 |8:Hawaiian Gt./28 JC E.Guitar/29 Muted Dis.Gt/31 DistortionGt|8:Power Gt.2/33 Acoustic Bs./34 Fingered Bs./40 |16:SH101 Bass/47 Harp/49 Strings/50 Slow Strings"
    + "/55 Choir Oohs/57 Trumpet/58 Trombone/61 Fr.Horn Solo/65 Soprano Sax/67 Blow Sax/69 Oboe/74 Flute/76 Blow Pipe/81 Syn.Square|1:FM Lead 1|8:JP8 Square"
    + "/82 Mg Lead|1:P5 Saw Lead|8:Rhythmic Saw/83 JP8 Pulse/84 Cheese Saw/85 Reso Saw/86 RAVE Vox/87 5th Lead/88 FM Lead 2/89 Fantasia 2/90 Soft Pad/91 P5 Poly/92 Heaven II"
    + "/94 Tine Pad/95 JP8 Sqr Pad/96 Sweep Pad 2/97 LFO RAVE/98 Ancestral/99 Vibra Bells/100 Harpvox/102 Calculating/103 Big Panner|1:Ai-yai-a|2:Echo Pan 2/107 Shamisen"
    + "/121 |1:Wah Brush Gt|6:Pick Scrape/123 |2:Thunder Bell/124 |4:Cat/125 |5:Bar Chimes/126 |7:Falling Down/127 |7:Finger Snap"],
  [65, "1 MIDI Piano1/2 MIDI Piano2/3 EG+Rhodes 1/5 Hard Rhodes/6 E.Piano 3|8:FM+SA EP/8 5th Ana.Clav/17 Full Organ 1/18 Jazz Organ 4|8:Organ Bass|32:Pipe Org. Bs/19 Rotary Org.S"
    + "/20 |8:Church Organ/31 Dazed Guitar|8:Power Guitar/33 A.Bass+Cymbl/35 Mute PickBs./94 Panner Pad/96 Polar Pad/98 Prologue/99 Clear Bells/100 Nylon Harp/102 Goblinson"
    + "/103 |2:Water Piano"],
  [66, "3 EG+Rhodes 2/6 |8:Hard FM EP/17 Lower Organ1|8:Lower Organ2|16:Lower Organ3|32:Metalic Org./18 Jazz Organ 5|8:Jazz Organ 6|32:Jazz Organ 7/19 Rotary Org.F"
    + "/31 Rock Rhythm2|8:Rock Rhythm/96 Converge/99 ChristmasBel/100 Nylon+Rhodes/102 50's Sci-Fi"],
  [67, "17 Full Organ 5|8:Full Organ 6|16:Full Organ 7|32:Full Organ 8"],
  [72, "1 Piano 1/2 Piano 2/3 Piano 3/4 Honky-tonk/5 E.Piano 1/6 E.Piano 2/7 Harpsichord/8 Clav./9 Celesta/10 Glocken/11 Music Box/12 Vibraphone/13 Marimba/14 Xylophone"
    + "/15 Tubularbell/16 Santur/17 Organ 1|16:Pop Organ 1/18 Organ 2/19 Rock Organ2/20 ChurchOrg.1/21 Reed Organ/22 AccordionFr/23 Harmonica/24 Bandoneon/25 Nylon-strGt"
    + "/26 Steel-strGt/27 Jazz Guitar/28 Clean Gt./29 Muted Gt.|8:Funk Gt./30 OverdriveGt/31 Dist.Guitar/32 Gt.Harmo/33 Acoustic Bs/34 Fingered Bs/35 Picked Bs./36 Fretless Bs"
    + "/37 Slap Bass 1/38 Slap Bass 2/39 Synth Bass1/40 Synth Bass2|16:Rubber Bass/41 Violin/42 Viola/43 Cello/44 Contrabass/45 Tremolo Str/46 Pizzicato/47 Harp/48 Timpani"
    + "/49 Strings/50 SlowStrings/51 Syn.Str 1/52 Syn.Str 2/53 Choir Aahs/54 Pop Voice/55 SynVox/56 Orche.Hit/57 Trumpet/58 Trombone/59 Tuba/60 M.Trumpet/61 FrenchHorns"
    + "/62 Brass 1/63 SynthBrass1|16:A.Brass 1/64 SynthBrass2/65 Soprano Sax/66 Alto Sax/67 Tenor Sax/68 BaritoneSax/69 Oboe/70 EnglishHorn/71 Bassoon/72 Clarinet/73 Piccolo"
    + "/74 Flute/75 Recorder/76 Pan Flute/77 Bottle Blow/78 Shakuhachi/79 Whistle/80 Ocarina/81 Square Wave/82 Saw Wave|8:Doctor Solo/83 SynCalliope/84 ChifferLead/85 Charang"
    + "/86 Solo Vox/87 5th SawWave/88 Bass & Lead/89 Fantasia/90 Warm Pad/91 Polysynth/92 Space Voice/93 Bowed Glass/94 Metal Pad/95 Halo Pad/96 Sweep Pad/97 Ice Rain"
    + "/98 Soundtrack/99 Crystal|1:Syn Mallet/100 Atmosphere/101 Brightness/102 Goblin/103 Echo Drops/104 Star Theme/105 Sitar/106 Banjo/107 Shamisen/108 Koto|8:Taisho Koto"
    + "/109 Kalimba/110 Bagpipe/111 Fiddle/112 Shanai/113 Tinkle Bell/114 Agogo/115 Steel Drums/116 Woodblock/117 Taiko|8:Concert BD/118 Melo.Tom 1/119 Synth Drum"
    + "/120 ReverseCym./121 Fret Noise/122 BreathNoise/123 Seashore/124 Bird/125 Telephone 1/126 Helicopter/127 Applause/128 Gun Shot"],
];
const KR = [[64, "11 Music Box/26 |16:Mandolin/35 Picked Bs./62 Brass 1"], [65, "11 Music Box/17 |8:Full Organ 2|16:Full Organ 3|32:Full Organ 4/26 |8:Nylon+Steel/81 CC Solo 2"], [66, "6 |16:Hard E.Piano"]];
const HP = [[64, "4 Honky-tonk/11 Orgel/35 Picked Bass"], [65, "81 CC Solo"]];

/** The GS list (CC 32 = 0): that of the E-500 with some names of their own, "program/CC 0": name. */
export const gs = (own) => TONES.map((list, pc) => list.map(([msb, name]) => [msb, own[`${pc + 1}/${msb}`] ?? name]));
const BOTH = { '26/16': 'Mandolin', '41/0': 'Violin', '43/0': 'Cello' };
export const KR_TONES = gs({ ...BOTH, '5/0': 'GS E.Piano1' });
export const HP_TONES = gs({ ...BOTH, '23/0': 'Harmonica', '27/8': 'Hawaiian Gt.', '31/0': 'DistortionGt', '33/0': 'Acoustic Bs.', '34/0': 'Fingered Bs.', '35/0': 'Picked Bs.', '57/0': 'Trumpet', '65/0': 'Soprano Sax', '69/0': 'Oboe', '74/0': 'Flute', '107/0': 'Shamisen' });

const DRUMS = [[1, 0, 'STANDARD'], [1, 64, 'STANDARD 2'], [9, 0, 'ROOM'], [9, 64, 'ROOM 2'], [17, 0, 'POWER'], [25, 0, 'ELECTRONIC'], [26, 0, 'TR-808'], [33, 0, 'JAZZ'], [41, 0, 'BRUSH'], [41, 64, 'BRUSH 2'], [49, 0, 'ORCHESTRA'], [57, 0, 'SOUND EFFECT']]; // the names with 2 as in the AT-20R's document
export const DRUMS_13 = () => drums([...DRUMS, DANCE]);
const DANCE = [26, 64, 'DANCE'], drums = (list) => list.map(([pc, lsb, name]) => [pc - 1, 0, lsb, `Drum set ${name}`]);
const plain = (lsb) => !lsb || (lsb >= 64 && lsb <= 67);
/** The GS list and `lists` in the order of the programs. A name with * needs Receive bank LSB on, lists 64 to 67 are always taken. */
export const listed = (tones, lists) => [...tones.flatMap((list, pc) => list.map(([msb, name]) => [pc, msb, 0, name])), ...lists.flatMap(([lsb, text]) => rows(lsb, text)).map(([pc, msb, lsb, name]) => [pc, msb, lsb, plain(lsb) ? name : `${name} *`])]
  .map((r, i) => [r, i]).sort(([a, i], [b, j]) => a[0] - b[0] || a[2] - b[2] || a[1] - b[1] || i - j).map(([r]) => r);
/** Every tone for the button All tones: [program from 0, CC 0, CC 32, name], the drum sets last. */
const all = (tones, own, sets) => [...listed(tones, [...SHARED, ...own]), ...drums(sets)];
export const KR_ALL = all(KR_TONES, KR, [...DRUMS, DANCE]);
export const HP_ALL = all(HP_TONES, HP, DRUMS);

// ------------------------------------------------------------------ the 40 effects of the KR-375: starting values as on the KR-17
/** Parameters that its document does not print, by type. They are not shown and go out with their usual starting value. */
const UNPRINTED = { '1/32': [17, 18], '1/33': [7, 17, 18, 19], ...Object.fromEntries(['1/34', '1/64', '1/65', '1/83', '1/96', '2/0', '2/2', '2/3', '2/4', '2/5', '2/6', '2/7', '2/8', '2/9', '2/10', '2/11'].map((t) => [t, [17, 18]])), ...Object.fromEntries(['17/0', '17/1', '17/2'].map((t) => [t, [16, 17, 18, 19]])) };
const TO_127 = 5; // index of the plain numbers 0 to 127 in EFX_TEXTS
const isLimiter = (e) => e.type[0] === 1 && e.type[1] === 0x31;
export const KR375_EFFECTS = [{ name: 'Thru', type: [0, 1], start: Array(20).fill(0), params: [] }, ...smallEffects.filter((e) => e.type[0]).map((e) => ({
  ...e, params: e.params.filter(([n]) => !UNPRINTED[e.type.join('/')]?.includes(n)).map((p) => (isLimiter(e) && p[0] === 2 ? [2, p[1], TO_127, p[3]] : p)), // the ratio is printed as 0 to 127
}))];
