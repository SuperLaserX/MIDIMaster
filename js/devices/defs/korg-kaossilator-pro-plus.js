// Korg Kaossilator Pro+ (2012): the Kaossilator Pro with 250 programs and four more scales. docs/devices/korg-kaossilator-pro.md
import { kaossilator } from './korg-kaossilator.js';
import { PLUS } from './korg-kaossilator-names.js';
import { SCALES } from './korg-kaossilator-data.js';

export default kaossilator({ id: 'korg-kaossilator-pro-plus', name: 'Kaossilator Pro+', product: 0x1b, programs: PLUS, scales: SCALES.plus, version: 4 });
