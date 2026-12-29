// Tone and drum names of the FP-30X, FP-90X and FP-60X, as their MIDI Implementations print them (docs/devices/roland-fp30x.md).
// A tone: [name, bank MSB, bank LSB, program - 1].
export const PIANO_30X = [
  ['Concert Piano',0,68,0],['Ballad Piano',16,67,0],['Mellow Piano',4,64,0],['Bright Piano',8,66,1],['Upright Piano',16,64,0],['Mellow Upright',1,65,0],
  ['Bright Upright',1,66,0],['Rock Piano',8,64,2],['Ragtime Piano',0,64,3],['Magical Piano',47,65,2],['Harpsichord',0,67,6],["Harpsi 8'+4'",8,67,6],
];
export const PIANO_90X = [
  ['Concert Piano',0,68,0],['Stage Grand',0,69,0],['Concert Ballad',8,68,0],['Concert Mellow',7,68,0],['Concert Bright',6,68,0],['Concert Brilliance',5,68,0],
  ['Stage Mellow',7,69,0],['Stage Bright',6,69,0],['Upright Piano',16,64,0],['Mellow Upright',1,65,0],['Bright Upright',1,66,0],['Rock Piano',8,64,2],
  ['Ragtime Piano',0,64,3],['Bright Forte',2,66,0],['SA Piano',8,71,2],['JD Piano',8,69,1],["70's E.Grand",8,72,2],['Magical Piano',47,65,2],
  ['Harpsichord',0,67,6],["Harpsi 8'+4'",8,67,6],
];
export const PIANO_60X = [
  ['Concert Piano',0,68,0],['Ballad Piano',16,67,0],['Mellow Piano',4,64,0],['Bright Piano',8,66,1],['Upright Piano',16,64,0],['Mellow Upright',1,65,0],
  ['Bright Upright',1,66,0],['Rock Piano',8,64,2],['Ragtime Piano',0,64,3],['Bright Forte',2,66,0],['SA Piano',8,71,2],['JD Piano',8,69,1],
  ["70's E.Grand",8,72,2],['Magical Piano',47,65,2],['Harpsichord',0,67,6],["Harpsi 8'+4'",8,67,6],
];
export const KEYS_30X = [
  ['1976SuitCase',8,71,4],['Wurly 200',25,64,4],['Phase EP Mix',8,68,4],["80's FM EP",0,68,5],['Clav.',121,0,7],['Vibraphone',121,0,11],
  ['Celesta',121,0,8],['B.Organ Slow',1,65,18],['Combo Jz.Org',0,70,18],['Ballad Organ',0,69,18],['Gospel Spin',0,71,16],['Full Stops',0,69,16],
  ['Mellow Bars',32,68,16],['Lower Organ',0,66,16],['Light Organ',32,69,16],['Pipe Organ',8,70,19],["Nason Flt 8'",16,66,19],['ChurchOrgan1',0,66,19],
  ['ChurchOrgan2',8,69,19],['Accordion',121,0,21],
];
export const KEYS_90X = [
  ['1976SuitCase',8,71,4],['Tine EP Lite',8,70,4],['ModifiedDyno',16,70,4],['VR EP 1',8,69,4],['Wurly 200',25,64,4],['Pure Wurly',25,65,4],
  ['Phase EP Mix',8,68,4],["80's FM EP",0,68,5],['MetalicEP Ex',0,69,5],['SA E.Piano 1',32,64,5],['SA EP1 Stack',32,66,5],['SA E.Piano 2',32,65,5],
  ['JD8 CrystlEP',0,71,5],['Glassy EP 1',8,70,5],['Tremolo EP',0,69,4],['EP Belle',8,68,5],['BrillClav DB',1,64,7],['BrillClavWah',1,65,7],
];
export const OTHER_30X = [
  ['Epic Strings',1,67,48],['Rich Strings',0,71,49],['SymphonicStr1',1,67,49],['SymphonicStr2',1,65,49],['Orchestra',8,66,48],['String Trio',0,64,40],
  ['Harpiness',0,70,46],['OrchestraBrs',1,66,60],['Super SynPad',1,71,89],['Choir Aahs 1',8,71,52],['Choir Aahs 2',8,72,52],['D50 StackPad',1,64,88],
  ['JP8 Strings',0,68,50],['Soft Pad',0,64,89],['Solina',0,66,50],['Super Saw',8,67,81],['Trancy Synth',1,65,90],['Flip Pad',1,64,90],
  ['Jazz Scat',0,65,54],["Comp'd JBass",0,66,33],['Nylon-str.Gt',121,0,24],['Steel-str.Gt',121,0,25],['AcousticBass',121,0,32],['A.Bass+Cymbl',0,66,32],
];
export const ORGAN_90X = [
  ['B.Organ Slow',1,65,18],['Combo Jz.Org',0,70,18],['Ballad Organ',0,69,18],['Gospel Spin',0,71,16],['Full Stops',0,69,16],['Mellow Bars',32,68,16],
  ['Lower Organ',0,66,16],['Light Organ',32,69,16],['Pipe Organ',8,70,19],["Nason Flt 8'",16,66,19],['ChurchOrgan1',0,66,19],['ChurchOrgan2',8,69,19],
  ['Accordion',8,66,21],['Acd Musette',8,64,21],['Acd Harmonm',8,65,21],['Animal Mod',16,65,16],['Surf Monkeys',16,66,16],['Rising Sun',16,67,16],
];
export const PADS_90X = [
  ['Chamber Str',16,64,48],['String Exp',16,65,48],['Full Strings',16,66,48],['Strings forI',16,67,48],['Epic Strings',1,67,48],['Rich Strings',0,71,49],
  ['SymphonicStr1',1,67,49],['SymphonicStr2',1,65,49],['Orchestra',8,66,48],['String Trio',0,64,40],['Harpiness',0,70,46],['OrchestraBrs',1,66,60],
  ['Super SynPad',1,71,89],['Choir Aahs 1',8,71,52],['Choir Aahs 2',8,72,52],['D50 StackPad',1,64,88],['Legend Pad',0,66,92],['Voice of Hvn',1,64,91],
  ['New Jupiter',0,69,97],['ChordofCnada',0,67,97],['JP8 Strings',0,68,50],['Air Pad',1,66,53],['Boreal Pad',0,68,97],['JP8 Hollow',1,70,89],
  ['Soft Pad',0,64,89],['Solina',0,66,50],['Tron Strings',0,67,50],
];
export const SYNTH_90X = [
  ['Super Saw',8,67,81],['Trancy Synth',1,65,90],['Flip Pad',1,64,90],['D50 Fantasia',0,64,88],['D50 Stac Hvn',1,65,88],['D50 FuturePd',0,71,100],
  ['D50 DigiNDnc',0,66,102],['EQ Lead',8,68,81],['DelyResoSaws',0,67,102],['StrawberyFlt',0,70,73],['Jazz Scat',0,65,54],['Ac.Bass wRel',0,67,32],
  ["Comp'd JBass",0,66,33],['A.Bass+Cymbl',0,66,32],
];
export const GM2 = [
  ['Piano 1',121,0,0],['Piano 1w',121,1,0],['Piano 1d',121,2,0],['Piano 2',121,0,1],['Piano 2w',121,1,1],['Piano 3',121,0,2],
  ['Piano 3w',121,1,2],['Honky-tonk',121,0,3],['Honky-tonk w',121,1,3],['E.Piano 1',121,0,4],['Detuned EP 1',121,1,4],['Vintage EP',121,2,4],
  ["60's E.Piano",121,3,4],['E.Piano 2',121,0,5],['Detuned EP 2',121,1,5],['St.FM EP',121,2,5],['EP Legend',121,3,5],['EP Phaser',121,4,5],
  ['Harpsi.',121,0,6],['Coupled Hps.',121,1,6],['Harpsi.w',121,2,6],['Harpsi.o',121,3,6],['Clav.',121,0,7],['Pulse Clav.',121,1,7],
  ['Celesta',121,0,8],['Glockenspiel',121,0,9],['Music Box',121,0,10],['Vibraphone',121,0,11],['Vibraphone w',121,1,11],['Marimba',121,0,12],
  ['Marimba w',121,1,12],['Xylophone',121,0,13],['TubularBells',121,0,14],['Church Bell',121,1,14],['Carillon',121,2,14],['Santur',121,0,15],
  ['Organ 1',121,0,16],['TremoloOrgan',121,1,16],["60's Organ",121,2,16],['Organ 2',121,3,16],['Perc.Organ 1',121,0,17],['Chorus Organ',121,1,17],
  ['Perc.Organ 2',121,2,17],['Rock Organ',121,0,18],['Church Org.1',121,0,19],['Church Org.2',121,1,19],['Church Org.3',121,2,19],['Reed Organ',121,0,20],
  ['Puff Organ',121,1,20],['Accordion 1',121,0,21],['Accordion 2',121,1,21],['Harmonica',121,0,22],['Bandoneon',121,0,23],['Nylon-str.Gt',121,0,24],
  ['Ukulele',121,1,24],['Nylon Gt o',121,2,24],['Nylon Gt 2',121,3,24],['Steel-str.Gt',121,0,25],['12-str.Gt',121,1,25],['Mandolin',121,2,25],
  ['Steel+Body',121,3,25],['Jazz Guitar',121,0,26],['Hawaiian Gt',121,1,26],['Clean Guitar',121,0,27],['Chorus Gt 1',121,1,27],['Mid Tone Gt',121,2,27],
  ['Muted Guitar',121,0,28],['Funk Guitar1',121,1,28],['Funk Guitar2',121,2,28],['Chorus Gt 2',121,3,28],['Overdrive Gt',121,0,29],['Guitar Pinch',121,1,29],
  ['DistortionGt',121,0,30],['Gt Feedback1',121,1,30],['Dist.Rhy Gt',121,2,30],['Gt Harmonics',121,0,31],['Gt Feedback2',121,1,31],['AcousticBass',121,0,32],
  ['FingeredBass',121,0,33],['Finger Slap',121,1,33],['Picked Bass',121,0,34],['FretlessBass',121,0,35],['Slap Bass 1',121,0,36],['Slap Bass 2',121,0,37],
  ['Synth Bass 1',121,0,38],['WarmSyn.Bass',121,1,38],['Synth Bass 3',121,2,38],['Clav.Bass',121,3,38],['Hammer Bass',121,4,38],['Synth Bass 2',121,0,39],
  ['Synth Bass 4',121,1,39],['RubberSyn.Bs',121,2,39],['Attack Pulse',121,3,39],['Violin',121,0,40],['Slow Violin',121,1,40],['Viola',121,0,41],
  ['Cello',121,0,42],['Contrabass',121,0,43],['Tremolo Str.',121,0,44],['PizzicatoStr',121,0,45],['Harp',121,0,46],['Yang Qin',121,1,46],
  ['Timpani',121,0,47],['Strings',121,0,48],['Orchestra',121,1,48],["60's Strings",121,2,48],['Slow Strings',121,0,49],['Syn.Strings1',121,0,50],
  ['Syn.Strings3',121,1,50],['Syn.Strings2',121,0,51],['Choir 1',121,0,52],['Choir 2',121,1,52],['Voice',121,0,53],['Humming',121,1,53],
  ['Synth Voice',121,0,54],['Analog Voice',121,1,54],['OrchestraHit',121,0,55],['Bass Hit',121,1,55],['6th Hit',121,2,55],['Euro Hit',121,3,55],
  ['Trumpet',121,0,56],['Dark Trumpet',121,1,56],['Trombone 1',121,0,57],['Trombone 2',121,1,57],['Bright Tb',121,2,57],['Tuba',121,0,58],
  ['MuteTrumpet1',121,0,59],['MuteTrumpet2',121,1,59],['French Horn1',121,0,60],['French Horn2',121,1,60],['Brass 1',121,0,61],['Brass 2',121,1,61],
  ['Synth Brass1',121,0,62],['Synth Brass3',121,1,62],['AnalogBrass1',121,2,62],['Jump Brass',121,3,62],['Synth Brass2',121,0,63],['Synth Brass4',121,1,63],
  ['AnalogBrass2',121,2,63],['Soprano Sax',121,0,64],['Alto Sax',121,0,65],['Tenor Sax',121,0,66],['Baritone Sax',121,0,67],['Oboe',121,0,68],
  ['English Horn',121,0,69],['Bassoon',121,0,70],['Clarinet',121,0,71],['Piccolo',121,0,72],['Flute',121,0,73],['Recorder',121,0,74],
  ['Pan Flute',121,0,75],['Bottle Blow',121,0,76],['Shakuhachi',121,0,77],['Whistle',121,0,78],['Ocarina',121,0,79],['Square Lead1',121,0,80],
  ['Square Lead2',121,1,80],['Sine Lead',121,2,80],['Saw Lead 1',121,0,81],['Saw Lead 2',121,1,81],['Doctor Solo',121,2,81],['Natural Lead',121,3,81],
  ['SequencedSaw',121,4,81],['Syn.Calliope',121,0,82],['Chiffer Lead',121,0,83],['Charang',121,0,84],['Wire Lead',121,1,84],['Solo Vox',121,0,85],
  ['5th Saw Lead',121,0,86],['Bass+Lead',121,0,87],['Delayed Lead',121,1,87],['Fantasia',121,0,88],['Warm Pad',121,0,89],['Sine Pad',121,1,89],
  ['Polysynth',121,0,90],['Space Voice',121,0,91],['Itopia',121,1,91],['Bowed Glass',121,0,92],['Metallic Pad',121,0,93],['Halo Pad',121,0,94],
  ['Sweep Pad',121,0,95],['Ice Rain',121,0,96],['Soundtrack',121,0,97],['Crystal',121,0,98],['Synth Mallet',121,1,98],['Atmosphere',121,0,99],
  ['Brightness',121,0,100],['Goblins',121,0,101],['Echo Drops',121,0,102],['Echo Bell',121,1,102],['Echo Pan',121,2,102],['Star Theme',121,0,103],
  ['Sitar 1',121,0,104],['Sitar 2',121,1,104],['Banjo',121,0,105],['Shamisen',121,0,106],['Koto',121,0,107],['Taisho Koto',121,1,107],
  ['Kalimba',121,0,108],['Bagpipe',121,0,109],['Fiddle',121,0,110],['Shanai',121,0,111],['Tinkle Bell',121,0,112],['Agogo',121,0,113],
  ['Steel Drums',121,0,114],['Woodblock',121,0,115],['Castanets',121,1,115],['Taiko',121,0,116],['Concert BD',121,1,116],['Melodic Tom1',121,0,117],
  ['Melodic Tom2',121,1,117],['Synth Drum',121,0,118],['TR-808 Tom',121,1,118],['Elec.Perc.',121,2,118],['Reverse Cym.',121,0,119],['Gt FretNoise',121,0,120],
  ['Gt Cut Noise',121,1,120],['BsStringSlap',121,2,120],['Breath Noise',121,0,121],['Fl.Key Click',121,1,121],['Seashore',121,0,122],['Rain',121,1,122],
  ['Thunder',121,2,122],['Wind',121,3,122],['Stream',121,4,122],['Bubble',121,5,122],['Bird 1',121,0,123],['Dog',121,1,123],
  ['Horse Gallop',121,2,123],['Bird 2',121,3,123],['Telephone 1',121,0,124],['Telephone 2',121,1,124],['DoorCreaking',121,2,124],['Door',121,3,124],
  ['Scratch',121,4,124],['Wind Chimes',121,5,124],['Helicopter',121,0,125],['Car Engine',121,1,125],['Car Stop',121,2,125],['Car Pass',121,3,125],
  ['Car Crash',121,4,125],['Siren',121,5,125],['Train',121,6,125],['Jetplane',121,7,125],['Starship',121,8,125],['Burst Noise',121,9,125],
  ['Applause',121,0,126],['Laughing',121,1,126],['Screaming',121,2,126],['Punch',121,3,126],['Heart Beat',121,4,126],['Footsteps',121,5,126],
  ['Gun Shot',121,0,127],['Machine Gun',121,1,127],['Laser Gun',121,2,127],['Explosion',121,3,127],
];
/** The drum kits (bank 120): [name, program - 1, sounds of the notes from 21 up; '' = none]. */
export const KITS = [
  ['Standard',0,'TR-808 Kick 1aP|Pop Kick 2|Pop Kick 1|Lo-Bit Kick 1 P|TM-2 Kick|TR-909 Kick 4|High Q|Elec Slap|Scratch Push|Scratch Pull|Side Stick 2|Square Click|Metronome Click|Metronome Bell|Kick Drum 1|Kick Drum 2|Side Stick 1|Reg.Snr 1|TR-808 Clap 1|Reg.Snr 3|Low Tom 1|Closed Hi-hat 1|Low Tom 4|Pedal Hi-hat 1|Mid Tom 1|Open Hi-hat 1|Mid Tom 5|High Tom 1|Crash Cym 1|High Tom 5|Ride Cymbal 2|China Cym 1|Ride Bell|Tamborine 3|SplashCymbal 1|Cowbell 2|Crash Cym 3|Vibra-slap|Ride Cymbal 3|High Bongo|Low Bongo|Conga Hi Mt 1|Conga Hi Op 2|Conga Lo Op 2|High Timbale 2|Low Timbale 2|Agogo Hi|Agogo Lo|Cabasa 1|Maracas 1|Short Whistle|Long Whistle|Guiro 1|Guiro 2|Claves 2|Wood Block Hi|Wood Block Lo|Cuica Hi|Cuica Lo|Triangle Mt 1|Triangle Op|Shaker 1|Jingle Bell 1|Bell Tree|Castanets 1|Mute Surdo|Open Surdo|Applause|Studio Clap|Real Clap|R8 Clap 2|Club FinSnap w|El.Bass Nz 1 w|El.Bass Nz 1 wRv|El.Bass Nz 2 w|El.Bass Nz 2 wRv|SteelGtrNz 5 w|Jingle Bell 2|TR-626 Shaker w|Shaker w|Pop Nz 1|Pop Nz 3|Pop Nz 6|MG Nz Rev Cym|TR-909 Ride Rev2|White Nz 3|White Nz 2|White Nz 4'.split('|')],
  ['Room',8,'TR-808 Kick 1aP|Pop Kick 2|Pop Kick 1|Lo-Bit Kick 1 P|TM-2 Kick|TR-909 Kick 4|High Q|Elec Slap|Scratch Push|Scratch Pull|Side Stick 2|Square Click|Metronome Click|Metronome Bell|Kick Drum 4|Kick Drum 3|Side Stick 1|Room Snr 1|TR-808 Clap 1|Room Snr 3|Room LowTom 2|Closed Hi-hat 1|Room LowTom 1|Pedal Hi-hat 1|Room MidTom 1|Open Hi-hat 1|Room MidTom 2|Room Hi Tom 1|Crash Cym 1|Room Hi Tom 2|Ride Cymbal 2|China Cym 1|Ride Bell|Tamborine 3|SplashCymbal 1|Cowbell 2|Crash Cym 3|Vibra-slap|Ride Cymbal 3|High Bongo|Low Bongo|Conga Hi Mt 1|Conga Hi Op 2|Conga Lo Op 2|High Timbale 2|Low Timbale 2|Agogo Hi|Agogo Lo|Cabasa 1|Maracas 1|Short Whistle|Long Whistle|Guiro 1|Guiro 2|Claves 2|Wood Block Hi|Wood Block Lo|Cuica Hi|Cuica Lo|Triangle Mt 1|Triangle Op|Shaker 1|Jingle Bell 1|Bell Tree|Castanets 1|Mute Surdo|Open Surdo|Applause|Studio Clap|Real Clap|R8 Clap 2|Club FinSnap w|El.Bass Nz 1 w|El.Bass Nz 1 wRv|El.Bass Nz 2 w|El.Bass Nz 2 wRv|SteelGtrNz 5 w|Jingle Bell 2|TR-626 Shaker w|Shaker w|Pop Nz 1|Pop Nz 3|Pop Nz 6|MG Nz Rev Cym|TR-909 Ride Rev2|White Nz 3|White Nz 2|White Nz 4'.split('|')],
  ['Power',16,'TR-808 Kick 1aP|Pop Kick 2|Pop Kick 1|Lo-Bit Kick 1 P|TM-2 Kick|TR-909 Kick 4|High Q|Elec Slap|Scratch Push|Scratch Pull|Side Stick 2|Square Click|Metronome Click|Metronome Bell|Kick Drum 5|Kick Drum 9|Side Stick 1|Elec Snr 4|TR-808 Clap 1|Elec Snr 5|PowerLowTom 1|Closed Hi-hat 1|PowerLowTom 2|Pedal Hi-hat 1|PowerMidTom 1|Open Hi-hat 1|PowerMidTom 3|Power HiTom 1|Crash Cym 1|Power HiTom 2|Ride Cymbal 2|China Cym 1|Ride Bell|Tamborine 3|SplashCymbal 1|Cowbell 2|Crash Cym 3|Vibra-slap|Ride Cymbal 3|High Bongo|Low Bongo|Conga Hi Mt 1|Conga Hi Op 2|Conga Lo Op 2|High Timbale 2|Low Timbale 2|Agogo Hi|Agogo Lo|Cabasa 1|Maracas 1|Short Whistle|Long Whistle|Guiro 1|Guiro 2|Claves 2|Wood Block Hi|Wood Block Lo|Cuica Hi|Cuica Lo|Triangle Mt 1|Triangle Op|Shaker 1|Jingle Bell 1|Bell Tree|Castanets 1|Mute Surdo|Open Surdo|Applause|Studio Clap|Real Clap|R8 Clap 2|Club FinSnap w|El.Bass Nz 1 w|El.Bass Nz 1 wRv|El.Bass Nz 2 w|El.Bass Nz 2 wRv|SteelGtrNz 5 w|Jingle Bell 2|TR-626 Shaker w|Shaker w|Pop Nz 1|Pop Nz 3|Pop Nz 6|MG Nz Rev Cym|TR-909 Ride Rev2|White Nz 3|White Nz 2|White Nz 4'.split('|')],
  ['Electric',24,'TR-808 Kick 1aP|Pop Kick 2|Pop Kick 1|Lo-Bit Kick 1 P|TM-2 Kick|TR-909 Kick 4|High Q|Elec Slap|Scratch Push|Scratch Pull|Side Stick 2|Square Click|Metronome Click|Metronome Bell|Kick Drum 8|Elec.Kick|Side Stick 1|Elec Snr 2|TR-808 Clap 1|Elec Snr 3|Deep Tom 2|Closed Hi-hat 1|Deep Tom 1|Pedal Hi-hat 1|Deep Tom 3|Open Hi-hat 1|Deep Tom 4|Deep Tom 6|Crash Cym 1|Deep Tom 5|Ride Cymbal 2|Reverse Cym|Ride Bell|Tamborine 3|SplashCymbal 1|Cowbell 2|Crash Cym 3|Vibra-slap|Ride Cymbal 3|High Bongo|Low Bongo|Conga Hi Mt 1|Conga Hi Op 2|Conga Lo Op 2|High Timbale 2|Low Timbale 2|Agogo Hi|Agogo Lo|Cabasa 1|Maracas 1|Short Whistle|Long Whistle|Guiro 1|Guiro 2|Claves 2|Wood Block Hi|Wood Block Lo|Cuica Hi|Cuica Lo|Triangle Mt 1|Triangle Op|Shaker 1|Jingle Bell 1|Bell Tree|Castanets 1|Mute Surdo|Open Surdo|Applause|Studio Clap|Real Clap|R8 Clap 2|Club FinSnap w|El.Bass Nz 1 w|El.Bass Nz 1 wRv|El.Bass Nz 2 w|El.Bass Nz 2 wRv|SteelGtrNz 5 w|Jingle Bell 2|TR-626 Shaker w|Shaker w|Pop Nz 1|Pop Nz 3|Pop Nz 6|MG Nz Rev Cym|TR-909 Ride Rev2|White Nz 3|White Nz 2|White Nz 4'.split('|')],
  ['Analog',25,'TR-808 Kick 1aP|Pop Kick 2|Pop Kick 1|Lo-Bit Kick 1 P|TM-2 Kick|TR-909 Kick 4|High Q|Elec Slap|Scratch Push|Scratch Pull|Side Stick 2|Square Click|Metronome Click|Metronome Bell|Kick Drum 11|Kick Drum 10|Elec Stick 5|Elec Snr 1|TR-808 Clap 1|Elec Snr 6|Elec Tom 1|TR-808 ClHH 4|Elec Tom 2|Elec PHH 2|Elec Tom 3|Elec OpHH 2|Elec Tom 4|Elec Tom 5|TR-808 Cymbal 7|Elec Tom 6|Ride Cymbal 2|China Cym 1|Ride Bell|Tamborine 3|SplashCymbal 1|TR-808 Cowbell 2|Crash Cym 3|Vibra-slap|Ride Cymbal 3|High Bongo|Low Bongo|Elec Conga 3|Elec Conga 2|Elec Conga 1|High Timbale 2|Low Timbale 2|Agogo Hi|Agogo Lo|Cabasa 1|Maracas 2|Short Whistle|Long Whistle|Guiro 1|Guiro 2|Claves 1|Wood Block Hi|Wood Block Lo|Cuica Hi|Cuica Lo|Triangle Mt 1|Triangle Op|Shaker 1|Jingle Bell 1|Bell Tree|Castanets 1|Mute Surdo|Open Surdo|Applause|Studio Clap|Real Clap|R8 Clap 2|Club FinSnap w|El.Bass Nz 1 w|El.Bass Nz 1 wRv|El.Bass Nz 2 w|El.Bass Nz 2 wRv|SteelGtrNz 5 w|Jingle Bell 2|TR-626 Shaker w|Shaker w|Pop Nz 1|Pop Nz 3|Pop Nz 6|MG Nz Rev Cym|TR-909 Ride Rev2|White Nz 3|White Nz 2|White Nz 4'.split('|')],
  ['Jazz',32,'TR-808 Kick 1aP|Pop Kick 2|Pop Kick 1|Lo-Bit Kick 1 P|TM-2 Kick|TR-909 Kick 4|High Q|Elec Slap|Scratch Push|Scratch Pull|Side Stick 2|Square Click|Metronome Click|Metronome Bell|Kick Drum 6|Jazz Kick 1|Side Stick 1|Jazz Snr 2|TR-808 Clap 1|Jazz Snr 1|Low Tom 2|Closed Hi-hat 1|Low Tom 4|Pedal Hi-hat 1|Mid Tom 2|Open Hi-hat 1|Mid Tom 5|High Tom 3|Crash Cym 1|High Tom 7|Ride Cymbal 2|China Cym 1|Ride Bell|Tamborine 3|SplashCymbal 1|Cowbell 2|Crash Cym 3|Vibra-slap|Ride Cymbal 3|High Bongo|Low Bongo|Conga Hi Mt 1|Conga Hi Op 2|Conga Lo Op 2|High Timbale 2|Low Timbale 2|Agogo Hi|Agogo Lo|Cabasa 1|Maracas 1|Short Whistle|Long Whistle|Guiro 1|Guiro 2|Claves 2|Wood Block Hi|Wood Block Lo|Cuica Hi|Cuica Lo|Triangle Mt 1|Triangle Op|Shaker 1|Jingle Bell 1|Bell Tree|Castanets 1|Mute Surdo|Open Surdo|Applause|Studio Clap|Real Clap|R8 Clap 2|Club FinSnap w|El.Bass Nz 1 w|El.Bass Nz 1 wRv|El.Bass Nz 2 w|El.Bass Nz 2 wRv|SteelGtrNz 5 w|Jingle Bell 2|TR-626 Shaker w|Shaker w|Pop Nz 1|Pop Nz 3|Pop Nz 6|MG Nz Rev Cym|TR-909 Ride Rev2|White Nz 3|White Nz 2|White Nz 4'.split('|')],
  ['Brush',40,'TR-808 Kick 1aP|Pop Kick 2|Pop Kick 1|Lo-Bit Kick 1 P|TM-2 Kick|TR-909 Kick 4|High Q|Elec Slap|Scratch Push|Scratch Pull|Side Stick 2|Square Click|Metronome Click|Metronome Bell|Kick Drum 7|Jazz Kick 2|Side Stick 1|Brush Swish|Brush Tap|Swish&Turn|Low Tom 3|Closed Hi-hat 2|Low Tom 5|Pedal Hi-hat 1|Mid Tom 3|Open Hi-hat 2|Mid Tom 6|High Tom 4|Crash Cym 2|High Tom 8|Ride Cymbal 4|China Cym 2|Ride Cymbal 6|Tamborine 3|SplashCymbal 2|Cowbell 2|Crash Cym 4|Vibra-slap|Ride Cymbal 5|High Bongo|Low Bongo|Conga Hi Mt 1|Conga Hi Op 2|Conga Lo Op 2|High Timbale 2|Low Timbale 2|Agogo Hi|Agogo Lo|Cabasa 1|Maracas 1|Short Whistle|Long Whistle|Guiro 1|Guiro 2|Claves 2|Wood Block Hi|Wood Block Lo|Cuica Hi|Cuica Lo|Triangle Mt 1|Triangle Op|Shaker 1|Jingle Bell 1|Bell Tree|Castanets 1|Mute Surdo|Open Surdo|Applause|Studio Clap|Real Clap|R8 Clap 2|Club FinSnap w|El.Bass Nz 1 w|El.Bass Nz 1 wRv|El.Bass Nz 2 w|El.Bass Nz 2 wRv|SteelGtrNz 5 w|Jingle Bell 2|TR-626 Shaker w|Shaker w|Pop Nz 1|Pop Nz 3|Pop Nz 6|MG Nz Rev Cym|TR-909 Ride Rev2|White Nz 3|White Nz 2|White Nz 4'.split('|')],
  ['Orchestra',48,'TR-808 Kick 1aP|Pop Kick 2|Pop Kick 1|Lo-Bit Kick 1 P|TM-2 Kick|TR-909 Kick 4|Closed Hi-hat 1|Pedal Hi-hat 1|Open Hi-hat 1|Ride Cymbal 2|Side Stick 2|Square Click|Metronome Click|Metronome Bell|Concert BD 2|Concert BD 1|Side Stick 1|Concert SD 1|Castanets 2|Concert SD 2|Timpani F|Timpani F#|Timpani G|Timpani G#|Timpani A|Timpani A#|Timpani B|Timpani c|Timpani c#|Timpani d|Timpani d#|Timpani e|Timpani f|Tamborine 3|SplashCymbal 3|Cowbell 2|Concert Cym2|Vibra-slap|Concert Cym1|High Bongo|Low Bongo|Conga Hi Mt 1|Conga Hi Op 2|Conga Lo Op 2|High Timbale 2|Low Timbale 2|Agogo Hi|Agogo Lo|Cabasa 1|Maracas 1|Short Whistle|Long Whistle|Guiro 1|Guiro 2|Claves 2|Wood Block Hi|Wood Block Lo|Cuica Hi|Cuica Lo|Triangle Mt 1|Triangle Op|Shaker 1|Jingle Bell 1|Bell Tree|Castanets 1|Mute Surdo|Open Surdo|Applause|Studio Clap|Real Clap|R8 Clap 2|Club FinSnap w|El.Bass Nz 1 w|El.Bass Nz 1 wRv|El.Bass Nz 2 w|El.Bass Nz 2 wRv|SteelGtrNz 5 w|Jingle Bell 2|TR-626 Shaker w|Shaker w|Pop Nz 1|Pop Nz 3|Pop Nz 6|MG Nz Rev Cym|TR-909 Ride Rev2|White Nz 3|White Nz 2|White Nz 4'.split('|')],
  ['SFX',56,'||||||||||||||||||High Q|Elec Slap|Scratch Push|Scratch Pull|Side Stick 2|Square Click|Metronome Click|Metronome Bell|GtFret Noise|Cut Noise Up|Cut Noise Dw|Slap St.Bass|Fl.Key Click|Laughing|Scream|Punch|Heart Beat|Footsteps 1|Footsteps 2|Applause|Door Creak|Door|Scratch 1|Wind Chimes|Car Engine|Car Stop|Car Pass|Car Crash|Siren|Train|Jetplane|Helicopter|Starship|Gun Shot|Machine Gun|Lasergun|Explosion|Dog|Horse Gallop|Birds|Rain|Thunder|Wind|Seashore|Stream|Bubble||||||||||||||||||||||||'.split('|')],
];
