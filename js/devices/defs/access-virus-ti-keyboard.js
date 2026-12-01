// Access Virus TI Keyboard: the first Virus TI with a 61-key keyboard. The same editor as the TI2 Desktop (access-virus-ti2.js, docs/devices/access-virus-ti2.md).
// The Software Suite 5.1.7's updater writes the first TI's image (vti.bin) to every first TI, whatever the model. Its host
// OS equals the TI2's (vti_2.bin) except the byte at 000A, the low byte of the OS build number (263, the TI2's 261),
// which the updater compares and the host OS never addresses; the same DSP and USB controller code. Its ROM banks: A-S
// the first TI factory sounds (format 8, converted as the OS plays them), T-Z "Empty" singles: 26 banks as on the TI2.
// Same SysEx, the same USB ports ("Virus TI Synth", "Virus TI MIDI": one driver, USB ID 133E:0815) and Virus Control's
// one description "Virus TI Desktop/Polar/Keyboard". Not checked on this model (docs/devices/access-virus-ti-models.md,
// access-virus-ti-keyboard.md).
import { tiModel } from './access-virus-ti2.js';

export default tiModel({ model: "Virus TI Keyboard", note: "the first Virus TI runs the TI2's system software (compared byte for byte: only its version number differs), with the first TI factory sounds in ROM A-S, shown as the Virus plays them. Not checked on this model: the editor was checked on a TI2 Desktop." });
