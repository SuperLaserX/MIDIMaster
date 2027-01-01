// Lists of the Roland EG-101, from the charts of its Owner's Manual (docs/devices/roland-eg101.md).
/** Tones by group. Each line: the program number from 1, then its tones with CC 0 from 64 up. */
const TONES_BY_GROUP = {
  Synth: `1 Lead TB 1|Lead TB 2|Wow TB|Lead TB 3
2 MG Saw|Voc.Saw|Cheese Saw|Saw Lead|Calc.Saw|OB2 Saw 1|Juno6 Saw|JP8 Pls.1|MG Pls.1|Flicker Pls.
3 Tri Lead1|Tri Lead2|PR5 Squ.1
4 JU2 SubOsc.|Frog Wawe
5 Seq.Synth|Polysynth|JP8 Pls.2|JP8 Squ.|260 Pls.90|Reso.Pls.|Reso.Stack
6 Soft Lead|8DV Saw 1|PR5 Saw 1|D50 Saw
7 MG Sweep|Sweep Lead|Vocoderman
8 4th Lead 1|4th Lead 2`,
  'Synth Bass': `9 Normal TB|Dist. TB 1|Dist. TB 2|Acid TB 1|Acid TB 2|Acid TB 3|Acid TB 4
10 101 Bass 1|101 Bass 2|101 Bass 3|House Bass|Sine Bass|Dub Bass
11 Pizz.Bass
12 MG Bass 1|MG Bass 2|MG Bass 3|MG Bass 4|FM Super Bs|Cheese Bass|Syn.SB Bass
13 Blip Bass|KGP Bass|TBMG Bass 1|MG Bass 5|JPMG Bass|Click Bass|KMP Bass|Osc.Bass
14 Reso.Bass|Wow MG Bass|Wow 101 Bass|SweepWowBs|MG 5th Bass|Doom Bass|Rubber Bass 1|Rubber Bass2
15 Acid Bass|Bubble Bass
16 Organ Bass`,
  'Bass / Synth Stack': `17 Ac.Bass 1|Ac.Bass 2
18 Fingered Bs 1|Fingered Bs 2
19 Picked Bass 1|Dust Pick Bass|Picked Bass 2
20 Fretless Bass
21 Slap Bass 1
22 Syn.Stack 1|Oct.Stack|Syn.Stack 2|Saw Stack
23 Syn.SB 1|Syn.SB 2|Brass Perc.|Dirty SB`,
  'Synth Pad / Strings': `24 Atmosphere|FeedBackWave|X-MOD|Pacifica|7th Atom|Outer Space|Rev.Atom
25 2.2 Pad|Jungle Pad|Psycho Pad|Pipe Pad|Ambient Pad|Flanger Pad
26 Bell Pad|7th Bell Pad|Fantasia|Crystal|Exo.Bell Pad|Echo Bell
27 Warm Pad|Soundtrack|Oct. Pad|OB Str. Pad|X-MOD Pad.|Sweep Pad 1|Sweep Pad 2|OB Soft Pad|Goblin|Echo Drops
28 Random Pad|LFO Sweep|Horror Pad|Pulse Key Pad
29 Real Strings 1|Real Strings 2
30 Auh Strings|Hi Strings|Syn.Strings 1|Syn.Strings 2|Syn.Strings 3
31 Noise Strings|RND Strings|LFO Strings`,
  'Ensemble / SFX': `32 Slow Strings|Slow SynStr.
33 Pizzicato Str.
34 Choir Auhs
35 Space Voice|Sweepvox|Synthvox 1|Auh|Synthvox 2|Leadvox|Auh Auh|Sky Vox|Auhbient|Vibravox|Noisevox
36 UFO FX|Saw in Saw|Feed Bell|Abduction|Loop Sweep|UP FX|Rodocorder|Noise Grow
37 LFO Techno|Calculating|Emergency!|FX Beats|Analog FX|Transformer|Dusty Scratch|Space Worms|Winky FX`,
  'Noise / Piano': `38 PR5 Noise1|PR5 Noise2|Pink Noise|White Noise
39 Bomb Wind|Syn.Wind|Vinyl Noise|Noise Snare
40 Explosion|Pink Bomb
41 Ac.Piano|Bright Piano
42 E.Piano 1|E.Piano 2|E.Piano 3|E.Piano 4
43 Org.E.Piano|Noise Piano
44 Clav.|Ana.Clav.|Digi.Clav.`,
  Organ: `45 Organ 1|Lp-Ho Organ
46 Organ 2|Percsv Organ
47 Slow Organ
48 SmokeyOrg.Chrd|Organ Chord
49 60s Organ
50 Dist.Organ
51 Church Org.1
52 Organ Loop|LF-Organ`,
  'Chr Percussion / Guitar': `53 Glockenspiel|Vibraphone|Beat Glocken|Marimba
54 Timpani|Steel Drums
55 Sqr.Perc.|Juno Bell|MG Perc|Perc.Glass
56 Tubular-bell|Vib. Bell
57 7th Bells|Ring Bell|Digi.Bell 1|Ring Mod.|Digi.Bell 2|Dirty Bell 1|Dirty Bell 2|Digi.Bell 3
58 Steel Str.Gt.|12str.Guitar
59 Jazz Guitar|Clean Guitar|Distortion Gt.|Gt. Harmonics
60 Acid Guitar 1|Acid Guitar 2|Jazz Steel Guitar|Sitar Guitar|Wah Guitar`,
  Wind: `62 Brass 1|Bright Brass 1|Bright Brass 2
63 Brass&Strings|SB Brass Sect.|ST Brass Sect.
64 OB Brass|Hybrid Brs.
65 4th Brass
66 Synth Brass 1|Synth Brass 2|Bright Syn.Brs 1|Bright Syn.Brs 2|Warm Brass 1|Stack Brass 1|Warm Brass 2|Strings Brass|Warm Brass 3|Stack Brass 2
67 Trumpet|Muted Trumpet|Sax&Trumpet
68 Alto Sax|Baritone Sax|Bright Sax
69 Flute`,
  'Ethnic / Hit': `70 Pan Flute|Afro Flute|Pipe Lead 1|Pipe Lead 2
71 Shakuhachi
72 Sitar 1|Sitar 2
73 Kalimba
74 Bagpipe
76 MG Blip 1|Rev.Blip|MG.Blip 2|Syn.Perc|Powa|Douby|P-Mod Perc
77 Bam Hit|Bit Hit|Orch. Hit|BF Hit|Organ Hit|Bim Hit|Dist.Hit|Brass Fall|Strings Hit|Space Frog
78 Hoo!|Ha!|Afro Feet|Breath 3`,
  SFX: `79 Scratch Rwnd|Scratch Push|Scratch Pull
80 Tape Rewind|Vinyl Stop
81 Starship|Burst Noise|Laser-gun
82 Seashore|Rain|Thunder|Wind|Stream|Bubble
83 Bird|Low Bird
84 Telephone|Gun Shot|Machine-gun
85 Car-Pass|Car-Crash|Siren|Jetplane|Helicopter
86 Laughing|Screaming|Punch|Heart Beat|Applause`,
  'Drum Percussion': `87 909 Tom|Synth Tom|808 Tom|Elec. Tom|Ac.Tom|78 Tom
88 Hi Bongo Mute|Hi Bongo Open|Lo Bongo Mute|Lo Bongo Open
89 Hi Conga Slap|Hi Conga Mute|Hi Conga Open|Lo Conga Mute|Lo Conga Open|808 Conga
90 Mute Surdo|Open Surdo
91 Open Pandeiro|Mute Pandeiro
92 Mute Cuica|Open Cuica
93 Timbale
94 Tablabaya|Udo`,
  Percussion: `95 Latin Menu
96 Jungle Tamb.|Tambourine|Hit Tamb.|Shake Tamb.|78 Tamb.
97 Cowbell|808 Cowbell|78 Cowbell
98 Mute Triangle|Open Triangle
99 Agogo|78 Metal Beat
100 Jingle Bell|Bell Tree|Wind-chime
101 Maracas|808 Maracas
102 Cabasa Up|Cabasa Down`,
  'Other / Percussion': `103 626 Shaker
104 Short Whistle|Long Whistle
105 Short Guiro|Long Guiro|78 Guiro
106 Click Noise
107 909 Rim Shot|808 Rim Shot|Rim Shot
108 Hyoshigi|Claves|808 Claves|Wood Block
109 Vibra-slap`,
  'Hi Hat / Cymbal': `110 Real CH 1|Real PH 1|Real OH 1|Room CH|Room OH|Real CH 2|Real PH 2|Real OH 2
111 808 CH|808 OH|78 CH|78 OH|707 CH|707 OH|606 CH|909 CH 1|909 CH 2|909 OH|909 Dist.OH
112 909 Crash|808 Cymbal
113 909 Ride Cym.|Ride Cymbal
114 Ride Bell
115 Asian Gong
116 Reverse Cymbal
117 808 Clap|Finger Snap|Hip Clap`,
  'Clap / Snare / Bass Drum': `118 Shake&LightClap|Rap&RealClap|909&HardClap|HC2 & 707Clap
119 Funky Ghost|Clap SD|Fat SD|Tight SD
120 909 SD|808 SD|Elec. SD|808/909 SD|Slap|Blip SD
121 Rim SD Kit|Jngl.SD Kit 1|Jngl.SD Kit 2|Mute SD Kit|Funky SD Kit|Rap SD Kit|Dry SD Kit
122 Brush Tap|Brush Slap|Brush Swirl
123 909 SD Kit|808 SD Kit 1|Hyper SD Kit|FX SD Kit|808 SD Kit 2|606 SD Kit
125 Blip BD|Cave BD|808 BD 1|808 BD 2|Elec.BD|Afro Feet BD
127 Dist.BD Kit|Jngl.BD Kit|909 BD Kit 1|909 BD Kit 2|909 BD Kit 3|Dry BD Kit|606 BD Kit`,
};
const FIRST_BANK = 64;
/** By program number from 0: [CC 0, name]. */
export const TONES = Array.from({ length: 128 }, () => []);
for (const lines of Object.values(TONES_BY_GROUP)) for (const line of lines.split('\n')) {
  const at = line.indexOf(' '); line.slice(at + 1).split('|').forEach((name, i) => TONES[Number(line.slice(0, at)) - 1].push([FIRST_BANK + i, name]));
}
/** Drum sets: [program from 0, name]. */
export const DRUM_SETS = [[0, 'TR 909 SET'], [8, 'TR 808 SET'], [16, 'TR 606 / CR 78'], [24, 'JAZZ SET'], [25, 'BRUSH SET'], [32, 'JUNGLE SET'], [40, 'HOUSE SET'], [48, 'TECHNO SET 1'], [56, 'TECHNO SET 2'], [64, 'TECHNO SET 3'], [72, 'ABSTRACT SET'], [80, 'HIP HOP SET']];
const row = (tens, names, msb, lsb) => names.map((n, i) => [`${tens}${i + 1} ${n}`, msb, lsb + i]), eight = (n, gap = '') => Array.from({ length: 8 }, (_, i) => `${n}${gap}${i + 1}`);
/** Styles: [number and name, CC 0, CC 32]. */
export const STYLES = [
  ...row(1, eight('House'), 2, 40), ...row(2, eight('Dance'), 2, 48), ...row(3, eight('Techno', ' '), 2, 56), ...row(4, eight('BigBeat'), 1, 23),
  ...row(5, ['Jungle1', 'Jungle2', "Drum 'n' Bass1", "Drum 'n' Bass2", "Drum 'n' Bass3", 'Trip Hop1', 'Trip Hop2', 'Trip Hop3'], 2, 64),
  ...row(6, ['Hip Hop1', 'Hip Hop2', 'Hip Hop3', 'Hip Hop4', 'Funk1', 'Funk2', 'Funk3', 'Funk4'], 3, 15), ...row(7, eight('Pop'), 7, 41),
  ...row(8, ['Afro1', 'Afro2', 'Afro3', 'Afro4', 'Latin1', 'Latin2', 'Latin3', 'Latin4'], 2, 72),
];
