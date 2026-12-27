// Boss GT-1000 guitar effects processor (docs/devices/boss-gt1000.md). The pages are in boss-gt1000-kit.js.
import { gt1000Editor } from './boss-gt1000-kit.js';

const { def, _test } = gt1000Editor({
  core: false, name: 'GT-1000', family: 'boss-gt1000',
  coverage: 'Edits what Roland documents for the GT-1000 (4.02): patches with their chain, effects, assigns and pedals, the pedalboard, the system settings and the STOMPBOX names. The settings of a STOMPBOX stay on the unit. Its OS is encrypted: undocumented functions may be missing. Not checked on hardware.',
});
export default def;
export { _test };
