// Lexicon 480L: the algorithms with their settings, and the texts of the values as the unit's own software (V4.10) shows them.
// Written by tools/lexicon/480l/make_data.py. A setting: label ~ group ~ number of values ~ kind of text ~ start value.
export const ALGORITHMS = [
  [2, 'Reverb', 'Reverberation, sparse', `Size~Reverb~32~t:size~22
Mix~Reverb~256~t:mix~255
Mid time~Reverb~64~rt~36
Bass multiply~Reverb~10~t:bass~5
Predelay~Reverb~256~ms2~10
Spread~Reverb~256~spread~128
Shape~Reverb~256~n~100
Echo 1 delay~Pre-echoes~256~ms2~0
Echo 1 level (left to left)~Pre-echoes~27~t:level27~0
Echo 2 delay~Pre-echoes~256~ms2~0
Echo 2 level (right to right)~Pre-echoes~27~t:level27~0
Echo 3 delay~Pre-echoes~256~ms2~0
Echo 3 level (right to left)~Pre-echoes~27~t:level27~0
Echo 4 delay~Pre-echoes~256~ms2~0
Echo 4 level (left to right)~Pre-echoes~27~t:level27~0
Echo 5 delay~Pre-echoes~256~ms2~0
Echo 5 level (left to left)~Pre-echoes~27~t:level27~0
Echo 6 delay~Pre-echoes~256~ms2~0
Echo 6 level (right to right)~Pre-echoes~27~t:level27~0
High cut~Tone~64~t:cut~40
Crossover~Tone~64~t:cut~5
Decay high cut~Tone~64~t:cut~28
Diffusion~Reverb~100~n~80
Decay when it stops~Reverb~20~t:decay~5`],
  [6, 'Reverb, dense', 'Reverberation, dense: rooms and plates', `Size~Reverb~32~t:size~16
Mix~Reverb~256~t:mix~255
Mid time~Reverb~64~rt~30
Bass multiply~Reverb~10~t:bass~5
Predelay~Reverb~256~ms2~0
Spread~Reverb~256~spread~90
Shape~Reverb~256~n~60
Echo 1 delay~Pre-echoes~256~ms2~0
Echo 1 level (left to left)~Pre-echoes~27~t:level27~0
Echo 2 delay~Pre-echoes~256~ms2~0
Echo 2 level (right to right)~Pre-echoes~27~t:level27~0
Echo 3 delay~Not shown on the LARC~256~n~0
Echo 3 level~Not shown on the LARC~27~n~0
Echo 4 delay~Not shown on the LARC~256~n~0
Echo 4 level~Not shown on the LARC~27~n~0
Echo 5 delay~Not shown on the LARC~256~n~0
Echo 5 level~Not shown on the LARC~27~n~0
Echo 6 delay~Not shown on the LARC~256~n~0
Echo 6 level~Not shown on the LARC~27~n~0
High cut~Tone~64~t:cut~50
Crossover~Tone~64~t:cut~5
Decay high cut~Tone~64~t:cut~36
Diffusion~Reverb~100~n~85
Decay when it stops~Reverb~20~t:decay~5`],
  [103, 'Random Hall', 'Hall with random reflections', `Size~Reverb~39~t:size2~30
Mix~Reverb~256~t:mix~255
Mid time~Reverb~65~rt~36
Bass multiply~Reverb~10~t:bass~5
Predelay~Reverb~256~ms2~0
Spread~Reverb~256~spread~120
Shape~Reverb~256~n~100
Echo 1 delay~Pre-echoes~206~ms2~0
Echo 1 level (left to left)~Pre-echoes~27~t:level27~0
Echo 2 delay~Pre-echoes~206~ms2~0
Echo 2 level (right to right)~Pre-echoes~27~t:level27~0
Echo 3 delay~Pre-echoes~206~ms2~0
Echo 3 level (right to left)~Pre-echoes~27~t:level27~0
Echo 4 delay~Pre-echoes~206~ms2~0
Echo 4 level (left to right)~Pre-echoes~27~t:level27~0
Decay high cut~Tone~64~t:cut16~28
High cut~Tone~64~t:cut~40
Crossover~Tone~93~t:cross93~16
Diffusion~Reverb~100~n~70
Mode~Reverb~20~t:mode103~0
Spin~Movement~49~n~36
Wander~Movement~256~wander~80
Level 22~Not shown on the LARC~255~n~128
Reverb level~Reverb~255~n~160
Output shelf~Tone~256~n~0`],
  [104, 'Ambience', 'Early sound of a room', `Size~Ambience~45~t:size104~30
Mix~Ambience~256~t:mix~255
Reverb time~Ambience~64~rt~34
Reverb level~Ambience~128~n~64
High cut~Ambience~64~t:cut16~36
Spin~Movement~49~n~30
Wander~Movement~256~wander~60
Diffusion~Ambience~100~n~70
Setting 8~Not shown on the LARC~20~n~0
Predelay~Ambience~1200~dly~0
Dry delay~Ambience~1200~dly~0`],
  [5, 'Effects', 'Up to 40 moving voices', `Predelay~Voices~128~ms2~5
Voices~Voices~10~t:voices~5
Slope~Voices~256~n~128
Length~Voices~256~ms2~60
Wander~Voices~256~t:wander5~40
Spin~Voices~49~n~30
Input blend~Input~64~t:blend~0
Feedback delay~Feedback~256~ms2~60
Feedback level~Feedback~27~t:level27~0
Mix~Voices~256~t:mix~255
Diffusion~Voices~100~n~50
Input delay~Input~256~ms2~0
Low cut left~Input~64~t:lowcut~0
Low cut right~Input~64~t:lowcut~0
Signs~Voices~2~sign~0`],
  [3, 'Twin Delays', 'Four delays in stereo', `Dry left~Dry~107~t:level107~60
Dry right~Dry~107~t:level107~60
Delay 1 level (left)~Levels~107~t:level107~85
Delay 2 level (right)~Levels~107~t:level107~85
Delay 3 level (left)~Levels~107~t:level107~0
Delay 4 level (right)~Levels~107~t:level107~0
Delay 1~Delays~16364~dlym~3000
Delay 2~Delays~16364~dlym~4500
Delay 3~Delays~16364~dlym~6000
Delay 4~Delays~16364~dlym~9000
Fine delay left~Delays~50~n:samples~0
Fine delay right~Delays~50~n:samples~0
Feedback 1~Feedback~199~pct~119
Feedback 2~Feedback~199~pct~119
Feedback 3 (left to right)~Feedback~199~pct~99
Feedback 4 (right to left)~Feedback~199~pct~99
Pan left~Output~113~t:pan~0
Pan right~Output~113~t:pan~112
High cut 1~Feedback~64~t:cut~63
High cut 2~Feedback~64~t:cut~63
Delay times~Delays~151~mult~50`],
  [37, 'Prime Time', 'Two swept delays with cross feedback', `Delay left~Delay~12500~dly~3000
Delay right~Delay~12500~dly~4000
Feedback left~Feedback~199~pct~119
Feedback right~Feedback~199~pct~119
Cross feedback left~Feedback~199~pct~99
Cross feedback right~Feedback~199~pct~99
Mix~Output~256~t:mix~128
Sweep depth left~Sweep~31~n~4
Speed left~Sweep~256~n~20
Sweep width left~Sweep~1000~n:samples~100
Input delay left~Delay~2000~dly~0
Sweep depth right~Sweep~31~n~4
Speed right~Sweep~256~n~24
Sweep width right~Sweep~1000~n:samples~100
Input delay right~Delay~2000~dly~0
High cut~Feedback~64~t:cut~50
Pan left~Output~113~t:pan~0
Pan right~Output~113~t:pan~112`],
  [18, 'Pitch Change', 'Pitch shift, stereo or two channels', `Predelay left~Delay~10000~dly~0
Predelay right~Delay~10000~dly~0
Feedback left~Delay~199~pct~99
Feedback right~Delay~199~pct~99
Mix~Pitch~256~t:mix~255
Channels~Pitch~2~sm~0
Interval left or stereo~Pitch~24~semi~12
Glide left or stereo~Pitch~484~glide~256
Fine left or stereo~Pitch~65~finep~32
Interval right~Pitch~24~semi~12
Glide right~Pitch~484~glide~256
Fine right~Pitch~65~finep~32
Splice time~Pitch~33~n~16
Reference note left~MIDI notes~128~note~48
Mirror left~MIDI notes~2~n01~0
Reference note right~MIDI notes~128~note~72
Mirror right~MIDI notes~2~n01~0`],
  [11, 'Doppler', 'A sound that passes by', `Speed~Doppler~87~speed~20
Time~Doppler~100~time~30
Distance~Doppler~254~dist~30
Level and pitch~Doppler~256~n~64
Movement~Doppler~2~t:doppler~0
Trigger~Doppler~15~t:trigger~14`],
  [15, 'Stereo Adjust', 'Level, balance, tone and width', `Level~Level~221~level~170
Fine level~Level~32~fine~16
Bass left and right~Tone~50~t:shelf~25
Bass right~Not shown on the LARC~50~n~25
Treble left~Tone~50~t:shelf~25
Treble right~Tone~50~t:shelf~25
Spatial tone~Width~50~t:spatial~25
Bass crossover~Tone~64~t:cut~4
Crossover of treble left and right~Tone~64~t:cut~32
Crossover of treble left, treble right~Tone~64~t:cut~32
Treble left and right~Tone~50~t:shelf~25
Rotate~Level~128~t:rotate~64
Balance~Level~256~t:balance~128
De-emphasis~Digital~2~oo~0
11 us delay~Digital~2~oo~0
Channels~Level~4~t:swap~0
DC offset left~Digital~199~pct~99
DC offset right~Digital~199~pct~99
Automatic DC cut~Digital~3~t:autodc~1
Shuffler~Width~30~n~0
Shelf~Width~5~n~0`],
  [130, 'PONS Adjust', 'Stereo Adjust with noise shaping', `Level~Level~221~level~170
Fine level~Level~32~fine~16
Spatial tone~Width~50~t:spatial~25
Bass left~Tone~50~t:shelf~25
Bass right~Tone~50~t:shelf~25
Treble left~Tone~50~t:shelf~25
Treble right~Tone~50~t:shelf~25
Bass crossover~Tone~64~t:cut~4
Treble crossover~Tone~64~t:cut~32
Rotate~Level~128~t:rotate~64
Balance~Level~256~t:balance~128
Channels~Level~4~t:swap~0
Dither~Digital~256~n~30
Noise shaping (PONS)~Digital~2~n~1
Shuffler~Width~31~n~0
Shelf~Width~5~n~0
Setting 16~Not shown on the LARC~11~n~0`],
  [50, 'Stereo Parametric EQ', 'Two bands for each channel', `Band 1 left frequency~Left~52~t:eqfreq~21
Band 2 left frequency~Left~52~t:eqfreq~30
Band 1 right frequency~Right~52~t:eqfreq~21
Band 2 right frequency~Right~52~t:eqfreq~30
Band 1 left width~Left~17~t:q17~3
Band 1 left gain~Left~49~eqgain~24
Band 2 left width~Left~15~t:q15~3
Band 2 left gain~Left~49~eqgain~24
Band 1 right width~Right~17~t:q17~3
Band 1 right gain~Right~49~eqgain~24
Band 2 right width~Right~15~t:q15~3
Band 2 right gain~Right~49~eqgain~24
Level~Output~221~level~170
Fine level~Output~32~fine~16
Balance~Output~256~t:balance~128
Fine frequency left~Left~16~fine16~0
Fine frequency right~Right~16~fine16~0
Stereo link~Output~2~oo~0`],
  [112, 'Mono Parametric EQ', 'Four bands, one channel', `Low frequency~Bands~52~t:eqfreq~12
Low mid frequency~Bands~52~t:eqfreq~20
High mid frequency~Bands~52~t:eqfreq~30
High frequency~Bands~52~t:eqfreq~40
Low width~Bands~17~t:q17~3
Low gain~Bands~49~eqgain~24
Low mid width~Bands~15~t:q15~3
Low mid gain~Bands~49~eqgain~24
High mid width~Bands~17~t:q17~3
High mid gain~Bands~49~eqgain~24
High width~Bands~15~t:q15~3
High gain~Bands~49~eqgain~24
Level~Output~221~level~170
Fine level~Output~32~fine~16
Balance~Not shown on the LARC~256~n~128
Fine frequency low~Bands~16~fine16~0
Fine frequency high mid~Bands~16~fine16~0
Setting 17~Not shown on the LARC~1~n~0`],
  [19, 'Panorama', 'Wide sound from two speakers', `Dry mix~Panorama~256~t:mix~254
Effect~Panorama~255~n~254
Low width boost~Panorama~255~n~0
Left input~Panorama~255~n~254
Right input~Panorama~255~n~254
Speaker angle~Panorama~24~t:angle~12`],
  [105, 'Dynamics', 'Compressor and expander', `Front delay~Compressor~2400~dly~300
Ratio~Compressor~255~t:ratio~128
Maximum gain~Compressor~25~n:dB~9
Threshold~Compressor~41~nn:dB~20
Attack~Compressor~8~t:attack~2
Release~Compressor~23~t:release~8
Expander slope~Expander~255~t:expand~1
Expander maximum gain~Expander~25~n:dB~6
Expander threshold~Expander~71~nn:dB~50`],
  [107, 'Frequency Dynamics', 'Two bands of compression', `Front delay~Dynamics~900~dly~100
Setting 1~Not shown on the LARC~256~n~0
Crossover~Bands~93~t:cross93~30
Low ratio~Low band~256~n~128
Low maximum gain~Low band~19~n:dB~6
Low threshold~Low band~41~nn:dB~20
Attack~Dynamics~8~n~2
Release~Dynamics~23~n~7
Setting 8~Not shown on the LARC~256~n~0
Treble threshold~Treble band~33~n:dB~20
Treble maximum gain~Treble band~37~n:dB~12
Setting 11~Not shown on the LARC~129~n~0
Treble ratio~Treble band~256~n~128
Noise gate~Dynamics~100~n~95
Crossover mix~Bands~256~t:mix~128
High cut~Bands~64~t:cut~63`],
  [106, 'Frequency Distression', 'Two bands with distortion', `Front delay~Dynamics~900~dly~100
Setting 1~Not shown on the LARC~256~n~0
Distortion mix~Distortion~256~n~128
Low ratio~Low band~256~n~128
Low maximum gain~Low band~19~n:dB~6
Low threshold~Low band~41~nn:dB~20
Attack~Dynamics~8~n~2
Release~Dynamics~23~n~7
Expansion slope~Distortion~256~n~16
Treble threshold~Treble band~33~n:dB~20
Treble maximum gain~Treble band~37~n:dB~12
Sustain~Distortion~129~n:dB~20
Treble ratio~Treble band~256~n~128
Noise gate~Dynamics~100~n~95
Crossover mix~Bands~256~t:mix~128
Crossover~Bands~93~t:cross93~30
Setting 16~Not shown on the LARC~256~n~0
High cut~Bands~64~t:cut16~40
Low cut after distortion~Distortion~93~t:cross93~10
Expansion mix~Distortion~64~n~32
Distortion gain~Distortion~256~n~128`],
  [30, 'Mono sampler, 6 seconds', 'One sample, played forward', `Start~Not shown on the LARC~1~n~0
Mark position~Record~1000~mark~11
Capture~Record~15~t:capture~2
Setting 3~Not shown on the LARC~1~n~0
Length~Play~11879~half~10900
Start trim~Play~10900~half~0
Setting 6~Not shown on the LARC~1~n~0
Setting 7~Not shown on the LARC~1~n~0
Fade in~Play~2~t:fade~0
Repeats~Play~51~times~1
Trigger~Play~15~t:trigger~13
Hold before retrigger~Play~10900~hold~0`],
  [31, 'Mono sampler, 3 seconds', 'One sample, played forward', `Start~Not shown on the LARC~1~n~0
Mark position~Record~1000~mark~11
Capture~Record~15~t:capture~2
Setting 3~Not shown on the LARC~1~n~0
Length~Play~5939~half~5450
Start trim~Play~5425~half~0
Setting 6~Not shown on the LARC~1~n~0
Setting 7~Not shown on the LARC~1~n~0
Fade in~Play~2~t:fade~0
Repeats~Play~51~times~1
Trigger~Play~15~t:trigger~13
Hold before retrigger~Play~5900~hold~0`],
  [33, 'Stereo sampler, 3 seconds', 'One sample in stereo', `Start~Not shown on the LARC~1~n~0
Mark position~Record~1000~mark~11
Capture~Record~15~t:capture~2
Setting 3~Not shown on the LARC~1~n~0
Length~Play~5939~half~5450
Start trim~Play~5450~half~0
Setting 6~Not shown on the LARC~1~n~0
Setting 7~Not shown on the LARC~1~n~0
Fade in~Play~2~t:fade~0
Repeats~Play~51~times~1
Trigger~Play~15~t:trigger~13
Hold before retrigger~Play~5900~hold~0`],
  [34, 'Forward and reverse sampler', 'Plays forward and backward at once', `Start~Not shown on the LARC~1~n~0
Mark position~Record~1000~mark~11
Capture~Record~15~t:capture~2
Play order~Play~5430~order~2715
Forward length~Play~2960~half~2715
Start trim~Play~2715~half~0
Reverse length~Play~2960~half~2715
End trim~Play~2715~half~0
Fade in~Play~2~t:fade~0
Repeats~Play~51~times~1
Trigger~Play~15~t:trigger~13
Setting 11~Not shown on the LARC~1~n~0
Forward level~Mix~27~t:level27~26
Reverse level~Mix~27~t:level27~26
Forward pan~Mix~113~t:pan~0
Reverse pan~Mix~113~t:pan~112`],
  [38, 'Dual rate sampler', 'Two samples with their own speed', `Record to voice~Record~2~voice~0
Mark position~Record~1000~mark~11
Capture~Record~15~t:capture~2
Setting 3~Not shown on the LARC~1~n~0
Voice 1 length~Voice 1~2969~half~2725
Voice 1 start trim~Voice 1~2725~half~0
Voice 1 fade in~Voice 1~2~t:fade~0
Voice 1 repeats~Voice 1~51~times~1
Voice 1 trigger~Voice 1~15~t:trigger~13
Voice 1 speed~Voice 1~511~rate~256
Setting 10~Not shown on the LARC~1~n~0
Voice 2 length~Voice 2~2969~half~2725
Voice 2 start trim~Voice 2~2725~half~0
Voice 2 fade in~Voice 2~2~t:fade~0
Voice 2 repeats~Voice 2~51~times~1
Voice 2 trigger~Voice 2~15~t:trigger~13
Voice 2 speed~Voice 2~511~rate~256
Setting 17~Not shown on the LARC~1~n~0
Voice 1 reference note~Voice 1~128~note~48
Voice 2 reference note~Voice 2~128~note~72`],
  [40, 'Stereo sampler, 10 seconds', 'Long sample, played at any speed', `Mark position~Record~1003~mark1~20
Capture~Record~15~t:capture~2
Setting 2~Not shown on the LARC~2~n~0
Setting 3~Not shown on the LARC~2~n~0
Start trim~Play~10851~milli~0
Setting 5~Not shown on the LARC~2~n~0
End trim~Play~11889~milli~10850
Hold before retrigger~Play~10001~holdm~0
Fade in~Play~3~t:fade3~0
Repeats~Play~51~times~1
Trigger~Play~15~t:trigger~13
Speed~Play~768~rate768~512
Reference note~MIDI notes~128~note~60
Mirror~MIDI notes~2~n01~0
Setting 14~Not shown on the LARC~128~n~0`],
  [43, 'Mono sampler, 20 seconds', 'Long sample, played at any speed', `Mark position~Record~1003~mark1~20
Capture~Record~15~t:capture~2
Setting 2~Not shown on the LARC~2~n~0
Setting 3~Not shown on the LARC~2~n~0
Start trim~Play~21701~milli~0
Setting 5~Not shown on the LARC~2~n~0
End trim~Play~23778~milli~21700
Hold before retrigger~Play~20001~holdm~0
Fade in~Play~3~t:fade3~0
Repeats~Play~51~times~1
Trigger~Play~15~t:trigger~13
Speed~Play~1024~rate1024~768
Reference note~MIDI notes~128~note~60
Mirror~MIDI notes~2~n01~0`],
  [137, 'Binaural Simulator', 'Direct, early and room sound for headphones', `Dry level~Levels~107~t:level107~100
Reverb level~Levels~107~t:level107~80
Early reflections level~Levels~107~t:level107~90
Echo 1 delay~Early reflections~1201~dly~150
Echo 1 level~Early reflections~27~t:level27~18
Echo 2 delay~Early reflections~1201~dly~250
Echo 2 level~Early reflections~27~t:level27~18
Echo 3 delay~Early reflections~1201~dly~350
Echo 3 level~Early reflections~27~t:level27~17
Echo 4 delay~Early reflections~1201~dly~450
Echo 4 level~Early reflections~27~t:level27~17
Echo 5 delay~Early reflections~1201~dly~550
Echo 5 level~Early reflections~27~t:level27~16
Echo 6 delay~Early reflections~1201~dly~650
Echo 6 level~Early reflections~27~t:level27~16
Reverb width~Width~40~n:samples~30
Early width~Width~40~n:samples~30
Dry width crossover~Width~64~t:cut~8
Diffusion~Levels~100~n~80
Early width crossover~Width~64~t:cut~8
Reverb width crossover~Width~64~t:cut~8
Diffuser off~Levels~2~oo~0
Reverb calibration~Levels~107~t:level107~88
Dry width~Width~40~n:samples~30
Early high cut~Early reflections~64~t:cut~63`],
  [4, 'In-Out', 'The input goes straight to the output', ``],
  [120, 'Pink Noise', 'Noise for measurements', `Level~Noise~27~t:level27~14`],
  [141, 'Test Tones', 'Tones for measurements', `Level~Tone~221~level~100
Setting 1~Not shown on the LARC~0~n~0
Decade~Tone~5~decade~2
Frequency~Tone~1000~freq~100
Waveform~Tone~3~n~0
Accuracy~Tone~2~n~1
Add the input~Tone~2~oo~0`],
  [44, 'Surround (hidden)', 'In the firmware, without a factory program', `Extra rear delay~Delays~1200~dly~200
Front delay~Delays~600~dly~0
Low cut 1~Tone~64~t:cut~0
Level boost~Levels~255~n~0
Left and right effect~Levels~255~n~128
Front effect~Levels~255~n~128
Rear effect~Levels~255~n~128
Rear tone~Tone~64~t:cut~40
Low cut 2~Tone~64~t:cut~0
High cut~Tone~64~t:cut~63
Right azimuth~Delays~6~n~2
Automatic~Levels~2~oo~0`],
  [134, 'Resonators (hidden)', 'In the firmware, without a factory program', `Resonator 1 delay~Delays~600~n~60
Resonator 2 delay~Delays~600~n~80
Resonator 3 delay~Delays~600~n~100
Resonator 4 delay~Delays~512~n~120
Resonator 5 delay~Delays~512~n~140
Resonator 6 delay~Delays~512~n~160
Resonator 7 delay~Delays~512~n~180
Resonator 8 delay~Delays~512~n~200
Resonator 9 delay~Delays~512~n~220
Resonator 10 delay~Delays~512~n~240
Resonator 11 delay~Delays~512~n~260
Resonance 1~Resonance~256~n~128
Resonance 2~Resonance~256~n~128
Resonance 3~Resonance~256~n~128
Resonance 4~Resonance~256~n~128
Resonance 5~Resonance~256~n~128
Resonance 6~Resonance~256~n~128
Resonance 7~Resonance~256~n~128
Resonance 8~Resonance~256~n~128
Resonance 9~Resonance~256~n~128
Resonance 10~Resonance~256~n~128
Resonance 11~Resonance~256~n~128
Overall gain~Output~256~n~64
Distortion mix~Output~256~n~0
Mix~Output~256~t:mix~128`],
  [17, 'Analogue run (hidden)', 'In the firmware, without a factory program', `Run feedback~Run~221~level~0
Output level~Run~221~level~100
Kick start~Run~107~t:level107~0
Feedback delay~Run~16384~dly~1000
Filter~Run~64~t:cut~40
Fine~Run~255~n~0
Positive DC~Run~255~n~0
Negative DC~Run~255~n~0
Analogue level~Analogue~221~level~0
Analogue delay~Analogue~16384~dly~0
Analogue on~Analogue~2~oo~0
Analogue input~Analogue~2~lr~0
Setting 12~Not shown on the LARC~0~n~0`],
];
export const TEXTS = {
  size: '4 m|5 m|6 m|7 m|8 m|9 m|10 m|11 m|13 m|14 m|15 m|16 m|17 m|18 m|19 m|20 m|22 m|23 m|24 m|25 m|26 m|27 m|28 m|29 m|31 m|32 m|33 m|34 m|35 m|36 m|37 m|38 m',
  mix: 'All input|0 % effect|0 % effect|1 % effect|1 % effect|1 % effect|2 % effect|2 % effect|3 % effect|3 % effect|3 % effect|4 % effect|4 % effect|5 % effect|5 % effect|5 % effect|6 % effect|6 % effect|7 % effect|7 % effect|7 % effect|8 % effect|8 % effect|8 % effect|9 % effect|9 % effect|10 % effect|10 % effect|10 % effect|11 % effect|11 % effect|12 % effect|12 % effect|12 % effect|13 % effect|13 % effect|14 % effect|14 % effect|14 % effect|15 % effect|15 % effect|16 % effect|16 % effect|16 % effect|17 % effect|17 % effect|17 % effect|18 % effect|18 % effect|19 % effect|19 % effect|19 % effect|20 % effect|20 % effect|21 % effect|21 % effect|21 % effect|22 % effect|22 % effect|23 % effect|23 % effect|23 % effect|24 % effect|24 % effect|25 % effect|25 % effect|25 % effect|26 % effect|26 % effect|26 % effect|27 % effect|27 % effect|28 % effect|28 % effect|28 % effect|29 % effect|29 % effect|30 % effect|30 % effect|30 % effect|31 % effect|31 % effect|32 % effect|32 % effect|32 % effect|33 % effect|33 % effect|33 % effect|34 % effect|34 % effect|35 % effect|35 % effect|35 % effect|36 % effect|36 % effect|37 % effect|37 % effect|37 % effect|38 % effect|38 % effect|39 % effect|39 % effect|39 % effect|40 % effect|40 % effect|41 % effect|41 % effect|41 % effect|42 % effect|42 % effect|42 % effect|43 % effect|43 % effect|44 % effect|44 % effect|44 % effect|45 % effect|45 % effect|46 % effect|46 % effect|46 % effect|47 % effect|47 % effect|48 % effect|48 % effect|48 % effect|49 % effect|49 % effect|50 % effect|50 % effect|50 % effect|51 % effect|51 % effect|51 % effect|52 % effect|52 % effect|53 % effect|53 % effect|53 % effect|54 % effect|54 % effect|55 % effect|55 % effect|55 % effect|56 % effect|56 % effect|57 % effect|57 % effect|57 % effect|58 % effect|58 % effect|58 % effect|59 % effect|59 % effect|60 % effect|60 % effect|60 % effect|61 % effect|61 % effect|62 % effect|62 % effect|62 % effect|63 % effect|63 % effect|64 % effect|64 % effect|64 % effect|65 % effect|65 % effect|66 % effect|66 % effect|66 % effect|67 % effect|67 % effect|67 % effect|68 % effect|68 % effect|69 % effect|69 % effect|69 % effect|70 % effect|70 % effect|71 % effect|71 % effect|71 % effect|72 % effect|72 % effect|73 % effect|73 % effect|73 % effect|74 % effect|74 % effect|75 % effect|75 % effect|75 % effect|76 % effect|76 % effect|76 % effect|77 % effect|77 % effect|78 % effect|78 % effect|78 % effect|79 % effect|79 % effect|80 % effect|80 % effect|80 % effect|81 % effect|81 % effect|82 % effect|82 % effect|82 % effect|83 % effect|83 % effect|83 % effect|84 % effect|84 % effect|85 % effect|85 % effect|85 % effect|86 % effect|86 % effect|87 % effect|87 % effect|87 % effect|88 % effect|88 % effect|89 % effect|89 % effect|89 % effect|90 % effect|90 % effect|91 % effect|91 % effect|91 % effect|92 % effect|92 % effect|92 % effect|93 % effect|93 % effect|94 % effect|94 % effect|94 % effect|95 % effect|95 % effect|96 % effect|96 % effect|96 % effect|97 % effect|97 % effect|98 % effect|98 % effect|98 % effect|All effect|All effect',
  bass: 'x 0.2|x 0.4|x 0.6|x 0.8|x 1.0|x 1.2|x 1.5|x 2.0|x 3.0|x 4.0',
  level27: 'Off|-48 dB|-42 dB|-39 dB|-36 dB|-33 dB|-30 dB|-27 dB|-24 dB|-22 dB|-20 dB|-18 dB|-16 dB|-14 dB|-12 dB|-10 dB|-9 dB|-8 dB|-7 dB|-6 dB|-5 dB|-4 dB|-3 dB|-2 dB|-1 dB|-0.5 dB|0 dB (full)',
  cut: '120 Hz|120 Hz|243 Hz|367 Hz|493 Hz|621 Hz|752 Hz|885 Hz|1.020 kHz|1.158 kHz|1.298 kHz|1.441 kHz|1.586 kHz|1.735 kHz|1.886 kHz|2.040 kHz|2.198 kHz|2.359 kHz|2.523 kHz|2.691 kHz|2.862 kHz|3.038 kHz|3.218 kHz|3.402 kHz|3.591 kHz|3.784 kHz|3.982 kHz|4.186 kHz|4.395 kHz|4.611 kHz|4.832 kHz|5.060 kHz|5.538 kHz|5.538 kHz|5.788 kHz|6.047 kHz|6.315 kHz|6.593 kHz|6.882 kHz|7.181 kHz|7.493 kHz|7.818 kHz|8.158 kHz|8.513 kHz|8.886 kHz|9.278 kHz|9.691 kHz|10.127 kHz|10.591 kHz|11.084 kHz|11.611 kHz|12.177 kHz|12.788 kHz|13.453 kHz|14.181 kHz|14.986 kHz|15.886 kHz|16.906 kHz|18.083 kHz|19.476 kHz|21.181 kHz|23.379 kHz|26.476 kHz|Full range',
  decay: 'Reverb 0|Reverb 1|Reverb 2|Reverb 3|Reverb 4|Reverb 5|Reverb 6|Reverb 7|Reverb 8|Reverb 9|Effects 0|Effects 1|Effects 2|Effects 3|Effects 4|Effects 5|Effects 6|Effects 7|Effects 8|Effects 9',
  size2: '1 m|2 m|3 m|4 m|5 m|6 m|7 m|8 m|9 m|10 m|11 m|12 m|13 m|14 m|15 m|16 m|17 m|18 m|19 m|20 m|21 m|22 m|23 m|24 m|25 m|26 m|27 m|28 m|29 m|30 m|31 m|32 m|33 m|34 m|35 m|36 m|37 m|38 m|39 m',
  cut16: '493 Hz|493 Hz|493 Hz|493 Hz|493 Hz|493 Hz|493 Hz|493 Hz|1.020 kHz|1.020 kHz|1.020 kHz|1.020 kHz|1.586 kHz|1.586 kHz|1.586 kHz|1.586 kHz|2.198 kHz|2.198 kHz|2.198 kHz|2.198 kHz|2.862 kHz|2.862 kHz|2.862 kHz|2.862 kHz|3.591 kHz|3.591 kHz|3.591 kHz|3.591 kHz|4.395 kHz|4.395 kHz|4.395 kHz|4.395 kHz|5.538 kHz|5.538 kHz|5.538 kHz|5.538 kHz|6.315 kHz|6.315 kHz|6.315 kHz|6.315 kHz|7.493 kHz|7.493 kHz|7.493 kHz|7.493 kHz|8.886 kHz|8.886 kHz|8.886 kHz|8.886 kHz|10.591 kHz|10.591 kHz|10.591 kHz|10.591 kHz|12.788 kHz|12.788 kHz|12.788 kHz|12.788 kHz|15.886 kHz|15.886 kHz|15.886 kHz|15.886 kHz|21.181 kHz|21.181 kHz|21.181 kHz|21.181 kHz',
  cross93: '0 Hz|30 Hz|60 Hz|90 Hz|120 Hz|151 Hz|181 Hz|212 Hz|243 Hz|273 Hz|304 Hz|336 Hz|367 Hz|398 Hz|430 Hz|461 Hz|493 Hz|525 Hz|557 Hz|589 Hz|621 Hz|654 Hz|686 Hz|719 Hz|752 Hz|785 Hz|818 Hz|851 Hz|885 Hz|952 Hz|1.020 kHz|1.089 kHz|1.158 kHz|1.228 kHz|1.298 kHz|1.369 kHz|1.441 kHz|1.513 kHz|1.586 kHz|1.660 kHz|1.735 kHz|1.810 kHz|1.886 kHz|1.963 kHz|2.040 kHz|2.198 kHz|2.359 kHz|2.523 kHz|2.691 kHz|2.862 kHz|3.038 kHz|3.218 kHz|3.402 kHz|3.591 kHz|3.784 kHz|3.982 kHz|4.186 kHz|4.395 kHz|4.611 kHz|4.832 kHz|5.060 kHz|5.538 kHz|5.538 kHz|5.788 kHz|6.047 kHz|6.315 kHz|6.593 kHz|6.882 kHz|7.181 kHz|7.493 kHz|7.818 kHz|8.158 kHz|8.513 kHz|8.886 kHz|9.278 kHz|9.691 kHz|10.127 kHz|10.591 kHz|11.084 kHz|11.611 kHz|12.177 kHz|12.788 kHz|13.453 kHz|14.181 kHz|14.986 kHz|15.886 kHz|16.906 kHz|18.083 kHz|19.476 kHz|21.181 kHz|23.379 kHz|26.476 kHz|Full range',
  mode103: 'Reverb|Reverb|Reverb|Reverb|Reverb|Reverb|Reverb|Reverb|Reverb|Reverb|Effects|Effects|Effects|Effects|Effects|Effects|Effects|Effects|Effects|Effects',
  size104: '1 m|1.5 m|2.5 m|3.5 m|4.5 m|5 m|6 m|7 m|8 m|9 m|9 m|10 m|11 m|12 m|13 m|14 m|15 m|16 m|17 m|17 m|18 m|19 m|20 m|21 m|22 m|23 m|24 m|25 m|25 m|26 m|27 m|28 m|29 m|30 m|31 m|32 m|33 m|33 m|34 m|35 m|36 m|37 m|38 m|39 m|40 m',
  voices: '4|8|12|16|20|24|28|32|36|40',
  wander5: '0 us|21 us|42 us|63 us|84 us|105 us|126 us|147 us|168 us|189 us|210 us|252 us|294 us|336 us|378 us|420 us|462 us|504 us|546 us|588 us|630 us|672 us|714 us|756 us|798 us|840 us|882 us|924 us|966 us|1008 us|1050 us|1134 us|1218 us|1302 us|1386 us|1470 us|1554 us|1638 us|1722 us|1806 us|1890 us|1974 us|2058 us|2142 us|2226 us|2310 us|2394 us|2478 us|2562 us|2646 us|2730 us|2898 us|3066 us|3234 us|3402 us|3570 us|3738 us|3906 us|4074 us|4242 us|4410 us|4578 us|4746 us|4914 us|5082 us|5250 us|5418 us|5586 us|5754 us|5922 us|6090 us|6258 us|6426 us|6594 us|6762 us|6930 us|7098 us|7266 us|7434 us|7602 us|7770 us|7938 us|8106 us|8274 us|8442 us|8610 us|8778 us|8946 us|9114 us|9282 us|9450 us|9618 us|9786 us|9954 us|10 ms|10 ms|10 ms|10 ms|10 ms|10 ms|11 ms|11 ms|11 ms|11 ms|11 ms|11 ms|12 ms|12 ms|12 ms|12 ms|12 ms|12 ms|13 ms|13 ms|13 ms|13 ms|13 ms|13 ms|14 ms|14 ms|14 ms|14 ms|14 ms|14 ms|15 ms|15 ms|15 ms|15 ms|15 ms|16 ms|16 ms|16 ms|16 ms|16 ms|16 ms|17 ms|17 ms|17 ms|17 ms|17 ms|17 ms|18 ms|18 ms|18 ms|18 ms|18 ms|18 ms|19 ms|19 ms|19 ms|19 ms|19 ms|19 ms|20 ms|20 ms|20 ms|20 ms|20 ms|20 ms|21 ms|21 ms|21 ms|21 ms|21 ms|21 ms|22 ms|22 ms|22 ms|22 ms|22 ms|22 ms|23 ms|23 ms|23 ms|23 ms|23 ms|23 ms|24 ms|24 ms|24 ms|24 ms|24 ms|24 ms|25 ms|25 ms|25 ms|25 ms|25 ms|25 ms|26 ms|26 ms|26 ms|26 ms|26 ms|26 ms|27 ms|27 ms|27 ms|27 ms|27 ms|27 ms|28 ms|28 ms|28 ms|28 ms|28 ms|28 ms|29 ms|29 ms|29 ms|29 ms|29 ms|29 ms|30 ms|30 ms|30 ms|30 ms|30 ms|30 ms|31 ms|31 ms|31 ms|31 ms|31 ms|31 ms|32 ms|32 ms|32 ms|32 ms|32 ms|32 ms|33 ms|33 ms|33 ms|33 ms|33 ms|33 ms|34 ms|34 ms|34 ms|34 ms|34 ms|34 ms|35 ms|35 ms|35 ms|35 ms|35 ms|35 ms|36 ms|36 ms|36 ms|36 ms|36 ms|37 ms|37 ms',
  blend: 'Stereo|1|3|4|6|7|9|10|12|14|15|17|18|20|21|23|25|26|28|29|31|32|34|35|37|39|40|42|43|45|46|48|Mono|51|53|54|56|57|59|60|62|64|65|67|68|70|71|73|75|76|78|79|81|82|84|85|87|89|90|92|93|95|96|Reversed',
  lowcut: '0 Hz|0 Hz|0 Hz|0 Hz|493 Hz|493 Hz|493 Hz|493 Hz|1.020 kHz|1.020 kHz|1.020 kHz|1.020 kHz|1.586 kHz|1.586 kHz|1.586 kHz|1.586 kHz|2.198 kHz|2.198 kHz|2.198 kHz|2.198 kHz|2.862 kHz|2.862 kHz|2.862 kHz|2.862 kHz|3.591 kHz|3.591 kHz|3.591 kHz|3.591 kHz|4.395 kHz|4.395 kHz|4.395 kHz|4.395 kHz|5.538 kHz|5.538 kHz|5.538 kHz|5.538 kHz|6.315 kHz|6.315 kHz|6.315 kHz|6.315 kHz|7.493 kHz|7.493 kHz|7.493 kHz|7.493 kHz|8.886 kHz|8.886 kHz|8.886 kHz|8.886 kHz|10.591 kHz|10.591 kHz|10.591 kHz|10.591 kHz|12.788 kHz|12.788 kHz|12.788 kHz|12.788 kHz|15.886 kHz|15.886 kHz|15.886 kHz|15.886 kHz|21.181 kHz|21.181 kHz|21.181 kHz|21.181 kHz',
  level107: 'Off|-48.25 dB|-42.25 dB|-38.50 dB|-36.00 dB|-34.25 dB|-32.50 dB|-31.25 dB|-30.00 dB|-29.00 dB|-28.25 dB|-27.25 dB|-26.50 dB|-26.00 dB|-25.25 dB|-24.75 dB|-24.00 dB|-23.50 dB|-23.00 dB|-22.50 dB|-22.25 dB|-21.75 dB|-21.25 dB|-21.00 dB|-20.50 dB|-20.25 dB|-20.00 dB|-19.75 dB|-19.50 dB|-19.25 dB|-19.00 dB|-18.75 dB|-18.50 dB|-18.25 dB|-18.00 dB|-17.75 dB|-17.50 dB|-17.25 dB|-17.00 dB|-16.75 dB|-16.50 dB|-16.25 dB|-16.00 dB|-15.75 dB|-15.50 dB|-15.25 dB|-15.00 dB|-14.75 dB|-14.50 dB|-14.25 dB|-14.00 dB|-13.75 dB|-13.50 dB|-13.25 dB|-13.00 dB|-12.75 dB|-12.50 dB|-12.25 dB|-12.00 dB|-11.75 dB|-11.50 dB|-11.25 dB|-11.00 dB|-10.75 dB|-10.50 dB|-10.25 dB|-10.00 dB|-9.75 dB|-9.50 dB|-9.25 dB|-9.00 dB|-8.75 dB|-8.50 dB|-8.25 dB|-8.00 dB|-7.75 dB|-7.50 dB|-7.25 dB|-7.00 dB|-6.75 dB|-6.50 dB|-6.25 dB|-6.00 dB|-5.75 dB|-5.50 dB|-5.25 dB|-5.00 dB|-4.75 dB|-4.50 dB|-4.25 dB|-4.00 dB|-3.75 dB|-3.50 dB|-3.25 dB|-3.00 dB|-2.75 dB|-2.50 dB|-2.25 dB|-2.00 dB|-1.75 dB|-1.50 dB|-1.25 dB|-1.00 dB|-0.75 dB|-0.50 dB|-0.25 dB|-0.00 dB',
  pan: 'Left|0|1|2|3|4|5|6|7|7|8|9|10|11|12|13|14|15|15|16|17|18|19|20|21|22|23|23|24|25|26|27|28|29|30|30|31|32|33|34|35|36|37|38|38|39|40|41|42|43|44|45|46|46|47|48|49|50|51|52|53|53|54|55|56|57|58|59|60|61|61|62|63|64|65|66|67|68|69|69|70|71|72|73|74|75|76|76|77|78|79|80|81|82|83|84|84|85|86|87|88|89|90|91|92|92|93|94|95|96|97|98|Right',
  doppler: 'Normal|Zoom',
  trigger: 'Continuously|Above -30 dB|Above -24 dB|Above -18 dB|Above -12 dB|Above -9 dB|Above -6 dB|Above -3 dB|Above 0 dB|Above 3 dB|Above 6 dB|Above 9 dB|Above 12 dB|Once, by key|Once, by key',
  shelf: 'Full cut|-18.00 dB|-17.00 dB|-16.00 dB|-15.00 dB|-14.00 dB|-13.00 dB|-12.00 dB|-11.00 dB|-10.00 dB|-9.00 dB|-8.00 dB|-7.00 dB|-6.00 dB|-5.50 dB|-5.00 dB|-4.50 dB|-4.00 dB|-3.50 dB|-3.00 dB|-2.50 dB|-2.00 dB|-1.50 dB|-1.00 dB|-0.50 dB|Flat|+0.50 dB|+0.50 dB|+1.00 dB|+1.00 dB|+1.50 dB|+1.50 dB|+2.00 dB|+2.00 dB|+2.50 dB|+2.50 dB|+3.00 dB|+3.00 dB|+3.50 dB|+3.50 dB|+4.00 dB|+4.00 dB|+4.50 dB|+4.50 dB|+5.00 dB|+5.00 dB|+5.50 dB|+5.50 dB|+6.00 dB|+6.00 dB',
  spatial: 'Less -6.00 dB|Less -6.00 dB|Less -5.75 dB|Less -5.50 dB|Less -5.25 dB|Less -5.00 dB|Less -4.75 dB|Less -4.50 dB|Less -4.25 dB|Less -4.00 dB|Less -3.75 dB|Less -3.50 dB|Less -3.25 dB|Less -3.00 dB|Less -2.75 dB|Less -2.50 dB|Less -2.25 dB|Less -2.00 dB|Less -1.75 dB|Less -1.50 dB|Less -1.25 dB|Less -1.00 dB|Less -0.75 dB|Less -0.50 dB|Less -0.25 dB|Flat|More +0.25 dB|More +0.50 dB|More +0.75 dB|More +1.00 dB|More +1.25 dB|More +1.50 dB|More +1.75 dB|More +2.00 dB|More +2.25 dB|More +2.50 dB|More +2.75 dB|More +3.00 dB|More +3.25 dB|More +3.50 dB|More +3.75 dB|More +4.00 dB|More +4.25 dB|More +4.50 dB|More +4.75 dB|More +5.00 dB|More +5.25 dB|More +5.50 dB|More +5.75 dB|More +6.00 dB',
  rotate: '2.9 / -72.1|2.9 / -64.2|2.9 / -56.4|2.9 / -48.5|2.9 / -40.6|2.9 / -32.8|2.9 / -24.9|2.9 / -17.1|2.8 / -16.3|2.8 / -15.6|2.8 / -14.8|2.8 / -14.1|2.8 / -13.3|2.8 / -12.6|2.8 / -11.8|2.8 / -11.1|2.7 / -10.6|2.7 / -10.2|2.7 / -9.8|2.7 / -9.4|2.6 / -8.9|2.6 / -8.5|2.6 / -8.1|2.6 / -7.7|2.5 / -7.4|2.5 / -7.1|2.4 / -6.8|2.4 / -6.5|2.4 / -6.2|2.3 / -5.9|2.3 / -5.6|2.3 / -5.3|2.2 / -5.0|2.2 / -4.8|2.1 / -4.6|2.1 / -4.4|2.0 / -4.1|2.0 / -3.9|1.9 / -3.7|1.9 / -3.5|1.8 / -3.3|1.7 / -3.1|1.7 / -2.9|1.6 / -2.8|1.5 / -2.6|1.5 / -2.4|1.4 / -2.2|1.4 / -2.1|1.3 / -1.9|1.2 / -1.8|1.1 / -1.6|1.0 / -1.5|0.9 / -1.3|0.8 / -1.2|0.7 / -1.0|0.7 / -0.9|0.6 / -0.7|0.5 / -0.6|0.4 / -0.5|0.3 / -0.4|0.2 / -0.3|0.1 / -0.2|0.0 / -0.1|Center|Center|Center|-0.1 / 0.0|-0.2 / 0.1|-0.3 / 0.2|-0.4 / 0.3|-0.5 / 0.4|-0.6 / 0.5|-0.7 / 0.6|-0.9 / 0.7|-1.0 / 0.7|-1.2 / 0.8|-1.3 / 0.9|-1.5 / 1.0|-1.6 / 1.1|-1.8 / 1.2|-1.9 / 1.3|-2.1 / 1.4|-2.2 / 1.4|-2.4 / 1.5|-2.6 / 1.5|-2.8 / 1.6|-2.9 / 1.7|-3.1 / 1.7|-3.3 / 1.8|-3.5 / 1.9|-3.7 / 1.9|-3.9 / 2.0|-4.1 / 2.0|-4.4 / 2.1|-4.6 / 2.1|-4.8 / 2.2|-5.0 / 2.2|-5.3 / 2.3|-5.6 / 2.3|-5.9 / 2.3|-6.2 / 2.4|-6.5 / 2.4|-6.8 / 2.4|-7.1 / 2.5|-7.4 / 2.5|-7.7 / 2.6|-8.1 / 2.6|-8.5 / 2.6|-8.9 / 2.6|-9.4 / 2.7|-9.8 / 2.7|-10.2 / 2.7|-10.6 / 2.7|-11.1 / 2.8|-11.8 / 2.8|-12.6 / 2.8|-13.3 / 2.8|-14.1 / 2.8|-14.8 / 2.8|-15.6 / 2.8|-16.3 / 2.8|-17.1 / 2.9|-24.9 / 2.9|-32.8 / 2.9|-40.6 / 2.9|-48.5 / 2.9|-56.4 / 2.9|-64.2 / 2.9',
  balance: '2.9 / -76.0|2.9 / -72.1|2.9 / -68.2|2.9 / -64.2|2.9 / -60.3|2.9 / -56.4|2.9 / -52.4|2.9 / -48.5|2.9 / -44.6|2.9 / -40.6|2.9 / -36.7|2.9 / -32.8|2.9 / -28.8|2.9 / -24.9|2.9 / -21.0|2.9 / -17.1|2.8 / -16.7|2.8 / -16.3|2.8 / -15.9|2.8 / -15.6|2.8 / -15.2|2.8 / -14.8|2.8 / -14.4|2.8 / -14.1|2.8 / -13.7|2.8 / -13.3|2.8 / -12.9|2.8 / -12.6|2.8 / -12.2|2.8 / -11.8|2.8 / -11.4|2.8 / -11.1|2.7 / -10.8|2.7 / -10.6|2.7 / -10.4|2.7 / -10.2|2.7 / -10.0|2.7 / -9.8|2.7 / -9.6|2.7 / -9.4|2.6 / -9.1|2.6 / -8.9|2.6 / -8.7|2.6 / -8.5|2.6 / -8.3|2.6 / -8.1|2.6 / -7.9|2.6 / -7.7|2.5 / -7.5|2.5 / -7.4|2.5 / -7.2|2.5 / -7.1|2.5 / -6.9|2.4 / -6.8|2.4 / -6.6|2.4 / -6.5|2.4 / -6.3|2.4 / -6.2|2.3 / -6.0|2.3 / -5.9|2.3 / -5.7|2.3 / -5.6|2.3 / -5.4|2.3 / -5.3|2.2 / -5.1|2.2 / -5.0|2.2 / -4.9|2.2 / -4.8|2.1 / -4.7|2.1 / -4.6|2.1 / -4.5|2.1 / -4.4|2.0 / -4.2|2.0 / -4.1|2.0 / -4.0|2.0 / -3.9|1.9 / -3.8|1.9 / -3.7|1.9 / -3.6|1.9 / -3.5|1.8 / -3.4|1.8 / -3.3|1.8 / -3.2|1.7 / -3.1|1.7 / -3.0|1.7 / -2.9|1.6 / -2.8|1.6 / -2.8|1.6 / -2.7|1.5 / -2.6|1.5 / -2.5|1.5 / -2.4|1.4 / -2.3|1.4 / -2.2|1.4 / -2.1|1.4 / -2.1|1.3 / -2.0|1.3 / -1.9|1.2 / -1.8|1.2 / -1.8|1.1 / -1.7|1.1 / -1.6|1.0 / -1.5|1.0 / -1.5|1.0 / -1.4|0.9 / -1.3|0.9 / -1.2|0.8 / -1.2|0.8 / -1.1|0.7 / -1.0|0.7 / -0.9|0.7 / -0.9|0.6 / -0.8|0.6 / -0.7|0.5 / -0.7|0.5 / -0.6|0.4 / -0.6|0.4 / -0.5|0.3 / -0.5|0.3 / -0.4|0.3 / -0.3|0.2 / -0.3|0.2 / -0.2|0.1 / -0.2|0.1 / -0.1|0.0 / -0.1|0.0 / -0.0|Center|Center|Center|-0.0 / 0.0|-0.1 / 0.0|-0.1 / 0.1|-0.2 / 0.1|-0.2 / 0.2|-0.3 / 0.2|-0.3 / 0.3|-0.4 / 0.3|-0.5 / 0.3|-0.5 / 0.4|-0.6 / 0.4|-0.6 / 0.5|-0.7 / 0.5|-0.7 / 0.6|-0.8 / 0.6|-0.9 / 0.7|-0.9 / 0.7|-1.0 / 0.7|-1.1 / 0.8|-1.2 / 0.8|-1.2 / 0.9|-1.3 / 0.9|-1.4 / 1.0|-1.5 / 1.0|-1.5 / 1.0|-1.6 / 1.1|-1.7 / 1.1|-1.8 / 1.2|-1.8 / 1.2|-1.9 / 1.3|-2.0 / 1.3|-2.1 / 1.4|-2.1 / 1.4|-2.2 / 1.4|-2.3 / 1.4|-2.4 / 1.5|-2.5 / 1.5|-2.6 / 1.5|-2.7 / 1.6|-2.8 / 1.6|-2.8 / 1.6|-2.9 / 1.7|-3.0 / 1.7|-3.1 / 1.7|-3.2 / 1.8|-3.3 / 1.8|-3.4 / 1.8|-3.5 / 1.9|-3.6 / 1.9|-3.7 / 1.9|-3.8 / 1.9|-3.9 / 2.0|-4.0 / 2.0|-4.1 / 2.0|-4.2 / 2.0|-4.4 / 2.1|-4.5 / 2.1|-4.6 / 2.1|-4.7 / 2.1|-4.8 / 2.2|-4.9 / 2.2|-5.0 / 2.2|-5.1 / 2.2|-5.3 / 2.3|-5.4 / 2.3|-5.6 / 2.3|-5.7 / 2.3|-5.9 / 2.3|-6.0 / 2.3|-6.2 / 2.4|-6.3 / 2.4|-6.5 / 2.4|-6.6 / 2.4|-6.8 / 2.4|-6.9 / 2.5|-7.1 / 2.5|-7.2 / 2.5|-7.4 / 2.5|-7.5 / 2.5|-7.7 / 2.6|-7.9 / 2.6|-8.1 / 2.6|-8.3 / 2.6|-8.5 / 2.6|-8.7 / 2.6|-8.9 / 2.6|-9.1 / 2.6|-9.4 / 2.7|-9.6 / 2.7|-9.8 / 2.7|-10.0 / 2.7|-10.2 / 2.7|-10.4 / 2.7|-10.6 / 2.7|-10.8 / 2.7|-11.1 / 2.8|-11.4 / 2.8|-11.8 / 2.8|-12.2 / 2.8|-12.6 / 2.8|-12.9 / 2.8|-13.3 / 2.8|-13.7 / 2.8|-14.1 / 2.8|-14.4 / 2.8|-14.8 / 2.8|-15.2 / 2.8|-15.6 / 2.8|-15.9 / 2.8|-16.3 / 2.8|-16.7 / 2.8|-17.1 / 2.9|-21.0 / 2.9|-24.9 / 2.9|-28.8 / 2.9|-32.8 / 2.9|-36.7 / 2.9|-40.6 / 2.9|-44.6 / 2.9|-48.5 / 2.9|-52.4 / 2.9|-56.4 / 2.9|-60.3 / 2.9|-64.2 / 2.9|-68.2 / 2.9|-72.1 / 2.9',
  swap: 'As it comes|Right inverted|Swapped|Swapped, right inverted',
  autodc: 'Off|Hold, by hand|Automatic',
  eqfreq: '30 Hz|60 Hz|90 Hz|120 Hz|150 Hz|181 Hz|212 Hz|243 Hz|273 Hz|304 Hz|335 Hz|367 Hz|431 Hz|493 Hz|560 Hz|621 Hz|688 Hz|752 Hz|820 Hz|885 Hz|1.0 kHz|1.0 kHz|1.1 kHz|1.2 kHz|1.3 kHz|1.5 kHz|1.6 kHz|1.8 kHz|1.9 kHz|2.1 kHz|2.2 kHz|2.4 kHz|2.5 kHz|2.7 kHz|2.9 kHz|3.0 kHz|3.4 kHz|3.8 kHz|4.2 kHz|4.6 kHz|5.1 kHz|5.5 kHz|6.0 kHz|6.6 kHz|7.2 kHz|7.8 kHz|8.5 kHz|9.3 kHz|10.1 kHz|11.0 kHz|12.8 kHz|15.0 kHz',
  q17: 'Shelf|Q 0.5|Q 1.0|Q 1.5|Q 2.0|Q 2.5|Q 3.0|Q 3.5|Q 4.0|Q 4.5|Q 5.0|Q 5.5|Q 6.0|Q 6.5|Q 7.0|Q 16|Q 32',
  q15: 'Shelf|Q 0.5|Q 1.0|Q 1.5|Q 2.0|Q 2.5|Q 3.0|Q 3.5|Q 4.0|Q 4.5|Q 5.0|Q 5.5|Q 6.0|Q 6.5|Q 7.0',
  angle: '16 deg|19 deg|23 deg|26 deg|29 deg|32 deg|36 deg|39 deg|42 deg|46 deg|49 deg|53 deg|56 deg|60 deg|64 deg|67 deg|71 deg|75 deg|79 deg|83 deg|88 deg|92 deg|97 deg|0 deg',
  ratio: '1.00:1|1.00:1|1.00:1|1.01:1|1.01:1|1.01:1|1.02:1|1.02:1|1.03:1|1.03:1|1.04:1|1.04:1|1.04:1|1.05:1|1.05:1|1.06:1|1.06:1|1.07:1|1.07:1|1.08:1|1.08:1|1.08:1|1.09:1|1.09:1|1.10:1|1.10:1|1.11:1|1.11:1|1.12:1|1.12:1|1.13:1|1.13:1|1.14:1|1.14:1|1.15:1|1.15:1|1.16:1|1.16:1|1.17:1|1.17:1|1.18:1|1.19:1|1.19:1|1.20:1|1.20:1|1.21:1|1.21:1|1.22:1|1.23:1|1.23:1|1.24:1|1.24:1|1.25:1|1.26:1|1.26:1|1.27:1|1.28:1|1.28:1|1.29:1|1.29:1|1.30:1|1.31:1|1.31:1|1.32:1|1.33:1|1.34:1|1.34:1|1.35:1|1.36:1|1.36:1|1.37:1|1.38:1|1.39:1|1.39:1|1.40:1|1.41:1|1.42:1|1.43:1|1.43:1|1.44:1|1.45:1|1.46:1|1.47:1|1.47:1|1.48:1|1.49:1|1.50:1|1.51:1|1.52:1|1.53:1|1.54:1|1.55:1|1.56:1|1.57:1|1.58:1|1.59:1|1.60:1|1.61:1|1.62:1|1.63:1|1.64:1|1.65:1|1.66:1|1.67:1|1.68:1|1.69:1|1.70:1|1.71:1|1.72:1|1.74:1|1.75:1|1.76:1|1.77:1|1.79:1|1.80:1|1.81:1|1.82:1|1.84:1|1.85:1|1.86:1|1.88:1|1.89:1|1.91:1|1.92:1|1.93:1|1.95:1|1.96:1|1.98:1|2.00:1|2.01:1|2.03:1|2.04:1|2.06:1|2.08:1|2.09:1|2.11:1|2.13:1|2.15:1|2.16:1|2.18:1|2.20:1|2.22:1|2.24:1|2.26:1|2.28:1|2.30:1|2.32:1|2.34:1|2.37:1|2.39:1|2.41:1|2.43:1|2.46:1|2.48:1|2.50:1|2.53:1|2.56:1|2.58:1|2.61:1|2.63:1|2.66:1|2.69:1|2.72:1|2.75:1|2.78:1|2.81:1|2.84:1|2.87:1|2.90:1|2.94:1|2.97:1|3.01:1|3.04:1|3.08:1|3.12:1|3.16:1|3.20:1|3.24:1|3.28:1|3.32:1|3.36:1|3.41:1|3.45:1|3.50:1|3.55:1|3.60:1|3.65:1|3.71:1|3.76:1|3.82:1|3.87:1|3.93:1|4.00:1|4.06:1|4.12:1|4.19:1|4.26:1|4.33:1|4.41:1|4.49:1|4.57:1|4.65:1|4.74:1|4.83:1|4.92:1|5.01:1|5.12:1|5.22:1|5.33:1|5.44:1|5.56:1|5.68:1|5.81:1|5.95:1|6.09:1|6.24:1|6.40:1|6.56:1|6.73:1|6.91:1|7.11:1|7.31:1|7.52:1|7.75:1|8.00:1|8.25:1|8.53:1|8.82:1|9.14:1|9.48:1|9.84:1|10.24:1|10.66:1|11.13:1|11.63:1|12.19:1|12.80:1|13.47:1|14.22:1|15.05:1|16.00:1|17.06:1|18.28:1|19.69:1|21.33:1|23.27:1|25.60:1|28.44:1|32.00:1|36.57:1|42.66:1|51.20:1|64.00:1|85.33:1|99.99:1',
  attack: '7 ms|15 ms|30 ms|60 ms|120 ms|240 ms|480 ms|960 ms',
  release: '16 ms|19 ms|24 ms|30 ms|37 ms|47 ms|58 ms|73 ms|91 ms|114 ms|142 ms|181 ms|222 ms|286 ms|363 ms|444 ms|571 ms|666 ms|800 ms|1000 ms|1333 ms|2000 ms|4000 ms',
  expand: '1.00:1|1.00:1|1.01:1|1.02:1|1.03:1|1.03:1|1.04:1|1.05:1|1.06:1|1.07:1|1.07:1|1.08:1|1.09:1|1.10:1|1.10:1|1.11:1|1.12:1|1.13:1|1.14:1|1.14:1|1.15:1|1.16:1|1.17:1|1.17:1|1.18:1|1.19:1|1.20:1|1.21:1|1.21:1|1.22:1|1.23:1|1.24:1|1.25:1|1.25:1|1.26:1|1.27:1|1.28:1|1.28:1|1.29:1|1.30:1|1.31:1|1.32:1|1.32:1|1.33:1|1.34:1|1.35:1|1.35:1|1.36:1|1.37:1|1.38:1|1.39:1|1.39:1|1.40:1|1.41:1|1.42:1|1.42:1|1.43:1|1.44:1|1.45:1|1.46:1|1.46:1|1.47:1|1.48:1|1.49:1|1.50:1|1.50:1|1.51:1|1.52:1|1.53:1|1.53:1|1.54:1|1.55:1|1.56:1|1.57:1|1.57:1|1.58:1|1.59:1|1.60:1|1.60:1|1.61:1|1.62:1|1.63:1|1.64:1|1.64:1|1.65:1|1.66:1|1.67:1|1.67:1|1.68:1|1.69:1|1.70:1|1.71:1|1.71:1|1.72:1|1.73:1|1.74:1|1.75:1|1.75:1|1.76:1|1.77:1|1.78:1|1.78:1|1.79:1|1.80:1|1.81:1|1.82:1|1.82:1|1.83:1|1.84:1|1.85:1|1.85:1|1.86:1|1.87:1|1.88:1|1.89:1|1.89:1|1.90:1|1.91:1|1.92:1|1.92:1|1.93:1|1.94:1|1.95:1|1.96:1|1.96:1|1.97:1|1.98:1|1.99:1|2.00:1|2.00:1|2.01:1|2.02:1|2.03:1|2.03:1|2.04:1|2.05:1|2.06:1|2.07:1|2.07:1|2.08:1|2.09:1|2.10:1|2.10:1|2.11:1|2.12:1|2.13:1|2.14:1|2.14:1|2.15:1|2.16:1|2.17:1|2.17:1|2.18:1|2.19:1|2.20:1|2.21:1|2.21:1|2.22:1|2.23:1|2.24:1|2.25:1|2.25:1|2.26:1|2.27:1|2.28:1|2.28:1|2.29:1|2.30:1|2.31:1|2.32:1|2.32:1|2.33:1|2.34:1|2.35:1|2.35:1|2.36:1|2.37:1|2.38:1|2.39:1|2.39:1|2.40:1|2.41:1|2.42:1|2.42:1|2.43:1|2.44:1|2.45:1|2.46:1|2.46:1|2.47:1|2.48:1|2.49:1|2.50:1|2.50:1|2.51:1|2.52:1|2.53:1|2.53:1|2.54:1|2.55:1|2.56:1|2.57:1|2.57:1|2.58:1|2.59:1|2.60:1|2.60:1|2.61:1|2.62:1|2.63:1|2.64:1|2.64:1|2.65:1|2.66:1|2.67:1|2.67:1|2.68:1|2.69:1|2.70:1|2.71:1|2.71:1|2.72:1|2.73:1|2.74:1|2.75:1|2.75:1|2.76:1|2.77:1|2.78:1|2.78:1|2.79:1|2.80:1|2.81:1|2.82:1|2.82:1|2.83:1|2.84:1|2.85:1|2.85:1|2.86:1|2.87:1|2.88:1|2.89:1|2.89:1|2.90:1|2.91:1|2.92:1|2.92:1|2.93:1|2.94:1|2.95:1|2.96:1|2.96:1|2.97:1|2.98:1',
  capture: 'At once|Above -30 dB|Above -24 dB|Above -18 dB|Above -12 dB|Above -9 dB|Above -6 dB|Above -3 dB|Above 0 dB|Above 3 dB|Above 6 dB|Above 9 dB|Above 12 dB|With the key|With the key',
  fade: 'Fast|Percussion',
  fade3: 'Fast|Percussion|Scrub',
};
/** Reverberation time in ms at the largest room, and the room factor (160ths) of each SIZE. */
export const RT = { 2: [242, 291, 329, 363, 395, 425, 454, 483, 512, 541, 570, 600, 629, 660, 691, 723, 755, 789, 824, 860, 897, 935, 975, 1017, 1061, 1106, 1154, 1203, 1256, 1311, 1369, 1430, 1495, 1564, 1637, 1715, 1799, 1888, 1984, 2088, 2200, 2321, 2453, 2598, 2757, 2932, 3126, 3344, 3588, 3864, 4179, 4543, 4967, 5468, 6069, 6802, 7719, 8897, 10468, 12666, 15963, 21456, 32441, 65393], 103: [242, 291, 329, 363, 395, 425, 454, 483, 512, 541, 570, 600, 629, 660, 691, 723, 755, 789, 824, 860, 897, 935, 975, 1017, 1061, 1106, 1154, 1203, 1256, 1311, 1369, 1430, 1495, 1564, 1637, 1715, 1799, 1888, 1984, 2088, 2200, 2321, 2453, 2598, 2757, 2932, 3126, 3344, 3588, 3864, 4179, 4543, 4967, 5468, 6069, 6802, 7719, 8897, 10468, 12666, 15963, 21456, 32441, 65393] };
export const ROOM = { 2: [16, 20, 25, 29, 34, 38, 43, 47, 52, 56, 61, 65, 70, 74, 79, 83, 88, 92, 97, 101, 106, 110, 115, 119, 124, 128, 133, 137, 142, 146, 151, 155], 103: [4, 8, 12, 16, 20, 24, 28, 32, 36, 40, 44, 48, 52, 56, 60, 64, 68, 72, 76, 80, 84, 88, 92, 96, 100, 104, 108, 112, 116, 120, 124, 128, 132, 136, 140, 144, 148, 152, 156], 104: [4, 7, 11, 14, 18, 21, 25, 28, 32, 36, 39, 43, 46, 50, 53, 57, 60, 64, 68, 71, 75, 78, 82, 85, 89, 92, 96, 100, 103, 107, 110, 114, 117, 121, 124, 128, 132, 135, 139, 142, 146, 149, 153, 156, 160] };
/** Pitch: 256ths of an octave step down and up for each half tone of INTERVAL (12 is no change). */
export const STEPS = [128, 120, 112, 104, 95, 85, 75, 64, 53, 41, 28, 14, 0, 15, 31, 48, 67, 86, 106, 128, 150, 175, 200, 227];
/** Factory programs 1-210: algorithm and name. A key is (bank - 1) * 10 + key. */
export const PRESETS = `
2~LARGE HALL
2~LARGE+STAGE
2~MEDIUM HALL
2~MEDIUM+STAGE
2~SMALL HALL
2~SMALL+STAGE
2~LARGE CHURCH
2~SMALL CHURCH
2~JAZZ HALL
2~AUTO PARK
6~MUSIC CLUB
6~LARGE ROOM
6~MEDIUM ROOM
2~SMALL ROOM
2~VERY SMALL
6~LG WOOD ROOM
6~SM WOOD ROOM
6~LARGE CHAMB.
2~SMALL CHAMB.
2~SMALL&BRIGHT
2~BRICK WALL
6~BUCKRAM
2~BIG BOTTOM
2~10W-40
2~20W-50
2~METALLICA
6~SILICA BEADS
6~INSIDE OUT
6~RICOCHET
6~VAROOM
6~A PLATE
6~SNARE PLATE
6~SMALL PLATE
6~THIN PLATE
6~FAT PLATE
0~
0~
0~
0~
0~
5~ILLUSION
5~SURFIN
5~VOC WHISPERS
5~DOUBLER
5~BACK SLAP
5~REBOUND
5~GIT IT WET
5~SUDDEN STOP
5~IN THE PAST
5~TREMELO L&R
3~4-VCE DOUBLE
3~DOUBLE DELAY
3~4-BOUNCE DLY
3~PITTERPATTER
3~X-PAN DOUBLE
3~DELAY CAVE
3~CIRCLES
3~THERE & BACK
3~SOFT ROLLER
3~ON AND ON
33~STEREO    3S
30~MONO      6S
31~MONO      3S
38~DUAL RATE CH
34~FWD&REV  1.5
33~STEREO  DRUM
38~DUAL RC DRUM
34~FWD&REV DRUM
40~STERE0 RC10
43~MONO   RC20
18~PITCH CHANGE
18~PITCH CHORUS
18~1% UP 1% DWN
18~BARBER POLE
18~HALF STEPS
18~STAIR CASE
11~XPRES SUBWAY
11~INDY CORNER
11~AIRPORT LAND
11~AIRPORT TKOF
4~THE IN_OUT
15~STEREO ADJST
130~PONS ADJUST
15~MS DECODE
15~INVERT L-R
15~CHANNEL SWAP
50~ST  PARAM EQ
50~60 HZ  NOTCH
112~MON PARAM EQ
19~PANORAMA
105~2.00=1 COMP
105~6.24=1 COMP
105~18.28=1 COMP
105~TRANSFER
105~VOX EASY
105~FM
105~NAILED
105~NOISE GATE
105~2-SLP MACH A
105~2-SLP MACH B
103~LARGE RHALL
103~LG RHALL+STG
103~MEDIUM RHALL
103~MED RHAL+STG
103~SMALL  RHALL
103~SM RHALL+STG
103~LARGE RCHRCH
103~SMALL RCHRCH
103~JAZZ RHALL
103~AUTO PARK R
103~MUSIC CLUB R
103~LARGE ROOM R
103~MEDUM ROOM R
103~SMALL ROOM R
103~VERY SMALL R
103~LARGE CHMB R
103~SMALL CHMB R
103~SM&BRIGHT  R
103~CHOROUS ROOM
103~WET & TACKY
104~VERY LG AMB
104~LG AMBIENCE
104~MED AMBIENCE
104~SM  AMBIENCE
104~STRONG AMB.
104~HEAVY AMB.
104~AMB. HALL
104~ANNOUNCER
104~CLOSET
104~GATED AMB.
103~CAR INTERIOR
2~LIVING ROOM
2~BATHROOM
104~KITCHEN AMB.
103~KELLARS CELL
104~SMALL FOLEY
104~WAREHOUSE
103~AIRHEAD
106~DIAL IT UP
103~REVERB  TAIL
37~PRIME CHORUS
37~PRIME SLAP
37~BOUNCE GLIDE
37~SWIRLS
37~HEAVY DETUNE
37~SHAKE IT UP
37~WOWZA
37~WOWZA 2
37~VOCALZ
37~PRIME FLANGE
107~MIX FINISH
107~BG VOCALS
107~DRUMS
107~AC GUITARS
107~BASS THUMP
106~CARBON MIC
106~SAXOPHONE
106~HORN BLAST
106~SOFTENER
106~SOME FUZZ
141~100HZ -12DB
141~500HZ -17DB
141~500HZ -12DB
141~1KHZ -17DB
141~1KHZ -12DB
141~10KHZ -12DB
141~30HZ SLATE
141~A-440 TUNER
120~PINK NOISE
137~BINAURAL SIM
135~CONCERT HALL
135~MEDIUM HALL
135~SMALL HALL
135~GOLD HALL
135~GUITAR HALL
135~REGGAE HALL
135~REFLEX HALL
135~BRIGHT HALL
135~DARK HALL
135~OLIVERS WELL
133~LARGE PLATE
133~DRUM  PLATE
133~VOCAL PLATE
133~VOX PLATE #2
133~SLAP PLATE
133~GUITAR PLATE
133~SHORT PLATE
133~HORN  PLATE
133~ECHO  PLATE
133~SILVER PLATE
131~WOOWOO
131~6VC KORUS
131~3VC CHORUS
131~4VC CHORUS
131~EKOZ+KORUS
131~VOCAL CHORUS
131~SOFT ECHOES
131~HARD ECHOES
131~CANYON KORUS
131~TUFF STUFF
138~CLOSET
138~TELEPHONE
138~PHARTAGE
138~STADIUM
138~DOWNSTAIRS
138~BANDSWEEP
138~BASS ECHOES
138~BAND BOUNCE
138~WHISPERS
138~EMPTY STAGE
`.trim().split('\n').map((l) => { const [a, n] = l.split('~'); return [Number(a), n]; });
export const SOURCES = "PATCH OFF|CTRL 0|MOD WL|BREATH|CTRL 3|FOOT|PORT TM|DATA ENT|VOLUME|BALANCE|CTRL 9|PAN|CTRL 11|CTRL 12|CTRL 13|CTRL 14|CTRL 15|CTRL 16|CTRL 17|CTRL 18|CTRL 19|CTRL 20|CTRL 21|CTRL 22|CTRL 23|CTRL 24|CTRL 25|CTRL 26|CTRL 27|CTRL 28|CTRL 29|CTRL 30|CTRL 31|HOLD|PORT|SOST PED|SOFT PED|SW 68|HOLD 2|SW 70|SW 71|SW 72|SW 73|SW 74|SW 75|SW 76|SW 77|SW 78|SW 79|SW 80|SW 81|SW 82|SW 83|SW 84|SW 85|SW 86|SW 87|SW 88|SW 89|SW 90|EFFECTS|TREMELO|CHORUS|CELESTE|PHASER|PITCH WL|AFTR TCH|LST NOTE|LAST VEL|NOTE EVENT";
export const NAME_CHARS = " &*.#%+-$=0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
