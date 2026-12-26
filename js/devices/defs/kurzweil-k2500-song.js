// Songs of the K2500, K2600 and K2661 (object type 112). Their layout is the K2000's, so its module reads and writes them
// (kurzweil-k2000-song.js); here is what differs. Checked against OS 5.01, 4.11 and 1.30 (tools/k2500/os_songs.py,
// tests/kurzweil-k2500-songs-emu.test.js): the new song, every page text, MIDI file import and export.

import * as song from './kurzweil-k2000-song.js';
import { build } from './kurzweil-k2000-protocol.js';
import { dataPatch } from '../patches.js';
import { T } from './kurzweil-k2500-model.js';

/** The control sources these units call by another name, or have in another place, than the K2000. */
const NAMED = { 38: 'ASR2', 39: 'FUN2', 40: 'LFO2', 41: 'LFO2ph', 42: 'FUN4', 44: 'Bal Ctl', 45: 'Pan Ctl', 55: 'Tempo', 68: 'LegatoSW', 75: 'MIDI75' };
const TRIGGER = (id) => (id === 'kurzweil-k2000' ? {} : NAMED);
/** K2600 and K2661: bit 0 of the first arrangement step's byte 7, on the COMMON page (the player reads it as the song starts: 77B00). */
const GM = { key: 'gm', label: 'GM', p: { t: 13, sh: 0, w: 1, r: [[0, 1]] }, offset: 39, texts: ['Off', 'On'] };

/** The COMMON page's fields of a unit. */
export const commonFields = (id) => (['kurzweil-k2600', 'kurzweil-k2661'].includes(id) ? [...song.COMMON_FIELDS, GM] : song.COMMON_FIELDS);

export function fieldText(f, v, songName = null, track = 1, id = '') {
  if (f.texts) return f.texts[v] ?? String(v);
  if (f.key === 'triggerCtl' && TRIGGER(id)[v]) return TRIGGER(id)[v];
  return song.fieldText(f, v, songName, track).trimEnd();
}
export function fieldChoices(f, track = 1, id = '') {
  if (f.texts) return f.texts.map((text, value) => ({ value, text }));
  return song.fieldChoices(f, track)?.map((o) => (f.key === 'triggerCtl' && TRIGGER(id)[o.value] ? { ...o, text: TRIGGER(id)[o.value] } : o)) ?? null;
}

/** A song's settings by name, for the Head Library. */
export function songSettings(id, data, songName = null) {
  const out = song.songSettings(data, songName);
  if (song.commonOffset(data) >= 0) for (const f of commonFields(id)) if (f.texts || f.key === 'triggerCtl') out.Common[f.label] = fieldText(f, song.readField(data, f), songName, 1, id);
  return out;
}

/** A song as a Head Library patch: its settings by name, and the unit's own WRITE message. */
export function songPatch(entry, { id, name, data, file = '' }) {
  let settings;
  try { settings = songSettings(entry.id, data); } catch { settings = undefined; }
  return dataPatch(entry, `Song ${id}`, [build.write(0, T.SONG, id, 0, name, data)], { kind: 'song', name: name || `Song ${id}`, settings, source: { file, slot: `Song ${id}` } });
}
