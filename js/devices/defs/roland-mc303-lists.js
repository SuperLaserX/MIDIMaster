// Roland MC-303: the Tone List (owner's manual pp. 85-89) and the Rhythm Set List (pp. 90-95), read from the page
// images. A tone is chosen by its bank select (CC#0) value and program change (PC# 1-128): 40 1x 00 holds both
// (CC#0, PC# - 1). The MC-303's display shows a tone as its bank and number (e.g. 02-15), never a name, so the names
// here are the manual's.
//
// TONE_TEXT: a line "## name" starts a bank; a tone line is "PC/CC0 name|voices".

const TONE_TEXT = `
## Synthesizer
1/64 Lead TB 1|2
1/65 Lead TB 2|1
1/66 Wow TB|2
1/67 Lead TB 3|2
2/64 MG Saw|1
2/65 Voc.Saw|1
2/66 Cheese Saw|1
2/67 Saw Lead|2
2/68 Calc.Saw|1
2/69 OB2 Saw 1|2
2/70 Juno6 Saw|2
2/71 JP8 Pls.1|2
2/72 MG Pls.1|1
2/73 Flicker Pls.|2
3/64 Tri Lead1|1
3/65 Tri Lead2|2
3/66 PR5 Squ.1|1
4/64 JU2 SubOsc.|1
4/65 Frog Wave|1
5/64 Seq.Synth|2
5/65 Polysynth|1
5/66 JP8 Pls.2|1
5/67 JP8 Squ.|1
5/68 260 Pls.90|1
5/69 Reso.Pls.|1
5/70 Reso.Stack|1
6/64 Soft Lead|2
6/65 8DV Saw 1|1
6/66 PR5 Saw 1|1
6/67 D50 Saw|1
7/64 MG Sweep|2
7/65 Sweep Lead|2
7/66 Vocorderman|2
8/64 4th Lead 1|2
8/65 4th Lead 2|2
## Synth Bass
9/64 Normal TB|1
9/65 Dist.TB 1|1
9/66 Dist.TB 2|2
9/67 Acid TB 1|2
9/68 Acid TB 2|2
9/69 Acid TB 3|1
9/70 Acid TB 4|2
10/64 101 Bass 1|1
10/65 101 Bass 2|1
10/66 101 Bass 3|1
10/67 House Bass|1
10/68 Sine Bass|1
10/69 Dub Bass|2
11/64 Pizz.Bass|2
12/64 MG Bass 1|2
12/65 MG Bass 2|1
12/66 MG Bass 3|2
12/67 MG Bass 4|2
12/68 FM Super Bs|1
12/69 Cheese Bass|2
12/70 Syn.SB Bass|2
13/64 Blip Bass|2
13/65 KGP Bass|1
13/66 TBMG Bass 1|2
13/67 MG Bass5|1
13/68 JPMG Bass|2
13/69 Click Bass|2
13/70 KMP Bass|2
13/71 Osc.Bass|2
14/64 Reso.Bass|1
14/65 Wow MG Bass|2
14/66 Wow 101 Bass|2
14/67 Sweep Wow Bass|2
14/68 MG 5th Bass|2
14/69 Doom Bass|1
14/70 Rubber Bass 1|2
14/71 Rubber Bass 2|2
15/64 Acid Bass|2
15/65 Bubble Bass|2
16/64 Organ Bass|1
## Bass Guitar
17/64 Ac.Bass 1|2
17/65 Ac.Bass 2|1
18/64 Fingered Bs 1|2
18/65 Fingered Bs 2|1
19/64 Picked Bass 1|2
19/65 Dust Pick Bass|2
19/66 Picked Bass 2|1
20/64 Fretless Bass|1
21/64 Slap Bass 1|1
## Synth Stack
22/64 Syn.Stack 1|1
22/65 Oct.Stack|2
22/66 Syn.Stack 2|2
22/67 Saw Stack|2
23/64 Syn.SB 1|1
23/65 Syn.SB 2|2
23/66 Brass Perc.|1
23/67 Dirty SB|2
## Synth Pad
24/64 Atmosphere|1
24/65 Feed Back Wave|1
24/66 X-MOD|1
24/67 Pacifica|2
24/68 7th Atom|2
24/69 Outer Space|2
24/70 Rev.Atom|2
25/64 2.2 Pad|2
25/65 Jungle Pad|2
25/66 Psycho Pad|2
25/67 Pipe Pad|1
25/68 Ambient Pad|2
25/69 Flanger Pad|2
26/64 Bell Pad|2
26/65 7th Bell Pad|1
26/66 Fantasia|2
26/67 Crystal|2
26/68 Exo.Bell Pad|2
26/69 Echo Bell|2
27/64 Warm Pad|2
27/65 Soundtrack|2
27/66 Oct.Pad|2
27/67 OB Str. Pad|2
27/68 X-MOD Pad|2
27/69 Sweep Pad 1|2
27/70 Sweep Pad 2|2
27/71 OB Soft Pad|1
27/72 Goblin|2
27/73 Echo Drops|1
28/64 Random Pad|2
28/65 LFO Sweep|1
28/66 Horror Pad|2
28/67 Pulse Key Pad|2
## Strings
29/64 Real Strings 1|2
29/65 Real Strings 2|1
30/64 Auh Strings|2
30/65 Hi Strings|2
30/66 Syn.Strings 1|1
30/67 Syn.Strings 2|2
30/68 Syn.Strings 3|1
31/64 Noise Strings|2
31/65 RND Strings|2
31/66 LFO Strings|2
32/64 Slow Strings|1
32/65 Slow SynStr.|1
33/64 Pizzicato Str.|1
## Voice
34/64 Choir Auhs|1
35/64 Space Voice|2
35/65 Sweepvox|2
35/66 Synthvox 1|1
35/67 Auh|1
35/68 Synthvox 2|1
35/69 Leadvox|2
35/70 Auh Auh|2
35/71 Sky Vox|2
35/72 Auhbient|2
35/73 Vibravox|2
35/74 Noisevox|2
## Synth FX
36/64 UFO FX|2
36/65 Saw in Saw|1
36/66 Feed Bell|2
36/67 Abduction|2
36/68 Loop Sweep|1
36/69 UP FX|2
36/70 Robocorder|2
36/71 Noise Grow|2
37/64 LFO Techno|2
37/65 Calculating|2
37/66 Emergency!|2
37/67 FX Beats|2
37/68 Analog FX|1
37/69 Transformer|2
37/70 Dusty Scratch|2
37/71 Space Worms|1
37/72 Winky FX|1
## Noise
38/64 PR5 Noise1|1
38/65 PR5 Noise2|1
38/66 Pink Noise|1
38/67 White Noise|1
39/64 Bomb Wind|2
39/65 Syn.Wind|2
39/66 Vinyl Noise|1
39/67 Noise Snare|2
40/64 Explosion|2
40/65 Pink Bomb|2
## Piano
41/64 Ac.Piano|2
41/65 Bright Piano|2
42/64 E.Piano 1|1
42/65 E.Piano 2|1
42/66 E.Piano 3|2
42/67 E.Piano 4|2
43/64 Org.E.Piano|2
43/65 Noise Piano|2
44/64 Clav.|1
44/65 Ana.Clav.|1
44/66 Digi.Clav.|2
## Organ
45/64 Organ 1|1
45/65 Lp-Hp Organ|2
46/64 Organ 2|1
46/65 Percsv Organ|2
47/64 Slow Organ|2
48/64 Smokey Org.Chrd|2
48/65 Organ Chord|1
49/64 '60s Organ|2
50/64 Dist.Organ|1
51/64 Church Org.1|1
52/64 Organ Loop|1
52/65 LF-Organ|2
## Chromatic Percussion
53/64 Glockenspiel|1
53/65 Vibraphone|1
53/66 Beat Glocken|2
53/67 Marimba|1
54/64 Timpani|1
54/65 Steel Drums|1
55/64 Sqr.Perc.|2
55/65 Juno Bell|2
55/66 MG Perc|1
55/67 Perc.Glass|2
## Bell
56/64 Tubular-bell|1
56/65 Vib. Bell|2
57/64 7th Bells|2
57/65 Ring Bell|1
57/66 Digi.Bell 1|1
57/67 Ring Mod.|1
57/68 Digi.Bell 2|1
57/69 Dirty Bell 1|2
57/70 Dirty Bell 2|2
57/71 Digi.Bell 3|1
## Guitar
58/64 Steel Str.Gt.|1
58/65 12str.Guitar|2
59/64 Jazz Guitar|1
59/65 Clean Guitar|1
59/66 Distortion Gt.|1
59/67 Gt.Harmonics|1
60/64 Acid Guitar 1|2
60/65 Acid Guitar 2|2
60/66 Jazz Steel Guitar|2
60/67 Sitar Guitar|2
60/68 Wah Guitar|1
## Brass Section
62/64 Brass 1|1
62/65 Bright Brass 1|2
62/66 Bright Brass 2|2
63/64 Brass&Strings|2
63/65 SB Brass Sect.|2
63/66 ST Brass Sect.|2
64/64 OB Brass|2
64/65 Hybrid Brs.|2
65/64 4th Brass|2
## Brass/Pipe
66/64 Synth Brass 1|2
66/65 Synth Brass 2|2
66/66 Bright Syn.Brs 1|2
66/67 Bright Syn.Brs 2|2
66/68 Warm Brass 1|2
66/69 Stack Brass 1|2
66/70 Warm Brass 2|2
66/71 Strings Brass|1
66/72 Warm Brass 3|2
66/73 Stack Brass 2|2
67/64 Trumpet|1
67/65 Muted Trumpet|1
67/66 Sax&Trumpet|2
68/64 Alto Sax|1
68/65 Baritone Sax|1
68/66 Bright Sax|2
69/64 Flute|1
70/64 Pan Flute|1
70/65 Afro Flute|2
70/66 Pipe Lead 1|2
70/67 Pipe Lead 2|2
71/64 Shakuhachi|2
## Ethnic
72/64 Sitar 1|1
72/65 Sitar 2|2
73/64 Kalimba|1
74/64 Bagpipe|1
## Hit
76/64 MG Blip 1|1
76/65 Rev.Blip|1
76/66 MG Blip 2|1
76/67 Syn.Perc|1
76/68 Powa|1
76/69 Douby|1
76/70 P-Mod Perc|2
77/64 Bam Hit|1
77/65 Bit Hit|1
77/66 Orch. Hit|1
77/67 BF Hit|1
77/68 Organ Hit|1
77/69 Bim Hit|1
77/70 Dist.Hit|1
77/71 Brass Fall|1
77/72 Strings Hit|2
77/73 Space Frog|1
78/64 Hoo!|1
78/65 Ha!|1
78/66 Afro Feet|2
78/67 Breath 3|1
79/64 Scratch Rwnd|1
79/65 Scratch Push|1
79/66 Scratch Pull|1
80/64 Tape Rewind|1
80/65 Vinyl Stop|1
## SFX
81/64 Starship|2
81/65 Burst Noise|2
81/66 Laser-gun|1
82/64 Seashore|1
82/65 Rain|1
82/66 Thunder|1
82/67 Wind|1
82/68 Stream|2
82/69 Bubble|2
83/64 Bird|2
83/65 Low Bird|2
84/64 Telephone|1
84/65 Gun Shot|1
84/66 Machine-gun|1
85/64 Car-Pass|1
85/65 Car-Crash|2
85/66 Siren|1
85/67 Jetplane|2
85/68 Helicopter|1
86/64 Laughing|1
86/65 Screaming|1
86/66 Punch|1
86/67 Heart Beat|1
86/68 Applause|2
## Drum Percussion
87/64 909 Tom|1
87/65 Synth Tom|1
87/66 808 Tom|1
87/67 Elec. Tom|1
87/68 Ac.Tom|2
87/69 78 Tom|2
88/64 Hi Bongo Mute|1
88/65 Hi Bongo Open|1
88/66 Lo Bongo Mute|1
88/67 Lo Bongo Open|1
89/64 Hi Conga Slap|1
89/65 Hi Conga Mute|1
89/66 Hi Conga Open|1
89/67 Lo Conga Mute|1
89/68 Lo Conga Open|1
89/69 808 Conga|1
90/64 Mute Surdo|1
90/65 Open Surdo|1
91/64 Open Pandeiro|1
91/65 Mute Pandeiro|1
92/64 Mute Cuica|1
92/65 Open Cuica|1
93/64 Timbale|1
94/64 Tablabaya|1
94/65 Udo|1
95/64 Latin Menu *1|1
## Metal Percussion
96/64 Jungle Tamb.|1
96/65 Tambourine|1
96/66 Hit Tamb.|1
96/67 Shake Tamb.|1
96/68 78 Tamb.|1
97/64 Cowbell|1
97/65 808 Cowbell|1
97/66 78 Cowbell|1
98/64 Mute Triangle|1
98/65 Open Triangle|1
99/64 Agogo|1
99/65 78 Metal Beat|1
100/64 Jingle Bell|1
100/65 Bell Tree|1
100/66 Wind-chime|2
## Other Percussion
101/64 Maracas|1
101/65 808 Maracas|1
102/64 Cabasa Up|1
102/65 Cabasa Down|1
103/64 626 Shaker|1
104/64 Short Whistle|1
104/65 Long Whistle|1
105/64 Short Guiro|1
105/65 Long Guiro|1
105/66 78 Guiro|1
106/64 Click Noise|1
107/64 909 Rim Shot|1
107/65 808 Rim Shot|1
107/66 Rim Shot|2
108/64 Hyoshigi|1
108/65 Claves|1
108/66 808 Claves|1
108/67 Wood Block|1
109/64 Vibra-slap|1
## Hi-Hat
110/64 Real CH 1|1
110/65 Real PH 1|1
110/66 Real OH 1|1
110/67 Room CH|1
110/68 Room OH|1
110/69 Real CH 2|2
110/70 Real PH 2|1
110/71 Real OH 2|1
111/64 808 CH|1
111/65 808 OH|1
111/66 78 CH|1
111/67 78 OH|1
111/68 707 CH|1
111/69 707 OH|1
111/70 606 CH|1
111/71 909 CH 1|1
111/72 909 CH 2|1
111/73 909 OH|1
111/74 909 Dist.OH|1
## Cymbal
112/64 909 Crash|1
112/65 808 Cymbal|1
113/64 909 Ride Cym.|1
113/65 Ride Cymbal|1
114/64 Ride Bell|1
115/64 Asian Gong|1
116/64 Reverse Cymbal|1
## Clap
117/64 808 Clap|1
117/65 Finger Snap|1
117/66 Hip Clap|2
118/64 Shake & Light Clap *2|1
118/65 Rap & Real Clap *2|1
118/66 909 & Hard Clap *2|1
118/67 HC2 & 707 Clap *2|1
## Snare Drum(single)
119/64 Funky Ghost|1
119/65 Clap SD|2
119/66 Fat SD|1
119/67 Tight SD|1
120/64 909 SD|2
120/65 808 SD|1
120/66 Elec. SD|1
120/67 80809 SD|2
120/68 Slap|1
120/69 Blip SD|2
## Snare Drum(Kit)
121/64 Rim SD Kit *2|1
121/65 Jngl.SD Kit 1 *2|1
121/66 Jngl.SD Kit 2 *2|1
121/67 Mute SD Kit *2|1
121/68 Funky SD Kit *2|1
121/69 Rap SD Kit *2|1
121/70 Dry SD Kit *2|1
122/64 Brush Tap *2|1
122/65 Brush Slap *2|1
122/66 Brush Swirl *2|1
123/64 909 SD Kit *2|2
123/65 808 SD Kit 1 *2|1
123/66 Hyper SD Kit *2|1
123/67 FX SD Kit *2|1
123/68 808 SD Kit 2 *2|1
123/69 606 SD Kit *2|2
## Bass Drum(Single)
125/64 Blip BD|2
125/65 Cave BD|1
125/66 808 BD 1|2
125/67 808 BD 2|2
125/68 Elec.BD|2
125/69 Afro Feet BD|2
## Bass Drum(Kit)
127/64 Dist.BD Kit *2|2
127/65 Jngl.BD Kit *2|1
127/66 909 BD Kit 1 *2|1
127/67 909 BD Kit 2 *2|1
127/68 909 BD Kit 3 *2|1
127/69 Dry BD Kit *2|1
127/70 606 BD Kit *2|1
`;

// RHYTHM_TEXT: the Rhythm Set List as the manual prints it (pp. 90-95), one line a note: "note mute|set 1|set 2|...",
// a page's sets named by its "@" line; '"' = the same instrument as the set to its left, '-' = no instrument. The
// mute column is the PART button that mutes the instrument (SD, CLP, BD, TOM/PERC, HH, CYM).
const RHYTHM_TEXT = `
@ 1 6
11 SD|909 SD 1|"|"|"|"|"
12 SD|808 SD 4|"|"|"|"|Bamboo Stk.
13 SD|Rim SD 1|808 SD 3|808 SD 3|Dry SD 1|Clp SD 1|Jungle SD 3
14 SD|Hyper SD 1|808 SD 5|808 SD 5|Jungle SD 1|Rim SD 1|Funky SD 1
15 SD|Hyper SD 2|Hyper SD 1|Hyper SD 1|Fat SD|Funky SD 1|Clp SD 1
16 CLP|Finger Snap|"|"|"|"|606 SD 2
17 BD|909 BD 1|"|"|"|"|"
18 BD|Cave BD|"|"|"|"|"
19 BD|808 BD 1|Jungle 808 BD|Jungle 808 BD|808 BD 1|808 BD 1|Heart Beat
20 BD|909 BD 3|909 BD 4|909 BD 4|909 BD 3|909 BD 3|Dry BD 1
21 BD|Blip BD|Blip BD|Blip BD|Dry BD 3|Dry BD 3|Blip BD
22 BD|606 BD 3|Dry BD 2|Dry BD 2|606 BD 1|606 BD 2|Jungle BD 2
23 BD|909 BD 9|909 BD 8|606 BD 3|808 BD 2|606 BD 1|909 BD 7
24 BD|909 BD 1|Elec.BD|606 BD 1|Dry BD 2|Dry BD 2|909 BD 9
25 TOM/PERC|Rim Shot|Rim Shot|Tiny Rim 3|909 Rim Shot|909 Rim Shot|Tiny Rim 4
26 SD|909 SD 3|Elec.SD 1|606 SD 3|Funky Ghost|Fat SD|Tamb.SD 1
27 CLP|Hip Clap 1|Rap Clap 1|HC2 Clap|Hip Clap 1|Real Clap|Rap Clap 2
28 SD|909 SD 1|Elec.SD 2|606 SD 1|Funky SD 2|Tight SD|Jungle SD 4
29 TOM/PERC|78 Lo Tom|Lo Synth Tom|808 Lo Tom|909 Lo Tom 3|909 Lo Tom 3|Lo BambooTom
30 HH|808 CH|Real CH 1|606 CH|Room CH|Real CH 1|808 CH
31 TOM/PERC|78 Mid Tom|Mid Synth Tom|808 Mid Tom|909 Mid Tom 3|909 Mid Tom 3|Mid BambooTom
32 HH|606 CH|707 OH|707 CH|Real PH 2|Real PH 1|707 CH
33 TOM/PERC|78 Hi Tom|Hi Synth Tom|808 Hi Tom|909 Hi Tom 3|909 Hi Tom 3|Hi BambooTom
34 HH|909 Dist.OH|Real OH 2|808 OH|Room OH|Real OH 2|707 OH
35 BD|909 BD 9|808 BD 1|606 BD 3|808 BD 2|808 BD 2|Jungle 808 BD
36 BD|909 BD 1|808 BD 2|606 BD 1|Dry BD 2|Dry BD 2|Jungle BD 1
37 TOM/PERC|909 Rim Shot|808 Rim Shot|808 Rim Shot|Rim Shot|Rim Shot|Tiny Rim 2
38 SD|909 SD 2|808 SD 2|808 SD 1|Dry SD 1|Brush Tap|Jungle SD 2
39 CLP|909 Clap|808 Clap|808 Clap|Real Clap|Brush Slap|Hard Clap
40 SD|909 SD 1|808 SD 1|78 SD|Funky SD 1|Brush Swirl|Jungle SD 1
41 TOM/PERC|909 Lo Tom 1|808 Lo Tom 1|78 Lo Tom 1|Ac.Lo Tom 1|Ac.Lo Tom 1|909 Lo Tom 1
42 HH|909 CH|808 CH|78 CH|Real CH 1|Real CH 2|Real CH 1
43 TOM/PERC|909 Lo Tom 2|808 Lo Tom 2|78 Lo Tom 2|Ac.Lo Tom 2|Ac.Lo Tom 2|909 Lo Tom 2
44 HH|909 CH 2|808 CH|808 CH|Real PH 1|Real PH 2|Jungle Tamb
45 TOM/PERC|909 Mid Tom 1|808 Mid Tom 1|78 Mid Tom 1|Ac.Mid Tom 1|Ac.Mid Tom 1|909 Mid Tom 1
46 HH|909 OH|808 OH|78 OH|Real OH 1|Real OH 2|Room OH
47 TOM/PERC|909 Mid Tom 2|808 Mid Tom 2|78 Mid Tom 2|Ac.Mid Tom 2|Ac.Mid Tom 2|909 Mid Tom 2
48 TOM/PERC|909 Hi Tom 1|808 Hi Tom 1|78 Hi Tom 1|Ac.Hi Tom 1|Ac.Hi Tom 1|909 Hi Tom 1
49 CYM|909 Crash 1|808 Cymbal 1|808 Cymbal 1|909 Crash 1|909 Crash 1|909 Crash 1
50 TOM/PERC|909 Hi Tom 2|808 Hi Tom 2|78 Hi Tom 2|Ac.Hi Tom 2|Ac.Hi Tom 2|909 Hi Tom 2
51 CYM|909 Ride|808 Cymbal 2|808 Cymbal 2|909 Ride|909 Ride|909 Ride
52 CYM|Rev.Cymbal|"|"|"|"|"
53 CYM|Ride Bell|"|"|"|"|Asian Gong
54 CYM|Tambourine|78 Tamb.|78 Tamb.|Hit Tamb.|Tambourine|Hit Tamb.
55 CYM|909 Crash 2|909 Crash 2|909 Crash 2|Shake Tamb.|909 Crash|909 Crash
56 TOM/PERC|Cowbell|808 Cowbell|78 Cowbell|Cowbell|Cowbell|Cowbell
57 CYM|808 Cymbal 1|909 Crash 1|909 Crash 1|909 Crash 2|909 Crash 2|909 Crash 2
58 TOM/PERC|Vibraslap|Vibraslap|808 Cowbell|Vibraslap|Vibraslap|Vibraslap
59 CYM|Ride Cymbal|"|"|"|"|"
60 TOM/PERC|Hi Bongo Open|Elec.Hi Bongo|Elec.Hi Bongo|Hi Bongo Open|"|"
61 TOM/PERC|Lo Bongo Open|Elec.Lo Bongo|Elec.Lo Bongo|Lo Bongo Open|"|"
62 TOM/PERC|Hi Conga Slap|808 Hi Conga|808 Hi Conga|Hi Conga Slap|"|"
63 TOM/PERC|Hi Conga Open|808 Mid Conga|808 Mid Conga|Hi Conga Open|"|"
64 TOM/PERC|Lo Conga Open|808 Lo Conga|808 Lo Conga|Lo Conga Open|"|"
65 TOM/PERC|Hi Timbales|"|"|Hi Timbale|"|"
66 TOM/PERC|Lo Timbales|"|"|Lo Timbale|"|"
67 TOM/PERC|Hi Agogo|"|"|"|"|"
68 TOM/PERC|Lo Agogo|"|"|"|"|"
69 TOM/PERC|Cabasa Up|"|"|Cabasa Down|Cabasa Up|Cabasa Down
70 TOM/PERC|Maracas|808 Maracas|808 Maracas|Cabasa Up|Maracas|Cabasa Up
71 TOM/PERC|Short Whistle|"|"|"|"|"
72 TOM/PERC|Long Whistle|"|"|"|"|"
73 TOM/PERC|Short Guiro|78 Metal Beat|78 Metal Beat|Short Guiro|Short Guiro|Hi Hyoshigi
74 TOM/PERC|Long Guiro|78 Guiro|78 Guiro|Long Guiro|Long Guiro|Lo Hyoshigi
75 TOM/PERC|Claves|808 Claves|808 Claves|Claves|Claves|Claves
76 TOM/PERC|Hi Woodblock|"|"|Mute Pandeiro|Hi Woodblock|Mute Pandeiro
77 TOM/PERC|Lo Woodblock|"|"|Open Pandeiro|Lo Woodblock|Open Pandeiro
78 TOM/PERC|Mute Cuica|"|"|"|"|Tablabaya
79 TOM/PERC|Open Cuica|"|"|"|"|Udo
80 TOM/PERC|Mute Triangle|"|"|"|"|"
81 TOM/PERC|Open Triangle|"|"|"|"|"
82 TOM/PERC|626 Shaker|"|"|"|"|"
83 HIT|Oche.Hit|"|"|"|"|"
84 HIT|Bam Hit|"|"|"|"|"
85 HIT|Bim Hit|"|"|"|"|"
86 HIT|Dist.Hit|"|"|"|"|"
87 HIT|Organ Hit|"|"|"|"|"
88 HIT|Douby|"|"|"|"|"
89 HIT|Strings Hit|"|"|"|"|"
90 HIT|Syn.Perc.|"|"|"|"|"
91 HIT|MG Blip 1|"|"|MG Blip|"|"
92 HIT|Rev.Blip|"|"|"|"|"
93 HIT|Ha!|"|"|"|"|"
94 HIT|Hoo!|"|"|"|"|"
95 OTHERS|Brass Fall|"|"|"|"|"
96 OTHERS|Scratch Push|"|"|"|"|"
97 OTHERS|Scratch Pull|"|"|"|"|"
98 OTHERS|Scratch Rwnd|"|"|"|"|"
99 OTHERS|Tape Rewind|"|"|"|"|"
100 OTHERS|Vinyl Stop|"|"|"|"|"
101 OTHERS|Laughing|"|"|"|"|"
102 OTHERS|Screaming|"|"|"|"|"
103 OTHERS|Car-Pass|"|"|"|"|"
104 OTHERS|Car-Crash|"|"|"|"|"
105 OTHERS|Helicopter|"|"|"|"|"
106 OTHERS|Jetplane|"|"|"|"|"
107 OTHERS|Laser-Gun|"|"|"|"|"
108 OTHERS|Burst Noise|"|"|"|"|"
109 OTHERS|Starship|"|"|"|"|"
110 OTHERS|Analog FX|"|"|"|"|"
111 OTHERS|Bird|"|"|"|"|"
112 OTHERS|Bubble|"|"|"|"|"
113 OTHERS|Wind|"|"|"|"|"
114 OTHERS|Stream|"|"|"|"|"
115 OTHERS|Sea Shore|"|"|"|"|"
116 OTHERS|Thunder|"|"|"|"|"
117 OTHERS|Applause|"|"|"|"|"
118 OTHERS|Explosion|"|"|"|"|"
@ 7 12
11 SD|909 SD 1|"|"|"|"|"
12 SD|808 SD 4|"|"|"|"|"
13 SD|Jungle SD 1|Funky SD 1|Rim SD 2|Funky SD 1|Hard SD 2|Dry SD 2
14 SD|Hyper SD 2|Hyper SD 1|Hard SD 1|Elec.SD|FX SD 2|Jungle SD 1
15 SD|Tiny SD|Tamb.SD 3|Bamboo SD|Hyper SD 3|Jungle SD 1|Clp SD 2
16 CLP|Finger Snap|"|"|"|"|Shake Clap
17 BD|909 BD 1|"|"|"|909 BD 2|909 BD 1
18 BD|Cave BD|"|"|"|Cave BD 2|Cave BD
19 BD|808 BD 1|Jungle 808 BD|Jungle 808 BD|Jungle 808 BD|808 BD 1|808 BD 1
20 BD|Dry BD 1|909 BD 10|Dist.BD 3|909 BD 10|Dry BD 1|909 BD 2
21 BD|Blip BD|"|"|"|Blip BD 2|909 BD 7
22 BD|606 BD 3|606 BD 1|Jungle BD 2|606 BD 3|606 BD 1|606 BD 1
23 BD|909 BD 9|909 BD 9|909 BD 9|Dist.BD 3|909 BD 9|808 BD 2
24 BD|909 BD 7|909 BD 8|909 BD 7|909 BD 5|909 BD 8|Dry BD 2
25 TOM/PERC|Rim Shot|"|"|"|"|909 Rim Shot
26 SD|Funky SD 1|909 SD 3|Hyper SD 3|Noise SD|Funky SD 1|Clp SD 1
27 CLP|Real Clap|HC2 Clap|707 Clap|909 Clap|Shake Clap|Hard Clap
28 SD|Rap SD|909 SD 1|Tamb SD 2|80809 SD|Dry SD 1|Funky SD 1
29 TOM/PERC|808 Lo Tom 1|Tablabaya|Lo Bim Hit|Lo Synth Tom|Ac.Lo Tom|909 Lo Tom
30 HH|808 CH|808 CH|808 CH|707 CH|Real CH 1|Room CH 1
31 TOM/PERC|808 Mid Tom 3|Lo Udo|Mid Bim Hit|Mid Synth Tom|Ac.Mid Tom 1|909 Mid Tom
32 HH|Real PH 1|Room CH 1|707 CH|Room CH|Room CH 1|Real CH 1
33 TOM/PERC|808 Hi Tom 3|Hi Udo|Hi Bim Hit|Hi Synth Tom|Ac.Hi Tom|909 Hi Tom
34 HH|808 OH|909 OH|Room OH|909 OH|Room OH|Room OH
35 BD|909 BD 6|Afro Feet Kick|Dist.BD 2|909 BD 7|606 BD 1|Dry BD 2
36 BD|909 BD 3|909 BD 6|Dist.BD 1|909 BD 8|Cave BD|Dry BD 1
37 TOM/PERC|909 Rim Shot|808 Rim Shot|909 Rim Shot|Dust Rim Shot|808 Rim Shot|Rim Shot
38 SD|909 SD 3|909 SD 2|909 SD 3|Slap|78 SD|Rap SD
39 CLP|909 Clap|707 Clap|Hyper SD 2|808 Clap|Hyper SN 2|Hip Clap 1
40 SD|Clp SD 1|80809 SD|FX SD 1|Blip SD|MG Blip|Hard SD 1
41 TOM/PERC|909 Lo Tom 1|909 Lo Tom 1|Elec.Lo Tom 1|78 Lo Tom 1|78 Lo Tom 1|Ac.Lo Tom 1
42 HH|909 CH|707 CH|909 CH|808 CH|78 CH|Real CH 1
43 TOM/PERC|909 Lo Tom 2|909 Lo Tom 2|Elec.Lo Tom 2|78 Lo Tom 2|78 Lo Tom 2|Ac.Lo Tom 2
44 HH|909 CH 2|Real PH 1|Room CH|Real PH 1|808 CH|Real PH 1
45 TOM/PERC|909 Mid Tom 1|909 Mid Tom 1|Elec.Mid Tom 1|78 Mid Tom 1|78 Mid Tom 1|Ac.Mid Tom 1
46 HH|909 OH|707 OH|909 Dist.OH|808 OH|78 OH|Real OH 1
47 TOM/PERC|909 Mid Tom 2|909 Mid Tom 2|Elec.Mid Tom 2|78 Mid Tom 2|78 Mid Tom 2|Ac.Mid Tom 2
48 TOM/PERC|909 Hi Tom 1|909 Hi Tom 1|Elec.Hi Tom 1|78 Hi Tom 1|78 Hi Tom 1|Ac.Hi Tom 1
49 CYM|909 Crash 1|909 Crash 1|909 Crash 1|909 Crash 1|808 Cymbal 1|909 Crash 1
50 TOM/PERC|909 Hi Tom 2|909 Hi Tom 2|Elec.Hi Tom 2|78 Hi Tom 2|78 Hi Tom 2|Ac.Hi Tom 1
51 CYM|909 Ride|"|"|"|"|"
52 CYM|Rev.Cymbal|"|"|"|"|"
53 CYM|Ride Bell|Asian Gong|Asian Gong|Asian Gong|Asian Gong|Ride Bell
54 CYM|Tambourine|"|"|"|"|Hit Tamb.
55 CYM|909 Crash 2|"|"|"|"|Shake Tamb
56 TOM/PERC|808 Cowbell|"|"|"|"|"
57 CYM|808 Cymbal 1|808 Cymbal 1|909 Crash 3|808 Cymbal 1|909 Crash 1|909 Crash 3
58 TOM/PERC|Vibraslap|Vibraslap|Vibraslap|Dust Box|Vibraslap|Vibraslap
59 CYM|Ride Cymbal|"|"|"|"|"
60 TOM/PERC|Hi Bongo Open|Elec.Hi Bongo|Hi Bongo Open|Elec.Hi Bongo|Elec.Hi Bongo|Hi Bongo Open
61 TOM/PERC|Lo Bongo Open|Elec.Lo Bongo|Lo Bongo Open|Elec.Lo Bongo|Elec.Lo Bongo|Lo Bongo Open
62 TOM/PERC|Hi Conga Slap|808 Hi Conga|Hi Conga Slap|808 Hi Conga|808 Hi Conga|Hi Conga Slap
63 TOM/PERC|Hi Conga Open|808 Mid Conga|Hi Conga Open|808 Mid Conga|808 Mid Conga|Hi Conga Open
64 TOM/PERC|Lo Conga Open|808 Lo Conga|Lo Conga Open|808 Lo Conga|808 Lo Conga|Lo Conga Open
65 TOM/PERC|Hi Timbales|"|"|"|"|"
66 TOM/PERC|Lo Timbales|"|"|"|"|"
67 TOM/PERC|Hi Agogo|"|"|"|"|"
68 TOM/PERC|Lo Agogo|"|"|"|"|"
69 TOM/PERC|Cabasa Up|"|"|"|"|Cabasa Down
70 TOM/PERC|Cabasa Up|Maracas|Maracas|Maracas|Maracas|Cabasa Up
71 TOM/PERC|Short Whistle|"|"|"|"|"
72 TOM/PERC|Long Whistle|"|"|"|"|"
73 TOM/PERC|Mute Surdo|78 Metal Beat|Short Guiro|78 Metal Beat|78 Metal Beat|Short Guiro
74 TOM/PERC|Open Surdo|78 Guiro|Long Guiro|78 Guiro|78 Guiro|Long Guiro
75 TOM/PERC|Claves|808 Claves|808 Claves|808 Claves|808 Claves|Claves
76 TOM/PERC|Mute Pandeiro|Hi Hyoshigi|"|"|"|Mute Pandeiro
77 TOM/PERC|Open Pandeiro|Lo Hyoshigi|"|"|"|Open Pandeiro
78 TOM/PERC|Mute Cuica|"|"|"|"|"
79 TOM/PERC|Open Cuica|"|"|"|"|"
80 TOM/PERC|Mute Triangle|"|"|"|"|"
81 TOM/PERC|Open Triangle|"|"|"|"|"
82 TOM/PERC|626 Shaker|"|"|"|"|"
83 HIT|Oche.Hit|"|"|"|"|"
84 HIT|Bam Hit|"|"|"|"|"
85 HIT|Bim Hit|"|"|"|"|"
86 HIT|Dist Hit|"|"|"|"|"
87 HIT|Organ Hit|"|"|"|"|"
88 HIT|Douby|"|"|"|"|"
89 HIT|Strings Hit|"|"|"|"|"
90 HIT|Syn.Perc.|"|"|"|"|"
91 HIT|MG Blip|"|"|"|"|"
92 HIT|Rev.Blip|"|"|"|"|"
93 HIT|Ha!|"|"|"|"|"
94 HIT|Hoo!|"|"|"|"|"
95 OTHERS|Brass Fall|"|"|"|"|"
96 OTHERS|Scratch Push|"|"|"|"|"
97 OTHERS|Scratch Pull|"|"|"|"|"
98 OTHERS|Scratch Rwnd|"|"|"|"|"
99 OTHERS|Tape Rewind|"|"|"|"|"
100 OTHERS|Vinyl Stop|"|"|"|"|"
101 OTHERS|Laughing|"|"|"|"|"
102 OTHERS|Screaming|"|"|"|"|"
103 OTHERS|Car-Pass|"|"|"|"|"
104 OTHERS|Car-Crash|"|"|"|"|"
105 OTHERS|Helicopter|"|"|"|"|"
106 OTHERS|Jetplane|"|"|"|"|"
107 OTHERS|Laser-Gun|"|"|"|"|"
108 OTHERS|Burst Noise|"|"|"|"|"
109 OTHERS|Starship|"|"|"|"|"
110 OTHERS|Analog FX|"|"|"|"|"
111 OTHERS|Bird|"|"|"|"|"
112 OTHERS|Bubble|"|"|"|"|"
113 OTHERS|Wind|"|"|"|"|"
114 OTHERS|Stream|"|"|"|"|"
115 OTHERS|Sea Shore|"|"|"|"|"
116 OTHERS|Thunder|"|"|"|"|"
117 OTHERS|Applause|"|"|"|"|"
118 OTHERS|Explosion|"|"|"|"|"
`;

// The preset patterns (Preset Pattern List, pp. 94-97): banks A-C the patterns (133), E-i the RPS phrases (211). Runs:
// "bank: name first..last" (a numbered run) or "bank: Category / type, type..." (one entry a type).
const PRESET_TEXT = `
A Goa Trance Pattern 1..22
A Goa Trance Break Pattern 1..6
A Trance Pattern 1..17
A Trance Break Pattern 1..5
B Techno Pattern 1..8
B House Pattern 1..20
B House Break Pattern 1..2
B Hip Hop Pattern 1..6
B Jazz Funk Pattern 1..6
B Jungle Pattern 1..8
C Jungle Pattern 9..19
C Jungle Break Pattern 1..7
C Trip Hop Pattern 1..10
C Trip Hop Break Pattern 1..3
C Salsa Pattern
C Samba Pattern
E Goa Trance / Drums Pattern, Sound Effects, Shaker, Taiko, Sound Effects, Drums Pattern, Drums Pattern, Drums Pattern, Ostinato, Drums Pattern, Bass Line, Sound Effects, Drums Pattern, Drums Fill in, Drums Fill in, Drums Pattern, Cymbal Pattern, Voice, Drums Fill in, Drums Pattern, Phrase, Bass Line
E Hip Hop / Bass Line, EP Chords, Sound Effects, Drums Pattern, Drums Fill in
E House / Drums Fill in, Drums Pattern, Bass Line, Drums Fill in, Drums Pattern, Tambourin Pattern, Clavi Pattern, Bass Line, Drums Fill in, Drums Pattern, Clarinet Riff, Horn Kick, Horn Kick, Bass Line, Drums Pattern, Riff, Clavi Phrase, Bass Line, Drums Fill in, Drums Pattern, Hit, Hit, Piano Riff
F House / Piano Riff, Drums Pattern, Hit, Horn Kick, Horn Kick, Bass Line, Drums Pattern, Snare Roll, Horn Kick, Bass Line, Riff, Riff, Bass Line, Bass Line, Bass Line, Drums Pattern, Bass Line, Line, EP Chords, Perc Pattern, Drums Fill in, Drums Pattern, Bass Line, EP Line, Drums Pattern, Drums Fill in, Clavi Line, El Drums Fill in, Drums Pattern, Drums Pattern, Guitar Strum, Bass Line, EP Chords, Bass Line, Piano Chords, Synth Line, Tambourin Pattern, Drums Pattern, EP Chords, EP Chords, Bass Line, Horn Kick, Drums Pattern, Drums Fill in
F Jungle / Synth Riff, Drums Fill in, Synth Riff, Snare Roll, Synth Riff, Drums Fill in
G Jungle / Drums Pattern, Drums Fill in, Drums Fill in, Drums Pattern, Drums Pattern, Pizz Riff, Drums Pattern, Drums Pattern, Snare Roll, Drums Fill in, Sound Effects, Hit, Drums Pattern, Oboe Riff, Thunder Hit, Drums Fill in, Bass Line, SE, SE, Drums Pattern, Drums Pattern, Snare Roll, Drums Pattern, Snare, Drums Pattern, Drums Fill in, Tabla, SE, Tom Echo, Bass Line, Bass Line, Melody Line, Organ Chord, Horn Kicks, Drums Pattern, Drums Fill in, Drums Pattern, Synth Line, Cymbal, Drums Pattern, Drums Fill in
G Salsa / Bass Line, Montuno, Horn Kick, Horn Kick, Flute Riff, Maracas, Perc Pattern
G Trip Hop / Drums Fill in, SE
H Trip Hop / Screem, Wah Wah Guit, Drums Pattern, Perc Fill in, BD Pattern, EP Phrase, Sound Effects, Drums Pattern, Perc Fill in, Wah Wah Guit, Drums Fill in, Bass Line, Drums Pattern, Drums Fill in, Disc Noise, Drums Pattern, Scratch, Drums Pattern, Perc Pattern, Drums Fill in, Drums Pattern, Drums Fill in, Drums Fill in, Drums Pattern, Drums Pattern, Drums Fill in, Drums Pattern, Drums Fill in, Ostinato, Bass Line, Drums Pattern, Drums Fill in, Sound Effects, Bass Line, Drums Pattern, Bass Line, Perc Pattern, Synth chord, Drums Pattern, Synth Riff, Drums Pattern, Perc Fill in, Bass Line, Drums Pattern, Drums Pattern, Bass Line /Pitch, Sound Effects /Porta, Riff, Drums Pattern, Tom Roll
i Trip Hop / Bass Line, Drums Pattern, Drums Pattern, Sound Effects, Sound Effects, Sound Effects, Drums Fill in, Drums Pattern, Sound Effects, Punch, Sound Effects
`;

// The rhythm sets (Rhythm Set List): number, name, the program change that selects it on a rhythm part, the 3-character
// text the MC-303's display shows for it (its OS's kit texts), and the manual's column for its instruments.
export const RHYTHM_SETS = [
  [1, 'TR909 Set', 1, '909'], [2, 'TR808&Elec.Set', 9, '808'], [3, 'CR78&TR606 Set', 17, 'C78'], [4, 'Jazz Set', 25, 'JA2'],
  [5, 'Brush Set', 26, 'br5'], [6, 'Jungle Set', 33, 'JGL'], [7, 'House Set', 41, 'HU5'], [8, 'Techno Set1', 49, 'tC1'],
  [9, 'Techno Set2', 57, 'tC2'], [10, 'Techno Set3', 65, 'tC3'], [11, 'Abstract Set', 73, 'Abt'], [12, 'HipHop Set', 81, 'HiP'],
].map(([n, name, pc, text]) => ({ n, name, pc, text }));

// The manual's misprints, corrected from the OS (prog103.bin 064000h: the first tone index of each program number,
// 0FFFFh = none; the tone records' own names, e.g. "LoCongaMute" at 05589Ah): Church Org.1 is PC 51 (printed 50), Lo
// Conga Mute 89/67 (printed "Hi Conga Mute"), 808 Conga 89/69 (printed 89/70), Open Cuica PC 92 (printed 91). Every
// tone's place in that table equals its place in this list (tests/roland-mc303.test.js).

/** The 448 tones: [{ bank (1-29), bankName, index (1-), pc (1-128), cc0, name, voices }] in the Tone List's order. */
export const TONES = (() => {
  const out = [];
  let bank = 0, bankName = '', index = 0;
  for (const line of TONE_TEXT.split('\n')) {
    if (!line.trim()) continue;
    if (line.startsWith('## ')) { bank++; bankName = line.slice(3); index = 0; continue; }
    const [, pc, cc0, name, voices] = line.match(/^(\d+)\/(\d+) (.+)\|(\d*)$/);
    out.push({ bank, bankName, index: ++index, pc: Number(pc), cc0: Number(cc0), name, voices: Number(voices) || 1 });
  }
  return out;
})();

/** The tone a part holds (40 1x 00: CC#0 value, program change 0-127), or null. */
export const toneAt = (cc0, pc0) => TONES.find((t) => t.cc0 === cc0 && t.pc === pc0 + 1) ?? null;
/** The display text of a tone: bank-number, as the MC-303 shows it (e.g. 02-15), and its name. */
export const toneLabel = (t) => `${String(t.bank).padStart(2, '0')}-${String(t.index).padStart(2, '0')} ${t.name}`;

/** Each rhythm set's instruments: [{ note, mute, sound }] (the manual's Rhythm Set List). */
export const RHYTHM_MAPS = (() => {
  const maps = RHYTHM_SETS.map(() => []);
  let first = 1;
  for (const line of RHYTHM_TEXT.split('\n')) {
    if (!line.trim()) continue;
    if (line.startsWith('@')) { first = Number(line.split(' ')[1]); continue; }
    const [head, ...cols] = line.split('|');
    const [note, mute] = head.split(' ');
    let prev = null;
    cols.forEach((c, i) => {
      const sound = c === '"' ? prev : c;
      prev = sound;
      if (sound && sound !== '-') maps[first - 1 + i].push({ note: Number(note), mute, sound });
    });
  }
  return maps;
})();

/** The rhythm set a rhythm part's tone selects (its program change; any bank), or null. */
export const rhythmSetOf = (pc0) => RHYTHM_SETS.find((s) => s.pc === pc0 + 1) ?? null;

/** The preset patterns: [{ bank: 'A'..'i', n (1-), name, kind: 'pattern' | 'rps' }]. */
export const PRESETS = (() => {
  const out = [];
  const count = {};
  for (const line of PRESET_TEXT.split('\n')) {
    if (!line.trim()) continue;
    const bank = line[0];
    const rest = line.slice(2);
    const add = (name) => { count[bank] = (count[bank] ?? 0) + 1; out.push({ bank, n: count[bank], name, kind: 'ABC'.includes(bank) ? 'pattern' : 'rps' }); };
    const run = rest.match(/^(.+) (\d+)\.\.(\d+)$/);
    if (run) { for (let i = Number(run[2]); i <= Number(run[3]); i++) add(`${run[1]} ${i}`); continue; }
    const cat = rest.match(/^(.+?) \/ (.+)$/);
    if (cat) { for (const t of cat[2].split(', ')) add(`${cat[1]} ${t}`); continue; }
    add(rest);
  }
  return out;
})();
export const presetLabel = (p) => `${p.bank}-${String(p.n).padStart(2, '0')} ${p.name}`;
