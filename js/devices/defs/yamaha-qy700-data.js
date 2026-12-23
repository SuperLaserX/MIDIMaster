// Yamaha QY700: names, value texts and effect tables. Generated from the v1.10 operating system: its tables, and its own
// screen routines run in the project's SH-1 interpreter (re/yamaha/qy700/emu/gendata.mjs). Do not edit by hand.

/** Value texts of the effect parameters, one list a line; TEXTS[i][value - the parameter's lowest value]. */
export const TEXTS = [
  "0.3s|0.4s|0.5s|0.6s|0.7s|0.8s|0.9s|1.0s|1.1s|1.2s|1.3s|1.4s|1.5s|1.6s|1.7s|1.8s|1.9s|2.0s|2.1s|2.2s|2.3s|2.4s|2.5s|2.6s|2.7s|2.8s|2.9s|3.0s|3.1s|3.2s|3.3s|3.4s|3.5s|3.6s|3.7s|3.8s|3.9s|4.0s|4.1s|4.2s|4.3s|4.4s|4.5s|4.6s|4.7s|4.8s|4.9s|5.0s|5.5s|6.0s|6.5s|7.0s|7.5s|8.0s|8.5s|9.0s|9.5s|10.0s|11.0s|12.0s|13.0s|14.0s|15.0s|16.0s|17.0s|18.0s|19.0s|20.0s|25.0s|30.0s",
  "00|01|02|03|04|05|06|07|08|09|10",
  "00|01|02|03|04|05|06|07|08|09|10|11|12|13|14|15|16|17|18|19|20|21|22|23|24|25|26|27|28|29|30|31|32|33|34|35|36|37|38|39|40|41|42|43|44|45|46|47|48|49|50|51|52|53|54|55|56|57|58|59|60|61|62|63",
  "Thru|22Hz|25Hz|28Hz|32Hz|36Hz|40Hz|45Hz|50Hz|56Hz|63Hz|70Hz|80Hz|90Hz|100Hz|110Hz|125Hz|140Hz|160Hz|180Hz|200Hz|225Hz|250Hz|280Hz|315Hz|355Hz|400Hz|450Hz|500Hz|560Hz|630Hz|700Hz|800Hz|900Hz|1.0kHz|1.1kHz|1.2kHz|1.4kHz|1.6kHz|1.8kHz|2.0kHz|2.2kHz|2.5kHz|2.8kHz|3.2kHz|3.6kHz|4.0kHz|4.5kHz|5.0kHz|5.6kHz|6.3kHz|7.0kHz|8.0kHz",
  "1.0kHz|1.1kHz|1.2kHz|1.4kHz|1.6kHz|1.8kHz|2.0kHz|2.2kHz|2.5kHz|2.8kHz|3.2kHz|3.6kHz|4.0kHz|4.5kHz|5.0kHz|5.6kHz|6.3kHz|7.0kHz|8.0kHz|9.0kHz|10kHz|11kHz|12kHz|14kHz|16kHz|18kHz|Thru",
  "0.00Hz|0.04Hz|0.08Hz|0.12Hz|0.16Hz|0.21Hz|0.25Hz|0.29Hz|0.33Hz|0.37Hz|0.42Hz|0.46Hz|0.50Hz|0.54Hz|0.58Hz|0.63Hz|0.67Hz|0.71Hz|0.75Hz|0.79Hz|0.84Hz|0.88Hz|0.92Hz|0.96Hz|1.00Hz|1.05Hz|1.09Hz|1.13Hz|1.17Hz|1.22Hz|1.26Hz|1.30Hz|1.34Hz|1.38Hz|1.43Hz|1.47Hz|1.51Hz|1.55Hz|1.59Hz|1.64Hz|1.68Hz|1.72Hz|1.76Hz|1.80Hz|1.85Hz|1.89Hz|1.93Hz|1.97Hz|2.01Hz|2.06Hz|2.10Hz|2.14Hz|2.18Hz|2.22Hz|2.27Hz|2.31Hz|2.35Hz|2.39Hz|2.43Hz|2.48Hz|2.52Hz|2.56Hz|2.60Hz|2.65Hz|2.69Hz|2.77Hz|2.86Hz|2.94Hz|3.02Hz|3.11Hz|3.19Hz|3.28Hz|3.36Hz|3.44Hz|3.53Hz|3.61Hz|3.70Hz|3.86Hz|4.03Hz|4.20Hz|4.37Hz|4.54Hz|4.71Hz|4.87Hz|5.04Hz|5.21Hz|5.38Hz|5.55Hz|5.72Hz|6.05Hz|6.39Hz|6.72Hz|7.06Hz|7.40Hz|7.73Hz|8.07Hz|8.41Hz|8.74Hz|9.08Hz|9.42Hz|9.75Hz|10.0Hz|10.7Hz|11.4Hz|12.1Hz|12.7Hz|13.4Hz|14.1Hz|14.8Hz|15.4Hz|16.1Hz|16.8Hz|17.4Hz|18.1Hz|19.5Hz|20.8Hz|22.2Hz|23.5Hz|24.8Hz|26.2Hz|27.5Hz|28.9Hz|30.2Hz|31.6Hz|32.9Hz|34.3Hz|37.0Hz|39.7Hz",
  "000|001|002|003|004|005|006|007|008|009|010|011|012|013|014|015|016|017|018|019|020|021|022|023|024|025|026|027|028|029|030|031|032|033|034|035|036|037|038|039|040|041|042|043|044|045|046|047|048|049|050|051|052|053|054|055|056|057|058|059|060|061|062|063|064|065|066|067|068|069|070|071|072|073|074|075|076|077|078|079|080|081|082|083|084|085|086|087|088|089|090|091|092|093|094|095|096|097|098|099|100|101|102|103|104|105|106|107|108|109|110|111|112|113|114|115|116|117|118|119|120|121|122|123|124|125|126|127",
  "-63|-62|-61|-60|-59|-58|-57|-56|-55|-54|-53|-52|-51|-50|-49|-48|-47|-46|-45|-44|-43|-42|-41|-40|-39|-38|-37|-36|-35|-34|-33|-32|-31|-30|-29|-28|-27|-26|-25|-24|-23|-22|-21|-20|-19|-18|-17|-16|-15|-14|-13|-12|-11|-10|-09|-08|-07|-06|-05|-04|-03|-02|-01|+00|+01|+02|+03|+04|+05|+06|+07|+08|+09|+10|+11|+12|+13|+14|+15|+16|+17|+18|+19|+20|+21|+22|+23|+24|+25|+26|+27|+28|+29|+30|+31|+32|+33|+34|+35|+36|+37|+38|+39|+40|+41|+42|+43|+44|+45|+46|+47|+48|+49|+50|+51|+52|+53|+54|+55|+56|+57|+58|+59|+60|+61|+62|+63",
  "000|001|002|003|004|005|006|007|008|009|010|011|012|013|014|015|016|017|018|019|020|021|022|023|024|025|026|027|028|029|030|031|032|033|034|035|036|037|038|039|040|041|042|043|044|045|046|047|048|049|050|051|052|053|054|055|056|057|058|059|060|061|062|063",
  "D63>W|D62>W|D61>W|D60>W|D59>W|D58>W|D57>W|D56>W|D55>W|D54>W|D53>W|D52>W|D51>W|D50>W|D49>W|D48>W|D47>W|D46>W|D45>W|D44>W|D43>W|D42>W|D41>W|D40>W|D39>W|D38>W|D37>W|D36>W|D35>W|D34>W|D33>W|D32>W|D31>W|D30>W|D29>W|D28>W|D27>W|D26>W|D25>W|D24>W|D23>W|D22>W|D21>W|D20>W|D19>W|D18>W|D17>W|D16>W|D15>W|D14>W|D13>W|D12>W|D11>W|D10>W|D09>W|D08>W|D07>W|D06>W|D05>W|D04>W|D03>W|D02>W|D01>W|D=W|D<W01|D<W02|D<W03|D<W04|D<W05|D<W06|D<W07|D<W08|D<W09|D<W10|D<W11|D<W12|D<W13|D<W14|D<W15|D<W16|D<W17|D<W18|D<W19|D<W20|D<W21|D<W22|D<W23|D<W24|D<W25|D<W26|D<W27|D<W28|D<W29|D<W30|D<W31|D<W32|D<W33|D<W34|D<W35|D<W36|D<W37|D<W38|D<W39|D<W40|D<W41|D<W42|D<W43|D<W44|D<W45|D<W46|D<W47|D<W48|D<W49|D<W50|D<W51|D<W52|D<W53|D<W54|D<W55|D<W56|D<W57|D<W58|D<W59|D<W60|D<W61|D<W62|D<W63",
  "0.1|0.2|0.3|0.4|0.5|0.6|0.7|0.8|0.9|1.0",
  "L|R|L&R",
  "S-H|L-H|Rdm|Rvs|Plt|Spr",
  "0.1|0.3|0.4|0.6|0.7|0.9|1.0|1.2|1.4|1.5|1.7|1.8|2.0|2.1|2.3|2.5|2.6|2.8|2.9|3.1|3.2|3.4|3.5|3.7|3.9|4.0|4.2|4.3|4.5|4.6|4.8|5.0|5.1|5.3|5.4|5.6|5.7|5.9|6.1|6.2|6.4|6.5|6.7|6.8|7.0",
  "TypeA|TypeB",
  "L<->R|L->R|L<-R|Lturn|Rturn|L/R",
  "50Hz|56Hz|63Hz|70Hz|80Hz|90Hz|100Hz|110Hz|125Hz|140Hz|160Hz|180Hz|200Hz|225Hz|250Hz|280Hz|315Hz|355Hz|400Hz|450Hz|500Hz|560Hz|630Hz|700Hz|800Hz|900Hz|1.0kHz|1.1kHz|1.2kHz|1.4kHz|1.6kHz|1.8kHz|2.0kHz",
  "-12dB|-11dB|-10dB|-09dB|-08dB|-07dB|-06dB|-05dB|-04dB|-03dB|-02dB|-01dB|+00dB|+01dB|+02dB|+03dB|+04dB|+05dB|+06dB|+07dB|+08dB|+09dB|+10dB|+11dB|+12dB",
  "Off|Stack|Combo|Tube",
  "500Hz|560Hz|630Hz|700Hz|800Hz|900Hz|1.0kHz|1.1kHz|1.2kHz|1.4kHz|1.6kHz|1.8kHz|2.0kHz|2.2kHz|2.5kHz|2.8kHz|3.2kHz|3.6kHz|4.0kHz|4.5kHz|5.0kHz|5.6kHz|6.3kHz|7.0kHz|8.0kHz|9.0kHz|10kHz",
  "1.0|1.1|1.2|1.3|1.4|1.5|1.6|1.7|1.8|1.9|2.0|2.1|2.2|2.3|2.4|2.5|2.6|2.7|2.8|2.9|3.0|3.1|3.2|3.3|3.4|3.5|3.6|3.7|3.8|3.9|4.0|4.1|4.2|4.3|4.4|4.5|4.6|4.7|4.8|4.9|5.0|5.1|5.2|5.3|5.4|5.5|5.6|5.7|5.8|5.9|6.0|6.1|6.2|6.3|6.4|6.5|6.6|6.7|6.8|6.9|7.0|7.1|7.2|7.3|7.4|7.5|7.6|7.7|7.8|7.9|8.0|8.1|8.2|8.3|8.4|8.5|8.6|8.7|8.8|8.9|9.0|9.1|9.2|9.3|9.4|9.5|9.6|9.7|9.8|9.9|10.0|10.1|10.2|10.3|10.4|10.5|10.6|10.7|10.8|10.9|11.0|11.1|11.2|11.3|11.4|11.5|11.6|11.7|11.8|11.9|12.0",
  "500Hz|560Hz|630Hz|700Hz|800Hz|900Hz|1.0kHz|1.1kHz|1.2kHz|1.4kHz|1.6kHz|1.8kHz|2.0kHz|2.2kHz|2.5kHz|2.8kHz|3.2kHz|3.6kHz|4.0kHz|4.5kHz|5.0kHz|5.6kHz|6.3kHz|7.0kHz|8.0kHz|9.0kHz|10kHz|11kHz|12kHz|14kHz|16kHz",
].map((s) => s.split('|'));

/**
 * The effect types: [MSB, LSB, name, taken over MIDI (0: only from the panel or a file), can be moved by AC1,
 * [[parameter 0-9, name, lowest value (signed: raw - 64), text list (-1: 0.1 ms steps, then the highest)]...], the parameters 1-16 the unit sets with the type].
 */
export const EFFECTS = {
  reverb: [
    [0,0,"NO EFFECT",1,0,[],[0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0]],
    [1,0,"HALL 1",1,0,[[0,"Reverbtime",0,0],[1,"Diffusion",0,1],[2,"InitDelay",0,2],[3,"HPF Cutoff",0,3],[4,"LPF Cutoff",34,4]],[18,10,8,13,49,0,0,0,0,40,0,3,50,8,64,0]],
    [1,1,"HALL 2",1,0,[[0,"Reverbtime",0,0],[1,"Diffusion",0,1],[2,"InitDelay",0,2],[3,"HPF Cutoff",0,3],[4,"LPF Cutoff",34,4]],[25,10,28,6,46,0,0,0,0,40,13,3,74,7,64,0]],
    [2,0,"ROOM 1",1,0,[[0,"Reverbtime",0,0],[1,"Diffusion",0,1],[2,"InitDelay",0,2],[3,"HPF Cutoff",0,3],[4,"LPF Cutoff",34,4]],[5,10,16,4,49,0,0,0,0,40,5,3,64,8,64,0]],
    [2,1,"ROOM 2",1,0,[[0,"Reverbtime",0,0],[1,"Diffusion",0,1],[2,"InitDelay",0,2],[3,"HPF Cutoff",0,3],[4,"LPF Cutoff",34,4]],[12,10,5,4,38,0,0,0,0,40,0,3,50,8,64,0]],
    [2,2,"ROOM 3",1,0,[[0,"Reverbtime",0,0],[1,"Diffusion",0,1],[2,"InitDelay",0,2],[3,"HPF Cutoff",0,3],[4,"LPF Cutoff",34,4]],[9,10,47,5,36,0,0,0,0,40,0,3,60,8,64,0]],
    [3,0,"STAGE 1",1,0,[[0,"Reverbtime",0,0],[1,"Diffusion",0,1],[2,"InitDelay",0,2],[3,"HPF Cutoff",0,3],[4,"LPF Cutoff",34,4]],[19,10,16,7,54,0,0,0,0,40,0,3,64,6,64,0]],
    [3,1,"STAGE 2",1,0,[[0,"Reverbtime",0,0],[1,"Diffusion",0,1],[2,"InitDelay",0,2],[3,"HPF Cutoff",0,3],[4,"LPF Cutoff",34,4]],[11,10,16,7,51,0,0,0,0,40,2,2,64,6,64,0]],
    [4,0,"PLATE",1,0,[[0,"Reverbtime",0,0],[1,"Diffusion",0,1],[2,"InitDelay",0,2],[3,"HPF Cutoff",0,3],[4,"LPF Cutoff",34,4]],[25,10,6,8,49,0,0,0,0,40,2,3,64,5,64,0]],
    [16,0,"WHITE ROOM",1,0,[[0,"Reverbtime",0,0],[1,"Diffusion",0,1],[2,"InitDelay",0,2],[3,"HPF Cutoff",0,3],[4,"LPF Cutoff",34,4]],[9,5,11,0,46,30,50,70,7,40,34,3,64,7,64,0]],
    [17,0,"TUNNEL",1,0,[[0,"Reverbtime",0,0],[1,"Diffusion",0,1],[2,"InitDelay",0,2],[3,"HPF Cutoff",0,3],[4,"LPF Cutoff",34,4]],[48,6,19,0,44,33,52,70,16,40,20,3,64,7,64,0]],
    [18,0,"CANYON",0,0,[[0,"Reverbtime",0,0],[1,"Diffusion",0,1],[2,"InitDelay",0,2],[3,"HPF Cutoff",0,3],[4,"LPF Cutoff",34,4]],[0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0]],
    [19,0,"BASEMENT",1,0,[[0,"Reverbtime",0,0],[1,"Diffusion",0,1],[2,"InitDelay",0,2],[3,"HPF Cutoff",0,3],[4,"LPF Cutoff",34,4]],[3,6,3,0,34,26,29,59,15,40,32,3,64,8,64,0]],
  ],
  chorus: [
    [0,0,"NO EFFECT",1,0,[],[0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0]],
    [65,0,"CHORUS 1",1,0,[[0,"LFO Freq",0,5],[1,"LFO PM Dpt",0,6],[2,"FB Level",-63,7],[3,"Delay Ofst",0,6]],[6,54,77,106,0,28,64,46,64,64,46,64,10,0,0,0]],
    [65,1,"CHORUS 2",1,0,[[0,"LFO Freq",0,5],[1,"LFO PM Dpt",0,6],[2,"FB Level",-63,7],[3,"Delay Ofst",0,6]],[8,63,64,30,0,28,62,42,58,64,46,64,10,0,0,0]],
    [65,2,"CHORUS 3",1,0,[[0,"LFO Freq",0,5],[1,"LFO PM Dpt",0,6],[2,"FB Level",-63,7],[3,"Delay Ofst",0,6]],[4,44,64,110,0,28,64,46,66,64,46,64,10,0,0,0]],
    [65,8,"CHORUS 4",1,0,[[0,"LFO Freq",0,5],[1,"LFO PM Dpt",0,6],[2,"FB Level",-63,7],[3,"Delay Ofst",0,6]],[9,32,69,104,0,28,64,46,64,64,46,64,10,0,1,0]],
    [66,0,"CELESTE 1",1,0,[[0,"LFO Freq",0,5],[1,"LFO PM Dpt",0,6],[2,"FB Level",-63,7],[3,"Delay Ofst",0,6]],[12,32,64,0,0,28,64,46,64,127,40,68,10,0,0,0]],
    [66,1,"CELESTE 2",1,0,[[0,"LFO Freq",0,5],[1,"LFO PM Dpt",0,6],[2,"FB Level",-63,7],[3,"Delay Ofst",0,6]],[28,18,90,2,0,28,62,42,60,84,40,68,10,0,0,0]],
    [66,2,"CELESTE 3",1,0,[[0,"LFO Freq",0,5],[1,"LFO PM Dpt",0,6],[2,"FB Level",-63,7],[3,"Delay Ofst",0,6]],[4,63,44,2,0,28,64,46,68,127,40,68,10,0,0,0]],
    [66,8,"CELESTE 4",1,0,[[0,"LFO Freq",0,5],[1,"LFO PM Dpt",0,6],[2,"FB Level",-63,7],[3,"Delay Ofst",0,6]],[8,29,64,0,0,28,64,51,66,127,40,68,10,0,1,0]],
    [67,0,"FLANGER 1",1,0,[[0,"LFO Freq",0,5],[1,"LFO Depth",0,6],[2,"FB Level",-63,7],[3,"Delay Ofst",0,8]],[14,14,104,2,0,28,64,46,64,96,40,64,10,4,1,0]],
    [67,1,"FLANGER 2",1,0,[[0,"LFO Freq",0,5],[1,"LFO Depth",0,6],[2,"FB Level",-63,7],[3,"Delay Ofst",0,8]],[32,17,26,2,0,28,64,46,60,96,40,64,10,4,1,0]],
    [67,8,"FLANGER 3",1,0,[[0,"LFO Freq",0,5],[1,"LFO Depth",0,6],[2,"FB Level",-63,7],[3,"Delay Ofst",0,8]],[4,109,109,2,0,28,64,46,64,127,40,64,10,4,1,0]],
  ],
  variation: [
    [0,0,"NO EFFECT",1,0,[],[0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0]],
    [1,0,"HALL 1",1,1,[[0,"ReverbTime",0,0],[1,"Diffusion",0,1],[2,"InitDelay",0,2],[3,"HPF Cutoff",0,3],[4,"LPF Cutoff",34,4],[9,"Dry/Wet",1,9]],[0,18,0,10,0,8,0,13,0,49,0,0,0,0,0,0,0,0,0,40,0,3,50,8,64,0]],
    [1,1,"HALL 2",1,1,[[0,"ReverbTime",0,0],[1,"Diffusion",0,1],[2,"InitDelay",0,2],[3,"HPF Cutoff",0,3],[4,"LPF Cutoff",34,4],[9,"Dry/Wet",1,9]],[0,25,0,10,0,28,0,6,0,46,0,0,0,0,0,0,0,0,0,40,13,3,74,7,64,0]],
    [2,0,"ROOM 1",1,1,[[0,"ReverbTime",0,0],[1,"Diffusion",0,1],[2,"InitDelay",0,2],[3,"HPF Cutoff",0,3],[4,"LPF Cutoff",34,4],[9,"Dry/Wet",1,9]],[0,5,0,10,0,16,0,4,0,49,0,0,0,0,0,0,0,0,0,40,5,3,64,8,64,0]],
    [2,1,"ROOM 2",1,1,[[0,"ReverbTime",0,0],[1,"Diffusion",0,1],[2,"InitDelay",0,2],[3,"HPF Cutoff",0,3],[4,"LPF Cutoff",34,4],[9,"Dry/Wet",1,9]],[0,12,0,10,0,5,0,4,0,38,0,0,0,0,0,0,0,0,0,40,0,3,50,8,64,0]],
    [2,2,"ROOM 3",1,1,[[0,"ReverbTime",0,0],[1,"Diffusion",0,1],[2,"InitDelay",0,2],[3,"HPF Cutoff",0,3],[4,"LPF Cutoff",34,4],[9,"Dry/Wet",1,9]],[0,9,0,10,0,47,0,5,0,36,0,0,0,0,0,0,0,0,0,40,0,3,60,8,64,0]],
    [3,0,"STAGE 1",1,1,[[0,"ReverbTime",0,0],[1,"Diffusion",0,1],[2,"InitDelay",0,2],[3,"HPF Cutoff",0,3],[4,"LPF Cutoff",34,4],[9,"Dry/Wet",1,9]],[0,19,0,10,0,16,0,7,0,54,0,0,0,0,0,0,0,0,0,40,0,3,64,6,64,0]],
    [3,1,"STAGE 2",1,1,[[0,"ReverbTime",0,0],[1,"Diffusion",0,1],[2,"InitDelay",0,2],[3,"HPF Cutoff",0,3],[4,"LPF Cutoff",34,4],[9,"Dry/Wet",1,9]],[0,11,0,10,0,16,0,7,0,51,0,0,0,0,0,0,0,0,0,40,2,2,64,6,64,0]],
    [4,0,"PLATE",1,1,[[0,"ReverbTime",0,0],[1,"Diffusion",0,1],[2,"InitDelay",0,2],[3,"HPF Cutoff",0,3],[4,"LPF Cutoff",34,4],[9,"Dry/Wet",1,9]],[0,25,0,10,0,6,0,8,0,49,0,0,0,0,0,0,0,0,0,40,2,3,64,5,64,0]],
    [5,0,"DELAY LCR",1,1,[[0,"Lch Delay",1,-1,7150],[1,"Rch Delay",1,-1,7150],[2,"Cch Delay",1,-1,7150],[3,"FB Delay",1,-1,7150],[4,"FB Level",-63,7],[9,"Dry/Wet",1,9]],[26,5,13,3,39,8,39,8,0,74,0,100,0,10,0,0,0,0,0,32,0,60,28,64,46,64]],
    [6,0,"DELAY L,R",1,1,[[0,"Lch Delay",1,-1,7150],[1,"Rch Delay",1,-1,7150],[2,"FB Delay1",1,-1,7150],[3,"FB Delay2",1,-1,7150],[4,"FB Level",-63,7],[9,"Dry/Wet",1,9]],[19,68,29,38,29,40,29,38,0,87,0,10,0,0,0,0,0,0,0,32,0,60,28,64,46,64]],
    [7,0,"ECHO",1,1,[[0,"Lch Delay",1,-1,3550],[1,"Lch FBLevl",-63,7],[2,"Rch Delay",1,-1,3550],[3,"Rch FBLevl",-63,7],[4,"High Damp",1,10],[9,"Dry/Wet",1,9]],[13,36,0,80,13,116,0,80,0,10,13,36,13,116,0,0,0,0,0,40,0,60,28,64,46,64]],
    [8,0,"CROSSDELAY",1,1,[[0,"L~R Delay",1,-1,3550],[1,"R~L Delay",1,-1,3550],[2,"FB Level",-63,7],[3,"Input Sel",0,11],[4,"High Damp",1,10],[9,"Dry/Wet",1,9]],[13,36,13,86,0,111,0,1,0,10,0,0,0,0,0,0,0,0,0,32,0,60,28,64,46,64]],
    [9,0,"ER1",1,1,[[0,"Early Type",0,12],[1,"Room Size",0,13],[2,"Diffusion",0,1],[3,"InitDelay",0,2],[4,"FB Level",-63,7],[9,"Dry/Wet",1,9]],[0,0,0,19,0,5,0,16,0,64,0,0,0,46,0,0,0,0,0,32,5,0,10,0,0,0]],
    [9,1,"ER2",1,1,[[0,"Early Type",0,12],[1,"Room Size",0,13],[2,"Diffusion",0,1],[3,"InitDelay",0,2],[4,"FB Level",-63,7],[9,"Dry/Wet",1,9]],[0,2,0,7,0,10,0,16,0,64,0,3,0,46,0,0,0,0,0,32,5,2,10,0,0,0]],
    [10,0,"GATE REV",1,1,[[0,"GateType",0,14],[1,"Room Size",0,13],[2,"Diffusion",0,1],[3,"InitDelay",0,2],[4,"FB Level",-63,7],[9,"Dry/Wet",1,9]],[0,0,0,15,0,6,0,2,0,64,0,0,0,44,0,0,0,0,0,32,4,3,10,0,0,0]],
    [11,0,"REVRS GATE",1,1,[[0,"GateType",0,14],[1,"Room Size",0,13],[2,"Diffusion",0,1],[3,"InitDelay",0,2],[4,"FB Level",-63,7],[9,"Dry/Wet",1,9]],[0,1,0,19,0,8,0,3,0,64,0,0,0,47,0,0,0,0,0,32,6,3,10,0,0,0]],
    [20,0,"KARAOKE 1",1,1,[[0,"Delay Time",0,6],[1,"FB Level",-63,7],[2,"HPF Cutoff",0,3],[3,"LPF Cutoff",34,4],[9,"Dry/Wet",1,9]],[0,63,0,97,0,0,0,48,0,0,0,0,0,0,0,0,0,0,0,64,2,0,0,0,0,0]],
    [20,1,"KARAOKE 2",1,1,[[0,"Delay Time",0,6],[1,"FB Level",-63,7],[2,"HPF Cutoff",0,3],[3,"LPF Cutoff",34,4],[9,"Dry/Wet",1,9]],[0,55,0,105,0,0,0,50,0,0,0,0,0,0,0,0,0,0,0,64,1,0,0,0,0,0]],
    [20,2,"KARAOKE 3",1,1,[[0,"Delay Time",0,6],[1,"FB Level",-63,7],[2,"HPF Cutoff",0,3],[3,"LPF Cutoff",34,4],[9,"Dry/Wet",1,9]],[0,43,0,110,0,14,0,53,0,0,0,0,0,0,0,0,0,0,0,64,0,0,0,0,0,0]],
    [64,0,"THRU",1,0,[],[0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0]],
    [65,0,"CHORUS 1",1,1,[[0,"LFO Freq",0,5],[1,"LFO PM Dpt",0,6],[2,"FB Level",-63,7],[3,"Delay Ofst",0,6],[9,"Dry/Wet",1,9]],[0,6,0,54,0,77,0,106,0,0,0,28,0,64,0,46,0,64,0,64,46,64,10,0,0,0]],
    [65,1,"CHORUS 2",1,1,[[0,"LFO Freq",0,5],[1,"LFO PM Dpt",0,6],[2,"FB Level",-63,7],[3,"Delay Ofst",0,6],[9,"Dry/Wet",1,9]],[0,8,0,63,0,64,0,30,0,0,0,28,0,62,0,42,0,58,0,64,46,64,10,0,0,0]],
    [65,2,"CHORUS 3",1,1,[[0,"LFO Freq",0,5],[1,"LFO PM Dpt",0,6],[2,"FB Level",-63,7],[3,"Delay Ofst",0,6],[9,"Dry/Wet",1,9]],[0,4,0,44,0,64,0,110,0,0,0,28,0,64,0,46,0,66,0,64,46,64,10,0,0,0]],
    [65,8,"CHORUS 4",1,1,[[0,"LFO Freq",0,5],[1,"LFO PM Dpt",0,6],[2,"FB Level",-63,7],[3,"Delay Ofst",0,6],[9,"Dry/Wet",1,9]],[0,9,0,32,0,69,0,104,0,0,0,28,0,64,0,46,0,64,0,64,46,64,10,0,1,0]],
    [66,0,"CELESTE 1",1,1,[[0,"LFO Freq",0,5],[1,"LFO PM Dpt",0,6],[2,"FB Level",-63,7],[3,"Delay Ofst",0,6],[9,"Dry/Wet",1,9]],[0,12,0,32,0,64,0,0,0,0,0,28,0,64,0,46,0,64,0,127,40,68,10,0,0,0]],
    [66,1,"CELESTE 2",1,1,[[0,"LFO Freq",0,5],[1,"LFO PM Dpt",0,6],[2,"FB Level",-63,7],[3,"Delay Ofst",0,6],[9,"Dry/Wet",1,9]],[0,28,0,18,0,90,0,2,0,0,0,28,0,62,0,42,0,60,0,84,40,68,10,0,0,0]],
    [66,2,"CELESTE 3",1,1,[[0,"LFO Freq",0,5],[1,"LFO PM Dpt",0,6],[2,"FB Level",-63,7],[3,"Delay Ofst",0,6],[9,"Dry/Wet",1,9]],[0,4,0,63,0,44,0,2,0,0,0,28,0,64,0,46,0,68,0,127,40,68,10,0,0,0]],
    [66,8,"CELESTE 4",1,1,[[0,"LFO Freq",0,5],[1,"LFO PM Dpt",0,6],[2,"FB Level",-63,7],[3,"Delay Ofst",0,6],[9,"Dry/Wet",1,9]],[0,8,0,29,0,64,0,0,0,0,0,28,0,64,0,51,0,66,0,127,40,68,10,0,1,0]],
    [67,0,"FLANGER 1",1,1,[[0,"LFO Freq",0,5],[1,"LFO Depth",0,6],[2,"FB Level",-63,7],[3,"Delay Ofst",0,8],[9,"Dry/Wet",1,9]],[0,14,0,14,0,104,0,2,0,0,0,28,0,64,0,46,0,64,0,96,40,64,10,4,1,0]],
    [67,1,"FLANGER 2",1,1,[[0,"LFO Freq",0,5],[1,"LFO Depth",0,6],[2,"FB Level",-63,7],[3,"Delay Ofst",0,8],[9,"Dry/Wet",1,9]],[0,32,0,17,0,26,0,2,0,0,0,28,0,64,0,46,0,60,0,96,40,64,10,4,1,0]],
    [67,8,"FLANGER 3",1,1,[[0,"LFO Freq",0,5],[1,"LFO Depth",0,6],[2,"FB Level",-63,7],[3,"Delay Ofst",0,8],[9,"Dry/Wet",1,9]],[0,4,0,109,0,109,0,2,0,0,0,28,0,64,0,46,0,64,0,127,40,64,10,4,1,0]],
    [68,0,"SYMPHONIC",1,1,[[0,"LFO Freq",0,5],[1,"LFO Depth",0,6],[2,"Delay Ofst",0,6],[9,"Dry/Wet",1,9]],[0,12,0,25,0,16,0,0,0,0,0,28,0,64,0,46,0,64,0,127,46,64,10,0,0,0]],
    [69,0,"ROTARY SP",1,1,[[0,"LFO Freq",0,5],[1,"LFO Depth",0,6],[9,"Dry/Wet",1,9]],[0,81,0,35,0,0,0,0,0,0,0,24,0,60,0,45,0,54,0,127,33,52,30,0,0,0]],
    [70,0,"TREMOLO",1,1,[[0,"LFO Freq",0,5],[1,"AM Depth",0,6],[2,"PM Depth",0,6]],[0,83,0,56,0,0,0,0,0,0,0,28,0,64,0,46,0,64,0,127,40,64,10,64,0,0]],
    [71,0,"AUTO PAN",1,1,[[0,"LFO Freq",0,5],[1,"L/R Depth",0,6],[2,"F/R Depth",0,6],[3,"PAN Dir",0,15]],[0,76,0,80,0,32,0,5,0,0,0,28,0,64,0,46,0,64,0,127,40,64,10,0,0,0]],
    [72,0,"PHASER 1",1,1,[[0,"LFO Freq",0,5],[1,"LFO Depth",0,6],[2,"PhaseShift",0,6],[3,"FB Level",-63,7],[9,"Dry/Wet",1,9]],[0,8,0,111,0,74,0,104,0,0,0,28,0,64,0,46,0,64,0,64,6,1,64,0,0,0]],
    [72,8,"PHASER 2",1,1,[[0,"LFO Freq",0,5],[1,"LFO Depth",0,6],[2,"PhaseShift",0,6],[3,"FB Level",-63,7],[9,"Dry/Wet",1,9]],[0,8,0,111,0,74,0,108,0,0,0,28,0,64,0,46,0,64,0,64,5,1,4,0,0,0]],
    [73,0,"DISTORTION",1,1,[[0,"Drive",0,6],[1,"EQ LowFreq",8,16],[2,"EQ LowGain",-12,17],[3,"LPF Cutoff",34,4],[4,"OutputLvl",0,6],[9,"Dry/Wet",1,9]],[0,40,0,20,0,72,0,53,0,48,0,0,0,43,0,74,0,10,0,127,120,0,0,0,0,0]],
    [74,0,"OVERDRIVE",1,1,[[0,"Drive",0,6],[1,"EQ LowFreq",8,16],[2,"EQ LowGain",-12,17],[3,"LPF Cutoff",34,4],[4,"OutputLvl",0,6],[9,"Dry/Wet",1,9]],[0,29,0,24,0,68,0,45,0,55,0,0,0,41,0,72,0,10,0,127,104,0,0,0,0,0]],
    [75,0,"AMP SIM",1,1,[[0,"Drive",0,6],[1,"AmpType",0,18],[2,"LPF Cutoff",34,4],[3,"OutputLvl",0,6],[9,"Dry/Wet",1,9]],[0,39,0,1,0,48,0,55,0,0,0,0,0,0,0,0,0,0,0,127,112,0,0,0,0,0]],
    [76,0,"3-BAND EQ",1,1,[[0,"Low Gain",-12,17],[1,"Mid Freq",28,19],[2,"Mid Gain",-12,17],[3,"Mid Width",10,20],[4,"High Gain",-12,17]],[0,70,0,34,0,60,0,10,0,70,0,28,0,46,0,0,0,0,0,127,0,0,0,0,0,0]],
    [77,0,"2-BAND EQ",1,1,[[0,"Low Freq",8,16],[1,"Low Gain",-12,17],[2,"High Freq",28,21],[3,"High Gain",-12,17]],[0,28,0,70,0,46,0,70,0,0,0,0,0,0,0,0,0,0,0,127,34,64,10,0,0,0]],
    [78,0,"AUTO WAH",1,1,[[0,"LFO Freq",0,5],[1,"LFO Depth",0,6],[2,"CutoffFreq",0,6],[3,"Resonance",10,20],[9,"Dry/Wet",1,9]],[0,70,0,56,0,39,0,25,0,0,0,28,0,66,0,46,0,64,0,127,0,0,0,0,0,0]],
  ],
};

/** Voice names: programs 1-128 of bank 0. */
export const VOICES = "GrandPno|BritePno|E.Grand|HnkyTonk|E.Piano1|E.Piano2|Harpsi.|Clavi.|Celesta|Glocken|MusicBox|Vibes|Marimba|Xylophon|TubulBel|Dulcimer|DrawOrgn|PercOrgn|RockOrgn|ChrchOrg|ReedOrgn|Acordion|Harmnica|TangoAcd|NylonGtr|SteelGtr|Jazz Gtr|CleanGtr|Mute.Gtr|Ovrdrive|Dist.Gtr|GtrHarmo|Aco.Bass|FngrBass|PickBass|Fretless|SlapBas1|SlapBas2|SynBass1|SynBass2|Violin|Viola|Cello|Contrabs|Trem.Str|Pizz.Str|Harp|Timpani|Strings1|Strings2|Syn.Str1|Syn.Str2|ChoirAah|VoiceOoh|SynVoice|Orch.Hit|Trumpet|Trombone|Tuba|Mute.Trp|Fr.Horn|BrasSect|SynBras1|SynBras2|SprnoSax|Alto Sax|TenorSax|Bari.Sax|Oboe|Eng.Horn|Bassoon|Clarinet|Piccolo|Flute|Recorder|PanFlute|Bottle|Shakhchi|Whistle|Ocarina|SquareLd|Saw.Lead|CaliopLd|Chiff Ld|CharanLd|Voice Ld|Fifth Ld|Bass &Ld|NewAgePd|Warm Pad|PolySyPd|ChoirPad|BowedPad|MetalPad|Halo Pad|SweepPad|Rain|SoundTrk|Crystal|Atmosphr|Bright|Goblins|Echoes|Sci-Fi|Sitar|Banjo|Shamisen|Koto|Kalimba|Bagpipe|Fiddle|Shanai|TnklBell|Agogo|SteelDrm|WoodBlok|TaikoDrm|MelodTom|Syn.Drum|RevCymbl|FretNoiz|BrthNoiz|Seashore|Tweet|Telphone|Helicptr|Applause|Gunshot".split('|');
/** Voices of the other banks (bank LSB: "program:name"); a program that is not listed plays the voice of bank 0. */
export const BANKS = {
  1: "0:GrndPnoK|1:BritPnoK|2:ElGrPnoK|3:HnkyTnkK|4:El.Pno1K|5:El.Pno2K|6:Harpsi.K|7:Clavi.K|11:VibesK|12:MarimbaK",
  3: "48:S.Strngs|49:S.SlwStr|52:S.Choir",
  6: "39:MelloSB1|60:FrHrSolo|80:Square 2|81:Saw 2",
  8: "40:SlowVln|44:SlwTrStr|48:Slow Str|49:LegatoSt|80:LMSquare|81:ThickSaw|102:EchoPad2",
  12: "39:Seq Bass|62:QuackBr|98:SynDrCmp",
  14: "98:Popcorn|102:Echo Pan",
  16: "24:NylonGt2|25:SteelGt2|52:Ch.Aahs2|56:Trumpet2|58:Tuba 2|87:Big&Low|89:ThickPad",
  17: "56:BriteTrp|89:Soft Pad",
  18: "0:MelloGrP|4:MelloEP1|26:MelloGtr|33:FingrDrk|38:SynBa1Dk|39:ClkSynBa|57:Trmbone2|63:Soft Brs|80:Hollow|81:DynaSaw|89:Sine Pad|98:TinyBell|99:WarmAtms",
  19: "39:SynBa2Dk|80:Shmoog|81:DigiSaw|99:HollwRls",
  20: "38:FastResB|62:RezSynBr|81:Big Lead|95:Shwimmer",
  24: "17:70sPcOr1|38:AcidBass|48:ArcoStr|62:PolyBrss|81:HeavySyn|85:SynthAah",
  25: "6:Harpsi.2|24:NylonGt3|81:WaspySyn",
  27: "7:ClaviWah|33:FlangeBa|36:ResoSlap|50:ResoStr|62:SynBras3|95:Converge|97:Prologue",
  28: "34:MutePkBa|105:MuteBnjo",
  32: "2:Det.CP80|4:Chor.EP1|5:Chor.EP2|16:DetDrwOr|17:DetPrcOr|19:ChurOrg3|21:AccordIt|22:Harmo 2|26:JazzAmp|27:ChorusGt|35:Fretles2|36:PunchThm|39:SmthBa 2|52:MelChoir|56:WarmTrp|60:FrHorn2|62:JumpBrss|104:DetSitar",
  33: "5:DX Hard|16:60sDrOr1|17:LiteOrg|35:Fretles3",
  34: "5:DXLegend|16:60sDrOr2|35:Fretles4",
  35: "6:Harpsi.3|15:Dulcimr2|16:70sDrOr1|19:ChurOrg2|25:12StrGtr|38:Clv Bass|48:60sStrng|55:OrchHit2|61:Tp&TbSec|86:Big Five|98:RndGlock|104:Sitar 2",
  36: "16:DrawOrg2",
  37: "16:60sDrOr3|17:PercOrg2|60:HornOrch",
  38: "16:EvenBar",
  40: "0:PianoStr|2:ElGrPno1|4:HardEl.P|5:DX Phase|16:16+2\"2/3|19:NotreDam|20:Puff Org|25:Nyln&Stl|28:FunkGtr1|30:FeedbkGt|32:JazzRthm|33:Ba&DstEG|38:TeknoBa|39:ModulrBa|44:Susp Str|46:YangChin|48:Orchestr|49:Warm Str|52:ChoirStr|54:SynVox2|61:BrssSec2|63:SynBras4|65:Sax Sect|66:BrthTnSx|81:PulseSaw|98:GlockChi|99:NylonEP",
  41: "0:Dream|2:ElGrPno2|5:DX+Analg|25:Stl&Body|28:MuteStlG|30:FeedbGt2|39:DX Bass|48:Orchstr2|49:Kingdom|54:Choral|61:HiBrass|63:ChorBrss|66:SoftTenr|81:Dr.Lead|98:ClearBel",
  42: "5:DXKotoEP|48:TremOrch|61:MelloBrs|98:ChorBell",
  43: "24:VelGtHrm|28:FunkGtr2|29:Gt.Pinch|33:FngrSlap|37:VeloSlap|65:HyprAlto",
  45: "4:VX El.P1|5:VX El.P2|11:HardVibe|28:Jazz Man|32:VXUprght|33:FngBass2|48:VeloStr|62:AnaVelBr|63:VelBras2|81:VeloLead|96:ClaviPad",
  64: "4:60sEl.P|7:PulseClv|10:Orgel|12:SineMrmb|16:Organ Ba|18:RotaryOr|19:OrgFlute|23:TngoAcd2|38:Oscar|39:X WireBa|49:70s Str|50:Syn Str4|54:AnaVoice|55:Impact|62:AnaBrss1|63:AnaBrss2|66:TnrSax 2|80:Mellow|83:Rubby|84:DistLead|85:VoxLead|87:Fat&Prky|88:Fantasy2|89:Horn Pad|90:PolyPd80|91:Heaven2|92:Glacier|93:Tine Pad|95:PolarPad|96:HrmoRain|97:Ancestrl|98:SynMalet|99:NylnHarp|100:FantaBel|101:GobSyn|102:EchoBell|103:Starz|111:Shanai2|117:Mel Tom2|118:Ana Tom",
  65: "7:PierceCl|16:70sDrOr2|18:SloRotar|19:TrmOrgFl|31:GtFeedbk|33:ModAlem|38:SqrBass|49:Str Ens3|50:SS Str|80:SoloSine|82:Pure Pad|84:WireLead|87:SoftWurl|89:RotarStr|90:ClickPad|92:GlassPad|93:Pan Pad|96:AfrcnWnd|98:SftCryst|99:Harp Vox|101:50sSciFi|102:Big Pan|117:Real Tom|118:ElecPerc",
  66: "16:CheezOrg|18:FstRotar|31:GtrHrmo2|38:RubberBa|80:SineLead|90:Ana Pad|91:Itopia|95:Celstial|96:Caribean|98:LoudGlok|99:AtmosPad|101:Ring Pad|102:SynPiano|117:Rock Tom",
  67: "16:DrawOrg3|90:SquarPad|91:CC Pad|98:XmasBell|99:Planet|101:Ritual|102:Creation",
  68: "98:VibeBell|101:ToHeaven|102:Stardust",
  69: "98:DigiBell|102:Reso Pan",
  70: "98:AirBells|101:Night",
  71: "98:BellHarp|101:Glisten",
  72: "98:Gamelmba",
  96: "14:ChrchBel|15:Cimbalom|24:Ukulele|25:Mandolin|35:SynFretl|38:Hammer|81:Seq Ana|100:Smokey|101:BelChoir|104:Tambra|105:Rabab|107:T.Koto|111:Pungi|112:Bonang|115:Castanet|116:Gr.Cassa",
  97: "12:Balafon2|14:Carillon|15:Santur|35:Smooth|104:Tamboura|105:Gopichnt|107:Kanoon|111:Hichriki|112:Gender|114:GlasPerc",
  98: "12:Log Drum|105:Oud|112:Gamelan|114:ThaiBell",
  99: "112:S.Gamlan",
  100: "112:Rama Cym",
  101: "112:AsianBel",
};
/** SFX voices (bank MSB 64). */
export const SFX_VOICES = "0:CuttngNz|1:CttngNz2|3:Str Slap|16:Fl.KClik|32:Rain|33:Thunder|34:Wind|35:Stream|36:Bubble|37:Feed|48:Dog|49:Horse|50:Bird 2|54:Ghost|55:Maou|64:Tel.Dial|65:DoorSqek|66:DoorSlam|67:Scratch|68:Scratch2|69:WindChm|70:Telphon2|80:CarEngin|81:Car Stop|82:Car Pass|83:CarCrash|84:Siren|85:Train|86:Jetplane|87:Starship|88:Burst|89:Coaster|90:SbMarine|96:Laughing|97:Scream|98:Punch|99:Heart|100:FootStep|112:MchinGun|113:LaserGun|114:Xplosion|115:FireWork";
/** Drum kits (bank MSB 127) and SFX kits (126). */
export const DRUM_KITS = {"0":"StandKit","1":"Stnd2Kit","8":"Room Kit","16":"Rock Kit","24":"ElectKit","25":"AnalgKit","32":"Jazz Kit","40":"BrushKit","48":"ClascKit"};
export const SFX_KITS = {"0":"SFX1 Kit","1":"SFX2 Kit"};
/** Drum note names 13-91 of the Standard kit; the other kits list what differs. */
export const DRUM_NOTES = "13:Surdo Mute|14:Surdo Open|15:Hi Q|16:Whip Slap|17:Scratch Push|18:ScratchPull|19:Finger Snap|20:Click Noise|21:Metro Click|22:Metro Bell|23:Seq Click L|24:Seq Click H|25:Brush Tap|26:BrushSwirl L|27:Brush Slap|28:BrushSwirl H|29:Snare Roll|30:Castanet|31:Snare L|32:Sticks|33:Bass Drum L|34:Open RimShot|35:Bass Drum M|36:Bass Drum H|37:Side Stick|38:Snare M|39:Hand Clap|40:Snare H|41:Floor Tom L|42:Hi-HatClosed|43:Floor Tom H|44:Hi-Hat Pedal|45:Low Tom|46:Hi-Hat Open|47:Mid Tom L|48:Mid Tom H|49:CrashCymbal1|50:High Tom|51:Ride Cymbal1|52:China Cymbal|53:RideCymbalCp|54:Tambourine|55:SplashCymbal|56:Cowbell|57:CrashCymbal2|58:Vibraslap|59:Ride Cymbal2|60:Bongo H|61:Bongo L|62:Conga H Mute|63:Conga H Open|64:Conga L|65:Timbale H|66:Timbale L|67:Agogo H|68:Agogo L|69:Cabasa|70:Maracas|71:SambaWhistlH|72:SambaWhistlL|73:Guiro Short|74:Guiro Long|75:Claves|76:Wood Block H|77:Wood Block L|78:Cuica Mute|79:Cuica Open|80:TriangleMute|81:TriangleOpen|82:Shaker|83:Jingle Bell|84:Bell Tree|85:------------|86:------------|87:------------|88:------------|89:------------|90:------------|91:------------";
export const KIT_NOTES = {
  "127/1": "29:Snare Roll 2|31:Snare L2|34:OpenRimShot2|35:Bass Drum M2|36:Bass Drum H2|38:Snare M2|40:Snare H2",
  "127/8": "38:SD Room L|40:SD Room H|41:Room Tom 1|43:Room Tom 2|45:Room Tom 3|47:Room Tom 4|48:Room Tom 5|50:Room Tom 6",
  "127/16": "31:SD Rock M|33:Bass Drum M|35:Bass Drum H3|36:BD Rock|38:SD Rock|40:SD Rock Rim|41:Rock Tom 1|43:Rock Tom 2|45:Rock Tom 3|47:Rock Tom 4|48:Rock Tom 5|50:Rock Tom 6",
  "127/24": "28:ReversCymbal|30:Hi Q|31:Snare M|33:Bass Drum H4|35:BD Rock|36:BD Gate|38:SD Rock L|40:SD Rock H|41:E Tom 1|43:E Tom 2|45:E Tom 3|47:E Tom 4|48:E Tom 5|50:E Tom 6|78:Scratch Push|79:Scratch Pull",
  "127/25": "28:ReversCymbal|30:Hi Q|31:SD Rock H|33:Bass Drum M|35:BD Analog L|36:BD Analog H|37:AnaSideStick|38:Ana Snare L|40:Ana Snare H|41:Analog Tom 1|42:AnaHHClosed1|43:Analog Tom 2|44:AnaHHClosed2|45:Analog Tom 3|46:Ana HH Open|47:Analog Tom 4|48:Analog Tom 5|49:Ana Cymbal|50:Analog Tom 6|56:Ana Cowbell|62:Ana Conga H|63:Ana Conga M|64:Ana Conga L|70:Ana Maracas|75:Ana Claves|78:Scratch Push|79:Scratch Pull",
  "127/32": "36:BD Jazz|41:Jazz Tom 1|43:Jazz Tom 2|45:Jazz Tom 3|47:Jazz Tom 4|48:Jazz Tom 5|50:Jazz Tom 6|89:************|90:************|91:************",
  "127/40": "31:Brush Slap L|36:BD Soft|38:Brush Slap M|40:Brush Tap H|41:Brush Tom 1|43:Brush Tom 2|45:Brush Tom 3|47:Brush Tom 4|48:Brush Tom 5|50:Brush Tom 6",
  "127/48": "33:Bass Drum L2|35:Gran Cassa|36:GranCasaMute|38:MarchingSn M|40:MarchingSn H|41:Jazz Tom 1|43:Jazz Tom 2|45:Jazz Tom 3|47:Jazz Tom 4|48:Jazz Tom 5|49:HandCymOpenL|50:Jazz Tom 6|51:HandCymClosL|57:HandCymOpenH|59:HandCymClosH",
  "126/0": "36:GtrCutNoise|37:GtrCutNoise2|39:String Slap|52:FL.Key Click|68:Rain|69:Thunder|70:Wind|71:Stream|72:Bubble|73:Feed|84:Dog|85:Horse Gallop|86:Bird 2|90:Gorst|91:Maou",
  "126/1": "36:Dial Tone|37:DoorCreaking|38:Door Slam|39:Scratch|40:Scratch 2|41:Windchime|42:TelephnRing2|52:Engine Start|53:Tire Screech|54:Car Passing|55:Crash|56:Siren|57:Train|58:Jetplane|59:Starship|60:Burst Noise|61:Coaster|62:SvMarine|68:Laughing|69:Screaming|70:Punch|71:Heartbeat|72:Footsteps|84:Machine Gun|85:Laser Gun|86:Explosion|87:FireWork",
};
/** What the unit puts into a drum setup when a kit is chosen: the 16 bytes of notes 13-91, by kit (index into KIT_ROWS; -: the note keeps what it had). */
export const KIT_ROWS = ["40406603335f5f7f0000014040404040","40407903335f5f7f0000014040404040","40403f00337f7f7f0000014040404040","40407f00337f7f7f0000014040404040","40405d04343f3f7f0000014040404040","40407404343f3f7f0000014040404040","40407f00404b007f0000014040404040","40407f00407f7f7f0000014040404040","40405e00403f3f7f0000014040404040","40406200403f3f7f0000014040404040","40405700407f7f7f0000014040404040","40406000407f7f7f0000014040404040","40403100407f7f7f0000014040404040","40402f00407f7f7f0001014040404040","40403400407f7f7f0000014040404040","40402d00407f7f7f0001014040404040","40404f00407f7f7f0001014040404040","40407f00403f3f7f0000014040404040","40404b00407f7f7f0000014040404040","404074004020207f0000014040404040","404066004020207f0000014040404040","40407f004020207f0000014040404040","40405d00407f7f7f0000014040404040","40406e00407f7f7f0000014040404040","40407b00407f7f7f0000014040404040","40406f00187f7f7f0000014040404040","40405b014d20207f0000014040404040","40407100277f7f7f0000014040404040","404061014d20207f0000014040404040","40406800347f7f7f0000014040404040","404060014d20207f0000014040404040","40406700537f7f7f0000014040404040","40407f00457f7f7f0000014040404040","40407400687f7f7f0000014040404040","40406900227f7f7f0000014040404040","40407800227f7f7f0000014040404040","40406b002e7f7f7f0000014040404040","40407800403f3f7f0000014040404040","404076004d3f3f7f0000014040404040","40406a00197f7f7f0000014040404040","40406e002e7f7f7f0000014040404040","40406e006e5f5f7f0000014040404040","404057006e5f5f7f0000014040404040","40404900277f7f7f0000014040404040","40405900197f7f7f0000014040404040","40406f00405f5f7f0000014040404040","40405b00407f7f7f0000014040404040","40405f00407f7f7f0000014040404040","40406c002264647f0000014040404040","40405a001c3f3f7f0000014040404040","40406700153f3f7f0000014040404040","40406700657f7f7f0001014040404040","40406e00657f7f7f0001014040404040","40407c005f3f3f7f0000014040404040","40406a006e3f3f7f0001014040404040","40405800405f5f7f0000014040404040","40406b00685f5f7f0000014040404040","40406000685f5f7f0000014040404040","40406100157f7f7f0000014040404040","40406b00227f7f7f0000014040404040","40407f02195f5f7f0000014040404040","40407f02197f7f7f0000014040404040","40406a00533f3f7f0000014040404040","40407b00697f7f7f0000014040404040","40404400407f7f7f0000014040404040","40404f00407f7f000001014040404040","40404b00407f7f000000014040404040","40407f00407f7f000000014040404040","40406600402020000000014040404040","40407f00402020000000014040404040","40407b00407f7f000000014040404040","40407b00187f7f7f0000014040404040","40407f00277f7f7f0000014040404040","40407500347f7f7f0000014040404040","40407900407f7f7f0000014040404040","40407e00537f7f7f0000014040404040","40407c005f7f7f7f0000014040404040","40406f004020207f0000014040404040","404077004020207f0000014040404040","40407700407f7f7f0000014040404040","40407b00537f7f7f0000014040404040","40406400407f7f7f0001014040404040","40407200407f7f7f0000014040404040","40407b004020207f0000014040404040","40407a004020207f0000014040404040","40406b00407f7f7f0000014040404040","40406600407f7f7f0000014040404040","40405c00187f7f7f0000014040404040","40405e00277f7f7f0000014040404040","40406100347f7f7f0000014040404040","40406600537f7f7f0000014040404040","40406100657f7f7f0000014040404040","40405904157f7f7f0000014040404040","40405e04227f7f7f0000014040404040","40407800407f7f7f0000014040404040","40407f00187f7f7f0000014040404040","40406c014d20207f0000014040404040","40407000277f7f7f0000014040404040","40406c00347f7f7f0000014040404040","40407000407f7f7f0000014040404040","40406d00537f7f7f0000014040404040","40406d00457f7f7f0000014040404040","40406d00657f7f7f0000014040404040","40405900277f7f7f0000014040404040","40407300405f5f7f0000014040404040","40406000153f3f7f0000014040404040","404078004020207f0000014040404040","40407100187f7f7f0000014040404040","40407a00277f7f7f0000014040404040","40407000347f7f7f0000014040404040","40406e00537f7f7f0000014040404040","40405500407f7f7f0000014040404040","404075004020207f0000014040404040","40405400407f7f7f0000014040404040","40404a00407f7f7f0000014040404040","40407f00347f7f7f0000014040404040","40407800537f7f7f0000014040404040","40407a00687f7f7f0000014040404040","40404f00407f7f7f0000014040404040","40407c00227f7f7f0000014040404040","40406a002e7f7f7f0000014040404040","40407f00407f7f7f0001014040404040"];
export const KIT_SETUPS = {
  "127/0": "0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 7 19 7 20 21 22 7 23 24 25 26 27 28 29 30 10 31 32 33 34 35 36 37 7 38 3 39 40 41 42 43 44 45 46 47 48 48 49 50 51 52 53 54 55 56 57 58 59 60 61 62 63 64 - - - - - - -",
  "127/1": "0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 65 17 66 7 19 67 68 69 22 67 23 70 25 26 27 28 29 30 10 31 32 33 34 35 36 37 7 38 3 39 40 41 42 43 44 45 46 47 48 48 49 50 51 52 53 54 55 56 57 58 59 60 61 62 63 64 - - - - - - -",
  "127/8": "0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 7 19 7 20 21 22 7 23 24 71 26 72 28 73 30 74 75 32 76 34 35 36 37 7 38 3 39 40 41 42 43 44 45 46 47 48 48 49 50 51 52 53 54 55 56 57 58 59 60 61 62 63 64 - - - - - - -",
  "127/16": "0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 74 7 77 7 21 78 22 23 23 79 71 26 72 28 73 30 74 80 32 76 34 35 36 37 7 38 3 39 40 41 42 43 44 45 46 47 48 48 49 50 51 52 53 54 55 56 57 58 59 60 61 62 63 64 - - - - - - -",
  "127/24": "0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 81 16 17 82 7 83 7 21 84 22 85 23 86 87 26 88 28 89 30 22 90 32 91 34 35 36 37 7 38 3 39 40 41 42 43 44 45 46 47 48 48 49 50 51 52 53 54 55 56 57 92 93 60 61 62 63 64 - - - - - - -",
  "127/25": "0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 81 16 17 94 7 77 7 83 21 7 85 23 86 95 96 97 26 98 30 99 100 101 102 34 35 36 37 7 38 3 39 40 41 42 103 44 104 46 47 48 48 49 105 51 52 53 54 55 56 57 92 93 60 61 62 63 64 - - - - - - -",
  "127/32": "0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 7 19 7 20 106 22 7 23 24 107 26 108 28 109 30 7 110 32 33 34 35 36 37 7 38 3 39 40 41 42 43 44 45 46 47 48 48 49 50 51 52 53 54 55 56 57 58 59 60 61 62 63 64 - - - - - - -",
  "127/40": "0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 111 7 19 7 20 112 22 113 23 114 95 26 72 28 115 30 7 116 32 117 34 35 36 37 7 38 3 39 40 41 42 43 44 45 46 47 48 48 49 50 51 52 53 54 55 56 57 58 59 60 61 62 63 64 - - - - - - -",
  "127/48": "0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 7 19 7 21 21 22 118 23 118 25 26 27 28 29 30 10 31 24 33 119 35 36 37 7 38 3 39 120 41 42 43 44 45 46 47 48 48 49 50 51 52 53 54 55 56 57 58 59 60 61 62 63 64 - - - - - - -",
  "126/0": "7 7 7 7 7 7 7 7 7 7 7 7 7 7 7 7 7 7 7 7 7 7 7 121 121 121 121 121 121 7 7 7 7 7 7 7 7 7 7 121 7 7 7 7 7 7 7 7 7 7 7 7 7 7 7 121 121 121 121 121 121 7 7 7 7 7 7 7 7 7 7 121 121 121 121 121 121 121 121",
  "126/1": "7 7 7 7 7 7 7 7 7 7 7 7 7 7 7 7 7 7 7 7 7 7 7 121 121 121 121 121 121 121 7 7 7 7 7 7 7 7 7 121 121 121 121 121 121 121 121 121 121 121 7 7 7 7 7 121 121 121 121 121 121 7 7 7 7 7 7 7 7 7 7 121 121 121 121 7 7 7 7",
};
/** The value text lists (TEXTS) by what they hold, for the parameters the unit has no screen for. */
export const LIST = {"diffusion":1,"initDelay":2,"hpf":3,"lpf":4,"damp":10,"signed":7,"dryWet":9,"eqLow":16,"gain":17,"eqMid":19,"width":20,"eqHigh":21,"plain":6};
/** What a drum table line can replace besides single notes (values 128 up). */
export const DRUM_GROUPS = ["All Perc.","All Drum Kit","All Snare","All Kick","All Brush Snare","All Tom","All Hi-Hat","All Ride Sym.","All Crash Sym.","Congas&Bongos","All Shakers","No Snare","No Kick","No Brush Snare","No Tom","No Hi-Hat","No Ride Sym.","No Crash Sym.","No Congas&Bongos","No Shakers"];
/** Groove templates 1-100. */
export const GROOVES = "32Quantize|24Quantize|16Quantize|16+24Quant|12Quantize|08Quantize|08+12Quant|06Quantize|04Quantize|32 Swing|24>16+12|24>16+12of|24 Drunk|24 Sambody|24Shfflin1|24Shfflin2|16AccntDwn|16AccentUp|16AcidJazz|16 Baion|16BaionBmb|16Batucada|16beatRock|16 Bomba|16 Caixa|16 Cuban|16 Drunk|16 Dun-Dun|16GetFunky|16Guaguanc|16 HipHop|16 House|16 Jungle|16 Late 2|16 Late2&4|16 Late234|16 Later|16LatinRck|16Overeasy|16 Push1&3|16 Push2&4|16 Push234|16 PushAll|16 Rap|16Repiniqu|16Roadhous|16 Robot|16Rustaman|16 Samba|16 UpSamba|16SlipBeat|16 Swing|16Swing+24|16LiteSwn1|16LiteSwn2|16MidSwing|16HevySwng|16FullSwng|16 Tardy|16 WayBack|16 Zydeco|12>8+6|12>8+6 ofs|12 Ashanti|12AshntRev|12 Drunk|12 Ju-Ju|12Ju-JuRev|12Shfflin1|12Shfflin2|12Shfflin3|08'70Disco|08AccntDwn|08AccentUp|08 Charlie|08 Drunk|08 Late1&3|08 Late2|08 Late2&3|08 Late2&4|08 Late234|08 Push 1|08 Push 3|08 Push1&3|08 Push2&4|08 Push234|08 PushAll|08PushStrg|08 Swing|08Swing+12|08 HardBop|08 Bebop|08 UpSwing|08MidSwing|08SlowSwng|08JzBallad|08 WayBack|06>4+3|06>4+3 ofs|04 Swing".split('|');
