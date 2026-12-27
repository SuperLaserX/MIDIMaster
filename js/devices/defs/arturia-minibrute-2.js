// Arturia MiniBrute 2, the keyboard: js/devices/defs/arturia-minibrute2-def.js.
import { miniBrute2 } from './arturia-minibrute2-def.js';

export default miniBrute2({ name: 'MiniBrute 2', s: false, banks: 1, count: 8, one: 'Sequence', ports: /mini ?brute ?2(?! ?s)/i });
