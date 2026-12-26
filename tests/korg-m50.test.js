// Korg M50: the pages, what they send and store, the demo unit, files, translators (tests/helpers/korg-m50-demo.js). The unit's own
// program: korg-m50-emu.test.js.
import def, { _test } from '../js/devices/defs/korg-m50.js';
import { demoTests } from './helpers/korg-m50-demo.js';

demoTests(def, _test);
