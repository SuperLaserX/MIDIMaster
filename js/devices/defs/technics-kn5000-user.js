// Technics SX-KN5000: the pages User sound, User kit and Drum sound. The unit takes its sound memory only as a whole, so the pages
// edit one sound, the kit or one drum sound, put it in the copy (technics-kn5000-banks.js), and the copy is sent.
import { toast } from '../../core/ui/dom.js';
import * as D from './technics-kn5000-data.js';
import * as S from './technics-kn5000-sound.js';
import * as P from './technics-kn5000-params.js';
import { unit, readBank, setBank, bankIn } from './technics-kn5000-banks.js';
import { soundToCommon, soundFromCommon, drumToCommon, drumFromCommon, kitToCommon, kitFromCommon } from './technics-kn5000-translate.js';

/** The characters that the unit offers for a name. */
const CHARS = new Set(Array.from(' ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!"#$%&\'()+-*/=,.@:;?\\^_`|~<>[]', (c) => c.charCodeAt(0)));
const nameField = (length) => ({ length, get: (d) => D.nameOf(d, 0, length), set: (d, t) => D.putName(d, t, 0, length), allow: (c) => CHARS.has(c), help: `Up to ${length} characters.` });
const STEP = 'Open one below, change it, press Put in the copy, then use Send on the Memories page.';
const put = (g, at, data, text) => { if (!unit.sounds) { toast('Read the user sounds on the Memories page first.', 'warn'); return; } const b = unit.sounds.slice(); b.set(data, at); setBank(g ?? unit.g, 'sounds', S.sealBank(b), { edit: true }); toast(`${text} is in the copy. Send it on the Memories page.`, 'good'); };
const need = async (api) => { if (!unit.sounds) await readBank(api.g, 'sounds'); return unit.sounds; };
/** One piece in a message with its own address: for files only, the unit takes the whole memory. */
const piece = (at, d) => D.write(D.AT.sounds + at, d);
export const pieceIn = (m) => { if (m?.cmd !== D.CMD.write || m.addr < D.AT.sounds || m.addr >= D.AT.sounds + S.BANK_SIZE) return null; const at = m.addr - D.AT.sounds, n = m.data.length; return n === S.SOUND_SIZE ? ['sound', (at - 16) / S.SOUND_SIZE] : n === S.KIT_SIZE ? ['kit', 0] : n === S.DRUM_SIZE ? ['drum', (at - S.drumAt(0)) / S.DRUM_SIZE] : null; };
const from = (kind, at, size) => (msgs) => { for (const r of msgs) { const m = D.parse(r); if (pieceIn(m)?.[0] === kind) return m.data; } const b = bankIn('sounds', msgs); return b ? b.slice(at(), at() + size) : null; };
const putAction = (at, text) => ({ label: 'Put in the copy', title: 'Puts it in its place in the copy of the Memories page. Nothing goes to the unit yet.', run: (api) => put(api.g, at(), api.data, text()) });
const init = (make, title) => ({ label: 'Init', title, run: (api) => { api.setData(make()); } });
const placeText = (n) => `Memory ${S.soundPlace(n)}`;
const FILTER = Object.fromEntries(['Pitch envelope', 'Amplitude envelope', 'Filter envelope'].map((x) => [x, { note: 'Times are 0 to 100. Levels are from -50 to +50, those of the amplitude 0 to 100.' }]));

const soundPiece = () => S.soundAt(unit.sound);
export const sound = {
  key: 'sound', page: 'User sound', icon: '★', label: 'User sound', size: S.SOUND_SIZE, init: S.initSound, params: S.SOUND, sections: S.SOUND_SECTIONS, cols: 3, groupInfo: FILTER, notLive: true,
  name: (d) => D.nameOf(d, 0), nameField: nameField(16), note: `One of the 40 user sounds (MEMORY A and B on the unit). ${STEP}`,
  actions: [putAction(soundPiece, () => placeText(unit.sound)), init(S.initSound, 'A plain sound of one tone')],
  slots: {
    label: 'User sounds', banks: [['a', 'Memory A'], ['b', 'Memory B']], count: 20, slotLabel: (b, i) => S.soundPlace(i + (b === 'b' ? 20 : 0)), needs: 'reply',
    names: (b) => (unit.sounds ? Array.from({ length: 20 }, (_, i) => D.nameOf(unit.sounds, S.soundAt(i + (b === 'b' ? 20 : 0)))) : null), note: () => 'The first read gets all user sounds and takes about 35 seconds.',
    fetch: async (api, b, i) => { const x = await need(api); unit.sound = i + (b === 'b' ? 20 : 0); return x.slice(S.soundAt(unit.sound), S.soundAt(unit.sound + 1)); },
  },
  toSyx: (d) => piece(soundPiece(), d), fromSyx: from('sound', soundPiece, S.SOUND_SIZE), toCommon: soundToCommon, fromCommon: soundFromCommon,
};
export const kit = {
  key: 'kit', page: 'User kit', icon: '◍', label: 'User kit', size: S.KIT_SIZE, init: S.initKit, params: S.KIT, sections: S.KIT_SECTIONS, cols: 3, notLive: true,
  name: (d) => D.nameOf(d, 0), nameField: nameField(16), note: 'The user drum kit: where each key gets its drum sound, and the controllers. The drum sounds are on the page Drum sound. Put changes in the copy, then use Send on the Memories page.',
  fetch: async (api) => (await need(api)).slice(S.kitAt(), S.kitAt() + S.KIT_SIZE),
  actions: [putAction(S.kitAt, () => 'The user kit'), init(S.initKit, 'Each key plays its own drum sound')],
  toSyx: (d) => piece(S.kitAt(), d), fromSyx: from('kit', S.kitAt, S.KIT_SIZE), toCommon: kitToCommon, fromCommon: kitFromCommon,
};
const drumPiece = () => S.drumAt(unit.note), drumNow = () => unit.sounds.slice(S.drumAt(unit.note), S.drumAt(unit.note + 1));
export const drum = {
  key: 'drum', page: 'Drum sound', icon: '●', label: 'Drum sound', size: S.DRUM_SIZE, init: S.initDrum, params: S.DRUM, sections: S.DRUM_SECTIONS, cols: 3, notLive: true,
  name: (d) => D.nameOf(d, 0, S.DRUM_NAME), nameField: nameField(S.DRUM_NAME), note: 'The drum sound of one key of the user kit. Choose the key, change the sound, press Put in the copy, then use Send on the Memories page.',
  target: { label: 'Key', title: 'The key of the user kit that this page edits', options: () => Array.from({ length: 128 }, (_, n) => [n, `${P.noteName(n)} (${n})${unit.sounds ? ` ${D.nameOf(unit.sounds, S.drumAt(n), S.DRUM_NAME)}` : ''}`]), value: () => unit.note, set: (v) => { unit.note = Number(v); if (unit.sounds) unit.g?.setObjectData?.('drum', drumNow(), { fromUnit: true }); } },
  fetch: async (api) => { await need(api); return drumNow(); },
  actions: [putAction(drumPiece, () => `The drum sound of ${P.noteName(unit.note)}`), init(S.initDrum, 'A plain drum sound of one tone')],
  toSyx: (d) => piece(drumPiece(), d), fromSyx: from('drum', drumPiece, S.DRUM_SIZE), toCommon: drumToCommon, fromCommon: drumFromCommon,
};
/** The sounds of a dump for the Head Library. A place that was never used is left out. */
export function soundItems(msgs) {
  const b = bankIn('sounds', msgs), out = []; const add = (key, label, object, at, size, n = 16) => { const data = b.slice(at, at + size); if (data.subarray(0, n).some((v) => v > 32)) out.push({ key, label, name: D.nameOf(data, 0, n), object, data, msgs: [piece(at, data)] }); };
  if (b) { for (let n = 0; n < S.SOUNDS; n++) add(`us${n}`, placeText(n), 'sound', S.soundAt(n), S.SOUND_SIZE); add('kit', 'User kit', 'kit', S.kitAt(), S.KIT_SIZE); for (let n = 0; n < 128; n++) add(`dr${n}`, `Drum ${P.noteName(n)}`, 'drum', S.drumAt(n), S.DRUM_SIZE, S.DRUM_NAME); }
  msgs.forEach((r, i) => { const m = D.parse(r), x = pieceIn(m); if (x) out.push({ key: `one${i}`, label: x[0] === 'sound' ? placeText(x[1]) : x[0] === 'kit' ? 'User kit' : `Drum ${P.noteName(x[1])}`, name: D.nameOf(m.data, 0, x[0] === 'drum' ? S.DRUM_NAME : 16), object: x[0], data: m.data, msgs: [r] }); });
  return out;
}
