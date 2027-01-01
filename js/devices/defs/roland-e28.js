// Roland E-28 Intelligent Keyboard (1996), from its MIDI Implementation and owner's manual: roland-e96-common.js, docs/devices/roland-e28.md.
import { dt1, rq1 } from '../../core/midi/roland.js';
import { intelligentSynth } from './roland-e96-common.js';
import { E28_STYLES, E28_TONES } from './roland-e28-data.js';

/** The recorder has a model number of its own. One request brings 54 messages: 652 bytes of pointers (50 00 00), then 6144 of the song (20 00 00). */
export const SONG_MODEL = [0x78], SONG = { at: [0x20, 0, 0], size: 0x30 * 128, pointersAt: [0x50, 0, 0], pointers: 5 * 128 + 12, messages: 54 };
const isSong = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && raw[3] === SONG_MODEL[0] && raw[4] === 0x12;
const songRequest = { label: 'Song of the recorder', bytes: (ctx) => rq1(SONG_MODEL, ctx?.deviceId ?? 0x10, SONG.at, SONG.size), accept: isSong, expect: SONG.messages, seconds: 6, gap: 50, retry: 1, timeout: 3000 };

const def = intelligentSynth({
  id: 'roland-e28', name: 'E-28', tones: E28_TONES, kitNames: ['STANDARD', 'ROOM', 'POWER', 'ELECTRONIC', 'TR-808', 'JAZZ', 'BRUSH', 'ORCHESTRA', 'SFX'], styles: E28_STYLES, options: { voices: 24 },
  coverage: 'Edits the GS sound module of the E-28: 16 parts, both drum maps, reverb, chorus and master settings. Chooses styles and their sections. A complete dump also holds the song of the recorder. Made from the manuals, not checked on a unit.',
  midiNotes: ['Parts of the arranger: 2 Acc. Bass, 4 Upper 1, 5 Acc. 1, 6 Acc. 2, 7 Acc. 3, 8 Manual Bass, 10 Acc. Drums, 11 Lower, 13 Upper 2, 16 Manual Drums. Parts 1, 3, 9 and 12 only play what comes in over MIDI.', 'Notes on channel 14 give the chords of the arranger.', 'Its MIDI channels cannot be changed on the panel.'],
});
def.fullDump.push(songRequest);
def.requests.push({ label: songRequest.label, bytes: songRequest.bytes });
const { describe, simulate } = def;
def.describe = (raw) => (isSong(raw) ? 'E-28 recorder song' : describe(raw));
def.simulate = () => {
  const u = simulate(), block = (at, size) => Array.from({ length: Math.ceil(size / 128) }, (_, i) => dt1(SONG_MODEL, 0x10, [at[0], i, 0], new Array(Math.min(128, size - i * 128)).fill(0)));
  return { ...u, handle: (raw, ...x) => (raw[0] === 0xf0 && raw[3] === SONG_MODEL[0] ? (raw[4] === 0x11 && raw[5] === SONG.at[0] ? [...block(SONG.pointersAt, SONG.pointers), ...block(SONG.at, SONG.size)] : null) : u.handle(raw, ...x)) };
};
export default def;
