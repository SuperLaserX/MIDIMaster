// Access Virus TI2 Keyboard: the Virus TI2 with a 61-key keyboard. The same editor as the TI2 Desktop (access-virus-ti2.js, docs/devices/access-virus-ti2.md).
// The Software Suite 5.1.7 has one TI2 OS image (vti_2.bin) and its updater writes it to every TI2, whatever the model
// (it picks the image by generation; the model letter in the serial number only names the unit). The user's TI2 Desktop
// runs that image (its code memory, read by request 3B, equals it), and the host OS has no model check. Same SysEx, the
// same USB ports ("Virus TI Synth", "Virus TI MIDI": one driver, USB ID 133E:0815) and Virus Control's one description
// "Virus TI Desktop/Polar/Keyboard". Not checked on this model (docs/devices/access-virus-ti-models.md, access-virus-ti2-keyboard.md).
import { tiModel } from './access-virus-ti2.js';

export default tiModel({ model: "Virus TI2 Keyboard", note: "the Desktop, Keyboard and Polar run the same TI2 system software (compared byte for byte); the editor was checked on a TI2 Desktop. Not checked on this model." });
