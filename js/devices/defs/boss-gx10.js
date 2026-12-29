// Boss GX-10 guitar and bass effects processor (docs/devices/boss-gx100.md). The pages are in boss-gx100-kit.js.
import { gx100Editor } from './boss-gx100-kit.js';

const { def, _test } = gx100Editor({
  name: 'GX-10',
  coverage: 'Edits what Roland documents for the GX-10 (1.05): memories with their effects, chain, knobs, controls, assignments and MIDI messages, and the system settings. The settings of an effect are numbers: Roland does not say which number is which setting. Its OS is encrypted: undocumented functions may be missing. Not checked on hardware.',
});
export default def;
export { _test };
