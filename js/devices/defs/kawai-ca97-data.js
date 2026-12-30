// Kawai CA97 and CA67: the bytes of a registration, its lists and the files of the USB memory. Read from their programs (1.10) and checked
// by running them (tools/kawai/ca97_machine.py, tests/kawai-ca97-*-emu.test.js); docs/devices/kawai-ca97.md.
//
// A registration is 624 bytes: 0 name (16), S what plays (56), R effect, reverb and Virtual Technician of its sound (552).
export const SIZE = 0x270, S = 0x10, R = 0x48, COUNT = 16, UNKNOWN = 0x80;

const ALL = `SK ConcertGrand|EX ConcertGrand|SK-5 GrandPiano|Jazz Clean|Jazz Old School|Warm Grand|Warm Grand 2|Standard Grand|Pop Grand|Pop Grand 2|Pop Piano|New Age Grand|Upright Piano|Modern Piano|Boogie Piano|Honky Tonk|Classic E.Piano|60's E.P.|Modern E.P.|Classic E.P. 2|New Age E.P.|Crystal E.P.|Modern E.P. 2|Modern E.P. 3|Jazz Organ|Blues Organ|Ballad Organ|Gospel Organ|Drawbar Organ|Drawbar Organ 2|Drawbar Organ 3|Drawbar Organ 4|Church Organ|Diapason|Full Ensemble|Diapason Oct.|Chiffy Tibia|Principal Oct.|Principal Choir|Baroque|Harpsichord|Harpsichord Oct|Vibraphone|Clavi|Marimba|Celesta|Harpsichord 2|Bell Split|Slow Strings|String Pad|Warm Strings|String Ensemble|Soft Orchestra|Chamber Strings|Harp|Pizzicato Str.|Choir|Pop Ooh|Pop Aah|Choir 2|Jazz Ensemble|Pop Ensemble|Slow Choir|Breathy Choir|New Age Pad|Atmosphere|Itopia|Brightness|New Age Pad 2|Brass Pad|Bowed Pad|Bright Warm Pad|Wood Bass|Finger Bass|Fretless Bass|W.Bass & Ride|E.Bass & Ride|Ballad Guitar|Pick Nylon Gt.|Finger Nylon Gt`.split('|');
/** The sound of the CA97 for each of the CA67, and the other way round: the unit's own choice when it loads a file of the other one. */
const TO97 = [0, 1, 2, 3, 5, 6, 7, 8, 9, 10, 12, 13, 16, 17, 18, 19, 20, 21, 24, 25, 26, 27, 28, 29, 32, 33, 34, 35, 36, 37, 40, 41, 42, 43, 44, 45, 48, 49, 50, 51, 52, 54, 56, 57, 58, 59, 60, 61, 64, 65, 66, 67, 69, 70, 72, 73, 74, 75, 77, 78];
const TO67 = [0, 1, 2, 3, 3, 4, 5, 6, 7, 8, 9, 7, 10, 11, 11, 11, 12, 13, 14, 15, 16, 17, 17, 17, 18, 19, 20, 21, 22, 23, 23, 23, 24, 25, 26, 27, 28, 29, 29, 24, 30, 31, 32, 33, 34, 35, 30, 35, 36, 37, 38, 39, 40, 37, 41, 41, 42, 43, 44, 45, 46, 47, 45, 45, 48, 49, 50, 51, 51, 52, 53, 53, 54, 55, 56, 57, 57, 58, 59, 59];
export const MODELS = {
  ca97: { id: 'kawai-ca97', name: 'CA97', sounds: ALL, layer: 48, lower: 72, from: TO97 },
  ca67: { id: 'kawai-ca67', name: 'CA67', sounds: TO97.map((i) => ALL[i]), layer: 36, lower: 54, from: TO67 },
};

export const MODES = ['Single', 'Dual', 'Split', 'Four hands'], KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const REVERBS = ['Room', 'Lounge', 'Small Hall', 'Concert Hall', 'Live Hall', 'Cathedral'], REVERB_START = [[3, 5], [4, 5], [3, 5], [3, 5], [3, 4], [5, 5]];
const fx = (names, start, one = 'Dry / wet', two = 'Speed') => names.map((name) => ({ name, start, settings: [one, two] }));
export const EFFECTS = [
  ...fx(['Mono Delay', 'Ping Delay', 'Triple Delay'], [4, 5], 'Dry / wet', 'Time'), ...fx(['Chorus'], [5, 5]), ...fx(['Classic Chorus'], [8, 5], 'Mono / stereo'),
  ...fx(['Ensemble', 'Tremolo', 'Classic Tremolo', 'Vibrato Tremolo', 'Tremolo + Amp', 'Auto Pan', 'Classic Auto Pan', 'Auto Pan + Amp'], [5, 5]),
  ...fx(['Phaser + Auto Pan', 'Phaser', 'Classic Phaser', 'Phaser + Amp', 'Phaser + Chorus'], [10, 5]), ...fx(['Rotary 1', 'Rotary 2', 'Rotary 3'], [5, 4], 'Accel. speed', 'Rotary speed'), ...fx(['Rotary 4', 'Rotary 5', 'Rotary 6'], [4, 4], 'Accel. speed', 'Rotary speed'),
];
export const TONES = ['Off', 'Brilliance', 'Loudness', 'Bass Boost', 'Treble Boost', 'Mid Reduce', 'User'], FREQUENCIES = [250, 280, 315, 355, 400, 450, 500, 560, 630, 710, 800, 900, 1000, 1120, 1250, 1400, 1600, 1800, 2000, 2240, 2500, 2800, 3150, 3500, 4000];
export const TOUCH = ['Heavy+', 'Heavy', 'Normal', 'Light', 'Light+', 'Off', 'User'], VOICING = ['Normal', 'Mellow 1', 'Mellow 2', 'Dynamic', 'Bright 1', 'Bright 2', 'User'], STRETCH = ['Off', 'Normal', 'Wide', 'User'];
export const TEMPERAMENTS = ['Equal', 'Pure (major)', 'Pure (minor)', 'Pythagorean', 'Meantone', 'Werckmeister', 'Kirnberger', 'User'], KEY_VOLUMES = ['Normal', 'High damping', 'Low damping', 'High & low damping', 'Center damping', 'User'];
export const SMART = ['Off', 'Noiseless', 'Deep Resonance', 'Light Resonance', 'Soft', 'Brilliant', 'Clean', 'Strong', 'Dark', 'Rich', 'Classical'];
export const PLACES = Array.from({ length: COUNT }, (_, i) => `${'AB'[i >> 3]}-${(i & 7) + 1}`);

/** A plain registration: the settings of a new unit, one piano. */
export function init(m = MODELS.ca97) {
  const d = new Uint8Array(SIZE); setName(d, 'New');
  d.set([0, 0, m.layer, m.lower, 60, 64, 0, 0, 65, 64, 0, 2, 254, 0, 0, 10], S); d.set([7, 14, 0, 0, 0, 1, 0, 0, 1, 1, 0], S + 0x18); d.fill(1, S + 0x23, S + 0x33); d.set([3, 120, 0, 4, 0], S + 0x33);
  d.set([0, 0, 4, 5, 1, 2, 3, 5, 0, 2, 0, 5, 5, 5, 5, 1, 5, 5, 0, 3, 5, 1, 1, 0, 0, 0, 5, 3], R); for (let i = 0; i < 128; i++) d[R + 0x1c + i] = i; return d;
}
export const nameOf = (d) => String.fromCharCode(...d.slice(0, 16).map((c) => (c >= 32 && c < 127 ? c : 32))).trimEnd();
export function setName(d, name) { for (let i = 0; i < 16; i++) { const c = String(name).charCodeAt(i); d[i] = c >= 32 && c < 127 ? c : 32; } return d; }

// ------------------------------------------------------------------ files
const text = (b, at, n) => String.fromCharCode(...b.slice(at, at + n)), SETUP = 0x36 + 0x38 + 80 * 0x228;
/** The registration with its sounds as model m has them; from: the model it was made on. */
export function convert(d, from, m) {
  const o = Uint8Array.from(d); if (from === m) return o; for (const i of [1, 2, 3, 6, 7]) o[S + i] = m.from[o[S + i]] ?? 0; return o;
}
/** One registration (.KM6), all 16 (.KM3) or the startup setting (.KM1) of either model as { kind, list, model }; anything else null. */
export function readFile(b, m = MODELS.ca97) {
  if (b.length < 16 || text(b, 0, 3) !== 'hKM') return null; const kind = b[3] - 0x30, from = Object.values(MODELS).find((x) => text(b, 5, 5) === `_${x.name}`); if (!from) return null;
  const done = (list) => ({ kind, model: from, list: list.map((d) => convert(d, from, m)) });
  if (kind === 6 && b.length >= 16 + SIZE) return done([b.slice(16, 16 + SIZE)]);
  if (kind === 3 && b.length >= 16 + COUNT * SIZE) return done(PLACES.map((_, i) => b.slice(16 + i * SIZE, 16 + (i + 1) * SIZE)));
  if (kind !== 1 || b.length < 16 + SETUP) return null;
  const d = new Uint8Array(SIZE), at = 16 + 0x36; setName(d, 'Startup'); d.set(b.slice(at, at + 0x38), S); const sound = d[S] === 3 ? d[S + 6] : d[S + 1], rec = at + 0x38 + sound * 0x228;
  d.set(b.slice(rec, rec + 0x228), R); return done([d]);
}
export function writeFile(kind, list, m = MODELS.ca97) {
  const o = new Uint8Array(16 + list.length * SIZE); o.set([...`hKM${kind}`, '\xff', ...`_${m.name}V1.10 `].map((c) => c.charCodeAt(0))); list.forEach((d, i) => o.set(d, 16 + i * SIZE)); return o;
}
