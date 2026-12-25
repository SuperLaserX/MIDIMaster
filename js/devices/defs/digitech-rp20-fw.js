// DigiTech RP-20 (OS 1.50): names, value texts, modules and preset places, taken from the OS image by re/fx/digitech-rp20/gen.py (not in
// git); see docs/devices/digitech-rp20.md. No program or preset values.
// TYPES: value texts of the parameter types that the Studio Quad and Studio 400 do not have (the others: digitech-studio-fw.js);
// TIMES: the longest time in ms by the type of a time's low byte.
export const TYPES = {
  '80': 'Off|On',
  '8a': '0:128:1:0:',
  '93': '-50:101:1:0:%',
  '98': '-72:5:12:0:|-23:48:1:0:',
  '15~': '2Spr 7" 2Sec|2SprngSplash|2Spr14" 1Sec|2Spr14" 2Sec|3Spr14" 1Sec|3Spr14" 2Sec|3Spr14" 3Sec|3SprngSplash|Rattle&Boing|Dark Spring',
};
export const TIMES = { 88: 2000, e4: 10000, e7: 1000, e9: 1000, eb: 2500, ed: 5000, ef: 1000, f1: 2000, f3: 5000 };
// MODULES: [name, the OS's own number, its presets, its parameters after On/Off, Algorithm and Preset (type and name)]; PRESET_AT: where the
// values of each module's first preset stand in the OS
export const MODULES = [
  ['Thru Module', 126, 'Center|All Left|All Right', '83Lvl|84Pan'],
  ['Dual Cho', 31, 'Medium|Shallow|MildNWide|MediumWell|DeepDepth|MaxDepth|Shimmery|SloVibrato|FstVibrato', 'a4Fx:Lvl|d4Dry:Lvl|d5Balance|9cSpeed|9dDepth|10WvFrm|9bDlyA|9bDlyB|8cOutA|8dPanA|8cOutB|8dPanB'],
  ['Dual Fla', 71, 'HiSweep70%|HiSweep30%|LoSweep70%|LoSweep30%|Throaty|Nasally|Gonzo|IntenseL|IntenseR|FlaChorus1|FlaChorus2', 'a4Fx:Lvl|d4Dry:Lvl|d5Balance|9cSpeed|9dDepth|9fFdBck|10WvFrm|9bDlyA|9bDlyB|8cOutA|8dPanA|8cOutB|8dPanB'],
  ['Dual Pha', 75, 'Mild Fast|Mild Slow|ShallowFst|ShallowSlo|Medium|Deep|Shimmery|PhaChorus|Psychedelc', 'a4FX:Lvl|d4Dry:Lvl|d5Balance|9cSpeed|8bDepth|e1FdBck|10WvFrm|8cOutA|8dPanA|8cOutB|8dPanB'],
  ['Pedl Pha', 74, 'Mild|Deep', 'a4FX:Lvl|d4Dry:Lvl|d5Balance|8aPedal|8bDepth|e1FdBck|8cOutA|8dPanA|8cOutB|8dPanB'],
  ['St Tremolo', 80, 'DeepSlow|DeepMedium|Deep Fast|Mild Slow|MildMedium|Mild Fast', '87Level|9cSpeed|99Depth|10WvFrm'],
  ['Auto Pan', 81, 'Wide Slow|WideMedium|Wide Fast|NarrowSlow|NarrowMed|NarrowFast', '87Level|9cSpeed|99Depth|10WvFrm'],
  ['Delay', 18, '1sec/20%|500ms/20%|CombFilter|Doubling1|Doubling2|Slapback|SlapRight|MaxRepeats', 'a2Fx:Lvl|d4Dry:Lvl|d5Balance|f0|efDelay Time|d6FdBck|d2TapIt|83Out|84Pan'],
  ['Dual Delay', 19, 'PingPong|CombFilter|Doubling|Slapback|DoubleSlap|RoundNRnd|Hard2Tap|ThickTaps', 'a2Fx:Lvl|d4Dry:Lvl|d5Balance|f0|efDelay Time|d6FdBck|d2TapIt|d3DlyA|d3DlyB|83OutA|84PanA|83OutB|84PanB'],
  ['Long Delay', 5, '500ms/30%|1sec/20%|2sec/20%|1sec/50%|2sec/50%|Slapback|MaxRepeats', 'a2Fx:Lvl|d4Dry:Lvl|d5Balance|89|88Delay Time|d6FdBck|d2TapIt|83Out|84Pan'],
  ['Analog Dly', 50, '1sec/25%|TrueAnalog|SoftEcho|Eternity', 'a2Fx:Lvl|d4Dry:Lvl|d5Balance|ea|e9Delay Time|d6FdBck|d2TapIt|d9Smear|e3LPF:|a9Freq|c4Gain|83Out|84Pan'],
  ['Chorus/Dly', 55, 'MedChoEcho|LitChoEcho|MedChoSlap|DeepChoDly|ShimryEcho|ModDly300m|DeepModDly|DlyCho1Sec', '8bFx:Lvl|d4Dry:Lvl|d5Balance|01CRoute:|9cSpeed|9dDepth|10WvFrm|9aC:Dly|e8|e7Delay Time|e1FdBck|d2TapIt|83C:Lvl|84C:Pan|83D:Lvl|84D:Pan'],
  ['Flange/Dly', 56, 'FlaMedD500|FlaLitD300|HeavyFlDly|LoSweepDly|ThroatyDly|DoublGonzo|FlangJelly', '8bFx:Lvl|d4Dry:Lvl|d5Balance|01FRoute:|9cSpeed|9dDepth|9fFdBck|10WvFrm|9aF:Dly|e8|e7Delay Time|e1FdBck|d2TapIt|83F:Lvl|84F:Pan|83D:Lvl|84D:Pan'],
  ['PreDelay', 9, '0ms|30ms|60ms|90ms|120ms|Warm0ms|Warm60ms|Warm120ms|HiPass1|HiPass2|HiPass3|LoPass1|LoPass2', '8bFx:Lvl|d4Dry:Lvl|d5Balance|c3Delay|caFiltr:Type|cbFreq|a4OutL|a4OutR'],
  ['Reverb', 10, 'SmoothHall|Bar`nGrill|OakFloorRm|LiveRoom|FoilPlate|GoldPlate|SmphnyHall|RichChambr|Sanctuary|Arena|CmntGarage|PlutoVerb', '8bFx:Lvl|d4Dry:Lvl|d5Balance|15Type:|d7Decay|d8Density|d8Diffusion|a4OutL|a4OutR'],
  ['Gated Rvrb', 16, '100msGated|200msGated|300msDecay|300msGated|Reverse150|Reverse300|300msPeak', '8bFx:Lvl|d4Dry:Lvl|d5Balance|16Type:|17Time|d9Density|daLowPass|a4OutL|a4OutR'],
  ['Dual Dtn', 44, '+/-5Cents|-5 Cents|+/-10Cents|-12 Cents|Single Dtn', 'a4Fx:Lvl|d4Dry:Lvl|d5Balance|97DtnA|97DtnB|9bDlyA|9bDlyB|8cOutA|8dPanA|8cOutB|8dPanB'],
  ['Stereo Dtn', 49, 'Shallow|Medium|Deep', 'a4Fx:Lvl|d4Dry:Lvl|d5Balance|93Detune|8bOutL|8bOutR'],
  ['Dual Pitch', 40, '5th/OctUp|5thUpOctDn|3rd/5thUp|Min3/5thUp|4th/OctDn|OctUp/Down|OctDownDtn|5ths Down|1&2OctsUp', 'a4Fx:Lvl|d4Dry:Lvl|d5Balance|94ShftA|95DtnA|94ShftB|95DtnB|8cOutA|8dPanA|8cOutB|8dPanB'],
  ['St Pitch', 39, '5thUp|Min3rd Up|Maj3rd Up|Octave Up|4th Down|OctaveDown|2 OctsDown', '8bFx:Lvl|d4Dry:Lvl|d5Balance|94Shft|95Dtn|a4OutL|a4OutR'],
  ['Auto Wah', 61, 'Low Sens|High Sens', '87Level|8bSensitivity'],
  ['GEQ8', 63, 'Flat|LowPump|Sizzle|Smiley|InvrtPhase', 'c5Level|c7Phase|e080Hz|e0160Hz|e0315Hz|e0630Hz|e01.25k|e02.5k|e05.0k|e010.0k'],
  ['St PEQ3', 68, 'Flat|LowBoost|Smiley|PhasInvrtL|PhasInvrtR|SmlBoost|LowNudge|60HzNotch', 'a6Level|c6PhaseL|c6PhaseR|a7Band1 Freq|a8Width|cfLevel|a7Band2 Freq|a8Width|cfLevel|d0Band3 Freq|d1Width|cfLevel'],
  ['PEQ6', 69, 'Flat|LowBoost|Smiley|60HzNotch|InvrtPhase', 'c5Level|c6PhaseInv|a9LoShlv Freq|cfLevel|a7Band1 Freq|a8Width|cfLevel|a7Band2 Freq|a8Width|cfLevel|d0Band3 Freq|d1Width|cfLevel|d0Band4 Freq|d1Width|cfLevel|c9HiShlv Freq|cfLevel'],
  ['Quad Cho', 32, 'Medium|MildNWide|MediumWell|Thick|Deep Depth|Deep|Max Depth|Shimmery|SloVibrato|FstVibrato', 'a4Fx:Lvl|d4Dry:Lvl|d5Balance|9cSpeed|9dDepth|10WvFrm|9bDlyA|9bDlyB|9bDlyC|9bDlyD|8cOutA|8dPanA|8cOutB|8dPanB|8cOutC|8dPanC|8cOutD|8dPanD'],
  ['RotarySpkr', 48, 'FastLeslie|Slo Leslie|Med Leslie|GuitarOrgn', 'a4Fx:Lvl|d4Dry:Lvl|d5Balance|b1Mode|beSpread|8bH:Lvl|8bR:Lvl|c0Horn|acHorn Speed|aeHorn Depth|b0Horn Doplr|bfHorn|abHorn Speed|adHorn Depth|afHorn Doplr|c0Rotr|acRotr Speed|aeRotr Depth|bfRotr|abRotr Speed|adRotr Depth|aaXOver|b2Accel Horn|b2Accel Rotor'],
  ['Delay', 20, '2sec/15%|1sec/15%|CombFilter|Doubling|Slapback|SlapRight|500ms/30%|1sec/30%|2sec/30%|MaxRepeats', 'a2Fx:Lvl|d4Dry:Lvl|d5Balance|f2|f1Delay Time|d6FdBck|d2TapIt|83Out|84Pan'],
  ['Dual Delay', 21, 'PingPong1|PingPong2|Doubling|Slapback|Hard2Tap|RoundNRnd|SlapEcho|RoomDelay', 'a2Fx:Lvl|d4Dry:Lvl|d5Balance|f2|f1Delay Time|d6FdBck|d2TapIt|d3DlyA|d3DlyB|83OutA|84PanA|83OutB|84PanB'],
  ['Quad Delay', 22, 'RoundNRnd|SynchroTap|RtoLPanTap|PingPong|400msThick|HorseTrot|BoBopBeDoo|Shav&Hrcut', 'a2Fx:Lvl|d4Dry:Lvl|d5Balance|f2|f1Delay Time|d6FdBck|d2TapIt|d3DlyA|d3DlyB|d3DlyC|d3DlyD|83OutA|84PanA|83OutB|84PanB|83OutC|84PanC|83OutD|84PanD'],
  ['Stereo Dly', 23, '1sec/20%|500ms/20%|370msEcho|500ms/50%|1sec/50%|MaxRepeats', 'a2Fx:Lvl|d4Dry:Lvl|d5Balance|f0|efDelay Time|d6FdBck|d2TapIt|a4OutL|a4OutR'],
  ['StDual Dly', 24, 'PingPong|RoundNRnd|Hard2Tap|ThickTaps', 'a2Fx:Lvl|d4Dry:Lvl|d5Balance|f0|efDelay Time|d6FdBck|d2TapIt|d3DlyA|d3DlyB|a4OutLA|a4OutLB|a4OutRA|a4OutRB'],
  ['Long Delay', 6, '500ms/30%|1sec/20%|2.5sec/15%|2.5sec/30%|5sec/15%|5sec/30%|Slapback|MaxRepeats', 'a2Fx:Lvl|d4Dry:Lvl|d5Balance|f4|f3Delay Time|d6FdBck|d2TapIt|83Out|84Pan'],
  ['Analog Dly', 52, '2 Second|TrueAnalog|.500ms|1 Second|SoftEcho|Eternity', 'a2Fx:Lvl|d4Dry:Lvl|d5Balance|ec|ebDelay Time|d6FdBck|d2TapIt|d9Smear|e3LPF:|a9Freq|c4Gain|83Out|84Pan'],
  ['StAlog Dly', 51, '1 Second|SoftEcho|Eternity', 'a2Fx:Lvl|d4Dry:Lvl|d5Balance|ea|e9Delay Time|d6FdBck|d2TapIt|d9Smear|e3LPF:|a9Freq|c4Gain|a4OutL|a4OutR'],
  ['Reverse', 78, 'Standard|Long Trip|One Note|Duet', '8bFx:Lvl|d4Dry:Lvl|d5Balance|ecReverse Time|ebReverse Time'],
  ['Time Warp', 57, 'Standard|Slow Mo|Whammy|Shadow', '8bFx:Lvl|8bDry:Lvl|8bAmnt|ec|ebWarp Time|8bOutL|8bOutR'],
  ['Sampler', 62, '2.5S Smplr|80bpm 3/4|90bpm 3/4|100bpm 3/4|100bpm 4/4|110bpm 3/4|110bpm 4/4|120bpm 3/4|120bpm 4/4', '80Loop|80OvrDub|80RecPb|80Trig|ec|ebStart Time|ec|ebEnd Time|80AudTrg|8bAudThr|87RecLvl|8bDirect|8bPlyLvl'],
  ['DualReverb', 12, 'BrightHall|LngDrkHall|ConcrtHall|MiniHall|FlatChambr|WarmChambr|BigCathdrl|SmlCathdrl|GoldPlate|ThinPlate|LivePlate|StudioAmb|StudioRoom|WoodRoom|FlutterRvb|VeryThin|CementRoom|HugeArena', '8bFx:Lvl|d4Dry:Lvl|d5Balance|d9Density|d8Diffusn|02Dispersn|caX-Over:Type|cbFrequency|00Prim X-Over|00Secd X-Over|02Prim Damp|02Secd Damp|dePrim Decay|0cPrim Size|0aPrim Reflctn|deSecd Decay|0cSecd Size|0aSecd Reflctn|a4Prim OutL|a4Prim OutR|a4Secd OutL|a4Secd OutR'],
  ['St Reverb', 11, 'SmoothHall|Bar`nGrill|OakFloorRm|VocalRevrb|FoilPlate|GoldPlate|SmphnyHall|RichChambr|Sanctuary|SaltPalace|CmntGarage|PlutoVerb|VocalAir', '8bFx:Lvl|d4Dry:Lvl|d5Balance|15Type:|d7Decay|d8Density|d8Diffusion|bbBlend|baOutL|baOutR'],
  ['SpringTank', 8, 'ShortDecay|Long Decay|Wet Spring|SurfSplash|Ratl&Boing', '15~Type:|8bLevel'],
  ['Quad Dtn', 46, 'Wide|Shallow|Medium|Deep', 'a4Fx:Lvl|d4Dry:Lvl|d5Balance|97DetnA|97DetnB|97DetnC|97DetnD|9bDlyA|9bDlyB|9bDlyC|9bDlyD|8cOutA|8dPanA|8cOutB|8dPanB|8cOutC|8dPanC|8cOutD|8dPanD'],
  ['Quad Pitch', 42, 'Maj Chord|Min Chord|Octs/Dtn|5th/OctDtn|5 Octaves', 'a4Fx:Lvl|d4Dry:Lvl|d5Balance|94ShftA|95DtnA|94ShftB|95DtnB|94ShftC|95DtnC|94ShftD|95DtnD|8cOutA|8dPanA|8cOutB|8dPanB|8cOutC|8dPanC|8cOutD|8dPanD'],
  ['StDual Pch', 41, '5th/OctUp|5thUpOctDn|3rd/5thUp|Min3/5thUp|4th/OctDn|OctUp/Down|OctDownDtn|1&2OctsUp', '8bFx:Lvl|d4Dry:Lvl|d5Balance|94ShftA|95DtnA|94ShftB|95DtnB|a4OutLA|a4OutLB|a4OutRA|a4OutRB'],
  ['GEQ15', 64, 'Flat|LowPump|Sizzle|Smiley|InvrtPhase', 'a6Level|c7Phase|c825Hz|c840Hz|c863Hz|c8100Hz|c8160Hz|c8250Hz|c8400Hz|c8630Hz|c81kHz|c81.6k|c82.5k|c84.0k|c86.3k|c810.0k|c816.0k'],
  ['St GEQ8', 65, 'Flat|LowPump|Sizzle|Smiley|PhasInvrtL', 'a6Level|c7PhaseL|c7PhaseR|c880Hz|c8160Hz|c8315Hz|c8630Hz|c81.25k|c82.5k|c85.0k|c810.0k'],
  ['St PEQ6', 70, 'Flat|LowBoost|Smiley|60HzNotch|PhasInvrtL', 'a6Level|c6PhaseL|c6PhaseR|a9LoShlv Freq|cfLevel|a7Band1 Freq|a8Width|cfLevel|a7Band2 Freq|a8Width|cfLevel|d0Band3 Freq|d1Width|cfLevel|d0Band4 Freq|d1Width|cfLevel|c9HiShlv Freq|cfLevel'],
  ['Smooth Pch', 38, 'ShftDn Oct|ShftDn 4th|ShftDn 2Oc|ShftUp 4th|ShftUp 5th|ShftUp Oct', 'a4Fx:Lvl|d4Dry:Lvl|d5Balance|96Shft|95Dtn|8cOut|8dPan'],
  ['Whammy', 35, 'Octave Up|Octave Dn|2ndMin3rd|2ndMaj3rd', 'a4Fx:Lvl|d4Dry:Lvl|d5Balance|98Min:Shift|98Max:Shift|95Min:Detune|95Max:Detune|8aPedal|8cOut|8dPan'],
  ['Harmony', 37, 'Amaj 3rdUp|Amaj 6thUp|Emin 3rdUp|Emaj 6thDn|Ador 3rdUp|Dmix 3rdUp|Ahar 3rdUp', 'a4Fx:Lvl|d4Dry:Lvl|d5Balance|8fKey:|90Scale:|91Interval:|8cLevel|8dPan'],
  ['Octal Cho', 34, 'Medium|Shallow|Deep Depth|Max Depth|Thick|Shimmery|SpcScrmblr', 'a4Fx:Lvl|d4Dry:Lvl|d5Balance|9cSpeed|9dDepth1|9dDepth2|bcWander Speed|bdWander Depth|9bDlyA|9bDlyB|9bDlyC|9bDlyD|9bDlyE|9bDlyF|9bDlyG|9bDlyH|02Spread'],
  ['Delay', 25, '5sec/15%|2.5sec/15%|1sec/15%|Slapback|300msEcho|400ms/30%|500ms/25%|800ms/20%|1SecEcho|1sec/0%|2.5sec/0%|5sec/0%|MaxRepeats', 'a2Fx:Lvl|d4Dry:Lvl|d5Balance|f4|f3Delay Time|d6FdBck|d2TapIt|83Out|84Pan'],
  ['Dual Delay', 26, 'PingPong|1SecTicToc|Doubling|Slapback|RoundNRnd|Hard2Tap|ThickTaps', 'a2Fx:Lvl|d4Dry:Lvl|d5Balance|f4|f3Delay Time|d6FdBck|d2TapIt|d3DlyA|d3DlyB|83OutA|84PanA|83OutB|84PanB'],
  ['Quad Delay', 27, 'RoundNRnd|SynchroTap|RtoLPanTap|TripleSlow|PingPong|OnTheRise|Shav&Hrcut|HorseTrot', 'a2Fx:Lvl|d4Dry:Lvl|d5Balance|f4|f3Delay Time|d6FdBck|d2TapIt|d3DlyA|d3DlyB|d3DlyC|d3DlyD|83OutA|84PanA|83OutB|84PanB|83OutC|84PanC|83OutD|84PanD'],
  ['Stereo Dly', 28, '2sec/20%|1sec/20%|CombFilter|Doubling|SlapRight|400ms/30%|500ms/30%|600ms/30%|MaxRepeats|1sec/0%|2sec/0%', 'a2Fx:Lvl|d4Dry:Lvl|d5Balance|f2|f1Delay Time|d6FdBck|d2TapIt|a4OutL|a4OutR'],
  ['StDual Dly', 29, 'Skip|SwingPong|PingPong1|PingPong2|DoubleSlap|RoundNRnd|Hard2Tap|ThickEcho', 'a2Fx:Lvl|d4Dry:Lvl|d5Balance|f2|f1Delay Time|d6FdBck|d2TapIt|d3DlyA|d3DlyB|a4OutLA|a4OutLB|a4OutRA|a4OutRB'],
  ['StQuad Dly', 30, 'RoundNRnd|SynchroTap|PingPong|HorseTrot|Shav&Hrcut|Ratatat|Random', 'a2Fx:Lvl|d4Dry:Lvl|d5Balance|f2|f1Delay Time|d6FdBck|d2TapIt|d3DlyA|d3DlyB|d3DlyC|d3DlyD|a4OutLA|a4OutLB|a4OutLC|a4OutLD|a4OutRA|a4OutRB|a4OutRC|a4OutRD'],
  ['Long Delay', 7, '2.5sec/15%|5sec/15%|7.5sec/15%|10sec/15%|2sec/20%|4sec/20%|6sec/30%|10sec/30%|MaxRepeats', 'a2Fx:Lvl|d4Dry:Lvl|d5Balance|e5|e4Delay Time|d6FdBck|d2TapIt|83Out|84Pan'],
  ['Analog Dly', 54, '5sec/25%|TrueAnalog|.500ms|1 Second|2.5Second|SoftEcho|Eternity', 'a2Fx:Lvl|d4Dry:Lvl|d5Balance|ee|edDelay Time|d6FdBck|d2TapIt|d9Smear|e3LPF:|a9Freq|c4Gain|83Out|84Pan'],
  ['StAlog Dly', 53, '2sec/25%|SoftEcho|Eternity', 'a2Fx:Lvl|d4Dry:Lvl|d5Balance|ec|ebDelay Time|d6FdBck|d2TapIt|d9Smear|e3LPF:|a9Freq|c4Gain|a4OutL|a4OutR'],
  ['Reverse', 36, 'Standard|Long Trip|One Note|Duet', '8bFx:Lvl|d4Dry:Lvl|d5Balance|eeReverse Time|edReverse Time'],
  ['Sampler', 59, '5Sec Smplr|60bpm 3/4|60bpm 4/4|80bpm 3/4|80bpm 4/4|100bpm 3/4|100bpm 4/4|120bpm 3/4|120bpm 4/4', '80Loop|80OvrDub|80RecPb|80Trig|ee|edStart Time|ee|edEnd Time|80AudTrg|8bAudThr|87RecLvl|8bDirect|8bPlyLvl'],
  ['St Sampler', 60, '2.5S StSmp|80bpm 3/4|90bpm 3/4|100bpm 3/4|100bpm 4/4|110bpm 3/4|110bpm 4/4|120bpm 3/4|120bpm 4/4', '80Loop|80OvrDub|80RecPb|80Trig|ec|ebStart Time|ec|ebEnd Time|80AudTrg|8bAudThr|87RecLvl|8bDirect|8bPlyLvl'],
  ['StDual Rvb', 13, 'BrightHall|LngDrkHall|ConcrtHall|MiniHall|FlatChambr|WarmChambr|BigCathdrl|SmlCathdrl|GoldPlate|ThinPlate|LivePlate|PercPlate|StudioAmb|StudioRoom|WoodRoom|FlutterRvb|VeryThin|CementRoom|HugeArena', '8bFx:Lvl|d4Dry:Lvl|d5Balance|d8Density|d8Diffusn|02Dispersn|caX-Over:Type|cbFrequency|00Prim X-Over|00Secd X-Over|02Prim Damp|02Secd Damp|dePrim Decay|0cPrim Size|0aPrim Reflctn|deSecd Decay|0cSecd Size|0aSecd Reflctn|bbPrim Blend|baPrim OutL|baPrim OutR|bbSecd Blend|baSecd OutL|baSecd OutR'],
  ['Room Echo', 15, 'WideSlap|LiveSlap|Springy|Stage|Voxy|Synchopate', '8bFx:Lvl|d4Dry:Lvl|d5Balance|c2DlyA|c2DlyB|c2DlyC|c2DlyD|d4OutA|d5BalA|d4OutB|d5BalB|d4OutC|d5BalC|d4OutD|d5BalD|19Shape:|02Spread|d9Diffusn|c3Fdbk:Dly|e2Amount|a4OutL|a4OutR'],
  ['Octal Dtn', 47, 'Wide|Shallow|Medium|Deep', 'a4Fx:Lvl|d4Dry:Lvl|d5Balance|97DetnA|97DetnB|97DetnC|97DetnD|97DetnE|97DetnF|97DetnG|97DetnH|9bDlyA|9bDlyB|9bDlyC|9bDlyD|9bDlyE|9bDlyF|9bDlyG|9bDlyH|02Spread'],
  ['Octal Pch', 43, 'Chord/Det1|Chord/Det2|MinChrdDtn|5ths/Octs', 'a4Fx:Lvl|d4Dry:Lvl|d5Balance|94ShftA|95DetnA|94ShftB|95DetnB|94ShftC|95DetnC|94ShftD|95DetnD|94ShftE|95DetnE|94ShftF|95DetnF|94ShftG|95DetnG|94ShftH|95DetnH|8bOutA|8bOutB|8bOutC|8bOutD|8bOutE|8bOutF|8bOutG|8bOutH|02Spread'],
  ['GEQ31', 67, 'Flat|LowPump|Sizzle|Smiley|InvrtPhase', 'a6Level|c6Phase|c820Hz|c825Hz|c831.5Hz|c840Hz|c850Hz|c863Hz|c880Hz|c8100Hz|c8125Hz|c8160Hz|c8200Hz|c8250Hz|c8315Hz|c8400Hz|c8500Hz|c8630Hz|c8800Hz|c81.0k|c81.25k|c81.6k|c82.0k|c82.5k|c83.15k|c84.0k|c85.0k|c86.3k|c88.0k|c810.0k|c812.5k|c816.0k|c818.0k'],
];
export const PRESET_AT = [391529, 387273, 390850, 391147, 391123, 391402, 391438, 385737, 385825, 383758, 388967, 389312, 389456, 384042, 384172, 385530, 388537, 388943, 388091, 388028, 389895, 390038, 390533, 390645, 387399, 388839, 385945, 386055, 386175, 386343, 386409, 383835, 389072, 389027, 391374, 389589, 389903, 384460, 384304, 384022, 388667, 388312, 388208, 390098, 390193, 390745, 387974, 387828, 387904, 387695, 386469, 386612, 386717, 386885, 387006, 387126, 383923, 389207, 389162, 387876, 389625, 389760, 384892, 385386, 388751, 388417, 390358];
// ALGORITHMS: the modules a quarter, half, three-quarter and full place can hold, in the OS's order
export const ALGORITHMS = [[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23], [0, 1, 24, 2, 3, 4, 25, 5, 6, 26, 27, 28, 29, 30, 31, 32, 33, 11, 12, 34, 35, 36, 13, 14, 37, 38, 15, 39, 16, 40, 17, 18, 41, 19, 42, 20, 21, 43, 44, 22, 23, 45], [0, 1, 24, 2, 3, 4, 25, 5, 6, 26, 27, 28, 29, 30, 31, 32, 33, 11, 12, 34, 35, 36, 13, 14, 37, 38, 15, 39, 16, 40, 17, 46, 18, 41, 19, 42, 47, 48, 20, 21, 43, 44, 22, 23, 45], [0, 1, 24, 49, 2, 3, 4, 25, 5, 6, 50, 51, 52, 53, 54, 55, 56, 57, 58, 11, 12, 59, 35, 60, 61, 13, 14, 37, 62, 38, 15, 39, 63, 16, 40, 17, 64, 46, 18, 41, 65, 19, 42, 47, 48, 20, 21, 43, 66, 44, 22, 23, 45]];
// PREAMP: for each preamp module with presets: [module, its presets, where the first one stands]
export const PREAMP_PRESETS = {
  0: { at: 391541, names: 'Light 1|Light 2|Medium 1|Medium 2|Heavy|MaxSustain' },
  2: { at: 391577, names: 'WarmClean1|WarmClean2|WarmClean3|BrightCln1|BrightCln2|BrightCln3|Dirty 1|Dirty 2|Dirty 3|SatTube 1|SatTube 2|SatTube 3' },
  3: { at: 391673, names: 'Lo Boost 1|Lo Boost 2|Mid Cut1|Mid Cut2|Mid Scoop1|Mid Scoop2|Mid Boost1|Mid Boost2|HiLo Boost|Hi Boost 1|Hi Boost 2|Hi Boost 3|Warm|Dark|Honky|Quack|Smiley|Notchy|Full Body|Nosey|Punch|4X12 Cab' },
  4: { at: 391981, names: 'Punchy|Max Crnch|Hi Gain|Low Fuzz|Med Fuzz|"The" Fuzz|OverDrive1|OverDrive2|Chunk 1|Chunk 2|Warm Sus 1|Warm Sus 2|Warm Sus 3' },
  5: { at: 392085, names: 'Lo Boost 1|Lo Boost 2|Mid Cut1|Mid Cut2|Mid Scoop1|Mid Scoop2|Mid Boost1|Mid Boost2|HiLo Boost|Hi Boost 1|Hi Boost 2|Hi Boost 3|Warm|Dark|Honky|Quack|Smiley|Notchy|Full Body|Nosey|Punch|4X12 Cab' },
  6: { at: 392393, names: 'Low Thresh|Med Thresh|HighThresh|SlowSwell1|SlowSwell1|FastSwell2' },
};
// whole preamp settings: 78 bytes each from this address
export const PREAMPS = { at: 395874, names: 'Bright Rhythm|Blues Lead|Rockit Man|Clean Combo 1|Clean Combo 2|Clean Spank|Clean Squawk|British Stack|American Stack|Dirty Combo|Fusion|Singing Lead|Fuzzy Face|Daddy\'s Tone|Double Overdrive|High Gain|Sweet Tube|Big Honk|Power 1|Power 2|Beefy|Dyno Drive|Thick Blue|Solo 1|Solo 2|Clean Comp|Klean Krunch|T:Dirty-D:Clean' };
