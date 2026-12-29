// Roland PMA-5: the tones and drum sets of its manual (p. 102-105). docs/devices/roland-pma5.md

/** By program number: bank (CC 0) and name. */
const TONE_TEXT = `0 Piano 1|8 Piano 1w|16 Piano 1d
0 Piano 2|8 Piano 2w
0 Piano 3|8 Piano 3w
0 Honky-tonk|8 Honky-tonk w
0 E.Piano 1|8 Detuned EP 1|16 E.Piano 1v|24 60's E.Piano|64 FM+SA EP|65 60's EP 2|66 Hard Rhodes
0 E.Piano 2|8 Detuned EP 2|16 E.Piano 2v|64 St.FM EP|65 Bright FM EP
0 Harpsichord|8 Coupled Hps.|16 Harpsi.w|24 Harpsi.o
0 Clav.|64 Funk Clav.
0 Celesta
0 Glockenspiel
0 Music Box
0 Vibraphone|8 Vib.w
0 Marimba|8 Marimba w
0 Xylophone
0 Tubular-bell|8 Church Bell|9 Carillon
0 Santur
0 Organ 1|8 Detuned Or.1|16 60's Organ 1|32 Organ 4|64 SC88 Organ 1|65 Detuned SC88|66 Mixed Organ|67 SC88 Organ 4|68 Even Bar
0 Organ 2|8 Detuned Or.2|32 Organ 5
0 Organ 3|64 VS Organ
0 Church Org.1|8 Church Org.2|16 Church Org.3
0 Reed Organ
0 Accordion Fr|8 Accordion It
0 Harmonica
0 Bandoneon
0 Nylon-str.Gt|8 Ukulele|16 Nylon Gt.o|32 Nylon Gt.2|64 Nyln-str.Gt3
0 Steel-str.Gt|8 12-str.Gt|16 Mandolin|64 Steel-strGt2|65 12-str.Gt2|66 Nylon+Steel
0 Jazz Gt.|8 Hawaiian Gt.
0 Clean Gt.|8 Chorus Gt.|64 Clean Gt.2
0 Muted Gt.|8 Funk Gt.|16 Funk Gt.2|64 Muted Gt.2|65 Muted Gt.3|66 Pop Gt.|67 Funk Gt.3|68 Funk Gt.4
0 Overdrive Gt|64 Ovrdrv. Gt.2|65 Fdbk.Odrv.Gt
0 DistortionGt|8 Feedback Gt.|64 Heavy Gt.|65 Fdbk. Hvy.Gt|66 Muted Dis.Gt|67 Rock Rhythm
0 Gt.Harmonics|8 Gt. Feedback
0 Acoustic Bs.|64 Acoustic Bs2|65 Elctrc.Ac.Bs
0 Fingered Bs.|64 Fingered Bs2|65 Funk Bass|66 Reggae Bass
0 Picked Bs.|64 Picked Bs.2|65 Mute PickBs1|66 Mute PickBs2
0 Fretless Bs.
0 Slap Bass 1|64 Slap Bass 3|65 Reso Slap|66 Slap Bass 4
0 Slap Bass 2
0 Synth Bass 1|1 SynthBass101|8 Synth Bass 3|64 TB303 Bs 1|65 TB303 Bs 2|66 TB303 Bs 3|67 P5 Bass
0 Synth Bass 2|8 Synth Bass 4|16 Rubber Bass|64 SH101 Bs 1|65 SH101 Bs 2|66 SH101 Bs 3|67 Modular Bass
0 Violin|8 Slow Violin
0 Viola
0 Cello
0 Contrabass
0 Tremolo Str
0 PizzicatoStr
0 Harp
0 Timpani
0 Strings|8 Orchestra
0 Slow Strings
0 Syn.Strings1|8 Syn.Strings3|64 Syn.Strings4|65 OB Strings
0 Syn.Strings2
0 Choir Aahs|32 Choir Aahs 2
0 Voice Oohs
0 SynVox
0 OrchestraHit
0 Trumpet
0 Trombone|1 Trombone 2
0 Tuba
0 MutedTrumpet
0 French Horn|1 Fr.Horn 2
0 Brass 1|8 Brass 2
0 Synth Brass1|8 Synth Brass3|16 AnalogBrass1|64 Synth Brass5|65 Poly Brass|66 Quack Brass|67 Octave Brass
0 Synth Brass2|8 Synth Brass4|16 AnalogBrass2|64 Soft Brass|65 Velo Brass 1|66 Velo Brass 2
0 Soprano Sax
0 Alto Sax
0 Tenor Sax
0 Baritone Sax
0 Oboe
0 English Horn
0 Bassoon
0 Clarinet
0 Piccolo
0 Flute
0 Recorder
0 Pan Flute
0 Bottle Blow
0 Shakuhachi
0 Whistle
0 Ocarina
0 Square Wave|1 Square|8 Sine Wave
0 Saw Wave|1 Saw|8 Doctor Solo|64 Big Lead|65 Waspy Synth
0 Syn.Calliope
0 Chiffer Lead
0 Charang|64 Dist. Lead 1|65 Dist. Lead 2|66 Funk Lead
0 Solo Vox
0 5th Saw Wave|64 Big Fives
0 Bass & Lead|64 Big & Raw|65 Fat & Perky
0 Fantasia
0 Warm Pad|64 Thick Pad|65 Horn Pad
0 Polysynth|64 80's PolySyn
0 Space Voice
0 Bowed Glass
0 Metal Pad|64 Panner Pad
0 Halo Pad
0 Sweep Pad|64 Polar Pad|65 Converge
0 Ice Rain
0 Soundtrack|64 Ancestral|65 Prologue
0 Crystal|1 Syn Mallet
0 Atmosphere
0 Brightness
0 Goblin
0 Echo Drops|1 Echo Bell|2 Echo Pan|64 Echo Pan 2|65 Big Panner|66 Reso Panner
0 Star Theme
0 Sitar|1 Sitar 2
0 Banjo
0 Shamisen
0 Koto|8 Taisho Koto
0 Kalimba
0 Bagpipe
0 Fiddle
0 Shanai
0 Tinkle Bell
0 Agogo
0 Steel Drums
0 Woodblock|8 Castanets
0 Taiko|8 Concert BD
0 Melo. Tom 1|8 Melo. Tom 2
0 Synth Drum|8 808 Tom|9 Elec Perc.
0 Reverse Cym.
0 Gt.FretNoise|1 Gt.Cut Noise|2 String Slap|64 Wah Brush Gt|65 Gt. Slide|66 Gt. Scratch|67 Bass Slide
0 Breath Noise|1 Fl.Key Click
0 Seashore|1 Rain|2 Thunder|3 Wind|4 Stream|5 Bubble
0 Bird|1 Dog|2 Horse-Gallop|3 Bird 2
0 Telephone 1|1 Telephone 2|2 DoorCreaking|3 Door|4 Scratch|5 Wind Chimes
0 Helicopter|1 Car-Engine|2 Car-Stop|3 Car-Pass|4 Car-Crash|5 Siren|6 Train|7 Jetplane|8 Starship|9 Burst Noise|64 Random
0 Applause|1 Laughing|2 Screaming|3 Punch|4 Heart Beat|5 Footsteps
0 Gun Shot|1 Machine Gun|2 Lasergun|3 Explosion`;
export const TONES = TONE_TEXT.split('\n').map((row) => row.split('|').map((t) => { const at = t.indexOf(' '); return [Number(t.slice(0, at)), t.slice(at + 1)]; }));

const from = (note, text) => new Map(text.split('|').map((label, i) => [note + i, label]));
const STANDARD = from(27, 'High Q|Slap|Scratch Push|Scratch Pull|Sticks|Square Click|Metronome Click|Metronome Bell|Kick 2|Kick 1|Side Stick|Snare Drum1|Hand Clap|Snare Drum2|Low Tom2|Closed Hi-Hat|Low Tom1|Pedal Hi-Hat|Mid Tom2|Open Hi-Hat|Mid Tom1|High Tom2|Crash Cymbal1|High Tom1|Ride Cymbal1|Chinese Cymbal|Ride Bell|Tambourine|Splash Cymbal|Cowbell|Crash Cymbal2|Vibra-slap|Ride Cymbal2|High Bongo|Low Bongo|Mute High Conga|Open High Conga|Low Conga|High Timbale|Low Timbale|High Agogo|Low Agogo|Cabasa|Maracas|Short Hi Whistle|Long Low Whistle|Short Guiro|Long Guiro|Claves|High Wood Block|Low Wood Block|Mute Cuica|Open Cuica|Mute Triangle|Open Triangle|Shaker|Jingle Bell|Bell Tree|Castanets|Mute Surdo|Open Surdo');
const SFX = from(39, 'High Q|Slap|Scratch Push|Scratch Pull|Sticks|Square Click|Metronome Click|Metronome Bell|Guitar Fret Noise|Guitar cutting noise/up|Guitar cutting noise/down|String slap of double bass|Fl.Key Click|Laughing|Scream|Punch|Heart Beat|Footsteps1|Footsteps2|Applause|Door Creaking|Door|Scratch|Wind Chimes|Car-Engine|Car-Stop|Car-Pass|Car-Crash|Siren|Train|Jetplane|Helicopter|Starship|Gun Shot|Machine Gun|Lasergun|Explosion|Dog|Horse-Gallop|Birds|Rain|Thunder|Wind|Seashore|Stream|Bubble');
const STANDARD2 = from(18, 'Bass Slide|Guitar Scratch|Guitar Slide|Guitar cutting noise/down|Guitar cutting noise/up|Wah Guitar cutting down1|Wah Guitar cutting up1|Wah Guitar cutting down2|Wah Guitar cutting up2|High Q|Slap|Scratch Push|Scratch Pull|Sticks|Square Click|Metronome Click|Metronome Bell|Dry Kick|Acoustic Kick|Ambient Side Stick|Real Snare|Hand Clap|Rim Shot|Real Low Tom2|Real Closed Hi-Hat|Real Low Tom1|Real Pedal Hi-Hat|Real Mid Tom2|Real Open Hi-Hat|Real Mid Tom1|Real High Tom2|Crash Cymbal1|Real High Tom1|Ride Cymbal1|Chinese Cymbal|Ride Bell 2|Tambourine|Splash Cymbal|Cowbell|Crash Cymbal2|Vibra-slap|Ride Cymbal2|High Bongo|Low Bongo|Mute High Conga|Open High Conga|Low Conga|High Timbale|Low Timbale|High Agogo|Low Agogo|Cabasa|Maracas|Short Hi Whistle|Long Low Whistle|Short Guiro|Long Guiro|Claves|High Wood Block|Low Wood Block|Mute Cuica|Open Cuica|Mute Triangle|Open Triangle|Shaker|Jingle Bell|Bell Tree|Castanets|Mute Surdo|Open Surdo');
/** A set as the lists print it: the first set of its list with other sounds on some keys. */
const kit = (base, own = {}) => [...new Map([...base, ...Object.entries(own).map(([n, l]) => [Number(n), l])])];
const toms = (room) => Object.fromEntries(['Low Tom2', 'Low Tom1', 'Mid Tom2', 'Mid Tom1', 'Hi Tom2', 'Hi Tom1'].map((t, i) => [[41, 43, 45, 47, 48, 50][i], `${room} ${t}`]));
const TR808 = { 37: '808 Rim Shot', 38: '808 Snare', ...toms('808'), 42: '808 CHH', 44: '808 CHH', 46: '808 OHH', 49: '808 Cymbal', 56: '808 Cowbell', 62: '808 High Conga', 63: '808 Mid Conga', 64: '808 Low Conga', 70: '808 Maracas', 75: '808 Claves' };
const plain = { 41: 'Low Tom2', 42: 'Closed Hi-Hat', 43: 'Low Tom1', 44: 'Pedal Hi-Hat', 45: 'Mid Tom2', 46: 'Open Hi-Hat', 47: 'Mid Tom1', 48: 'High Tom2', 50: 'High Tom1' };
const timpani = Object.fromEntries(['F', 'F#', 'G', 'G#', 'A', 'A#', 'B', 'C', 'C#', 'D', 'D#', 'E', 'F'].map((n, i) => [41 + i, `Timpani ${n}`]));
/** Program number (from 0), name, sounds, and the set of the SC-55mkII whose values it starts from; null: not known. */
export const SETS = [
  [0, 'Standard', kit(STANDARD), 0], [8, 'Room', kit(STANDARD, toms('Room')), 8], [16, 'Power', kit(STANDARD, { 36: 'Mondo Kick', 38: 'Gated Snare', ...toms('Room') }), 16],
  [24, 'Electronic', kit(STANDARD, { 36: 'Elec Kick', 38: 'Elec Snare', 40: 'Gated Snare', ...toms('Elec'), 52: 'Reverse Cymbal' }), 24], [25, 'TR-808', kit(STANDARD, { 36: '808 Kick', ...TR808 }), 25],
  [32, 'Jazz', kit(STANDARD, { 35: 'Jazz Kick2', 36: 'Jazz Kick1' }), 32], [40, 'Brush', kit(STANDARD, { 35: 'Jazz Kick2', 36: 'Jazz Kick1', 38: 'Brush Tap', 39: 'Brush Slap', 40: 'Brush Swirl' }), 40],
  [48, 'Orchestra', kit(STANDARD, { 27: 'Closed Hi-hat', 28: 'Pedal Hi-hat', 29: 'Open Hi-hat', 30: 'Ride Cymbal1', 35: 'Concert BD2', 36: 'Concert BD1', 38: 'Concert SD', 39: 'Castanets', 40: 'Concert SD', ...timpani, 57: 'Concert Cymbal2', 59: 'Concert Cymbal1' }), 48],
  [56, 'SFX', kit(SFX), 56],
  [64, 'Standard2', kit(STANDARD2), null], [65, 'Standard3', kit(STANDARD2, { 35: 'Jazz Kick3', 38: 'L.A. Fat Snare', 40: 'Tight Snare' }), null],
  [72, 'Room2', kit(STANDARD2, { 35: 'Room Kick', 36: 'Solid Kick', 38: 'Hard Snare', 40: 'Whack Snare' }), null], [80, 'Power2', kit(STANDARD2, { 35: 'Boing Kick', 36: 'Gated Kick', 38: 'Power Snare', 40: '90\'s Snare', ...toms('Room') }), null],
  [88, 'TR-808/909', kit(STANDARD2, { 35: '909 Kick', 36: '808 Kick', ...TR808, 40: '909 Snare' }), null], [96, 'Jazz2', kit(STANDARD2, { 35: 'Loose Kick', 36: 'Jazz Kick3', 40: 'Tight Snare', ...plain }), null],
  [104, 'Brush2', kit(STANDARD2, { 35: 'Loose Kick', 36: 'Soft Kick', 37: 'Side Stick', 38: 'Brush Tap', 39: 'Brush Slap', 40: 'Brush Swirl', 41: 'Brush Low Tom2', 42: 'Closed Hi-Hat', 43: 'Brush Low Tom1', 44: 'Pedal Hi-Hat', 45: 'Brush Mid Tom2', 46: 'Open Hi-Hat', 47: 'Brush Mid Tom1', 48: 'Brush High Tom2', 50: 'Brush High Tom1' }), null],
];
