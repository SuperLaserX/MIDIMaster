// DigiTech RP150, RP155, RP250, RP255, RP355 and RP1000: what each unit has. Facts from the tables of the gdigi project and from the owner's manuals; no code of it is used here.
// The settings of the types come from digitech-rp500-data.js; only what the RP500 does not have is here. See docs/devices/digitech-rp-family.md.
import * as B from './digitech-rp500-data.js';

const n = 'n', level = [1860, 'Level', n], time = [1888, 'Time', 'time'], rep = [1863, 'Repeats', 'rep'], duck = [[1889, 'Ducker threshold', n], [1890, 'Ducker level', n]];
const dist = [...B.dist,
  [1301, 'TS Mod', [[2562, 'Drive', n], [2564, 'Tone', n], [2563, 'Level', n]]], [1302, 'SD Overdrive', [[2565, 'Drive', n], [2566, 'Tone', n], [2567, 'Level', n]]], [1299, 'OD Overdrive', [[2568, 'Overdrive', n], [2569, 'Level', n]]],
  [1298, 'Amp Driver', [[2570, 'Gain', n], [2571, 'Mid boost', n], [2572, 'Level', n]]], [1300, 'OC Drive', [[2492, 'Drive', n], [2494, 'Tone', n], [2493, 'HP / LP', 'peak'], [2495, 'Level', n]]],
];
const fx = [...B.fx, [918, 'Analog Chorus', [[837, 'Speed', n], [849, 'Intensity', n]]], [919, 'Clone Chorus', [[850, 'Rate', n], [838, 'Depth', n]]], [920, 'Filter Flanger', [[902, 'Speed', n], [903, 'Depth', n], [904, 'Regeneration', n], [922, 'Frequency', n]]]];
const delay = [...B.delay,
  [1046, 'Analog', [time, rep, level]], [1045, 'Digital', [time, rep, ...duck, level]], [1047, 'Modulated', [time, rep, level, [1873, 'Depth', n]]], [1048, 'Ping-pong', [time, rep, ...duck, level]], [1049, 'Tape', [time, rep, level, [1891, 'Wow', n], [1892, 'Flutter', n]]],
  [1050, 'Echoplex', [[1897, 'Time', n], [1874, 'Repeats', n], [1893, 'Volume', n]]], [1051, 'DM Delay', [[1894, 'Repeat rate', n], [1895, 'Echo', n], [1896, 'Intensity', n]]],
  [1065, 'Lo-fi', [[1868, 'Time', 't5000'], [1874, 'Repeats', n], [1860, 'Volume', n]]], [1066, '2-tap', [[1868, 'Time', 't5000'], rep, [1905, 'Tap ratio', n], [1860, 'Mix', n]]],
];
const amp = [...B.amp, [386, '22 Caliber', B.amp[0][2]], [385, 'Chieftain', B.amp[0][2]]], cab = [...B.cab, [627, 'JBL 2x15', []]];
const pickup = [[65, 'Humbucker from single coil', []], [66, 'Single coil from humbucker', []]];
const EQ = [[3203, 'Bass', 'eq'], [3204, 'Mid', 'eq'], [3205, 'Treble', 'eq'], [3206, 'Mid frequency', 'mid'], [3211, 'Treble frequency', 'treble']];
const curves = (list) => [[1472, 'Mid Boost', list], [1473, 'Scoop', list], [1474, 'Bright', list], [1475, 'Warm', list]];

const pick = (list, text) => text.split(' ').map((x) => { const k = list.find(([id]) => id === Number(x)); if (!k) throw new Error(`No type ${x}`); return k; });
/** The older amps have only gain and level, the acoustic ones only the level. */
const plainAmps = (text) => pick(amp, text).map(([id, name, list]) => [id, name, list.filter(([s, label]) => [2497, 2498].includes(s) && (label !== 'Gain' || ![306, 340, 341].includes(id)))]);

const FX150 = '891 889 890 893 895 897 864 865 862 863 906 907 909 1344 1347 1346 1345', FX250 = '891 889 890 893 895 897 864 865 911 862 863 906 907 908 909 1344 1347 1346 1345', DELAY5 = '1046 1045 1047 1048 1049', CAB250 = '570 571 572 576 613 579 614 616 622 609 611 618 619 620 621', DIST250 = '1280 1292 1285 1283 1281 1291 1282 1287 1289 1294 1293 1288 1284';
const older = (amps, cabs, dists, effects) => ({ pickup, wah: B.wah, comp: B.comp.slice(0, 2), dist: pick(dist, dists), amp: plainAmps(amps), cab: pick(cab, cabs), eqTypes: curves(EQ), gate: B.gate, fx: pick(fx, effects), delay: pick(delay, DELAY5), reverb: B.reverb });
const K150 = older('307 308 309 311 314 316 317 323 324 320 321 326 331 332 333 335 341 306', '570 572 576 613 579 614 622 609 611 618 619 620 621', '1280 1283 1281 1282 1287 1289 1293 1288 1284', FX150);
const K155 = older('307 308 309 311 312 314 316 317 318 322 323 324 320 321 326 331 332 337 333 335 341 306', '570 572 576 613 579 614 622 609 611 618 619 620 621', '1280 1292 1283 1281 1282 1287 1289 1293 1288 1284', FX150);
const K250 = older('307 308 309 311 312 314 316 317 318 322 323 324 320 321 326 331 332 333 335 337 341 306', CAB250, DIST250, FX250);
const K255 = older('307 308 309 311 312 314 313 315 316 317 318 322 323 324 320 321 326 325 331 332 333 335 337 341 306', CAB250, DIST250, FX250);
const K355 = {
  ...older('307 308 309 311 312 313 314 315 316 317 318 322 323 324 320 321 326 325 331 332 333 334 335 337 328 329 377 378 379 368 369 383 341 340 306', '570 571 572 573 577 576 613 579 614 616 584 583 622 609 611 618 619 620 621', '1280 1292 1286 1285 1283 1297 1281 1291 1282 1287 1289 1294 1293 1290 1295 1296 1288 1284', '891 892 889 890 893 894 895 896 897 898 899 900 864 865 911 912 862 904 905 863 906 910 907 908 913 909 1344 1347 1346 1345 901'),
  comp: B.comp, eqTypes: curves([...EQ, [3207, 'Presence', 'eq']]), delay: pick(delay, '1046 1051 1045 1047 1048 1049 1050'),
};
const K1000 = {
  wah: B.wah, comp: B.comp, eq: B.eq, gate: B.gate, reverb: B.reverb, dist: pick(dist, '1280 1292 1301 1302 1299 1286 1285 1283 1297 1298 1300 1281 1291 1282 1287 1289 1294 1293 1290 1295 1296 1288 1284'),
  amp: pick(amp, '307 308 309 310 311 312 313 314 315 316 317 318 319 322 323 324 320 371 321 370 386 327 326 385 325 381 380 372 373 374 375 376 331 332 333 334 335 337 338 339 330 328 329 336 377 378 379 368 369 382 383 384 341 340 306'), cab: pick(cab, '570 571 572 573 623 624 577 576 613 626 627 579 614 616 584 583 622 625 609 611 618 619 620 621 612 608 585'),
  fx: pick(fx, '891 892 889 914 890 918 919 893 894 920 895 896 915 897 898 899 900 864 865 911 912 862 916 904 905 863 906 910 907 908 913 909 917 1344 1347 1346 1345 901'), delay: pick(delay, '1052 1053 1058 1057 1054 1055 1064 1056 1065 1066'),
};

/** product: byte of the messages. users: number of user presets, and of factory presets. factoryFrom: the display counts the factory presets on from there; without it they are F1 and up. */
const CHAIN = 'pickup, wah, compressor, distortion, amp, EQ, cabinet, gate, chorus / FX, delay, reverb. Whammy sits before the distortion';
/** hiddenName: the display shows only numbers and no source gives a length. 16 is the room in our data; such a name never goes to the unit. */
export const RP150 = { model: 'RP150', product: 1, users: 50, factoryFrom: 51, nameLength: 16, hiddenName: true, kinds: K150, volumes: true, chain: CHAIN };
export const RP155 = { model: 'RP155', product: 7, users: 50, factoryFrom: 51, nameLength: 16, hiddenName: true, kinds: K155, volumes: true, chain: CHAIN };
export const RP250 = { model: 'RP250', product: 2, users: 60, factoryFrom: 61, nameLength: 6, kinds: K250, volumes: true, pedal: true, chain: CHAIN };
export const RP255 = { model: 'RP255', product: 8, users: 60, factoryFrom: 61, nameLength: 6, kinds: K255, volumes: true, pedal: true, libraryAt: [25, 25], chain: CHAIN };
export const RP355 = { model: 'RP355', product: 9, users: 70, nameLength: 6, kinds: K355, twoAmps: true, volumes: true, pedal: true, place: true, lfos: true, stomp: true, libraryAt: [26, 26], chain: 'pickup, wah, compressor, distortion, amp, EQ, cabinet, gate, chorus / FX, delay, reverb' };
export const RP500 = { model: 'RP500', product: 5, users: 100, nameLength: 8, kinds: B, pedal: true, place: 'seen', lfos: 'seen', stomp: true, bypass: true, libraryAt: [26, 25], chain: 'wah, compressor, distortion, amp, gate, EQ, chorus / FX, delay, reverb' };
export const RP1000 = { model: 'RP1000', product: 6, users: 100, nameLength: 8, kinds: K1000, pedal: true, place: true, lfos: 'seen', stomp: true, bypass: true, ampLoop: true, multiplier: true, chain: 'wah, compressor, distortion, amp or amp loop, gate, EQ, chorus / FX, delay, reverb' };
