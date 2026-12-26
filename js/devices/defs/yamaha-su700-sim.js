// A simulated SU700 (the demo and the tests): it takes what its operating system takes over MIDI, notes and the controllers of the song, and
// answers nothing.

import * as L from './yamaha-su700-live.js';

export function su700Simulator() {
  const state = { channels: L.init(), notes: [] };
  return {
    state,
    handle(raw) {
      if ((raw[0] & 0xf0) === 0x90 && raw[2]) state.notes.push([raw[0] & 15, raw[2]]);
      state.channels = L.apply([raw], state.channels).data;
      return [];
    },
  };
}
