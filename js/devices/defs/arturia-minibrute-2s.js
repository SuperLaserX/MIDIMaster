// Arturia MiniBrute 2S, with pads and 64 patterns: js/devices/defs/arturia-minibrute2-def.js.
import { miniBrute2 } from './arturia-minibrute2-def.js';

export default miniBrute2({ name: 'MiniBrute 2S', s: true, banks: 4, count: 16, one: 'Pattern', ports: /mini ?brute ?2 ?s/i });
