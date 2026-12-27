// Boss GT-1000CORE guitar effects processor (docs/devices/boss-gt1000.md). The pages are in boss-gt1000-kit.js.
import { gt1000Editor } from './boss-gt1000-kit.js';

const { def, _test } = gt1000Editor({
  core: true, name: 'GT-1000CORE', family: 'boss-gt1000core',
  coverage: 'Edits what Roland documents for the GT-1000CORE (2.02): patches with their chain, effects, assigns and pedals, the system settings and the STOMPBOX names. The settings of a STOMPBOX stay on the unit. Its OS is encrypted: undocumented functions may be missing. Not checked on hardware.',
});
export default def;
export { _test };
