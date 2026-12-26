// Korg KROME: the pages, what they send and store, the demo unit, files, translators (tests/helpers/korg-m50-demo.js). The unit's own
// program: korg-krome-emu.test.js.
import def, { _test } from '../js/devices/defs/korg-krome.js';
import { demoTests } from './helpers/korg-m50-demo.js';

demoTests(def, _test);
