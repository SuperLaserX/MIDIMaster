// An SPD-11 patch as one of the SPD-20 and back. Both units have the same patch; the SPD-20 has all 255 instruments of the SPD-11 under other numbers, 54 of them
// under another name (their manuals; docs/devices/roland-spd-20.md). No DOM.
import { LISTS as LISTS20 } from './roland-spd20-data.js';
import { LISTS as LISTS11 } from './roland-spd11-data.js';

const RENAMED = new Map(('Electronic Kick=Electronic Kick 2|Rap Kick=Rap Kick 1|TR-808 Kick=TR-808 Kick 1|TR-909 Kick=TR-909 Kick 1|Acoustic Snare=TD-7 Acoustic Snare|Electronic Snare=Electronic Snare 2|Loose Snare=Loose Snare Hard|'
  + 'Ring Snare=Ring Snare Hard|TR-808 Snare=TR-808 Snare 1|Ambient Side Stick=Ambient Cross Stick|Hall Side Stick=Hall Cross Stick|TR-808 Side Stick=TR-808 Cross Stick|Metal Side Stick=Metal Cross Stick|Chinese Cymbal 1=Chinese Cymbal 2|'
  + 'Chinese Cymbal 2=Chinese Cymbal 3|Ride Cymbal=Ride Cymbal 1|Ride Bell Cymbal=Ride Bell Cymbal 1|Shaker=Shaker 1|Tambourine=Tambourine 1|Timbale High=Timbale High Rim Shot|Vibra-Slap=Vibra Slap|'
  + 'Agogo=Agogo 3|Pandiero Mute=Pandeiro 2 Mute|Pandiero Slap=Pandeiro 2 Slap|Pandiero Open 1=Pandeiro 2 Open|Pandiero Open 2=Pandeiro 3|Surdo Rim=R-8 Surdo Rim|Surdo Mute=R-8 Surdo Mute|'
  + 'Surdo Open=R-8 Surdo Open|Tamborim 1=Tamborim 1 Open|Tamborim 2=Tamborim 2 Open|Whistle Short=Samba Whistle Short|Whistle Long=Samba Whistle Long|Gong Large=Large Gong|Gong Small=Small Gong|'
  + 'Chekere=Shekere|Djembe 1=Djembe 2|Djembe 2=Djembe 3|Djembe 3=Djembe 4|Talking Drum=Talking Drum 2|Tabla Na 1=Tabla 2 Na 1|Tabla Na 2=Tabla 2 Na 2|'
  + 'Tabla Tun=Tabla 2 Tun|Tabla Te=Tabla 2 Te|Baya Ge=Baya 2 Ge|Darbuk=Darbuka 2|Tsuzumi=Tsuzumi 2|Timpani=Timpani 2|Brass Hit Short=Brass Hit 3 Short|'
  + 'Brass Hit Long=Brass Hit 3 Long|Chink=Iron Hammer|High Q 1=High-Q 1|High Q 2=High-Q 2|Reverse High Q=Reverse High-Q').split('|').map((t) => t.split('=')));
const names = (lists) => lists.flatMap(([, , t]) => t.split('|')), N20 = names(LISTS20), N11 = names(LISTS11), SOUND = 17;
/** The number of each SPD-11 instrument in the SPD-20. */
export const TO20 = N11.map((n) => N20.indexOf(RENAMED.get(n) ?? n));
const A = { common: 9, split: 7, off: N20.length + 1 }, B = { common: 8, split: 4, off: N11.length };
/** near: the sounds whose instrument the other unit does not have; other(number) gives one for them. */
function convert(from, to, d, number, start) {
  const o = new Uint8Array(to.common + 32 * SOUND); o.set(start); o.set(d.subarray(0, 8)); let near = 0;
  for (let i = 0; i < 32; i++) {
    const a = from.common + i * SOUND, b = to.common + i * SOUND, n = (d[a] << from.split) | d[a + 1]; o.set(d.subarray(a, a + SOUND), b);
    let k = n === from.off ? to.off : number(n, d[a + 9]); if (k < 0) { near++; k = -1 - k; }
    o[b] = k >> to.split; o[b + 1] = k & ((1 << to.split) - 1);
    if (to === B) { o[b + 8] = Math.min(16, o[b + 8]); o[b + 11] = Math.min(40, o[b + 11]); } // no program change pads, no ALt gate time
  }
  return { data: o, near };
}
/** The pedal of an SPD-11 sends controller 1. */
export const from11 = (d) => convert(B, A, d, (n) => TO20[n], [0, 0, 0, 0, 0, 0, 0, 0, 1]);
/** nearest(name) -> an SPD-11 instrument or -1; forNote(note) -> one. */
export const from20 = (d, nearest, forNote) => convert(A, B, d, (n, note) => { const k = TO20.indexOf(n); if (k >= 0) return k; const near = N20[n] ? nearest(N20[n]) : -1; return -1 - (near >= 0 ? near : forNote(note)); }, []);
