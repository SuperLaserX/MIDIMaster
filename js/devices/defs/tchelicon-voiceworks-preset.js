// TC-Helicon VoiceWorks: its controls. Numbers and ranges are those of the maker's document 1.4; the texts of the lists are those of the VoiceLive, whose
// own software takes VoiceWorks presets value by value (docs/devices/tchelicon-voiceworks.md).
import * as V from './tchelicon-voicelive-preset.js';
import * as L from './tchelicon-voicelive-common.js';
import { hashBytes } from './translate-helpers.js';
import { FACTORY, PAN, PRESETS, SETTINGS, clean, initPreset } from './tchelicon-voiceworks-common.js';

const { SONG, clampTo, opts, range, setSetup, setVal, setupVal, val } = L, signed = (v) => (v > 0 ? `+${v}` : `${v}`);
export const FAMILY = 'tchelicon-voiceworks', { setMode } = V;

// ------------------------------------------------------------------ the preset
export const panText = (v) => (v < 100 ? `L${100 - v}` : v > 100 ? `R${v - 100}` : 'Center');
const PAN_VIEW = { min: 0, max: 200, format: panText, parse: (t) => { const m = /^\s*([lrc])[a-z]*\s*(\d*)/i.exec(String(t)); if (!m) return null; const n = m[2] ? clampTo(+m[2], 0, 100) : 100; return /c/i.test(m[1]) ? 100 : /l/i.test(m[1]) ? 100 - n : 100 + n; } };
export const presetParams = V.presetParams.filter((p) => !['pedal', 'button'].includes(p.key)).map((p) => { const v = /^v(\d)pan$/.exec(p.key); return v ? { ...p, ...PAN_VIEW, get: (d) => val(d, PAN[v[1] - 1]) } : p; });
export const { SECTIONS, PRESET_GROUPS } = V;

// ------------------------------------------------------------------ songs: as in the VoiceLive, without its direct steps, and with 200 presets
export const presetText = (n) => (n > FACTORY ? `User ${n - FACTORY}` : `Factory ${n}`);
/** Presets 1-200 with the names that the editor has read. */
export const presetChoices = (ctx) => range(PRESETS).map((i) => { const user = i >= FACTORY, name = String(ctx?.names?.preset?.get?.(`${+user}:${i % FACTORY}`) || '').trim(); return [i + 1, `${presetText(i + 1)}${name ? ` ${name}` : ''}`]; });
export const { STEP_CARDS } = V, songParams = V.songParams.filter((p) => !p.key.startsWith('direct')).map((p) => {
  const s = /^p(\d+)$/.exec(p.key); if (!s) return p; const i = s[1] - 1;
  return { ...p, options: presetChoices(null), dynamic: (d, ctx) => (i >= L.stepsOf(d) ? { hidden: true } : { options: presetChoices(ctx) }) };
});

// ------------------------------------------------------------------ the setup
const by = (key) => V.setupParams.find((p) => p.key === key), ON = { options: [[0, 'Off'], [1, 'On']] }, NUMBER = (n, from = 0) => ({ options: range(n).map((i) => [i + from, String(i + from)]) });
export const setupParams = [];
const S = (id, key, label, section, group, more) => setupParams.push({ key, label, section, group, id, get: (d) => setupVal(d, id), set: (d, v) => setSetup(d, id, v), ...more });
/** A setting that the VoiceLive has too, under another number. */
const as = (id, key, section, group, more = {}) => { const { label, help, options, min, max, format, parse, signed: s, control } = by(key); S(id, key, label, section, group, {}); Object.assign(setupParams.at(-1), Object.fromEntries(Object.entries({ help, options, min, max, format, parse, signed: s, control }).filter(([, v]) => v !== undefined)), more); };
S(0, 'dry', 'Dry lead level', 'audio', 'Mix', { signed: true, min: -1, max: 31, format: (v) => (v < 0 ? 'Off' : `${v - 31} dB`), parse: (t) => { if (/off/i.test(t)) return -1; const v = parseFloat(t); return Number.isFinite(v) ? clampTo(v + 31, -1, 31) : null; } });
as(1, 'leadpan', 'audio', 'Mix', PAN_VIEW); S(15, 'outlevel', 'Output level', 'audio', 'Mix', { signed: true, min: -100, max: 0, format: (v) => `${v} dB`, help: 'The document gives -100 to 0 and no unit' });
S(45, 'micin', 'Input jack', 'audio', 'Input', { ...NUMBER(2), help: '"mic_in" in the document, 0 or 1' }); S(47, 'pad', 'Microphone pad 20 dB', 'audio', 'Input', ON); S(39, 'micsense', 'Mic Sense', 'audio', 'Input', ON); as(2, 'lowcut', 'audio', 'Input'); as(18, 'input', 'audio', 'Input'); as(17, 'rate', 'audio', 'Input');
S(46, 'phantom', '48 V', 'audio', 'Input', { ...ON, readOnly: true, help: 'Only shown. Set it on the unit: 48 V can damage some microphones' });
as(16, 'output', 'audio', 'Output'); S(38, 'comp', 'Delay compensation', 'audio', 'Output', ON); as(20, 'tune', 'audio', 'Output'); as(48, 'bypass', 'audio', 'Output', { label: 'Bypass mode' }); S(44, 'bypassall', 'Bypass now', 'audio', 'Output', ON);
as(3, 'dynto', 'audio', 'Compressor and gate'); as(4, 'thresh', 'audio', 'Compressor and gate'); as(5, 'ratio', 'audio', 'Compressor and gate'); as(6, 'gate', 'audio', 'Compressor and gate');
const GAIN = { signed: true, min: -12, max: 12, format: (v) => `${signed(v)} dB` };
as(7, 'eqto', 'audio', 'Equalizer'); as(8, 'lowfreq', 'audio', 'Equalizer'); as(9, 'lowgain', 'audio', 'Equalizer', GAIN); as(12, 'midfreq', 'audio', 'Equalizer'); as(13, 'midgain', 'audio', 'Equalizer', GAIN); as(14, 'q', 'audio', 'Equalizer'); as(10, 'highfreq', 'audio', 'Equalizer'); as(11, 'highgain', 'audio', 'Equalizer', GAIN);
as(21, 'channel', 'midi', 'MIDI', { help: '0 in the document is shown as Off' }); as(22, 'filter', 'midi', 'MIDI'); S(23, 'cc', 'CC-Ctrl Mode', 'midi', 'MIDI', { ...NUMBER(3), help: 'The document gives 0 to 2 and no names' });
as(29, 'bendrange', 'midi', 'Keyboard'); as(30, 'four', 'midi', 'Keyboard'); as(25, 'split', 'midi', 'Keyboard'); as(26, 'splitside', 'midi', 'Keyboard'); as(28, 'transpose', 'midi', 'Keyboard');
as(27, 'vibctl', 'midi', 'Global'); as(24, 'chord', 'midi', 'Global'); S(19, 'globalfx', 'Global effects', 'midi', 'Global', { control: 'list', options: [[0, 'Off'], ...range(100).map((n) => [n + 1, String(n + 1)])], help: '0 to 100 in the document. In the VoiceLive this is the preset whose effects all presets use' });
S(42, 'tap', 'Tap tempo', 'midi', 'Global', { min: 0, max: 1800, format: (v) => `${v} ms` }); S(37, 'view', 'Display angle', 'midi', 'Global', NUMBER(7));
range(3).forEach((i) => S(31 + i, `fs${i + 1}`, `Footswitch ${i + 1}`, 'midi', 'Footswitches', { ...NUMBER(10), help: 'The function, 0 to 9. The document does not name them: see the display of the unit' }));
export const shownSettings = setupParams.length, hiddenSettings = range(SETTINGS).filter((i) => !setupParams.some((p) => p.id === i));

// ------------------------------------------------------------------ translator: through the VoiceLive, whose pan has other steps (100 here is 54 there)
const toLive = (d0) => { const d = clean(d0); PAN.forEach((i) => setVal(d, i, Math.round(val(d, i) * 0.54))); return d; };
const fromLive = (d0) => { const d = Uint8Array.from(d0); PAN.forEach((i) => setVal(d, i, clampTo(Math.min(108, val(d, i)) / 0.54, 0, 200))); return clean(d); };
export function toCommon(d0) { const d = clean(d0), c = V.toCommon(toLive(d)); return { ...c, extra: { family: FAMILY, model: FAMILY, data: Array.from(d), match: hashBytes(d) } }; }
/** A sound of the VoiceLive comes over value by value too: both units have the same ones. */
export function fromCommon(c, base) {
  const x = c?.extra; if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === L.SIZE) { const r = V.fromCommon({ extra: { family: V.FAMILY, data: x.data } }); return { data: clean(Uint8Array.from(x.data)), report: r.report }; }
  const r = V.fromCommon(c, toLive(base || initPreset())); return { data: fromLive(r.data), report: r.report };
}
