// Port names as Chrome's Web MIDI gives them, so a port chosen with one is found with the other (settings keep names).
//   Windows  the driver's own name, by both (duplicates and a "2- " in front come from Windows itself)
//   Linux    RtMidi: "client:port 20:0"; Chrome: the port's name alone
//   macOS    RtMidi: the endpoint's name with its device's; Chrome: the endpoint's display name, as a rule the same
// (Chrome's midi_manager_win.cc, _alsa.cc and _mac.cc, read 2026-12-22; compared on hardware on Windows only)

export function portName(raw, platform = process.platform) {
  if (platform !== 'linux') return raw;
  const m = /^(.*) \d+:\d+$/s.exec(raw);
  if (!m) return raw;
  const cut = m[1].indexOf(':');
  return (cut < 0 ? m[1] : m[1].slice(cut + 1)) || m[1];
}

/** Ports not offered: Windows' software synth (Chrome leaves it out too) and, on Linux, this program's own ends. */
export function usable(raw, platform = process.platform) {
  if (platform === 'win32') return raw !== 'Microsoft GS Wavetable Synth';
  if (platform === 'linux') return !/^RtMidi (Input|Output) Client:/.test(raw);
  return true;
}
