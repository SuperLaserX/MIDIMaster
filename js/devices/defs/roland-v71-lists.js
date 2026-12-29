// Roland V71: names from its Data List (eng03, pages 6-24 and 67-117) over the numbers of the MIDI document. Hand-kept; roland-v71-data.js is the generated address map.
// The Data List prints no stored values. The bus effects are those of Roland's ZEN-Core engine in the same order, and the V71 lists the same settings with the same ranges (compared one by one,
// docs/devices/roland-v71.md), so their tables are taken from zencore-data.js. Two effects of the V71's own, and V-Edit, compressors, room and reverb, stay numbered: names for a note only.
import { MFX, TEXTS } from './zencore-data.js';

/** The built-in instruments 0-245 (pages 109-110). Expansions (pages 111-117) and user samples count on their own; which bank numbers they have is not printed. */
export const INSTRUMENTS = [
  `OFF|TM SL Maple K|TM SL MtOff K|TM SL Jazz K|TM SL Jz MltB K|TM SC Mpl Jazz K|TM SC Bubinga K|Gr USC Maple K|Gr CD Maple K|Ld VL Acrylic K|DW 90'CS Maple K|NC SCP Maple K|Bd Jarrah K|So PL Maple K|So PL Jazz K|So Sig Bubinga K|`,
  'YH RC Birch K|YH RT Mahogany1K|YH RT Mahogany2K|Mx VT Maple 1 K|Mx VT Maple 2 K|Mx VT Maple 3 K|Close Mic 22" K|Plugged Kick 1|Plugged Kick 2|Plugged Kick 3|Tight Kick 1|Tight Kick 2|Tight Kick 3|Meat Kick|Hard Attack Kick|',
  'Power & Low K|SubSharpness K|Metal & Low K|InYourFace K|DW Concrete S|DW Concrete SR|Pl MapleShell S|Pl MapleShell SR|Gr BH Poplar S|Gr BH Poplar SR|Ld BB Brass S|Ld BB Brass SR|Gr Silver Mpl S|Gr Silver Mpl SR|DW CS Maple S|',
  `DW CS Maple SR|Mx Piccolo S|Mx Piccolo SR|Gr 50'Maple S|Gr 50'Maple SR|Cp MapleBirch S|Cp MapleBirch SR|YH 80'Maple S|YH 80'Maple SR|DW Pure Steel S|DW Pure Steel SR|DW Concrete X|Pl MapleShell X|Gr BH Poplar X|Ld BB Brass X|`,
  `Gr Silver Mpl X|DW CS Maple X|Mx Piccolo X|Gr 50'Maple X|Cp MapleBirch X|YH 80'Maple X|DW Pure Steel X|Plugged Snare 1|Plugged Snare 2|Plugged Snare 3|Plugged Snare 4|Plugged Snare 5|Plugged Snare 6|Custom Wood S|Custom Wood SR|`,
  'Power Amb S|Power Amb SR|Fat Comp 1 S|Fat Comp 1 SR|Fat Comp 2 S|Fat Comp 2 SR|Power Fat S|Power Fat SR|Power Buzz 1 S|Power Buzz 1 SR|Power Buzz 2 S|Power Buzz 2 SR|Proc Op Metal S|Proc Op Metal SR|Gr USC Maple T1|',
  'Gr USC Maple T1R|Gr USC Maple T2|Gr USC Maple T2R|Gr USC Maple T3|Gr USC Maple T3R|Gr USC Maple T4|Gr USC Maple T4R|Gr USC Maple T5|Gr USC Maple T5R|Gr USC Maple T6|Gr USC Maple T6R|Ld VLAcrylic T1|Ld VLAcrylic T1R|Ld VLAcrylic T2|',
  'Ld VLAcrylic T2R|Ld VLAcrylic T3|Ld VLAcrylic T3R|Ld VLAcrylic T4|Ld VLAcrylic T4R|Ld VLAcrylic T5|Ld VLAcrylic T5R|So PL Maple T1|So PL Maple T1R|So PL Maple T2|So PL Maple T2R|So PL Maple T3|So PL Maple T3R|So PL Maple T4|',
  'So PL Maple T4R|So PL Maple T5|So PL Maple T5R|YH Mahogany T1|YH Mahogany T1R|YH Mahogany T2|YH Mahogany T2R|YH Mahogany T3|YH Mahogany T3R|YH Mahogany T4|YH Mahogany T4R|TM Gong Drum|Plugged Tom 1 T1|Plugged Tom 1 T2|',
  'Plugged Tom 1 T3|Plugged Tom 1 T4|Plugged Tom 2 T1|Plugged Tom 2 T2|Plugged Tom 2 T3|Plugged Tom 3 T1|Plugged Tom 3 T2|Plugged Tom 3 T3|Plugged Tom 4 T1|Plugged Tom 4 T2|Mn BzTradMed HH|Mn BzTradMed HHE|Zd K&A-DB HH|Zd K&A-DB HHE|',
  'Zd KC D HH|Zd KC D HHE|Ps 602 HH|Ps 602 HHE|Sb HX HH|Sb HX HHE|Zd AC HH|Zd AC HHE|Mn BzTradMed Rd|Mn BzTradMed RdE|Mn BzTradMed RdB|Zd KC H Rd|Zd KC H RdE|Zd KC H RdB|Zd KC D Rd|Zd KC D RdE|Zd KC D RdB|Zd K Jazz Rd|Zd K Jazz RdE|',
  'Zd K Jazz RdB|Zd AC Rd|Zd AC RdE|Zd AC RdB|Sb HX Rd|Sb HX RdE|Sb HX RdB|Mn Bz Dry Rd|Mn Bz Dry RdE|Mn Bz Dry RdB|Mn BzTrd MT1 Cr|Mn BzTrd MT1 CrE|Mn BzTrd MT2 Cr|Mn BzTrd MT2 CrE|Zd AThin 1 Cr|Zd AThin 1 CrE|Zd AThin 2 Cr|',
  'Zd AThin 2 CrE|Zd AC Pjt 1 Cr|Zd AC Pjt 1 CrE|Zd AC Pjt 2 Cr|Zd AC Pjt 2 CrE|Zd KHybd 1 Cr|Zd KHybd 1 CrE|Zd KHybd 2 Cr|Zd KHybd 2 CrE|Zd KHybd 3 Cr|Zd KHybd 3 CrE|Zd KC D-Thin1Cr|Zd KC D-Thin1CrE|Zd KC D-Thin2Cr|Zd KC D-Thin2CrE|',
  'Mn Bz DTrash1Cr|Mn Bz DTrash1CrE|Mn Bz DTrash2Cr|Mn Bz DTrash2CrE|Zd AC Cr|Zd AC CrE|Sb HX Cr|Sb HX CrE|Mn Bz Trad Ch|Mn Bz Trad ChE|Zd C-B 1 Ch|Zd C-B 1 ChE|Zd C-B 2 Ch|Zd C-B 2 ChE|Mn Bz Dual Sp|Mn Bz Dual SpE|Ib Agp Sp|',
  'Ib Agp SpE|Ps Pxrs Sp|Ps Pxrs SpE|Zd APeperThinSp|Zd APeperThinSpE|Mn+Zd Stacked1|Mn+Zd Stacked1 E|Mn+Zd Stacked2|Mn+Zd Stacked2 E|Sb NoiseChop Sp|Sb NoiseChop SpE|Trad Gong|Cowbell Tip|Cowbell|ChaCha Bell Tip|ChaCha Bell|',
  'Jam Block|Tambourine|Shaker Down|Shaker Up|Clap|Kick Low Freq 1|Kick Low Freq 2|Kick Low Freq 3|Kick Low Freq 4|Attack 1|Attack 2|Attack 3|Attack 4|Attack 5|For Pad Check',
].join('').split('|');
const GROUPS = [[0, 'OFF'], [1, 'KICK'], [23, 'KICK OTHERS'], [35, 'SNARE'], [57, 'CROSS STICK'], [68, 'SNARE OTHERS'], [90, 'TOM'], [131, 'TOM OTHERS'], [143, 'HI-HAT'], [155, 'RIDE'], [176, 'CRASH'], [206, 'CHINA'], [212, 'SPLASH'], [220, 'STACKED CYMBAL'], [226, 'BELL/CHIME/GONG'], [227, 'BLOCK/COWBELL'], [232, 'PERCUSSION'], [235, 'CLAP'], [236, 'ELEMENTS']];
/** The instrument group of a built-in instrument. */
export const groupOf = (i) => (i < INSTRUMENTS.length ? GROUPS.findLast(([first]) => first <= i)[1] : null);
const LIST = INSTRUMENTS.map((n, i) => [i, `${i} ${n}`]);
/** The list for a stored number, with that number itself when it is past the built-in ones. */
export const instrumentList = (v) => (v < LIST.length ? LIST : [...LIST, [v, String(v)]]);

// ------------------------------------------------------------------ bus effects
const DRUM_SATURATOR = 43, FETCOMP_78 = 49;
/** Types 1-94 of the V71 as types of the ZEN-Core engine: the order in which other ZEN-Core units list them. null: the V71's own. */
const ENGINE = [1, 77, 2, 3, 4, 5, 88, 6, 7, 92, 8, 9, 11, 12, 13, 90, 14, 15, 16, 24, 73, 25, 23, 26, 27, 28, 72, 74, 87, 17, 18, 19, 20, 21, 22, 29, 30, 31, 86, 79, 89, 84, null, 85, 32, 81, 10, 33, null, 78, 34, 35, 76, 36, 37, 38, 75, 39, 40, 41, 42, 43, 44, 80, 83, 45, 46, 91, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 93];
/** Settings of a bus effect type: [name, text, lowest, highest] for each number, [] for THRU, null for a type whose numbers are not known. */
export function fxRows(type) {
  if (type === 0) return [];
  const m = MFX[ENGINE[type - 1]];
  return m ? m[2].map((r) => (r[0] === 'Bit Down' ? ['Bit Down', '0~18', 0, 18] : r)) : null; // (Bit Down: 0-20 in the engine, 0-18 on the V71)
}
export const fxText = (t) => (typeof t === 'number' ? TEXTS[t] : t);

// ------------------------------------------------------------------ names whose numbers are not known
const FET = 'Compression, Input Level, Output Level, Attack, Release, Ratio Mode, Balance';
const OWN_FX = { [DRUM_SATURATOR]: 'Saturator Gain, Saturator Drive, Saturator Level, Comp Depth, Comp Level, Hi Gain, Level', [FETCOMP_78]: 'Comp Sw, In Level L, In Level R, Out Level L, Out Level R, Stereo Link Sw, Attack, Release, Ratio Mode' };
const PAD_COMP = ['Threshold, Gain, Attack, Release, Ratio, Knee, Balance', FET];
const KIT_COMP = ['Balance, Split Freq, then Threshold, Gain, Attack, Release, Ratio and Knee for the high and for the low band', FET];
const ROOM = ['Place, Distance, Time', 'Input Gain, Character, Time, Attack Time, HF Damp Freq, HF Damp, Pre Delay, Spread, Gate Switch, Gate Threshold, Gate Hold Time, Gate Release Time'];
const EQ3 = 'EQ Low Freq, EQ Low Gain, EQ Mid Freq, EQ Mid Gain, EQ Mid Q, EQ Hi Freq, EQ Hi Gain, EQ Hi Q';
const REVERB = ['Reverb Type, Pre Delay, Time, Density, Diffusion, LF Damp, HF Damp, Spread, Tone', 'Type, Room Size, Room Shape, Wall Type, Mic Position', 'Pre Delay, Time, Pre LPF, Pre HPF, PreLoop LPF, Diffusion, HF Damp Freq, HF Damp Ratio',
  `Selection, Pre Delay, Time, HF Damp, Density, Attack Gain, Attack Time, ER Density, ER Level, ${EQ3}`, `Pre Delay, Reverb Time, Gate Time, ${EQ3}`, 'Type, Time, HF Damp, Delay Feedback', 'Depth, Time, Pre LPF, Pre HPF, Peaking Freq, Peaking Gain, Peaking Q, HF Damp, LF Damp'];
const SNARE = 'Tuning, Muffling, Head Type, Shell Depth, Overtone, Mic Distance, Strainer Adjust, Wire Type, Wire Level', HAT = 'Size, Thickness, Fixed', CYMBAL = 'Size, Thickness, Muffling, Sizzle Type, Sizzle Amount, Low Cut';
const V_EDIT = {
  KICK: 'Tuning, Muffling, Head Type, Shell Depth, Beater Type, Mic Distance, Mic Size', SNARE, 'CROSS STICK': 'Tuning, Muffling, Strainer Adjust, Wire Type, Wire Level', TOM: 'Tuning, Muffling, Head Type, Shell Depth, Mic Distance',
  'HI-HAT': HAT, 'HI-HAT OTHERS': HAT, 'HI-HAT ELEC': HAT, RIDE: CYMBAL, CRASH: CYMBAL, CHINA: CYMBAL, SPLASH: CYMBAL, 'STACKED CYMBAL': CYMBAL,
};
const say = (names) => (names ? `On the V71: ${names}. Which number belongs to which is not known.` : 'Roland\'s documents only number these settings.');
export const notes = {
  fx: (type) => (OWN_FX[type] ? say(OWN_FX[type]) : ''), padComp: (type) => say(PAD_COMP[type]), kitComp: (type) => say(KIT_COMP[type]), room: (type) => say(ROOM[type]), reverb: (type) => say(REVERB[type]),
  /** group: of a built-in instrument, null: not known */
  vedit: (group) => say(group === 'OFF' ? null : group ? V_EDIT[group] ?? 'Pitch, Muffling' : null),
};
