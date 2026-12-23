// Clavia Nord Lead 2X (2003): programs, percussion kits and performances. The family's shared code and what its OSes do:
// clavia-nordlead-common.js, docs/devices/clavia-nordlead.md.
import { nordLead } from './clavia-nordlead-common.js';

export default nordLead('nl2x', {
  coverage: "Edits the Nord Lead 2X's programs, percussion kits and performances: every byte with the unit's own lists, live by controllers or as whole sounds in slots A-D. Reads all ten program banks, the kits and the performances, stores the writable ones, and takes a complete dump that can be sent back.",
});
