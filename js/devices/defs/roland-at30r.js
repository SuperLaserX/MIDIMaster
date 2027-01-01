// Roland Atelier AT-30R: the AT-20R with a Symphonic layer on both keyboards and more voices (roland-at20r.js, docs/devices/roland-at20r.md).
import { atelierR } from './roland-at20r.js';

const AT30R = atelierR({ id: 'roland-at30r', name: 'AT-30R', big: true });
export const _test = AT30R._test;
export default AT30R.def;
