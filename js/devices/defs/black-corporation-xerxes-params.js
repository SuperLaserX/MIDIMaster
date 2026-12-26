// Black Corporation Xerxes, OS 1.1.1: a program's 256 bytes, the controllers of its knobs and buttons, and its controls laid out as the panel.
// Names and values are the unit's own (its display, menus and manual); docs/devices/black-corporation-xerxes.md.
//
// Bytes 0-38 knobs, 40-129 buttons and settings, 140-153 the depths of the LFOs one by one (Individual mode), 154-255 filler.

import { PROGRAM, cc, cut, list, signed } from './black-corporation-kx.js';

const SETTING = 40, FILL = 154;
/** The bytes as they are stored. */
export const stored = (data) => { const d = Uint8Array.from(data, (x) => x & 0x7f); d.fill(0x7f, FILL); return d; };

// ------------------------------------------------------------------ values: the unit's own tables, a number for each of the 128 places of a knob
// ATTACK, DECAY, RELEASE and GLIDE in millionths of a second, RATE in 1/10000000 of the fastest, on top of the slowest, DELAY in 1/100 s, DEGREES, DETUNE, PW, PERCENT and
// CENTRE (the knobs with a middle) in 1/10, KEY and DRIFT in 1/100, SEMIS and AMOUNT in semitones. A program just loaded shows some of them up to 3% lower until the knob moves; it sounds the same.
const ATTACK = [2002, 2394, 2798, 3233, 3688, 4171, 4684, 5222, 5790, 6390, 7022, 7696, 8394, 9143, 9927, 10755, 11633, 12555, 13535, 14567, 15653, 16802, 18014, 19625, 20990, 22433, 23959, 25563, 27265, 29061, 30951, 32947, 35057, 37284, 39637, 42116, 44727, 47496, 50410, 53492, 56743, 60175, 63794, 67614, 71649, 75908, 81567, 86378, 91457, 96814, 102469, 108445, 114747, 121394, 128422, 135833, 143665, 151920, 160641, 169841, 179555, 189810, 200637, 212065, 224120, 236853, 250288, 264473, 279449, 299343, 316253, 334100, 352943, 372829, 393822, 415978, 439375, 464057, 490124, 517629, 546673, 577324, 609676, 643833, 679880, 717935, 758100, 800499, 845253, 892499, 942367, 994998, 1064927, 1124375, 1187124, 1253359, 1323273, 1397076, 1474982, 1557210, 1644010, 1735633, 1832339, 1934425, 2042186, 2155927, 2275994, 2402731, 2536508, 2677720, 2826775, 2984112, 3150194, 3325501, 3510543, 3756382, 3965371, 4185971, 4418829, 4664622, 4924069, 5197939, 5487022, 5792167, 6114265, 6454257, 6813151, 7000002];
const DECAY = [2002, 4578, 7249, 10104, 13096, 16273, 19633, 23178, 26908, 30869, 35014, 39433, 44037, 48963, 54120, 59551, 65308, 71386, 77829, 84598, 91735, 99288, 107253, 117841, 126822, 136304, 146343, 156884, 168073, 179861, 192292, 205414, 219273, 233912, 249382, 265684, 282857, 301041, 320194, 340453, 361818, 384378, 408182, 433276, 459794, 487790, 524990, 556622, 590002, 625225, 662378, 701653, 743092, 786786, 832967, 881676, 933151, 987437, 1044759, 1105210, 1169073, 1236476, 1307657, 1382751, 1461990, 1545696, 1634002, 1727237, 1825676, 1956437, 2067582, 2184896, 2308747, 2439461, 2577449, 2723080, 2876861, 3039112, 3210433, 3391241, 3582131, 3783610, 3996280, 4220778, 4457712, 4707857, 4971861, 5250555, 5544716, 5855269, 6183041, 6529002, 6988637, 7379398, 7791841, 8227214, 8686759, 9171857, 9683935, 10224422, 10794975, 11397202, 12032861, 12703876, 13412186, 14159814, 14949022, 15782057, 16661367, 17589571, 18569300, 19603496, 20695151, 21847441, 23063731, 24679622, 26053331, 27503331, 29033904, 30649516, 32354865, 34155014, 36055167, 38060892, 40178041, 42412822, 44771833, 46000002];
const RELEASE = [2002, 4802, 7704, 10810, 14061, 17516, 21167, 25022, 29076, 33378, 37884, 42688, 47692, 53045, 58653, 64559, 70814, 77418, 84425, 91782, 99539, 107747, 116406, 127916, 137673, 147982, 158892, 170355, 182516, 195327, 208841, 223104, 238167, 254080, 270896, 288614, 307280, 327049, 347865, 369888, 393108, 417629, 443504, 470778, 499606, 530033, 570469, 604853, 641135, 679422, 719806, 762496, 807535, 855029, 905225, 958175, 1014127, 1073131, 1135437, 1201147, 1270563, 1343829, 1421198, 1502822, 1588951, 1679935, 1775924, 1877265, 1984265, 2126394, 2247206, 2374720, 2509343, 2651425, 2801410, 2959708, 3126861, 3303222, 3489441, 3685971, 3893461, 4112461, 4343622, 4587645, 4845182, 5117080, 5404045, 5706971, 6026712, 6364273, 6720547, 7096590, 7596198, 8020939, 8469249, 8942480, 9441990, 9969269, 10525880, 11113367, 11733535, 12388135, 13079065, 13808433, 14578339, 15390982, 16248818, 17154296, 18110069, 19118994, 20183916, 21308045, 22494633, 23747127, 25069190, 26825594, 28318763, 29894853, 31558524, 33314633, 35168280, 37124971, 39190359, 41370504, 43671759, 46100882, 48665029, 50000002];
const GLIDE = [2, 888, 1798, 2735, 3696, 4684, 5701, 6743, 7818, 8920, 10053, 11214, 12410, 13637, 14901, 16198, 17531, 18899, 20304, 21751, 23237, 24763, 26331, 28351, 30018, 31731, 33488, 35296, 37155, 39065, 41025, 43041, 45110, 47237, 49425, 51673, 53978, 56351, 58786, 61292, 63865, 66508, 69223, 72014, 74880, 77825, 81624, 84755, 87975, 91280, 94676, 98168, 101755, 105441, 109229, 113120, 117116, 121225, 125446, 129782, 134237, 138818, 143524, 148355, 153324, 158428, 163673, 169061, 174598, 181731, 187618, 193665, 199877, 206261, 212822, 219559, 226484, 233602, 240912, 248425, 256147, 264076, 272225, 280602, 289206, 298045, 307131, 316465, 326053, 335908, 346033, 356437, 369845, 380904, 392265, 403943, 415939, 428265, 440931, 453943, 467316, 481053, 495171, 509676, 524582, 539896, 555629, 571798, 588414, 605480, 623022, 641041, 659559, 678586, 698135, 723331, 744112, 765465, 787402, 809947, 833108, 856908, 881363, 906488, 932308, 958834, 986092, 1000002];
const RATE = [196, 196, 196, 196, 196, 588, 588, 588, 892, 892, 1088, 1373, 1373, 1765, 1765, 2176, 2176, 2426, 2623, 3069, 3333, 3725, 3725, 4157, 4510, 5294, 5686, 6137, 6471, 7255, 7768, 8431, 9216, 9902, 10784, 11569, 12745, 13529, 14706, 16039, 17377, 18627, 20196, 21765, 23333, 25294, 27255, 29608, 31882, 34314, 36931, 39804, 42623, 46077, 49608, 53167, 57377, 61765, 66833, 72078, 77377, 83333, 89608, 96275, 103725, 111569, 119804, 128814, 138643, 150392, 161357, 173529, 186833, 200588, 215843, 231882, 249216, 267922, 288118, 309608, 332745, 360892, 387922, 416931, 447922, 481373, 517377, 556275, 597824, 642426, 690392, 742176, 804510, 864853, 929216, 998627, 1073529, 1153529, 1239804, 1332328, 1431882, 1538643, 1653529, 1777127, 1926833, 2070784, 2225294, 2391569, 2569608, 2761765, 2967672, 3189216, 3427255, 3683069, 3957824, 4291569, 4611882, 4956275, 5325941, 5723333, 6150392, 6609216, 7102623, 7632328, 8201980, 8813863, 9471569, 10000000];
const DELAY = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 5, 5, 6, 6, 6, 7, 8, 8, 9, 10, 10, 11, 12, 13, 14, 15, 16, 17, 19, 20, 22, 24, 25, 27, 29, 32, 34, 37, 39, 42, 46, 49, 53, 57, 61, 66, 71, 76, 82, 88, 95, 102, 110, 119, 128, 138, 148, 159, 171, 184, 198, 213, 229, 246, 267, 286, 308, 331, 356, 382, 411, 442, 475, 511, 549, 590, 640, 688, 739, 795, 854, 918, 987, 1061, 1140, 1226, 1317, 1429, 1536, 1651, 1774, 1907, 2050, 2203, 2368, 2545, 2736, 2940, 3161, 3300];
const DEGREES = [0, 31, 59, 88, 119, 147, 176, 207, 236, 264, 295, 324, 355, 387, 415, 443, 475, 503, 531, 563, 591, 619, 651, 683, 711, 743, 771, 799, 831, 859, 887, 919, 947, 975, 1007, 1039, 1067, 1099, 1127, 1155, 1187, 1215, 1243, 1275, 1303, 1331, 1366, 1394, 1423, 1454, 1482, 1511, 1542, 1571, 1599, 1630, 1659, 1687, 1722, 1750, 1778, 1800, 1800, 1800, 1800, 1800, 1800, 1800, 1828, 1863, 1895, 1923, 1954, 1986, 2014, 2046, 2078, 2106, 2138, 2169, 2198, 2233, 2264, 2296, 2324, 2356, 2388, 2416, 2448, 2479, 2508, 2539, 2574, 2603, 2634, 2666, 2694, 2726, 2758, 2786, 2818, 2849, 2881, 2909, 2944, 2976, 3004, 3036, 3068, 3096, 3127, 3159, 3187, 3219, 3251, 3286, 3314, 3346, 3378, 3406, 3437, 3469, 3497, 3529, 3561, 3589, 3600, 3600];
const SEMIS = [-7, -7, -7, -7, -7, -6, -6, -6, -6, -6, -6, -6, -6, -5, -5, -5, -5, -5, -5, -5, -5, -4, -4, -4, -4, -4, -4, -4, -4, -3, -3, -3, -3, -3, -3, -3, -3, -2, -2, -2, -2, -2, -2, -2, -2, -1, -1, -1, -1, -1, -1, -1, -1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5, 5, 5, 5, 6, 6, 6, 6, 6, 6, 6, 6, 7, 7, 7, 7, 7, 7];
const AMOUNT = [-32, -31, -30, -30, -29, -29, -28, -28, -27, -27, -26, -26, -25, -25, -24, -24, -23, -23, -22, -22, -21, -21, -20, -19, -19, -18, -18, -17, -17, -16, -16, -15, -15, -14, -14, -13, -13, -12, -11, -11, -10, -10, -9, -9, -8, -8, -7, -7, -6, -6, -5, -5, -4, -4, -3, -3, -2, -2, -1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 12, 12, 13, 13, 14, 14, 15, 15, 16, 17, 17, 18, 18, 19, 19, 20, 20, 21, 22, 22, 23, 23, 24, 24, 25, 25, 26, 26, 27, 28, 28, 29, 29, 30, 30, 31, 31, 32, 32];
const DETUNE = [-10, -9, -9, -9, -9, -9, -9, -8, -8, -8, -8, -8, -8, -7, -7, -7, -7, -7, -7, -7, -6, -6, -6, -6, -6, -6, -5, -5, -5, -5, -5, -5, -4, -4, -4, -4, -4, -4, -3, -3, -3, -3, -3, -3, -3, -2, -2, -2, -2, -2, -2, -1, -1, -1, -1, -1, -1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5, 5, 5, 6, 6, 6, 6, 6, 6, 7, 7, 7, 7, 7, 7, 8, 8, 8, 8, 8, 8, 8, 9, 9, 9, 9, 9, 9, 10];
const PW = [0, 8, 16, 24, 33, 41, 48, 57, 65, 73, 82, 90, 98, 107, 115, 123, 132, 139, 147, 156, 164, 172, 181, 189, 197, 206, 214, 222, 230, 238, 246, 255, 263, 271, 279, 288, 296, 305, 313, 320, 329, 337, 345, 354, 362, 369, 379, 387, 395, 404, 411, 419, 428, 436, 444, 453, 460, 468, 478, 486, 494, 500, 500, 500, 500, 500, 500, 500, 507, 517, 526, 534, 543, 551, 559, 568, 577, 585, 593, 602, 610, 620, 629, 637, 645, 654, 663, 671, 680, 688, 696, 705, 715, 723, 731, 740, 748, 757, 766, 773, 782, 791, 800, 808, 818, 826, 834, 843, 852, 860, 868, 877, 885, 894, 903, 912, 920, 929, 938, 946, 954, 963, 971, 980, 989, 997, 1000, 1000];
const KEY = [-100, -98, -96, -95, -93, -91, -90, -88, -86, -85, -83, -81, -80, -78, -76, -75, -73, -72, -70, -68, -67, -65, -63, -62, -60, -58, -57, -55, -53, -52, -50, -48, -47, -45, -44, -42, -40, -38, -37, -35, -34, -32, -30, -29, -27, -26, -24, -22, -20, -19, -17, -16, -14, -12, -11, -9, -7, -6, -4, -2, -1, 0, 0, 0, 0, 0, 0, 0, 1, 3, 5, 6, 8, 10, 11, 13, 15, 17, 18, 20, 22, 24, 25, 27, 29, 30, 32, 34, 36, 37, 39, 41, 43, 44, 46, 48, 49, 51, 53, 54, 56, 58, 60, 61, 63, 65, 66, 68, 70, 72, 73, 75, 77, 78, 80, 82, 84, 85, 87, 89, 90, 92, 94, 96, 97, 99, 100, 100];
const DRIFT = [0, 1, 3, 4, 6, 7, 9, 10, 12, 14, 15, 17, 18, 20, 22, 23, 25, 26, 28, 29, 31, 33, 34, 36, 37, 39, 41, 42, 44, 45, 47, 48, 50, 52, 53, 55, 56, 58, 60, 61, 63, 64, 66, 67, 69, 71, 72, 74, 75, 77, 79, 80, 82, 83, 85, 86, 88, 90, 91, 93, 94, 96, 98, 99, 101, 102, 104, 105, 107, 109, 110, 112, 113, 115, 117, 118, 120, 121, 123, 124, 126, 128, 129, 131, 132, 134, 136, 137, 139, 140, 142, 143, 145, 147, 148, 150, 151, 153, 154, 156, 158, 159, 161, 162, 164, 166, 167, 169, 170, 172, 173, 175, 177, 178, 180, 181, 183, 185, 186, 188, 189, 191, 192, 194, 196, 197, 199, 200];
const PERCENT = [0, 7, 15, 23, 31, 39, 46, 54, 62, 70, 78, 86, 94, 102, 110, 118, 126, 133, 141, 149, 157, 165, 173, 181, 189, 197, 205, 213, 220, 228, 236, 244, 252, 260, 267, 276, 284, 292, 300, 307, 315, 323, 331, 339, 347, 354, 363, 371, 379, 387, 394, 402, 410, 418, 426, 434, 441, 449, 458, 466, 474, 481, 489, 497, 505, 513, 521, 528, 536, 545, 553, 561, 568, 576, 584, 592, 600, 608, 615, 623, 631, 640, 648, 655, 663, 671, 679, 687, 695, 702, 710, 718, 727, 735, 742, 750, 758, 766, 774, 782, 789, 797, 805, 813, 822, 829, 837, 845, 853, 861, 869, 876, 884, 892, 900, 909, 916, 924, 932, 940, 948, 956, 963, 971, 979, 987, 995, 1000];
const CENTRE = [-1000, -982, -966, -951, -933, -917, -902, -884, -868, -853, -835, -819, -802, -784, -769, -753, -735, -720, -704, -686, -671, -655, -637, -620, -604, -587, -571, -555, -538, -522, -506, -489, -473, -457, -440, -422, -407, -389, -373, -358, -340, -324, -309, -291, -275, -260, -240, -225, -209, -191, -176, -160, -142, -127, -111, -93, -78, -62, -43, -27, -11, 0, 0, 0, 0, 0, 0, 0, 15, 35, 52, 68, 86, 103, 119, 136, 154, 170, 187, 205, 221, 240, 258, 275, 291, 309, 326, 342, 360, 377, 393, 410, 430, 446, 463, 481, 497, 514, 532, 547, 565, 583, 600, 616, 636, 653, 669, 686, 704, 720, 737, 755, 771, 788, 806, 825, 841, 859, 876, 892, 909, 927, 943, 960, 978, 994, 1000, 1000];
const tenths = (table, unit) => (v) => `${(table[v] / 10).toFixed(1)}${unit}`;
const percent = tenths(PERCENT, '%');
const plus = (x, n, unit) => `${x > 0 ? '+' : ''}${(x + 0).toFixed(n)}${unit}`;
export const centre = (v) => CENTRE[v] / 1000;
const bipolar = (v) => plus(CENTRE[v] / 10, 1, '%');
export const semis = (table) => (v) => table[v];
export { SEMIS, AMOUNT };
const interval = (table) => (v) => signed(table[v], 0, ' st');
export const attack = (v, mult = 1) => (ATTACK[v] * mult) / 1e6;
export const decay = (v, mult = 1) => (DECAY[v] * mult) / 1e6;
export const release = (v, mult = 1) => (RELEASE[v] * mult) / 1e6;
/** min in 1/100 Hz, max in Hz. */
export const hertz = (v, min = 2, max = 40) => Math.min(max, min / 100 + (max * RATE[v]) / 1e7);
const within = (x, lo, hi, normal) => (x >= lo && x <= hi ? x : normal);
const set = (d, i) => d[SETTING + i];
const time = (law) => ({ of: (d) => (v) => `${cut(law(v, within(set(d, 69), 1, 4, 1)), 3)} s` });
const rate = { of: (d) => (v) => `${cut(hertz(v, within(set(d, 67), 1, 10, 2), within(set(d, 68), 1, 100, 40)), 2)} Hz` };
const speed = { of: (d) => (v) => `${cut((GLIDE[v] * within(set(d, 70), 1, 10, 2)) / 1e6, 3)} s/oct` };

// ------------------------------------------------------------------ knobs
/** The controller the unit takes for each knob. Its panel sends others: see PANEL. */
export const KNOB_CC = [40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 29, 30, 52, 53, 31, 55, 56, 57, 58, 59, 65, 66, 67, 68, 69, 70, 71, 72, 73, 75, 76, 77, 78, 79, 61, 60, 62, 83, 84];
const PLACE = new Map(KNOB_CC.map((n, i) => [n, i]));
const PANEL = new Map([...Array.from({ length: 23 }, (_, i) => [40 + i, i]), ...Array.from({ length: 9 }, (_, i) => [65 + i, 23 + i]), [75, 32], [76, 33], [77, 34], [78, 35], [79, 36]]);
/** Not taken from a program: the master volume and the master tuning. */
export const GLOBAL = new Set([13, 23]);
const knob = (place, key, label, group, section, help, format = percent) => ({
  key, label, group, section, place, offset: place, size: 1, min: 0, max: 127, control: 'knob', ...(help ? { help } : {}), ...(format.of ? { dynamic: (d) => ({ format: format.of(d) }) } : { format }),
});
/** Portamento and Glide switch each other off. */
const OTHER = { 54: 56, 56: 54 };
/** A button. i: the setting; choices: [value, controller value, label]; a value without a controller value waits for Store. */
const button = (i, number, key, label, group, section, choices, help, more = {}) => ({
  key, label, group, section, place: SETTING + i, offset: SETTING + i, size: 1, cc: number, sends: new Map(choices.filter((c) => c[1] !== null).map(([v, c]) => [v, c])), options: choices.map(([v, , text]) => [v, text]), ...(help ? { help } : {}), ...(OTHER[i] ? { get: (d) => d[SETTING + i], set: (d, v) => { d[SETTING + i] = v; if (v) d[SETTING + OTHER[i]] = 0; } } : {}),
  ...(choices.length === 2 && choices[0][2] === 'Off' && choices[1][2] === 'On' ? { control: 'switch' } : {}), ...more,
});
const OFF_ON = [[0, 0, 'Off'], [1, 127, 'On']], ON_OFF = [[0, 127, 'Off'], [1, 0, 'On']];
/** Three of the four values have a controller; the fourth, both lamps on, only the panel and a program. */
const both = (a, b, c) => [[0, 20, 'Off'], [1, 63, a], [2, 105, b], [3, null, c]];
const FEET = ['16\'', '8\'', '4\'', '2\'', '1\''].map((t, i) => [i, 12 + 25 * i, t]);
const WAVES = ['Triangle', 'Saw', 'Square', 'Pulse'].map((t, i) => [i, 16 + 32 * i, t]);
const LFO_WAVES = ['Sine', 'Triangle', 'Saw down', 'Ramp up', 'Square', 'Random'].map((t, i) => [i, 10 + 20 * i, t]);
const NOT_LIVE = 'Both is heard after Store and Play';
export const DESTS = ['VCA', 'Osc 1 pitch', 'Osc 2 pitch', 'Filter', 'Osc 1 pulse width', 'Osc 2 pulse width', 'Osc 2 phase'];

function lfo(n) {
  const A = n === 1, g = A ? 'LFO A' : 'LFO B', k = (x) => `lfo${n}.${x}`, s = A ? { wave: 42, osc: 43, vc: 44, pw: 45, phase: 46, at: 47 } : { wave: 53, osc: 49, vc: 50, pw: 51, phase: 52, at: 48 };
  const b = (i, number, key, label, choices, help) => button(i, number, k(key), label, g, 'mod', choices, help, { lfo: n - 1 });
  return [
    b(s.wave, 41, 'wave', 'Waveform', LFO_WAVES, ''), knob(A ? 0 : 35, k('rate'), 'Frequency', g, 'mod', 'The range is set with Slowest and Fastest on the Settings page', rate),
    knob(A ? 17 : 34, k('depth'), 'Depth', g, 'mod', ''), knob(A ? 20 : 36, k('delay'), 'Delay', g, 'mod', 'The depth comes in slowly after each note', (v) => `${(DELAY[v] / 100).toFixed(2)} s`),
    b(s.at, 47, 'touch', 'Aftertouch', [[0, 20, 'Off'], [1, 63, '1 (weak)'], [2, 105, '2'], [3, null, '3 (strong)']], 'Aftertouch adds to the depth. 3 is heard after Store and Play'),
    b(s.osc, 42, 'toOsc', 'To pitch', both('Oscillator 1', 'Oscillator 2', 'Both'), NOT_LIVE), b(s.vc, 43, 'toVc', 'To filter and VCA', both('Filter', 'VCA', 'Both'), NOT_LIVE),
    b(s.pw, 45, 'toPw', 'To pulse width', both('Oscillator 1', 'Oscillator 2', 'Both'), `For the pulse waveform. ${NOT_LIVE}`), b(s.phase, 46, 'toPhase', 'To oscillator 2 phase', OFF_ON, 'For Sync: Phase'),
  ];
}
function oscillator(n) {
  const A = n === 1, g = `Oscillator ${n}`, k = (x) => `osc${n}.${x}`, other = 3 - n;
  return [
    button(A ? 6 : 10, A ? 52 : 53, k('wave'), 'Waveform', g, 'osc', WAVES, ''), button(A ? 5 : 9, A ? 50 : 51, k('octave'), 'Octave', g, 'osc', FEET, ''),
    knob(A ? 33 : 21, k('transpose'), 'Transpose', g, 'osc', '', interval(SEMIS)), knob(A ? 22 : 19, k('pw'), 'Pulse width', g, 'osc', 'For the pulse waveform', tenths(PW, '%')), knob(A ? 28 : 9, k('level'), 'Volume', g, 'osc', ''),
    button(A ? 7 : 11, A ? 54 : 57, k('pwm'), 'PWM', g, 'osc', A ? OFF_ON : ON_OFF, `Oscillator ${other} moves the pulse width`), button(A ? 8 : 26, A ? 55 : 58, k('pam'), 'PAM', g, 'osc', OFF_ON, `Oscillator ${other} moves the pulse height. In both oscillators: mostly silence`),
    button(A ? 3 : 4, A ? 56 : 59, k('ring'), 'Ring mod', g, 'osc', OFF_ON, `Oscillator ${other} turns the waveform over`),
  ];
}
const env = (p, key, g) => [knob(p[0], `${key}.a`, 'Attack', g, 'filter', '', time(attack)), knob(p[1], `${key}.d`, 'Decay', g, 'filter', '', time(decay)), knob(p[2], `${key}.s`, 'Sustain', g, 'filter', ''), knob(p[3], `${key}.r`, 'Release', g, 'filter', 'Works while Release is on', time(release))];
const panel = [
  ...oscillator(1), ...oscillator(2),
  knob(16, 'detune', 'Detune', 'Tuning', 'osc', 'Oscillator 2 against oscillator 1', (v) => plus(DETUNE[v] / 10, 1, ' st')),
  button(0, 48, 'sync', 'Sync', 'Oscillator 2 sync', 'osc', [[0, 20, 'Off'], [1, 63, 'On'], [2, 105, 'Phase']], 'Phase: starts later than oscillator 1, by Degrees'), knob(1, 'degrees', 'Degrees', 'Oscillator 2 sync', 'osc', 'For Sync: Phase', (v) => `${(DEGREES[v] / 10).toFixed(1)}°`),
  button(2, 49, 'noise', 'Noise', 'Noise', 'osc', [[2, 105, 'Off'], [1, 63, 'White'], [0, 20, 'Pink']], ''), knob(18, 'noiseLevel', 'Level', 'Noise', 'osc', ''),
  knob(30, 'drift.speed', 'Speed', 'Drift', 'osc', 'Small random pitch changes, as in an old synthesizer', (v) => `${(DRIFT[v] / 100).toFixed(2)} Hz`), knob(26, 'drift.density', 'Density', 'Drift', 'osc', 'How far: 20 cents at most'),

  button(39, 60, 'vcf.type', 'Type', 'Filter', 'filter', [[0, 0, 'Low-pass'], [1, 0, 'Band-pass 1 (6 dB)'], [2, 127, 'Band-pass 2 (12 dB)'], [3, 0, 'High-pass']], '', { numbers: [60, 61, 61, 62] }),
  knob(24, 'vcf.freq', 'Frequency', 'Filter', 'filter', ''), knob(27, 'vcf.reso', 'Resonance', 'Filter', 'filter', ''), knob(11, 'vcf.env', 'Envelope', 'Filter', 'filter', '', bipolar), knob(14, 'vcf.key', 'Keyboard', 'Filter', 'filter', '1.00 follows the keys exactly', (v) => plus(KEY[v] / 100, 2, '')),
  ...env([4, 6, 8, 10], 'env1', 'Filter envelope'), ...env([12, 15, 25, 29], 'env2', 'Amplifier envelope'),
  button(59, 69, 'hold', 'Hold', 'Envelope buttons', 'filter', OFF_ON, 'The notes stay until it is off'), button(60, 70, 'release', 'Release', 'Envelope buttons', 'filter', OFF_ON, 'Off: a note stops at once'),
  button(55, 65, 'glide.osc', 'Works on', 'Portamento and glide', 'filter', both('Oscillator 1', 'Oscillator 2', 'Both'), NOT_LIVE),
  button(56, 67, 'glide.mode', 'Portamento', 'Portamento and glide', 'filter', [[0, 20, 'Off'], [1, 63, 'Portamento'], [2, 105, 'Glissando']], 'From the last note. Switches Glide off'), button(54, 66, 'glide.on', 'Glide', 'Portamento and glide', 'filter', OFF_ON, 'Each note starts at Glide amount and moves to its pitch. Switches Portamento off'),
  knob(31, 'glide.speed', 'Speed', 'Portamento and glide', 'filter', '', speed), knob(2, 'glide.amount', 'Glide amount', 'Portamento and glide', 'filter', '', interval(AMOUNT)),
  button(38, 68, 'chorus', 'Chorus', 'Chorus', 'filter', [[0, 20, 'Off'], [1, 63, '1'], [2, 105, '2'], [3, null, '3']], '3 is heard after Store and Play'),
  knob(32, 'vel.vcf', 'Velocity to filter', 'Dynamics', 'filter', '', bipolar), knob(3, 'vel.vca', 'Velocity to amplifier', 'Dynamics', 'filter', 'Needs a VCA level below 100%', bipolar), knob(5, 'at.vcf', 'Aftertouch to filter', 'Dynamics', 'filter', '', bipolar), knob(7, 'at.vca', 'Aftertouch to amplifier', 'Dynamics', 'filter', 'Needs a VCA level below 100%', bipolar),
  ...lfo(1), ...lfo(2),
  button(41, 40, 'lfoSync', 'Same frequency', 'LFO buttons', 'mod', OFF_ON, 'Frequency moves both LFOs'), button(40, 44, 'lfoShown', 'Panel shows', 'LFO buttons', 'mod', [[0, 0, 'LFO A'], [1, 127, 'LFO B']], ''),
];

// ------------------------------------------------------------------ settings: [setting, key, label, card, options or [min, max, text], normal value, help]
const WHEEL = ['LFO A speed', 'LFO A depth', 'LFO B speed', 'LFO B depth', 'Filter frequency', 'Filter resonance', 'Pulse width 1', 'Pulse width 2', 'Octave 1', 'Octave 2', 'Sync phase', 'Glide speed', 'Amplifier and filter', 'Nothing'];
const SETTINGS = [
  [22, 'mode', 'Voice mode', 'Voices', ['Mono', 'Poly', 'Unison'], 1, ''], [14, 'cards', 'Voices per note', 'Voices', ['1', '2', '4'], 0, 'More: a thicker sound, fewer notes at a time'], [25, 'vcaLevel', 'VCA level', 'Voices', [1, 10, (v) => `${10 * v}%`], 10, 'Below 100%, velocity and aftertouch can make a note louder'],
  [18, 'playback', 'Sustain mode', 'Voices', ['Sustain I', 'Sustain II', 'Sustain III'], 0, 'I: a new voice for each note. II: a note played again takes its own voice, so a chord can ring under a solo. III: as the Elka Synthex'], [31, 'volume', 'Preset volume', 'Voices', [0, 12, (v) => signed(v - 6, 0, ' dB')], 6, ''],
  [17, 'monoMode', 'Mono mode', 'Mono', ['Legato', 'Staccato', 'Performance legato'], 0, 'Performance legato: velocity sets the glide speed'], [19, 'retrig', 'Envelopes start again', 'Mono', ['On', 'Off'], 0, 'With each legato note'], [20, 'priority', 'Note priority', 'Mono', ['None', 'Low', 'High'], 0, ''],
  [28, 'bend', 'Pitch bend range', 'Controllers', [1, 99, (v) => `${v} st`], 2, ''], [15, 'wheel', 'Mod wheel moves', 'Controllers', WHEEL, 1, ''], [34, 'wheelPolarity', 'Mod wheel direction', 'Controllers', ['Positive', 'Negative'], 0, ''],
  [12, 'cc74', 'CC 74 moves', 'Controllers', ['Nothing', 'LFO A frequency', 'LFO A depth', 'LFO B frequency', 'LFO B depth', 'Oscillator 2 sync', 'Filter frequency', 'Filter resonance'], 0, 'For MPE keyboards'],
  [62, 'velTo', 'Filter velocity', 'Controllers', ['Frequency', 'Envelope'], 0, 'What Velocity to filter moves'], [89, 'atTo', 'Filter aftertouch', 'Controllers', ['Frequency', 'Envelope'], 0, 'What Aftertouch to filter moves'], [82, 'keyCentre', 'Keyboard tracking centre', 'Controllers', [48, 72, (v) => `${['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][v % 12]}${Math.floor(v / 12) - 1} (${v})`], 60, ''],
  [69, 'envTime', 'Envelope time', 'Times', ['Normal', '2 times longer', '3 times longer', '4 times longer'], 1, 'For both envelopes', 1], [70, 'glideMax', 'Longest glide', 'Times', [1, 10, (v) => `${v} s/oct`], 2, 'Speed with the knob at the top'],
  [67, 'lfoMin', 'Slowest', 'LFO settings', [1, 10, (v) => `${(v / 100).toFixed(2)} Hz`], 2, 'The frequency with the knob at the bottom'], [68, 'lfoMax', 'Fastest', 'LFO settings', [1, 100, (v) => `${v} Hz`], 40, 'The frequency with the knob at the top'],
  [83, 'lfo1.midi', 'LFO A to MIDI clock', 'LFO settings', ['Off', 'On'], 0, ''], [84, 'lfo2.midi', 'LFO B to MIDI clock', 'LFO settings', ['Off', 'On'], 0, ''], [72, 'depthMode', 'Depth', 'LFO settings', ['Common', 'Individual'], 0, 'Individual: the depths on the Individual page'],
  [71, 'lfoMode', 'LFO mode', 'LFO settings', ['Mono', 'Poly'], 0, 'Poly: each note has its own cycle, for pitch and filter'], [85, 'lfoRetrig', 'LFO starts again', 'LFO settings', ['On', 'Off'], 0, ''],
  [36, 'micro', 'Microtuning', 'Microtuning', ['Off', 'On'], 0, ''], [66, 'microNumber', 'Tuning', 'Microtuning', [0, 127, (v) => String(v + 1)], 0, 'One of the unit\'s saved tunings'],
];
const settingParams = SETTINGS.map(([i, key, label, group, range, normal, help, first = 0]) => {
  const place = SETTING + i, options = typeof range[0] === 'string' ? range.map((t, k) => [k + first, t]) : null; const [min, max, format] = options ? [first, first + options.length - 1] : range;
  return { key, label, group, section: 'settings', place, offset: place, size: 1, ...(options ? { options } : { min, max, format }), ...(help ? { help } : {}), ...(key === 'playback' ? { cc: 9, sends: new Map([[0, 0], [1, 127]]), knobs: true } : {}), get: (d) => within(d[place], min, max, normal), set: (d, v) => { d[place] = v; } };
});
const own = [1, 2].flatMap((n) => DESTS.map((t, i) => knob(140 + 7 * (n - 1) + i, `own${n}.${i}`, t, `LFO ${n === 1 ? 'A' : 'B'} depths`, 'own', '')));
export const PARAMS = [...panel, ...settingParams, ...own];
export const SECTIONS = [{ key: 'osc', label: 'Oscillators' }, { key: 'filter', label: 'Filter and envelopes' }, { key: 'mod', label: 'LFOs' }, { key: 'settings', label: 'Settings' }, { key: 'own', label: 'Individual' }];
const lfoRows = (n) => ({ group: n === 1 ? 'LFO A' : 'LFO B', rows: [{ label: '', keys: ['wave', 'rate', 'depth', 'delay', 'touch'].map((k) => `lfo${n}.${k}`) }, { label: 'Destinations', keys: ['toOsc', 'toVc', 'toPw', 'toPhase'].map((k) => `lfo${n}.${k}`) }] });
export const LAYOUT = [
  { group: 'Oscillator 1' }, { group: 'Oscillator 2' }, { group: 'Oscillator 2 sync' }, { group: 'Tuning' }, { group: 'Noise' }, { group: 'Drift' },
  { group: 'Filter' }, { group: 'Filter envelope' }, { group: 'Amplifier envelope' }, { group: 'Envelope buttons' }, { group: 'Portamento and glide' }, { group: 'Chorus' }, { group: 'Dynamics' },
  lfoRows(1), lfoRows(2), { group: 'LFO buttons' },
  { group: 'Voices' }, { group: 'Mono' }, { group: 'Controllers' }, { group: 'Times' }, { group: 'LFO settings' }, { group: 'Microtuning' }, { group: 'LFO A depths' }, { group: 'LFO B depths' },
];
const LATER = 'Heard after Store and Play: the unit has no controller for these.';
const OWN = 'For Depth: Individual (Settings). Heard after Store and Play.';
const envelope = (k, label) => ({ envelope: { keys: { attack: `${k}.a`, decay: `${k}.d`, sustain: `${k}.s`, release: `${k}.r` }, label } });
export const GROUPS = {
  'Filter envelope': envelope('env1', 'Filter envelope'), 'Amplifier envelope': envelope('env2', 'Amplifier envelope'),
  Voices: { note: 'Sustain I and II change at once. The others are heard after Store and Play.' }, ...Object.fromEntries(['Mono', 'Controllers', 'Times', 'LFO settings', 'Microtuning'].map((g) => [g, { note: LATER }])), 'LFO A depths': { note: OWN }, 'LFO B depths': { note: OWN },
};

// ------------------------------------------------------------------ programs and controllers
const CENTRED = [2, 3, 5, 7, 11, 14, 16, 21, 23, 32, 33];
/** A plain sound: two saws through a half open filter. Our own, not the unit's. */
export function initProgram() {
  const d = new Uint8Array(PROGRAM);
  for (const i of CENTRED) d[i] = 64;
  for (const [i, v] of [[0, 90], [35, 90], [19, 64], [22, 64], [28, 90], [9, 90], [24, 80], [11, 90], [6, 80], [8, 60], [10, 50], [13, 100], [15, 80], [25, 127], [29, 45], [31, 40], [16, 73]]) d[i] = v;
  for (const [i, v] of [[2, 2], [5, 1], [6, 1], [9, 1], [10, 1], [55, 3], [60, 1]]) d[SETTING + i] = v;
  for (const s of SETTINGS) d[SETTING + s[0]] = s[5];
  for (const [i, v] of [[13, 2], [16, 1], [21, 1], [23, 1], [27, 8], [30, 2], [32, 10], [33, 1], [65, 24]]) d[SETTING + i] = v; // the unit's own settings, not taken from a program
  return stored(d);
}
/** Buttons are taken on channel 2 only, and only while the unit listens to all channels; knobs on every channel but that one. */
const BUTTONS_ON = 1;
export const channelOf = (ctx) => { const c = ctx?.channel ?? 0; return c === BUTTONS_ON ? 0 : c; };
const press = (number, v) => cc(BUTTONS_ON, number, v);
/** The unit sets an oscillator to Pulse with each PWM and PAM controller, even one that changes nothing: controller -> place of the waveform. */
const TO_PULSE = new Map([[54, SETTING + 6], [55, SETTING + 6], [57, SETTING + 10], [58, SETTING + 10]]);
export function sendParam(p, v, d, ctx) {
  if (p.section === 'own') return null;
  if (p.cc === undefined) return p.place < 39 ? cc(channelOf(ctx), KNOB_CC[p.place], v) : null;
  const x = p.sends.get(v); if (x === undefined) return null;
  if (p.knobs) return cc(channelOf(ctx), p.cc, x);
  if (p.numbers) return press(p.numbers[v], x);
  // the LFO buttons work on the LFO the panel shows: that one first, then back
  if (p.lfo !== undefined) { const shown = d[SETTING + 40] ? 1 : 0; return [press(44, p.lfo ? 127 : 0), press(p.cc, x), ...(shown === p.lfo ? [] : [press(44, shown ? 127 : 0)])]; }
  const wave = TO_PULSE.get(p.cc); if (wave !== undefined && d[wave] < 3) return [press(p.cc, x), press(wave === SETTING + 6 ? 52 : 53, WAVES[d[wave]][1])]; // its waveform back
  return press(p.cc, x);
}
const nested = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);
const live = PARAMS.filter((p) => p.section !== 'own' && (p.place < 39 || p.cc !== undefined));
const valueOf = (p, d) => { const v = p.get ? p.get(d) : d[p.place]; return p.options && !p.options.some(([x]) => x === v) ? p.options[0][0] : v; };
/** Every knob and button as controllers. Glide after Portamento: the one that is on comes last, since each switches the other off. */
export function allControllers(d, ctx) {
  const rest = live.filter((p) => !['glide.on', 'glide.mode', 'lfoShown'].includes(p.key)), by = (k) => live.find((p) => p.key === k);
  const glide = valueOf(by('glide.mode'), d) ? ['glide.on', 'glide.mode'] : ['glide.mode', 'glide.on'];
  return [...rest, ...glide.map(by), by('lfoShown')].flatMap((p) => nested(sendParam(p, valueOf(p, d), d, ctx)));
}
const nearest = (p, value) => [...p.sends].reduce((a, b) => (Math.abs(b[1] - value) <= Math.abs(a[1] - value) ? b : a))[0];
/** A controller into a program's bytes, as the unit takes it. */
export function controller(d, channel, number, value) {
  if (channel !== BUTTONS_ON) { if (number === 9) { d[SETTING + 18] = value < 64 ? 0 : 1; return true; } const place = PLACE.get(number); if (place === undefined) return false; d[place] = value; return true; }
  if (number >= 60 && number <= 62) { d[SETTING + 39] = number === 60 ? 0 : number === 62 ? 3 : value < 64 ? 1 : 2; return true; }
  const p = live.find((x) => x.cc === number && !x.knobs && !x.numbers && (x.lfo === undefined || x.lfo === (d[SETTING + 40] ? 1 : 0))); if (!p) return false;
  d[p.place] = nearest(p, value);
  if (TO_PULSE.has(number)) d[TO_PULSE.get(number)] = 3;
  if (number === 66 && d[p.place]) d[SETTING + 56] = 0; if (number === 67 && d[p.place]) d[SETTING + 54] = 0;
  return true;
}
/** A controller the panel sent: the knobs only, and by other numbers than the unit takes. */
export function fromPanel(d, number, value) { const place = PANEL.get(number); if (place === undefined) return false; d[place] = value; return true; }
