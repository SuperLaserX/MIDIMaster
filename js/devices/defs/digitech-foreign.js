// SysEx for another product never goes to a DigiTech unit. Two of them stop listening after such a message: the Studio Vocalist and the Vocalist
// Workstation 1.02 show "Invalid Sysex Header" and ignore all MIDI until Exit is pressed, and a TSR-24S (TSR-24) takes no program any more until it is
// switched off when a program comes with another first maker byte. Seen in emulators of their own OSs (docs/devices/digitech-tsr24s.md, digitech-studiovocalist.md).
//   Object.assign(def, onlyOwn(def, isOurs, name[, all]))   all: the SysEx Console refuses what skipOnSend refuses, too
export const foreign = (isOurs, name) => (raw) => (raw?.[0] === 0xf0 && raw[1] !== 0x7e && raw[1] !== 0x7f && !isOurs(raw) ? `SysEx message(s) that are not for the ${name}` : null);
export function onlyOwn(def, isOurs, name, all = false) {
  const other = foreign(isOurs, name), skip = def.skipOnSend;
  const skipOnSend = (raw, ctx) => other(raw) || skip?.(raw, ctx) || null;
  return { skipOnSend, neverSend: all ? (raw) => skipOnSend(raw) : other };
}
