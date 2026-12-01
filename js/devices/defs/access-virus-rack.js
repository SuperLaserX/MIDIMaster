// Access Virus Rack (2000; Rack Classic from OS 2.0): the Virus B's sound engine in a rack, with its own OS. This
// editor is built from the latest one in the collection, Rack Classic OS 2.1 build 071 (31.01.03, the update
// Virus_rackC_OSR210x071_INT, first file of the T version), read and run in an emulator of its 8051 host
// (tools/virus/abc_host.py, tools/virus/abc; docs/devices/access-virus-rack.md): its 11 edit modes and the value knob
// with four parameter knobs (the code the Rack XL's OS 6.5 was made from), B sounds (format 6), banks RAM A-B and
// ROM C-H, 128 multis. Editor: access-virus-abc.js.
import { RX } from './access-virus-abc-rx.js';
import { abcModel, busyRack, BANKS_AH, RACK_PANEL, RACK_LIVE_IN } from './access-virus-abc.js';
import * as T from './access-virus-rack-os.js';

export default abcModel({
  model: 'Virus Rack', id: 'access-virus-rack', rx: RX.rackc, busy: busyRack, T, banks: BANKS_AH, panel: RACK_PANEL, liveIn: RACK_LIVE_IN,
  note: 'built from its own system software (Rack Classic OS 2.1).',
});
