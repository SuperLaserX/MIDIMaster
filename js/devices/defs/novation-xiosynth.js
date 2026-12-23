// Novation XioSynth (25 and 49 keys), OS 2.1: see novation-xio-common.js and docs/devices/novation-xio.md.

import { xioDefinition, XIO_SETUP } from './novation-xio-common.js';

export default xioDefinition({ id: 'novation-xiosynth', name: 'XioSynth', unitSetup: XIO_SETUP });
