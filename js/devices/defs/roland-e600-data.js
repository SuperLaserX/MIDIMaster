// Lists of the Roland E-600 (1999), from its MIDI Implementation (1.00, February 1999: tones p. 23-26, effects p. 16-22) and its owner's manual (drum sets,
// p. 236-238): docs/devices/roland-e-600.md. The value texts of the effects are those of the same tables in roland-sc88pro-data.js.
import * as SC from './roland-sc-data.js';
import { EFX_TEXTS as PRO } from './roland-sc88pro-data.js';

const upTo = (n) => Array.from({ length: n }, (_, i) => i), hex = (t) => parseInt(t, 16);

// ---------------------------------------------------------------- tones: CC 32, then program (hex) and its tones: name, or CC 0 (hex) in front of it
const LIST = {
  0x00: `00 Piano 1|08 Piano 1w|10 Piano 1d/01 Piano 2|08 Piano 2w/02 Piano 3|08 Piano 3w/03 Honky-tonk|08 Honky-tonk 2/04 GS E.Piano1|08 Detuned EP 1|10 E.Piano 1v|18 60's E.Piano/05 GS E.Piano2|08 Detuned EP 2|10 E.Piano 2v/06 Harpsichord|08 Coupled Hps.|10 Harpsi.w|18 Harpsi.o/07 Clav.
/08 Celesta/09 Glockenspiel/0A GS Music Box/0B GS Vibe|08 Vibe.w/0C GS Marimba|08 Marimba/0D Xylophone/0E Tubular-bell|08 Church Bell|09 Carillon/0F GS Santur
/10 Organ 1|01 Full Organ 1|08 Detuned Or.1|09 Full Organ 2|10 Pop Organ 1|11 Pop Organ 2|12 Pop Organ|20 Full Organ 4|21 Full Organ 3/11 Organ 2|01 Jazz Organ 3|08 Detuned Or.2|20 Jazz Organ 1/12 Rock Organ 2/13 Church Org.1|08 Church Org.2|10 Church Org.3/14 Reed Organ/15 Accordion Fr|08 Accordion It/16 GS Harmonica|01 Harmonica/17 Bandoneon
/18 GS Nylon Gt.|08 Ukulele|10 Nylon Gt.o|20 Nylon Guitar/19 Steel-str.Gt|08 12-str.Gt|09 Nylon+Steel|10 GS Mandolin|20 Steel Gt.2/1A Jazz Guitar|08 GS Hawaiian/1B Clean Gt.|08 Chorus Gt/1C Muted Gt.|08 Funk Gt.|10 Funk Gt.2/1D Overdrive Gt/1E GS Dist.Gt|08 Feedback Gt./1F Gt.Harmonics|08 Gt. Feedback|10 Gt.Harmonics
/20 GS Ac.Bass/21 GS Fing.Bass/22 GS Picked Bs/23 Fretless Bs./24 Slap Bass 1/25 Slap Bass 2/26 Synth Bass 1|01 SynthBass101|08 Synth Bass 3/27 Synth Bass 2|08 Synth Bass 4|10 Rubber Bass
/28 GS Violin|08 Slow Violin/29 Viola/2A GS Cello/2B Contrabass/2C Tremolo Str/2D PizzicatoStr/2E GS Harp/2F Timpani/30 GS Strings|08 Orchestra/31 GS Sl.Str/32 Syn.Strings1|08 Syn.Strings3/33 Syn.Strings2/34 Choir Aahs|20 Choir/35 Pop Voice/36 SynVox/37 OrchestraHit
/38 GS Trumpet|01 Trumpet/39 GS Trombone|01 Trombone 2/3A Tuba/3B MutedTrumpet/3C French Horn|01 Fr.Horn 2/3D Brass 1|08 Brass 2/3E Synth Brass1|08 Synth Brass3|10 AnalogBrass1/3F Synth Brass2|08 Synth Brass4|10 AnalogBrass2
/40 GS Sop.Sax/41 Alto Sax|08 Blow Sax/42 Tenor Sax|08 Blow Sax/43 Baritone Sax/44 GS Oboe/45 English Horn/46 Bassoon/47 Clarinet/48 Piccolo/49 GS Flute/4A Recorder/4B Pan Flute/4C Bottle Blow/4D Shakuhachi/4E Whistle/4F Ocarina
/50 Square Wave|01 Square|08 Sine Wave/51 Saw Wave|01 Saw|08 Doctor Solo/52 Syn.Calliope/53 Chiffer Lead/54 Charang/55 Solo Vox/56 5th Saw Wave/57 Bass & Lead/58 Fantasia/59 Warm Pad/5A Polysynth/5B Space Voice/5C Bowed Glass/5D Metal Pad/5E Halo Pad/5F Sweep Pad
/60 Ice Rain/61 Soundtrack/62 Crystal|01 Syn Mallet/63 Atmosphere/64 Brightness/65 Goblin/66 Echo Drops|01 Echo Bell|02 Echo Pan/67 Star Theme/68 Sitar|01 Sitar 2/69 Banjo/6A GS Shamisen/6B Koto|08 Taisho Koto/6C Kalimba/6D Bagpipe/6E Fiddle/6F Shanai
/70 Tinkle Bell/71 Agogo/72 Steel Drums/73 Woodblock|08 Castanets/74 Taiko|08 Concert BD/75 Melo. Tom 1|08 Melo. Tom 2/76 Synth Drum|08 808 Tom|09 Elec Perc./77 Reverse Cym./78 Gt.FretNoise|01 Gt.Cut Noise|02 String Slap/79 Breath Noise|01 Fl.Key Click
/7A Seashore|01 Rain|02 Thunder|03 Wind|04 Stream|05 Bubble/7B Bird|01 Dog|02 Horse-Gallop|03 Bird 2/7C Telephone 1|01 Telephone 2|02 DoorCreaking|03 Door|04 Scratch|05 Windchime/7D Helicopter|01 Car-Engine|02 Car-Stop|03 Car-Pass|04 Car-Crash|05 Siren|06 Train|07 Jetplane|08 Starship|09 Burst Noise
/7E Applause|01 Laughing|02 Screaming|03 Punch|04 Heart Beat|05 Footsteps/7F Gun Shot|01 Machine Gun|02 Lasergun|03 Explosion`,
  0x02: '1A |01 Mellow Gt./1E |09 Feedback Gt2|12 5th Dist./23 |05 Mr.Smooth/26 |10 Reso SH Bass/30 |0B Choir Str./31 |09 Warm Strings/3F |01 Soft Brass/51 |10 Waspy Synth/57 |02 Fat & Perky/62 |02 Soft Crystal|09 Digi Bells',
  0x40: `00 |08 Grand Piano1|10 UprightPiano/01 |08 Grand Piano2/02 |08 Rock Piano/03 |08 Honky-tonk 1/04 |08 Soft E.Piano|10 E.Piano 1|18 Sine Rhodes/05 Hard E.Piano|08 St.FM EP|10 E.Piano 2/06 Harpsichord1|08 Harpsichord2/07 Analog Clav./0A Music Box/0B Vibraphone/0C |08 Barafon/0F Santur
/10 |20 VS Organ/11 Jazz Organ 1|08 Jazz Organ 3|20 Jazz Organ 2/12 Rock Organ 1/13 Organ Flute|08 Trem.Flute|10 Theater Org./14 Digi Church/15 Accordion/16 Harmonica/18 Nylon Guitar|08 Gut Guitar|10 Nylon Gt.o|20 Nylon Gt.2/19 Steel Guitar|08 12str Guitar|10 Mandolin/1A |08 Hawaiian Gt./1B JC E.Guitar/1C Muted Dis.Gt/1E DistortionGt|08 Power Gt.2
/20 Acoustic Bs./21 Fingered Bs./22 Picked Bs./27 |10 SH101 Bass/28 Violin/2A Cello/2E Harp/30 Strings/31 Slow Strings/34 Rich Choir/35 Jazz Voices/36 Choir Oohs/38 Trumpet/39 Trombone/3C Fr.Horn Solo/3D Brass 1/40 Soprano Sax/42 Blow Sax/44 Oboe/49 Flute/4B Blow Pipe
/50 Syn.Square|01 FM Lead 1|08 JP8 Square/51 Mg Lead|01 P5 Saw Lead|08 Rhythmic Saw/52 JP8 Pulse/53 Cheese Saw/54 Reso Saw/55 RAVE Vox/56 5th Lead/57 FM Lead 2/58 Fantasia 2/59 Soft Pad/5A P5 Poly/5B Heaven II/5D Tine Pad/5E JP8 Sqr Pad/5F Sweep Pad 2/60 LFO RAVE/61 Ancestral/62 Vibra Bells/63 Harpvox/65 Calculating/66 Big Panner|01 Ai-yai-a|02 Echo Pan 2/6A Shamisen
/78 |01 Wah Brush Gt|06 Pick Scrape/7A |02 Thunder Bell/7B |04 Cat/7C |05 Bar Chimes/7D |07 Falling Down/7E |07 Finger Snap`,
  0x41: '00 MIDI Piano1/01 MIDI Piano2/02 EG+Rhodes 1/04 Hard Rhodes/05 E.Piano 3|08 FM+SA EP/07 5th Ana.Clav/0A Music Box/10 Full Organ 1|08 Full Organ 2|10 Full Organ 3|20 Full Organ 4/11 Jazz Organ 4|08 Organ Bass|20 Pipe Org. Bs/12 Rotary Org.S/13 Church Organ|08 Church Organ/18 Gut Guitar/19 |08 Nylon+Steel/1E Dazed Guitar|08 Power Guitar/20 A.Bass+Cymbl/22 Mute PickBs./35 Doos Voice/50 CC Solo 2/5D Panner Pad/5F Polar Pad/61 Prologue/62 Clear Bells/63 Nylon Harp/65 Goblinson/66 |02 Water Piano',
  0x42: '02 EG+Rhodes 2/05 |08 Hard FM EP|10 Hard E.Piano/10 Lower Organ1|08 Lower Organ2|10 Lower Organ3|20 Metalic Org./11 Jazz Organ 5|08 Jazz Organ 6|20 Jazz Organ 7/12 Rotary Org.F/1E Rock Rhythm2|08 Rock Rhythm/35 Thum Voice/5F Converge/62 ChristmasBel/63 Nylon+Rhodes/65 50\'s Sci-Fi',
  0x43: '10 Full Organ 5|08 Full Organ 6|10 Full Organ 7|20 Full Organ 8/35 Doot Accent', 0x44: '35 Dat Accent', 0x45: '35 Bop Accent', 0x46: '35 Doos & Doot', 0x47: '35 Dat & Bop',
  0x48: `00 Piano 1*/01 Piano 2*/02 Piano 3*/03 Honky-tonk*/04 E.Piano 1*|18 60'sE.Piano*/05 E.Piano 2*/06 Harpsichord*/07 Clav.*/08 Celesta*/09 Glocken*/0A Music Box*/0B Vibraphone*/0C Marimba*/0D Xylophone*/0E Tubularbell*|09 Carillon*/0F Santur*/10 Organ 1*|10 Pop Organ 1*/11 Organ 2*/12 Rock Organ2*/13 ChurchOrg.1*/14 Reed Organ*/15 AccordionFr*/16 Harmonica*/17 Bandoneon*
/18 Nylon-strGt*/19 Steel-strGt*/1A Jazz Guitar*/1B Clean Gt.*/1C Muted Gt.*|08 Funk Gt.*|10 Funk Gt.2/1D OverdriveGt*/1E Dist.Guitar*/1F Gt.Harmo*/20 Acoustic Bs*/21 Fingered Bs*/22 Picked Bs.*/23 Fretless Bs*/24 Slap Bass 1*/25 Slap Bass 2*/26 Synth Bass1*/27 Synth Bass2*|10 Rubber Bass*/28 Violin*/29 Viola*/2A Cello*/2B Contrabass*/2C Tremolo Str*/2D Pizzicato*/2E Harp*/2F Timpani*
/30 Strings*/31 SlowStrings*/32 Syn.Str 1*/33 Syn.Str 2*/34 Choir Aahs*/35 Pop Voice*/36 SynVox*/37 Orche.Hit*/38 Trumpet*/39 Trombone*/3A Tuba*/3B M.Trumpet*/3C FrenchHorns*/3D Brass 1*/3E SynthBrass1*|10 A.Brass 1*/3F SynthBrass2*/40 Soprano Sax*/41 Alto Sax*/42 Tenor Sax*/43 BaritoneSax*/44 Oboe*/45 EnglishHorn*/46 Bassoon*/47 Clarinet*
/48 Piccolo*/49 Flute*/4A Recorder*/4B Pan Flute*/4C Bottle Blow*/4D Shakuhachi*/4E Whistle*/4F Ocarina*/50 Square Wave*/51 Saw Wave*|08 Doctor Solo*/52 SynCalliope*/53 ChifferLead*/54 Charang*/55 Solo Vox*/56 5th SawWave*/57 Bass & Lead*/58 Fantasia*/59 Warm Pad*/5A Polysynth*/5B Space Voice*/5C Bowed Glass*/5D Metal Pad*/5E Halo Pad*/5F Sweep Pad*
/60 Ice Rain*/61 Soundtrack*/62 Crystal*|01 Syn Mallet*/63 Atmosphere*/64 Brightness*/65 Goblin*/66 Echo Drops*/67 Star Theme*/68 Sitar*/69 Banjo*/6A Shamisen*/6B Koto*|08 Taisho Koto*/6C Kalimba*/6D Bagpipe*/6E Fiddle*/6F Shanai*/70 Tinkle Bell*/71 Agogo*/72 Steel Drums*/73 Woodblock*/74 Taiko*|08 Concert BD*/75 Melo.Tom 1*/76 Synth Drum*/77 ReverseCym.*
/78 Fret Noise*/79 BreathNoise*/7A Seashore*/7B Bird*/7C Telephone 1*/7D Helicopter*/7E Applause*/7F Gun Shot*`,
};
const rowsOf = (lsb) => LIST[lsb].replace(/\n/g, '').split('/').flatMap((row) => { const pc = hex(row.slice(0, 2)); return row.slice(3).split('|').flatMap((t, i) => (i ? [[pc, hex(t.slice(0, 2)), lsb, t.slice(3)]] : t ? [[pc, 0, lsb, t]] : [])); });
/** Every tone: [program from 0, CC 0, CC 32, name], by program. */
export const MIDI_TONES = Object.keys(LIST).map(Number).flatMap(rowsOf).sort((a, b) => a[0] - b[0] || a[2] - b[2] || a[1] - b[1]);
const TONES = upTo(128).map((pc) => MIDI_TONES.filter((t) => t[0] === pc && !t[2]).map(([, msb, , name]) => [msb, name]));
/** Drum sets that only CC 32 = 64 reaches: [program from 0, CC 0, CC 32, name]. */
export const MORE_KITS = [[0, 0, 64, 'STANDARD'], [8, 0, 64, 'ROOM'], [25, 0, 64, 'DANCE'], [40, 0, 64, 'BRUSH']];

// ---------------------------------------------------------------- drum sets with CC 32 = 0
const LOW = 'Bar Chime|Snare Roll|Finger Snap|High Q|Slap|Scratch Push|Scratch Pull|Sticks|Square Click|Metronome Click|Metronome Bell|Std Kick 2|Std Kick 1|Side Stick|Snare Drum 1|Hand Clap|Snare Drum 2|Low Tom 2|Closed Hi-hat 1|Low Tom 1|Pedal Hi-hat 1|Mid Tom 2|Open Hi-hat 1|Mid Tom 1|High Tom 2|Crash Cymbal 1|High Tom 1|Ride Cymbal 1|Chinese Cymbal|Ride Bell|Tambourine|Splash Cymbal|Cowbell|Crash Cymbal 2|Vibra-slap|Ride Cymbal 2';
const HIGH = 'High Bongo|Low Bongo|Mute High Conga|Open High Conga|Low Conga|High Timbale|Low Timbale|High Agogo|Low Agogo|Cabasa|Maracas|Short Hi Whistle|Long Low Whistle|Short Guiro|Long Guiro|Claves|High Wood Block|Low Wood Block|Mute Cuica|Open Cuica|Mute Triangle|Open Triangle|Shaker|Jingle Bell|Bell Tree|Castanets|Mute Surdo|Open Surdo';
const STANDARD = `${LOW}|${HIGH}`.split('|'), set = (changes) => { const l = STANDARD.slice(); for (const [n, t] of Object.entries(changes)) l[n - 24] = t; return l.map((t, i) => [24 + i, t]); };
const toms = (w) => ({ 41: `${w} Low Tom 2`, 43: `${w} Low Tom 1`, 45: `${w} Mid Tom 2`, 47: `${w} Mid Tom 1`, 48: `${w} Hi Tom 2`, 50: `${w} Hi Tom 1` }), brush = { 38: 'Brush Tap', 39: 'Brush Slap', 40: 'Brush Swirl' };
const timpani = Object.fromEntries(['F', 'F#', 'G', 'G#', 'A', 'A#', 'B', 'c', 'c#', 'd', 'd#', 'e', 'f'].map((n, i) => [41 + i, `Timpani ${n}`]));
const KITS = [
  [0, 'GS STANDARD', set({})], [8, 'GS ROOM', set(toms('Room'))], [16, 'POWER', set({ ...toms('Room'), 36: 'MONDO Kick', 38: 'Gated SD' })],
  [24, 'ELECTRONIC', set({ ...toms('Elec'), 36: 'Elec BD', 38: 'Elec SD', 40: 'Gated SD', 52: 'Reverse Cymbal' })],
  [25, 'TR-808', set({ ...toms('808'), 36: '808 Bass Drum 1', 37: '808 Rim Shot', 38: '808 Snare Drum', 42: '808 CHH', 44: '808 CHH', 46: '808 OHH', 49: '808 Cymbal', 56: '808 Cowbell', 62: '808 High Conga', 63: '808 Mid Conga', 64: '808 Low Conga', 70: '808 Maracas', 75: '808 Claves' })],
  [32, 'JAZZ', set({})], [40, 'GS BRUSH', set(brush)],
  [48, 'ORCHESTRA', [...set({ ...timpani, 27: 'Close Hi-hat', 28: 'Pedal Hi-hat', 29: 'Open Hi-hat', 30: 'Ride Cymbal', 35: 'Concert BD 2', 36: 'Concert BD 1', 38: 'Concert SD', 39: 'Castanets', 40: 'Concert SD', 57: 'Concert Cymbal 2', 59: 'Concert Cymbal 1' }), [88, 'Applause']]],
  [56, 'SOUND EFFECT', 'High Q|Slap|Scratch Push|Scratch Pull|Sticks|Square Click|Metronome Click|Metronome Bell|Guitar sliding finger|Guitar cutting noise (down)|Guitar cutting noise (up)|String slap of double bass|Fl. Key Click|Laughing|Screaming|Punch|Heart Beat|Footsteps 1|Footsteps 2|Applause|Door Creaking|Door|Scratch|Wind Chimes|Car-Engine|Car-Stop|Car-Pass|Car-Crash|Siren|Train|Jetplane|Helicopter|Starship|Gun Shot|Machine Gun|Lasergun|Explosion|Dog|Horse-Gallop|Birds|Rain|Thunder|Wind|Seashore|Stream|Bubble|Cat'.split('|').map((t, i) => [39 + i, t])],
];
const base = SC.UNITS.sc50, baseKit = (pc) => base.kits.find(([p]) => p === pc), own = KITS;
export const pools = { ...SC, TONES: [TONES], NOTES: [...SC.NOTES, ...own.map(([, , n]) => n)] };
/** The unit for roland-sc-common.js. The values a kit loads are not in the manuals: those of the Sound Canvas stand in. */
const lsbOff = (part) => `${part.slice(0, 50)}01${part.slice(52)}`; // byte 25: Rx. BANK SELECT LSB is off after a GS reset
export const UNIT = { ...base, part: lsbOff(base.part), drumPart: lsbOff(base.drumPart), tones: 0, ident: '', kits: KITS.map(([pc, name, n]) => [pc, name, n ? SC.NOTES.length + own.findIndex((k) => k[0] === pc) : baseKit(pc)[2], baseKit(pc)[3]]), system: `${base.system.slice(0, 16)}${'20'.repeat(16)}${base.system.slice(48)}` };

// ---------------------------------------------------------------- insertion effects
const gain = [49, ...upTo(31).map((i) => `${i > 15 ? '+' : ''}${i - 15} dB`)], wide = (list, n, last) => [...list, ...Array(Math.max(0, n + 1 - list.length)).fill(last)];
/** What a letter below stands for. */
const KIND = {
  v: 127, g: gain, l: PRO[0], h: PRO[2], f: PRO[3], q: PRO[4], p: PRO[6], s: PRO[7], o: [0, 'a', 'i', 'u', 'e', 'o'], m: PRO[10], r: PRO[54], b: PRO[13], x: PRO[16], c: PRO[17], d: wide(PRO[18], 128, '100 ms'), k: PRO[19], n: PRO[20],
  w: [0, 'Triangle', 'Square', 'Sine', 'Saw up', 'Saw down'], u: PRO[15], z: PRO[28], N: PRO[29], I: PRO[30], H: PRO[31], L: PRO[32], y: [0, 'Room 1', 'Room 2', 'Stage 1', 'Stage 2', 'Hall 1', 'Hall 2'], G: PRO[36], P: PRO[38], D: [0, 'Off', 'Overdrive', 'Distortion'], C: [0, 'Chorus', 'Flanger'],
  T: [0, 'Tremolo', 'Auto pan'], t: 32, e: PRO[26], M: 4, X: [0, 'Thru', 'LPF', 'HPF'], R: [0, 'LP', 'EP', 'SP', 'Random'], S: [0, 'Mono', 'Stereo'],
};
const KINDS = Object.keys(KIND);
export const EFX_TEXTS = KINDS.map((k) => KIND[k]);
const EQ = '17g Low gain=40;18g High gain=40', PAN = '19p Pan=40', lev = (v = '7F', c = '') => `20v${c} Level=${v}`, EQL = (v, c) => `${EQ};${lev(v, c)}`;
const od = (w, v, drive) => `1v ${w} drive=${drive};2p#1 ${w} pan=40;3m ${w} amp=03;4s ${w} amp switch=01`, eh = '1v#1 EH sens=70;2v EH mix=40';
const cho = (n, b) => `${n}d Cho pre-delay=0A;${n + 1}r Cho rate=08;${n + 2}v Cho depth=48;${b} Cho balance=40`, fl = (n, bal, c = '', f = '') => `${n}d FL pre-delay=0B;${n + 1}r FL rate=0B;${n + 2}v FL depth=18;${n + 3}k${f} FL feedback=68;${n + 4}v${c} FL balance=${bal}`;
const dly = '6z Dly time=6F;7k Dly feedback=48;8H Dly HF damp=58;10v#2 Dly balance=10', sides = (a, b) => `16p ${a} pan=00;17v ${a} level=7F;18p ${b} pan=7F;19v ${b} level=7F;${lev()}`;
const FX = [
  ['0001', 'Thru', ''],
  ['0100', 'Equalizer', '1l Low frequency=01;2g Low gain=45;3h High frequency=01;4g High gain=40;5f Mid 1 frequency=4C;6q Mid 1 Q=00;7g Mid 1 gain=48;8f Mid 2 frequency=38;9q Mid 2 Q=00;10g Mid 2 gain=39;20v#1 Level=70'],
  ['0101', 'Spectrum', `1g 200 Hz=3C;2g 500 Hz=41;3g 1000 Hz=43;4g 1250 Hz=46;5g 2000 Hz=42;6g 3150 Hz=3F;7g 4000 Hz=3C;8g 5000 Hz=3B;9q Width=02;19p#1 Pan=40;${lev('7F', '#2')}`],
  ['0102', 'Enhancer', `1v#1 Sens=70;2v#2 Mix=40;${EQL()}`], ['0103', 'Humanizer', `1v Drive=30;2D Drive switch=01;3o#1 Vowel=00;4v Acceleration=7F;${EQ};${PAN};${lev('7F', '#2')}`],
  ['0110', 'Overdrive', `1v#1 Drive=30;2m Amp type=01;3s Amp switch=01;${EQ};19p#2 Pan=40;${lev()}`], ['0111', 'Distortion', `1v#1 Drive=30;2m Amp type=03;3s Amp switch=01;${EQ};19p#2 Pan=40;${lev()}`],
  ['0120', 'Phaser', `1v#1 Manual=28;2r#2 Rate=10;3v Depth=48;4v Resonance=50;5v Mix=60;${EQ};19p#2 Pan=40;${lev('70')}`],
  ['0121', 'Auto Wah', `1b Filter=01;2v Sens=00;3v#1 Manual=44;4v Peak=3E;5r#2 Rate=28;6v Depth=48;7v Polarity=00;${EQ};${PAN};${lev('60')}`],
  ['0122', 'Rotary', `1r Low slow=06;2r Low fast=71;3v Low acceleration=18;4v Low level=7F;5r High slow=11;6r High fast=78;7v High acceleration=58;8v High level=40;9v Separation=60;10v Color=00;11u#1 Speed=00;${EQL('7F', '#2')}`],
  ['0123', 'Stereo Flanger', `1x Pre-filter=00;2c Cutoff=00;3d Pre-delay=0B;4r#1 Rate=0B;5v Depth=18;6k#2 Feedback=68;7n Phase=5A;16v Balance=40;${EQL('68', '#2')}`],
  ['0124', 'Step Flanger', `1d Pre-delay=0B;2r Rate=0B;3v Depth=10;4k#1 Feedback=60;5n Phase=5A;6r#2 Step rate=50;16v Balance=40;${EQL('70', '#2')}`],
  ['0125', 'Tremolo', `1w Wave=02;2r#1 Rate=3C;3v#2 Depth=30;${EQL()}`], ['0126', 'Auto Pan', `1w Wave=02;2r#1 Rate=3C;3v#2 Depth=30;${EQL()}`],
  ['0130', 'Compressor', `1v Attack=48;2v Sustain=58;3v Post gain=02;${EQ};19p#1 Pan=40;${lev('60', '#2')}`], ['0131', 'Limiter', `1v Threshold=5A;2v Ratio=03;3v Release=50;4v Post gain=01;${EQ};19p#1 Pan=40;${lev('7F', '#2')}`],
  ['0140', 'Hexa Chorus', `1d Pre-delay=0A;2r#1 Rate=08;3v Depth=48;4t Pre-delay deviation=02;5e Depth deviation=38;6t Pan deviation=18;16v#2 Balance=40;${EQL('68')}`],
  ['0141', 'Tremolo Chorus', `1d Pre-delay=0A;2r Rate=08;3v Depth=28;4n Tremolo phase=28;5r#1 Tremolo rate=3C;6v Tremolo separation=60;16v#2 Balance=7F;${EQL()}`],
  ['0142', 'Stereo Chorus', `1x Pre-filter=00;2c Cutoff=00;3d Pre-delay=0A;4r#1 Rate=08;5v Depth=48;7n Phase=5A;16v#2 Balance=40;${EQL('68')}`],
  ['0143', 'Space D', `1d Pre-delay=0A;2r#1 Rate=10;3v Depth=48;4n Phase=5A;16v#2 Balance=40;${EQL('60')}`],
  ['0144', '2Band Chorus', `1v Crossover frequency=30;2d Low pre-delay=10;3r Low rate=04;4v Low depth=20;5n Low phase=5A;6d High pre-delay=10;7r High rate=18;8v High depth=40;9n High phase=5A;10v#1 Chorus balance=40;16v#2 Balance=40;${EQL()}`],
  ['0145', 'Space Chorus', `1v Mode=03;16v Balance=40;${EQL()}`],
  ['0146', 'Wave Chorus', `1x Pre-filter=00;2c Cutoff=00;3d Pre-delay=0A;4r Triangle rate=08;5v Triangle depth=20;6r Sine rate=08;7v Sine depth=50;8r Exp. rate=0C;9v Exp. depth=30;10v Feedback=40;16v Balance=40;${EQL()}`],
  ['0150', 'Stereo Delay', `1z Delay left=70;2z Delay right=70;3k#1 Feedback=48;4N Feedback mode=01;5I Phase left=00;6I Phase right=00;8H HF damp=58;16v#2 Balance=10;${EQL()}`],
  ['0151', 'Modulation Delay', `1z Delay left=5A;2z Delay right=6C;3k Feedback=54;4N Feedback mode=01;5r#1 Rate=0C;6v Depth=15;7n Phase=5A;8H HF damp=58;16v#2 Balance=10;${EQL()}`],
  ['0152', 'Triple Tap Delay', `1L Delay center=1E;2L Delay left=00;3L Delay right=0F;4k#1 Feedback=48;5v Center level=20;6v Left level=20;7v Right level=20;8H HF damp=58;16v#2 Balance=30;${EQL()}`],
  ['0153', 'Quadruple Tap Delay', `1L Delay 1=2D;2L Delay 2=1E;3L Delay 3=0F;4L Delay 4=00;5v Level 1=20;6v Level 2=20;7v Level 3=20;8v Level 4=20;9k#1 Feedback=48;10H HF damp=58;16v#2 Balance=30;${EQL()}`],
  ['0154', 'Time Controllable Delay', `1L#1 Delay=12;2v Acceleration=60;3k#2 Feedback=48;4H HF damp=58;5p Effect pan=40;16v Balance=10;${EQL()}`],
  ['0155', 'Reverb', `1y Type=04;2d Pre-delay=30;3v#1 Time=70;4H HF damp=68;16v#2 Balance=30;${EQL()}`], ['0156', 'Gate Reverb', `1G Type=00;2d Pre-delay=10;3v Gate time=28;16v#1 Balance=40;${EQL('60', '#2')}`],
  ['0160', 'Feedback Pitch Shifter', `1P#1 Coarse=47;2v Fine=40;3k#2 Feedback=4C;4d Pre-delay=5C;5M Mode=02;6p Effect pan=40;16v Balance=40;${EQL()}`],
  ['0161', '2 Voice Pitch Shifter', `1P#1 Coarse 1=47;2v Fine 1=3E;3d Pre-delay 1=00;4p Effect pan 1=7F;5P#2 Coarse 2=3B;6v Fine 2=42;7d Pre-delay 2=00;8p Effect pan 2=00;9M Mode=02;10v Level balance=40;16v Balance=20;${EQL('60')}`],
  ['0172', 'Lo-Fi 1', `1v Pre-filter=01;2v Lo-fi type=03;3v Post-filter=02;16v#1 Balance=7F;${EQ};19p#2 Pan=40;${lev()}`],
  ['0173', 'Lo-Fi 2', `1v Lo-fi type=03;2X Filter=01;3c Cutoff=24;4v#1 Radio detune=00;5v Radio noise level=40;6v White / pink=01;7v White / pink filter=28;8v White / pink level=0D;9R Disc noise type=03;10v Disc noise filter=30;11v Disc noise level=20;12v Hum type=00;13v Hum filter=20;14v Hum level=08;15S Mono / stereo=00;16v#2 Balance=7F;17g Low gain=43;18g High gain=34;${PAN};${lev()}`],
  ['0200', 'OD > Chorus', `${od('OD', 0, '20')};${cho(6, '10v#2')};${EQL()}`], ['0201', 'OD > Flanger', `${od('OD', 0, '20')};${fl(6, '20', '#2')};${EQL()}`], ['0202', 'OD > Delay', `${od('OD', 0, '20')};${dly};${EQL()}`],
  ['0203', 'DS > Chorus', `${od('DS', 0, '30')};${cho(6, '10v#2')};${EQL()}`], ['0204', 'DS > Flanger', `${od('DS', 0, '30')};${fl(6, '20', '#2')};${EQL()}`], ['0205', 'DS > Delay', `${od('DS', 0, '30')};${dly};${EQL()}`],
  ['0206', 'EH > Chorus', `${eh};${cho(6, '10v#2')};${EQL('50')}`], ['0207', 'EH > Flanger', `${eh};${fl(6, '40', '#2')};${EQL('60')}`], ['0208', 'EH > Delay', `${eh};${dly};${EQL('60')}`],
  ['0209', 'Chorus > Delay', `${cho(1, '5v#1')};${dly};${EQL()}`], ['020A', 'Flanger > Delay', `${fl(1, '40', '', '#1')};${dly};${EQL()}`], ['020B', 'Chorus > Flanger', `${cho(1, '5v#1')};${fl(6, '40', '#2')};${EQL('68')}`],
  ['020C', 'Band Pass Delay', `1v PH manual=28;2r PH rate=20;3v PH depth=50;4v PH resonance=30;5v PH mix=7F;6v Dly time=00;7v Dly deviation=2B;8v Dly level=7F;9v#1 Dly feedback=50;10v Dly pan type=03;11v Dly frequency 1=08;12v Dly frequency 2=10;13v Dly frequency 3=18;14v Dly frequency 4=20;15v Dly frequency 5=28;16v Dly Q 1-2=50;17v Dly Q 3-5=60;18v#2 Dly balance=7F;${lev()}`],
  ['0300', 'Rotary Multi', `1v#1 OD drive=0D;2D OD switch=01;3g EQ low gain=46;4f EQ mid frequency=28;5q EQ mid Q=00;6g EQ mid gain=44;7g EQ high gain=40;8r RT low slow=06;9r RT low fast=71;10v RT low acceleration=18;11v RT low level=7F;12r RT high slow=11;13r RT high fast=78;14v RT high acceleration=58;15v RT high level=40;16v RT separation=60;17u#2 RT speed=00;${lev()}`],
  ['0403', 'Clean Guitar Multi 1', `1v Cmp attack=70;2v Cmp sustain=60;3v Cmp level=7F;4s Cmp switch=01;5g EQ low gain=3E;6f EQ mid frequency=40;7q EQ mid Q=02;8g EQ mid gain=46;9g EQ high gain=46;10C CF type=00;11r CF rate=08;12v CF depth=48;13v CF feedback=40;14v#1 CF level=40;15v Dly time=20;16v Dly feedback=18;17H Dly HF damp=58;18v#2 Dly level=20;${lev()}`],
  ['0404', 'Clean Guitar Multi 2', `1b AW filter=01;2v#1 AW manual=37;3v AW peak=28;4r AW rate=28;5v AW depth=50;6s AW switch=01;7g EQ low gain=40;8f EQ mid frequency=18;9q EQ mid Q=00;10g EQ mid gain=43;11g EQ high gain=40;12C CF type=00;13r CF rate=08;14v CF depth=28;15v CF feedback=66;16v CF level=30;17v Dly time=1B;18v Dly feedback=06;19v#2 Dly level=20;${lev()}`],
  ['0406', 'Rhodes Multi', `1v EH sens=40;2v EH mix=40;3v PH manual=24;4r PH rate=10;5v PH depth=20;6v PH resonance=10;7v PH mix=30;8C CF type=00;9v CF LPF=7F;10d CF pre-delay=0A;11r CF rate=08;12v CF depth=40;13v CF feedback=68;14v#1 CF level=40;15T TP type=01;16w TP wave=02;17r TP rate=3C;18v#2 TP depth=30;19s TP switch=01;${lev()}`],
  ['0500', 'Keyboard Multi', `1v#1 RM frequency=28;2v#2 RM balance=10;3g EQ low gain=43;4f EQ mid frequency=43;5q EQ mid Q=00;6g EQ mid gain=43;7g EQ high gain=3E;8P PS coarse=47;9v PS fine=40;10M PS mode=00;11v PS balance=18;12v PH manual=24;13r PH rate=08;14v PH depth=5A;15v PH resonance=50;16v PH mix=4B;17v Dly time=20;18v Dly feedback=30;19v Dly level=18;${lev('60')}`],
  ['1100', 'Chorus / Delay', `${cho(1, '5v#1')};${dly};${sides('Cho', 'Dly')}`], ['1101', 'Flanger / Delay', `${fl(1, '40', '#1')};${dly};${sides('FL', 'Dly')}`], ['1102', 'Chorus / Flanger', `${cho(1, '5v#1')};${fl(6, '40', '#2')};${sides('Cho', 'FL')}`],
];
/** For roland-sc88pro-efx.js: params [number, name, index into EFX_TEXTS, controller], start: the 20 starting values. */
export const EFFECTS = FX.map(([type, name, text]) => {
  const start = Array(20).fill(0), params = (text ? text.split(';') : []).map((t) => {
    const m = /^(\d+)([A-Za-z])(?:#([12]))? (.*)=([0-9A-F]{2})$/.exec(t); if (!m) throw new Error(`${name}: ${t}`); start[m[1] - 1] = hex(m[5]); return [Number(m[1]), m[4], KINDS.indexOf(m[2]), Number(m[3] ?? 0)];
  });
  return { type: [hex(type.slice(0, 2)), hex(type.slice(2))], name, start, params };
});
