// Lexicon 300 (software 3.00) and 300L (3.5L): the algorithms, their settings and the texts of the values, as the units show them.
// Written by tools/lexicon/300/make_data.py from the software in an emulator. Do not edit by hand.
/** [number, name, what it is, number of settings, one line for each: number~label~group~number of values~kind~start value of the editor] */
export const ALGORITHMS = [
  [0, "Random Hall", "Hall reverb with delays that move at random", 30, `2~Reverb time~Reverb~64~time~26
0~Room size~Reverb~64~size~44
9~Time and spread~Reverb~2~t:link~0
24~Reverb level~Reverb~26~t:level26~25
8~Predelay~Reverb~501~ms2~10
5~High cut~Reverb~64~t:roll~38
4~Bass multiply~Reverb~10~t:bass~5
3~Bass crossover~Reverb~63~t:cross~12
6~Treble decay~Reverb~16~t:decay~8
25~Shelf level~Reverb~26~t:level26~19
11~Shape~Shape~256~n~90
10~Spread~Shape~256~spread~150
7~Diffusion~Shape~100~n~80
20~Spin~Shape~49~n~20
21~Wander~Shape~256~wander~60
12~Echo 1 delay~Echoes~501~ms2~10
13~Echo 1 level~Echoes~16~t:level16~0
14~Echo 2 delay~Echoes~501~ms2~14
15~Echo 2 level~Echoes~16~t:level16~0
16~Echo 3 delay~Echoes~1401~ms2~60
17~Echo 3 level~Echoes~16~t:level16~0
22~Echo 3 feedback~Echoes~31~t:feed~15
18~Echo 4 delay~Echoes~1401~ms2~70
19~Echo 4 level~Echoes~16~t:level16~0
23~Echo 4 feedback~Echoes~31~t:feed~15`],
  [1, "Random Ambience", "The early sound of a room, with a short reverb", 14, `2~Reverb time~Reverb~64~timea~16
0~Room size~Reverb~64~size~30
3~Reverb level~Reverb~26~t:level26~19
8~Predelay~Reverb~1200~smp4~0
9~Dry delay~Reverb~1200~smp4~0
4~High cut~Reverb~16~t:decay~11
7~Diffusion~Reverb~100~n~70
5~Spin~Reverb~49~n~16
6~Wander~Reverb~256~wander~40`],
  [2, "Rich Plate", "Dense reverb as from a metal plate, with six echoes", 34, `2~Reverb time~Reverb~64~time~26
0~Room size~Reverb~64~size~30
9~Time and spread~Reverb~2~t:link~0
28~Reverb level~Reverb~26~t:level26~25
8~Predelay~Reverb~501~ms2~0
5~High cut~Reverb~64~t:roll~45
4~Bass multiply~Reverb~8~t:bass~4
3~Bass crossover~Reverb~63~t:cross~12
6~Treble decay~Reverb~16~t:decay~10
11~Shape~Shape~256~n~40
10~Spread~Shape~256~spread~80
7~Diffusion~Shape~100~n~85
29~Randomness~Shape~100~chance~40
12~Echo 1 delay~Echoes~1001~ms2~0
13~Echo 1 feedback~Echoes~31~t:feed~15
14~Echo 2 delay~Echoes~1001~ms2~0
15~Echo 2 feedback~Echoes~31~t:feed~15
16~Echo 3 delay~Echoes~501~ms2~10
17~Echo 3 level~Echoes~16~t:level16~0
18~Echo 4 delay~Echoes~501~ms2~14
19~Echo 4 level~Echoes~16~t:level16~0
20~Echo 5 delay~Echoes~1401~ms2~60
21~Echo 5 level~Echoes~16~t:level16~0
22~Echo 5 feedback~Echoes~31~t:feed~15
23~Echo 6 delay~Echoes~1401~ms2~70
24~Echo 6 level~Echoes~16~t:level16~0
25~Echo 6 feedback~Echoes~31~t:feed~15`],
  [3, "Stereo Adjust", "Level, balance, tone and width for mastering", 36, `0~Level~Level~221~t:fader~172
10~Balance~Level~259~t:balance~128
9~Rotate~Level~131~t:rotate~64
13~Channels~Level~4~t:swap~0
11~De-emphasis~Level~2~t:on~0
1~Bass, stereo~Tone~50~t:shelf~25
5~Bass crossover~Tone~63~t:cross~20
8~Treble, stereo~Tone~50~t:shelf~25
6~Treble crossover~Tone~63~t:cross~35
2~Treble left~Tone~50~t:shelf~25
3~Treble right~Tone~50~t:shelf~25
7~Treble crossover left and right~Tone~63~t:cross~35
4~Spatial EQ~Width~50~t:spatial~25
30~Shuffler~Width~11~n~0
14~Delay of both~Delays~501~ms10~0
15~Delay left~Delays~501~ms10~0
17~Fine delay left~Delays~501~fine~0
16~Delay right~Delays~501~ms10~0
18~Fine delay right~Delays~501~fine~0
12~Half a sample, left~Delays~2~t:on~0
19~Feedback left~Delays~199~pct~99
20~Fine feedback left~Delays~199~pct~99
21~Feedback right~Delays~199~pct~99
22~Fine feedback right~Delays~199~pct~99
25~Correction~DC offset~3~t:null~0
23~Offset left~DC offset~199~pct~99
24~Offset right~DC offset~199~pct~99`],
  [4, "Stereo Pitch Shift", "Pitch shift of a stereo sound, or of two channels", 18, `10~Mode~Pitch~2~t:mono~1
13~Interval, left or both~Pitch~37~t:pitch~24
14~Fine, left or both~Pitch~65~t:cents~32
12~Glide, left or both~Pitch~448~t:glide~192
16~Interval right~Pitch~37~t:pitch~24
17~Fine right~Pitch~65~t:cents~32
15~Glide right~Pitch~448~t:glide~192
11~Automatic reset~Pitch~2~t:on~0
7~Predelay left~Delay~256~ms2~20
9~Feedback left~Delay~128~back~0
6~Predelay right~Delay~256~ms2~20
8~Feedback right~Delay~128~back~0
0~Band-pass~Delay~2~t:on~0`],
  [5, "Dual Delays", "Delays with feedback and cross feedback, all-passes and a flanger", 21, `0~Glide delay~Flanger~960~smp1~0
1~Base delay left~Flanger~960~smp1~0
2~Base delay right~Flanger~960~smp1~0
3~Flange level left~Flanger~199~pct~99
4~Flange level right~Flanger~199~pct~99
9~Delay left~Delays~30000~smp4~4000
10~Feedback left~Delays~199~pct~129
11~Delay right~Delays~30000~smp4~6000
12~Feedback right~Delays~199~pct~129
13~Delay left to right~Delays~30000~smp4~0
14~Feedback left to right~Delays~199~pct~99
15~Delay right to left~Delays~30000~smp4~0
16~Feedback right to left~Delays~199~pct~99
5~All-pass delay left~All-pass~480~smp1~0
6~All-pass gain left~All-pass~192~n~0
7~All-pass delay right~All-pass~480~smp1~0
8~All-pass gain right~All-pass~192~n~0
17~Output delay left~Output~30000~smp4~0
19~Output pan left~Output~128~pan~0
18~Output delay right~Output~30000~smp4~0
20~Output pan right~Output~128~pan~127`],
  [6, "Chamber", "Reverb with a stereo output from one input", 11, `5~Reverb time~Reverb~64~time~26
0~Room size~Reverb~112~size~40
9~Time and spread~Reverb~2~t:link~0
4~Predelay~Reverb~501~ms2~5
2~Bass multiply~Reverb~10~t:bass~5
1~Bass crossover~Reverb~63~t:cross~12
3~Treble decay~Reverb~16~t:decay~8
8~Shape~Shape~256~n~40
7~Spread~Shape~256~spread~90
10~Diffusion~Shape~100~n~80
6~Randomness~Shape~100~chance~40`],
  [7, "Mono Pitch Shift", "Pitch shift of one channel", 8, `5~Interval~Pitch~37~t:pitch~24
6~Fine~Pitch~65~t:cents~32
4~Glide~Pitch~448~t:glide~192
0~Predelay~Delay~256~ms2~20
1~Feedback~Delay~128~back~0
7~Band-pass~Delay~2~t:on~0`],
  [8, "Compressor", "Compressor and expander", 9, `0~Delay~Compressor~25~ms2~2
1~Slope~Compressor~255~t:slope~170
3~Threshold~Compressor~41~t:thresh~18
2~Most gain~Compressor~25~t:gain~6
4~Attack~Compressor~8~t:attack~2
5~Release~Compressor~23~t:release~10
6~Expander slope~Expander~255~expand~0
8~Expander threshold~Expander~71~t:thresh~60
7~Most expansion~Expander~25~t:gain~12`],
  [9, "PONS", "Noise shaping for a digital output with 16 bits", 2, `0~PONS~PONS~2~t:on~1
1~Dither~PONS~255~n~127`],
  [10, "Small Stereo Adjust", "Level, balance and tone, to go in front of another effect", 11, `0~Level~Level~221~t:fader~172
1~Balance~Level~259~t:balance~128
2~Rotate~Level~131~t:rotate~64
10~Channels~Level~4~t:swap~0
4~Bass left~Tone~50~t:shelf~25
5~Bass right~Tone~50~t:shelf~25
8~Bass crossover~Tone~63~t:cross~20
6~Treble left~Tone~50~t:shelf~25
7~Treble right~Tone~50~t:shelf~25
9~Treble crossover~Tone~63~t:cross~35
3~Spatial EQ~Tone~50~t:spatial~25`],
];
export const TEXTS = {
  link: "Follow the size|Free",
  level26: "Off|-48 dB|-42 dB|-39 dB|-36 dB|-33 dB|-30 dB|-27 dB|-24 dB|-22 dB|-20 dB|-18 dB|-16 dB|-14 dB|-12 dB|-10 dB|-9 dB|-8 dB|-7 dB|-6 dB|-5 dB|-4 dB|-3 dB|-2 dB|-1 dB|Full",
  roll: "0.1 kHz|0.1 kHz|0.2 kHz|0.4 kHz|0.5 kHz|0.6 kHz|0.8 kHz|0.9 kHz|1.0 kHz|1.2 kHz|1.3 kHz|1.4 kHz|1.6 kHz|1.7 kHz|1.9 kHz|2.0 kHz|2.2 kHz|2.4 kHz|2.5 kHz|2.7 kHz|2.9 kHz|3.0 kHz|3.2 kHz|3.4 kHz|3.6 kHz|3.8 kHz|4.0 kHz|4.2 kHz|4.4 kHz|4.6 kHz|4.8 kHz|5.1 kHz|5.5 kHz|5.5 kHz|5.8 kHz|6.0 kHz|6.3 kHz|6.6 kHz|6.9 kHz|7.2 kHz|7.5 kHz|7.8 kHz|8.2 kHz|8.5 kHz|8.9 kHz|9.3 kHz|9.7 kHz|10.1 kHz|10.6 kHz|11.1 kHz|11.6 kHz|12.2 kHz|12.8 kHz|13.5 kHz|14.2 kHz|15.0 kHz|15.9 kHz|16.9 kHz|18.1 kHz|19.5 kHz|21.2 kHz|23.4 kHz|26.5 kHz|Flat",
  bass: "x 0.2|x 0.4|x 0.6|x 0.8|x 1.0|x 1.2|x 1.5|x 2.0|x 3.0|x 4.0",
  cross: "0.1 kHz|0.1 kHz|0.2 kHz|0.4 kHz|0.5 kHz|0.6 kHz|0.8 kHz|0.9 kHz|1.0 kHz|1.2 kHz|1.3 kHz|1.4 kHz|1.6 kHz|1.7 kHz|1.9 kHz|2.0 kHz|2.2 kHz|2.4 kHz|2.5 kHz|2.7 kHz|2.9 kHz|3.0 kHz|3.2 kHz|3.4 kHz|3.6 kHz|3.8 kHz|4.0 kHz|4.2 kHz|4.4 kHz|4.6 kHz|4.8 kHz|5.1 kHz|5.5 kHz|5.5 kHz|5.8 kHz|6.0 kHz|6.3 kHz|6.6 kHz|6.9 kHz|7.2 kHz|7.5 kHz|7.8 kHz|8.2 kHz|8.5 kHz|8.9 kHz|9.3 kHz|9.7 kHz|10.1 kHz|10.6 kHz|11.1 kHz|11.6 kHz|12.2 kHz|12.8 kHz|13.5 kHz|14.2 kHz|15.0 kHz|15.9 kHz|16.9 kHz|18.1 kHz|19.5 kHz|21.2 kHz|23.4 kHz|26.5 kHz",
  decay: "0.5 kHz|0.5 kHz|1.0 kHz|1.6 kHz|2.2 kHz|2.9 kHz|3.6 kHz|4.4 kHz|5.5 kHz|6.3 kHz|7.5 kHz|8.9 kHz|10.6 kHz|12.8 kHz|15.9 kHz|21.2 kHz",
  level16: "Off|-24.0 dB|-18.0 dB|-14.5 dB|-12.0 dB|-10.1 dB|-8.5 dB|-7.2 dB|-6.0 dB|-5.0 dB|-4.0 dB|-3.3 dB|-2.5 dB|-1.8 dB|-1.0 dB|Full",
  feed: "-93 %|-87 %|-81 %|-75 %|-68 %|-62 %|-56 %|-50 %|-43 %|-37 %|-31 %|-25 %|-18 %|-12 %|-6 %|0 %|6 %|12 %|18 %|25 %|31 %|37 %|43 %|50 %|56 %|62 %|68 %|75 %|81 %|87 %|93 %",
  fader: "Off|-72.00 dB|-71.50 dB|-71.00 dB|-70.50 dB|-70.00 dB|-69.50 dB|-69.00 dB|-68.50 dB|-68.00 dB|-67.50 dB|-67.00 dB|-66.50 dB|-66.00 dB|-65.50 dB|-65.00 dB|-64.50 dB|-64.00 dB|-63.50 dB|-63.00 dB|-62.50 dB|-62.00 dB|-61.50 dB|-61.00 dB|-60.50 dB|-60.00 dB|-59.50 dB|-59.00 dB|-58.50 dB|-58.00 dB|-57.50 dB|-57.00 dB|-56.50 dB|-56.00 dB|-55.50 dB|-55.00 dB|-54.50 dB|-54.00 dB|-53.50 dB|-53.00 dB|-52.50 dB|-52.00 dB|-51.50 dB|-51.00 dB|-50.50 dB|-50.00 dB|-49.50 dB|-49.00 dB|-48.50 dB|-48.00 dB|-47.50 dB|-47.00 dB|-46.50 dB|-46.00 dB|-45.50 dB|-45.00 dB|-44.50 dB|-44.00 dB|-43.50 dB|-43.00 dB|-42.50 dB|-42.00 dB|-41.50 dB|-41.00 dB|-40.50 dB|-40.00 dB|-39.50 dB|-39.00 dB|-38.50 dB|-38.00 dB|-37.50 dB|-37.00 dB|-36.50 dB|-36.00 dB|-35.50 dB|-35.00 dB|-34.50 dB|-34.00 dB|-33.50 dB|-33.00 dB|-32.50 dB|-32.00 dB|-31.50 dB|-31.00 dB|-30.50 dB|-30.00 dB|-29.50 dB|-29.00 dB|-28.50 dB|-28.00 dB|-27.50 dB|-27.00 dB|-26.50 dB|-26.00 dB|-25.50 dB|-25.00 dB|-24.50 dB|-24.00 dB|-23.50 dB|-23.00 dB|-22.50 dB|-22.00 dB|-21.50 dB|-21.00 dB|-20.50 dB|-20.00 dB|-19.50 dB|-19.00 dB|-18.50 dB|-18.00 dB|-17.50 dB|-17.00 dB|-16.50 dB|-16.00 dB|-15.50 dB|-15.00 dB|-14.50 dB|-14.00 dB|-13.50 dB|-13.00 dB|-12.50 dB|-12.00 dB|-11.75 dB|-11.50 dB|-11.25 dB|-11.00 dB|-10.75 dB|-10.50 dB|-10.25 dB|-10.00 dB|-9.75 dB|-9.50 dB|-9.25 dB|-9.00 dB|-8.75 dB|-8.50 dB|-8.25 dB|-8.00 dB|-7.75 dB|-7.50 dB|-7.25 dB|-7.00 dB|-6.75 dB|-6.50 dB|-6.25 dB|-6.00 dB|-5.75 dB|-5.50 dB|-5.25 dB|-5.00 dB|-4.75 dB|-4.50 dB|-4.25 dB|-4.00 dB|-3.75 dB|-3.50 dB|-3.25 dB|-3.00 dB|-2.75 dB|-2.50 dB|-2.25 dB|-2.00 dB|-1.75 dB|-1.50 dB|-1.25 dB|-1.00 dB|-0.75 dB|-0.50 dB|-0.25 dB|0 dB|0 dB|0 dB|0 dB|+0.25 dB|+0.50 dB|+0.75 dB|+1.00 dB|+1.25 dB|+1.50 dB|+1.75 dB|+2.00 dB|+2.25 dB|+2.50 dB|+2.75 dB|+3.00 dB|+3.25 dB|+3.50 dB|+3.75 dB|+4.00 dB|+4.25 dB|+4.50 dB|+4.75 dB|+5.00 dB|+5.25 dB|+5.50 dB|+5.75 dB|+6.00 dB|+6.25 dB|+6.50 dB|+6.75 dB|+7.00 dB|+7.25 dB|+7.50 dB|+7.75 dB|+8.00 dB|+8.25 dB|+8.50 dB|+8.75 dB|+9.00 dB|+9.25 dB|+9.50 dB|+9.75 dB|+10.00 dB|+10.25 dB|+10.50 dB|+10.75 dB|+11.00 dB|+11.25 dB|+11.50 dB|+11.75 dB|+12.00 dB",
  balance: "L +2.9 dB, R -76.0 dB|L +2.9 dB, R -72.1 dB|L +2.9 dB, R -68.2 dB|L +2.9 dB, R -64.3 dB|L +2.9 dB, R -60.4 dB|L +2.9 dB, R -56.5 dB|L +2.9 dB, R -52.6 dB|L +2.9 dB, R -48.7 dB|L +2.9 dB, R -44.8 dB|L +2.9 dB, R -40.9 dB|L +2.9 dB, R -37.0 dB|L +2.9 dB, R -33.1 dB|L +2.9 dB, R -29.2 dB|L +2.9 dB, R -25.3 dB|L +2.9 dB, R -21.4 dB|L +2.9 dB, R -17.5 dB|L +2.8 dB, R -16.7 dB|L +2.8 dB, R -16.4 dB|L +2.8 dB, R -16.0 dB|L +2.8 dB, R -15.6 dB|L +2.8 dB, R -15.2 dB|L +2.8 dB, R -14.9 dB|L +2.8 dB, R -14.5 dB|L +2.8 dB, R -14.1 dB|L +2.8 dB, R -13.7 dB|L +2.8 dB, R -13.4 dB|L +2.8 dB, R -13.0 dB|L +2.8 dB, R -12.6 dB|L +2.8 dB, R -12.3 dB|L +2.8 dB, R -11.9 dB|L +2.8 dB, R -11.5 dB|L +2.8 dB, R -11.1 dB|L +2.7 dB, R -10.9 dB|L +2.7 dB, R -10.7 dB|L +2.7 dB, R -10.5 dB|L +2.7 dB, R -10.3 dB|L +2.7 dB, R -10.0 dB|L +2.7 dB, R -9.8 dB|L +2.7 dB, R -9.6 dB|L +2.7 dB, R -9.4 dB|L +2.6 dB, R -9.2 dB|L +2.6 dB, R -9.0 dB|L +2.6 dB, R -8.8 dB|L +2.6 dB, R -8.6 dB|L +2.6 dB, R -8.4 dB|L +2.6 dB, R -8.2 dB|L +2.6 dB, R -7.9 dB|L +2.6 dB, R -7.7 dB|L +2.5 dB, R -7.6 dB|L +2.5 dB, R -7.4 dB|L +2.5 dB, R -7.3 dB|L +2.5 dB, R -7.1 dB|L +2.5 dB, R -7.0 dB|L +2.4 dB, R -6.8 dB|L +2.4 dB, R -6.7 dB|L +2.4 dB, R -6.5 dB|L +2.4 dB, R -6.4 dB|L +2.4 dB, R -6.2 dB|L +2.4 dB, R -6.1 dB|L +2.3 dB, R -5.9 dB|L +2.3 dB, R -5.8 dB|L +2.3 dB, R -5.6 dB|L +2.3 dB, R -5.5 dB|L +2.3 dB, R -5.3 dB|L +2.2 dB, R -5.2 dB|L +2.2 dB, R -5.1 dB|L +2.2 dB, R -5.0 dB|L +2.2 dB, R -4.9 dB|L +2.1 dB, R -4.7 dB|L +2.1 dB, R -4.6 dB|L +2.1 dB, R -4.5 dB|L +2.1 dB, R -4.4 dB|L +2.0 dB, R -4.3 dB|L +2.0 dB, R -4.2 dB|L +2.0 dB, R -4.1 dB|L +2.0 dB, R -4.0 dB|L +1.9 dB, R -3.9 dB|L +1.9 dB, R -3.7 dB|L +1.9 dB, R -3.6 dB|L +1.9 dB, R -3.5 dB|L +1.8 dB, R -3.4 dB|L +1.8 dB, R -3.3 dB|L +1.8 dB, R -3.2 dB|L +1.7 dB, R -3.2 dB|L +1.7 dB, R -3.1 dB|L +1.7 dB, R -3.0 dB|L +1.7 dB, R -2.9 dB|L +1.6 dB, R -2.8 dB|L +1.6 dB, R -2.7 dB|L +1.6 dB, R -2.6 dB|L +1.5 dB, R -2.5 dB|L +1.5 dB, R -2.5 dB|L +1.5 dB, R -2.4 dB|L +1.4 dB, R -2.3 dB|L +1.4 dB, R -2.2 dB|L +1.4 dB, R -2.1 dB|L +1.3 dB, R -2.0 dB|L +1.3 dB, R -2.0 dB|L +1.3 dB, R -1.9 dB|L +1.2 dB, R -1.8 dB|L +1.2 dB, R -1.7 dB|L +1.1 dB, R -1.7 dB|L +1.1 dB, R -1.6 dB|L +1.0 dB, R -1.5 dB|L +1.0 dB, R -1.4 dB|L +0.9 dB, R -1.4 dB|L +0.9 dB, R -1.3 dB|L +0.9 dB, R -1.2 dB|L +0.8 dB, R -1.1 dB|L +0.8 dB, R -1.1 dB|L +0.7 dB, R -1.0 dB|L +0.7 dB, R -0.9 dB|L +0.6 dB, R -0.8 dB|L +0.6 dB, R -0.8 dB|L +0.6 dB, R -0.7 dB|L +0.5 dB, R -0.7 dB|L +0.5 dB, R -0.6 dB|L +0.4 dB, R -0.6 dB|L +0.4 dB, R -0.5 dB|L +0.3 dB, R -0.5 dB|L +0.3 dB, R -0.4 dB|L +0.3 dB, R -0.3 dB|L +0.2 dB, R -0.3 dB|L +0.2 dB, R -0.2 dB|L +0.1 dB, R -0.2 dB|L +0.1 dB, R -0.1 dB|L +0.0 dB, R -0.1 dB|L +0.0 dB, R -0.0 dB|Center|Center|Center|L -0.0 dB, R +0.0 dB|L -0.1 dB, R +0.0 dB|L -0.1 dB, R +0.1 dB|L -0.2 dB, R +0.1 dB|L -0.2 dB, R +0.2 dB|L -0.3 dB, R +0.2 dB|L -0.3 dB, R +0.3 dB|L -0.4 dB, R +0.3 dB|L -0.5 dB, R +0.3 dB|L -0.5 dB, R +0.4 dB|L -0.6 dB, R +0.4 dB|L -0.6 dB, R +0.5 dB|L -0.7 dB, R +0.5 dB|L -0.7 dB, R +0.6 dB|L -0.8 dB, R +0.6 dB|L -0.8 dB, R +0.6 dB|L -0.9 dB, R +0.7 dB|L -1.0 dB, R +0.7 dB|L -1.1 dB, R +0.8 dB|L -1.1 dB, R +0.8 dB|L -1.2 dB, R +0.9 dB|L -1.3 dB, R +0.9 dB|L -1.4 dB, R +0.9 dB|L -1.4 dB, R +1.0 dB|L -1.5 dB, R +1.0 dB|L -1.6 dB, R +1.1 dB|L -1.7 dB, R +1.1 dB|L -1.7 dB, R +1.2 dB|L -1.8 dB, R +1.2 dB|L -1.9 dB, R +1.3 dB|L -2.0 dB, R +1.3 dB|L -2.0 dB, R +1.3 dB|L -2.1 dB, R +1.4 dB|L -2.2 dB, R +1.4 dB|L -2.3 dB, R +1.4 dB|L -2.4 dB, R +1.5 dB|L -2.5 dB, R +1.5 dB|L -2.5 dB, R +1.5 dB|L -2.6 dB, R +1.6 dB|L -2.7 dB, R +1.6 dB|L -2.8 dB, R +1.6 dB|L -2.9 dB, R +1.7 dB|L -3.0 dB, R +1.7 dB|L -3.1 dB, R +1.7 dB|L -3.2 dB, R +1.7 dB|L -3.2 dB, R +1.8 dB|L -3.3 dB, R +1.8 dB|L -3.4 dB, R +1.8 dB|L -3.5 dB, R +1.9 dB|L -3.6 dB, R +1.9 dB|L -3.7 dB, R +1.9 dB|L -3.9 dB, R +1.9 dB|L -4.0 dB, R +2.0 dB|L -4.1 dB, R +2.0 dB|L -4.2 dB, R +2.0 dB|L -4.3 dB, R +2.0 dB|L -4.4 dB, R +2.1 dB|L -4.5 dB, R +2.1 dB|L -4.6 dB, R +2.1 dB|L -4.7 dB, R +2.1 dB|L -4.9 dB, R +2.2 dB|L -5.0 dB, R +2.2 dB|L -5.1 dB, R +2.2 dB|L -5.2 dB, R +2.2 dB|L -5.3 dB, R +2.3 dB|L -5.5 dB, R +2.3 dB|L -5.6 dB, R +2.3 dB|L -5.8 dB, R +2.3 dB|L -5.9 dB, R +2.3 dB|L -6.1 dB, R +2.4 dB|L -6.2 dB, R +2.4 dB|L -6.4 dB, R +2.4 dB|L -6.5 dB, R +2.4 dB|L -6.7 dB, R +2.4 dB|L -6.8 dB, R +2.4 dB|L -7.0 dB, R +2.5 dB|L -7.1 dB, R +2.5 dB|L -7.3 dB, R +2.5 dB|L -7.4 dB, R +2.5 dB|L -7.6 dB, R +2.5 dB|L -7.7 dB, R +2.6 dB|L -7.9 dB, R +2.6 dB|L -8.2 dB, R +2.6 dB|L -8.4 dB, R +2.6 dB|L -8.6 dB, R +2.6 dB|L -8.8 dB, R +2.6 dB|L -9.0 dB, R +2.6 dB|L -9.2 dB, R +2.6 dB|L -9.4 dB, R +2.7 dB|L -9.6 dB, R +2.7 dB|L -9.8 dB, R +2.7 dB|L -10.0 dB, R +2.7 dB|L -10.3 dB, R +2.7 dB|L -10.5 dB, R +2.7 dB|L -10.7 dB, R +2.7 dB|L -10.9 dB, R +2.7 dB|L -11.1 dB, R +2.8 dB|L -11.5 dB, R +2.8 dB|L -11.9 dB, R +2.8 dB|L -12.3 dB, R +2.8 dB|L -12.6 dB, R +2.8 dB|L -13.0 dB, R +2.8 dB|L -13.4 dB, R +2.8 dB|L -13.7 dB, R +2.8 dB|L -14.1 dB, R +2.8 dB|L -14.5 dB, R +2.8 dB|L -14.9 dB, R +2.8 dB|L -15.2 dB, R +2.8 dB|L -15.6 dB, R +2.8 dB|L -16.0 dB, R +2.8 dB|L -16.4 dB, R +2.8 dB|L -16.7 dB, R +2.8 dB|L -17.5 dB, R +2.9 dB|L -21.4 dB, R +2.9 dB|L -25.3 dB, R +2.9 dB|L -29.2 dB, R +2.9 dB|L -33.1 dB, R +2.9 dB|L -37.0 dB, R +2.9 dB|L -40.9 dB, R +2.9 dB|L -44.8 dB, R +2.9 dB|L -48.7 dB, R +2.9 dB|L -52.6 dB, R +2.9 dB|L -56.5 dB, R +2.9 dB|L -60.4 dB, R +2.9 dB|L -64.3 dB, R +2.9 dB|L -68.2 dB, R +2.9 dB|L -72.1 dB, R +2.9 dB|L -76.0 dB, R +2.9 dB",
  rotate: "L +2.9 dB, R -72.2 dB|L +2.9 dB, R -64.5 dB|L +2.9 dB, R -56.7 dB|L +2.9 dB, R -49.0 dB|L +2.9 dB, R -41.2 dB|L +2.9 dB, R -33.5 dB|L +2.9 dB, R -25.8 dB|L +2.9 dB, R -18.0 dB|L +2.8 dB, R -16.4 dB|L +2.8 dB, R -15.7 dB|L +2.8 dB, R -14.9 dB|L +2.8 dB, R -14.2 dB|L +2.8 dB, R -13.5 dB|L +2.8 dB, R -12.7 dB|L +2.8 dB, R -12.0 dB|L +2.8 dB, R -11.2 dB|L +2.7 dB, R -10.7 dB|L +2.7 dB, R -10.3 dB|L +2.7 dB, R -9.9 dB|L +2.7 dB, R -9.5 dB|L +2.6 dB, R -9.1 dB|L +2.6 dB, R -8.6 dB|L +2.6 dB, R -8.2 dB|L +2.6 dB, R -7.8 dB|L +2.5 dB, R -7.5 dB|L +2.5 dB, R -7.2 dB|L +2.5 dB, R -6.9 dB|L +2.4 dB, R -6.6 dB|L +2.4 dB, R -6.3 dB|L +2.3 dB, R -6.0 dB|L +2.3 dB, R -5.7 dB|L +2.3 dB, R -5.4 dB|L +2.2 dB, R -5.1 dB|L +2.2 dB, R -4.9 dB|L +2.1 dB, R -4.7 dB|L +2.1 dB, R -4.5 dB|L +2.0 dB, R -4.3 dB|L +2.0 dB, R -4.0 dB|L +1.9 dB, R -3.8 dB|L +1.9 dB, R -3.6 dB|L +1.8 dB, R -3.4 dB|L +1.8 dB, R -3.2 dB|L +1.7 dB, R -3.0 dB|L +1.6 dB, R -2.9 dB|L +1.6 dB, R -2.7 dB|L +1.5 dB, R -2.5 dB|L +1.5 dB, R -2.4 dB|L +1.4 dB, R -2.2 dB|L +1.3 dB, R -2.0 dB|L +1.2 dB, R -1.9 dB|L +1.2 dB, R -1.7 dB|L +1.1 dB, R -1.6 dB|L +1.0 dB, R -1.4 dB|L +0.9 dB, R -1.3 dB|L +0.8 dB, R -1.1 dB|L +0.7 dB, R -1.0 dB|L +0.6 dB, R -0.8 dB|L +0.6 dB, R -0.7 dB|L +0.5 dB, R -0.6 dB|L +0.4 dB, R -0.5 dB|L +0.3 dB, R -0.4 dB|L +0.2 dB, R -0.3 dB|L +0.1 dB, R -0.2 dB|L +0.0 dB, R -0.1 dB|Center|Center|Center|L -0.1 dB, R +0.0 dB|L -0.2 dB, R +0.1 dB|L -0.3 dB, R +0.2 dB|L -0.4 dB, R +0.3 dB|L -0.5 dB, R +0.4 dB|L -0.6 dB, R +0.5 dB|L -0.7 dB, R +0.6 dB|L -0.8 dB, R +0.6 dB|L -1.0 dB, R +0.7 dB|L -1.1 dB, R +0.8 dB|L -1.3 dB, R +0.9 dB|L -1.4 dB, R +1.0 dB|L -1.6 dB, R +1.1 dB|L -1.7 dB, R +1.2 dB|L -1.9 dB, R +1.2 dB|L -2.0 dB, R +1.3 dB|L -2.2 dB, R +1.4 dB|L -2.4 dB, R +1.5 dB|L -2.5 dB, R +1.5 dB|L -2.7 dB, R +1.6 dB|L -2.9 dB, R +1.6 dB|L -3.0 dB, R +1.7 dB|L -3.2 dB, R +1.8 dB|L -3.4 dB, R +1.8 dB|L -3.6 dB, R +1.9 dB|L -3.8 dB, R +1.9 dB|L -4.0 dB, R +2.0 dB|L -4.3 dB, R +2.0 dB|L -4.5 dB, R +2.1 dB|L -4.7 dB, R +2.1 dB|L -4.9 dB, R +2.2 dB|L -5.1 dB, R +2.2 dB|L -5.4 dB, R +2.3 dB|L -5.7 dB, R +2.3 dB|L -6.0 dB, R +2.3 dB|L -6.3 dB, R +2.4 dB|L -6.6 dB, R +2.4 dB|L -6.9 dB, R +2.5 dB|L -7.2 dB, R +2.5 dB|L -7.5 dB, R +2.5 dB|L -7.8 dB, R +2.6 dB|L -8.2 dB, R +2.6 dB|L -8.6 dB, R +2.6 dB|L -9.1 dB, R +2.6 dB|L -9.5 dB, R +2.7 dB|L -9.9 dB, R +2.7 dB|L -10.3 dB, R +2.7 dB|L -10.7 dB, R +2.7 dB|L -11.2 dB, R +2.8 dB|L -12.0 dB, R +2.8 dB|L -12.7 dB, R +2.8 dB|L -13.5 dB, R +2.8 dB|L -14.2 dB, R +2.8 dB|L -14.9 dB, R +2.8 dB|L -15.7 dB, R +2.8 dB|L -16.4 dB, R +2.8 dB|L -18.0 dB, R +2.9 dB|L -25.8 dB, R +2.9 dB|L -33.5 dB, R +2.9 dB|L -41.2 dB, R +2.9 dB|L -49.0 dB, R +2.9 dB|L -56.7 dB, R +2.9 dB|L -64.5 dB, R +2.9 dB|L -72.2 dB, R +2.9 dB",
  swap: "+L +R|+L -R|+R +L|-R +L",
  on: "Off|On",
  shelf: "Cut|-18 dB|-17 dB|-16 dB|-15 dB|-14 dB|-13 dB|-12 dB|-11 dB|-10 dB|-9 dB|-8 dB|-7 dB|-6.0 dB|-5.5 dB|-5.0 dB|-4.5 dB|-4.0 dB|-3.5 dB|-3.0 dB|-2.5 dB|-2.0 dB|-1.5 dB|-1.0 dB|-0.5 dB|Flat|+0.5 dB|+0.5 dB|+1.0 dB|+1.0 dB|+1.5 dB|+1.5 dB|+2.0 dB|+2.0 dB|+2.5 dB|+2.5 dB|+3.0 dB|+3.0 dB|+3.5 dB|+3.5 dB|+4.0 dB|+4.0 dB|+4.5 dB|+4.5 dB|+5.0 dB|+5.0 dB|+5.5 dB|+5.5 dB|+6.0 dB|+6.0 dB",
  spatial: "Cut|-6.00 dB|-5.75 dB|-5.50 dB|-5.25 dB|-5.00 dB|-4.75 dB|-4.50 dB|-4.25 dB|-4.00 dB|-3.75 dB|-3.50 dB|-3.25 dB|-3.00 dB|-2.75 dB|-2.50 dB|-2.25 dB|-2.00 dB|-1.75 dB|-1.50 dB|-1.25 dB|-1.00 dB|-0.75 dB|-0.50 dB|-0.25 dB|Flat|+0.25 dB|+0.50 dB|+0.75 dB|+1.00 dB|+1.25 dB|+1.50 dB|+1.75 dB|+2.00 dB|+2.25 dB|+2.50 dB|+2.75 dB|+3.00 dB|+3.25 dB|+3.50 dB|+3.75 dB|+4.00 dB|+4.25 dB|+4.50 dB|+4.75 dB|+5.00 dB|+5.25 dB|+5.50 dB|+5.75 dB|+6.00 dB",
  null: "Reset|By hand|Automatic",
  mono: "Mono|Stereo",
  pitch: "2 octaves down|Major 14th down|Minor 14th down|Major 13th down|Minor 13th down|Perfect 12th down|Diminished 12th down|Perfect 11th down|Major 10th down|Minor 10th down|Major 9th down|Minor 9th down|Octave down|Major 7th down|Minor 7th down|Major 6th down|Minor 6th down|Perfect 5th down|Diminished 5th down|Perfect 4th down|Major 3rd down|Minor 3rd down|Major 2nd down|Minor 2nd down|No change|Minor 2nd up|Major 2nd up|Minor 3rd up|Major 3rd up|Perfect 4th up|Diminished 5th up|Perfect 5th up|Minor 6th up|Major 6th up|Minor 7th up|Major 7th up|Octave up",
  cents: "-229 cents|-221 cents|-214 cents|-207 cents|-200 cents|-193 cents|-186 cents|-179 cents|-171 cents|-164 cents|-157 cents|-150 cents|-143 cents|-136 cents|-129 cents|-121 cents|-114 cents|-107 cents|-100 cents|-93 cents|-86 cents|-79 cents|-71 cents|-64 cents|-57 cents|-50 cents|-43 cents|-36 cents|-29 cents|-21 cents|-14 cents|-7 cents|0 cents|+7 cents|+14 cents|+21 cents|+29 cents|+36 cents|+43 cents|+50 cents|+57 cents|+64 cents|+71 cents|+79 cents|+86 cents|+93 cents|+100 cents|+107 cents|+114 cents|+121 cents|+129 cents|+136 cents|+143 cents|+150 cents|+157 cents|+164 cents|+171 cents|+179 cents|+186 cents|+193 cents|+200 cents|+207 cents|+214 cents|+221 cents|+229 cents",
  glide: "25 %|25 %|26 %|26 %|27 %|27 %|27 %|28 %|28 %|29 %|29 %|29 %|30 %|30 %|30 %|31 %|31 %|32 %|32 %|32 %|33 %|33 %|34 %|34 %|34 %|35 %|35 %|36 %|36 %|36 %|37 %|37 %|38 %|38 %|38 %|39 %|39 %|39 %|40 %|40 %|41 %|41 %|41 %|42 %|42 %|43 %|43 %|43 %|44 %|44 %|45 %|45 %|45 %|46 %|46 %|46 %|47 %|47 %|48 %|48 %|48 %|49 %|49 %|50 %|50 %|50 %|51 %|51 %|52 %|52 %|52 %|53 %|53 %|54 %|54 %|54 %|55 %|55 %|55 %|56 %|56 %|57 %|57 %|57 %|58 %|58 %|59 %|59 %|59 %|60 %|60 %|61 %|61 %|61 %|62 %|62 %|63 %|63 %|63 %|64 %|64 %|64 %|65 %|65 %|66 %|66 %|66 %|67 %|67 %|68 %|68 %|68 %|69 %|69 %|70 %|70 %|70 %|71 %|71 %|71 %|72 %|72 %|73 %|73 %|73 %|74 %|74 %|75 %|75 %|75 %|76 %|76 %|77 %|77 %|77 %|78 %|78 %|79 %|79 %|79 %|80 %|80 %|80 %|81 %|81 %|82 %|82 %|82 %|83 %|83 %|84 %|84 %|84 %|85 %|85 %|86 %|86 %|86 %|87 %|87 %|88 %|88 %|88 %|89 %|89 %|89 %|90 %|90 %|91 %|91 %|91 %|92 %|92 %|93 %|93 %|93 %|94 %|94 %|95 %|95 %|95 %|96 %|96 %|96 %|97 %|97 %|98 %|98 %|98 %|99 %|99 %|100 %|100 %|100 %|101 %|101 %|102 %|102 %|102 %|103 %|103 %|104 %|104 %|104 %|105 %|105 %|105 %|106 %|106 %|107 %|107 %|107 %|108 %|108 %|109 %|109 %|109 %|110 %|110 %|111 %|111 %|111 %|112 %|112 %|113 %|113 %|113 %|114 %|114 %|114 %|115 %|115 %|116 %|116 %|116 %|117 %|117 %|118 %|118 %|118 %|119 %|119 %|120 %|120 %|120 %|121 %|121 %|121 %|122 %|122 %|123 %|123 %|123 %|124 %|124 %|125 %|125 %|125 %|126 %|126 %|127 %|127 %|127 %|128 %|128 %|129 %|129 %|129 %|130 %|130 %|130 %|131 %|131 %|132 %|132 %|132 %|133 %|133 %|134 %|134 %|134 %|135 %|135 %|136 %|136 %|136 %|137 %|137 %|138 %|138 %|138 %|139 %|139 %|139 %|140 %|140 %|141 %|141 %|141 %|142 %|142 %|143 %|143 %|143 %|144 %|144 %|145 %|145 %|145 %|146 %|146 %|146 %|147 %|147 %|148 %|148 %|148 %|149 %|149 %|150 %|150 %|150 %|151 %|151 %|152 %|152 %|152 %|153 %|153 %|154 %|154 %|154 %|155 %|155 %|155 %|156 %|156 %|157 %|157 %|157 %|158 %|158 %|159 %|159 %|159 %|160 %|160 %|161 %|161 %|161 %|162 %|162 %|163 %|163 %|163 %|164 %|164 %|164 %|165 %|165 %|166 %|166 %|166 %|167 %|167 %|168 %|168 %|168 %|169 %|169 %|170 %|170 %|170 %|171 %|171 %|171 %|172 %|172 %|173 %|173 %|173 %|174 %|174 %|175 %|175 %|175 %|176 %|176 %|177 %|177 %|177 %|178 %|178 %|179 %|179 %|179 %|180 %|180 %|180 %|181 %|181 %|182 %|182 %|182 %|183 %|183 %|184 %|184 %|184 %|185 %|185 %|186 %|186 %|186 %|187 %|187 %|188 %|188 %|188 %|189 %|189 %|189 %|190 %|190 %|191 %|191 %|191 %|192 %|192 %|193 %|193 %|193 %|194 %|194 %|195 %|195 %|195 %|196 %|196 %|196 %|197 %|197 %|198 %|198 %|198 %|199 %|199 %|200 %",
  slope: "1.00 : 1|1.00 : 1|1.00 : 1|1.01 : 1|1.01 : 1|1.02 : 1|1.02 : 1|1.02 : 1|1.03 : 1|1.03 : 1|1.04 : 1|1.04 : 1|1.04 : 1|1.05 : 1|1.05 : 1|1.06 : 1|1.06 : 1|1.07 : 1|1.07 : 1|1.08 : 1|1.08 : 1|1.08 : 1|1.09 : 1|1.09 : 1|1.10 : 1|1.10 : 1|1.11 : 1|1.11 : 1|1.12 : 1|1.12 : 1|1.13 : 1|1.13 : 1|1.14 : 1|1.14 : 1|1.15 : 1|1.15 : 1|1.16 : 1|1.16 : 1|1.17 : 1|1.18 : 1|1.18 : 1|1.19 : 1|1.19 : 1|1.20 : 1|1.20 : 1|1.21 : 1|1.22 : 1|1.22 : 1|1.23 : 1|1.23 : 1|1.24 : 1|1.25 : 1|1.25 : 1|1.26 : 1|1.26 : 1|1.27 : 1|1.28 : 1|1.28 : 1|1.29 : 1|1.30 : 1|1.30 : 1|1.31 : 1|1.32 : 1|1.32 : 1|1.33 : 1|1.34 : 1|1.34 : 1|1.35 : 1|1.36 : 1|1.37 : 1|1.37 : 1|1.38 : 1|1.39 : 1|1.40 : 1|1.40 : 1|1.41 : 1|1.42 : 1|1.43 : 1|1.44 : 1|1.44 : 1|1.45 : 1|1.46 : 1|1.47 : 1|1.48 : 1|1.49 : 1|1.50 : 1|1.50 : 1|1.51 : 1|1.52 : 1|1.53 : 1|1.54 : 1|1.55 : 1|1.56 : 1|1.57 : 1|1.58 : 1|1.59 : 1|1.60 : 1|1.61 : 1|1.62 : 1|1.63 : 1|1.64 : 1|1.65 : 1|1.66 : 1|1.67 : 1|1.68 : 1|1.70 : 1|1.71 : 1|1.72 : 1|1.73 : 1|1.74 : 1|1.75 : 1|1.77 : 1|1.78 : 1|1.79 : 1|1.80 : 1|1.82 : 1|1.83 : 1|1.84 : 1|1.86 : 1|1.87 : 1|1.88 : 1|1.90 : 1|1.91 : 1|1.93 : 1|1.94 : 1|1.96 : 1|1.97 : 1|1.99 : 1|2.00 : 1|2.02 : 1|2.04 : 1|2.05 : 1|2.07 : 1|2.09 : 1|2.10 : 1|2.12 : 1|2.14 : 1|2.16 : 1|2.17 : 1|2.19 : 1|2.21 : 1|2.23 : 1|2.25 : 1|2.27 : 1|2.29 : 1|2.31 : 1|2.33 : 1|2.36 : 1|2.38 : 1|2.40 : 1|2.42 : 1|2.45 : 1|2.47 : 1|2.50 : 1|2.52 : 1|2.55 : 1|2.57 : 1|2.60 : 1|2.62 : 1|2.65 : 1|2.68 : 1|2.71 : 1|2.74 : 1|2.77 : 1|2.80 : 1|2.83 : 1|2.86 : 1|2.89 : 1|2.93 : 1|2.96 : 1|3.00 : 1|3.03 : 1|3.07 : 1|3.10 : 1|3.14 : 1|3.18 : 1|3.22 : 1|3.26 : 1|3.31 : 1|3.35 : 1|3.40 : 1|3.44 : 1|3.49 : 1|3.54 : 1|3.59 : 1|3.64 : 1|3.69 : 1|3.75 : 1|3.80 : 1|3.86 : 1|3.92 : 1|3.98 : 1|4.04 : 1|4.11 : 1|4.18 : 1|4.25 : 1|4.32 : 1|4.39 : 1|4.47 : 1|4.55 : 1|4.63 : 1|4.72 : 1|4.81 : 1|4.90 : 1|5.00 : 1|5.10 : 1|5.20 : 1|5.31 : 1|5.42 : 1|5.54 : 1|5.66 : 1|5.79 : 1|5.93 : 1|6.07 : 1|6.21 : 1|6.37 : 1|6.53 : 1|6.71 : 1|6.89 : 1|7.08 : 1|7.28 : 1|7.50 : 1|7.72 : 1|7.96 : 1|8.22 : 1|8.50 : 1|8.79 : 1|9.10 : 1|9.44 : 1|9.80 : 1|10.20 : 1|10.62 : 1|11.08 : 1|11.59 : 1|12.14 : 1|12.75 : 1|13.42 : 1|14.16 : 1|15.00 : 1|15.93 : 1|17.00 : 1|18.21 : 1|19.61 : 1|21.25 : 1|23.18 : 1|25.50 : 1|28.33 : 1|31.87 : 1|36.42 : 1|42.50 : 1|51.00 : 1|63.75 : 1|85.00 : 1|99.99 : 1|99.99 : 1",
  thresh: "0 dB|-1 dB|-2 dB|-3 dB|-4 dB|-5 dB|-6 dB|-7 dB|-8 dB|-9 dB|-10 dB|-11 dB|-12 dB|-13 dB|-14 dB|-15 dB|-16 dB|-17 dB|-18 dB|-19 dB|-20 dB|-21 dB|-22 dB|-23 dB|-24 dB|-25 dB|-26 dB|-27 dB|-28 dB|-29 dB|-30 dB|-31 dB|-32 dB|-33 dB|-34 dB|-35 dB|-36 dB|-37 dB|-38 dB|-39 dB|-40 dB|-41 dB|-42 dB|-43 dB|-44 dB|-45 dB|-46 dB|-47 dB|-48 dB|-49 dB|-50 dB|-51 dB|-52 dB|-53 dB|-54 dB|-55 dB|-56 dB|-57 dB|-58 dB|-59 dB|-60 dB|-61 dB|-62 dB|-63 dB|-64 dB|-65 dB|-66 dB|-67 dB|-68 dB|-69 dB|-70 dB",
  gain: "0 dB|1 dB|2 dB|3 dB|4 dB|5 dB|6 dB|7 dB|8 dB|9 dB|10 dB|11 dB|12 dB|13 dB|14 dB|15 dB|16 dB|17 dB|18 dB|19 dB|20 dB|21 dB|22 dB|23 dB|24 dB",
  attack: "7 ms|15 ms|30 ms|60 ms|120 ms|240 ms|480 ms|960 ms",
  release: "16 ms|19 ms|24 ms|30 ms|37 ms|47 ms|58 ms|73 ms|91 ms|114 ms|142 ms|181 ms|222 ms|286 ms|363 ms|444 ms|571 ms|666 ms|800 ms|1000 ms|1333 ms|2000 ms|4000 ms",
};
/** Reverb time of each step, in ms for a room of 160. */
export const TIMES = [242,291,329,363,395,425,454,483,512,541,570,600,629,660,691,723,755,789,824,860,897,935,975,1017,1061,1106,1154,1203,1256,1311,1369,1430,1495,1564,1637,1715,1799,1888,1984,2088,2200,2321,2453,2598,2757,2932,3126,3344,3588,3864,4179,4543,4967,5468,6069,6802,7719,8897,10468,12666,15963,21456,32441,65393];
/** Names of the factory programs; ALG: the algorithm of each factory effect (one hexadecimal digit). */
export const FACTORY = {
  '300': { setups: "Large Hall|Medium Hall|Small Hall|* Church|* Rooms|RehursalRoom|* Chamber|LiveDrumRoom|* Studio A|* Studio B|* Brick Wall|* Deep End|Oil Tanker|*Synth Hall|Dance Hall|* Ambience|In A Room|Stairwell|*Hangar|MarbleFoyer|EarlyReflect|Lecture Hall|*CarInterior|Score Stage|Gate It!!|* Rich Plate|Glossy Plate|Warm Plate|Perc Plate|Contem-Plate|* EKO Plate|Bright Plate|*Round Plate|StereoAdjust|Phase Invert|2 Frame Dly|3 Frame Dly|4 Frame Dly|MS Decode|*MultiEchoes|LFO Panner|Telephone|*StereoShift|Octave Down|Vox Chorus|Pole Flange|Bulkie Roll|Heavy Roll|*Going,Going|Zorch!|DM:Rev/Rev|DM:Rev/Dly|DM:Rev/Pch|DM:Rev/Comp|DM:Dly/Dly|DM:*Dly/Pch|DM:Dly/Comp|DM:*Pch/Pch|DM:Pch/Comp|DM:Comp/Comp|DM:Slow Spin|DM:WideFlang|DM:X-Traffic|DM:*GearUp|DM:TwoRooms|DM:TwoHalls|DM:*Verbs|DM:*RevPan|DM:Up&Down|DM:MyGuitar|DM:EnvSpooge|DM:Flng&Dlys|DM:*Dly Daze|DM:Clusters|DM:2 Flanges|CC:Rev~*Dly|CC:*Dly~*Rev|CC:Rev~Pch|CC:Pch~Rev|CC:Rev~Comp|CC:Comp~Rev|CC:Dly~Pch|CC:Pch~*Dly|CC:*Dly~Comp|CC:Comp~*Dly|CC:Pch~Comp|CC:*SurrVerb|CC:*V3Comp|CC:V3Chamber|CC:*SpaceOut|CC:*JetVerb|CC:BigBricks|CC:Rev~EKOz|CC:REV~Korus|CC:Over!Top|CC:GuitarXP|CC:*EKO~Faze|CC:Verb~Down|CC:*The Sky|CC:Spinola", effects: "Large Hall|Medium Hall|Small Hall|* Church|* Rooms|RehursalRoom|* Chamber|LiveDrumroom|* Studio A|* Studio B|* Brick Wall|* Deep End|Oil Tanker|*Synth Hall|Dance Hall|* Ambience|In A Room|Stairwell|*Hangar|MarbleFoyer|EarlyReflect|Lecture Hall|*CarInterior|Score Stage|Gate It!!|* Rich Plate|Glossy Plate|Warm Plate|Perc Plate|Contem-Plate|* EKO Plate|Bright Plate|*Round Plate|StereoAdjust|Phase Invert|2 Frame Dly|3 Frame Dly|4 Frame Dly|MS Decode|*MultiEchoes|LFO Panner|Telephone|*StereoShift|Octave Down|Vox Chorus|Pole Flange|Bulkie Roll|Heavy Roll|*Going,Going|Zorch!|*Dual Delays|Space Delays|*Pingo Pongo|*3Voice Dlys|OverTheTop1|OverTheTop2|LFO:FazeDlys|Env:Phazer|Chorus|*Sky Delays|LFO:Pan&Faze|Chorus+EKOz|*Wall Slaps|Env:Peak|NegativeFlng|Chamber|Key Chamber|Drum Chamber|Plate|Guitar Room|Big & Short|\"U\"Chamber|*'L'chamber|Basement|Big Hall|* Great Room|* Great Hall|Big Bricks|*Joe's B&G|Joe's Garage|Sizzle City|*Drum Rooms|*BigBathroom|*Delay Room|Recital Hall|Mono Shift|Guit Shift|*Up Shift|Sky Down|Env*EKOShift|Echo Down|HalfStepsUp|HalfStepsDn|Octave Down|Vocal Shift|EZ Comp 2:1|DrumComp 3:1|PONS+Dither|*SmallStAdj|Panola", alg: "00000000000000011111111112222222233333333344444444555555555555555666666666666666666667777777777889aa" },
  '300L': { setups: "LARGE HALL|MEDIUM HALL|SMALL HALL|SYNTH HALL|DANCE HALL|SOLO HALL|CHURCH|GOTHIC HALL|GATED HALL|DEEP END|ROOMS|REHURSALROOM|STUDIO \"A\"|STUDIO \"B\"|STUDIO \"C\"|LARGE ROOM|SMALL ROOM|BEDROOM|W.C.|INVERSE ROOM|CHAMBER|BRICK WALL|OIL DRUM|WIDE CHAMBER|FAT CHAMBER|CHUNKY|HOMEROOM|OPEN WIDE|WET SUIT|BASEMENT|AMBIENCE|MARBLE FOYER|LARGE AMB.|MEDIUM AMB.|SMALL AMB.|V SMALL AMB.|HEAVY AMB.|BRIGHT AMB.|SMOOTH AMB.|WAVE AMB.|IN A ROOM|STAIRWELL|CAR INTERIOR|MEETING ROOM|LIVING ROOM|POWDER ROOM|FULL CLOSET|PODIUM|STUDIO \"D\"|OFFICE|LIVEDRUMROOM|ON STAGE|GUITAR CAVE|DRUM CAVE|BALLROOM|SCORE STAGE|DRUM GATE|LE GATE!|THIN LIZZY|BAND IN ROOM|SPACE & EKOZ|VOCAL STAGE|WAVE O WALLS|BRAND \"X\"|HANGER|EARLY REFLEX|STAGE SLAP|HUGE SPACE|VOCAL SHEEN|ALMOST VERB|RICH PLATE|GLOSSY PLATE|WARM PLATE|PERC PLATE|CONTEM-PLATE|EKO PLATE|5K HALL|ROUND PLATE|SALAD PLATE|VOX PLATE|STEREOADJUST|STEREO DELAY|3 FRAME DLY|4 FRAME DLY|PHASE INVERT|MS DECODE|TELEPHONE|MULTI CANYON|LFO PANNER|THIN EKOZ|STEREO SHIFT|OCTAVE DOWN|VOX CHORUS|POLE FLANGE|BULKIE ROLL|MR. BIG|ZORCH!|GOING, GOING|GTR CHORUS|FADE DOWN|DM:REV/REV|DM:REV/DLY|DM:REV/PCH|DM:REV/COMP|DM:DLY/DLY|DM:DLY/PCH|DM:DLY/COMP|DM:PCH/PCH|DM:PCH/COMP|DM:COMP/COMP|DM:SLOW SPIN|DM:WIDEFLANG|DM:X-TRAFFIC|DM:GEAR UP|DM:TWO ROOMS|DM:TWO HALLS|DM:DELAYS|DM:REVPAN|DM:UP & DOWN|DM:MY GUITAR|DM:ENVSPOOGE|DM:FLNG&DLYS|DM:DLY DAZE|DM:CLUSTERS|DM:2 FLANGES|CC:REV>DLY|CC:DLY>REV|CC:REV>PCH|CC:PCH>REV|CC:REV>COMP|CC:COMP>REV|CC:DLY>PCH|CC:PCH>DLY|CC:DLY>COMP|CC:SLAPS|CC:PCH>COMP|CC:SURRVERB|CC:V3 COMP|CC:EQ/DITHER|CC:FILT DLYS|CC:JETVERB|CC:BIGBRICKS|CC:REV>EKOZ|CC:REV>KORUS|CC:OVER!TOP|CC:GUITAR XP|CC:EKO>FAZE|CC:VERB>DOWN|CC:THE SKY|CC:SPINOLA", effects: "LARGE HALL|MEDIUM HALL|SMALL HALL|SYNTH HALL|DANCE HALL|SOLO HALL|CHURCH|GOTHIC HALL|GATED HALL|DEEP END|ROOMS|REHURSALROOM|STUDIO \"A\"|STUDIO \"B\"|STUDIO \"C\"|LARGE ROOM|SMALL ROOM|BEDROOM|W.C.|INVERSE ROOM|CHAMBER|BRICK WALL|OIL DRUM|WIDE CHAMBER|FAT CHAMBER|CHUNKY|HOMEROOM|OPEN WIDE|WET SUIT|BASEMENT|AMBIENCE|MARBLE FOYER|LARGE AMB.|MEDIUM AMB.|SMALL AMB.|V SMALL AMB.|HEAVY AMB.|BRIGHT AMB.|SMOOTH AMB.|WAVE AMB.|IN A ROOM|STAIRWELL|CAR INTERIOR|MEETING ROOM|LIVING ROOM|POWDER ROOM|FULL CLOSET|PODIUM|STUDIO \"D\"|OFFICE|LIVEDRUMROOM|ON STAGE|GUITAR CAVE|DRUM CAVE|BALLROOM|SCORE STAGE|DRUM GATE|LE GATE!|THIN LIZZY|BAND IN ROOM|SPACE & EKOZ|VOCAL STAGE|WAVE O WALLS|BRAND \"X\"|HANGER|EARLY REFLEX|STAGE SLAP|HUGE SPACE|VOCAL SHEEN|ALMOST VERB|RICH PLATE|GLOSSY PLATE|WARM PLATE|PERC PLATE|CONTEM-PLATE|EKO PLATE|5K HALL|ROUND PLATE|SALAD PLATE|VOX PLATE|STEREOADJUST|STEREO DELAY|3 FRAME DLY|4 FRAME DLY|PHASE INVERT|MS DECODE|TELEPHONE|MULTI CANYON|LFO PANNER|THIN EKOZ|STEREO SHIFT|OCTAVE DOWN|VOX CHORUS|POLE FLANGE|BULKIE ROLL|MR. BIG|ZORCH!|GOING, GOING|GTR CHORUS|FADE DOWN|BASIC DELAY|SLAP ECHO|STEREO SLAPS|SPACE EKOZ|PINGO PONGO|3 VOICE DLYS|DUCKED EKOZ|CANYON EKOZ|PAN DELAYS|VOX DOUBLER|OVERTHETOP 1|OVERTHETOP 2|CHORUS|CHORUS+EKOZ|NEGATIVEFLNG|ENV:PEAK|ENV:PHAZER|LFO:FAZEDLYS|LFO:PAN&FAZE|SKY DELAYS|CHAMBER|KEY CHAMBER|DRUM CHAMBER|GUITAR ROOM|BIG & SHORT|\"L\" CHAMBER|\"U\" CHAMBER|BASEMENT|JOE'S B&G|JOE'S GARAGE|BIG HALL|GREAT ROOM|GREAT HALL|BIG BRICKS|DRUM ROOMS|DELAY ROOM|RECITAL HALL|BIG BATHROOM|PLATE|SIZZLE CITY|SHIFT IT!|GUIT SHIFT|UP SHIFT|DOWN SHIFT|EKO SHIFT|VOCAL SHIFT|SKY DOWN|ECHO DOWN|HALFSTEPSUP|HALFSTEPSDN|EZ COMP 2:1|DRUMCOMP 3:1|VOICE OVER|COMP 4 VERB|SMAKO!|SMALL ST ADJ|PANOLA|FILTER PASS|SPATIAL EQ|PONS", alg: "00000000000000000000000000000011111111111111111111000001110100001111112222222222333333333344444444445555555555555555555566666666666666666666777777777788888aaaa9" },
};
