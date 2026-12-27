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
  // D5 / U7. Ctrl + this letter (Cmd on a Mac) opens the search over pages, settings, actions and devices; '' : no key,
  // the button in the top bar stays
  searchKey: 'k',
  // U12. true: the sidebar of an open device has its pages in groups (Sounds, Patterns, Unit, Library, Tools);
  // false: one list
  navGroups: true,
  // UI 10. true: Rec on a pattern page arms the recording (its options show, Play starts it with the count-in; while the
  // pattern plays, Rec starts it at once); false: Rec always starts at once and the options are always there
  recordArm: true,
  // UI 21. A drop-down list of more choices than this opens with a search line at its top (core/ui/longlist.js);
  // 0: every list opens as the browser shows it
  listSearch: 40,
  // true: a card with the frequencies and gains of an equalizer shows its curve, found by the names of the settings
  // (devices/generic/eqfind.js); false: only the curves that a definition describes itself (groupInfo.eq)
  eqByName: true,
  // true: one value for each key (tunings, scales) is a table with a row for each octave or part (devices/generic/keytable.js);
  // false: a knob or a box for each key
  keyTables: true,
  // true: twelve or more equal cards of a tab are one table, a row for each card (found by devices/generic/rowtable.js, or a
  // section says so: rows: {match, title}; rowTable: false keeps its cards);
  // false: a card for each
  rowTables: true,
};
