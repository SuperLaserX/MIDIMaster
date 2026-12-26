// Storing live sets in the JUNO-Gi's user memory over MIDI. No manual names it: found in the unit's own OS 1.11 (docs/devices/roland-juno-gi.md, "Storing").
//   - a DT1 to a stored live set goes into the RAM copy at once and a request reads it back;
//   - 98 ms after the last one the OS erases and writes in place what changed of the two flash sectors (128 KB each) that hold all 256 live sets;
//   - a message that arrives in that time stays in the RAM only, until one more comes (the shared store sends it after a pause);
//   - it answers requests in that time, from the RAM copy;
//   - power off while it writes: with either sector missing the unit starts with 256 empty live sets ("INIT LIVE");
//   - after the unit is switched on it loads the live sets one after the other, in about 17 s: one that is not there yet reads as "INIT LIVE";
//   - stored studio sets take a DT1 and are written too, but the unit starts with empty ones: this editor does not write there.

import { parseDt1, addrToInt } from '../../core/midi/roland.js';
import { userStore } from './roland-user-store.js';

// Left alone for so long after the last message. The longest time of the data sheets of such flash memories: 2 sectors x 3.5 s, 117,360 words x 1.024 ms
const WRITE_S = 130;

const LOADED = { empty: 'INIT LIVE', wait: 60000, step: 3000 };

/** io: as of userStore, and lastName(api): the name of the last user live set, which the unit loads last. */
export function gigStore(io, times = {}) {
  const store = shared(io, times), loaded = new WeakSet(), T = Object.assign(store.times, { loadWait: LOADED.wait, loadStep: LOADED.step, ...times });
  /** The copy of what a store replaces must not be of a live set that the unit has not loaded yet: waits until the last one is there, or a minute. */
  async function allLoaded(api) {
    for (const t0 = T.now(); !loaded.has(api.g); await T.sleep(T.loadStep)) {
      const name = await io.lastName(api).catch(() => null);
      if (name === null) { api.toast(`The ${io.N} does not answer. Nothing was stored.`, 'bad'); return false; }
      if (api.g.demo || name.trim() !== LOADED.empty || T.now() - t0 >= T.loadWait) loaded.add(api.g);
      else api.toast(`The editor waits up to a minute: after it is switched on, the ${io.N} loads its live sets.`, 'info', T.loadStep);
    }
    return true;
  }
  const beforeWrite = async (api, msgs) => (!msgs.some((m) => store.holds(m)) || await allLoaded(api) ? store.beforeWrite(api, msgs) : false);
  return { ...store, beforeWrite };
}
const shared = (io, times) => {
  const store = userStore({
    ...io, writeS: WRITE_S, startMs: 1000,
    more: `The manual does not name this function. It was read from the unit's own OS 1.11 and checked in an emulator, not on a real ${io.N}. The time was not measured on a unit: it is the longest one from the data sheets of such flash memories, and the unit is probably much faster. The editor can read only the working memory of the unit. So only a restart after that time proves that the store is kept.`,
    risk: `The ${io.N} then writes the memory of its user live sets again. This can take up to ${Math.ceil(WRITE_S / 60)} minutes. If the power fails in that time, all 256 user live sets can be lost.`,
    safe: `The safe way: send the live set to what plays now, then store it on the ${io.N}.`,
    backup: '"Back up all" reads all user live sets into the Branch Library first: about 4 minutes over a MIDI cable.',
    isBackup: (s) => /^Stored live/.test(s.entry),
    note: () => 'A live set keeps which tones its layers play, with their offsets. Edits on the PCM tone and Rhythm set pages are not stored.',
  }, times);
  return { ...store, holds: (m) => { const p = m[0] === 0xf0 ? parseDt1(Uint8Array.from(m), io.MODEL) : null; return !!p?.ok && io.isUser(addrToInt(p.addr)); } };
};
