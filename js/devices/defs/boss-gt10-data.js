// Boss GT-10 (OS 1.02): parameters, value texts and assign targets, read from the unit's own tables and pages.
// Written by tools/boss/gt10/gen_gt10.mjs: do not edit.
// A parameter: [offset, bytes, min, max, default, label, values]; two bytes hold 7 bits each, high first.
//   values: a number = LISTS index (from the lowest value up), 's<n>' = steps of a harmony for note n, 'p<n>' = a phrase step for note n,
//   null = the number itself

// Value texts, | between them; {1~100}ms = 1ms, 2ms ... 100ms; {+-50~50} = with a plus sign
export const LISTS = [
  "USER 1|USER 2|USER 3|USER 4|USER 5|USER 6|USER 7|USER 8|USER 9|USER 10|BLUES|POPS|ROCK|METAL|ACOUSTIC|CLEAN|CRUNCH|DRIVE|LEAD|EFFECTS",
  "0|2|4|6|8|10|12|14|16|18|20|22|24|26|28|30|32|34|36|38|40|42|44|46|48|50|52|54|56|58|60|62|64|66|68|70|72|74|76|78|80|82|84|86|88|90|92|94|96|98|100|102|104|106|108|110|112|114|116|118|120|122|124|126|128|130|132|134|136|138|140|142|144|146|148|150|152|154|156|158|160|162|164|166|168|170|172|174|176|178|180|182|184|186|188|190|192|194|196|198|200",
  "{+-12~12}dB",
  "0.5|1|2|4|8|16",
  "20.0Hz|25.0Hz|31.5Hz|40.0Hz|50.0Hz|63.0Hz|80.0Hz|100Hz|125Hz|160Hz|200Hz|250Hz|315Hz|400Hz|500Hz|630Hz|800Hz|1.00kHz|1.25kHz|1.60kHz|2.00kHz|2.50kHz|3.15kHz|4.00kHz|5.00kHz|6.30kHz|8.00kHz|10.0kHz",
  "C (Am)|Db (Bbm)|D (Bm)|Eb (Cm)|E (C#m)|F (Dm)|F# (D#m)|G (Em)|Ab (Fm)|A (F#m)|Bb (Gm)|B (G#m)",
  "JC-120|SMALL AMP|COMBO AMP|STACK AMP|JC-120 RETURN|COMBO RETURN|STACK RETURN|LINE/PHONES",
  "OFF|ON",
  "COMPRESSOR|LIMITER",
  "{+-50~50}",
  "MID BOOST|CLEAN BOOST|TREBLE BOOST|BLUES OD|CRUNCH|NATURAL OD|OD-1|T-SCREAM|TURBO OD|WARM OD|DISTORTION|MILD DS|MID DS|RAT|GUV DS|DST+|MODERN DS|SOLID DS|STACK|LOUD|METAL ZONE|LEAD|'60S FUZZ|OCTAVE FUZZ|MUFF FUZZ|CUSTOM",
  "OD-1|OD-2|CRUNCH|DS-1|DS-2|METAL-1|METAL-2|FUZZ",
  "-50|-40|-30|-20|-10|0|+10|+20|+30|+40|+50",
  "Flat|55Hz|110Hz|165Hz|200Hz|280Hz|340Hz|400Hz|500Hz|630Hz|800Hz",
  "{+-20~20}dB",
  "700Hz|1.00kHz|1.40kHz|2.00kHz|3.00kHz|4.00kHz|6.00kHz|8.00kHz|11.0kHz|Flat",
  "SINGLE|DUAL MONO|DUAL L/R|DYNAMIC",
  "Ch.A|Ch.B",
  "{0~100}ms",
  "INPUT|NS INPUT|FV OUT",
  "SINGLE|PAN|STEREO|DUAL-S|DUAL-P|DUAL-L/R|REVERSE|ANALOG|TAPE|WARP|MODULATE",
  "{1~3400}ms|BPM 1/16|BPM 1/8T|BPM 1/16.|BPM 1/8|BPM 1/4T|BPM 1/8.|BPM 1/4|BPM 1/2T|BPM 1/4.|BPM 1/2|BPM 1/1T|BPM 1/2.|BPM 1/1",
  "{0~100}%",
  "{1~1700}ms|BPM 1/16|BPM 1/8T|BPM 1/16.|BPM 1/8|BPM 1/4T|BPM 1/8.|BPM 1/4|BPM 1/2T|BPM 1/4.|BPM 1/2|BPM 1/1T|BPM 1/2.|BPM 1/1",
  "MONO|STEREO1|STEREO2",
  "{0~100}|BPM 1/1|BPM 1/2.|BPM 1/1T|BPM 1/2|BPM 1/4.|BPM 1/2T|BPM 1/4|BPM 1/8.|BPM 1/4T|BPM 1/8|BPM 1/16.|BPM 1/8T|BPM 1/16",
  "0.0ms|0.5ms|1.0ms|1.5ms|2.0ms|2.5ms|3.0ms|3.5ms|4.0ms|4.5ms|5.0ms|5.5ms|6.0ms|6.5ms|7.0ms|7.5ms|8.0ms|8.5ms|9.0ms|9.5ms|10.0ms|10.5ms|11.0ms|11.5ms|12.0ms|12.5ms|13.0ms|13.5ms|14.0ms|14.5ms|15.0ms|15.5ms|16.0ms|16.5ms|17.0ms|17.5ms|18.0ms|18.5ms|19.0ms|19.5ms|20.0ms|20.5ms|21.0ms|21.5ms|22.0ms|22.5ms|23.0ms|23.5ms|24.0ms|24.5ms|25.0ms|25.5ms|26.0ms|26.5ms|27.0ms|27.5ms|28.0ms|28.5ms|29.0ms|29.5ms|30.0ms|30.5ms|31.0ms|31.5ms|32.0ms|32.5ms|33.0ms|33.5ms|34.0ms|34.5ms|35.0ms|35.5ms|36.0ms|36.5ms|37.0ms|37.5ms|38.0ms|38.5ms|39.0ms|39.5ms|40.0ms",
  "AMBIENCE|ROOM|HALL1|HALL2|PLATE|SPRING|MODULATE",
  "0.1s|0.2s|0.3s|0.4s|0.5s|0.6s|0.7s|0.8s|0.9s|1.0s|1.1s|1.2s|1.3s|1.4s|1.5s|1.6s|1.7s|1.8s|1.9s|2.0s|2.1s|2.2s|2.3s|2.4s|2.5s|2.6s|2.7s|2.8s|2.9s|3.0s|3.1s|3.2s|3.3s|3.4s|3.5s|3.6s|3.7s|3.8s|3.9s|4.0s|4.1s|4.2s|4.3s|4.4s|4.5s|4.6s|4.7s|4.8s|4.9s|5.0s|5.1s|5.2s|5.3s|5.4s|5.5s|5.6s|5.7s|5.8s|5.9s|6.0s|6.1s|6.2s|6.3s|6.4s|6.5s|6.6s|6.7s|6.8s|6.9s|7.0s|7.1s|7.2s|7.3s|7.4s|7.5s|7.6s|7.7s|7.8s|7.9s|8.0s|8.1s|8.2s|8.3s|8.4s|8.5s|8.6s|8.7s|8.8s|8.9s|9.0s|9.1s|9.2s|9.3s|9.4s|9.5s|9.6s|9.7s|9.8s|9.9s|10.0s",
  "{0~500}ms",
  "NORMAL|DIRECT MIX|BRANCH OUT",
  "CRY WAH|VO WAH|FAT WAH|LIGHT WAH|7STRING WAH|RESO WAH|CUSTOM",
  "CRY WAH|VO WAH|FAT WAH|LIGHT WAH|7STRING WAH",
  "{+-24~24}",
  "SLOW1|SLOW2|NORMAL|FAST",
  "OFF|FOOT VOLUME|PEDAL BEND|WAH|PB/FV|WAH/FV",
  "OFF|Ch. A/B|OD SOLO|SOLO|A&B SOLO|COMP|OD/DS|PREAMP|EQ|FX-1|FX-2|DELAY|CHORUS|REVERB|PEDAL FX|SEND/RETURN|AMP CONTROL|TUNER|MANUAL MODE|PHRASE LOOP ON/OFF|PHRASE LOOP REC/PLAY|PHRASE LOOP CLEAR|PHRASE LOOP MUTE/PLAY|BPM 1/16|BPM 1/8T|BPM 1/16.|BPM 1/8|BPM 1/4T|BPM 1/8.|BPM 1/4|BPM 1/2T|BPM 1/4.|BPM 1/2|BPM 1/1T|BPM 1/2.",
  "OFF|Ch. A/B|OD SOLO|SOLO|A&B SOLO|COMP|OD/DS|PREAMP|EQ|FX-1|FX-2|DELAY|CHORUS|REVERB|PEDAL FX|SEND/RETURN|AMP CONTROL|TUNER|MANUAL MODE|PHRASE LOOP ON/OFF|PHRASE LOOP REC/PLAY|PHRASE LOOP CLEAR|PHRASE LOOP MUTE/PLAY|BPM 1/16|BPM 1/8T|BPM 1/16.|BPM 1/8|BPM 1/4T|BPM 1/8.|BPM 1/4|BPM 1/2T|BPM 1/4.|BPM 1/2|BPM 1/1T|BPM 1/2.|BPM 1/1",
  "BOSS CLEAN|JC-120|JAZZ COMBO|FULL RANGE|CLEAN TWIN|PRO CRUNCH|TWEED|DELUXE CRUNCH|BOSS CRUNCH|BLUES|WILD CRUNCH|STACK CRUNCH|VO DRIVE|VO LEAD|VO CLEAN|MATCH DRIVE|FAT MATCH|MATCH LEAD|BG LEAD|BG DRIVE|BG RHYTHM|MS1959 I|MS1959 I+II|MS HIGAIN|MS SCOOP|R-FIER VINTAGE|R-FIER MODERN|R-FIER CLEAN|T-AMP LEAD|T-AMP CRUNCH|T-AMP CLEAN|BOSS DRIVE|SLDN|LEAD STACK|HEAVY LEAD|BOSS METAL|5150 DRIVE|METAL LEAD|EDGE LEAD|CUSTOM|THROUGH",
  "LOW|MIDDLE|HIGH",
  "OFF|ORIGINAL|1X8\"|1X10\"|1X12\"|2X12\"|4X10\"|4X12\"|8X12\"|CUSTOM",
  "DYN57|DYN421|CND451|CND87|FLAT",
  "Off Mic|On Mic",
  "Center|{1~10}",
  "JC CLEAN|TW CLEAN|CRUNCH|VO DRIVE|BG LEAD|MS HIGAIN|MODERN STACK",
  "5\"|6\"|7\"|8\"|9\"|10\"|11\"|12\"|13\"|14\"|15\"",
  "{+-10~10}",
  "x1|x2|x4|x8",
  "Open|Close",
  "LPF|BPF",
  "Down|Up",
  "CRY WAH|VO WAH|FAT WAH|LIGHT WAH|7STRING WAH|RESO WAH",
  "BOSS COMP|HI-BAND|LIGHT|D-COMP|ORANGE|FAT|MILD|STEREO COMP",
  "BOSS LIMITER|RACK 160D|VTG RACK U",
  "1:1|1.2:1|1.4:1|1.6:1|1.8:1|2:1|2.3:1|2.6:1|3:1|3.5:1|4:1|5:1|6:1|8:1|10:1|12:1|20:1|INF:1",
  "FAT|PRESENCE|MILD|TIGHT|ENHANCE|RESONATOR1|RESONATOR2|RESONATOR3",
  "S→H|H→S|H→HF|S→Hollow|H→Hollow|S→AC|H→AC|P→AC",
  "SAW|SQUARE",
  "SQUARE|SAW|BRASS|BOW",
  "0|-1|-2",
  "-100|-98|-96|-94|-92|-90|-88|-86|-84|-82|-80|-78|-76|-74|-72|-70|-68|-66|-64|-62|-60|-58|-56|-54|-52|-50|-48|-46|-44|-42|-40|-38|-36|-34|-32|-30|-28|-26|-24|-22|-20|-18|-16|-14|-12|-10|-8|-6|-4|-2|0|+2|+4|+6|+8|+10|+12|+14|+16|+18|+20|+22|+24|+26|+28|+30|+32|+34|+36|+38|+40|+42|+44|+46|+48|+50|+52|+54|+56|+58|+60|+62|+64|+66|+68|+70|+72|+74|+76|+78|+80|+82|+84|+86|+88|+90|+92|+94|+96|+98|+100",
  "Decay|{0~100}",
  "RANGE 1|RANGE 2|RANGE 3|RANGE 4",
  "1-VOICE|2-MONO|2-STEREO",
  "FAST|MEDIUM|SLOW|MONO",
  "{0~109}ms|100ms|{111~209}ms|200ms|{211~300}ms|BPM 1/16|BPM 1/8T|BPM 1/16.|BPM 1/8|BPM 1/4T|BPM 1/8.|BPM 1/4",
  "-2oct|-14th|-13th|-12th|-11th|-10th|-9th|-1oct|-7th|-6th|-5th|-4th|-3rd|-2nd|Unison|+2nd|+3rd|+4th|+5th|+6th|+7th|+1oct|+9th|+10th|+11th|+12th|+13th|+14th|+2oct|User",
  "Preset1|Preset2|Preset3|Preset4|Preset5|Preset6|Preset7|Preset8|Preset9|Preset10|Preset11|Preset12|Preset13|Preset14|Preset15|Preset16|Preset17|Preset18|Preset19|Preset20|Preset21|Preset22|Preset23|Preset24|Preset25|Preset26|Preset27|Preset28|Preset29|Preset30|User",
  "SMALL|MEDIUM|BRIGHT|POWER",
  "OSC|NATURAL",
  "4 STAGE|8 STAGE|12 STAGE|BI-PHASE",
  "OFF|{0~100}|BPM 1/1|BPM 1/2.|BPM 1/1T|BPM 1/2|BPM 1/4.|BPM 1/2T|BPM 1/4|BPM 1/8.|BPM 1/4T|BPM 1/8|BPM 1/16.|BPM 1/8T|BPM 1/16",
  "SLOW|FAST",
  "AUTO|MANUAL MODE",
  "L100|L98|L96|L94|L92|L90|L88|L86|L84|L82|L80|L78|L76|L74|L72|L70|L68|L66|L64|L62|L60|L58|L56|L54|L52|L50|L48|L46|L44|L42|L40|L38|L36|L34|L32|L30|L28|L26|L24|L22|L20|L18|L16|L14|L12|L10|L8|L6|L4|L2|Center|R2|R4|R6|R8|R10|R12|R14|R16|R18|R20|R22|R24|R26|R28|R30|R32|R34|R36|R38|R40|R42|R44|R46|R48|R50|R52|R54|R56|R58|R60|R62|R64|R66|R68|R70|R72|R74|R76|R78|R80|R82|R84|R86|R88|R90|R92|R94|R96|R98|R100",
  "P1|P2|P3|P4|P5|P6|P7|P8|P9|P10|P11|P12|P13|P14|P15|P16|P17|P18|P19|P20",
  "NORMAL|INTELLIGENT",
  "PICKING|AUTO|RANDOM",
  "a|e|i|o|u",
  "100Hz|125Hz|160Hz|200Hz|250Hz|315Hz|400Hz|500Hz|630Hz|800Hz|1.00kHz|1.25kHz|1.60kHz|2.00kHz|2.50kHz|3.15kHz|4.00kHz",
  "{1~1000}ms|BPM 1/16|BPM 1/8T|BPM 1/16.|BPM 1/8|BPM 1/4T|BPM 1/8.|BPM 1/4",
  "T.WAH|AUTO WAH|SUB WAH|ADV. COMP|LIMITER|GRAPHIC EQ|PARAMETRIC EQ|TONE MODIFY|GUITAR SIMULATOR|SLOW GEAR|DEFRETTER|WAVE SYNTH|GUITAR SYNTH|SITAR SIMULATOR|OCTAVE|PITCH SHIFTER|HARMONIST|AUTO RIFF|SOUND HOLD|ACOUSTIC PROCESSOR|FEEDBACKER|ANTI-FEEDBACK|PHASER|FLANGER|TREMOLO|ROTARY|UNI-V|PAN|SLICER|VIBRATO|RING MODULATOR|HUMANIZER|2X2 CHORUS|SUB DELAY",
  "EXP1 PEDAL|CTL1 PEDAL|CTL2 PEDAL|EXP PEDAL SW|EXP2 PEDAL|CTL3 PEDAL|CTL4 PEDAL|INTERNAL PEDAL|WAVE PEDAL|INPUT LEVEL|CC#1|CC#2|CC#3|CC#4|CC#5|CC#6|CC#7|CC#8|CC#9|CC#10|CC#11|CC#12|CC#13|CC#14|CC#15|CC#16|CC#17|CC#18|CC#19|CC#20|CC#21|CC#22|CC#23|CC#24|CC#25|CC#26|CC#27|CC#28|CC#29|CC#30|CC#31|CC#64|CC#65|CC#66|CC#67|CC#68|CC#69|CC#70|CC#71|CC#72|CC#73|CC#74|CC#75|CC#76|CC#77|CC#78|CC#79|CC#80|CC#81|CC#82|CC#83|CC#84|CC#85|CC#86|CC#87|CC#88|CC#89|CC#90|CC#91|CC#92|CC#93|CC#94|CC#95",
  "MOMENT|TOGGLE",
  "Patch Change|EXP1 PEDAL LOW|EXP1 PEDAL MID|EXP1 PEDAL HIGH|CTL1 PEDAL|CTL2 PEDAL|EXP PEDAL SW|EXP2 PEDAL|CTL3 PEDAL|CTL4 PEDAL|CC#1|CC#2|CC#3|CC#4|CC#5|CC#6|CC#7|CC#8|CC#9|CC#10|CC#11|CC#12|CC#13|CC#14|CC#15|CC#16|CC#17|CC#18|CC#19|CC#20|CC#21|CC#22|CC#23|CC#24|CC#25|CC#26|CC#27|CC#28|CC#29|CC#30|CC#31|CC#64|CC#65|CC#66|CC#67|CC#68|CC#69|CC#70|CC#71|CC#72|CC#73|CC#74|CC#75|CC#76|CC#77|CC#78|CC#79|CC#80|CC#81|CC#82|CC#83|CC#84|CC#85|CC#86|CC#87|CC#88|CC#89|CC#90|CC#91|CC#92|CC#93|CC#94|CC#95",
  "LINEAR|SLOW RISE|FAST RISE",
  "SAW|TRIANGLE|SINE",
  "{1~16}",
  "PATCH AND VALUE|VALUE",
  "PATCH|SYSTEM1|SYSTEM2|SYSTEM3",
  "FAST|SMOOTH",
  "WAIT|IMMEDIATE",
  "U01|U02|U03|U04|U05|U06|U07|U08|U09|U10|U11|U12|U13|U14|U15|U16|U17|U18|U19|U20|U21|U22|U23|U24|U25|U26|U27|U28|U29|U30|U31|U32|U33|U34|U35|U36|U37|U38|U39|U40|U41|U42|U43|U44|U45|U46|U47|U48|U49|U50|P01|P02|P03|P04|P05|P06|P07|P08|P09|P10|P11|P12|P13|P14|P15|P16|P17|P18|P19|P20|P21|P22|P23|P24|P25|P26|P27|P28|P29|P30|P31|P32|P33|P34|P35|P36|P37|P38|P39|P40|P41|P42|P43|P44|P45|P46|P47|P48|P49|P50",
  "OFF|TUNER|Ch. A/B|OD SOLO|SOLO|A&B SOLO",
  "{435~445}Hz",
  "MUTE|BYPASS",
  "0%|2%|4%|6%|8%|10%|12%|14%|16%|18%|20%|22%|24%|26%|28%|30%|32%|34%|36%|38%|40%|42%|44%|46%|48%|50%|52%|54%|56%|58%|60%|62%|64%|66%|68%|70%|72%|74%|76%|78%|80%|82%|84%|86%|88%|90%|92%|94%|96%|98%|100%|102%|104%|106%|108%|110%|112%|114%|116%|118%|120%|122%|124%|126%|128%|130%|132%|134%|136%|138%|140%|142%|144%|146%|148%|150%|152%|154%|156%|158%|160%|162%|164%|166%|168%|170%|172%|174%|176%|178%|180%|182%|184%|186%|188%|190%|192%|194%|196%|198%|200%",
  "-10dB|+4dB",
  "STANDARD|ADVANCED",
  "DISABLE|ENABLE",
  "PERFORMANCE|PATCH EDIT",
  "MONO|STEREO",
  "CLEAR ONLY|MUTE/CLEAR",
  "COMP: Sustain|COMP: Attack|COMP: Threshold|COMP: Release|COMP: Level|OD/DS: Drive|OD/DS: Tone|OD/DS: Effect level|OD/DS: Solo level|PREAMP A: Gain|PREAMP A: Level|PREAMP A: Bass|PREAMP A: Middle|PREAMP A: Treble|PREAMP A: Presence|PREAMP A: Solo level|PREAMP A: Mic level|PREAMP B: Gain|PREAMP B: Level|PREAMP B: Bass|PREAMP B: Middle|PREAMP B: Treble|PREAMP B: Presence|PREAMP B: Solo level|PREAMP B: Mic level|EQ: Low cut|EQ: Low gain|EQ: Low-mid gain|EQ: High-mid gain|EQ: High gain|EQ: High cut|DELAY: Time|DELAY: Feedback|DELAY: High cut|DELAY: Effect level|DELAY: D1 time|DELAY: D1 feedback|DELAY: D1 high cut|DELAY: D1 level|DELAY: D2 time|DELAY: D2 feedback|DELAY: D2 high cut|DELAY: D2 level|CHORUS: Rate|CHORUS: Depth|CHORUS: Pre delay|CHORUS: Effect level|REVERB: Time|REVERB: High cut|REVERB: Effect level|MASTER: Low|MASTER: Middle|MASTER: High|Patch level|WAH: Effect level|PEDAL BEND: Effect level|SEND/RETURN: Send level|SEND/RETURN: Return level|NS1: Threshold|NS1: Release|NS2: Threshold|NS2: Release|GLOBAL EQ: Low|GLOBAL EQ: Middle|GLOBAL EQ: High",
  "OFF|Ch. A/B|OD SOLO|SOLO|A&B SOLO|COMP|OD/DS|PREAMP|EQ|FX-1|FX-2|DELAY|CHORUS|REVERB|PEDAL FX|SEND/RETURN|AMP CONTROL|TUNER|PHRASE LOOP ON/OFF|PHRASE LOOP REC/PLAY|PHRASE LOOP CLEAR|PHRASE LOOP MUTE/PLAY|BPM 1/16|BPM 1/8T|BPM 1/16.|BPM 1/8|BPM 1/4T|BPM 1/8.|BPM 1/4|BPM 1/2T|BPM 1/4.|BPM 1/2|BPM 1/1T|BPM 1/2.",
  "PATCH|SYSTEM",
  "OFF|FOOT VOLUME|PEDAL BEND|WAH|PB/FV|WAH/FV|PATCH LEVEL",
  "OFF|FOOT VOLUME|PATCH LEVEL",
  "{1~16}|Rx",
  "AUTO|INTERNAL",
  "FIX|PROG",
  "OFF|CC#1|CC#2|CC#3|CC#4|CC#5|CC#6|CC#7|CC#8|CC#9|CC#10|CC#11|CC#12|CC#13|CC#14|CC#15|CC#16|CC#17|CC#18|CC#19|CC#20|CC#21|CC#22|CC#23|CC#24|CC#25|CC#26|CC#27|CC#28|CC#29|CC#30|CC#31|CC#64|CC#65|CC#66|CC#67|CC#68|CC#69|CC#70|CC#71|CC#72|CC#73|CC#74|CC#75|CC#76|CC#77|CC#78|CC#79|CC#80|CC#81|CC#82|CC#83|CC#84|CC#85|CC#86|CC#87|CC#88|CC#89|CC#90|CC#91|CC#92|CC#93|CC#94|CC#95",
  "{1~16}|RX",
];

/** [key, title, parameters]: offsets in the patch. */
export const BLOCKS = [
  ["cat", "Patch", [
      [16,1,0,19,0,"Category",0],
  ]],
  ["mst", "Master", [
      [1376,1,0,100,50,"Patch level",1], [1377,1,0,24,12,"Low gain",2], [1378,1,0,24,12,"Mid gain",2], [1379,1,0,5,1,"Mid Q",3], [1380,1,0,27,16,"Mid freq",4],
      [1381,1,0,24,12,"High gain",2], [1382,2,40,250,120,"BPM",null], [1384,1,0,11,0,"Key",5],
  ]],
  ["out", "Output", [
      [17,1,0,7,0,"Output select",6],
  ]],
  ["amp", "Amp control", [
      [1385,1,0,1,0,"Amp control",7],
  ]],
  ["comp", "Compressor", [
      [64,1,0,1,0,"On",7], [65,1,0,1,0,"Type",8], [66,1,0,100,50,"Sustain",null], [67,1,0,100,50,"Attack",null], [68,1,0,100,60,"Threshold",null],
      [69,1,0,100,40,"Release",null], [70,1,0,100,50,"Tone",9], [71,1,0,100,50,"Level",null],
  ]],
  ["od", "OD/DS", [
      [112,1,0,1,0,"On",7], [113,1,0,25,8,"Type",10], [114,1,0,120,50,"Drive",null], [115,1,0,100,50,"Bottom",9], [116,1,0,100,50,"Tone",9],
      [117,1,0,100,50,"Effect level",null], [118,1,0,100,0,"Direct level",null], [119,1,0,1,0,"Solo switch",7], [120,1,0,100,50,"Solo level",null],
      [121,1,0,7,0,"Custom type",11], [122,1,0,10,5,"Custom bottom",12], [123,1,0,10,5,"Custom top",12], [124,1,0,10,5,"Custom low",12],
      [125,1,0,10,5,"Custom high",12],
  ]],
  ["eq", "Equalizer", [
      [240,1,0,1,0,"On",7], [241,1,0,10,0,"Low cut",13], [242,1,0,40,20,"Low gain",14], [243,1,0,27,14,"Low-mid freq",4], [244,1,0,5,1,"Low-mid Q",3],
      [245,1,0,40,20,"Low-mid gain",14], [246,1,0,27,23,"High-mid freq",4], [247,1,0,5,1,"High-mid Q",3], [248,1,0,40,20,"High-mid gain",14],
      [249,1,0,40,20,"High gain",14], [250,1,0,9,9,"High cut",15], [251,1,0,40,20,"Level",14],
  ]],
  ["pre_a", "Preamp", [
      [128,1,0,1,0,"On",7],
  ]],
  ["div", "Preamp channels", [
      [129,1,0,3,0,"Mode",16], [130,1,0,1,0,"CH select",17], [131,1,0,100,0,"Channel delay",18], [132,1,0,100,50,"Dynamic sens",null],
  ]],
  ["ns1", "Noise suppressor 1", [
      [1393,1,0,1,1,"On",7], [1394,1,0,100,30,"Threshold",null], [1395,1,0,100,30,"Release",null], [1396,1,0,2,0,"Detect",19],
  ]],
  ["ns2", "Noise suppressor 2", [
      [1397,1,0,1,1,"On",7], [1398,1,0,100,30,"Threshold",null], [1399,1,0,100,30,"Release",null], [1400,1,0,2,0,"Detect",19],
  ]],
  ["dly", "Delay", [
      [1280,1,0,1,0,"On",7], [1281,1,0,10,0,"Type",20], [1282,2,1,3413,400,"Delay time",21], [1284,1,0,100,50,"Tap time",22], [1285,1,0,100,20,"Feedback",null],
      [1286,1,0,9,9,"High cut",15], [1287,2,1,1713,100,"D1 time",23], [1289,1,0,100,20,"D1 feedback",null], [1290,1,0,9,9,"D1 high cut",15],
      [1291,1,0,120,50,"D1 level",null], [1292,2,1,1713,400,"D2 time",23], [1294,1,0,100,20,"D2 feedback",null], [1295,1,0,9,9,"D2 high cut",15],
      [1296,1,0,120,50,"D2 level",null], [1297,1,0,1,0,"Warp switch",7], [1298,1,0,100,40,"Warp rise time",null], [1299,1,0,100,100,"Warp feedback depth",null],
      [1300,1,0,100,100,"Warp level depth",null], [1301,1,0,100,40,"Mod rate",null], [1302,1,0,100,50,"Mod depth",null], [1303,1,0,120,50,"Effect level",null],
      [1304,1,0,100,100,"Direct level",null],
  ]],
  ["cho", "Chorus", [
      [1312,1,0,1,0,"On",7], [1313,1,0,2,0,"Mode",24], [1314,1,0,113,40,"Rate",25], [1315,1,0,100,50,"Depth",null], [1316,1,0,80,8,"Pre delay",26],
      [1317,1,0,10,0,"Low cut",13], [1318,1,0,9,9,"High cut",15], [1319,1,0,100,100,"Effect level",null],
  ]],
  ["rev", "Reverb", [
      [1328,1,0,1,0,"On",7], [1329,1,0,6,4,"Type",27], [1330,1,0,99,24,"Reverb time",28], [1332,1,0,10,3,"Low cut",13], [1333,1,0,9,5,"High cut",15],
      [1334,1,0,10,8,"Density",null], [1335,1,0,100,35,"Effect level",null], [1336,1,0,100,100,"Direct level",null], [1337,1,0,100,50,"Spring sens",null],
      [1338,2,0,500,0,"Pre delay",29],
  ]],
  ["sr", "Send/return", [
      [1401,1,0,1,0,"On",7], [1402,1,0,2,0,"Mode",30], [1403,1,0,100,50,"Send level",1], [1404,1,0,100,50,"Return level",1],
  ]],
  ["pfx", "Pedal FX", [
      [1344,1,0,1,0,"On",7],
  ]],
  ["wah", "Wah", [
      [1353,1,0,6,0,"Type",31], [1354,1,0,100,100,"Pedal position",null], [1355,1,0,100,0,"Pedal min",null], [1356,1,0,100,100,"Pedal max",null],
      [1357,1,0,100,100,"Effect level",null], [1358,1,0,100,0,"Direct level",null], [1359,1,0,4,0,"Custom type",32], [1360,1,0,10,5,"Custom Q",12],
      [1361,1,0,10,5,"Custom range low",12], [1362,1,0,10,5,"Custom range high",12], [1363,1,0,10,5,"Custom presence",12],
  ]],
  ["pb", "Pedal bend", [
      [1364,1,0,48,24,"Pitch min",33], [1365,1,0,48,36,"Pitch max",33], [1366,1,0,100,0,"Pedal position",null], [1367,1,0,100,100,"Effect level",null],
      [1368,1,0,100,0,"Direct level",null],
  ]],
  ["fv", "Foot volume", [
      [1370,1,0,100,100,"Level",null], [1371,1,0,100,0,"Volume min",null], [1372,1,0,100,100,"Volume max",null], [1373,1,0,3,2,"Volume curve",34],
  ]],
  ["fun", "Pedal functions", [
      [1349,1,0,5,5,"EXP1 pedal",35], [1350,1,0,34,14,"EXP1 pedal switch",36], [1351,1,0,36,1,"CTL1 pedal",37], [1352,1,0,36,11,"CTL2 pedal",37],
  ]],
  ["asc", "Input", [
      [1568,1,0,100,50,"Input sensitivity",null],
  ]],
];

/** One preamp: offsets from the first byte of channel A (90) or B (B0), and of the system preamps. */
export const PREAMP = [
      [0,1,0,40,0,"Type",38], [1,1,0,120,50,"Gain",null], [2,1,0,100,50,"Bass",null], [3,1,0,100,50,"Middle",null], [4,1,0,100,50,"Treble",null],
      [5,1,0,100,0,"Presence",null], [6,1,0,100,50,"Level",null], [7,1,0,1,0,"Bright",7], [8,1,0,2,1,"Gain switch",39], [9,1,0,1,0,"Solo switch",7],
      [10,1,0,100,50,"Solo level",null], [11,1,0,9,1,"Speaker type",40], [12,1,0,4,1,"Mic type",41], [13,1,0,1,1,"Mic distance",42], [14,1,0,10,5,"Mic position",43],
      [15,1,0,100,100,"Mic level",null], [16,1,0,100,0,"Direct level",null], [17,1,0,6,0,"Custom type",44], [18,1,0,10,5,"Custom bottom",12],
      [19,1,0,10,5,"Custom edge",12], [20,1,0,10,5,"Custom bass freq",12], [21,1,0,10,5,"Custom treble freq",12], [22,1,0,10,5,"Custom low",12],
      [23,1,0,10,5,"Custom high",12], [24,1,0,10,7,"Speaker size",45], [25,1,0,20,10,"Speaker colour low",46], [26,1,0,20,10,"Speaker colour high",46],
      [27,1,0,3,2,"Speakers",47], [28,1,0,1,0,"Cabinet",48],
];
export const SYSTEM_PREAMPS = [16400,16432,16528,16560,16656,16688];

/** The effects of FX1 and FX2 in the order of their numbers: [title, offset in FX1, offset in FX2, parameters]. */
export const FX_KINDS = [
  ["T.WAH", 269, 781, [
      [0,1,0,1,1,"Mode",49], [1,1,0,1,1,"Polarity",50], [2,1,0,100,50,"Sens",null], [3,1,0,100,30,"Frequency",null], [4,1,0,100,50,"Peak",null],
      [5,1,0,100,0,"Direct level",null], [6,1,0,100,50,"Effect level",null],
  ]],
  ["AUTO WAH", 276, 788, [
      [0,1,0,1,1,"Mode",49], [1,1,0,100,30,"Frequency",null], [2,1,0,100,50,"Peak",null], [3,1,0,113,50,"Rate",25], [4,1,0,100,50,"Depth",null],
      [5,1,0,100,0,"Direct level",null], [6,1,0,100,50,"Effect level",null],
  ]],
  ["SUB WAH", 688, 1200, [
      [0,1,0,5,0,"Type",51], [1,1,0,100,100,"Pedal position",null], [2,1,0,100,0,"Pedal min",null], [3,1,0,100,100,"Pedal max",null],
      [4,1,0,100,100,"Effect level",null], [5,1,0,100,0,"Direct level",null],
  ]],
  ["ADV. COMP", 258, 770, [
      [0,1,0,7,0,"Type",52], [1,1,0,100,50,"Sustain",null], [2,1,0,100,50,"Attack",null], [3,1,0,100,50,"Tone",9], [4,1,0,100,50,"Level",null],
  ]],
  ["LIMITER", 263, 775, [
      [0,1,0,2,0,"Type",53], [1,1,0,100,0,"Attack",null], [2,1,0,100,60,"Threshold",null], [3,1,0,17,11,"Ratio",54], [4,1,0,100,20,"Release",null],
      [5,1,0,100,25,"Level",null],
  ]],
  ["GRAPHIC EQ", 694, 1206, [
      [0,1,0,24,12,"Level",2], [1,1,0,24,12,"31Hz",2], [2,1,0,24,12,"62Hz",2], [3,1,0,24,12,"125Hz",2], [4,1,0,24,12,"250Hz",2], [5,1,0,24,12,"500Hz",2],
      [6,1,0,24,12,"1kHz",2], [7,1,0,24,12,"2kHz",2], [8,1,0,24,12,"4kHz",2], [9,1,0,24,12,"8kHz",2], [10,1,0,24,12,"16kHz",2],
  ]],
  ["PARAMETRIC EQ", 344, 856, [
      [0,1,0,10,0,"Low cut",13], [1,1,0,40,20,"Low gain",14], [2,1,0,27,14,"Low-mid freq",4], [3,1,0,5,1,"Low-mid Q",3], [4,1,0,40,20,"Low-mid gain",14],
      [5,1,0,27,23,"High-mid freq",4], [6,1,0,5,1,"High-mid Q",3], [7,1,0,40,20,"High-mid gain",14], [8,1,0,40,20,"High gain",14], [9,1,0,9,9,"High cut",15],
      [10,1,0,40,20,"Level",14],
  ]],
  ["TONE MODIFY", 671, 1183, [
      [0,1,0,7,0,"Type",55], [1,1,0,100,50,"Resonance",null], [2,1,0,100,50,"Low",9], [3,1,0,100,50,"High",9], [4,1,0,100,50,"Level",null],
  ]],
  ["GUITAR SIMULATOR", 676, 1188, [
      [0,1,0,7,0,"Type",56], [1,1,0,100,50,"Low",9], [2,1,0,100,50,"High",9], [3,1,0,100,50,"Level",null], [4,1,0,100,50,"Body",null],
  ]],
  ["SLOW GEAR", 318, 830, [
      [0,1,0,100,40,"Sens",null], [1,1,0,100,50,"Rise time",null],
  ]],
  ["DEFRETTER", 429, 941, [
      [0,1,0,100,50,"Tone",9], [1,1,0,100,50,"Sens",null], [2,1,0,100,70,"Attack",null], [3,1,0,100,0,"Depth",null], [4,1,0,100,50,"Resonance",null],
      [5,1,0,100,100,"Effect level",null], [6,1,0,100,0,"Direct level",null],
  ]],
  ["WAVE SYNTH", 443, 955, [
      [0,1,0,1,0,"Wave",57], [1,1,0,100,40,"Cutoff",null], [2,1,0,100,30,"Resonance",null], [3,1,0,100,40,"Filter sens",null], [4,1,0,100,50,"Filter decay",null],
      [5,1,0,100,50,"Filter depth",null], [6,1,0,100,25,"Synth level",null], [7,1,0,100,0,"Direct level",null],
  ]],
  ["GUITAR SYNTH", 451, 963, [
      [0,1,0,3,2,"Wave",58], [1,1,0,100,100,"Sens",null], [2,1,0,1,0,"Chromatic",7], [3,1,0,2,0,"Octave shift",59], [4,1,0,100,50,"PWM rate",null],
      [5,1,0,100,50,"PWM depth",null], [6,1,0,100,50,"Cutoff",null], [7,1,0,100,0,"Resonance",null], [8,1,0,100,40,"Filter sens",null],
      [9,1,0,100,50,"Filter decay",null], [10,1,0,100,50,"Filter depth",60], [11,1,0,101,1,"Attack",61], [12,1,0,100,20,"Release",null], [13,1,0,100,0,"Velocity",null],
      [14,1,0,1,0,"Hold",7], [15,1,0,100,40,"Synth level",null], [16,1,0,100,0,"Direct level",null],
  ]],
  ["SITAR SIMULATOR", 436, 948, [
      [0,1,0,100,50,"Tone",9], [1,1,0,100,50,"Sens",null], [2,1,0,100,50,"Depth",null], [3,1,0,100,32,"Resonance",null], [4,1,0,100,40,"Buzz",null],
      [5,1,0,100,100,"Effect level",null], [6,1,0,100,0,"Direct level",null],
  ]],
  ["OCTAVE", 405, 917, [
      [0,1,0,3,0,"Range",62], [1,1,0,100,50,"Octave level",null], [2,1,0,100,50,"Direct level",null],
  ]],
  ["PITCH SHIFTER", 390, 902, [
      [0,1,0,2,0,"Voice",63], [1,1,0,3,1,"PS1 mode",64], [2,1,0,48,24,"PS1 pitch",33], [3,1,0,100,60,"PS1 fine",9], [4,2,0,307,0,"PS1 pre delay",65],
      [6,1,0,100,100,"PS1 level",null], [7,1,0,3,1,"PS2 mode",64], [8,1,0,48,24,"PS2 pitch",33], [9,1,0,100,40,"PS2 fine",9], [10,2,0,307,0,"PS2 pre delay",65],
      [12,1,0,100,100,"PS2 level",null], [13,1,0,100,0,"PS1 feedback",null], [14,1,0,100,100,"Direct level",null],
  ]],
  ["HARMONIST", 355, 867, [
      [0,1,0,2,0,"Voice",63], [1,1,0,29,12,"HR1 harmony",66], [2,2,0,307,0,"HR1 pre delay",65], [4,1,0,100,100,"HR1 level",null], [5,1,0,29,21,"HR2 harmony",66],
      [6,2,0,307,0,"HR2 pre delay",65], [8,1,0,100,100,"HR2 level",null], [9,1,0,100,0,"HR1 feedback",null], [10,1,0,100,100,"Direct level",null],
      [11,1,0,48,24,"HR1 C","s0"], [12,1,0,48,24,"HR1 Db","s1"], [13,1,0,48,24,"HR1 D","s2"], [14,1,0,48,24,"HR1 Eb","s3"], [15,1,0,48,24,"HR1 E","s4"],
      [16,1,0,48,24,"HR1 F","s5"], [17,1,0,48,24,"HR1 F#","s6"], [18,1,0,48,24,"HR1 G","s7"], [19,1,0,48,24,"HR1 Ab","s8"], [20,1,0,48,24,"HR1 A","s9"],
      [21,1,0,48,24,"HR1 Bb","s10"], [22,1,0,48,24,"HR1 B","s11"], [23,1,0,48,24,"HR2 C","s0"], [24,1,0,48,24,"HR2 Db","s1"], [25,1,0,48,24,"HR2 D","s2"],
      [26,1,0,48,24,"HR2 Eb","s3"], [27,1,0,48,24,"HR2 E","s4"], [28,1,0,48,24,"HR2 F","s5"], [29,1,0,48,24,"HR2 F#","s6"], [30,1,0,48,24,"HR2 G","s7"],
      [31,1,0,48,24,"HR2 Ab","s8"], [32,1,0,48,24,"HR2 A","s9"], [33,1,0,48,24,"HR2 Bb","s10"], [34,1,0,48,24,"HR2 B","s11"],
  ]],
  ["AUTO RIFF", 468, 980, [
      [0,1,0,30,0,"Phrase",67], [1,1,0,1,0,"Loop",7], [2,1,0,113,80,"Tempo",25], [3,1,0,100,100,"Sens",null], [4,1,0,100,50,"Attack",null], [5,1,0,1,0,"Hold",7],
      [6,1,0,100,100,"Effect level",null], [7,1,0,100,0,"Direct level",null], [8,1,0,50,24,"Phrase C step 1","p0"], [9,1,0,50,24,"Phrase C step 2","p0"],
      [10,1,0,50,24,"Phrase C step 3","p0"], [11,1,0,50,24,"Phrase C step 4","p0"], [12,1,0,50,24,"Phrase C step 5","p0"], [13,1,0,50,24,"Phrase C step 6","p0"],
      [14,1,0,50,24,"Phrase C step 7","p0"], [15,1,0,50,24,"Phrase C step 8","p0"], [16,1,0,50,24,"Phrase C step 9","p0"], [17,1,0,50,24,"Phrase C step 10","p0"],
      [18,1,0,50,24,"Phrase C step 11","p0"], [19,1,0,50,24,"Phrase C step 12","p0"], [20,1,0,50,24,"Phrase C step 13","p0"], [21,1,0,50,24,"Phrase C step 14","p0"],
      [22,1,0,50,24,"Phrase C step 15","p0"], [23,1,0,50,24,"Phrase C step 16","p0"], [24,1,0,50,24,"Phrase Db step 1","p1"], [25,1,0,50,24,"Phrase Db step 2","p1"],
      [26,1,0,50,24,"Phrase Db step 3","p1"], [27,1,0,50,24,"Phrase Db step 4","p1"], [28,1,0,50,24,"Phrase Db step 5","p1"], [29,1,0,50,24,"Phrase Db step 6","p1"],
      [30,1,0,50,24,"Phrase Db step 7","p1"], [31,1,0,50,24,"Phrase Db step 8","p1"], [32,1,0,50,24,"Phrase Db step 9","p1"], [33,1,0,50,24,"Phrase Db step 10","p1"],
      [34,1,0,50,24,"Phrase Db step 11","p1"], [35,1,0,50,24,"Phrase Db step 12","p1"], [36,1,0,50,24,"Phrase Db step 13","p1"],
      [37,1,0,50,24,"Phrase Db step 14","p1"], [38,1,0,50,24,"Phrase Db step 15","p1"], [39,1,0,50,24,"Phrase Db step 16","p1"], [40,1,0,50,24,"Phrase D step 1","p2"],
      [41,1,0,50,24,"Phrase D step 2","p2"], [42,1,0,50,24,"Phrase D step 3","p2"], [43,1,0,50,24,"Phrase D step 4","p2"], [44,1,0,50,24,"Phrase D step 5","p2"],
      [45,1,0,50,24,"Phrase D step 6","p2"], [46,1,0,50,24,"Phrase D step 7","p2"], [47,1,0,50,24,"Phrase D step 8","p2"], [48,1,0,50,24,"Phrase D step 9","p2"],
      [49,1,0,50,24,"Phrase D step 10","p2"], [50,1,0,50,24,"Phrase D step 11","p2"], [51,1,0,50,24,"Phrase D step 12","p2"], [52,1,0,50,24,"Phrase D step 13","p2"],
      [53,1,0,50,24,"Phrase D step 14","p2"], [54,1,0,50,24,"Phrase D step 15","p2"], [55,1,0,50,24,"Phrase D step 16","p2"], [56,1,0,50,24,"Phrase Eb step 1","p3"],
      [57,1,0,50,24,"Phrase Eb step 2","p3"], [58,1,0,50,24,"Phrase Eb step 3","p3"], [59,1,0,50,24,"Phrase Eb step 4","p3"], [60,1,0,50,24,"Phrase Eb step 5","p3"],
      [61,1,0,50,24,"Phrase Eb step 6","p3"], [62,1,0,50,24,"Phrase Eb step 7","p3"], [63,1,0,50,24,"Phrase Eb step 8","p3"], [64,1,0,50,24,"Phrase Eb step 9","p3"],
      [65,1,0,50,24,"Phrase Eb step 10","p3"], [66,1,0,50,24,"Phrase Eb step 11","p3"], [67,1,0,50,24,"Phrase Eb step 12","p3"],
      [68,1,0,50,24,"Phrase Eb step 13","p3"], [69,1,0,50,24,"Phrase Eb step 14","p3"], [70,1,0,50,24,"Phrase Eb step 15","p3"],
      [71,1,0,50,24,"Phrase Eb step 16","p3"], [72,1,0,50,24,"Phrase E step 1","p4"], [73,1,0,50,24,"Phrase E step 2","p4"], [74,1,0,50,24,"Phrase E step 3","p4"],
      [75,1,0,50,24,"Phrase E step 4","p4"], [76,1,0,50,24,"Phrase E step 5","p4"], [77,1,0,50,24,"Phrase E step 6","p4"], [78,1,0,50,24,"Phrase E step 7","p4"],
      [79,1,0,50,24,"Phrase E step 8","p4"], [80,1,0,50,24,"Phrase E step 9","p4"], [81,1,0,50,24,"Phrase E step 10","p4"], [82,1,0,50,24,"Phrase E step 11","p4"],
      [83,1,0,50,24,"Phrase E step 12","p4"], [84,1,0,50,24,"Phrase E step 13","p4"], [85,1,0,50,24,"Phrase E step 14","p4"], [86,1,0,50,24,"Phrase E step 15","p4"],
      [87,1,0,50,24,"Phrase E step 16","p4"], [88,1,0,50,24,"Phrase F step 1","p5"], [89,1,0,50,24,"Phrase F step 2","p5"], [90,1,0,50,24,"Phrase F step 3","p5"],
      [91,1,0,50,24,"Phrase F step 4","p5"], [92,1,0,50,24,"Phrase F step 5","p5"], [93,1,0,50,24,"Phrase F step 6","p5"], [94,1,0,50,24,"Phrase F step 7","p5"],
      [95,1,0,50,24,"Phrase F step 8","p5"], [96,1,0,50,24,"Phrase F step 9","p5"], [97,1,0,50,24,"Phrase F step 10","p5"], [98,1,0,50,24,"Phrase F step 11","p5"],
      [99,1,0,50,24,"Phrase F step 12","p5"], [100,1,0,50,24,"Phrase F step 13","p5"], [101,1,0,50,24,"Phrase F step 14","p5"], [102,1,0,50,24,"Phrase F step 15","p5"],
      [103,1,0,50,24,"Phrase F step 16","p5"], [104,1,0,50,24,"Phrase F# step 1","p6"], [105,1,0,50,24,"Phrase F# step 2","p6"],
      [106,1,0,50,24,"Phrase F# step 3","p6"], [107,1,0,50,24,"Phrase F# step 4","p6"], [108,1,0,50,24,"Phrase F# step 5","p6"],
      [109,1,0,50,24,"Phrase F# step 6","p6"], [110,1,0,50,24,"Phrase F# step 7","p6"], [111,1,0,50,24,"Phrase F# step 8","p6"],
      [112,1,0,50,24,"Phrase F# step 9","p6"], [113,1,0,50,24,"Phrase F# step 10","p6"], [114,1,0,50,24,"Phrase F# step 11","p6"],
      [115,1,0,50,24,"Phrase F# step 12","p6"], [116,1,0,50,24,"Phrase F# step 13","p6"], [117,1,0,50,24,"Phrase F# step 14","p6"],
      [118,1,0,50,24,"Phrase F# step 15","p6"], [119,1,0,50,24,"Phrase F# step 16","p6"], [120,1,0,50,24,"Phrase G step 1","p7"],
      [121,1,0,50,24,"Phrase G step 2","p7"], [122,1,0,50,24,"Phrase G step 3","p7"], [123,1,0,50,24,"Phrase G step 4","p7"], [124,1,0,50,24,"Phrase G step 5","p7"],
      [125,1,0,50,24,"Phrase G step 6","p7"], [126,1,0,50,24,"Phrase G step 7","p7"], [127,1,0,50,24,"Phrase G step 8","p7"], [128,1,0,50,24,"Phrase G step 9","p7"],
      [129,1,0,50,24,"Phrase G step 10","p7"], [130,1,0,50,24,"Phrase G step 11","p7"], [131,1,0,50,24,"Phrase G step 12","p7"],
      [132,1,0,50,24,"Phrase G step 13","p7"], [133,1,0,50,24,"Phrase G step 14","p7"], [134,1,0,50,24,"Phrase G step 15","p7"],
      [135,1,0,50,24,"Phrase G step 16","p7"], [136,1,0,50,24,"Phrase Ab step 1","p8"], [137,1,0,50,24,"Phrase Ab step 2","p8"],
      [138,1,0,50,24,"Phrase Ab step 3","p8"], [139,1,0,50,24,"Phrase Ab step 4","p8"], [140,1,0,50,24,"Phrase Ab step 5","p8"],
      [141,1,0,50,24,"Phrase Ab step 6","p8"], [142,1,0,50,24,"Phrase Ab step 7","p8"], [143,1,0,50,24,"Phrase Ab step 8","p8"],
      [144,1,0,50,24,"Phrase Ab step 9","p8"], [145,1,0,50,24,"Phrase Ab step 10","p8"], [146,1,0,50,24,"Phrase Ab step 11","p8"],
      [147,1,0,50,24,"Phrase Ab step 12","p8"], [148,1,0,50,24,"Phrase Ab step 13","p8"], [149,1,0,50,24,"Phrase Ab step 14","p8"],
      [150,1,0,50,24,"Phrase Ab step 15","p8"], [151,1,0,50,24,"Phrase Ab step 16","p8"], [152,1,0,50,24,"Phrase A step 1","p9"],
      [153,1,0,50,24,"Phrase A step 2","p9"], [154,1,0,50,24,"Phrase A step 3","p9"], [155,1,0,50,24,"Phrase A step 4","p9"], [156,1,0,50,24,"Phrase A step 5","p9"],
      [157,1,0,50,24,"Phrase A step 6","p9"], [158,1,0,50,24,"Phrase A step 7","p9"], [159,1,0,50,24,"Phrase A step 8","p9"], [160,1,0,50,24,"Phrase A step 9","p9"],
      [161,1,0,50,24,"Phrase A step 10","p9"], [162,1,0,50,24,"Phrase A step 11","p9"], [163,1,0,50,24,"Phrase A step 12","p9"],
      [164,1,0,50,24,"Phrase A step 13","p9"], [165,1,0,50,24,"Phrase A step 14","p9"], [166,1,0,50,24,"Phrase A step 15","p9"],
      [167,1,0,50,24,"Phrase A step 16","p9"], [168,1,0,50,24,"Phrase Bb step 1","p10"], [169,1,0,50,24,"Phrase Bb step 2","p10"],
      [170,1,0,50,24,"Phrase Bb step 3","p10"], [171,1,0,50,24,"Phrase Bb step 4","p10"], [172,1,0,50,24,"Phrase Bb step 5","p10"],
      [173,1,0,50,24,"Phrase Bb step 6","p10"], [174,1,0,50,24,"Phrase Bb step 7","p10"], [175,1,0,50,24,"Phrase Bb step 8","p10"],
      [176,1,0,50,24,"Phrase Bb step 9","p10"], [177,1,0,50,24,"Phrase Bb step 10","p10"], [178,1,0,50,24,"Phrase Bb step 11","p10"],
      [179,1,0,50,24,"Phrase Bb step 12","p10"], [180,1,0,50,24,"Phrase Bb step 13","p10"], [181,1,0,50,24,"Phrase Bb step 14","p10"],
      [182,1,0,50,24,"Phrase Bb step 15","p10"], [183,1,0,50,24,"Phrase Bb step 16","p10"], [184,1,0,50,24,"Phrase B step 1","p11"],
      [185,1,0,50,24,"Phrase B step 2","p11"], [186,1,0,50,24,"Phrase B step 3","p11"], [187,1,0,50,24,"Phrase B step 4","p11"],
      [188,1,0,50,24,"Phrase B step 5","p11"], [189,1,0,50,24,"Phrase B step 6","p11"], [190,1,0,50,24,"Phrase B step 7","p11"],
      [191,1,0,50,24,"Phrase B step 8","p11"], [192,1,0,50,24,"Phrase B step 9","p11"], [193,1,0,50,24,"Phrase B step 10","p11"],
      [194,1,0,50,24,"Phrase B step 11","p11"], [195,1,0,50,24,"Phrase B step 12","p11"], [196,1,0,50,24,"Phrase B step 13","p11"],
      [197,1,0,50,24,"Phrase B step 14","p11"], [198,1,0,50,24,"Phrase B step 15","p11"], [199,1,0,50,24,"Phrase B step 16","p11"],
  ]],
  ["SOUND HOLD", 668, 1180, [
      [0,1,0,1,0,"Hold",7], [1,1,0,100,50,"Rise time",null], [2,1,0,120,50,"Effect level",null],
  ]],
  ["ACOUSTIC PROCESSOR", 681, 1193, [
      [0,1,0,3,1,"Type",68], [1,1,0,100,50,"Bass",9], [2,1,0,100,50,"Middle",9], [3,1,0,27,16,"Middle freq",4], [4,1,0,100,50,"Treble",9], [5,1,0,100,50,"Presence",9],
      [6,1,0,100,50,"Level",null],
  ]],
  ["FEEDBACKER", 320, 832, [
      [0,1,0,1,1,"Mode",69], [1,1,0,100,70,"Rise time",null], [2,1,0,100,85,"Rise time (octave)",null], [3,1,0,100,50,"Feedback level",null],
      [4,1,0,100,30,"Feedback level (octave)",null], [5,1,0,113,85,"Vibrato rate",25], [6,1,0,100,8,"Vibrato depth",null],
  ]],
  ["ANTI-FEEDBACK", 327, 839, [
      [0,1,0,100,3,"Frequency 1",null], [1,1,0,100,50,"Depth 1",null], [2,1,0,100,3,"Frequency 2",null], [3,1,0,100,50,"Depth 2",null],
      [4,1,0,100,3,"Frequency 3",null], [5,1,0,100,50,"Depth 3",null],
  ]],
  ["PHASER", 286, 798, [
      [0,1,0,3,0,"Type",70], [1,1,0,113,70,"Rate",25], [2,1,0,100,50,"Depth",null], [3,1,0,100,55,"Manual",null], [4,1,0,100,0,"Resonance",null],
      [5,1,0,114,0,"Step rate",71], [6,1,0,100,100,"Effect level",null], [7,1,0,100,0,"Direct level",null],
  ]],
  ["FLANGER", 294, 806, [
      [0,1,0,113,25,"Rate",25], [1,1,0,100,50,"Depth",null], [2,1,0,100,75,"Manual",null], [3,1,0,100,80,"Resonance",null], [4,1,0,100,0,"Separation",null],
      [5,1,0,10,0,"Low cut",13], [6,1,0,100,100,"Effect level",null], [7,1,0,100,0,"Direct level",null],
  ]],
  ["TREMOLO", 283, 795, [
      [0,1,0,100,100,"Wave shape",null], [1,1,0,113,85,"Rate",25], [2,1,0,100,50,"Depth",null],
  ]],
  ["ROTARY", 408, 920, [
      [0,1,0,1,1,"Speed select",72], [1,1,0,113,30,"Rate slow",25], [2,1,0,113,85,"Rate fast",25], [3,1,0,100,50,"Rise time",null], [4,1,0,100,50,"Fall time",null],
      [5,1,0,100,50,"Depth",null],
  ]],
  ["UNI-V", 311, 823, [
      [0,1,0,113,70,"Rate",25], [1,1,0,100,50,"Depth",null], [2,1,0,100,100,"Level",null],
  ]],
  ["PAN", 302, 814, [
      [0,1,0,1,0,"Type",73], [1,1,0,100,50,"Position",74], [2,1,0,100,0,"Wave shape",null], [3,1,0,113,40,"Rate",25], [4,1,0,100,100,"Depth",null],
  ]],
  ["SLICER", 341, 853, [
      [0,1,0,19,0,"Pattern",75], [1,1,0,113,50,"Rate",25], [2,1,0,100,50,"Trigger sens",null],
  ]],
  ["VIBRATO", 307, 819, [
      [0,1,0,113,80,"Rate",25], [1,1,0,100,45,"Depth",null], [2,1,0,1,1,"Trigger",7], [3,1,0,100,80,"Rise time",null],
  ]],
  ["RING MODULATOR", 314, 826, [
      [0,1,0,1,0,"Mode",76], [1,1,0,100,50,"Frequency",null], [2,1,0,100,100,"Effect level",null], [3,1,0,100,100,"Direct level",null],
  ]],
  ["HUMANIZER", 333, 845, [
      [0,1,0,2,1,"Mode",77], [1,1,0,4,0,"Vowel 1",78], [2,1,0,4,2,"Vowel 2",78], [3,1,0,100,50,"Sens",null], [4,1,0,113,50,"Rate",25], [5,1,0,100,100,"Depth",null],
      [6,1,0,100,50,"Manual",null], [7,1,0,100,100,"Level",null],
  ]],
  ["2X2 CHORUS", 414, 926, [
      [0,1,0,16,9,"Crossover freq",79], [1,1,0,113,30,"Low rate",25], [2,1,0,100,40,"Low depth",null], [3,1,0,80,16,"Low pre delay",26],
      [4,1,0,100,50,"Low level",null], [5,1,0,113,40,"High rate",25], [6,1,0,100,50,"High depth",null], [7,1,0,80,8,"High pre delay",26],
      [8,1,0,100,100,"High level",null],
  ]],
  ["SUB DELAY", 423, 935, [
      [0,2,1,1007,400,"Delay time",80], [2,1,0,100,20,"Feedback",null], [3,1,0,9,9,"High cut",15], [4,1,0,120,50,"Effect level",null],
      [5,1,0,100,100,"Direct level",null],
  ]],
];
/** The first effect of FX1 and FX2. */
export const FX_FIRST = [0,22];

/** One assign: offsets from its first byte. */
export const ASSIGN = [
      [0,1,0,1,0,"On",7], [1,2,0,618,8,"Target",null], [3,2,0,16383,0,"Target min",null], [5,2,0,16383,1,"Target max",null], [7,1,0,72,1,"Source",82],
      [8,1,0,1,1,"Switch action",83], [9,1,0,126,0,"Active from",null], [10,1,1,127,127,"Active to",null], [11,1,0,72,4,"Internal trigger",84],
      [12,1,0,100,30,"Internal time",null], [13,1,0,2,0,"Internal curve",85], [14,1,0,113,20,"Wave rate",25], [15,1,0,2,1,"Wave form",86],
];

/** The elements of the chain by number; CHANNEL B is this editor's own mark: where the elements of channel B start. */
export const CHAIN = ["COMP","OD/DS","PREAMP A","PREAMP B","EQ","FX1","FX2","DELAY","CHORUS","REVERB","PEDAL FX","FOOT VOLUME","NS1","NS2","SEND/RETURN","DIGITAL OUT","DIVIDER","MIXER","CHANNEL B"];
/** The bytes of the first chain; 64 is added to an element of channel B. */
export const CHAIN_ORDER = [5,0,10,14,1,16,2,12,67,77,17,4,11,6,7,8,9,15];

/** What an assign can move, by number: [category, [offset, or [label, values]]]. */
export const TARGETS = [
  ["COMP", [64,65,66,67,68,69,70,71]],
  ["OD/DS", [112,113,114,115,116,119,120,117,118]],
  ["PREAMP", [128,129,130,131,132]],
  ["PREAMP A", [144,145,146,147,148,149,150,151,152,153,154,155,156,157,158,159,160]],
  ["PREAMP B", [176,177,178,179,180,181,182,183,184,185,186,187,188,189,190,191,192]],
  ["EQ", [240,241,242,243,244,245,246,247,248,249,250,251]],
  ["FX1", [256,257]],
  ["FX1 T.WAH", [269,270,271,272,273,275,274]],
  ["FX1 AUTO WAH", [276,277,278,279,280,282,281]],
  ["FX1 SUB WAH", [688,689,690,691,692,693]],
  ["FX1 ADV. COMP", [258,259,260,261,262]],
  ["FX1 LIMITER", [263,264,265,266,267,268]],
  ["FX1 GRAPHIC EQ", [695,696,697,698,699,700,701,702,703,704,694]],
  ["FX1 PARAMETRIC EQ", [344,345,346,347,348,349,350,351,352,353,354]],
  ["FX1 TONE MODIFY", [671,673,674,672,675]],
  ["FX1 GUITAR SIMULATOR", [676,677,678,680,679]],
  ["FX1 SLOW GEAR", [318,319]],
  ["FX1 DEFRETTER", [429,430,431,432,433,434,435]],
  ["FX1 WAVE SYNTH", [443,444,445,446,447,448,449,450]],
  ["FX1 GUITAR SYNTH", [452,451,453,454,455,456,457,458,459,460,461,462,463,464,465,466,467]],
  ["FX1 SITAR SIMULATOR", [436,437,438,439,440,441,442]],
  ["FX1 OCTAVE", [405,406,407]],
  ["FX1 PITCH SHIFTER", [390,391,392,393,394,403,396,397,398,399,400,402,404]],
  ["FX1 HARMONIST", [355,356,357,364,359,360,361,363,365]],
  ["FX1 AUTO RIFF", [468,469,470,471,472,473,474,475]],
  ["FX1 SOUND HOLD", [668,669,670]],
  ["FX1 ACOUSTIC PROCESSOR", [681,682,683,684,685,686,687]],
  ["FX1 FEEDBACKER", [320,321,322,323,324,325,326]],
  ["FX1 ANTI-FEEDBACK", [327,328,329,330,331,332]],
  ["FX1 PHASER", [286,287,288,289,290,291,292,293]],
  ["FX1 FLANGER", [294,295,296,297,298,299,300,301]],
  ["FX1 TREMOLO", [283,284,285]],
  ["FX1 ROTARY", [408,409,410,411,412,413]],
  ["FX1 UNI-V", [311,312,313]],
  ["FX1 PAN", [302,303,304,305,306]],
  ["FX1 SLICER", [341,342,343]],
  ["FX1 VIBRATO", [307,308,309,310]],
  ["FX1 RING MODULATOR", [314,315,316,317]],
  ["FX1 HUMANIZER", [333,334,335,336,337,338,339,340]],
  ["FX1 2X2 CHORUS", [414,415,416,417,418,419,420,421,422]],
  ["FX1 SUB DELAY", [423,425,426,427,428]],
  ["FX2", [768,769]],
  ["FX2 T.WAH", [781,782,783,784,785,787,786]],
  ["FX2 AUTO WAH", [788,789,790,791,792,794,793]],
  ["FX2 SUB WAH", [1200,1201,1202,1203,1204,1205]],
  ["FX2 ADV. COMP", [770,771,772,773,774]],
  ["FX2 LIMITER", [775,776,777,778,779,780]],
  ["FX2 GRAPHIC EQ", [1207,1208,1209,1210,1211,1212,1213,1214,1215,1216,1206]],
  ["FX2 PARAMETRIC EQ", [856,857,858,859,860,861,862,863,864,865,866]],
  ["FX2 TONE MODIFY", [1183,1185,1186,1184,1187]],
  ["FX2 GUITAR SIMULATOR", [1188,1189,1190,1192,1191]],
  ["FX2 SLOW GEAR", [830,831]],
  ["FX2 DEFRETTER", [941,942,943,944,945,946,947]],
  ["FX2 WAVE SYNTH", [955,956,957,958,959,960,961,962]],
  ["FX2 GUITAR SYNTH", [964,963,965,966,967,968,969,970,971,972,973,974,975,976,977,978,979]],
  ["FX2 SITAR SIMULATOR", [948,949,950,951,952,953,954]],
  ["FX2 OCTAVE", [917,918,919]],
  ["FX2 PITCH SHIFTER", [902,903,904,905,906,915,908,909,910,911,912,914,916]],
  ["FX2 HARMONIST", [867,868,869,876,871,872,873,875,877]],
  ["FX2 AUTO RIFF", [980,981,982,983,984,985,986,987]],
  ["FX2 SOUND HOLD", [1180,1181,1182]],
  ["FX2 ACOUSTIC PROCESSOR", [1193,1194,1195,1196,1197,1198,1199]],
  ["FX2 FEEDBACKER", [832,833,834,835,836,837,838]],
  ["FX2 ANTI-FEEDBACK", [839,840,841,842,843,844]],
  ["FX2 PHASER", [798,799,800,801,802,803,804,805]],
  ["FX2 FLANGER", [806,807,808,809,810,811,812,813]],
  ["FX2 TREMOLO", [795,796,797]],
  ["FX2 ROTARY", [920,921,922,923,924,925]],
  ["FX2 UNI-V", [823,824,825]],
  ["FX2 PAN", [814,815,816,817,818]],
  ["FX2 SLICER", [853,854,855]],
  ["FX2 VIBRATO", [819,820,821,822]],
  ["FX2 RING MODULATOR", [826,827,828,829]],
  ["FX2 HUMANIZER", [845,846,847,848,849,850,851,852]],
  ["FX2 2X2 CHORUS", [926,927,928,929,930,931,932,933,934]],
  ["FX2 SUB DELAY", [935,937,938,939,940]],
  ["DELAY", [1280,1281,1282,1284,1285,1286,1287,1289,1290,1291,1292,1294,1295,1296,1297,1298,1299,1300,1301,1302,1303,1304]],
  ["CHORUS", [1312,1313,1314,1315,1316,1317,1318,1319]],
  ["REVERB", [1328,1329,1330,1338,1332,1333,1334,1335,1336,1337]],
  ["MASTER", [1376,1377,1380,1379,1378,1381,1382,1384]],
  ["AMP CONTROL", [1385]],
  ["PEDAL FX", [1344]],
  ["WAH", [1353,1354,1355,1356,1357,1358]],
  ["PEDAL BEND", [1364,1365,1366,1367,1368]],
  ["FOOT VOLUME", [1373,1371,1372,1370]],
  ["SEND/RETURN", [1401,1402,1403,1404]],
  ["NS1", [1393,1394,1395,1396]],
  ["NS2", [1397,1398,1399,1400]],
  ["TUNER", [["Tuner",7]]],
  ["MANUAL MODE", [["Manual mode",7]]],
  ["PHRASE LOOP", [["On",7],["Record/play",7],["Clear",7],["Mute/play",7]]],
  ["TAP", [["BPM tap",7],["Delay tap",7]]],
  ["MIDI", [["Start/stop",7],["MMC play/stop",7]]],
  ["PATCH", [["Level +10",7],["Level +20",7],["Level -10",7],["Level -20",7],["Number up",7],["Number down",7],["Bank up",7],["Bank down",7]]],
];

/** System settings: offsets in the first part of the system memory. */
export const SYSTEM = [
  ["lcd", "Display", [
      [0,1,0,15,8,"Contrast",87], [113,1,0,1,0,"Dial",88],
  ]],
  ["play", "Play", [
      [16,1,0,3,0,"Preamp settings",89], [17,1,0,1,0,"Patch change",90], [18,1,0,1,0,"Bank change",91], [19,2,0,99,0,"Bank range from",92],
      [21,2,0,99,99,"Bank range to",92], [23,1,0,1,1,"EXP pedal hold",7], [24,1,0,1,0,"Pedal indicator",7], [112,1,0,5,0,"Current number pedal",93],
  ]],
  ["tun", "Tuner", [
      [48,1,0,10,5,"Pitch",94], [49,1,0,1,1,"Output",95],
  ]],
  ["io", "Output", [
      [80,1,0,40,20,"NS threshold",14], [81,1,0,100,50,"Reverb level",96], [82,1,0,1,0,"Main out level",97],
  ]],
  ["geq", "Global EQ", [
      [72,1,0,24,12,"Low gain",2], [73,1,0,24,12,"Mid gain",2], [74,1,0,5,1,"Mid Q",3], [75,1,0,27,16,"Mid freq",4], [76,1,0,24,12,"High gain",2],
  ]],
  ["usb", "USB audio", [
      [32,1,0,1,0,"Driver mode",98], [33,1,0,1,1,"Monitor command",99], [34,1,0,100,50,"USB and digital out level",96], [35,1,0,100,50,"USB mix level",96],
  ]],
  ["loop", "Phrase loop", [
      [96,1,0,1,0,"Mode",100], [97,1,0,1,0,"Record mode",101], [98,1,0,1,0,"Pedal mode",7], [100,1,0,120,100,"Play level",null], [101,1,0,1,0,"Clear pedal",102],
  ]],
  ["knob", "Knobs", [
      [114,2,0,64,50,"Knob 1",103], [116,2,0,64,51,"Knob 2",103], [118,2,0,64,52,"Knob 3",103], [120,2,0,64,53,"Knob 4",103],
  ]],
  ["man", "Manual mode", [
      [336,1,0,33,6,"Pedal 1",104], [337,1,0,33,12,"Pedal 2",104], [338,1,0,33,9,"Pedal 3",104], [339,1,0,33,10,"Pedal 4",104], [340,1,0,33,30,"Bank up",104],
      [341,1,0,33,31,"Bank down",104],
  ]],
  ["pref", "Settings come from", [
      [122,1,0,1,0,"EXP1 pedal",105], [123,1,0,1,0,"EXP1 pedal switch",105], [124,1,0,1,0,"CTL1 pedal",105], [125,1,0,1,0,"CTL2 pedal",105],
      [126,1,0,1,0,"EXP2 pedal",105], [127,1,0,1,0,"CTL3 pedal",105], [128,1,0,1,0,"CTL4 pedal",105],
  ]],
  ["c0", "EXP1 pedal", [
      [145,2,0,6,0,"Function",106], [147,2,0,100,0,"Min",null], [149,2,0,100,100,"Max",null],
  ]],
  ["c1", "EXP1 pedal switch", [
      [161,2,0,34,0,"Function",36], [163,2,0,1,0,"Min",7], [165,2,0,1,1,"Max",7], [167,1,0,1,1,"Switch action",83],
  ]],
  ["c2", "CTL1 pedal", [
      [177,2,0,34,0,"Function",36], [179,2,0,1,0,"Min",7], [181,2,0,1,1,"Max",7], [183,1,0,1,1,"Switch action",83],
  ]],
  ["c3", "CTL2 pedal", [
      [193,2,0,34,0,"Function",36], [195,2,0,1,0,"Min",7], [197,2,0,1,1,"Max",7], [199,1,0,1,1,"Switch action",83],
  ]],
  ["c4", "EXP2 pedal", [
      [209,2,0,2,0,"Function",107], [211,2,0,100,0,"Min",null], [213,2,0,100,100,"Max",null],
  ]],
  ["c5", "CTL3 pedal", [
      [225,2,0,34,0,"Function",36], [227,2,0,1,0,"Min",7], [229,2,0,1,1,"Max",7], [231,1,0,1,1,"Switch action",83],
  ]],
  ["c6", "CTL4 pedal", [
      [241,2,0,34,0,"Function",36], [243,2,0,1,0,"Min",7], [245,2,0,1,1,"Max",7], [247,1,0,1,1,"Switch action",83],
  ]],
];

/** MIDI settings: offsets in their own part. */
export const MIDI = [
  ["midi", "MIDI", [
      [0,1,0,1,1,"Omni mode",7], [1,1,1,16,1,"Receive channel",null], [2,1,0,16,16,"Transmit channel",112], [4,1,0,1,0,"Clock",109], [5,1,0,1,1,"Program change out",7],
      [13,1,0,1,0,"Program changes choose",110],
  ]],
  ["send", "Controllers sent", [
      [6,1,0,63,7,"EXP1 pedal",111], [7,1,0,63,50,"EXP1 pedal switch",111], [8,1,0,63,48,"CTL1 pedal",111], [9,1,0,63,49,"CTL2 pedal",111],
      [10,1,0,63,0,"EXP2 pedal",111], [11,1,0,63,0,"CTL3 pedal",111], [12,1,0,63,0,"CTL4 pedal",111],
  ]],
];

/** Bytes the unit keeps and shows on no page: [offset, first value, 2 = two bytes]. */
export const SPARE = [[1569,0],[1570,0]];
export const SYSTEM_SPARE = [[64,20],[65,20],[66,20],[67,20],[68,20],[69,20],[70,20],[71,20],[77,0],[78,1],[79,0],[99,0],[144,0],[151,1],[152,0],[153,127],[160,0],[168,0],[169,127],[176,0],[184,0],[185,127],[192,0],[200,0],[201,127],[208,0],[215,1],[216,0],[217,127],[224,0],[232,0],[233,127],[240,0],[248,0],[249,127],[352,0],[353,0],[354,0],[355,0],[356,0],[357,0],[358,0],[359,0],[360,0],[368,0],[369,0],[370,0],[371,0],[372,0],[373,0],[374,0],[375,0],[376,0],[377,0],[378,0],[379,0],[380,0],[381,0]];

/** Names of the quick settings: [what, number of the name]. */
export const QUICK_NAMES = [["COMP",0],["OD/DS",2],["PREAMP",3],["EQ",5],["FX T.WAH",8],["FX AUTO WAH",9],["FX SUB WAH",38],["FX ADV. COMP",6],["FX LIMITER",7],["FX GRAPHIC EQ",39],["FX PARAMETRIC EQ",22],["FX TONE MODIFY",35],["FX GUITAR SIMULATOR",36],["FX SLOW GEAR",17],["FX DEFRETTER",29],["FX WAVE SYNTH",31],["FX GUITAR SYNTH",32],["FX SITAR SIMULATOR",30],["FX OCTAVE",25],["FX PITCH SHIFTER",24],["FX HARMONIST",23],["FX AUTO RIFF",33],["FX SOUND HOLD",34],["FX ACOUSTIC PROCESSOR",37],["FX FEEDBACKER",18],["FX ANTI-FEEDBACK",19],["FX PHASER",11],["FX FLANGER",12],["FX TREMOLO",10],["FX ROTARY",26],["FX UNI-V",15],["FX PAN",13],["FX SLICER",21],["FX VIBRATO",14],["FX RING MODULATOR",16],["FX HUMANIZER",20],["FX 2X2 CHORUS",27],["FX SUB DELAY",28],["DELAY",43],["CHORUS",44],["REVERB",45],["WAH",46],["PEDAL BEND",47],["SEND/RETURN",48],["ASSIGN",49]];
