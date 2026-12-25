// Yamaha RS7000: an empty song, an empty style, their mixer and the Utility settings as delivered, as its operating system 1.22 saves them (run
// in the project's SH-3 emulator). Made by a script; do not edit by hand.
// Hex bytes: v a byte, v*n the byte n times, v+n n bytes counting up from v. TRACK stands for the settings of one track.

const TRACK = '0*2 64 0 5 0*8 78 0 3 0*76', SECTION = '1c 3 fe*16 0*48';
const TAIL = '0 ff 0 1 ff 1 2 ff 2 3 ff 3 4 ff 4 5 ff 5 6 ff 6 7 ff 7 8 ff 8 9 ff 9 a ff a b ff b c ff c d ff d e ff e f ff f 1 0 1*2 0*4 83 0 84 0 85 0 81 0 87 0 82 0 4c 0 10 0 11 0 4d 0*3 5 0 5e 0 5d 0 5b 0 7 0 49 0 4b 0 12 0 48 0 50 0 51 0 52 0 53 0 8e 0 8f 0 90 0 91 0 4a 0 47 0 13 0';
const HEAD = '41 30 35 33 32 20*3 31 2e 30*2 20*36 4 b0', INPUT = '1*2 5a 40 0*3 7f 5a 40 0*3 7f';
const SONG = [HEAD, '0*6 40 1c ff*2 0 ff*2 0*5 fe*10', INPUT, '0*2', ...Array(16).fill(TRACK), TAIL, '0*66 64 0 5 0*8 78 0 3 0*28'];
const STYLE = [HEAD, '0*2 fe*512 ff*2 0 ff*2 0*5 fe*10', INPUT, '0*2', ...Array(16).fill(SECTION), ...Array(16).fill(TRACK), TAIL, '0*82'];
const MIXER = '0*2 20*2 0*3 c 20*16 2a*18 0*62 4 0 40 7f', EFFECTS = '1 10 0 5 0 10 0 5 0 40 0 4 0 31 0 a 0 3 0 40 0 8 40*2 2 50 0 b 0 40 0 4a 0 50 0 a 0 1c 0 40 0 2e 0 40 0*2 40*2 0*2 9 30 0 1e 0 1 0 30 0 70 0 50 0 7f 0 2e 0 40 0 2e 0 40 0 a 0*3 40 0*6 40*2 0*2';
const PART = '0*2 64 40*2 0 1 0*3 36 40*2 0 e7 0*3 7f 2 0 40 b 40*3 0*3 6 40*16 1 0 1 0 1 40*2 0 80 20 0 58 40*16 0 1 60 0 40 0*2';
const SETTINGS = 'de ad fa ce 1 ff*27 0*9 1 0*54 4 0*2 4 0 1 2 1 0*2 1 0*5 1 2 1 0 1 0*4 1*14 0*25 40*4 0 e 0 1a 0 2d 0 34 a*4 4 1 2 3 0 1 0 3a 0 55 0*27 2 3 9 0 4a 0 1 0 2 0 38 0*3 4 0 23 0 5a 0*3 7f 0*5 1c 0 40 0 2f 0 40 2 1 4 6 0 5 0 18 0 62 0*3 60 0 5 0 38 0*3 1c 0 40 0 2e 0 40 0*8 4 1 2 3 0 7 0 45 0 42 0 42 0 38 0*23 1 5 7 0 60 0 40 0*3 3c 0 1 0 1d 0 28 0 5e 0 1c 0 41 0 28 0 40 0*9 1 2 3 0 14 0 3 0*3 a 0 46 0*2 5 dc 6 a4 6 40 0 61 0 5 0 7f 0*9 1 4 3 0 1 0 5a 0 4 0 5 0 2b 0 1e 0*5 1 0 7f 0*13 1 2 3 0 2 0 20 0*5 2 0 7f 0 3 0 40 0*3 7f 0*5 1c 0 40 0 2e 0 40 0*16 3e 0*97855';

const bytes = (s) => Uint8Array.from(s.split(' ').flatMap((x) => {
  const [v, n] = x.split(/[*+]/), b = parseInt(v, 16);
  return n ? Array.from({ length: Number(n) }, (_, i) => (x.includes('+') ? b + i : b)) : [b];
}));
const ascii = (s) => Array.from(s, (c) => c.charCodeAt(0));
/** The mixer of a new song or style: the kit on tracks 1-8, a synth voice on 9-16. */
function mixer(kind) {
  const parts = Array.from({ length: 16 }, (_, p) => { const b = [p < 8 ? 0x7e : 0x3f, ...bytes(PART)]; if (p > 7) b[0x4c] = 2; if (p === 9) b[0x14] = b[0x33] = 0; return b; });
  return [...ascii(`RS7000  ${kind}  VCV1.00   `), ...bytes(`${MIXER} ${EFFECTS}`), ...parts.flat(), 0xfe, 0xfe, 0xfe, 0xfe];
}
const none = () => Array(0x200).fill(255); // no sample voices
/** Setup, mixer and sample voices, one behind the other, as yamaha-rs7000-files.js keeps them. */
export const emptySongSetup = () => Uint8Array.from([...bytes(SONG.join(' ')), ...mixer('SONG'), ...none()]);
export const emptyStyleSetup = () => Uint8Array.from([...bytes(STYLE.join(' ')), ...mixer('PATT'), ...none()]);
export const deliveredSettings = () => bytes(SETTINGS);
