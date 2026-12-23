// Clavia Nord Lead 2 (1997; OS 1.04): programs, percussion kits and performances. The family's shared code and what its OSes do:
// clavia-nordlead-common.js, docs/devices/clavia-nordlead.md.
import { nordLead } from './clavia-nordlead-common.js';

export default nordLead('nl2', {
  coverage: "Edits the Nord Lead 2's programs, percussion kits and performances: every byte with the unit's own lists, live by controllers or as whole sounds in slots A-D. Reads and stores programs, kits and performances (internal 1-40 and the memory card), and takes a complete dump that can be sent back.",
});
