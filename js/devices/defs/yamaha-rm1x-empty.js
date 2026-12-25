// Yamaha RM1x: the setup of an empty song and an empty style and the UTILITY settings as delivered, as its operating system 1.13
// saves them (run in the project's SH-2 interpreter). Do not edit by hand.
// Hex bytes: v a byte, v*n the byte n times, v+n n bytes counting up from v.

const SONG = '4 b0 0*6 fe*2 20*8 0*2 7f 7e 0 40 7f 1c ff 0*2 c 0 40 7e*8 3f*8 0*32 1*8 0*8 64*16 40*16 7f*16 0*48 40*80 58*16 20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0*33 40*16 0*48 2 0 5 a 10 4 31 43 0 e*2 68 2 0*2 4b 0*3 27 0 1 0 30 0 37 0*3 7f 0*2 1 7f 40*3 7f*3 5*16 0*16 64*16 0*1105 78 0 78 0 78 0 78 0 78 0 78 0 78 0 78 0 78 0 78 0 78 0 78 0 78 0 78 0 78 0 78 0*16 3*16 0*64 1 0 1*2 40 c 0 ff*8 80*8 ff*8 80*8 0+16 0+16 0*129';
const STYLE = '4 b0 0*4 20*8 1c*16 0*16 fe*256 0*514 7e*8 3f*8 0*32 1*8 0*8 64*16 40*16 7f*16 0*48 40*80 58*16 20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0 20 0*33 40*16 0*48 2 0 5 a 10 4 31 43 0 e*2 68 2 0*2 4b 0*3 27 0 1 0 30 0 37 0*3 7f 0*2 1 7f 40*3 7f*3 5*16 0*16 64*16 0*1105 78 0 78 0 78 0 78 0 78 0 78 0 78 0 78 0 78 0 78 0 78 0 78 0 78 0 78 0 78 0 78 0*16 3*16 0*64 fe*512 1 0 1*2 40 c 0 ff*8 80*8 ff*8 80*8 0+16 0+16 0*129';
const UTILITY = '4 0 40 0 2 0 1 0 ff*4 0*2 1 0*3 64 1*2 2 4 0 4 0*4 1 0 1 0*4 1 0 40*2 c 0 ff*8 80*8 ff*8 80*8 0+16 0+16 0*6';

const bytes = (s) => Uint8Array.from(s.split(' ').flatMap((x) => {
  const [v, n] = x.split(/[*+]/), b = parseInt(v, 16);
  return n ? Array.from({ length: Number(n) }, (_, i) => (x.includes('+') ? b + i : b)) : [b];
}));
export const emptySongSetup = () => bytes(SONG);
export const emptyStyleSetup = () => bytes(STYLE);
export const deliveredSettings = () => bytes(UTILITY);
