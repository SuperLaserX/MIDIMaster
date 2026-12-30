// Kawai CA97 and CA67: the settings of a registration and the message for each. See kawai-ca97-data.js.
//
// p.item: a Virtual Technician setting, which the unit takes live and reports.  p.msg(d): messages of the manual (page 146), which it takes
// but does not report: such a value is UNKNOWN ("?") until it is set here, comes with a file or is chosen on the panel; it is not sent before.
// Neither: the setting goes only with a registration file.
import * as F from './kawai-ca97-data.js';

const { S, R, UNKNOWN } = F, upTo = (n, from = 0) => Array.from({ length: n - from }, (_, i) => i + from), list = (l) => l.map((n, i) => [i, n]), signed = (v) => (v > 0 ? `+${v}` : String(v)), dB = (v) => `${signed(v)} dB`;
const SW = { options: [[0, 'Off'], [1, 'On']], control: 'switch' }, ten = { min: 0, max: 10, format: (v) => (v ? String(v) : 'Off') }, one = { min: 1, max: 10 };
const minus = (o, min, max, format = signed) => ({ min, max, bipolar: true, format, get: (d) => Math.max(min, Math.min(max, d[o] << 24 >> 24)), set: (d, v) => { d[o] = v & 255; } });
/** 9:9 in the middle; from 9:1 (0) to 1:9 (127), as the unit shows it. */
const balance = (v) => { const n = Math.round((v - 64) / 8); return n >= 8 ? '1:9' : n > 0 ? `${9 - n}:9` : `9:${9 + n}`; }, BALANCES = [...upTo(16).map((i) => 8 * i), 127].map((v) => [v, balance(v)]);
const note = (v) => `${F.KEYS[v % 12]}${Math.floor(v / 12) - 1}`, NOTES = upTo(109, 21).map((v) => [v, note(v)]);
const modeIs = (...m) => (d) => ({ hidden: !m.includes(d[S]) }), single = (d) => d[S] === 0 || d[S] === UNKNOWN;

const SOUND = 'Sounds', LAYER = 'Layered sound', LOWER = 'Lower section', FOUR = 'Four hands', TUNE = 'Pitch', REV = 'Reverb', FX = 'Effect', TONE = 'Tone control', KEY = 'Touch and voicing', RES = 'Resonance', NOI = 'Noise', TIME = 'Hammer and strings', TEMP = 'Tuning', PED = 'Pedals', MIDI = 'MIDI', PARTS = 'Channels of multi-timbral mode';
export const TABLES = { voicing: ['Voicing of each key', 0x9c, 0x17, 5], tuning: ['Tuning of each key', 0x11c, 0x0c, 50], volume: ['Volume of each key', 0x19c, 0x10, 50] };

// ------------------------------------------------------------------ messages
const sysex = (kind, model, ...b) => [0xf0, 0x40, 0x7f, kind, model, 2, ...b, 0xf7], manual = (...b) => sysex(0x10, 4, ...b), app = (item, ...b) => sysex(0x10, 8, 0x50, item, ...b);
export const READ = sysex(2, 8, 0x50, 0x7f, 0);
const known = (...v) => v.every((x) => x !== UNKNOWN), TUNING = [230, 231, 232, 232, 233, 234, 235, 236, 236, 237, 238, 239, 239, 240, 241, 242, 243, 243, 244, 245, 246, 247, 247, 248, 249, 250, 250, 251, 252, 253, 254, 254, 255, 0, 1, 1, 2, 3, 4, 5, 5, 6, 7, 8, 8, 9, 10, 11, 12, 13, 13, 14, 15, 16, 17, 17, 18, 19, 20, 21, 22, 22, 23, 24, 25, 26];
const multi = (v) => sysex(0x30, 4, 0, v);
/** The mode and its sounds. A program change alone would be ignored in four hands and multi-timbral mode. */
function sounds(d, ch = 0) {
  const at = (i) => d[S + i], m = at(0); if (!known(m)) return []; if (m) { const [a, b] = [null, [1, 2], [1, 3], [6, 7]][m]; return known(at(a), at(b)) ? [manual(0x1f + m, at(a), at(b))] : []; }
  if (!known(at(1))) return []; const on = known(at(0x22)) && at(0x22), to = [manual(0x20, at(1), at(1)), [0xc0 | ch, at(1)]]; return on ? [multi(0), ...to, multi(on)] : to;
}
const plain = (item, i, out = (v) => v) => (d) => (known(d[S + i]) ? [manual(item, out(d[S + i]))] : []);
const CODES = [5, 2, 1, 0, 4, 3, 6]; // the touch curves of the messages by stored value
/** The unit takes 1 to 19 as minimum touch; 20 is there on its panel and in files. */
const technician = (item, o) => (d) => (item === 0x0a && d[R + o] > 19 ? [] : [item === 0x0d ? app(item, 0x7f, d[R + 0x17], d[R + 0x18]) : app(item, 0x7f, item ? d[R + o] : CODES[d[R + 9]] ?? 1)]);
const block = (o, item, n) => (d) => [app(item, 0x7f, 0, n, ...d.slice(R + o + 12 * n, R + o + 12 * n + 12).map((v) => (v + 64) & 127))];
const scale = (d) => [app(0x0e, 0x7f, 0, ...d.slice(R + 0x21c, R + 0x228).map((v) => (v + 64) & 127))], curve = (d) => upTo(8).map((n) => app(0x18, 0x7f, 0, n, ...d.slice(R + 0x1c + 16 * n, R + 0x2c + 16 * n).map((v) => v & 127)));

// ------------------------------------------------------------------ settings
const vt = (key, label, group, o, item, more) => ({ key, label, group, offset: R + o, item, ...more, msg: technician(item, o) });
const pick = (key, label, group, i, m, more) => ({ key, label, group, offset: S + i, options: list(m.sounds), relayout: true, quiet: true, sound: true, msg: sounds, ...more });
/** Shows a value that the unit does not report as "?". */
function unread(p) {
  const look = (d) => ({ ...p, ...p.dynamic?.(d) }), low = (d) => { const q = look(d); return (q.options ? q.options[0][0] : q.min) - 1; }, has = (d) => known(d[p.offset]);
  return {
    ...p, get: (d) => (has(d) ? (p.get ? p.get(d) : d[p.offset]) : low(d)), set: (d, v) => { if (v <= low(d)) return; if (p.set) p.set(d, v); else d[p.offset] = v; },
    dynamic: (d) => { const more = p.dynamic?.(d) ?? {}, q = look(d); if (has(d) || more.hidden) return more; return q.options ? { ...more, control: 'list', options: [[low(d), '?'], ...q.options] } : { ...more, min: q.min - 1, format: (v) => (v < q.min ? '?' : q.format ? q.format(v) : String(v)) }; },
  };
}
export function params(m) {
  /** A mode needs its sounds, and a sound its mode. */
  const need = (d, mode) => { if (d[S] !== mode) d[S] = mode; for (const i of [[1], [1, 2], [1, 3], [6, 7]][mode]) if (d[S + i] === UNKNOWN) d[S + i] = [0, 0, m.layer, m.lower, 0, 0, 0, 0][i]; };
  const choose = (i) => (d, v) => { d[S + i] = v; need(d, d[S] === UNKNOWN ? 0 : d[S]); }, low = { options: NOTES, help: 'The lowest key of the upper section' };
  const table = ([group, o, item, most]) => upTo(109, 21).map((n) => ({ key: `${group.split(' ')[0].toLowerCase()}${n}`, label: note(n), group, section: 'keys', offset: R + o + n, ...minus(R + o + n, -most, most), msg: block(o, item, Math.floor(n / 12)), block: `${item}:${Math.floor(n / 12)}` }));
  const all = [
    { key: 'mode', label: 'Mode', group: SOUND, section: 'sound', offset: S, options: list(F.MODES), relayout: true, quiet: true, sound: true, set: need, msg: sounds },
    pick('main', 'Sound', SOUND, 1, m, { set: choose(1), dynamic: (d) => ({ hidden: d[S] === 3, label: d[S] === 2 ? 'Upper sound' : d[S] === 1 ? 'Main sound' : 'Sound' }) }),
    pick('layer', 'Sound', LAYER, 2, m, { dynamic: modeIs(1) }), { key: 'layerBalance', label: 'Balance, main : layered', group: LAYER, offset: S + 5, options: BALANCES, quiet: true, balance: true, msg: plain(0x14, 5), dynamic: modeIs(1) },
    { key: 'layerOctave', label: 'Octave shift', group: LAYER, offset: S + 0x0e, ...minus(S + 0x0e, -2, 2), dynamic: modeIs(1) }, { key: 'dynamics', label: 'Dynamics', group: LAYER, offset: S + 0x0f, ...ten, dynamic: modeIs(1) },
    pick('lower', 'Sound', LOWER, 3, m, { dynamic: modeIs(2) }), { key: 'lowerBalance', label: 'Balance, upper : lower', group: LOWER, offset: S + 5, options: BALANCES, quiet: true, balance: true, msg: plain(0x14, 5), dynamic: modeIs(2) },
    { key: 'lowerOctave', label: 'Octave shift', group: LOWER, offset: S + 0x0a, min: 0, max: 3, format: signed, quiet: true, follow: true, msg: plain(0x19, 0x0a), dynamic: modeIs(2) }, { key: 'lowerPedal', label: 'Damper pedal', group: LOWER, offset: S + 0x0d, ...SW, dynamic: modeIs(2) },
    { key: 'splitPoint', label: 'Split point', group: LOWER, offset: S + 4, ...low, quiet: true, follow: true, msg: plain(0x0f, 4), dynamic: modeIs(2) },
    pick('right', 'Right sound', FOUR, 6, m, { dynamic: modeIs(3) }), pick('left', 'Left sound', FOUR, 7, m, { dynamic: modeIs(3) }), { key: 'fourBalance', label: 'Balance, right : left', group: FOUR, offset: S + 9, options: BALANCES, quiet: true, balance: true, msg: plain(0x14, 9), dynamic: modeIs(3) },
    { key: 'rightOctave', label: 'Octave shift, right', group: FOUR, offset: S + 0x0c, ...minus(S + 0x0c, -3, 0), dynamic: modeIs(3) }, { key: 'leftOctave', label: 'Octave shift, left', group: FOUR, offset: S + 0x0b, min: 0, max: 3, format: signed, quiet: true, follow: true, msg: plain(0x19, 0x0b), dynamic: modeIs(3) },
    { key: 'fourSplit', label: 'Split point', group: FOUR, offset: S + 8, ...low, help: 'The lowest key of the right section', quiet: true, follow: true, msg: plain(0x0f, 8), dynamic: modeIs(3) },
    { key: 'transpose', label: 'Transpose', group: TUNE, offset: S + 0x11, ...minus(S + 0x11, -12, 12), help: 'Semitones' },
    { key: 'tuning', label: 'Tuning', group: TUNE, offset: S + 0x1c, ...minus(S + 0x1c, -26, 26, (v) => `${(440 + v / 2).toFixed(1)} Hz`), quiet: true, msg: plain(0x16, 0x1c, (v) => 0x1f + (v ? TUNING.indexOf(v) : 33)) },

    { key: 'reverbOn', label: 'Reverb', group: REV, section: 'effects', offset: R + 4, ...SW }, { key: 'reverbType', label: 'Type', group: REV, offset: R + 5, options: list(F.REVERBS), relayout: true, help: 'A new type starts with its own values, as on the unit', set: (d, v) => { if (d[R + 5] !== v) { d[R + 5] = v; d.set(F.REVERB_START[v], R + 6); } } },
    { key: 'reverbDepth', label: 'Depth', group: REV, offset: R + 6, ...one }, { key: 'reverbTime', label: 'Time', group: REV, offset: R + 7, ...one },
    { key: 'fxOn', label: 'Effect', group: FX, offset: R, ...SW }, { key: 'fxType', label: 'Type', group: FX, offset: R + 1, options: list(F.EFFECTS.map((e) => e.name)), relayout: true, help: 'A new type starts with its own values, as on the unit', set: (d, v) => { if (d[R + 1] !== v) { d[R + 1] = v; d.set(F.EFFECTS[v].start, R + 2); } } },
    ...[0, 1].map((i) => ({ key: `fx${i}`, label: `Setting ${i + 1}`, group: FX, offset: R + 2 + i, ...one, dynamic: (d) => ({ label: F.EFFECTS[d[R + 1]]?.settings[i] ?? `Setting ${i + 1}` }) })),
    { key: 'tone', label: 'Type', group: TONE, offset: S + 0x12, options: list(F.TONES), relayout: true },
    ...[['Low', 0x13], ['Mid-low', 0x14, 0x18], ['Mid-high', 0x15, 0x19], ['High', 0x16]].flatMap(([label, o, f]) => {
      const own = { group: TONE, dynamic: (d) => ({ hidden: d[S + 0x12] !== 6 }) };
      return [{ key: `eq${o}`, label, offset: S + o, ...minus(S + o, -6, 6, dB), ...own }, ...(f ? [{ key: `eq${f}`, label: `${label} frequency`, offset: S + f, options: F.FREQUENCIES.map((v, i) => [i, v < 1000 ? `${v} Hz` : `${v / 1000} kHz`]), ...own }] : [])];
    }),

    { ...vt('smart', 'Smart mode', KEY, 8, 0x1b, { options: list(F.SMART), help: 'A set of values for the settings of this page. The unit loads it and this page reads the values again', reads: true }), section: 'piano' },
    { ...vt('touch', 'Touch curve', KEY, 9, 0, { options: list(F.TOUCH), help: 'The User curve is made on the unit by playing; it stays in the file' }), section: 'piano' }, vt('voicing', 'Voicing', KEY, 0x0a, 1, { options: list(F.VOICING), relayout: true }),
    vt('minTouch', 'Minimum touch', KEY, 0x15, 0x0a, { min: 1, max: 20, help: 'No message sets 20: choose it on the unit, or load a file' }), vt('keyVolume', 'Key volume', KEY, 0x19, 0x0f, { options: list(F.KEY_VOLUMES), relayout: true }),
    vt('damperReso', 'Damper resonance', RES, 0x0b, 2, ten), vt('stringReso', 'String resonance', RES, 0x0d, 4, ten), vt('undamped', 'Undamped string resonance', RES, 0x0e, 0x15, ten), vt('cabinet', 'Cabinet resonance', RES, 0x0f, 0x16, ten),
    vt('damperNoise', 'Damper noise', NOI, 0x0c, 3, ten), vt('keyOff', 'Key-off effect', NOI, 0x10, 5, ten), vt('fallBack', 'Fall-back noise', NOI, 0x11, 6, ten),
    vt('hammerDelay', 'Hammer delay', TIME, 0x12, 7, ten), vt('topboard', 'Topboard', TIME, 0x13, 8, { options: list(['Closed', 'Open 1', 'Open 2', 'Open 3']) }), vt('decay', 'Decay time', TIME, 0x14, 9, one),
    vt('stretch', 'Stretch tuning', TEMP, 0x16, 0x0b, { options: list(F.STRETCH), relayout: true }), vt('temperament', 'Temperament', TEMP, 0x17, 0x0d, { options: list(F.TEMPERAMENTS), relayout: true }), vt('temperKey', 'Temperament key', TEMP, 0x18, 0x0d, { options: list(F.KEYS) }),
    vt('halfPedal', 'Half-pedal point', PED, 0x1a, 0x11, one), vt('softPedal', 'Soft pedal depth', PED, 0x1b, 0x12, one), { key: 'damperHold', label: 'Damper hold', group: PED, offset: S + 0x10, ...SW, help: 'The pedal holds organ and string sounds' },

    ...table(TABLES.voicing), ...table(TABLES.tuning), ...table(TABLES.volume),
    ...F.KEYS.map((label, n) => ({ key: `scale${n}`, label, group: 'User temperament', section: 'keys', offset: R + 0x21c + n, ...minus(R + 0x21c + n, -50, 50), msg: scale, block: 'scale' })),

    { key: 'channel', label: 'Channel', group: MIDI, section: 'midi', offset: S + 0x1e, options: upTo(16).map((i) => [i, String(i + 1)]) }, { key: 'local', label: 'Local control', group: MIDI, offset: S + 0x20, ...SW, quiet: true, msg: (d, ch = 0) => (known(d[S + 0x20]) ? [[0xb0 | ch, 122, d[S + 0x20] ? 127 : 0]] : []) },
    { key: 'sendProgram', label: 'Sends program changes', group: MIDI, offset: S + 0x21, ...SW, quiet: true, msg: plain(0x17, 0x21, (v) => (v ? 127 : 0)) }, { key: 'multi', label: 'Multi-timbral mode', group: MIDI, offset: S + 0x22, options: list(['Off', 'On 1', 'On 2']), relayout: true, quiet: true, msg: (d) => (known(d[S + 0x22]) ? [multi(d[S + 0x22])] : []) },
    ...upTo(16).map((c) => ({ key: `part${c}`, label: `Channel ${c + 1}`, group: PARTS, offset: S + 0x23 + c, ...SW, quiet: true, msg: (d) => (known(d[S + 0x23 + c]) ? [manual(0x26, d[S + 0x23 + c] ? 127 : 0, c)] : []), dynamic: (d) => ({ hidden: !(d[S + 0x22] === 1 || d[S + 0x22] === 2) }) })),
  ];
  return all.reduce((l, p) => { l.push({ ...p, section: p.section ?? l.at(-1).section }); return l; }, []).map((p) => (p.quiet ? unread(p) : p));
}
export const SECTIONS = [{ key: 'sound', label: 'Sounds' }, { key: 'effects', label: 'Effects' }, { key: 'piano', label: 'Virtual technician' }, { key: 'keys', label: 'User keys' }, { key: 'midi', label: 'MIDI' }];

// ------------------------------------------------------------------ what is sent
const QUIET = [...upTo(10), 0x0a, 0x0b, 0x1c, ...upTo(0x33, 0x20)];
export const forget = (d) => { const o = Uint8Array.from(d); for (const i of QUIET) o[S + i] = UNKNOWN; return o; };
/** Mode, sounds and what belongs to them are not known any more. */
export const forgetSounds = (d) => { for (const i of [...upTo(12), 0x1c]) d[S + i] = UNKNOWN; return d; };
/** For a file: what is unknown gets the value of a plain registration. */
export const filled = (d, m) => { const o = Uint8Array.from(d), p = F.init(m); for (const i of QUIET) if (o[S + i] === UNKNOWN) o[S + i] = p[S + i]; return o; };
const once = (l) => { const seen = new Set(); return l.filter((b) => !seen.has(String(b)) && seen.add(String(b))); };
/** The user tables: all of them, or only those that the shown settings use. */
const USED = { voicing: [0x0a, 6], tuning: [0x16, 3], volume: [0x19, 5] };
/** Does a cell of a user table sound now? */
export const uses = (p, d) => { const u = USED[Object.keys(TABLES).find((k) => TABLES[k][0] === p.group)] ?? [0x17, 7]; return d[R + u[0]] === u[1]; };
const tables = (d, use = false) => [...(!use || d[R + 9] === 6 ? curve(d) : []), ...Object.entries(USED).flatMap(([k, [o, v]]) => (!use || d[R + o] === v ? upTo(10, 1).flatMap((n) => block(TABLES[k][1], TABLES[k][2], n)(d)) : [])), ...(!use || d[R + 0x17] === 7 ? scale(d) : [])];
const shown = (p, d) => !p.dynamic?.(d).hidden;
/** A new sound or mode brings the Virtual Technician settings stored for it on the unit: what is shown here follows it. */
export function messagesFor(list, p, d, ch) {
  if (!p.msg) return []; if (p.reads) return [...p.msg(d, ch), READ]; if (!p.sound) return p.msg(d, ch); const first = sounds(d, ch); if (!first.length) return [];
  return once([...first, ...list.filter((q) => (q.balance || q.follow) && shown(q, d)).flatMap((q) => q.msg(d)), ...list.filter((q) => q.item !== undefined).flatMap((q) => q.msg(d)), ...tables(d, true)]);
}
export function all(list, d, ch) {
  const part = (f) => list.filter((q) => q.msg && !q.sound && !q.block && f(q)).flatMap((q) => q.msg(d, ch));
  return once([...sounds(d, ch), ...part((q) => (q.balance || q.follow) && shown(q, d)), ...part((q) => q.item !== undefined), ...tables(d), ...part((q) => q.item === undefined && !q.balance && !q.follow)]);
}

/** ms the unit needs after a message: it takes one Virtual Technician setting or tuning in each 50 ms and loses what comes too soon; a new sound, mode or multi-timbral setting loads its settings first; a report takes 1 s, and after the first request a smart mode brings one too. */
export const pause = (b) => ((b[0] & 0xf0) === 0xc0 || b[3] === 0x30 || (b[4] === 4 && [0x20, 0x21, 0x22].includes(b[6])) ? 200 : b[3] === 2 || (b[4] === 8 && b[7] === 0x1b) ? 1200 : b[4] === 8 || b[6] === 0x16 ? 70 : 0);

// ------------------------------------------------------------------ what comes from the unit
const ITEMS = [9, 0x0a, 0x0b, 0x0c, 0x0d, 0x10, 0x11, 0x12, 0x13, 0x14, 0x15, 0x16, null, null, null, 0x19, null, 0x1a, 0x1b, null, null, 0x0e, 0x0f], ONE = new Set([9, 0x0a, 0x11, 0x12]), MOST = [6, 6, 10, 10, 10, 10, 10, 10, 3, 10, 19, 3, 0, 0, 0, 5, 0, 10, 10, 0, 0, 10, 10];
/** Puts a message about a setting into d as the unit does; false when it is about nothing here. Both directions have the same body. */
export function apply(b, d, m) {
  const body = b.slice(6, -1); if (b[3] === 0x10 && b[4] === 4 && b[5] === 2) return byManual(body, d, m); if (b[3] !== 0x10 || body[0] !== 0x50) return false; const [, item, , v, n] = body;
  const table = Object.values(TABLES).find((t) => t[2] === item); if (table) { if (v !== 0 || body.length !== 17 || n > 9) return false; body.slice(5).forEach((x, i) => { d[R + table[1] + 12 * n + i] = x - 64; }); return true; }
  if (item === 0x18) { if (v !== 0 || body.length !== 21 || n > 7) return false; d.set(body.slice(5), R + 0x1c + 16 * n); return true; } if (item === 0x0e) { if (v !== 0 || body.length !== 16) return false; body.slice(4).forEach((x, i) => { d[R + 0x21c + i] = x - 64; }); return true; }
  if (item === 0x0d) { if (v > 7) return false; d[R + 0x17] = v; d[R + 0x18] = n; return true; } if (item === 0x1b) { if (v > 10) return false; d[R + 8] = v; return true; }
  const o = ITEMS[item]; if (!o || v > MOST[item] + (item === 0x0a && b[4] === 4 ? 1 : 0) || (ONE.has(item) || item === 0x0a ? v < 1 : false)) return false; d[R + o] = item ? v : CODES.indexOf(v); return true;
}
function byManual([item, a, b], d, m) {
  const set = (i, v) => { d[S + i] = v; return true; }, four = d[S] === 3;
  if (item === 0x20 || item === 0x21 || item === 0x22) { const n = m.sounds.length; if (a >= n || b >= n) return false; const k = item - 0x1f; set(0, k); set([0, 1, 1, 6][k], a); return set([0, 2, 3, 7][k], b); }
  if (item === 0x0f) return set(four ? 8 : 4, a); if (item === 0x14) return set(four ? 9 : 5, a); if (item === 0x16) return a >= 0x1f && a <= 0x60 && set(0x1c, TUNING[a - 0x1f]); if (item === 0x17) return set(0x21, a ? 1 : 0);
  if (item === 0x18) { if (a > 6) return false; d[R + 9] = CODES.indexOf(a); return true; } if (item === 0x19) return a < 4 && set(four ? 0x0b : 0x0a, a); if (item === 0x25) { if (a > 6) return false; d[R + 0x17] = [0, 1, 7, 2, 3, 4, 5][a]; d[R + 0x18] = b < 12 ? b : 0; return true; }
  return item === 0x26 && b < 16 && set(0x23 + b, a ? 1 : 0);
}
/** What the unit reports, one message for each. */
export const reported = (list, d) => once([...list.filter((q) => q.item !== undefined).flatMap((q) => q.msg(d)), ...tables(d)]).map((b) => { const o = [...b]; o[2] = 0; o[4] = 4; o[5] = 0x0e; return o; });
/** A sound chosen on the panel. */
export function program(d, v, m) { if (v >= m.sounds.length) return false; d[S] = 0; d[S + 1] = v; return true; }
