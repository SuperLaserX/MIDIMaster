// Roland E-96 and E-86: tones and styles as their manuals print them (docs/devices/roland-e96.md).
/** Tones by program number, 8 in a line: "name|bank:name|...". */
export const TONES = [
  "Piano 1|8:Piano 1w|16:Piano 1d/Piano 2|8:Piano 2w/Piano 3|8:Piano 3w/Honky-tonk|8:Honky-tonk w/E.Piano 1|8:Detuned EP 1|16:E.Piano 1v|24:60's E.Piano/E.Piano 2|8:Detuned EP 2|16:E.Piano 2v/Harpsichord|8:Coupled Hps.|16:Harpsi.w|24:Harpsi.o/Clav.",
  "Celesta/Glockenspiel/Music Box/Vibraphone|8:Vib.w/Marimba|8:Marimba w/Xylophone/Tubular-bell|8:Church Bell|9:Carillon/Santur",
  "Organ 1|1:Organ 101|8:Detuned Or.1|9:Organ 109|16:60's Organ 1|17:60's Organ 2|18:60's Organ 3|32:Organ 4|33:Even Bars/Organ 2|1:Organ 201|8:Detuned Or.2|32:Organ 5/Organ 3/Church Org.1|8:Church Org.2|16:Church Org.3/Reed Organ/Accordion Fr|8:Accordion It/Harmonica|1:Harmonica 2/Bandoneon",
  "Nylon-str.Gt|8:Ukulele|16:Nylon Gt.o|24:Velo Harmnix|32:Nylon Gt.2/Steel-str.Gt|8:12-str.Gt|9:Nylon + Steel|16:Mandolin|32:Steel-strGt2/Jazz Gt.|8:Hawaiian Gt./Clean Gt.|8:Chorus Gt./Muted Gt.|8:Funk Gt.|16:Funk Gt.2/Overdrive Gt/DistortionGt|8:Feedback Gt./Gt.Harmonics|8:Gt. Feedback|16:AcGt.Harmnx",
  "Acoustic Bs./Fingered Bs./Picked Bs./Fretless Bs./Slap Bass 1/Slap Bass 2/Synth Bass 1|1:SynthBass101|8:Synth Bass 3/Synth Bass 2|1:Synth Bass 201|8:Synth Bass 4|16:Rubber Bass",
  "Violin|8:Slow Violin/Viola/Cello/Contrabass/Tremolo Str/PizzicatoStr/Harp/Timpani",
  "Strings|8:Orchestra/Slow Strings/Syn.Strings1|8:Syn.Strings3/Syn.Strings2/Choir Aahs|32:Choir Aahs 2/Voice Oohs/SynVox/OrchestraHit",
  "Trumpet|1:Trumpet 2/Trombone|1:Trombone 2/Tuba/MutedTrumpet/French Horn|1:French Horn 2/Brass 1|8:Brass 2/Synth Brass1|8:Synth Brass3|16:AnalogBrass1/Synth Brass2|8:Synth Brass4|16:AnalogBrass2",
  "Soprano Sax/Alto Sax|8:Sax 1/Tenor Sax|8:Sax 2/Baritone Sax/Oboe/English Horn/Bassoon/Clarinet",
  "Piccolo/Flute/Recorder/Pan Flute/Bottle Blow/Shakuhachi/Whistle/Ocarina",
  "Square Wave|1:Square|8:Sine Wave/Saw Wave|1:Saw|8:Doctor Solo/Syn.Calliope/Chiffer Lead/Charang/Solo Vox/5th Saw Wave/Bass & Lead",
  "Fantasia/Warm Pad/Polysynth/Space Voice/Bowed Glass/Metal Pad/Halo Pad/Sweep Pad",
  "Ice Rain/Soundtrack/Crystal|1:Syn Mallet/Atmosphere/Brightness/Goblin/Echo Drops|1:Echo Bell|2:Echo Pan/Star Theme",
  "Sitar|1:Sitar 2/Banjo/Shamisen/Koto|8:Taisho Koto/Kalimba/Bag Pipe/Fiddle/Shanai",
  "Tinkle Bell/Agogo/Steel Drums/Woodblock|8:Castanets/Taiko|8:Concert BD/Melo. Tom 1|8:Melo. Tom 2/Synth Drum|8:808 Tom|9:Elec Perc/Reverse Cym.",
  "Gt.FretNoise|1:Gt.Cut Noise|2:String Slap/Breath Noise|1:Fl.Key Click/Seashore|1:Rain|2:Thunder|3:Wind|4:Stream|5:Bubble/Bird|1:Dog|2:Horse-Gallop|3:Bird 2/Telephone 1|1:Telephone 2|2:DoorCreaking|3:Door|4:Scratch|5:Windchime/Helicopter|1:Car-Engine|2:Car-Stop|3:Car-Pass|4:Car-Crash|5:Siren|6:Train|7:Jetplane|8:Starship|9:Burst Noise/Applause|1:Laughing|2:Screaming|3:Punch|4:Heart Beat|5:Footsteps/Gun Shot|1:Machine Gun|2:Lasergun|3:Explosion",
].flatMap((l) => l.split('/')).map((l) => l.split('|').map((x) => { const m = /^(\d+):(.*)$/.exec(x); return m ? [Number(m[1]), m[2]] : [0, x]; }));

// name, CC 0, CC 32
const styles = (s) => s.split('|').map((x) => { const [name, msb, lsb] = x.split(','); return [name, Number(msb), Number(lsb)]; });
const places = (list, prefix = '') => list.map(([name, ...cc], i) => [`${prefix}${(i >> 3) + 1}${(i & 7) + 1} ${name}`, ...cc]);
const COMMON = 'Metal,1,18|BalRock,1,20|Rap,33,3|House,2,19|Techno,2,20|Dance,2,21|ElJazz,28,4|Contemp,28,7|8Beat1,6,16|8Beat2,6,9|8Beat3Rb,6,18|8Beat4Sw,6,19|16Beat1,7,21|16Beat2,7,22|16Beat3,7,23|16Beat4S,7,24|Boogie,9,3|Rock\'N1,10,12|Rock\'N2,10,13|Twist,10,14|SlRock1,5,11|SlRock2,5,8|Ballad1,4,12|Ballad2,4,8|'
  + 'SlSwing,13,7|MedSwing,13,8|CoolJazz,12,7|BigBand,12,6|Blues,44,3|R&B,44,5|Shuffle,15,3|Dixie,11,3|Bossa,22,7|LatinRk,22,11|ChaCha,24,5|Merengue,59,0|PopRock,39,6|Rhumba,23,4|Beguine,39,7|EurTango,26,4|SambaRio,27,6|MdnSamba,27,8|Salsa,25,3|Mambo1,38,3|Mambo2,38,4|Calypso,35,2|Reggae,8,6|Fusion,28,3|SlWaltz,18,7|JazzWltz,17,11|Waltz,17,12|';
const E96_EU = styles(`${COMMON}March,20,5|Foxtrot,34,3|Polka,19,6|Gospel,44,6|Country,16,5|DMarsch,20,8|Schlagr,39,10|Sevilla,60,0|SpRhumba,60,1|Musette,17,14|FrWaltz,17,15|SCountry,16,6|S Boogie,10,15`);
const E96_US = styles(`${COMMON.replace('Rap,33,3', 'PopRap,33,4')}Foxtrot,34,3|Polka,19,6|DMarsch,20,8|March,20,5|Musette,17,14|Gospel,44,6|CBallad,4,13|C'Westrn,4,14|C'Swing,12,9|C'Boogie,9,4|Country,16,5|Cajun,10,16|B'Grass,16,7`);
const E86 = styles('Rock1,1,9|Rock2,1,10|Rap,33,2|House,2,13|Techno,2,14|Dance,2,15|Funk1,3,6|Funk2,3,7|8Beat1,6,9|8Beat2,6,10|8Beat3,6,11|8Beat4,6,12|16Beat1,7,10|16Beat2,7,11|16Beat3,7,12|16Beat4,7,13|Boogie,9,3|Rock\'N1,10,12|Rock\'N2,10,13|Twist,10,14|Sl Rock1,5,7|Sl Rock2,5,8|Ballad1,4,8|Ballad2,4,9|'
  + 'SlSwing1,13,5|SlSwing2,13,6|Blues,44,3|Swing,12,5|Big Band,14,3|Shuffle,15,3|Dixie,11,3|Charlest,11,4|Bossa1,22,7|Bossa2,22,8|Latin,22,9|ChaCha,24,3|Rhumba,23,3|PopRock,39,6|Beguine,39,7|Tango,26,4|Samba1,27,6|Samba2,27,7|Salsa,25,2|Mambo1,38,3|Mambo2,38,4|Calypso,35,2|Reggae,8,4|Fusion,28,2|Sl Waltz,18,5|Sw Waltz,17,11|Waltz,17,12|March,20,5|Foxtrot,34,3|Polka,19,6|Baroque,21,2|Country,16,5');
/** Styles of the E-96 (both versions in one list) and of the E-86: [name, CC 0, CC 32]. */
export const E96_STYLES = [...places(E96_EU, 'A'), ...places(E96_US, 'A').filter(([n], i) => n !== places(E96_EU, 'A')[i][0]).map(([n, ...cc]) => [`${n} (USA)`, ...cc])];
export const E86_STYLES = [...places(E86), ...Array.from({ length: 8 }, (_, i) => [`U${i + 1} User style`, 0x78, i])];
/** The RA-95 has the tones of the E-86 without one, and its styles. */
export const RA95_TONES = TONES.map((p) => p.filter(([, name]) => name !== 'Velo Harmnix'));
