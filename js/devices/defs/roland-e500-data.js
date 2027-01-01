// Roland E-500, E-500 OR, E-300 and KR-75: tones, drum sets and effects from their MIDI Implementation (April 1998) and the E-500's
// owner's manual (docs/devices/roland-e500.md). The names and texts of the effect parameters are those of roland-kr17-data.js.
import { EFFECTS } from './roland-kr17-data.js';

const split = (lines) => lines.flatMap((l) => l.split('/')).map((l) => l.split('|').map((x) => { const m = /^(\d+):(.*)$/.exec(x); return m ? [Number(m[1]), m[2]] : [0, x]; }));
/** The GS list (CC 32 = 0) by program number, 8 in a line: "name|CC 0:name|...". */
export const TONES = split([
  "Piano 1|8:Piano 1w|16:Piano 1d/Piano 2|8:Piano 2w/Piano 3|8:Piano 3w/Honky-tonk|8:Honky-tonk 2/E.Piano 1|8:Detuned EP 1|16:E.Piano 1v|24:60's E.Piano/GS E.Piano2|8:Detuned EP 2|16:E.Piano 2v/Harpsichord|8:Coupled Hps.|16:Harpsi.w|24:Harpsi.o/Clav.",
  "Celesta/Glockenspiel/Music Box/GS Vibe|8:Vibe.w/GS Marimba|8:Marimba/Xylophone/Tubular-bell|8:Church Bell|9:Carillon/GS Santur",
  "Organ 1|1:Full Organ 1|8:Detuned Or.1|9:Full Organ 2|16:Pop Organ 1|17:Pop Organ 2|18:Pop Organ|32:Full Organ 4|33:Full Organ 3/Organ 2|1:Jazz Organ 3|8:Detuned Or.2|32:Jazz Organ 1/Rock Organ 2/Church Org.1|8:Church Org.2|16:Church Org.3/Reed Organ/Accordion Fr|8:Accordion It/GS Harmonica|1:Harmonica/Bandoneon",
  "GS Nylon Gt.|8:Ukulele|16:Nylon Gt.o|32:Nylon Guitar/Steel-str.Gt|8:12-str.Gt|9:Nylon+Steel|16:GS Mandolin|32:Steel Gt.2/Jazz Guitar|8:GS Hawaiian/Clean Gt.|8:Chorus Gt./Muted Gt.|8:Funk Gt.|16:Funk Gt.2/Overdrive Gt/GS Dist.Gt.|8:Feedback Gt./Gt.Harmonics|8:Gt. Feedback|16:Gt.Harmonics",
  "GS Ac.Bass/GS Fing.Bass/GS Picked Bs/Fretless Bs./Slap Bass 1/Slap Bass 2/Synth Bass 1|1:SynthBass101|8:Synth Bass 3/Synth Bass 2|8:Synth Bass 4|16:Rubber Bass",
  "GS Violin|8:Slow Violin/Viola/GS Cello/Contrabass/Tremolo Str/PizzicatoStr/GS Harp/Timpani",
  "GS Strings|8:Orchestra/GS Sl.Str/Syn.Strings1|8:Syn.Strings3/Syn.Strings2/Choir Aahs|32:Choir/Pop Voice/SynVox/OrchestraHit",
  "GS Trumpet|1:Trumpet/GS Trombone|1:Trombone 2/Tuba/MutedTrumpet/French Horn|1:Fr.Horn 2/Brass 1|8:Brass 2/Synth Brass1|8:Synth Brass3|16:AnalogBrass1/Synth Brass2|8:Synth Brass4|16:AnalogBrass2",
  "GS Sop.Sax/Alto Sax|8:Blow Sax/Tenor Sax|8:Blow Sax/Baritone Sax/GS Oboe/English Horn/Bassoon/Clarinet",
  "Piccolo/GS Flute/Recorder/Pan Flute/Bottle Blow/Shakuhachi/Whistle/Ocarina",
  "Square Wave|1:Square|8:Sine Wave/Saw Wave|1:Saw|8:Doctor Solo/Syn.Calliope/Chiffer Lead/Charang/Solo Vox/5th Saw Wave/Bass & Lead",
  "Fantasia/Warm Pad/Polysynth/Space Voice/Bowed Glass/Metal Pad/Halo Pad/Sweep Pad",
  "Ice Rain/Soundtrack/Crystal|1:Syn Mallet/Atmosphere/Brightness/Goblin/Echo Drops|1:Echo Bell|2:Echo Pan/Star Theme",
  "Sitar|1:Sitar 2/Banjo/GS Shamisen/Koto|8:Taisho Koto/Kalimba/Bagpipe/Fiddle/Shanai",
  "Tinkle Bell/Agogo/Steel Drums/Woodblock|8:Castanets/Taiko|8:Concert BD/Melo. Tom 1|8:Melo. Tom 2/Synth Drum|8:808 Tom|9:Elec Perc./Reverse Cym.",
  "Gt.FretNoise|1:Gt.Cut Noise|2:String Slap/Breath Noise|1:Fl.Key Click/Seashore|1:Rain|2:Thunder|3:Wind|4:Stream|5:Bubble/Bird|1:Dog|2:Horse-Gallop|3:Bird 2/Telephone 1|1:Telephone 2|2:DoorCreaking|3:Door|4:Scratch|5:Windchime/Helicopter|1:Car-Engine|2:Car-Stop|3:Car-Pass|4:Car-Crash|5:Siren|6:Train|7:Jetplane|8:Starship|9:Burst Noise/Applause|1:Laughing|2:Screaming|3:Punch|4:Heart Beat|5:Footsteps/Gun Shot|1:Machine Gun|2:Lasergun|3:Explosion",
]);

/** The other lists: CC 32, then "program name|CC 0:name|...", programs counted from 1. */
const LISTS = [
  [64, "1 Piano 1|8:Grand Piano1|16:UprightPiano/2 Piano 2|8:Grand Piano2/3 |8:Rock Piano/4 Honky-tonk|8:Honky-tonk 1/5 E.Piano 1|8:Soft E.Piano|16:E.Piano 1|24:Sine Rhodes/6 Hard E.Piano|8:St.FM EP|16:E.Piano 2/7 Harpsichord1|8:Harpsichord2|16:Harpsi.w|24:Harpsi.o/8 Analog Clav./12 Vibraphone/13 GS Marimba|8:Barafon/16 Santur/17 Pop Organ 1|8:Pop Organ 2|16:Pop Organ|32:VS Organ/18 Jazz Organ 1|8:Jazz Organ 3|32:Jazz Organ 2/19 Rock Organ 1/20 Organ Flute|8:Trem.Flute|16:Theater Org./21 Digi Church/22 Accordion|8:Accordion It/23 Harmonica/25 Nylon Guitar|8:Gut Guitar|16:Nylon Gt.o|32:Nylon Gt.2/26 Steel Guitar|8:12str Guitar|16:Mandolin/27 Jazz Guitar|8:Hawaiian Gt./28 JC E.Guitar|8:Chorus Gt./29 Muted Dis.Gt|8:Funk Gt.|16:Funk Gt.2/31 DistortionGt|8:Power Gt.2/33 Acoustic Bs./34 Fingered Bs./35 Picked Bass/39 Synth Bass 1|1:SynthBass101|8:Synth Bass 3/40 |16:SH101 Bass/41 Violin|8:Slow Violin/43 Cello/47 Harp/49 Strings|8:Orchestra/50 Slow Strings"
    + "/55 Choir Oohs/57 Trumpet/58 Trombone|1:Trombone 2/61 Fr.Horn Solo|1:French Horn/62 Brass 1|8:Brass 2/65 Soprano Sax/67 Blow Sax/69 Oboe/74 Flute/76 Blow Pipe/81 Syn.Square|1:FM Lead 1|8:JP8 Square/82 Mg Lead|1:P5 Saw Lead|8:Rhythmic Saw/83 JP8 Pulse/84 Cheese Saw/85 Reso Saw/86 RAVE Vox/87 5th Lead/88 FM Lead 2/89 Fantasia 2/90 Soft Pad/91 P5 Poly/92 Heaven II/94 Tine Pad/95 JP8 Sqr Pad/96 Sweep Pad 2/97 LFO RAVE/98 Ancestral/99 Vibra Bells|1:Syn Mallet/100 Harpvox/102 Calculating/103 Big Panner|1:Ai-yai-a|2:Echo Pan 2/107 Shamisen/121 Gt.FretNoise|1:Gt.Cut Noise|2:String Slap|6:Pick Scrape/123 Seashore|1:Rain|2:Thunder Bell|3:Wind|4:Stream|5:Bubble/124 Bird|1:Dog|2:Horse-Gallop|3:Bird 2|4:Cat/125 Telephone 1|1:Telephone 2|2:DoorCreaking|3:Door|4:Scratch|5:Bar Chimes/126 Helicopter|1:Car-Engine|2:Car-Stop|3:Car-Pass|4:Car-Crash|5:Siren|6:Train|7:Falling Down|8:Starship|9:Burst Noise/127 Applause|1:Laughing|2:Screaming|3:Punch|4:Heart Beat|7:Finger Snap"],
  [65, "1 MIDI Piano1/2 MIDI Piano2/3 EG+Rhodes 1|8:Piano 3w/5 Hard Rhodes|8:Detuned EP 1|16:E.Piano 1|24:Sine Rhodes/6 E.Piano 3|8:FM+SA EP|16:Hard E.Piano/8 5th Ana.Clav/17 Full Organ 1|8:Full Organ 2|16:Full Organ 3|32:Full Organ 4/18 Jazz Organ 4|8:Organ Bass|32:Pipe Org. Bs/19 Rotary Org.S/20 Church Organ|8:Church Organ|16:Theater Org./25 Gut Guitar/26 Steel Guitar|8:Nylon+Steel|16:Steel Gt.2/29 Muted Dis.Gt|8:Funk Gt.|16:Funk Gt.2/31 Dazed Guitar|8:Power Guitar/33 A.Bass+Cymbl/35 Mute PickBs./81 CC Solo|1:FM Lead 1|8:JP8 Square/94 Panner Pad/98 Prologue/99 Clear Bells|1:Syn Mallet/100 Nylon Harp/102 Goblinson/103 |1:Echo Bell"],
  [66, "3 EG+Rhodes 2|8:Piano 3w/5 E.Piano 1|8:Chord EP1|16:E.Piano 1|24:Sine Rhodes/6 |8:Hard FM EP/17 Lower Organ1|8:Lower Organ2|16:Lower Organ3|32:Metalic Org./18 Jazz Organ 5|8:Jazz Organ 6|32:Jazz Organ 7/19 Rotary Org.F/25 Chord Gt1|8:Gut Guitar|16:Nylon Gt.o|32:Nylon Gt.2/31 Rock Rhythm2|8:Rock Rhythm/89 Chord Syn1/96 Converge/99 ChristmasBel|1:Syn Mallet/100 Nylon+Rhodes/102 50's Sci-Fi"],
  [67, "17 Full Organ 5|8:Full Organ 6|16:Full Organ 7|32:Full Organ 8"],
  [2, "5 |16:FM+SA EP/17 |40:Organ Bass/27 |1:Mellow Gt./31 |9:Feedback Gt2|18:5th Dist./36 |5:Mr.Smooth/39 |16:Reso SH Bass/49 |11:Choir Str./50 |9:Warm Strings/64 |1:Soft Brass/82 |16:Waspy Synth/88 |2:Fat & Perky/99 |2:Soft Crystal|9:Digi Bells/103 |4:Big Panner"],
];
const listOf = ([lsb, text]) => text.split('/').flatMap((x) => { const [, pc, rest] = /^(\d+) (.*)$/.exec(x); return split([rest])[0].filter(([, n]) => n).map(([msb, name]) => [Number(pc) - 1, msb, lsb, name]); });
/** Printed as "LSB 115 (74h)": the second number is taken, the bank of the EM-15 has it too. */
export const ORIENTAL_LSB = 0x74;
const ORIENTAL = "11 Strings Octave/17 Oriental Org1/21 Oriental Org2/40 Folk Violin Vib/41 Folk Violin/42 Brass Octave/66 Oriental Sax/83 Accordion 1/85 Accordion 2/86 JV Accordion/87 Kanoun Stereo/95 Kanoun 1/96 Kanoun 2/97 Kanoun Trm/99 Kanoun Oct/100 Kawala 2/101 Kawala 1/102 Kawala Oct/103 Kawala OctV/106 Bozouki/107 Bozouki Trm/108 Bozouki V-Mix/110 Oud Trm/111 Rababa/112 Oud 1/113 Oud 2/114 Oud 1 Trm/115 Oud 1 Trm Vmix/116 Oud 2 Trm Vmix/117 Oud Oct/118 Nay/119 Nay Oct/120 Nay OctV/121 Mizmar Trm/122 Mizmar/123 Mizmar Oct/126 Mizmar Dual/127 Arghoul";
const drums = (rows) => rows.map(([pc, lsb, name]) => [pc - 1, 0, lsb, `Drum set ${name}`]);
/** Every tone for the button All tones: [program from 0, CC 0, CC 32, name]. Lists 64 to 67 are always taken, the others only with Receive bank LSB on. */
const marked = (rows) => rows.map(([pc, msb, lsb, name]) => [pc, msb, lsb, lsb && (lsb < 64 || lsb > 67) ? `${name} *` : name]);
const DRUMS = drums([[1, 64, 'STANDARD'], [9, 64, 'ROOM'], [17, 0, 'POWER'], [25, 0, 'ELECTRONIC'], [26, 0, 'TR-808'], [26, 64, 'DANCE'], [41, 64, 'BRUSH'], [49, 0, 'ORCHESTRA'], [57, 0, 'SFX']]);
const order = (rows) => rows.map((r, i) => [r, i]).sort(([a, i], [b, j]) => (/^Drum set/.test(a[3]) - /^Drum set/.test(b[3])) || a[0] - b[0] || i - j).map(([r]) => r);
const GS_ROWS = TONES.flatMap((p, pc) => p.map(([msb, name]) => [pc, msb, 0, name]));
export const ALL_TONES = order(marked([...GS_ROWS, ...LISTS.flatMap(listOf), ...DRUMS]));
export const OR_TONES = order(marked([...GS_ROWS, ...LISTS.flatMap(listOf), ...listOf([ORIENTAL_LSB, ORIENTAL]), ...DRUMS, ...drums([[118, 0, 'E-40 Modified'], [118, 1, 'Oriental Set 1'], [118, 2, 'Oriental Set 2']])]));

// ------------------------------------------------------------------ the 40 effects: type, then parameter number = starting value, all in hex but the number
const EFX = `0100 1=01 2=45 3=01 4=31 5=4D 6=00 7=48 8=3A 9=00 10=38 20=7F
0101 1=45 2=47 3=4A 4=48 5=44 6=40 7=3C 8=3B 9=01 19=40 20=7F
0102 1=7F 2=40 17=40 18=40 20=7F
0110 1=30 2=01 17=3B 18=45 19=40 20=60
0111 1=4C 2=03 17=45 18=36 19=40 20=54
0120 1=24 2=10 3=40 4=10 5=7F 19=40 20=54
0121 1=01 2=00 3=44 4=3E 5=28 6=48 20=60
0122 1=06 2=71 3=18 4=7F 5=11 6=78 7=58 8=40 9=60 10=00 11=00 20=7F
0123 1=00 2=00 3=10 4=0B 5=14 6=64 7=5A 16=40 17=40 18=40 20=7F
0124 1=0A 2=05 3=5F 4=4F 5=5A 6=36 16=40 17=40 18=40 20=7F
0130 1=4A 2=64 3=03 17=40 18=40 19=40 20=68
0131 1=55 2=04 3=10 4=03 17=40 18=40 19=40 20=68
0140 1=18 2=08 3=4F 4=05 5=42 6=16 16=40 20=70
0141 1=10 2=08 3=28 4=28 5=3C 6=7F 16=7F 20=7F
0142 1=00 2=00 3=0A 4=08 5=38 7=5A 16=40 17=40 18=40 20=7F
0143 1=20 2=08 3=68 4=5A 16=40 17=40 18=40 20=50
0150 1=5A 2=6C 3=58 4=01 5=00 6=00 8=7F 16=0E 17=40 18=40 20=7F
0151 1=5A 2=6C 3=58 4=01 5=0C 6=15 7=5A 8=7F 16=0E 17=40 18=40 20=7F
0152 1=14 2=00 3=07 4=4A 5=7F 6=7F 7=7F 8=7F 16=10 17=40 18=40 20=7F
0153 1=28 2=07 3=14 4=00 5=7F 6=7F 7=7F 8=7F 9=4C 10=7F 16=10 20=7F
0154 1=3C 2=40 3=4E 4=7F 5=40 16=10 17=40 18=40 20=7F
0155 1=02 2=18 3=40 4=56 16=40 17=40 18=40 20=7F
0156 1=00 2=10 3=30 16=20 17=40 18=40 20=7F
0160 1=47 2=3E 3=00 4=7F 5=3B 6=42 7=00 8=01 9=00 10=40 16=40 20=5F
0161 1=47 2=40 3=4C 4=5F 5=02 6=40 16=40 17=40 18=3A 20=5F
0200 1=30 2=40 6=0D 7=0A 8=30 10=40 20=50
0201 1=30 2=40 6=10 7=05 8=28 9=68 10=20 20=50
0202 1=30 2=40 6=6E 7=4E 8=7F 10=08 20=50
0203 1=30 2=40 6=0A 7=0C 8=30 10=40 20=48
0204 1=30 2=40 6=0B 7=0C 8=28 9=60 10=20 20=48
0205 1=30 2=40 6=6E 7=4E 8=7F 10=20 20=48
0206 1=7F 2=40 6=40 7=09 8=48 10=40 20=50
0207 1=7F 2=40 6=10 7=0B 8=28 9=63 10=20 20=50
0208 1=7F 2=40 6=6E 7=4E 8=7F 10=10 20=58
0209 1=0A 2=09 3=48 5=40 6=6E 7=4E 8=7F 10=10 20=58
020A 1=10 2=0B 3=28 4=63 5=40 6=6E 7=4E 8=7F 10=10 20=70
020B 1=0A 2=09 3=48 5=40 6=10 7=0B 8=28 9=63 10=40 20=70
1100 1=1A 2=08 3=48 5=40 6=6E 7=4E 8=7F 10=10 20=60
1101 1=10 2=0B 3=28 4=63 5=40 6=6E 7=4E 8=7F 10=10 20=60
1102 1=10 2=08 3=48 5=40 6=10 7=0B 8=28 9=63 10=40 20=58`;
const TO_127 = 5; // index of the plain numbers 0 to 127 in EFX_TEXTS
export const E500_EFFECTS = [{ name: 'Thru', type: [0, 1], start: Array(20).fill(0), params: [] }, ...EFX.split('\n').map((line) => {
  const [t, ...rest] = line.split(' '), type = [parseInt(t.slice(0, 2), 16), parseInt(t.slice(2), 16)], like = EFFECTS.find((e) => e.type[0] === type[0] && e.type[1] === type[1]), start = [...like.start]; // the parameters that the document does not print keep their usual starting value
  const params = rest.map((x) => { const [n, v] = x.split('='), p = like.params.find(([k]) => k === Number(n)); start[n - 1] = parseInt(v, 16); return t === '0131' && n === '2' ? [2, p[1], TO_127, p[3]] : p; });
  return { name: like.name, type, start, params };
})];
