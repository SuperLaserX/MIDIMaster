// Boss GT-1 (OS 1.09): parameters, value texts and control targets, read from the unit's own tables.
// Written by tools/boss/gt100/gen_gt1.py: do not edit.
// The form is explained in boss-gtx-params.js; the texts in boss-gt100-data.js.

export const LISTS = [
  "0|2|4|6|8|10|12|14|16|18|20|22|24|26|28|30|32|34|36|38|40|42|44|46|48|50|52|54|56|58|60|62|64|66|68|70|72|74|76|78|80|82|84|86|88|90|92|94|96|98|100|102|104|106|108|110|112|114|116|118|120|122|124|126|128|130|132|134|136|138|140|142|144|146|148|150|152|154|156|158|160|162|164|166|168|170|172|174|176|178|180|182|184|186|188|190|192|194|196|198|200",
  "{+-20~20}dB",
  "20.0Hz|25.0Hz|31.5Hz|40.0Hz|50.0Hz|63.0Hz|80.0Hz|100Hz|125Hz|160Hz|200Hz|250Hz|315Hz|400Hz|500Hz|630Hz|800Hz|1.00kHz|1.25kHz|1.60kHz|2.00kHz|2.50kHz|3.15kHz|4.00kHz|5.00kHz|6.30kHz|8.00kHz|10.0kHz",
  "0.5|1|2|4|8|16",
  "C (Am)|Db (Bbm)|D (Bm)|Eb (Cm)|E (C#m)|F (Dm)|F# (D#m)|G (Em)|Ab (Fm)|A (F#m)|Bb (Gm)|B (G#m)",
  "JAZZ/FUSION|BLUES|COUNTRY|DISCO|SOUL/FUNK|OLDIES|ROCK|ALTERNATIVE|HARD ROCK|STUDIO|METAL/CORE|ACOUSTIC|R&B|POPS|LATIN|TRADITIONAL|USER1|USER2|USER3",
  "OFF|ON",
  "MID BOOST|CLEAN BOOST|TREBLE BOOST|CRUNCH|NATURAL OD|WARM OD|FAT DS|LEAD DS|METAL DS|OCTAVE FUZZ|A-DIST|BLUES OD|OD-1|T-SCREAM|TURBO OD|DIST|RAT|GUV DS|DST+|METAL ZONE|'60S FUZZ|MUFF FUZZ",
  "{+-50~50}",
  "NATURAL CLEAN|FULL RANGE|COMBO CRUNCH|STACK CRUNCH|HiGAIN STACK|POWER DRIVE|EXTREME LEAD|CORE METAL|JC-120|CLEAN TWIN|PRO CRUNCH|TWEED|DELUXE CRUNCH|VO DRIVE|VO LEAD|MATCH DRIVE|BG LEAD|BG DRIVE|MS1959 I|MS1959 I+II|R-FIER VINTAGE|R-FIER MODERN|T-AMP LEAD|SLDN|5150 DRIVE|BGNR UB|ORNG ROCK",
  "OFF|ORIGIN|1x8\"|1x10\"|1x12\"|2x12\"|4x10\"|4x12\"|8x12\"",
  "OFF|{1~100}",
  "INPUT|NS INPUT|FV OUT",
  "ADV. COMP|LIMITER|T.WAH|GRAPHIC EQ|PARAMETRIC EQ|TONE MODIFY|GUITAR SIM|AC. GUITAR SIM|SLOW GEAR|OCTAVE|PITCH SHIFTER|HARMONIST|OVERTONE|FEEDBACKER|AC. PROCESSOR|PHASER|FLANGER|TREMOLO|ROTARY 2|UNI-V|VIBRATO|CHORUS|SUB DELAY",
  "BOSS|HI-BAND|LIGHT|D-COMP|ORANGE|FAT|MILD|STEREO",
  "BOSS|RACK 160D|VTG RACK U",
  "1:1|1.2:1|1.4:1|1.6:1|1.8:1|2:1|2.3:1|2.6:1|3:1|3.5:1|4:1|5:1|6:1|8:1|10:1|12:1|20:1|INF:1",
  "LPF|BPF",
  "DOWN|UP",
  "FAT|PRESENCE|MILD|TIGHT|ENHANCE|RESO1|RESO2|RESO3",
  "S→H|H→S|H→HF|S→HLW|H→HLW|S→AC|H→AC|P→AC",
  "{+-24~24}",
  "{0~300}ms|BPM 1/16|BPM 1/8T|BPM 1/16.|BPM 1/8|BPM 1/4T|BPM 1/8.|BPM 1/4",
  "-2oct|{+-14~-9}th|-1oct|{+-7~-4}th|-3rd|-2nd|UNISON|+2nd|+3rd|{+4~7}th|+1oct|{+9~14}th|+2oct",
  "SMALL|MEDIUM|BRIGHT|POWER",
  "4STAGE|8STAGE|12STAGE|BiPHASE",
  "{0~100}|BPM 1/1|BPM 1/2.|BPM 1/1T|BPM 1/2|BPM 1/4.|BPM 1/2T|BPM 1/4|BPM 1/8.|BPM 1/4T|BPM 1/8|BPM 1/16.|BPM 1/8T|BPM 1/16",
  "FLAT|55Hz|110Hz|165Hz|200Hz|280Hz|340Hz|400Hz|500Hz|630Hz|800Hz",
  "100:0|100:2|100:4|100:6|100:8|100:10|100:12|100:14|100:16|100:18|100:20|100:22|100:24|100:26|100:28|100:30|100:32|100:34|100:36|100:38|100:40|100:42|100:44|100:46|100:48|100:50|100:52|100:54|100:56|100:58|100:60|100:62|100:64|100:66|100:68|100:70|100:72|100:74|100:76|100:78|100:80|100:82|100:84|100:86|100:88|100:90|100:92|100:94|100:96|100:98|100:100|98:100|96:100|94:100|92:100|90:100|88:100|86:100|84:100|82:100|80:100|78:100|76:100|74:100|72:100|70:100|68:100|66:100|64:100|62:100|60:100|58:100|56:100|54:100|52:100|50:100|48:100|46:100|44:100|42:100|40:100|38:100|36:100|34:100|32:100|30:100|28:100|26:100|24:100|22:100|20:100|18:100|16:100|14:100|12:100|10:100|8:100|6:100|4:100|2:100|0:100",
  "SLOW|FAST",
  "MONO|STEREO1|STEREO2",
  "FLAT|20.0Hz|25.0Hz|31.5Hz|40.0Hz|50.0Hz|63.0Hz|80.0Hz|100Hz|125Hz|160Hz|200Hz|250Hz|315Hz|400Hz|500Hz|630Hz|800Hz",
  "630Hz|800Hz|1.00kHz|1.25kHz|1.60kHz|2.00kHz|2.50kHz|3.15kHz|4.00kHz|5.00kHz|6.30kHz|8.00kHz|10.0kHz|12.5kHz|FLAT",
  "MONO|PAN",
  "{1~1000}ms|BPM 1/16|BPM 1/8T|BPM 1/16.|BPM 1/8|BPM 1/4T|BPM 1/8.|BPM 1/4",
  "{0~100}%",
  "STANDARD|PAN|REVERSE|ANALOG|TAPE|MOD|TERA ECHO",
  "{1~2000}ms|BPM 1/16|BPM 1/8T|BPM 1/16.|BPM 1/8|BPM 1/4T|BPM 1/8.|BPM 1/4|BPM 1/2T|BPM 1/4.|BPM 1/2|BPM 1/1T|BPM 1/2.|BPM 1/1",
  "AMBIENCE|ROOM|HALL1|HALL2|PLATE|SPRING|MOD|DELAY",
  "0.1s|0.2s|0.3s|0.4s|0.5s|0.6s|0.7s|0.8s|0.9s|1.0s|1.1s|1.2s|1.3s|1.4s|1.5s|1.6s|1.7s|1.8s|1.9s|2.0s|2.1s|2.2s|2.3s|2.4s|2.5s|2.6s|2.7s|2.8s|2.9s|3.0s|3.1s|3.2s|3.3s|3.4s|3.5s|3.6s|3.7s|3.8s|3.9s|4.0s|4.1s|4.2s|4.3s|4.4s|4.5s|4.6s|4.7s|4.8s|4.9s|5.0s|5.1s|5.2s|5.3s|5.4s|5.5s|5.6s|5.7s|5.8s|5.9s|6.0s|6.1s|6.2s|6.3s|6.4s|6.5s|6.6s|6.7s|6.8s|6.9s|7.0s|7.1s|7.2s|7.3s|7.4s|7.5s|7.6s|7.7s|7.8s|7.9s|8.0s|8.1s|8.2s|8.3s|8.4s|8.5s|8.6s|8.7s|8.8s|8.9s|9.0s|9.1s|9.2s|9.3s|9.4s|9.5s|9.6s|9.7s|9.8s|9.9s|10.0s",
  "{1~650}ms|BPM 1/16|BPM 1/8T|BPM 1/16.|BPM 1/8|BPM 1/4T|BPM 1/8.|BPM 1/4",
  "CRY WAH|VO WAH|FAT WAH|LIGHT WAH|7STRING WAH|RESO WAH|PEDAL BEND",
  "OFF|OD/DS SOLO|PREAMP SOLO|FX1|OD/DS|PREAMP|FX2|DELAY|REVERB|PEDAL FX|TUNER|BPM TAP|DELAY TAP|LEVEL +10|LEVEL +20|LEVEL -10|LEVEL -20|NUMBER INC|NUMBER DEC|LED ON/OFF",
  "MOMENT|TOGGLE",
  "OFF|OD/DS SOLO|PREAMP SOLO|FX1|OD/DS|PREAMP|FX2|DELAY|REVERB|PEDAL FX|TUNER|LEVEL +10|LEVEL +20|LEVEL -10|LEVEL -20",
  "OFF|OD/DS SOLO|PREAMP SOLO|FX1|OD/DS|PREAMP|FX2|DELAY|REVERB|PEDAL FX|TUNER|BPM TAP|DELAY TAP|LEVEL +10|LEVEL +20|LEVEL -10|LEVEL -20|NUMBER INC|NUMBER DEC",
  "OFF|FOOT VOLUME|PEDAL FX|PEDAL FX/FV",
  "OFF|FOOT VOLUME",
  "ON/OFF|TYPE|TYPE|SUSTAIN|ATTACK|TONE|LEVEL|TYPE|ATTACK|THRESHOLD|RATIO|RELEASE|LEVEL|MODE|POLARITY|SENS|FREQ|PEAK|LEVEL|100Hz|200Hz|400Hz|800Hz|1.6kHz|3.2kHz|6.4kHz|LEVEL|LOW GAIN|LM FREQ|LM Q|LM GAIN|HM FREQ|HM Q|HM GAIN|HIGH GAIN|LEVEL|TYPE|RESONANCE|LOW|HIGH|LEVEL|TYPE|LOW|HIGH|BODY|LEVEL|BODY|LOW|HIGH|LEVEL|SENS|RISE TIME|LEVEL|-2 OCT|-1 OCT|D.LEVEL|PITCH|FINE|PRE DELAY|E.LEVEL|FEEDBACK|D.LEVEL|HARMONY|PRE DELAY|E.LEVEL|FEEDBACK|D.LEVEL|LOWER|UPPER|D.LEVEL|DETUNE|TONE|DEPTH|TRIGGER|TYPE|BASS|MIDDLE|TREBLE|PRESENCE|LEVEL|TYPE|RATE|DEPTH|MANUAL|RESONANCE|LEVEL|RATE|DEPTH|MANUAL|RESONANCE|LOW CUT|LEVEL|WAVE|RATE|DEPTH|LEVEL|SPEED|RATE SLOW|RATE FAST|TRANSITION|B/H BAL|LEVEL|RATE|DEPTH|LEVEL|RATE|DEPTH|TRIGGER|RISE TIME|LEVEL|RATE|DEPTH|E.LEVEL|MODE|LOW CUT|HIGH CUT|TYPE|TIME|FEEDBACK|HIGH CUT|E.LEVEL|D.LEVEL|TAP TIME|ON/OFF|TYPE|DRIVE|BOTTOM|TONE|E.LEVEL|D.LEVEL|ON/OFF|TYPE|GAIN|LEVEL|BASS|MIDDLE|TREBLE|PRESENCE|BRIGHT|SP TYPE|ON/OFF|TYPE|TYPE|SUSTAIN|ATTACK|TONE|LEVEL|TYPE|ATTACK|THRESHOLD|RATIO|RELEASE|LEVEL|MODE|POLARITY|SENS|FREQ|PEAK|LEVEL|100Hz|200Hz|400Hz|800Hz|1.6kHz|3.2kHz|6.4kHz|LEVEL|LOW GAIN|LM FREQ|LM Q|LM GAIN|HM FREQ|HM Q|HM GAIN|HIGH GAIN|LEVEL|TYPE|RESONANCE|LOW|HIGH|LEVEL|TYPE|LOW|HIGH|BODY|LEVEL|BODY|LOW|HIGH|LEVEL|SENS|RISE TIME|LEVEL|-2 OCT|-1 OCT|D.LEVEL|PITCH|FINE|PRE DELAY|E.LEVEL|FEEDBACK|D.LEVEL|HARMONY|PRE DELAY|E.LEVEL|FEEDBACK|D.LEVEL|LOWER|UPPER|D.LEVEL|DETUNE|TONE|DEPTH|TRIGGER|TYPE|BASS|MIDDLE|TREBLE|PRESENCE|LEVEL|TYPE|RATE|DEPTH|MANUAL|RESONANCE|LEVEL|RATE|DEPTH|MANUAL|RESONANCE|LOW CUT|LEVEL|WAVE|RATE|DEPTH|LEVEL|SPEED|RATE SLOW|RATE FAST|TRANSITION|B/H BAL|LEVEL|RATE|DEPTH|LEVEL|RATE|DEPTH|TRIGGER|RISE TIME|LEVEL|RATE|DEPTH|E.LEVEL|MODE|LOW CUT|HIGH CUT|TYPE|TIME|FEEDBACK|HIGH CUT|E.LEVEL|D.LEVEL|TAP TIME|ON/OFF|TYPE|TIME|FEEDBACK|HIGH CUT|E.LEVEL|TAP TIME|MOD RATE|MOD DEPTH|TE TIME|TE FEEDBK|TE TONE|TE E.LEVEL|TE D.LEVEL|TE HOLD|ON/OFF|TYPE|TIME|LOW CUT|HIGH CUT|E.LEVEL|SPRING|DLY TIME|DLY FB|DLY HI CUT|DLY E.LEVEL|DLY D.LEVEL|LEVEL|ON/OFF|TYPE|WAH LEVEL|WAHPDMIN|WAHPDMAX|WAHPDPOS|PB LEVEL|PB PITCH|PB PD POS|PATCH LVL|LOW GAIN|MID FREQ|MID Q|MID GAIN|HIGH GAIN|BPM|KEY|TUNER SW|ON/OFF|REC/PLAY|STOP/PLAY|CLEAR|LEVEL +10|LEVEL +20|LEVEL -10|LEVEL -20",
  "EXP1|CTL1|EXP2|CTL2|CTL3|INTERNAL PEDAL|WAVE PEDAL",
  "PATCH CHANGE|EXP1 LOW|EXP1 MID|EXP1 HIGH|EXP1 SW|CTL1|EXP2|CTL2|CTL3",
  "LINEAR|SLOW|FAST",
  "SAW|TRI|SINE",
  "JC-120|SMALL AMP|COMBO AMP|STACK AMP|JC-120 RETURN|COMBO RETURN|STACK RETURN|LINE/PHONES",
  "-10dB|+4dB",
  "0%|2%|4%|6%|8%|10%|12%|14%|16%|18%|20%|22%|24%|26%|28%|30%|32%|34%|36%|38%|40%|42%|44%|46%|48%|50%|52%|54%|56%|58%|60%|62%|64%|66%|68%|70%|72%|74%|76%|78%|80%|82%|84%|86%|88%|90%|92%|94%|96%|98%|100%|102%|104%|106%|108%|110%|112%|114%|116%|118%|120%|122%|124%|126%|128%|130%|132%|134%|136%|138%|140%|142%|144%|146%|148%|150%|152%|154%|156%|158%|160%|162%|164%|166%|168%|170%|172%|174%|176%|178%|180%|182%|184%|186%|188%|190%|192%|194%|196%|198%|200%",
  "DISABLE|ENABLE",
  "{1~16}",
  "WAIT|IMMEDIATE",
  "OFF|TUNER|Ch.A/B|OD/DS SOLO|A/B SOLO|A&B SOLO",
  "NUMBER|PATCH",
  "OFF|TUNER|LOOP|MEM+1|MEM-1",
  "U01:|U02:|U03:|U04:|U05:|U06:|U07:|U08:|U09:|U10:|U11:|U12:|U13:|U14:|U15:|U16:|U17:|U18:|U19:|U20:|U21:|U22:|U23:|U24:|U25:|U26:|U27:|U28:|U29:|U30:|U31:|U32:|U33:|U34:|U35:|U36:|U37:|U38:|U39:|U40:|U41:|U42:|U43:|U44:|U45:|U46:|U47:|U48:|U49:|U50:|U51:|U52:|U53:|U54:|U55:|U56:|U57:|U58:|U59:|U60:|U61:|U62:|U63:|U64:|U65:|U66:|U67:|U68:|U69:|U70:|U71:|U72:|U73:|U74:|U75:|U76:|U77:|U78:|U79:|U80:|U81:|U82:|U83:|U84:|U85:|U86:|U87:|U88:|U89:|U90:|U91:|U92:|U93:|U94:|U95:|U96:|U97:|U98:|U99:|P01:|P02:|P03:|P04:|P05:|P06:|P07:|P08:|P09:|P10:|P11:|P12:|P13:|P14:|P15:|P16:|P17:|P18:|P19:|P20:|P21:|P22:|P23:|P24:|P25:|P26:|P27:|P28:|P29:|P30:|P31:|P32:|P33:|P34:|P35:|P36:|P37:|P38:|P39:|P40:|P41:|P42:|P43:|P44:|P45:|P46:|P47:|P48:|P49:|P50:|P51:|P52:|P53:|P54:|P55:|P56:|P57:|P58:|P59:|P60:|P61:|P62:|P63:|P64:|P65:|P66:|P67:|P68:|P69:|P70:|P71:|P72:|P73:|P74:|P75:|P76:|P77:|P78:|P79:|P80:|P81:|P82:|P83:|P84:|P85:|P86:|P87:|P88:|P89:|P90:|P91:|P92:|P93:|P94:|P95:|P96:|P97:|P98:|P99:",
  "OFF|PATCH|FX1 ADV. COMP type|FX1 ADV. COMP sustain|FX1 ADV. COMP attack|FX1 ADV. COMP tone|FX1 ADV. COMP level|FX1 LIMITER type|FX1 LIMITER attack|FX1 LIMITER threshold|FX1 LIMITER ratio|FX1 LIMITER release|FX1 LIMITER level|FX1 T.WAH mode|FX1 T.WAH polarity|FX1 T.WAH sens|FX1 T.WAH freq|FX1 T.WAH peak|FX1 T.WAH level|FX1 GRAPHIC EQ 100 Hz|FX1 GRAPHIC EQ 200 Hz|FX1 GRAPHIC EQ 400 Hz|FX1 GRAPHIC EQ 800 Hz|FX1 GRAPHIC EQ 1.6 kHz|FX1 GRAPHIC EQ 3.2 kHz|FX1 GRAPHIC EQ 6.4 kHz|FX1 GRAPHIC EQ level|FX1 PARAMETRIC EQ low gain|FX1 PARAMETRIC EQ low-mid freq|FX1 PARAMETRIC EQ low-mid Q|FX1 PARAMETRIC EQ low-mid gain|FX1 PARAMETRIC EQ high-mid freq|FX1 PARAMETRIC EQ high-mid Q|FX1 PARAMETRIC EQ high-mid gain|FX1 PARAMETRIC EQ high gain|FX1 PARAMETRIC EQ level|FX1 TONE MODIFY type|FX1 TONE MODIFY resonance|FX1 TONE MODIFY low|FX1 TONE MODIFY high|FX1 TONE MODIFY level|FX1 GUITAR SIM type|FX1 GUITAR SIM low|FX1 GUITAR SIM high|FX1 GUITAR SIM level|FX1 GUITAR SIM body|FX1 AC. GUITAR SIM high|FX1 AC. GUITAR SIM body|FX1 AC. GUITAR SIM low|FX1 AC. GUITAR SIM level|FX1 SLOW GEAR sens|FX1 SLOW GEAR rise time|FX1 SLOW GEAR level|FX1 OCTAVE -2 octaves|FX1 OCTAVE -1 octave|FX1 OCTAVE direct level|FX1 PITCH SHIFTER pitch|FX1 PITCH SHIFTER fine|FX1 PITCH SHIFTER pre delay|FX1 PITCH SHIFTER effect level|FX1 PITCH SHIFTER feedback|FX1 PITCH SHIFTER direct level|FX1 HARMONIST harmony|FX1 HARMONIST pre delay|FX1 HARMONIST effect level|FX1 HARMONIST feedback|FX1 HARMONIST direct level|FX1 OVERTONE detune|FX1 OVERTONE tone|FX1 OVERTONE upper level|FX1 OVERTONE lower level|FX1 OVERTONE direct level|FX1 FEEDBACKER depth|FX1 FEEDBACKER trigger|FX1 AC. PROCESSOR type|FX1 AC. PROCESSOR bass|FX1 AC. PROCESSOR middle|FX1 AC. PROCESSOR treble|FX1 AC. PROCESSOR presence|FX1 AC. PROCESSOR level|FX1 PHASER type|FX1 PHASER rate|FX1 PHASER depth|FX1 PHASER manual|FX1 PHASER resonance|FX1 PHASER level|FX1 FLANGER rate|FX1 FLANGER depth|FX1 FLANGER manual|FX1 FLANGER resonance|FX1 FLANGER low cut|FX1 FLANGER level|FX1 TREMOLO wave shape|FX1 TREMOLO rate|FX1 TREMOLO depth|FX1 TREMOLO level|FX1 ROTARY 2 rotor/horn balance|FX1 ROTARY 2 speed select|FX1 ROTARY 2 rate slow|FX1 ROTARY 2 rate fast|FX1 ROTARY 2 transition|FX1 ROTARY 2 level|FX1 UNI-V rate|FX1 UNI-V depth|FX1 UNI-V level|FX1 VIBRATO rate|FX1 VIBRATO depth|FX1 VIBRATO trigger|FX1 VIBRATO rise time|FX1 VIBRATO level|FX1 CHORUS mode|FX1 CHORUS rate|FX1 CHORUS depth|FX1 CHORUS low cut|FX1 CHORUS high cut|FX1 CHORUS effect level|FX1 SUB DELAY type|FX1 SUB DELAY delay time|FX1 SUB DELAY feedback|FX1 SUB DELAY high cut|FX1 SUB DELAY effect level|FX1 SUB DELAY direct level|FX1 SUB DELAY tap time|OD/DS type|OD/DS drive|OD/DS bottom|OD/DS tone|OD/DS effect level|OD/DS direct level|PREAMP type|PREAMP gain|PREAMP bass|PREAMP middle|PREAMP treble|PREAMP presence|PREAMP level|PREAMP bright|PREAMP speaker type|NS threshold|NS release|FX2 ADV. COMP type|FX2 ADV. COMP sustain|FX2 ADV. COMP attack|FX2 ADV. COMP tone|FX2 ADV. COMP level|FX2 LIMITER type|FX2 LIMITER attack|FX2 LIMITER threshold|FX2 LIMITER ratio|FX2 LIMITER release|FX2 LIMITER level|FX2 T.WAH mode|FX2 T.WAH polarity|FX2 T.WAH sens|FX2 T.WAH freq|FX2 T.WAH peak|FX2 T.WAH level|FX2 GRAPHIC EQ 100 Hz|FX2 GRAPHIC EQ 200 Hz|FX2 GRAPHIC EQ 400 Hz|FX2 GRAPHIC EQ 800 Hz|FX2 GRAPHIC EQ 1.6 kHz|FX2 GRAPHIC EQ 3.2 kHz|FX2 GRAPHIC EQ 6.4 kHz|FX2 GRAPHIC EQ level|FX2 PARAMETRIC EQ low gain|FX2 PARAMETRIC EQ low-mid freq|FX2 PARAMETRIC EQ low-mid Q|FX2 PARAMETRIC EQ low-mid gain|FX2 PARAMETRIC EQ high-mid freq|FX2 PARAMETRIC EQ high-mid Q|FX2 PARAMETRIC EQ high-mid gain|FX2 PARAMETRIC EQ high gain|FX2 PARAMETRIC EQ level|FX2 TONE MODIFY type|FX2 TONE MODIFY resonance|FX2 TONE MODIFY low|FX2 TONE MODIFY high|FX2 TONE MODIFY level|FX2 GUITAR SIM type|FX2 GUITAR SIM low|FX2 GUITAR SIM high|FX2 GUITAR SIM level|FX2 GUITAR SIM body|FX2 AC. GUITAR SIM high|FX2 AC. GUITAR SIM body|FX2 AC. GUITAR SIM low|FX2 AC. GUITAR SIM level|FX2 SLOW GEAR sens|FX2 SLOW GEAR rise time|FX2 SLOW GEAR level|FX2 OCTAVE -2 octaves|FX2 OCTAVE -1 octave|FX2 OCTAVE direct level|FX2 PITCH SHIFTER pitch|FX2 PITCH SHIFTER fine|FX2 PITCH SHIFTER pre delay|FX2 PITCH SHIFTER effect level|FX2 PITCH SHIFTER feedback|FX2 PITCH SHIFTER direct level|FX2 HARMONIST harmony|FX2 HARMONIST pre delay|FX2 HARMONIST effect level|FX2 HARMONIST feedback|FX2 HARMONIST direct level|FX2 OVERTONE detune|FX2 OVERTONE tone|FX2 OVERTONE upper level|FX2 OVERTONE lower level|FX2 OVERTONE direct level|FX2 FEEDBACKER depth|FX2 FEEDBACKER trigger|FX2 AC. PROCESSOR type|FX2 AC. PROCESSOR bass|FX2 AC. PROCESSOR middle|FX2 AC. PROCESSOR treble|FX2 AC. PROCESSOR presence|FX2 AC. PROCESSOR level|FX2 PHASER type|FX2 PHASER rate|FX2 PHASER depth|FX2 PHASER manual|FX2 PHASER resonance|FX2 PHASER level|FX2 FLANGER rate|FX2 FLANGER depth|FX2 FLANGER manual|FX2 FLANGER resonance|FX2 FLANGER low cut|FX2 FLANGER level|FX2 TREMOLO wave shape|FX2 TREMOLO rate|FX2 TREMOLO depth|FX2 TREMOLO level|FX2 ROTARY 2 rotor/horn balance|FX2 ROTARY 2 speed select|FX2 ROTARY 2 rate slow|FX2 ROTARY 2 rate fast|FX2 ROTARY 2 transition|FX2 ROTARY 2 level|FX2 UNI-V rate|FX2 UNI-V depth|FX2 UNI-V level|FX2 VIBRATO rate|FX2 VIBRATO depth|FX2 VIBRATO trigger|FX2 VIBRATO rise time|FX2 VIBRATO level|FX2 CHORUS mode|FX2 CHORUS rate|FX2 CHORUS depth|FX2 CHORUS low cut|FX2 CHORUS high cut|FX2 CHORUS effect level|FX2 SUB DELAY type|FX2 SUB DELAY delay time|FX2 SUB DELAY feedback|FX2 SUB DELAY high cut|FX2 SUB DELAY effect level|FX2 SUB DELAY direct level|FX2 SUB DELAY tap time|DELAY type|DELAY time|DELAY feedback|DELAY high cut|DELAY effect level|DELAY tap time|DELAY mod rate|DELAY mod depth|TERA ECHO time|TERA ECHO feedback|TERA ECHO tone|TERA ECHO effect level|TERA ECHO direct level|TERA ECHO hold|REVERB type|REVERB time|REVERB low cut|REVERB high cut|REVERB level|REVERB spring|REVERB delay time|REVERB delay feedback|REVERB delay high cut|REVERB delay effect level|REVERB delay direct level|FOOT VOLUME level|PEDAL FX type|WAH pedal position|WAH level|PEDAL BEND pitch|PEDAL BEND pedal position|PEDAL BEND level|EQ low gain|EQ mid freq|EQ mid Q|EQ mid gain|EQ high gain|PATCH LEVEL|BPM|KEY|USB mix level|FX1|OD/DS|PREAMP|FX2|DELAY|REVERB|PEDAL FX|OUTPUT LEVEL",
  "{435~445}Hz",
  "MUTE|BYPASS|THRU",
  "1/1|2/1|3/1|4/1|5/1|6/1|7/1|8/1|1/2|2/2|3/2|4/2|5/2|6/2|7/2|8/2|1/4|2/4|3/4|4/4|5/4|6/4|7/4|8/4|1/8|2/8|3/8|4/8|5/8|6/8|7/8|8/8",
  "PATCH|SYSTEM",
  "OFF|CC#1|CC#2|CC#3|CC#4|CC#5|CC#6|CC#7|CC#8|CC#9|CC#10|CC#11|CC#12|CC#13|CC#14|CC#15|CC#16|CC#17|CC#18|CC#19|CC#20|CC#21|CC#22|CC#23|CC#24|CC#25|CC#26|CC#27|CC#28|CC#29|CC#30|CC#31|CC#64|CC#65|CC#66|CC#67|CC#68|CC#69|CC#70|CC#71|CC#72|CC#73|CC#74|CC#75|CC#76|CC#77|CC#78|CC#79|CC#80|CC#81|CC#82|CC#83|CC#84|CC#85|CC#86|CC#87|CC#88|CC#89|CC#90|CC#91|CC#92|CC#93|CC#94|CC#95",
  "FIX|PROG",
];

// The patch: [key, section, group, when, parameters]
export const PATCH = [
  ["mst", "main", "Master", null, [
    [912,1,0,100,50,"Patch level",0], [913,1,0,40,20,"Low gain",1], [914,1,0,27,16,"Mid freq",2], [915,1,0,5,1,"Mid Q",3], [916,1,0,40,20,"Mid gain",1],
    [917,1,0,40,20,"High gain",1], [918,2,40,250,120,"BPM",null], [920,1,0,11,0,"Key",4], [911,1,0,18,16,"Category",5], [2166,1,0,18,16,"Category 2",5],
  ]],
  ["od", "drive", "OD/DS", null, [
    [48,1,0,1,0,"On",6], [49,1,0,21,12,"Type",7], [50,1,0,120,50,"Drive",null], [51,1,0,100,50,"Bottom",8], [52,1,0,100,50,"Tone",8], [53,1,0,1,0,"Solo switch",6],
    [54,1,0,100,50,"Solo level",null], [55,1,0,100,50,"Effect level",null], [56,1,0,100,0,"Direct level",null],
  ]],
  ["pre_a", "drive", "Preamp", null, [
    [80,1,0,1,1,"On",6], [81,1,0,26,0,"Type",9], [82,1,0,120,50,"Gain",null], [84,1,0,100,50,"Bass",null], [85,1,0,100,50,"Middle",null], [86,1,0,100,50,"Treble",null],
    [87,1,0,100,0,"Presence",null], [88,1,0,100,50,"Level",null], [89,1,0,1,0,"Bright",6], [91,1,0,1,0,"Solo switch",6], [92,1,0,100,50,"Solo level",null],
    [93,1,0,8,1,"Speaker type",10],
  ]],
  ["ns1", "drive", "Noise suppressor", null, [
    [868,1,0,100,30,"Threshold",11], [869,1,0,100,30,"Release",null], [870,1,0,2,0,"Detect",12],
  ]],
  ["fx1", "fx1", "FX1", null, [
    [192,1,0,1,0,"On",6], [193,1,0,22,0,"Type",13],
  ]],
  ["fx2", "fx2", "FX2", null, [
    [460,1,0,1,0,"On",6], [461,1,0,22,21,"Type",13],
  ]],
  ["dly", "space", "Delay", null, [
    [736,1,0,1,0,"On",6], [737,1,0,6,0,"Type",36],
  ]],
  ["dly", "space", "Delay", [[737,[0,1,2,3,4,5]]], [
    [738,2,1,2013,400,"Delay time",37], [740,1,0,100,20,"Feedback",null], [741,1,0,14,14,"High cut",32], [742,1,0,120,50,"Effect level",null],
    [744,1,0,100,50,"Tap time",35,{"w":[[737,[1]]]}], [755,1,0,100,40,"Mod rate",null,{"w":[[737,[5]]]}], [756,1,0,100,50,"Mod depth",null,{"w":[[737,[5]]]}],
  ]],
  ["te", "space", "Delay", [[737,[6]]], [
    [2154,1,0,100,50,"Spread time",null], [2155,1,0,100,50,"Feedback",null], [2156,1,0,100,50,"Tone",8], [2157,1,0,100,50,"Effect level",null],
    [2158,1,0,100,100,"Direct level",null], [2159,1,0,1,0,"Hold",6],
  ]],
  ["rev", "space", "Reverb", null, [
    [784,1,0,1,0,"On",6], [785,1,0,7,4,"Type",38],
  ]],
  ["rev", "space", "Reverb", [[785,[0,1,2,3,4,5,6]]], [
    [786,1,0,99,24,"Reverb time",39], [789,1,0,17,10,"Low cut",31], [790,1,0,14,8,"High cut",32], [792,1,0,100,35,"Effect level",null],
    [794,1,0,100,50,"Spring sens",null,{"w":[[785,[5]]]}],
  ]],
  ["rdl", "space", "Reverb", [[785,[7]]], [
    [2160,2,1,657,400,"Delay time",40], [2162,1,0,100,20,"Feedback",null], [2163,1,0,14,14,"High cut",32], [2164,1,0,120,50,"Effect level",null],
    [2165,1,0,100,100,"Direct level",null],
  ]],
  ["pfx", "pedal", "Pedal FX", null, [
    [800,1,0,1,0,"On",6], [806,1,0,6,0,"Type",41],
  ]],
  ["wah", "pedal", "Pedal FX", [[806,[0,1,2,3,4,5]]], [
    [807,1,0,100,100,"Pedal position",null], [808,1,0,100,0,"Pedal min",null], [809,1,0,100,100,"Pedal max",null], [810,1,0,100,100,"Effect level",null],
  ]],
  ["pb", "pedal", "Pedal FX", [[806,[6]]], [
    [802,1,0,48,36,"Pitch",21], [803,1,0,100,0,"Pedal position",null], [804,1,0,100,100,"Effect level",null],
  ]],
  ["fv", "pedal", "Foot volume", null, [
    [817,1,0,100,0,"Volume min",null], [818,1,0,100,100,"Volume max",null], [819,1,0,100,100,"Level",null],
  ]],
  ["dwn", "pedals", "DOWN pedal", null, [
    [2167,1,0,19,18,"Function",42], [2168,1,0,1,0,"Min",6], [2169,1,0,1,1,"Max",6], [2170,1,0,1,0,"Switch action",43],
  ]],
  ["up", "pedals", "UP pedal", null, [
    [2171,1,0,19,17,"Function",42], [2172,1,0,1,0,"Min",6], [2173,1,0,1,1,"Max",6], [2174,1,0,1,0,"Switch action",43],
  ]],
  ["ctl", "pedals", "CTL1 pedal", null, [
    [976,1,0,19,2,"Function",42], [979,1,0,1,1,"Switch action",43],
  ]],
  ["esw", "pedals", "EXP1 pedal switch", null, [
    [992,1,0,14,9,"Function",44], [993,1,0,1,0,"Min",6], [994,1,0,1,1,"Max",6], [995,1,0,1,1,"Switch action",43],
  ]],
  ["ct2", "pedals", "CTL2 pedal", null, [
    [1008,1,0,18,0,"Function",45], [1009,1,0,1,0,"Min",6], [1010,1,0,1,1,"Max",6], [1011,1,0,1,1,"Switch action",43],
  ]],
  ["ct3", "pedals", "CTL3 pedal", null, [
    [1024,1,0,18,0,"Function",45], [1025,1,0,1,0,"Min",6], [1026,1,0,1,1,"Max",6], [1027,1,0,1,1,"Switch action",43],
  ]],
  ["exp", "pedals", "EXP1 pedal", null, [
    [1040,1,0,3,3,"Function",46], [1041,1,0,100,0,"Patch level min",0], [1042,1,0,100,50,"Patch level max",0],
  ]],
  ["ex2", "pedals", "EXP2 pedal", null, [
    [1056,1,0,1,0,"Function",47], [1057,1,0,100,0,"Patch level min",0], [1058,1,0,100,50,"Patch level max",0],
  ]],
];

// The effects with a type: [key, label, section, offset of On, offset of Type, kinds]
export const SLOTS = [["fx1", "FX1", "fx1",192,193,"fx"],["fx2", "FX2", "fx2",460,461,"fx"]];

// The types in their order: [name, offset in each slot (null: not there), parameters]
export const KINDS = {
  fx: [
    ["ADV. COMP", [227,495], [
      [0,1,0,7,0,"Type",14], [1,1,0,100,50,"Sustain",null], [2,1,0,100,50,"Attack",null], [3,1,0,100,50,"Tone",8], [4,1,0,100,50,"Level",null],
    ]],
    ["LIMITER", [233,501], [
      [0,1,0,2,0,"Type",15], [1,1,0,100,0,"Attack",null], [2,1,0,100,60,"Threshold",null], [3,1,0,17,11,"Ratio",16], [4,1,0,100,20,"Release",null],
      [5,1,0,100,25,"Level",null],
    ]],
    ["T.WAH", [204,472], [
      [0,1,0,1,1,"Mode",17], [1,1,0,1,1,"Polarity",18], [2,1,0,100,50,"Sens",null], [3,1,0,100,30,"Freq",null], [4,1,0,100,50,"Peak",null], [6,1,0,100,50,"Level",null],
    ]],
    ["GRAPHIC EQ", [240,508], [
      [0,1,0,40,20,"100 Hz",1], [1,1,0,40,20,"200 Hz",1], [2,1,0,40,20,"400 Hz",1], [3,1,0,40,20,"800 Hz",1], [4,1,0,40,20,"1.6 kHz",1], [5,1,0,40,20,"3.2 kHz",1],
      [6,1,0,40,20,"6.4 kHz",1], [10,1,0,40,20,"Level",1],
    ]],
    ["PARAMETRIC EQ", [253,521], [
      [0,1,0,40,20,"Low gain",1], [1,1,0,27,14,"Low-mid freq",2], [2,1,0,5,1,"Low-mid Q",3], [3,1,0,40,20,"Low-mid gain",1], [4,1,0,27,23,"High-mid freq",2],
      [5,1,0,5,1,"High-mid Q",3], [6,1,0,40,20,"High-mid gain",1], [7,1,0,40,20,"High gain",1], [9,1,0,40,20,"Level",1],
    ]],
    ["TONE MODIFY", [264,532], [
      [0,1,0,7,0,"Type",19], [1,1,0,100,50,"Resonance",null], [2,1,0,100,50,"Low",8], [3,1,0,100,50,"High",8], [4,1,0,100,50,"Level",null],
    ]],
    ["GUITAR SIM", [270,538], [
      [0,1,0,7,0,"Type",20], [1,1,0,100,50,"Low",8], [2,1,0,100,50,"High",8], [3,1,0,100,50,"Level",null], [4,1,0,100,50,"Body",null],
    ]],
    ["AC. GUITAR SIM", [2064,2079], [
      [0,1,0,100,50,"High",8], [1,1,0,100,50,"Body",null], [2,1,0,100,50,"Low",8], [4,1,0,100,50,"Level",null],
    ]],
    ["SLOW GEAR", [276,544], [
      [0,1,0,100,40,"Sens",null], [1,1,0,100,50,"Rise time",null], [2,1,0,100,50,"Level",null],
    ]],
    ["OCTAVE", [305,573], [
      [0,1,0,100,50,"-1 octave",null], [1,1,0,100,50,"-2 octaves",null], [2,1,0,100,50,"Direct level",null],
    ]],
    ["PITCH SHIFTER", [311,579], [
      [0,1,0,48,24,"Pitch",21], [1,1,0,100,60,"Fine",8], [2,2,0,307,0,"Pre delay",22], [4,1,0,100,100,"Effect level",null], [11,1,0,100,0,"Feedback",null],
      [12,1,0,100,100,"Direct level",null],
    ]],
    ["HARMONIST", [326,594], [
      [0,1,0,28,12,"Harmony",23], [1,2,0,307,0,"Pre delay",22], [3,1,0,100,100,"Effect level",null], [8,1,0,100,0,"Feedback",null], [9,1,0,100,100,"Direct level",null],
    ]],
    ["OVERTONE", [2111,2103], [
      [0,1,0,100,50,"Detune",null], [1,1,0,100,50,"Tone",8], [2,1,0,100,100,"Upper level",null], [3,1,0,100,100,"Lower level",null], [4,1,0,100,100,"Direct level",null],
    ]],
    ["FEEDBACKER", [2118,2136], [
      [0,1,0,100,50,"Depth",null], [7,1,0,1,1,"Trigger",6],
    ]],
    ["AC. PROCESSOR", [365,633], [
      [0,1,0,3,1,"Type",24], [1,1,0,100,50,"Bass",8], [2,1,0,100,50,"Middle",8], [4,1,0,100,50,"Treble",8], [5,1,0,100,50,"Presence",8], [6,1,0,100,50,"Level",null],
    ]],
    ["PHASER", [373,641], [
      [0,1,0,3,0,"Type",25], [1,1,0,113,40,"Rate",26], [2,1,0,100,50,"Depth",null], [3,1,0,100,55,"Manual",null], [4,1,0,100,0,"Resonance",null],
      [6,1,0,100,100,"Level",null],
    ]],
    ["FLANGER", [382,650], [
      [0,1,0,113,25,"Rate",26], [1,1,0,100,50,"Depth",null], [2,1,0,100,75,"Manual",null], [3,1,0,100,80,"Resonance",null], [5,1,0,10,0,"Low cut",27],
      [6,1,0,100,100,"Level",null],
    ]],
    ["TREMOLO", [391,659], [
      [0,1,0,100,100,"Wave shape",null], [1,1,0,113,85,"Rate",26], [2,1,0,100,50,"Depth",null], [3,1,0,100,50,"Level",null],
    ]],
    ["ROTARY 2", [2070,2085], [
      [0,1,0,100,50,"Rotor/horn balance",28], [1,1,0,1,1,"Speed select",29], [2,1,0,113,50,"Rate slow",26], [3,1,0,113,50,"Rate fast",26],
      [4,1,0,100,50,"Transition",null], [7,1,0,100,50,"Level",null],
    ]],
    ["UNI-V", [404,672], [
      [0,1,0,113,70,"Rate",26], [1,1,0,100,50,"Depth",null], [2,1,0,100,100,"Level",null],
    ]],
    ["VIBRATO", [421,689], [
      [0,1,0,113,80,"Rate",26], [1,1,0,100,45,"Depth",null], [2,1,0,1,1,"Trigger",6], [3,1,0,100,80,"Rise time",null], [4,1,0,100,50,"Level",null],
    ]],
    ["CHORUS", [2126,2144], [
      [0,1,0,2,1,"Mode",30], [1,1,0,113,40,"Rate",26], [2,1,0,100,50,"Depth",null], [4,1,0,17,0,"Low cut",31], [5,1,0,14,14,"High cut",32],
      [6,1,0,100,100,"Effect level",null],
    ]],
    ["SUB DELAY", [451,719], [
      [0,1,0,1,0,"Type",33], [1,2,1,1007,400,"Delay time",34], [3,1,0,100,20,"Feedback",null], [4,1,0,14,14,"High cut",32], [5,1,0,120,50,"Effect level",null],
      [6,1,0,100,100,"Direct level",null], [7,1,0,100,50,"Tap time",35,{"w":[[0,[1]]]}],
    ]],
  ],
};

// The elements of the chain by number; the default order
export const CHAIN = ["COMP", "SEND/RETURN", "PREAMP", "PREAMP B", "EQ", "FX1", "FX2", "DELAY", "CHORUS", "REVERB", "ACCEL", "PEDAL FX", "FOOT VOLUME", "NS", "NS2", "OD/DS", "USB", "DIVIDER", "CHANNEL B", "MIXER"];
export const CHAIN_ORDER = [0,1,4,8,10,14,17,5,11,15,2,13,12,6,7,9,18,3,19,16];

// One control assignment; what differs in the others: null = one value, not shown
export const ASSIGN = [
  [0,1,0,1,0,"On",6], [1,2,0,316,123,"Target",null], [3,2,0,16383,0,"Target min",null], [5,2,0,16383,1,"Target max",null], [7,1,0,6,3,"Source",49],
  [8,1,0,1,1,"Switch action",43], [9,1,0,126,0,"Active from",null], [10,1,1,127,127,"Active to",null], [11,1,0,8,7,"Internal pedal trigger",50],
  [12,1,0,100,30,"Internal pedal time",null], [13,1,0,2,0,"Internal pedal curve",51], [14,1,0,113,20,"Wave pedal rate",26], [15,1,0,2,1,"Wave pedal form",52],
];
export const ASSIGN_OWN = {"0":{"Source":[0,6,1],"Active from":null,"Active to":null,"Internal pedal trigger":[0,8,5]},"1":{"Source":[0,6,1],"Active from":null,"Active to":null,"Internal pedal trigger":[0,8,5]},"2":{"Source":[0,6,1],"Active from":null,"Active to":null,"Internal pedal trigger":[0,8,5]},"3":{"Source":[0,6,1],"Active from":null,"Active to":null,"Internal pedal trigger":[0,8,5]},"4":{"Source":[0,6,1],"Active from":null,"Active to":null,"Internal pedal trigger":[0,8,5]},"5":{"Source":[0,6,1],"Active from":null,"Active to":null,"Internal pedal trigger":[0,8,5]}};

// Target numbers that the unit replaces by another one
export const REFUSED = [];

// What a control can change, by number: [category, targets]; a target = the offset of a patch parameter, { o: offset, l: label } or [label, values]
export const TARGETS = [
  ["FX1", [192,["Type",13]]],
  ["FX1: ADV. COMP", [227,228,229,230,231]],
  ["FX1: LIMITER", [233,234,235,236,237,238]],
  ["FX1: T.WAH", [204,205,206,207,208,210]],
  ["FX1: GRAPHIC EQ", [240,241,242,243,244,245,246,250]],
  ["FX1: PARAMETRIC EQ", [253,254,255,256,257,258,259,260,262]],
  ["FX1: TONE MODIFY", [264,265,266,267,268]],
  ["FX1: GUITAR SIM", [270,271,272,274,273]],
  ["FX1: AC. GUITAR SIM", [2065,2066,2064,2068]],
  ["FX1: SLOW GEAR", [276,277,278]],
  ["FX1: OCTAVE", [306,305,307]],
  ["FX1: PITCH SHIFTER", [311,312,313,315,322,323]],
  ["FX1: HARMONIST", [326,327,329,334,335]],
  ["FX1: OVERTONE", [2114,2113,2115,2111,2112]],
  ["FX1: FEEDBACKER", [2118,2125]],
  ["FX1: AC. PROCESSOR", [365,366,367,369,370,371]],
  ["FX1: PHASER", [373,374,375,376,377,379]],
  ["FX1: FLANGER", [382,383,384,385,387,388]],
  ["FX1: TREMOLO", [391,392,393,394]],
  ["FX1: ROTARY 2", [2071,2072,2073,2074,2070,2077]],
  ["FX1: UNI-V", [404,405,406]],
  ["FX1: VIBRATO", [421,422,423,424,425]],
  ["FX1: CHORUS", [2127,2128,2132,2126,2130,2131]],
  ["FX1: SUB DELAY", [451,452,454,455,456,457,458]],
  ["OD/DS", [48,49,50,51,52,55,56]],
  ["PREAMP", [80,81,82,88,84,85,86,87,89,93]],
  ["FX2", [460,["Type",13]]],
  ["FX2: ADV. COMP", [495,496,497,498,499]],
  ["FX2: LIMITER", [501,502,503,504,505,506]],
  ["FX2: T.WAH", [472,473,474,475,476,478]],
  ["FX2: GRAPHIC EQ", [508,509,510,511,512,513,514,518]],
  ["FX2: PARAMETRIC EQ", [521,522,523,524,525,526,527,528,530]],
  ["FX2: TONE MODIFY", [532,533,534,535,536]],
  ["FX2: GUITAR SIM", [538,539,540,542,541]],
  ["FX2: AC. GUITAR SIM", [2080,2081,2079,2083]],
  ["FX2: SLOW GEAR", [544,545,546]],
  ["FX2: OCTAVE", [574,573,575]],
  ["FX2: PITCH SHIFTER", [579,580,581,583,590,591]],
  ["FX2: HARMONIST", [594,595,597,602,603]],
  ["FX2: OVERTONE", [2106,2105,2107,2103,2104]],
  ["FX2: FEEDBACKER", [2136,2143]],
  ["FX2: AC. PROCESSOR", [633,634,635,637,638,639]],
  ["FX2: PHASER", [641,642,643,644,645,647]],
  ["FX2: FLANGER", [650,651,652,653,655,656]],
  ["FX2: TREMOLO", [659,660,661,662]],
  ["FX2: ROTARY 2", [2086,2087,2088,2089,2085,2092]],
  ["FX2: UNI-V", [672,673,674]],
  ["FX2: VIBRATO", [689,690,691,692,693]],
  ["FX2: CHORUS", [2145,2146,2150,2144,2148,2149]],
  ["FX2: SUB DELAY", [719,720,722,723,724,725,726]],
  ["DELAY", [736,737,738,740,741,742,744,755,756,{"o":2154,"l":"TERA ECHO spread time"},{"o":2155,"l":"TERA ECHO feedback"},{"o":2156,"l":"TERA ECHO tone"},{"o":2157,"l":"TERA ECHO effect level"},{"o":2158,"l":"TERA ECHO direct level"},{"o":2159,"l":"TERA ECHO hold"}]],
  ["REVERB", [784,785,786,789,790,792,794,{"o":2160,"l":"DELAY delay time"},{"o":2162,"l":"DELAY feedback"},{"o":2163,"l":"DELAY high cut"},{"o":2164,"l":"DELAY effect level"},{"o":2165,"l":"DELAY direct level"}]],
  ["FOOT VOLUME", [819]],
  ["PEDAL FX", [800,806,{"o":810,"l":"WAH effect level"},{"o":808,"l":"WAH pedal min"},{"o":809,"l":"WAH pedal max"},{"o":807,"l":"WAH pedal position"},{"o":804,"l":"PEDAL BEND effect level"},{"o":802,"l":"PEDAL BEND pitch"},{"o":803,"l":"PEDAL BEND pedal position"}]],
  ["MASTER", [912,913,914,915,916,917]],
  ["BPM/KEY", [918,920]],
  ["TUNER", [["On",6]]],
  ["PHRASE LOOP", [["On",6],["Rec/play",6],["Stop/play",6],["Clear",6]]],
  ["PATCH LEVEL", [["+10",6],["+20",6],["-10",6],["-20",6]]],
];

// System settings
export const SYSTEM = [
  ["io", "out", "Output", null, [
    [112,1,0,7,0,"Output select",53], [121,1,0,1,0,"Main output level",54], [439,1,0,100,50,"Output level",0],
  ]],
  ["solo", "out", "Solo", null, [
    [440,1,0,100,50,"OD/DS solo level",null], [441,1,0,100,50,"Preamp solo level",null],
  ]],
  ["usb", "out", "USB audio", null, [
    [82,1,0,100,50,"Effect out level",55], [83,1,0,100,25,"Mix level",55], [84,1,0,1,1,"Direct monitor",6], [85,1,0,1,1,"Direct monitor command",56],
    [86,1,0,1,0,"Loop back",6], [87,1,0,100,50,"Dry output level",55],
  ]],
  ["lcd", "play", "Display", null, [
    [0,1,0,15,8,"Contrast",57],
  ]],
  ["play", "play", "Play", null, [
    [16,1,0,1,0,"Bank change",58], [17,1,0,1,1,"EXP1 hold",6], [18,1,0,1,0,"Knob lock",6], [19,1,0,5,0,"Current number pedal",59], [24,1,0,1,1,"Pedal light",6],
    [432,1,0,1,1,"Mode",60], [433,1,0,1,1,"EXP2 hold",6], [434,1,0,1,1,"EXP1 LED",6],
  ]],
  ["pair", "play", "Two pedals together", null, [
    [435,1,0,4,1,"DOWN + UP",61], [436,1,0,4,2,"UP + CTL1",61],
  ]],
  ["range", "play", "Patch range", null, [
    [416,2,0,197,0,"Patch range from",62],
  ]],
  ["fav", "play", "Favorite patches", null, [
    [400,2,0,257,0,"Favorite 1",null], [402,2,0,257,1,"Favorite 2",null], [404,2,0,257,2,"Favorite 3",null], [406,2,0,257,3,"Favorite 4",null],
  ]],
  ["knob", "play", "Knobs", null, [
    [336,2,0,309,1,"Knob 1",63], [338,2,0,309,298,"Knob 2",63], [340,2,0,309,309,"Knob 3",63],
  ]],
  ["tun", "play", "Tuner", null, [
    [32,1,0,10,5,"Pitch",64], [33,1,0,2,0,"Output",65],
  ]],
  ["met", "play", "Metronome", null, [
    [49,2,40,250,120,"Tempo",null], [51,1,0,31,19,"Beat",66], [52,1,0,100,50,"Level",null],
  ]],
  ["loop", "play", "Phrase loop", null, [
    [132,1,0,120,100,"Play level",null],
  ]],
  ["pref", "pedals", "Settings come from", null, [
    [437,1,0,1,0,"DOWN",67], [438,1,0,1,0,"UP",67], [66,1,0,1,0,"CTL1",67], [67,1,0,1,0,"EXP1",67], [68,1,0,1,0,"EXP1 switch",67], [69,1,0,1,0,"CTL2",67],
    [70,1,0,1,0,"CTL3",67], [71,1,0,1,0,"EXP2",67],
  ]],
  ["dwn", "pedals", "DOWN pedal", null, [
    [442,1,0,19,18,"Function",42], [443,1,0,1,0,"Min",6], [444,1,0,1,1,"Max",6], [445,1,0,1,0,"Switch action",43],
  ]],
  ["up", "pedals", "UP pedal", null, [
    [446,1,0,19,17,"Function",42], [447,1,0,1,0,"Min",6], [448,1,0,1,1,"Max",6], [449,1,0,1,0,"Switch action",43],
  ]],
  ["ctl", "pedals", "CTL1 pedal", null, [
    [352,1,0,19,2,"Function",42], [353,1,0,1,0,"Min",6], [354,1,0,1,1,"Max",6], [355,1,0,1,1,"Switch action",43],
  ]],
  ["esw", "pedals", "EXP1 pedal switch", null, [
    [356,1,0,14,9,"Function",44], [357,1,0,1,0,"Min",6], [358,1,0,1,1,"Max",6], [359,1,0,1,1,"Switch action",43],
  ]],
  ["ct2", "pedals", "CTL2 pedal", null, [
    [360,1,0,18,0,"Function",45], [361,1,0,1,0,"Min",6], [362,1,0,1,1,"Max",6], [363,1,0,1,1,"Switch action",43],
  ]],
  ["ct3", "pedals", "CTL3 pedal", null, [
    [364,1,0,18,0,"Function",45], [365,1,0,1,0,"Min",6], [366,1,0,1,1,"Max",6], [367,1,0,1,1,"Switch action",43],
  ]],
  ["exp", "pedals", "EXP1 pedal", null, [
    [368,1,0,3,3,"Function",46], [369,1,0,100,0,"Patch level min",0], [370,1,0,100,50,"Patch level max",0],
  ]],
  ["ex2", "pedals", "EXP2 pedal", null, [
    [371,1,0,1,0,"Function",47], [372,1,0,100,0,"Patch level min",0], [373,1,0,100,50,"Patch level max",0],
  ]],
];

// MIDI settings
export const MIDI = [
  ["send", "midi", "Sent for pedals", null, [
    [7,1,0,63,49,"CTL1 pedal",68], [8,1,0,63,7,"EXP1 pedal",68], [9,1,0,63,50,"EXP1 pedal switch",68], [10,1,0,63,0,"CTL2 pedal",68], [11,1,0,63,0,"CTL3 pedal",68],
    [12,1,0,63,0,"EXP2 pedal",68],
  ]],
  ["midi", "midi", "MIDI", null, [
    [13,1,0,1,0,"Program changes choose",69,{"h":"FIX: patches in their order. PROG: the program map"}],
  ]],
];

// Settings the unit stores but shows nowhere: [offset, count, min, max, default, bytes]
export const SPARE = [
  [16,1,0,7,0], [32,1,0,1,0], [33,1,0,7,0], [34,4,0,100,50], [57,1,0,0,0], [58,5,50,50,50], [83,1,10,10,10], [90,1,1,1,1], [94,2,1,1,1], [96,1,5,5,5], [97,1,100,100,100],
  [98,2,0,0,0], [100,2,50,50,50], [102,2,5,5,5], [104,3,50,50,50], [107,1,7,7,7], [108,2,10,10,10], [110,1,2,2,2], [111,1,0,0,0], [128,1,0,1,1], [129,1,0,26,0],
  [130,1,0,120,50], [131,1,0,20,10], [132,3,0,100,50], [135,1,0,100,0], [136,1,0,100,50], [137,1,0,1,0], [138,1,0,2,1], [139,1,0,1,0], [140,1,0,100,50], [141,1,0,8,1],
  [142,1,0,4,1], [143,1,0,1,1], [144,1,0,10,5], [145,1,0,100,100], [146,1,0,100,0], [147,1,0,6,0], [148,2,0,100,50], [150,2,0,10,5], [152,3,0,100,50], [155,1,0,10,7],
  [156,2,0,20,10], [158,1,0,3,2], [159,1,0,1,0], [176,1,0,1,0], [177,1,0,0,0], [178,1,20,20,20], [179,1,14,14,14], [180,1,1,1,1], [181,1,20,20,20], [182,1,23,23,23],
  [183,1,1,1,1], [184,2,20,20,20], [186,1,14,14,14], [187,1,20,20,20], [194,1,0,19,12], [195,1,0,120,50], [196,2,0,100,50], [198,1,0,1,0], [199,2,0,100,50],
  [201,1,0,100,0], [209,1,0,0,0], [212,1,0,1,1], [213,1,0,100,30], [214,1,0,100,50], [215,1,0,113,50], [216,1,0,100,50], [217,1,0,100,0], [218,1,0,100,50], [220,1,0,5,0],
  [221,1,0,100,100], [222,1,0,100,0], [223,2,0,100,100], [225,1,0,100,0], [247,3,20,20,20], [252,1,0,0,0], [261,1,14,14,14], [280,2,0,100,50], [282,1,0,100,70],
  [283,1,0,100,0], [284,1,0,100,50], [285,1,0,100,100], [286,1,0,100,0], [288,1,0,1,0], [289,1,0,100,40], [290,1,0,100,30], [291,1,0,100,40], [292,2,0,100,50],
  [294,1,0,100,25], [295,1,0,100,0], [297,3,0,100,50], [300,1,0,100,32], [301,1,0,100,40], [302,1,0,100,100], [303,1,0,100,0], [309,1,0,0,0], [310,1,1,1,1], [316,1,1,1,1],
  [317,1,24,24,24], [318,1,40,40,40], [319,1,0,0,0,2], [321,1,0,0,0], [325,1,0,0,0], [330,1,21,21,21], [331,1,0,0,0,2], [333,1,0,0,0], [336,24,24,24,24], [361,1,0,1,0],
  [362,1,0,100,50], [363,1,0,120,50], [368,1,16,16,16], [378,1,0,0,0], [380,1,0,0,0], [386,1,0,0,0], [389,1,0,0,0], [396,1,0,1,1], [397,1,0,113,30], [398,1,0,113,85],
  [399,4,0,100,50], [408,1,0,1,0], [409,1,0,100,50], [410,1,0,100,0], [411,1,0,113,40], [412,1,0,100,100], [413,1,0,100,50], [415,1,0,19,0], [416,1,0,113,50],
  [417,2,0,100,50], [419,1,0,100,0], [427,1,0,1,0], [428,1,0,100,50], [429,2,0,100,100], [432,1,0,1,1], [433,1,0,4,0], [434,1,0,4,2], [435,1,0,100,50], [436,1,0,113,50],
  [437,1,0,100,100], [438,1,0,100,50], [439,1,0,100,100], [441,1,0,16,9], [442,1,0,113,30], [443,1,0,100,40], [444,1,0,80,16], [445,1,0,100,50], [446,1,0,113,40],
  [447,1,0,100,50], [448,1,0,80,8], [449,2,0,100,100], [462,1,0,20,12], [463,1,0,120,50], [464,2,0,100,50], [466,1,0,1,0], [467,2,0,100,50], [469,1,0,100,0],
  [477,1,0,0,0], [480,1,0,1,1], [481,1,0,100,30], [482,1,0,100,50], [483,1,0,113,50], [484,1,0,100,50], [485,1,0,100,0], [486,1,0,100,50], [488,1,0,5,0],
  [489,1,0,100,100], [490,1,0,100,0], [491,2,0,100,100], [493,1,0,100,0], [515,3,20,20,20], [520,1,0,0,0], [529,1,14,14,14], [548,2,0,100,50], [550,1,0,100,70],
  [551,1,0,100,0], [552,1,0,100,50], [553,1,0,100,100], [554,1,0,100,0], [556,1,0,1,0], [557,1,0,100,40], [558,1,0,100,30], [559,1,0,100,40], [560,2,0,100,50],
  [562,1,0,100,25], [563,1,0,100,0], [565,3,0,100,50], [568,1,0,100,32], [569,1,0,100,40], [570,1,0,100,100], [571,1,0,100,0], [577,1,0,0,0], [578,1,1,1,1], [584,1,1,1,1],
  [585,1,24,24,24], [586,1,40,40,40], [587,1,0,0,0,2], [589,1,0,0,0], [593,1,0,0,0], [598,1,21,21,21], [599,1,0,0,0,2], [601,1,0,0,0], [604,24,24,24,24], [629,1,0,1,0],
  [630,1,0,100,50], [631,1,0,120,50], [636,1,16,16,16], [646,1,0,0,0], [648,1,0,0,0], [654,1,0,0,0], [657,1,0,0,0], [664,1,0,1,1], [665,1,0,113,30], [666,1,0,113,85],
  [667,4,0,100,50], [676,1,0,1,0], [677,1,0,100,50], [678,1,0,100,0], [679,1,0,113,40], [680,1,0,100,100], [681,1,0,100,50], [683,1,0,19,0], [684,1,0,113,50],
  [685,2,0,100,50], [687,1,0,100,0], [695,1,0,1,0], [696,1,0,100,50], [697,2,0,100,100], [700,1,0,1,1], [701,1,0,4,0], [702,1,0,4,2], [703,1,0,100,50], [704,1,0,113,50],
  [705,1,0,100,100], [706,1,0,100,50], [707,1,0,100,100], [709,1,0,16,9], [710,1,0,113,30], [711,1,0,100,40], [712,1,0,80,16], [713,1,0,100,50], [714,1,0,113,40],
  [715,1,0,100,50], [716,1,0,80,8], [717,2,0,100,100], [743,1,100,100,100], [745,1,1,1013,100,2], [747,1,0,100,20], [748,1,0,14,14], [749,1,0,120,50],
  [750,1,1,1013,400,2], [752,1,0,100,20], [753,1,0,14,14], [754,1,0,120,50], [768,1,0,1,0], [769,1,0,2,1], [770,1,0,113,40], [771,1,0,100,50], [772,1,0,80,8],
  [773,1,0,17,0], [774,1,0,14,14], [775,2,0,100,100], [787,1,0,0,0,2], [791,1,8,8,8], [793,1,100,100,100], [801,1,24,24,24], [805,1,0,0,0], [811,1,0,0,0], [816,1,2,2,2],
  [832,3,0,0,0], [835,1,50,50,50], [836,1,0,0,0], [837,1,9,9,9], [838,1,0,0,0], [839,1,50,50,50], [840,1,0,0,0], [841,1,9,9,9], [848,1,0,0,0], [849,1,50,50,50],
  [850,1,0,0,0], [853,2,0,0,0], [855,2,50,50,50], [864,1,0,0,0], [867,1,1,1,1], [872,1,1,1,1], [873,2,0,100,30], [875,1,0,2,0], [880,1,0,5,2], [881,1,0,6,4],
  [882,1,0,100,50], [883,1,0,100,5], [884,3,0,100,50], [887,1,0,100,5], [888,1,0,100,70], [889,1,0,100,50], [890,1,0,100,5], [891,1,0,100,100], [892,2,0,100,50],
  [894,1,0,100,100], [895,1,0,100,50], [896,1,0,100,5], [897,1,0,100,100], [898,1,0,100,50], [899,1,0,100,5], [900,1,0,1,0], [901,1,0,100,50], [902,1,0,100,70],
  [903,1,0,100,85], [904,1,0,100,50], [905,1,0,100,30], [906,1,0,100,85], [907,1,0,100,8], [921,1,19,19,19], [922,1,0,0,0], [960,1,0,34,3], [961,1,0,34,6],
  [962,1,0,34,25], [963,1,0,34,4], [964,1,0,34,7], [965,1,0,34,27], [966,1,0,22,0], [967,1,0,22,22], [977,1,0,0,0], [978,1,1,1,1], [1081,1,0,0,0], [1082,1,127,127,127],
  [1113,1,0,0,0], [1114,1,127,127,127], [1145,1,0,0,0], [1146,1,127,127,127], [1177,1,0,0,0], [1178,1,127,127,127], [1209,1,0,0,0], [1210,1,127,127,127], [1241,1,0,0,0],
  [1242,1,127,127,127], [1328,1,0,100,50], [1329,2,0,1,0], [1344,648,32,125,32], [2067,1,50,50,50], [2075,2,50,50,50], [2078,1,0,0,0], [2082,1,50,50,50],
  [2090,2,50,50,50], [2093,1,0,0,0], [2095,1,0,2,1], [2096,4,0,100,50], [2100,1,0,100,100], [2101,1,0,1,0], [2109,2,0,0,0], [2117,1,0,0,0], [2119,1,70,70,70],
  [2120,1,85,85,85], [2121,1,50,50,50], [2122,1,30,30,30], [2123,1,85,85,85], [2124,1,8,8,8], [2129,1,8,8,8], [2133,1,100,100,100], [2135,1,0,0,0], [2137,1,70,70,70],
  [2138,1,85,85,85], [2139,1,50,50,50], [2140,1,30,30,30], [2141,1,85,85,85], [2142,1,8,8,8], [2147,1,8,8,8], [2151,1,100,100,100], [2153,1,1,1,1], [2175,24,32,125,32],
  [2199,3,0,1,0],
];
export const SYSTEM_SPARE = [
  [1,1,0,15,8], [20,1,0,48,0,2], [22,1,0,48,48,2], [48,1,0,0,0], [64,1,1,1,1], [65,1,0,0,0], [80,1,0,0,0], [81,1,20,20,20], [96,1,0,0,0], [113,3,20,20,20],
  [116,1,16,16,16], [117,1,1,1,1], [118,2,20,20,20], [120,1,50,50,50], [122,1,1,1,1], [123,3,0,0,0], [128,1,0,0,0], [129,1,1,1,1], [130,2,0,0,0], [144,1,0,1,1],
  [145,1,0,26,0], [146,1,0,120,50], [147,1,0,20,10], [148,3,0,100,50], [151,1,0,100,0], [152,1,0,100,50], [153,1,0,1,0], [154,1,0,2,1], [155,1,0,1,0], [156,1,0,100,50],
  [157,1,0,8,1], [158,1,0,4,1], [159,1,0,1,1], [160,1,0,10,5], [161,1,0,100,100], [162,1,0,100,0], [163,1,0,6,0], [164,2,0,100,50], [166,2,0,10,5], [168,3,0,100,50],
  [171,1,0,10,7], [172,2,0,20,10], [174,1,0,3,2], [175,1,0,1,0], [176,1,0,1,1], [177,1,0,26,0], [178,1,0,120,50], [179,1,0,20,10], [180,3,0,100,50], [183,1,0,100,0],
  [184,1,0,100,50], [185,1,0,1,0], [186,1,0,2,1], [187,1,0,1,0], [188,1,0,100,50], [189,1,0,8,1], [190,1,0,4,1], [191,1,0,1,1], [192,1,0,10,5], [193,1,0,100,100],
  [194,1,0,100,0], [195,1,0,6,0], [196,2,0,100,50], [198,2,0,10,5], [200,3,0,100,50], [203,1,0,10,7], [204,2,0,20,10], [206,1,0,3,2], [207,1,0,1,0], [208,1,0,1,1],
  [209,1,0,26,0], [210,1,0,120,50], [211,1,0,20,10], [212,3,0,100,50], [215,1,0,100,0], [216,1,0,100,50], [217,1,0,1,0], [218,1,0,2,1], [219,1,0,1,0], [220,1,0,100,50],
  [221,1,0,8,1], [222,1,0,4,1], [223,1,0,1,1], [224,1,0,10,5], [225,1,0,100,100], [226,1,0,100,0], [227,1,0,6,0], [228,2,0,100,50], [230,2,0,10,5], [232,3,0,100,50],
  [235,1,0,10,7], [236,2,0,20,10], [238,1,0,3,2], [239,1,0,1,0], [240,1,0,1,1], [241,1,0,26,0], [242,1,0,120,50], [243,1,0,20,10], [244,3,0,100,50], [247,1,0,100,0],
  [248,1,0,100,50], [249,1,0,1,0], [250,1,0,2,1], [251,1,0,1,0], [252,1,0,100,50], [253,1,0,8,1], [254,1,0,4,1], [255,1,0,1,1], [256,1,0,10,5], [257,1,0,100,100],
  [258,1,0,100,0], [259,1,0,6,0], [260,2,0,100,50], [262,2,0,10,5], [264,3,0,100,50], [267,1,0,10,7], [268,2,0,20,10], [270,1,0,3,2], [271,1,0,1,0], [272,1,0,1,1],
  [273,1,0,26,0], [274,1,0,120,50], [275,1,0,20,10], [276,3,0,100,50], [279,1,0,100,0], [280,1,0,100,50], [281,1,0,1,0], [282,1,0,2,1], [283,1,0,1,0], [284,1,0,100,50],
  [285,1,0,8,1], [286,1,0,4,1], [287,1,0,1,1], [288,1,0,10,5], [289,1,0,100,100], [290,1,0,100,0], [291,1,0,6,0], [292,2,0,100,50], [294,2,0,10,5], [296,3,0,100,50],
  [299,1,0,10,7], [300,2,0,20,10], [302,1,0,3,2], [303,1,0,1,0], [304,1,0,1,1], [305,1,0,26,0], [306,1,0,120,50], [307,1,0,20,10], [308,3,0,100,50], [311,1,0,100,0],
  [312,1,0,100,50], [313,1,0,1,0], [314,1,0,2,1], [315,1,0,1,0], [316,1,0,100,50], [317,1,0,8,1], [318,1,0,4,1], [319,1,0,1,1], [320,1,0,10,5], [321,1,0,100,100],
  [322,1,0,100,0], [323,1,0,6,0], [324,2,0,100,50], [326,2,0,10,5], [328,3,0,100,50], [331,1,0,10,7], [332,2,0,20,10], [334,1,0,3,2], [335,1,0,1,0], [342,5,0,0,0,2],
  [384,1,0,0,0], [385,1,1,1,1], [386,1,12,12,12], [387,1,1,1,1], [388,2,0,0,0], [418,1,197,197,197,2],
];
export const MIDI_SPARE = [
  [0,1,0,0,0], [1,1,1,1,1], [2,1,16,16,16], [3,3,0,0,0], [6,1,0,63,48],
];
