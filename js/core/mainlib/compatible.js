// Devices whose patches are compatible: a Head Library search by one device also finds the patches
// and sub-libraries of the others in its group (the user, 2026-12-03: "a JP-8080 device search also
// counts patches tagged JP-8000, and vice versa, since they are compatible").
//
// Static, because definitions load lazily and the search runs on every keystroke. Every
// definition's deviceIds (the devices whose patches it loads natively) must fall inside its group:
// tests/compatible.test.js checks that, so a new deviceIds entry needs its group here.

export const COMPATIBLE = [
  ['roland-jp8000', 'roland-jp8080'],
  ['udo-super-gemini', 'udo-super-8'], // the same settings and values: docs/devices/udo-super-6.md
  ['roland-system1', 'roland-system1m'], // one OS for both: docs/devices/roland-system1.md
  ['korg-m1', 'korg-m1r'],
  ['dynacord-ads', 'dynacord-ads-k'], // the same messages and mixes: docs/devices/dynacord-ads.md
  ['yamaha-sy55', 'yamaha-tg55'], // one OS for both: docs/devices/yamaha-sy55.md
  ['crumar-bit99', 'crumar-bit01'], // the same bytes and values: docs/devices/crumar-bit99.md
  ['korg-x5dr', 'korg-x5d'], // one OS, the same records and sounds: docs/devices/korg-x5dr.md
  ['yamaha-dx7', 'yamaha-tx7', 'yamaha-dx1', 'yamaha-dx5', 'yamaha-dx9', 'yamaha-tx816'],
  ['yamaha-dx7ii', 'yamaha-dx7s', 'yamaha-tx802'],
  ['yamaha-dx100', 'yamaha-dx11', 'yamaha-dx21', 'yamaha-tx81z'],
  ['sequential-prophet2000', 'sequential-prophet2002'], // one OS (the 2002+ runs the 2000's 4.3B): docs/devices/seq-prophet2000.md
  ['casio-cz101', 'casio-cz1000', 'casio-cz5000', 'casio-cz230s'],
  ['kawai-k4', 'kawai-k4r'],
  ['kawai-k1', 'kawai-k1r2'],
  ['kawai-k11', 'kawai-gmega'], // the same singles, drum sounds, kits and sections: docs/devices/kawai-k11.md
  ['kawai-mp5', 'kawai-mp8', 'kawai-mp8ii'], // one program, the same dumps: docs/devices/kawai-mp4.md
  ['kurzweil-pc3', 'kurzweil-pc361'], // one OS for both: docs/devices/kurzweil-pc3.md
  ['kurzweil-sp4-7', 'kurzweil-sp76ii'], // one OS file (2.41) and one product number for both
  ['kurzweil-k2600', 'kurzweil-k2661'], // the K2661 holds all the K2600's factory objects: docs/devices/kurzweil-k2661.md
  ['akai-ax73', 'akai-vx90'],
  ['novation-ks4', 'novation-ks5', 'novation-ks-rack'],
  ['asm-leviasynth-keyboard', 'asm-leviasynth-desktop'], // one sound format: docs/devices/asm-leviasynth.md
  ['yamaha-ys200', 'yamaha-tq5'],
  ['yamaha-vl1', 'yamaha-vl1m'], // the same voices: docs/devices/yamaha-vl7.md
  ['waldorf-microwave2', 'waldorf-microwavext'],
  ['waldorf-quantum', 'waldorf-quantum-mk2', 'waldorf-iridium', 'waldorf-iridium-keyboard', 'waldorf-iridium-core'], // one patch file, read by the names in it: docs/devices/waldorf-quantum.md
  ['waldorf-q', 'waldorf-qplus'], // the same data in both systems: docs/devices/waldorf-q.md
  ['roland-d50', 'roland-d550', 'roland-d05'],
  ['roland-d110', 'roland-d10', 'roland-d20', 'roland-d5'], // the same waves, tones, timbres and rhythm sounds; the D-20's preset tones have the same names and numbers, voiced a little differently
  ['line6-pod', 'line6-podpro'], // the same programs and messages
  ['roland-mt32', 'roland-cm32l', 'roland-mt100', 'roland-ra50'], // the same tones and parts; the D-110 has other waves and goes through its translator
  ['roland-alphajuno1', 'roland-alphajuno2', 'roland-hs80', 'roland-mks50'], // the same 36 tone settings and record: docs/devices/roland-alphajuno.md
  ['roland-juno106', 'roland-mks7'], // the same 18-byte sound and messages (MKS-7 melody and chord); noise / dynamics, sub, HPF and chorus differ and are adapted: docs/devices/roland-juno106.md
  ['roland-jx8p', 'roland-jx10', 'roland-mks70'], // the same 44 tone settings and record; patches differ (JX-10 and MKS-70 share theirs): docs/devices/roland-jx10.md
  ['korg-cx3', 'korg-bx3'], // one system program, the same programs and messages: docs/devices/korg-cx3.md
  ['korg-dw8000', 'korg-ex8000'], // the same programs and messages: docs/devices/korg-dw8000.md
  ['roland-em20', 'roland-em30', 'roland-em50'],
  ['roland-e96', 'roland-e86'], // the same tones and address map: docs/devices/roland-e96.md
  ['roland-sc55', 'roland-sc155'], // the same tones, kits and limits: docs/devices/roland-sc55.md
  ['roland-sc88', 'roland-sc88vl'], // the same memory, tones and ranges: docs/devices/roland-sc88.md
  ['roland-sc88pro', 'roland-sk88pro'], // the same memory: docs/devices/roland-sk88pro.md
  ['roland-jv90', 'roland-jv1000'], // the same patches, performances and waves; the JV-90's 15 extra rhythm keys are cut: docs/devices/roland-jv80.md
  ['roland-xp50', 'roland-xp60'], // the same patches: docs/devices/roland-xp50.md
  ['roland-jv1010', 'roland-xp30'], // the same bytes and ranges; the XP-30's Orchestral and Techno sounds need those boards in a JV-1010: docs/devices/roland-xp30.md
  ['roland-scc1', 'roland-scb55'], // the same tones and kits; 24 and 28 voices, so loading still goes through their translator
  ['asm-hydrasynth-explorer', 'asm-hydrasynth-desktop', 'asm-hydrasynth-keyboard', 'asm-hydrasynth-deluxe'], // one patch format
  ['kawai-ca97', 'kawai-ca67'], // one program, files and sounds go both ways: docs/devices/kawai-ca97.md
];

const GROUP = new Map(COMPATIBLE.flatMap((g) => g.map((id) => [id, g])));

/** The devices compatible with `id`, itself first. */
export const compatibleIds = (id) => (id ? [id, ...(GROUP.get(id) || []).filter((x) => x !== id)] : []);

/** True when a search for device `wanted` should count something tagged `id`. */
export const sameDevice = (wanted, id) => !!wanted && (id === wanted || (GROUP.get(wanted) || []).includes(id));
