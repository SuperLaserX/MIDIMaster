// How the app behaves where the user decides (intdocs/polish/UX_PROPOSALS.md, section 6). One switch per
// decision: change the value here and nothing else. The shell keeps this object as shell.ux.

export const UX = {
  // D1. At start, with a device used before: 'button' = a Continue button in the Recent card of the device list;
  // 'open' = that device opens at once
  start: 'button',
  // D11. true: a device whose ports are remembered opens on the page it showed last (its Connect page is one click
  // away: the sidebar, or the connection in the top bar); false: every device opens on its Connect page
  resumeLastPage: true,
  // D8. true: the first card of the device list offers demo mode (a simulated unit answers) to a person who has
  // opened no device yet
  simulatedDevice: true,
  simulatedDeviceId: 'korg-m1',
  // D9. false: the audition keyboard is hidden (and the computer keys play nothing) while no device is open
  keyboardWithoutDevice: false,
  // A device opened for the first time, with no ports remembered: true = a port pair that carries the model's
  // name is selected by itself when MIDI starts (the unit then gets the reads of a connection, nothing else)
  portByModelName: true,
  // U15. true: a sound that was changed and not stored is kept on this computer when its device is left, and is in
  // the editor again at the next open (devices/generic/kept.js); nothing is sent then. false: nothing is kept
  keepEdits: true,
};
