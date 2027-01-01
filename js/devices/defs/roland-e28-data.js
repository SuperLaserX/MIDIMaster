// Roland E-28: tones and styles as its MIDI Implementation prints them (docs/devices/roland-e28.md).
import { TONES } from './roland-e96-data.js';

/** Variations of the E-96 that the E-28 does not have: program (0 first), then their banks. */
const MISSING = { 0x10: [1, 9, 17, 18, 33], 0x11: [1], 0x16: [1], 0x18: [24], 0x19: [9, 32], 0x1f: [16], 0x27: [1], 0x38: [1], 0x41: [8], 0x42: [8], 0x7c: [5], 0x7e: [1] };
export const E28_TONES = TONES.map((p, pc) => p.filter(([bank]) => !MISSING[pc]?.includes(bank)));

// name, CC 0, CC 32: eight in a line, groups 1 to 8
export const E28_STYLES = [
  "Rock,1,21|BalRock,1,22|Rap,33,6|House,2,23|Dance 1,2,24|Dance 2,2,25|Funk,3,12|Contemp,28,8",
  "8 Beat 1,6,23|8 Beat 2,6,24|8 Beat 3,6,25|8 Beat 4,6,26|16 Beat 1,7,25|16 Beat 2,7,26|16 Beat 3,7,27|16 Beat 4,7,28",
  "Boogie,9,5|Rock'N 1,10,17|Rock'N 2,10,8|SlRock 1,5,8|SlRock 2,5,6|Twist,10,18|Ballad 1,4,15|Ballad 2,4,4",
  "Sl Swing 1,13,1|Sl Swing 2,13,2|Swing,12,10|BigBand,13,8|R&B,44,9|Shuffle,15,3|Dixie,11,1|Charlest,11,2",
  "Bossa,22,3|Latin,22,4|Cha Cha,24,2|Merengue,59,2|PopRock,39,11|Rhumba,23,2|Beguine,39,5|Tango,26,2",
  "Samba 1,27,4|Samba 2,27,8|Salsa,25,4|Mambo 1,38,5|Mambo 2,38,1|Reggae,8,3|Fusion,28,9|Baroque,21,1",
  "Sl Waltz,18,2|Jz Waltz,17,6|Waltz,17,5|March,20,2|Foxtrot,34,3|Polka,19,3|D Marsch,20,8|Schlager,39,10",
  "Blues,44,3|Country,16,2|Sevilla,60,0|Sp Rhumba,60,1|Musette,17,14|Fr Waltz,17,15|S Country,16,6|S Boogie,10,15",
].flatMap((line, g) => line.split('|').map((x, i) => { const [name, msb, lsb] = x.split(','); return [`${g + 1}${i + 1} ${name}`, Number(msb), Number(lsb)]; }));
