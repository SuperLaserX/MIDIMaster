// Devices whose patches are compatible: a Head Library search by one device also finds the patches
// and sub-libraries of the others in its group (the user, 2026-12-03: "a JP-8080 device search also
// counts patches tagged JP-8000, and vice versa, since they are compatible").
//
// Static, because definitions load lazily and the search runs on every keystroke. Every
// definition's deviceIds (the devices whose patches it loads natively) must fall inside its group:
// tests/compatible.test.js checks that, so a new deviceIds entry needs its group here.

export const COMPATIBLE = [
  ['roland-jp8000', 'roland-jp8080'],
  ['korg-m1', 'korg-m1r'],
  ['crumar-bit99', 'crumar-bit01'], // the same bytes and values: docs/devices/crumar-bit99.md
  ['korg-x5dr', 'korg-x5d'], // one OS, the same records and sounds: docs/devices/korg-x5dr.md
  ['yamaha-dx7', 'yamaha-tx7', 'yamaha-dx5', 'yamaha-dx9', 'yamaha-tx816'],
  ['yamaha-dx7ii', 'yamaha-dx7s', 'yamaha-tx802'],
  ['yamaha-dx100', 'yamaha-dx11', 'yamaha-dx21', 'yamaha-tx81z'],
  ['sequential-prophet2000', 'sequential-prophet2002'], // one OS (the 2002+ runs the 2000's 4.3B): docs/devices/seq-prophet2000.md
  ['casio-cz101', 'casio-cz1000', 'casio-cz5000', 'casio-cz230s'],
  ['kawai-k4', 'kawai-k4r'],
  ['kawai-k1', 'kawai-k1r2'],
  ['kawai-k11', 'kawai-gmega'], // the same singles, drum sounds, kits and sections: docs/devices/kawai-k11.md
  ['kurzweil-k2600', 'kurzweil-k2661'], // the K2661 holds all the K2600's factory objects: docs/devices/kurzweil-k2661.md
  ['akai-ax73', 'akai-vx90'],
  ['novation-ks4', 'novation-ks5', 'novation-ks-rack'],
  ['yamaha-ys200', 'yamaha-tq5'],
  ['yamaha-vl1', 'yamaha-vl1m'], // the same voices: docs/devices/yamaha-vl7.md
  ['waldorf-microwave2', 'waldorf-microwavext'],
  ['waldorf-quantum', 'waldorf-quantum-mk2', 'waldorf-iridium', 'waldorf-iridium-keyboard', 'waldorf-iridium-core'], // one patch file, read by the names in it: docs/devices/waldorf-quantum.md
  ['waldorf-q', 'waldorf-qplus'], // the same data in both systems: docs/devices/waldorf-q.md
  ['roland-d50', 'roland-d550', 'roland-d05'],
  ['roland-d110', 'roland-d10', 'roland-d20'], // the same waves, tones, timbres and rhythm sounds; the D-20's preset tones have the same names and numbers, voiced a little differently
  ['roland-mt32', 'roland-cm32l', 'roland-mt100'], // the same tones and parts; the D-110 has other waves and goes through its translator
  ['roland-sc55', 'roland-sc155'], // the same tones, kits and limits: docs/devices/roland-sc55.md
  ['roland-sc88', 'roland-sc88vl'], // the same memory, tones and ranges: docs/devices/roland-sc88.md
  ['roland-sc88pro', 'roland-sk88pro'], // the same memory: docs/devices/roland-sk88pro.md
  ['roland-scc1', 'roland-scb55'], // the same tones and kits; 24 and 28 voices, so loading still goes through their translator
  ['asm-hydrasynth-explorer', 'asm-hydrasynth-desktop', 'asm-hydrasynth-keyboard', 'asm-hydrasynth-deluxe'], // one patch format
];

const GROUP = new Map(COMPATIBLE.flatMap((g) => g.map((id) => [id, g])));

/** The devices compatible with `id`, itself first. */
export const compatibleIds = (id) => (id ? [id, ...(GROUP.get(id) || []).filter((x) => x !== id)] : []);

/** True when a search for device `wanted` should count something tagged `id`. */
export const sameDevice = (wanted, id) => !!wanted && (id === wanted || (GROUP.get(wanted) || []).includes(id));
