// The patch of the Roland VG-88 (version 2) from Roland's MIDI Implementation 2.00 (1 October 2002), read out of the document by a script:
// one line a setting. docs/devices/roland-vg88.md

/** offset, bytes, lowest, highest, type it belongs to (-1: always), section, card, label, values (see roland-vg88-model.js) */
export const ROWS = `
0,2,0,63,0,guitar,Pickup,Rear pickup position,@Pickup_Position
2,2,0,126,0,guitar,Pickup,Rear pickup angle,@Pickup_Angle
4,2,0,63,0,guitar,Pickup,Front pickup position,@Pickup_Position
6,2,0,126,0,guitar,Pickup,Front pickup angle,@Pickup_Angle
8,2,0,10,0,guitar,Pickup,Model,@Pickup_Model
10,2,0,4,0,guitar,Pickup,Pickup,@Pickup_Pickup
12,2,0,100,0,guitar,Pickup,Tone,s50
14,2,0,100,0,guitar,Pickup,Level,n
16,2,0,1,0,guitar,Pickup,Phase,IN|OUT
18,2,0,3,0,guitar,Pickup,Rear pickup type,@Pickup_Type
20,2,0,3,0,guitar,Pickup,Front pickup type,@Pickup_Type
24,2,0,1,0,guitar,Pitch shift,Mode,SHIFT|HARMO
26,2,0,48,0,guitar,Pitch shift,Shift 1,s24
28,2,0,48,0,guitar,Pitch shift,Shift 2,s24
30,2,0,48,0,guitar,Pitch shift,Shift 3,s24
32,2,0,48,0,guitar,Pitch shift,Shift 4,s24
34,2,0,48,0,guitar,Pitch shift,Shift 5,s24
36,2,0,48,0,guitar,Pitch shift,Shift 6,s24
38,2,0,100,0,guitar,Pitch shift,Fine 1,s50
40,2,0,100,0,guitar,Pitch shift,Fine 2,s50
42,2,0,100,0,guitar,Pitch shift,Fine 3,s50
44,2,0,100,0,guitar,Pitch shift,Fine 4,s50
46,2,0,100,0,guitar,Pitch shift,Fine 5,s50
48,2,0,100,0,guitar,Pitch shift,Fine 6,s50
50,2,0,100,0,guitar,Pitch shift,Effect level 1,n
52,2,0,100,0,guitar,Pitch shift,Effect level 2,n
54,2,0,100,0,guitar,Pitch shift,Effect level 3,n
56,2,0,100,0,guitar,Pitch shift,Effect level 4,n
58,2,0,100,0,guitar,Pitch shift,Effect level 5,n
60,2,0,100,0,guitar,Pitch shift,Effect level 6,n
62,2,0,100,0,guitar,Pitch shift,Direct level 1,n
64,2,0,100,0,guitar,Pitch shift,Direct level 2,n
66,2,0,100,0,guitar,Pitch shift,Direct level 3,n
68,2,0,100,0,guitar,Pitch shift,Direct level 4,n
70,2,0,100,0,guitar,Pitch shift,Direct level 5,n
72,2,0,100,0,guitar,Pitch shift,Direct level 6,n
74,2,0,28,0,guitar,Pitch shift,Harmony 1,@VariGT_Harm
76,2,0,28,0,guitar,Pitch shift,Harmony 2,@VariGT_Harm
78,2,0,28,0,guitar,Pitch shift,Harmony 3,@VariGT_Harm
80,2,0,28,0,guitar,Pitch shift,Harmony 4,@VariGT_Harm
82,2,0,28,0,guitar,Pitch shift,Harmony 5,@VariGT_Harm
84,2,0,28,0,guitar,Pitch shift,Harmony 6,@VariGT_Harm
88,2,0,100,0,guitar,Body,Attack,n
90,2,0,100,0,guitar,Body,Body,n
92,2,0,10,0,guitar,Body,Low cut,@Low_Cut_2
94,2,0,100,0,guitar,Body,Level,n
96,2,0,4,0,guitar,Body,Body type,@Body_Type
98,2,0,100,0,guitar,Body,Resonance,n
100,2,0,100,0,guitar,Body,Size,s50
104,2,0,1,0,guitar,Body,On,OFF|ON
0,2,0,100,1,guitar,Pickup,Tone,s50
2,2,0,100,1,guitar,Pickup,Level,n
4,2,0,1,1,guitar,Pickup,Type,PIEZO|MIC
8,2,0,100,1,guitar,Body,Attack,n
10,2,0,100,1,guitar,Body,Body,n
12,2,0,10,1,guitar,Body,Low cut,@Low_Cut_2
14,2,0,100,1,guitar,Body,Level,n
16,2,0,4,1,guitar,Body,Body type,@Body_Type
18,2,0,100,1,guitar,Body,Resonance,n
20,2,0,100,1,guitar,Body,Size,s50
0,2,0,100,2,guitar,Body,Level,n
2,2,0,10,2,guitar,Body,Bottom,n
4,2,0,10,2,guitar,Body,Resonance,n
6,2,0,100,2,guitar,Body,Size,s50
0,2,0,63,3,guitar,Pickup,Rear pickup position,@Pickup_Position
2,2,0,126,3,guitar,Pickup,Rear pickup angle,@Pickup_Angle
4,2,0,63,3,guitar,Pickup,Front pickup position,@Pickup_Position
6,2,0,126,3,guitar,Pickup,Front pickup angle,@Pickup_Angle
8,2,0,10,3,guitar,Pickup,Model,@Pickup_Model
10,2,0,4,3,guitar,Pickup,Pickup,@Pickup_Pickup
12,2,0,100,3,guitar,Pickup,Tone,s50
14,2,0,100,3,guitar,Pickup,Level,n
16,2,0,1,3,guitar,Pickup,Phase,IN|OUT
18,2,0,3,3,guitar,Pickup,Rear pickup type,@Pickup_Type
20,2,0,3,3,guitar,Pickup,Front pickup type,@Pickup_Type
24,2,0,6,3,guitar,Tune,Type,OPEN-D|OPEN-E|OPEN-G|OPEN-A|DROP-D|NASH-VILLE|USER
26,2,0,48,3,guitar,Tune,Shift 1,s24
28,2,0,48,3,guitar,Tune,Shift 2,s24
30,2,0,48,3,guitar,Tune,Shift 3,s24
32,2,0,48,3,guitar,Tune,Shift 4,s24
34,2,0,48,3,guitar,Tune,Shift 5,s24
36,2,0,48,3,guitar,Tune,Shift 6,s24
40,2,0,100,3,guitar,Body,Attack,n
42,2,0,100,3,guitar,Body,Body,n
44,2,0,10,3,guitar,Body,Low cut,@Low_Cut_2
46,2,0,100,3,guitar,Body,Level,n
48,2,0,4,3,guitar,Body,Body type,@Body_Type
50,2,0,100,3,guitar,Body,Resonance,n
52,2,0,100,3,guitar,Body,Size,s50
56,2,0,1,3,guitar,Body,On,OFF|ON
0,2,0,63,4,guitar,Pickup,Rear pickup position,@Pickup_Position
2,2,0,126,4,guitar,Pickup,Rear pickup angle,@Pickup_Angle
4,2,0,63,4,guitar,Pickup,Front pickup position,@Pickup_Position
6,2,0,126,4,guitar,Pickup,Front pickup angle,@Pickup_Angle
8,2,0,10,4,guitar,Pickup,Model,@Pickup_Model
10,2,0,4,4,guitar,Pickup,Pickup,@Pickup_Pickup
12,2,0,100,4,guitar,Pickup,Tone,s50
14,2,0,100,4,guitar,Pickup,Level,n
16,2,0,1,4,guitar,Pickup,Phase,IN|OUT
18,2,0,3,4,guitar,Pickup,Rear pickup type,@Pickup_Type
20,2,0,3,4,guitar,Pickup,Front pickup type,@Pickup_Type
24,2,0,100,4,guitar,Detune,Detune,n
32,2,0,100,4,guitar,Body,Attack,n
34,2,0,100,4,guitar,Body,Body,n
36,2,0,10,4,guitar,Body,Low cut,@Low_Cut_2
38,2,0,100,4,guitar,Body,Level,n
40,2,0,4,4,guitar,Body,Body type,@Body_Type
42,2,0,100,4,guitar,Body,Resonance,n
44,2,0,100,4,guitar,Body,Size,s50
48,2,0,1,4,guitar,Body,On,OFF|ON
0,2,0,63,5,guitar,Pickup,Rear pickup position,@Pickup_Position
2,2,0,126,5,guitar,Pickup,Rear pickup angle,@Pickup_Angle
4,2,0,63,5,guitar,Pickup,Front pickup position,@Pickup_Position
6,2,0,126,5,guitar,Pickup,Front pickup angle,@Pickup_Angle
8,2,0,10,5,guitar,Pickup,Model,@Pickup_Model
10,2,0,4,5,guitar,Pickup,Pickup,@Pickup_Pickup
12,2,0,100,5,guitar,Pickup,Tone,s50
14,2,0,100,5,guitar,Pickup,Level,n
16,2,0,1,5,guitar,Pickup,Phase,IN|OUT
18,2,0,3,5,guitar,Pickup,Rear pickup type,@Pickup_Type
20,2,0,3,5,guitar,Pickup,Front pickup type,@Pickup_Type
24,4,0,4800,5,guitar,Pedal shift,Pitch,@pd
28,2,0,1,5,guitar,Pedal shift,String 1,OFF|ON
30,2,0,1,5,guitar,Pedal shift,String 2,OFF|ON
32,2,0,1,5,guitar,Pedal shift,String 3,OFF|ON
34,2,0,1,5,guitar,Pedal shift,String 4,OFF|ON
36,2,0,1,5,guitar,Pedal shift,String 5,OFF|ON
38,2,0,1,5,guitar,Pedal shift,String 6,OFF|ON
40,2,0,100,5,guitar,Body,Attack,n
42,2,0,100,5,guitar,Body,Body,n
44,2,0,10,5,guitar,Body,Low cut,@Low_Cut_2
46,2,0,100,5,guitar,Body,Level,n
48,2,0,4,5,guitar,Body,Body type,@Body_Type
50,2,0,100,5,guitar,Body,Resonance,n
52,2,0,100,5,guitar,Body,Size,s50
56,2,0,1,5,guitar,Body,On,OFF|ON
0,2,0,63,6,guitar,Pickup,Rear pickup position,@Pickup_Position
2,2,0,126,6,guitar,Pickup,Rear pickup angle,@Pickup_Angle
4,2,0,63,6,guitar,Pickup,Front pickup position,@Pickup_Position
6,2,0,126,6,guitar,Pickup,Front pickup angle,@Pickup_Angle
8,2,0,10,6,guitar,Pickup,Model,@Pickup_Model
10,2,0,4,6,guitar,Pickup,Pickup,@Pickup_Pickup
12,2,0,100,6,guitar,Pickup,Tone,s50
14,2,0,100,6,guitar,Pickup,Level,n
16,2,0,1,6,guitar,Pickup,Phase,IN|OUT
18,2,0,3,6,guitar,Pickup,Rear pickup type,@Pickup_Type
20,2,0,3,6,guitar,Pickup,Front pickup type,@Pickup_Type
24,2,0,4,6,guitar,Distortion,Mode,CLA OD|TURBO OD|DS1|DS2|FUZZ
26,2,0,100,6,guitar,Distortion,Drive,n
28,2,0,9,6,guitar,Distortion,High cut,@High_Cut
30,2,0,100,6,guitar,Distortion,Level,n
32,2,0,100,6,guitar,Distortion,Poly balance,n
34,2,0,100,6,guitar,Distortion,Drive balance,n
40,2,0,1,6,guitar,Distortion,On,OFF|ON
0,2,0,63,7,guitar,Pickup,Rear pickup position,@Pickup_Position
2,2,0,126,7,guitar,Pickup,Rear pickup angle,@Pickup_Angle
4,2,0,63,7,guitar,Pickup,Front pickup position,@Pickup_Position
6,2,0,126,7,guitar,Pickup,Front pickup angle,@Pickup_Angle
8,2,0,10,7,guitar,Pickup,Model,@Pickup_Model
10,2,0,4,7,guitar,Pickup,Pickup,@Pickup_Pickup
12,2,0,100,7,guitar,Pickup,Tone,s50
14,2,0,100,7,guitar,Pickup,Level,n
16,2,0,1,7,guitar,Pickup,Phase,IN|OUT
18,2,0,3,7,guitar,Pickup,Rear pickup type,@Pickup_Type
20,2,0,3,7,guitar,Pickup,Front pickup type,@Pickup_Type
24,2,0,1,7,guitar,Compressor,Mode,COMP|LIMITER
26,2,0,100,7,guitar,Compressor,Sustain,n
28,2,0,100,7,guitar,Compressor,Attack,n
30,2,0,100,7,guitar,Compressor,Tone,s50
32,2,0,100,7,guitar,Compressor,Level,n
34,2,0,100,7,guitar,Compressor,Compressor balance,n
36,2,0,100,7,guitar,Compressor,Threshold,n
38,2,0,100,7,guitar,Compressor,Release,n
40,2,0,1,7,guitar,Compressor,On,OFF|ON
0,2,0,63,8,guitar,Pickup,Rear pickup position,@Pickup_Position
2,2,0,126,8,guitar,Pickup,Rear pickup angle,@Pickup_Angle
4,2,0,63,8,guitar,Pickup,Front pickup position,@Pickup_Position
6,2,0,126,8,guitar,Pickup,Front pickup angle,@Pickup_Angle
8,2,0,10,8,guitar,Pickup,Model,@Pickup_Model
10,2,0,4,8,guitar,Pickup,Pickup,@Pickup_Pickup
12,2,0,100,8,guitar,Pickup,Tone,s50
14,2,0,100,8,guitar,Pickup,Level,n
16,2,0,1,8,guitar,Pickup,Phase,IN|OUT
18,2,0,3,8,guitar,Pickup,Rear pickup type,@Pickup_Type
20,2,0,3,8,guitar,Pickup,Front pickup type,@Pickup_Type
24,2,0,100,8,guitar,Octave,1 octave down 1,n
26,2,0,100,8,guitar,Octave,1 octave down 2,n
28,2,0,100,8,guitar,Octave,1 octave down 3,n
30,2,0,100,8,guitar,Octave,1 octave down 4,n
32,2,0,100,8,guitar,Octave,1 octave down 5,n
34,2,0,100,8,guitar,Octave,1 octave down 6,n
36,2,0,100,8,guitar,Octave,2 octaves down 1,n
38,2,0,100,8,guitar,Octave,2 octaves down 2,n
40,2,0,100,8,guitar,Octave,2 octaves down 3,n
42,2,0,100,8,guitar,Octave,2 octaves down 4,n
44,2,0,100,8,guitar,Octave,2 octaves down 5,n
46,2,0,100,8,guitar,Octave,2 octaves down 6,n
48,2,0,100,8,guitar,Octave,Direct 1,n
50,2,0,100,8,guitar,Octave,Direct 2,n
52,2,0,100,8,guitar,Octave,Direct 3,n
54,2,0,100,8,guitar,Octave,Direct 4,n
56,2,0,100,8,guitar,Octave,Direct 5,n
58,2,0,100,8,guitar,Octave,Direct 6,n
64,2,0,1,8,guitar,Octave,On,OFF|ON
0,2,0,63,9,guitar,Pickup,Rear pickup position,@Pickup_Position
2,2,0,126,9,guitar,Pickup,Rear pickup angle,@Pickup_Angle
4,2,0,63,9,guitar,Pickup,Front pickup position,@Pickup_Position
6,2,0,126,9,guitar,Pickup,Front pickup angle,@Pickup_Angle
8,2,0,10,9,guitar,Pickup,Model,@Pickup_Model
10,2,0,4,9,guitar,Pickup,Pickup,@Pickup_Pickup
12,2,0,100,9,guitar,Pickup,Tone,s50
14,2,0,100,9,guitar,Pickup,Level,n
16,2,0,1,9,guitar,Pickup,Phase,IN|OUT
18,2,0,3,9,guitar,Pickup,Rear pickup type,@Pickup_Type
20,2,0,3,9,guitar,Pickup,Front pickup type,@Pickup_Type
24,2,0,100,9,guitar,Slow gear,Rise time,n
26,2,0,100,9,guitar,Slow gear,Sensitivity,n
28,2,0,1,9,guitar,Slow gear,On,OFF|ON
0,2,0,100,10,guitar,Filter,Cutoff,n
2,2,0,100,10,guitar,Filter,Resonance,n
4,2,0,100,10,guitar,Filter,Touch sensitivity,n
8,2,0,100,10,guitar,Bend,Bend,n
10,2,0,100,10,guitar,Bend,Bend Q,n
12,2,0,100,10,guitar,Common,Sustain,n
0,2,0,100,11,guitar,Filter,Cutoff,n
2,2,0,100,11,guitar,Filter,Resonance,n
4,2,0,100,11,guitar,Filter,Touch sensitivity,n
8,2,0,100,11,guitar,Glide,Glide sensitivity,n
10,2,0,100,11,guitar,Glide,Glide time,n
12,2,0,100,11,guitar,Common,Sustain,n
0,2,0,100,12,guitar,Filter,Cutoff,n
2,2,0,100,12,guitar,Filter,Resonance,n
4,2,0,100,12,guitar,Filter,Touch sensitivity,n
6,2,0,100,12,guitar,Filter,Decay,n
8,2,0,100,12,guitar,Common,Color,n
0,2,0,100,13,guitar,Filter,Cutoff,n
2,2,0,100,13,guitar,Filter,Resonance,n
4,2,0,100,13,guitar,Filter,Touch sensitivity,n
8,2,0,100,13,guitar,Bend,Bend,n
10,2,0,100,13,guitar,Bend,Bend Q,n
12,2,0,100,13,guitar,Common,Sustain,n
0,2,0,100,14,guitar,Filter,Cutoff,n
2,2,0,100,14,guitar,Filter,Resonance,n
4,2,0,100,14,guitar,Filter,Touch sensitivity,n
8,2,0,100,14,guitar,Common,Color,n
10,2,0,100,14,guitar,Common,Sustain,n
0,2,0,100,15,guitar,Filter,Cutoff,n
2,2,0,100,15,guitar,Filter,Resonance,n
4,2,0,100,15,guitar,Filter,Touch sensitivity,n
8,2,0,100,15,guitar,Modulation,Depth,n
10,2,0,100,15,guitar,Modulation,Rate,n
12,2,0,100,15,guitar,Common,Sustain,n
0,2,0,100,16,guitar,Modulation,Length,n
2,2,0,100,16,guitar,Modulation,Attack tune,n
4,2,0,100,16,guitar,Modulation,Level,n
6,2,0,100,16,guitar,Modulation,Attack depth,n
8,2,0,100,16,guitar,Color,Body level,n
10,2,0,100,16,guitar,Common,Sustain,n
0,2,0,100,17,guitar,Drawbar,4',n
2,2,0,100,17,guitar,Drawbar,8',n
4,2,0,100,17,guitar,Drawbar,16',n
8,2,0,100,17,guitar,Common,Sustain,n
0,2,0,100,18,guitar,Filter,Cutoff,n
2,2,0,100,18,guitar,Filter,Resonance,n
4,2,0,100,18,guitar,Filter,Touch sensitivity,n
8,2,0,100,18,guitar,Common,Sustain,n
0,2,0,100,19,guitar,Nylon,Attack,n
2,2,0,100,19,guitar,Nylon,Body,n
4,2,0,100,19,guitar,Nylon,Tone,s50
6,2,0,100,19,guitar,Nylon,Level,n
0,2,0,3,20,guitar,Sitar,Pickup,FRONT|F+R|REAR|PIEZO
2,2,0,100,20,guitar,Sitar,Body,n
4,2,0,100,20,guitar,Sitar,Sensitivity,n
6,2,0,100,20,guitar,Sitar,Tone,s50
8,2,0,100,20,guitar,Sitar,Level,n
10,2,0,100,20,guitar,Sitar,Color,n
12,2,0,100,20,guitar,Sitar,Decay,n
14,2,0,100,20,guitar,Sitar,Buzz,n
16,2,0,100,20,guitar,Sitar,Attack level,n
0,2,0,1,21,guitar,Wave,Shape,SAW|SQUARE
2,2,0,100,21,guitar,Wave,Sensitivity,n
4,2,0,100,21,guitar,Wave,Attack,n
6,2,0,100,21,guitar,Wave,Decay,n
8,2,0,100,21,guitar,Wave,Level,n
10,2,0,100,21,guitar,Wave,Cutoff,n
12,2,0,100,21,guitar,Wave,Resonance,n
14,2,0,1,21,guitar,Wave,Filter slope,-12dB|-24dB
16,2,0,100,21,guitar,Wave,Filter attack,n
18,2,0,100,21,guitar,Wave,Filter decay,n
20,2,0,100,21,guitar,Wave,Filter depth,s50
112,2,0,40,-1,guitar,Guitar EQ,Level,dB
114,2,0,40,-1,guitar,Guitar EQ,Low mid gain,dB
116,2,0,40,-1,guitar,Guitar EQ,Low gain,dB
118,2,0,40,-1,guitar,Guitar EQ,High gain,dB
120,2,0,40,-1,guitar,Guitar EQ,High mid gain,dB
122,2,0,20,-1,guitar,Guitar EQ,Low mid frequency,@EQ_Mid_f
124,2,0,5,-1,guitar,Guitar EQ,Low mid Q,@EQ_Mid_Q
126,2,0,20,-1,guitar,Guitar EQ,High mid frequency,@EQ_Mid_f
128,2,0,5,-1,guitar,Guitar EQ,High mid Q,@EQ_Mid_Q
136,2,0,100,-1,guitar,String pan,String 1,pan
138,2,0,100,-1,guitar,String pan,String 2,pan
140,2,0,100,-1,guitar,String pan,String 3,pan
142,2,0,100,-1,guitar,String pan,String 4,pan
144,2,0,100,-1,guitar,String pan,String 5,pan
146,2,0,100,-1,guitar,String pan,String 6,pan
152,2,0,100,-1,guitar,Mixer,Balance,bal
154,2,0,1,-1,guitar,Mixer,Pickup polarity,NORMAL|INVERT
156,2,0,100,-1,guitar,Mixer,Level,n
160,2,0,1,-1,guitar,Guitar EQ,On,OFF|ON
162,2,0,21,-1,guitar,COSM guitar,Type,VARI GT|ACOUSTIC|NYLON STRINGS|OPEN TUNE|12STRINGS|PD SHIFT|POLY DIST|POLY COMP|POLY OCT|POLY SG|BOWED|DUAL|FILTER BASS|PIPE|SOLO|PWM|CRYSTAL|ORGAN|BRASS|NYLON2|SITAR|WAVE SYNTH
164,2,0,1,-1,guitar,COSM guitar,On,OFF|ON
168,2,0,1,-1,amp,COSM amp,On,OFF|ON
170,2,0,31,-1,amp,COSM amp,Type,JC-120|CLEAN TWIN|CRUNCH|MATCH DRIVE|VO DRIVE|BLUES|BG LEAD|MS1959 (I)|MS1959 (II)|MS1959 (I+II)|SLDN LEAD|METAL 5150|METAL DRIVE|AC.GUITAR|JAZZ COMBO|PRO CRUNCH|TWEED|STACK CRUNCH|VO LEAD|VO CLEAN|MATCH LEAD|FAT MATCH|BG DRIVE|BG RHYTHM|MS HI-GAIN|R-FIER RED|R-FIER ORANGE|R-FIER VINT|DRIVE STACK|LEAD STACK|METAL STACK|METAL LEAD
176,2,0,100,-1,amp,COSM amp,Volume,n
178,2,0,100,-1,amp,COSM amp,Presence,n
178,2,0,100,-1,amp,COSM amp,High cut,n
180,2,0,100,-1,amp,COSM amp,Master,n
182,2,0,100,-1,amp,COSM amp,Bass,n
184,2,0,100,-1,amp,COSM amp,Middle,n
186,2,0,100,-1,amp,COSM amp,Treble,n
188,2,0,2,-1,amp,COSM amp,Gain,LOW|NORMAL|HIGH
190,2,0,1,-1,amp,COSM amp,Bright,OFF|ON
192,2,0,100,-1,amp,COSM amp,Balance,bal
194,2,0,17,-1,amp,COSM amp,Speaker,SMALL|MIDDLE|JC-120|TWIN ON|TWIN OFF|MATCH ON|MATCH OFF|VO ON|VO OFF|BG STACK ON|BG STACK OFF|MS STACK ON|MS STACK OFF|METAL STACK|ACOUSTIC|PRO RVB|TWEED|R-FIER
196,2,0,10,-1,amp,COSM amp,Mic set,mic
200,2,0,1,-1,fx,Compressor / limiter,On,OFF|ON
202,2,0,1,-1,fx,Wah,On,OFF|ON
204,2,0,1,-1,fx,EQ,On,OFF|ON
206,2,0,1,-1,mod,Modulation,On,OFF|ON
208,2,0,1,-1,delay,Delay,On,OFF|ON
210,2,0,1,-1,delay,Chorus,On,OFF|ON
212,2,0,1,-1,delay,Reverb,On,OFF|ON
214,2,0,1,-1,fx,Noise suppressor,On,OFF|ON
216,2,0,1,-1,fx,Compressor / limiter,Type,COMP|LIMITER
224,2,0,100,0,fx,Compressor / limiter,Sustain,n
226,2,0,100,0,fx,Compressor / limiter,Attack,n
228,2,0,100,0,fx,Compressor / limiter,Tone,s50
230,2,0,100,0,fx,Compressor / limiter,Level,n
224,2,0,100,1,fx,Compressor / limiter,Threshold,n
226,2,0,100,1,fx,Compressor / limiter,Release,n
228,2,0,100,1,fx,Compressor / limiter,Tone,s50
230,2,0,100,1,fx,Compressor / limiter,Level,n
232,2,0,1,-1,fx,Wah,Type,PEDAL WAH|AUTO WAH
240,2,0,100,0,fx,Wah,Freq,n
242,2,0,100,0,fx,Wah,Level,n
244,2,0,5,0,fx,Wah,Model,ORIGINAL|CRY WAH|VO WAH|FAT WAH|LIGHT WAH|7STR WAH
240,2,0,1,1,fx,Wah,Mode,LPF|BPF
242,2,0,1,1,fx,Wah,Polarity,DOWN|UP
244,2,0,100,1,fx,Wah,Sensitivity,n
246,2,0,100,1,fx,Wah,Freq,n
248,2,0,100,1,fx,Wah,Peak,n
250,2,0,113,1,fx,Wah,Rate,@RATE
252,2,0,100,1,fx,Wah,Depth,n
254,2,0,100,1,fx,Wah,Level,n
256,2,0,40,-1,fx,EQ,Level,dB
258,2,0,40,-1,fx,EQ,Low mid gain,dB
260,2,0,40,-1,fx,EQ,Low gain,dB
262,2,0,40,-1,fx,EQ,High gain,dB
264,2,0,40,-1,fx,EQ,High mid gain,dB
266,2,0,20,-1,fx,EQ,Low mid frequency,@EQ_Mid_f
268,2,0,5,-1,fx,EQ,Low mid Q,@EQ_Mid_Q
270,2,0,20,-1,fx,EQ,High mid frequency,@EQ_Mid_f
272,2,0,5,-1,fx,EQ,High mid Q,@EQ_Mid_Q
280,2,0,11,-1,mod,Modulation,Type,HARMONIST|P.SHIFTER|FLANGER|PHASER|SUB EQ|2x2CHORUS|TREMOLO|PAN|PD SHIFT|VIBRATO|DEFRETTER|UNI-V
288,2,0,1,0,mod,Modulation,Voice 1 on,OFF|ON
290,2,0,29,0,mod,Modulation,Voice 1 harmony,@HR_Harm
292,2,0,100,0,mod,Modulation,Voice 1 pan,pan
294,2,0,100,0,mod,Modulation,Voice 1 level,n
296,2,0,100,0,mod,Modulation,Direct level,n
298,2,0,48,0,mod,Modulation,Voice 1 scale C,s24
300,2,0,48,0,mod,Modulation,Voice 1 scale Db,s24
302,2,0,48,0,mod,Modulation,Voice 1 scale E,s24
304,2,0,48,0,mod,Modulation,Voice 1 scale F,s24
306,2,0,48,0,mod,Modulation,Voice 1 scale Ab,s24
308,2,0,48,0,mod,Modulation,Voice 1 scale A,s24
310,2,0,48,0,mod,Modulation,Voice 1 scale D,s24
312,2,0,48,0,mod,Modulation,Voice 1 scale Eb,s24
314,2,0,48,0,mod,Modulation,Voice 1 scale F#,s24
316,2,0,48,0,mod,Modulation,Voice 1 scale G,s24
318,2,0,48,0,mod,Modulation,Voice 1 scale Bb,s24
320,2,0,48,0,mod,Modulation,Voice 1 scale B,s24
322,2,0,1,0,mod,Modulation,Voice 2 on,OFF|ON
324,2,0,29,0,mod,Modulation,Voice 2 harmony,@HR_Harm
326,2,0,100,0,mod,Modulation,Voice 2 pan,pan
328,2,0,100,0,mod,Modulation,Voice 2 level,n
330,2,0,48,0,mod,Modulation,Voice 2 scale C,s24
332,2,0,48,0,mod,Modulation,Voice 2 scale Db,s24
334,2,0,48,0,mod,Modulation,Voice 2 scale E,s24
336,2,0,48,0,mod,Modulation,Voice 2 scale F,s24
338,2,0,48,0,mod,Modulation,Voice 2 scale Ab,s24
340,2,0,48,0,mod,Modulation,Voice 2 scale A,s24
342,2,0,48,0,mod,Modulation,Voice 2 scale D,s24
344,2,0,48,0,mod,Modulation,Voice 2 scale Eb,s24
346,2,0,48,0,mod,Modulation,Voice 2 scale F#,s24
348,2,0,48,0,mod,Modulation,Voice 2 scale G,s24
350,2,0,48,0,mod,Modulation,Voice 2 scale Bb,s24
352,2,0,48,0,mod,Modulation,Voice 2 scale B,s24
288,4,0,313,1,mod,Modulation,Shift 1 pre delay,@PS_PreDly
292,4,0,313,1,mod,Modulation,Shift 2 pre delay,@PS_PreDly
296,2,0,1,1,mod,Modulation,Shift 1 on,OFF|ON
298,2,0,1,1,mod,Modulation,Shift 1 mode,POLY|MONO
300,2,0,48,1,mod,Modulation,Shift 1 pitch,s24
302,2,0,100,1,mod,Modulation,Shift 1 fine,s50
304,2,0,100,1,mod,Modulation,Shift 1 feedback,n
306,2,0,100,1,mod,Modulation,Shift 1 pan,pan
308,2,0,100,1,mod,Modulation,Shift 1 level,n
310,2,0,100,1,mod,Modulation,Direct level,n
312,2,0,1,1,mod,Modulation,Shift 2 on,OFF|ON
314,2,0,1,1,mod,Modulation,Shift 2 mode,POLY|MONO
316,2,0,48,1,mod,Modulation,Shift 2 pitch,s24
318,2,0,100,1,mod,Modulation,Shift 2 fine,s50
320,2,0,100,1,mod,Modulation,Shift 2 pan,pan
322,2,0,100,1,mod,Modulation,Shift 2 level,n
288,2,0,113,2,mod,Modulation,Rate,@Rate
290,2,0,100,2,mod,Modulation,Depth,n
292,2,0,100,2,mod,Modulation,Manual,n
294,2,0,100,2,mod,Modulation,Resonance,n
296,2,0,100,2,mod,Modulation,Level,n
298,2,0,100,2,mod,Modulation,Separate,n
288,2,0,113,3,mod,Modulation,Rate,@Rate
290,2,0,100,3,mod,Modulation,Depth,n
292,2,0,100,3,mod,Modulation,Manual,n
294,2,0,100,3,mod,Modulation,Resonance,n
296,2,0,100,3,mod,Modulation,Level,n
298,2,0,3,3,mod,Modulation,Stage,4STAGE|8STAGE|12STAGE|BI-PHASE
300,2,0,114,3,mod,Modulation,Step,@Step_Rate
288,2,0,40,4,mod,Modulation,Level,dB
290,2,0,40,4,mod,Modulation,Low mid gain,dB
292,2,0,40,4,mod,Modulation,Low gain,dB
294,2,0,40,4,mod,Modulation,High gain,dB
296,2,0,40,4,mod,Modulation,High mid gain,dB
298,2,0,20,4,mod,Modulation,Low mid frequency,@EQ_Mid_f
300,2,0,5,4,mod,Modulation,Low mid Q,@EQ_Mid_Q
302,2,0,20,4,mod,Modulation,High mid frequency,@EQ_Mid_f
304,2,0,5,4,mod,Modulation,High mid Q,@EQ_Mid_Q
288,2,0,16,5,mod,Modulation,Crossover frequency,@Xover_f
290,2,0,113,5,mod,Modulation,Low rate,@Rate
292,2,0,100,5,mod,Modulation,Low depth,n
294,2,0,80,5,mod,Modulation,Low pre delay,half
296,2,0,100,5,mod,Modulation,Low level,n
298,2,0,113,5,mod,Modulation,High rate,@Rate
300,2,0,100,5,mod,Modulation,High depth,n
302,2,0,80,5,mod,Modulation,High pre delay,half
304,2,0,100,5,mod,Modulation,High level,n
288,2,0,100,6,mod,Modulation,Wave,n
290,2,0,113,6,mod,Modulation,Rate,@Rate
292,2,0,100,6,mod,Modulation,Depth,n
288,2,0,100,7,mod,Modulation,Wave,n
290,2,0,113,7,mod,Modulation,Rate,@Rate
292,2,0,100,7,mod,Modulation,Depth,n
288,4,0,4800,8,mod,Modulation,Pitch,@pd
292,2,0,1,8,mod,Modulation,Mode,MONO|POLY
288,2,0,1,9,mod,Modulation,Trigger,OFF|ON
290,2,0,113,9,mod,Modulation,Rate,@Rate
292,2,0,100,9,mod,Modulation,Depth,n
294,2,0,100,9,mod,Modulation,Rise time,n
288,2,0,100,10,mod,Modulation,Tone,s50
290,2,0,100,10,mod,Modulation,Sensitivity,n
292,2,0,100,10,mod,Modulation,Attack,n
294,2,0,100,10,mod,Modulation,Depth,n
296,2,0,100,10,mod,Modulation,Resonance,n
298,2,0,100,10,mod,Modulation,Effect level,n
300,2,0,100,10,mod,Modulation,Direct level,n
288,2,0,113,11,mod,Modulation,Rate,@Rate
290,2,0,100,11,mod,Modulation,Depth,n
292,2,0,100,11,mod,Modulation,Level,n
360,4,0,1813,-1,delay,Delay,Time,@DD_DlyTime
364,2,0,101,-1,delay,Delay,Tap time,tap
366,2,0,100,-1,delay,Delay,Feedback,n
368,2,0,9,-1,delay,Delay,High cut,@High_Cut
370,2,0,120,-1,delay,Delay,Level,n
376,2,0,1,-1,delay,Chorus,Mode,MONO|STEREO
378,2,0,113,-1,delay,Chorus,Rate,@Rate
380,2,0,100,-1,delay,Chorus,Depth,n
382,2,0,80,-1,delay,Chorus,Pre delay,half
384,2,0,9,-1,delay,Chorus,High cut,@High_Cut
386,2,0,100,-1,delay,Chorus,Level,n
392,2,0,4,-1,delay,Reverb,Mode,ROOM1|ROOM2|HALL1|HALL2|PLATE
394,2,1,100,-1,delay,Reverb,Time,revtime
396,2,0,9,-1,delay,Reverb,Low cut,@Low_Cut
398,2,0,9,-1,delay,Reverb,High cut,@High_Cut
400,2,0,100,-1,delay,Reverb,Pre delay,ms
402,2,0,100,-1,delay,Reverb,Level,n
404,2,0,10,-1,delay,Reverb,Density,n
408,2,0,100,-1,fx,Noise suppressor,Threshold,n
410,2,0,100,-1,fx,Noise suppressor,Release,n
412,2,0,100,-1,fx,Foot volume,Level,n`.trim().split('\n').map((l) => l.split(','));

/** What a pedal or assign can change, in the unit's own order: [its name, number of the row above, or a word for a setting outside it]. */
export const TARGETS = `
COSM GT ON/OFF=310
F-BASS COLOR=234
BODY ATTACK=42
BODY BODY=43
BODY LOW CUT=44
BODY LEVEL=45
COSM EQ ON/OFF=308
COSM EQ LEVEL=290
COSM EQ L-MID G=291
COSM EQ LOW G=292
COSM EQ HIGH G=293
COSM EQ H-MID G=294
PICKUP PICKUP=5
PICKUP TONE=6
PICKUP LEVEL=7
PT SHIFT ON/OFF=49
PT SHIFT SHIFT1=12
PT SHIFT SHIFT2=13
PT SHIFT SHIFT3=14
PT SHIFT SHIFT4=15
PT SHIFT SHIFT5=16
PT SHIFT SHIFT6=17
PT SHIFT FINE1=18
PT SHIFT FINE2=19
PT SHIFT FINE3=20
PT SHIFT FINE4=21
PT SHIFT FINE5=22
PT SHIFT FINE6=23
PT SHIFT E.LEVEL1=24
PT SHIFT E.LEVEL2=25
PT SHIFT E.LEVEL3=26
PT SHIFT E.LEVEL4=27
PT SHIFT E.LEVEL5=28
PT SHIFT E.LEVEL6=29
PT SHIFT D.LEVEL1=30
PT SHIFT D.LEVEL2=31
PT SHIFT D.LEVEL3=32
PT SHIFT D.LEVEL4=33
PT SHIFT D.LEVEL5=34
PT SHIFT D.LEVEL6=35
PT SHIFT HARMO1=36
PT SHIFT HARMO2=37
PT SHIFT HARMO3=38
PT SHIFT HARMO4=39
PT SHIFT HARMO5=40
PT SHIFT HARMO6=41
TUNE ON/OFF=89
TUNE TUNE TYPE=75
TUNE SHIFT1=76
TUNE SHIFT2=77
TUNE SHIFT3=78
TUNE SHIFT4=79
TUNE SHIFT5=80
TUNE SHIFT6=81
DETUNE ON/OFF=109
DETUNE DETUNE=101
COSM PAN STRING-1=299
COSM PAN STRING-2=300
COSM PAN STRING-3=301
COSM PAN STRING-4=302
COSM PAN STRING-5=303
COSM PAN STRING-6=304
PD SHIFT ON/OFF=135
PD SHIFT PITCH=121
PD SHIFT STRING-1=122
PD SHIFT STRING-2=123
PD SHIFT STRING-3=124
PD SHIFT STRING-4=125
PD SHIFT STRING-5=126
PD SHIFT STRING-6=127
DIST ON/OFF=153
DIST DRIVE=148
DIST LEVEL=150
DIST POLY RATE=151
DIST DRV BAL=152
COSM COMP ON/OFF=173
COSM COMP SUSTAIN=166
COSM COMP TONE=168
COSM COMP LEVEL=169
COSM COMPTHRESHOLD=171
OCTAVE ON/OFF=203
OCTAVE -1OCT1=185
OCTAVE -1OCT2=186
OCTAVE -1OCT3=187
OCTAVE -1OCT4=188
OCTAVE -1OCT5=189
OCTAVE -1OCT6=190
OCTAVE -2OCT1=191
OCTAVE -2OCT2=192
OCTAVE -2OCT3=193
OCTAVE -2OCT4=194
OCTAVE -2OCT5=195
OCTAVE -2OCT6=196
OCTAVE DIR1=197
OCTAVE DIR2=198
OCTAVE DIR3=199
OCTAVE DIR4=200
OCTAVE DIR5=201
OCTAVE DIR6=202
SG ON/OFF=217
MIXER BALANCE=305
MIXER LEVEL=307
FILTER CUTOFF=218
FILTER DECAY=233
ATTACK LENGTH=252
ATTACK MOD-TUNE=253
ATTACK MOD-DEP=255
ATTACK LEVEL=254
ORGAN FEET-4=258
ORGAN FEET-8=259
ORGAN FEET-16=260
P-BEND P-BEND Q=222
GLIDE GLD-SENS=227
COSM MOD DEPTH=249
COSM MOD RATE=250
COSM AMP ON/OFF=311
COSM AMP VOLUME=313
COSM AMP PRESENCE=314
COSM AMP HIGH CUT=315
COSM AMP MASTER=316
COSM AMP BASS=317
COSM AMP MIDDLE=318
COSM AMP TREBLE=319
COSM AMP GAIN=320
COSM AMP BRIGHT=321
FX:COMP ON/OFF=49
FX:COMP SUSTAIN=334
FX:COMP TONE=336
FX:COMP LEVEL=337
FX:LM THRESHOLD=338
FX:LM TONE=340
FX:LM LEVEL=341
FX:WAH ON/OFF=326
FX:PD WAH FREQ=343
FX:PD WAH LEVEL=344
FX:AT WAH FREQ=349
FX:AT WAH PEAK=350
FX:AT WAH RATE=351
FX:AT WAH DEPTH=352
FX:AT WAH LEVEL=353
FX:EQ ON/OFF=327
FX:EQ LEVEL=354
FX:EQ L-MID G=355
FX:EQ LOW G=356
FX:EQ HIGH G=357
FX:EQ H-MID G=358
FX:MOD ON/OFF=328
FX:HARMO 1:ON/OFF=364
FX:HARMO 1:HARMONY=365
FX:HARMO 1:PAN=366
FX:HARMO 1:LEVEL=367
FX:HARMO DIR LEV=368
FX:HARMO 2:ON/OFF=381
FX:HARMO 2:HARMONY=382
FX:HARMO 2:PAN=383
FX:HARMO 2:LEVEL=384
FX:P.SFT 1:ON/OFF=399
FX:P.SFT 1:SHIFT=401
FX:P.SFT 1:FINE=402
FX:P.SFT 1:F.BACK=403
FX:P.SFT 1:PAN=404
FX:P.SFT 1:LEVEL=405
FX:P.SFT DIR LEVEL=406
FX:P.SFT 2:ON/OFF=407
FX:P.SFT 2:SHIFT=409
FX:P.SFT 2:FINE=410
FX:P.SFT 2:PAN=411
FX:P.SFT 2:LEVEL=412
FX:FL RATE=413
FX:FL DEPTH=414
FX:FL MANUAL=415
FX:FL RESONANCE=416
FX:FL LEVEL=417
FX:PH RATE=419
FX:PH DEPTH=420
FX:PH MANUAL=421
FX:PH RESONANCE=422
FX:PH LEVEL=423
FX:PH STEP=425
FX:SUB EQ LEVEL=426
FX:SUB EQ L-MID G=427
FX:SUB EQ LOW G=428
FX:SUB EQ HIGH G=429
FX:SUB EQ H-MID G=430
FX:2x2CE L-RATE=436
FX:2x2CE L-DEPTH=437
FX:2x2CE L-LEVEL=439
FX:2x2CE H-RATE=440
FX:2x2CE H-DEPTH=441
FX:2x2CE H-LEVEL=443
FX:TR RATE=445
FX:TR DEPTH=446
FX:PAN RATE=448
FX:PAN DEPTH=449
FX:PD SFT PITCH=450
FX:VB TRIGGER=452
FX:VB RATE=453
FX:VB DEPTH=454
FX:DELAY ON/OFF=329
FX:DELAY DLY TIME=466
FX:DELAY FEEDBACK=468
FX:DELAY DLY LEVEL=470
FX:CHORUS ON/OFF=330
FX:CHORUS RATE=472
FX:CHORUS DEPTH=473
FX:CHORUS CE LEVEL=476
FX:REVERB ON/OFF=331
FX:REVERB REV TIME=478
FX:REVERB REV LEV=482
FX:NS ON/OFF=332
FX:FV LEVEL=486
MASTER LEVEL=level
MASTER BPM(TAP)=bpm
MASTER KEY=key
TUNER ON/OFF=onoff
NYLON2 ATTACK=266
NYLON2 BODY=267
NYLON2 TONE=268
NYLON2 LEVEL=269
SITAR PICKUP=270
SITAR BODY=271
SITAR SENS=272
SITAR TONE=273
SITAR LEVEL=274
SITAR COLOR=275
SITAR DECAY=276
SITAR BUZZ=277
SITAR ATK LEV=278
WAVE SHAPE=279
WAVE SENS=280
WAVE ATTACK=281
WAVE DECAY=282
WAVE LEVEL=283
WAVE CUTOFF=284
WAVE RESO=285
WAVE FLT ATTACK=287
WAVE FLT DECAY=288
WAVE FLT DEPTH=289
FX:DEFRET TONE=456
FX:DEFRET SENS=457
FX:DEFRET ATTACK=458
FX:DEFRET DEPTH=459
FX:DEFRET RESO=460
FX:DEFRET E.LEV=461
FX:DEFRET D.LEV=462
FX:UNI-V RATE=463
FX:UNI-V DEPTH=464
FX:UNI-V LEVEL=465`.trim().split('\n').map((l) => l.split('='));
