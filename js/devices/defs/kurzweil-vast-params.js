// The objects of the PC3 and of its followers as editor parameters. Texts and ranges are the unit's own (its -data.js, -fx.js, -names.js);
// this file says where each value sits, which page it is on and when it counts. Offsets: docs/devices/kurzweil-pc3.md.

/** D, N, FX, FX_TEXTS: the unit's data; M: its model (kurzweil-vast-model.js); o: where a follower differs. */
export function vastParams({ D, N, FX, FX_TEXTS, M, ...o }) {
const { HEAD, T, P, S, C, G, ARP, STEPS, REST, s16, u16, s8, put16, hexBytes, layersOf, layerAt, zonesOf, zoneAt, isKb3, boxAt, boxesOf, stepsOf, infoOf, setInfo, FIRST = 0, slotId, slotOf } = M;

const range = (a, n) => Array.from({ length: n }, (_, i) => a + i);
/** What the pages show at the moment: the layer of a program, the zone of a setup, the box of an effects chain. */
const view = { layer: 0, zone: 0, box: 0 };

// ------------------------------------------------------------------ names: a number's factory name, then the unit's own
const table = (runs) => { const out = new Map(); for (const [from, all] of Object.entries(runs)) all.split('|').forEach((n, i) => out.set(Number(from) + i, n)); return out; };
const FACTORY = {
  [T.PROGRAM]: table(N.PROGRAMS), [T.SETUP]: table(N.SETUPS), [T.KEYMAP]: table(N.KEYMAPS), [T.CHAIN]: table(N.CHAINS), [T.PRESET]: table(N.PRESETS), [T.SONG]: table(N.SONGS), [T.INTONATION]: table(N.INTONATIONS), [T.VELOCITY]: table(N.VELOCITIES),
  [T.PRESSURE]: table(N.PRESSURES), [T.PANTABLE]: table(N.PAN_TABLES), [T.EXCLUSIVE]: table(N.EXCLUSIVES), [T.REMAP]: table(N.REMAPS), [T.SHIFT]: table(N.SHIFTS), [T.VELPATTERN]: table(N.VEL_PATTERNS), [T.QA]: table(N.QA_BANKS),
};
/** The names of the unit's own objects, as they are read: {type: Map(ID -> name)}. */
const OWN = {};
const PRESET_EFFECT = new Map(Object.entries(N.PRESET_FX).flatMap(([from, ids]) => ids.map((v, i) => [Number(from) + i, v])));
const KEY = { program: T.PROGRAM, setup: T.SETUP, chain: T.CHAIN, preset: T.PRESET, shift: T.SHIFT, velpattern: T.VELPATTERN };
const nameFor = (type, id, ctx) => {
  const key = Object.keys(KEY).find((k) => KEY[k] === type), read = key && ctx?.names?.[key]?.get?.(slotOf(id).join(':'));
  const n = (read && read !== '(empty)' ? read : null) ?? OWN[type]?.get(id) ?? FACTORY[type]?.get(id);
  return n === undefined ? null : String(n).trim();
};
const lists = new Map();
/** The objects of a type as choices, by number. first: choices before them. */
function choicesOf(type, ctx, now, first = []) {
  const key = Object.keys(KEY).find((k) => KEY[k] === type), names = key ? ctx?.names?.[key] : null, sig = `${type}:${first}:${names?.size ?? 0}:${OWN[type]?.size ?? 0}`;
  let list = names?.size ? null : lists.get(sig);
  if (!list) {
    const ids = new Set([...(FACTORY[type]?.keys() ?? []), ...(OWN[type]?.keys() ?? [])]);
    if (names?.keys) for (const k of names.keys()) { const [b, i] = k.split(':').map(Number); if (names.get(k) !== '(empty)') ids.add(slotId(b, i)); }
    for (const [v] of first) ids.delete(v);
    list = [...first, ...[...ids].sort((a, b) => a - b).map((id) => [id, `${id} ${nameFor(type, id, ctx) ?? ''}`.trim()])];
    if (!names?.size) lists.set(sig, list);
  }
  return now === undefined || list.some(([v]) => v === now) ? list : [...list, [now, String(now)]];
}

// ------------------------------------------------------------------ texts of values
const wrap = (v, by) => (v + by > 127 ? v + by - 255 : v + by);
const SHOWN = {
  9: (v) => String(wrap(v, 64)), 10: (v) => String(wrap(v, 127)), 14: (v) => `${v}ST`, 17: (v) => `${v}ct`, 21: (v) => `${v}%`, 42: (v) => `${v}dB`, 67: (v) => `${(v * 0.05).toFixed(2)}%/key`,
  89: (v) => `${(v / 10).toFixed(1)}dB`, 76: (v) => (v < 0 ? 'None' : String(v)), 77: (v) => (v < 0 ? 'Prog' : `${v}ST`), 113: (v) => `1/${v}`, 148: (v) => (v < 0 ? 'Prog' : `${v}ct`), 163: (v) => `${v} c/oct`, 172: (v) => (v / 100).toFixed(2),
};
SHOWN[70] = SHOWN[167] = SHOWN[14]; SHOWN[66] = SHOWN[68] = SHOWN[78] = SHOWN[21]; SHOWN[69] = SHOWN[112] = SHOWN[76];
const OWN_TEXTS = { 3: [0, 'Off|On'], 12: [0, 'Norm|Rvrs'], 18: [0, 'Switched|Continuous'], 22: [0, 'User|Natural'], 31: [0, 'Normal|Sep. L/R'], 72: [0, 'Off|Muted'], 121: [0, 'Main|Sec.'], 122: [0, 'Post|Pre'] };
const texts = new Map();
/** The texts of a list; '\u00a6' stands for a '|' of the unit's own. */
const cut = (t) => t.split('|').map((x) => x.replaceAll('\u00a6', '|'));
/** [first value, texts] of a display, or null when its values are shown by a rule. */
function textsOf(disp) {
  if (SHOWN[disp] || disp === 19) return null;
  if (!texts.has(disp)) { const t = OWN_TEXTS[disp] ?? D.TEXTS[disp]; texts.set(disp, t ? [t[0], cut(t[1])] : null); }
  return texts.get(disp);
}
function textOf(disp, v) { const t = textsOf(disp); return t ? t[1][(disp > 47 && disp < 60 ? inside(disp, v) : v) - t[0]] ?? `(${v})` : SHOWN[disp] ? SHOWN[disp](v) : String(v); }
/** The range of a depth: what its display has texts for. */
const deepest = (disp) => { const t = textsOf(disp); return t ? [disp, Math.max(-127, t[0]), Math.min(127, t[0] + t[1].length - 1)] : [disp, -127, 127]; };
const inside = (disp, v) => { const t = textsOf(disp); return t ? Math.max(t[0], Math.min(t[0] + t[1].length - 1, v)) : v; };
const LISTS = new Set([1, 11, 29, 102, 117, 130, 149, 152, 189]), uis = new Map();
/** How a display's values from lo to hi are chosen: a list, or a knob with the unit's own texts. */
function uiOf(disp, lo, hi) {
  const key = `${disp}:${lo}:${hi}`;
  if (!uis.has(key)) {
    const t = textsOf(disp), none = [69, 76, 77, 112, 148].includes(disp);
    uis.set(key, t && (hi - lo < 45 || LISTS.has(disp)) ? { control: 'list', options: range(lo, hi - lo + 1).map((v) => [v, textOf(disp, v)]).filter(([, x], i, all) => x && x !== 'Not Found' && !(disp === 26 && i && x === all[i - 1][1])) }
      : none ? { control: 'list', options: range(lo, hi - lo + 1).map((v) => [v, textOf(disp, v)]) } : disp === 19 ? { min: lo, max: hi } : { min: lo, max: hi, format: (v) => textOf(disp, v) });
  }
  return uis.get(key);
}

// ------------------------------------------------------------------ one value
/** A value at at(d) (a number: the same place in every object). o: disp, lo, hi or choices [[value, text]] or list(ctx, now);
 *  n: 1, 2 or 4 bytes; mask: some bits of a byte; hide(d); after(d, v): what the unit changes along with it. */
function value(at, o) {
  const { disp = 19, lo = 0, hi = 127, n = 1, mask = 0, choices, list, hide, after, show, ...rest } = o, where = typeof at === 'number' ? () => at : at, sh = mask ? 31 - Math.clz32(mask & -mask) : 0;
  const low = choices ? Math.min(...choices.map(([v]) => v)) : list ? -1 : lo, high = choices ? Math.max(...choices.map(([v]) => v)) : list ? 32767 : hi;
  const get = (d) => { const a = where(d); if (mask) return (d[a] & mask) >> sh; if (n === 4) return d[a] << 24 | d[a + 1] << 16 | d[a + 2] << 8 | d[a + 3]; const v = n === 2 ? u16(d, a) : d[a]; return low < 0 && v > Math.min(high, n === 2 ? 32767 : 255) ? v - (n === 2 ? 65536 : 256) : v; };
  const set = (d, v) => { const a = where(d), moved = after && get(d) !== v; if (mask) d[a] = (d[a] & ~mask) | (v << sh & mask); else if (n === 4) { put16(d, a, v >> 16 & 0xffff); put16(d, a + 2, v & 0xffff); } else if (n === 2) put16(d, a, v & 0xffff); else d[a] = v & 255; if (moved) after(d, v); };
  const ui = choices ? { control: 'list', options: choices } : list ? { control: 'list', options: [] } : uiOf(disp, lo, hi);
  return {
    ...(typeof at === 'number' ? { offset: at } : {}), ...ui, ...rest, get, set,
    dynamic: (d, ctx) => {
      if (hide?.(d)) return { hidden: true };
      const now = get(d), more = show?.(d) ?? {};
      if (list) return { options: list(ctx, now, d), ...more };
      if (ui.options) return ui.options.some(([v]) => v === now) ? more : { options: [...ui.options, [now, choices ? String(now) : textOf(disp, now)]], ...more };
      return now < lo || now > hi ? { min: Math.min(lo, now), max: Math.max(hi, now), ...more } : more;
    },
  };
}
const count = (all, from = 0) => all.map((t, i) => [i + from, t]);
const OFF_ON = count(['Off', 'On']), CHANNELS = range(1, 16).map((v) => [v, String(v)]);

// ------------------------------------------------------------------ effects: the words of one effect
const tempoWord = (f) => (f?.[3].some(([t]) => t === 'Tempo') ? 1 : 0);
const MAX_FX = Math.max(...Object.values(FX).map((f) => f[3].length));
const EFFECT_LIST = Object.entries(FX).map(([i, f]) => [Number(i), `${i} ${f[0]}`]);
const unitsOf = (id) => FX[id]?.[1] ?? 1;
function fxUi(textNo, lo, hi) {
  const [from, all] = fxTexts(textNo);
  if (hi - lo < 45) return { control: 'list', options: range(lo, hi - lo + 1).map((v) => [v, all[v - from] ?? String(v)]), min: undefined, max: undefined, format: undefined };
  return { control: 'knob', options: undefined, min: lo, max: hi, format: (v) => all[v - from] ?? String(v) };
}
const fxSplit = new Map();
function fxTexts(i) { if (!fxSplit.has(i)) fxSplit.set(i, [FX_TEXTS[i][0], cut(FX_TEXTS[i][1])]); return fxSplit.get(i); }
/** The values of the effect behind at(d): {id, a (its first word), key} or null for none. */
function fxValues(at, { section, group, key, count: max = MAX_FX, hide }) {
  const slot = (d, i) => { const x = at(d), f = x && FX[x.id]; return f?.[3][i] ? [f[3][i], x.a + 2 * (3 + tempoWord(f) + i)] : null; };
  return range(0, max).map((i) => ({
    key: `${key}p${i + 1}`, section, group, label: `Value ${i + 1}`, min: 0, max: 1,
    get: (d) => { const s = slot(d, i); return s ? s16(d, s[1]) : 0; }, set: (d, v) => { const s = slot(d, i); if (s) put16(d, s[1], v & 0xffff); },
    dynamic: (d) => {
      const s = hide?.(d) ? null : slot(d, i);
      if (!s) return { hidden: true };
      const [name, t, lo, hi] = s[0], now = s16(d, s[1]);
      return { ...fxUi(t, Math.min(lo, now), Math.max(hi, now)), label: name || `Value ${i + 1}` };
    },
  }));
}
/** A box with an effect at its own standard values. */
function startEffect(d, a, id, preset = 0) {
  const f = FX[id], ex = tempoWord(f), words = 3 + ex + f[3].length + f[2];
  d.fill(0, a, a + C.BOX);
  put16(d, a, preset); put16(d, a + 2, id); put16(d, a + 4, words); if (ex) put16(d, a + 6, 120);
  f[3].forEach((p, i) => put16(d, a + 6 + 2 * (3 + ex + i), p[4] & 0xffff));
  return d;
}
/** Another effect keeps nothing of the one before; what moved its values would now move others. */
const box = (d) => (boxesOf(d) ? { id: u16(d, boxAt(shownBox(d)) + 2), a: boxAt(shownBox(d)) + 6 } : null);
const shownBox = (d) => Math.min(view.box, Math.max(0, boxesOf(d) - 1));

// ------------------------------------------------------------------ programs
const shownLayer = (d) => Math.min(view.layer, layersOf(d) - 1);
const SLOT = [0xa2, 0xb8, 0xce, 0xe4, 0xfa];
const BLANK = hexBytes('0000000000000000000003000000000000010000');
const algorithmOf = (d, l) => d[l + 0x9e] << 8 | d[l + 0xa0];
const algOf = (d, l) => D.ALGS[algorithmOf(d, l)] ?? null;
/** The blocks of a layer in their order; block 2 is its volume and belongs to no function. */
const BLOCKS = [0, 1, 3, 4];
/** The k-th block of a function that starts at a block. */
const blockAfter = (block, k) => (block === 2 ? 2 : BLOCKS[BLOCKS.indexOf(block) + k]);
/** Puts a function into the block of a layer, at its own standard values, with the blocks it goes on into. */
function putFunction(d, l, block, fn, wide = 1) {
  const std = D.FUNCS[fn]?.[1] ?? [];
  for (let k = 0; k < wide; k++) {
    const at = blockAfter(block, k); if (at === undefined) break;
    const a = l + SLOT[at];
    d.set(std[k] ? hexBytes(std[k]) : BLANK, a + 2); d[a + 1] = k ? 0 : fn;
  }
}
/** The function a block belongs to and which of its values the block holds: [function, row], or null. */
function partOf(d, l, block) {
  if (block === 2) return [1, 0];
  for (const [at, wide] of algOf(d, l) ?? []) {
    const k = BLOCKS.indexOf(block) - BLOCKS.indexOf(at); if (k < 0 || k >= wide) continue;
    const fn = d[l + SLOT[at] + 1] || 60;
    return D.FUNCS[fn]?.[2]?.[k] ? [fn, k] : fn === 60 ? [60, 0] : null; // an empty block still has its pad
  }
  return null;
}
const FUN_NAME = (v) => (v === 60 || !D.FUNCS[v] ? 'NONE' : D.FUNCS[v][0]);

function programParams() {
  const kb3 = isKb3, out = [], at = (o) => (d) => layerAt(shownLayer(d)) + o, X = HEAD;
  const put = (section, group, key, where, label, o) => out.push(value(where, { key, section, group, label, ...o }));
  const chooser = (section) => out.push({
    key: `layer@${section}`, section, group: 'Layer', label: 'Show layer', view: true, relayout: true, control: 'list', options: [[0, '1 of 1']],
    get: (d) => shownLayer(d), set: (_d, v) => { view.layer = v; }, dynamic: (d) => (layersOf(d) < 2 ? { hidden: true } : { options: range(0, layersOf(d)).map((n) => [n, `${n + 1} of ${layersOf(d)}`]) }),
  });
  /** A value of the layer shown. */
  const L = (section, group, key, o, label, more = {}) => put(section, group, key, at(o), label, { hide: kb3, ...more });
  const flag = (section, group, key, bit, label, more = {}) => put(section, group, key, X + P.FLAGS, label, { mask: bit, choices: OFF_ON, ...more });
  const mono = (d) => !(d[X + P.FLAGS] & 1), glides = (d) => kb3(d) || mono(d);
  // COMMON
  put('common', 'Program', 'category', X + 0x0a, 'Category', { choices: CATEGORIES, help: 'What the unit finds the program under.' });
  flag('common', 'Playing', 'mono', 1, 'Monophonic', { hide: kb3, relayout: true });
  flag('common', 'Playing', 'legato', 16, 'Legato', { hide: glides }); flag('common', 'Playing', 'porta', 2, 'Portamento', { hide: glides }); flag('common', 'Playing', 'attporta', 8, 'Attack Portamento', { hide: glides });
  put('common', 'Playing', 'portarate', X + 0x2b, 'Portamento Rate', { disp: 40, hide: glides }); flag('common', 'Playing', 'monoxfade', 128, 'Mono Sample XFade', { hide: glides });
  put('common', 'Pitch bend', 'bendup', X + 0x2a, 'Bend Range Up', { disp: 53, lo: -123, hi: 123 }); put('common', 'Pitch bend', 'benddown', X + 0x3a, 'Bend Range Down', { disp: 139, lo: -123, hi: 123 });
  put('common', 'Output', 'outgain', X + 0x3b, 'Out Gain', { n: 2, disp: 42, lo: -96, hi: 24 });
  put('common', 'Output', 'outpanmode', X + 0x3e, 'Out Pan Mode', { disp: 60, lo: 0, hi: 1, help: '+MIDI: MIDI pan moves it.' }); put('common', 'Output', 'outpan', X + 0x3f, 'Out Pan', { lo: -64, hi: 64 });
  flag('common', 'Playing', 'globals', 4, 'Globals', { relayout: true, help: 'On: one ASR2, FUN2, LFO2 and FUN4 for all layers, starting as those of layer 1.', after: (d, v) => { if (v) for (const [from, to, n] of [[0x1c, 0x42, 5], [0x26, 0x48, 3], [0x30, 0x4c, 5], [0x3a, 0x52, 3]]) d.copyWithin(X + to, layerAt(0) + from, layerAt(0) + from + n); } });
  put('common', 'Drums', 'remap', X + 0x2d, 'Drum Remap', { disp: 166, lo: 0, hi: 4, hide: kb3, help: 'Moves the drum sounds to other keys.' });
  put('common', 'Drums', 'excl', X + 0x2c, 'Exclusive Zone Map', { hide: kb3, list: (ctx, now) => choicesOf(T.EXCLUSIVE, ctx, now, [[0, 'None']]), help: 'Which keys cut each other off, as an open and a closed hi-hat.' });
  // LAYER
  const R = (key, o, label, more) => L('layer', 'Range', key, o, label, more);
  chooser('layer');
  R('lokey', 2, 'Low Key', { disp: 1 }); R('hikey', 3, 'High Key', { disp: 1 });
  R('lovel', 4, 'Low Velocity', { disp: 4, mask: 0x38, lo: 0, hi: 7 });
  out.push({ ...value(at(4), { key: 'hivel', section: 'layer', group: 'Range', label: 'High Velocity', disp: 4, lo: 0, hi: 7 }), get: (d) => 7 - (d[at(4)(d)] & 7), set: (d, v) => { const a = at(4)(d); d[a] = (d[a] & ~7) | 7 - v; }, dynamic: (d) => (kb3(d) ? { hidden: true } : {}) });
  const E = (key, o, label, more) => L('layer', 'Enable', key, o, label, more);
  E('enable', 5, 'Enable', { disp: 11, hi: 255, help: 'The layer sounds while this controller is between Min and Max.' }); E('ensense', 7, 'Enable Sense', { mask: 4, choices: [[1, 'Norm'], [0, 'Rvrs']] });
  const wrapped = (key, o, label, by) => out.push({ key, section: 'layer', group: 'Enable', label, min: -127, max: 127, input: 'number', get: (d) => wrap(s8(d[at(o)(d)]), by), set: (d, v) => { const x = v - by; d[at(o)(d)] = (x < -127 ? x + 255 : x) & 255; }, dynamic: (d) => (kb3(d) ? { hidden: true } : {}) });
  wrapped('enmin', 1, 'Enable Min', 64); wrapped('enmax', 9, 'Enable Max', 127);
  const Y = (key, o, label, more) => L('layer', 'Playing', key, o, label, more);
  Y('bend', 7, 'Bend', { mask: 3, choices: [[1, 'Off'], [2, 'Key'], [0, 'All']], help: 'Key: only notes still held follow the bend.' }); Y('trig', 7, 'Trigger', { mask: 0x80, choices: [[0, 'Norm'], [1, 'Rvrs']], help: 'Rvrs: starts when the key is let go.' }); Y('opaque', 7, 'Opaque', { mask: 8, choices: OFF_ON, help: 'On: only the lowest-numbered such layer of a key sounds.' });
  const W = (key, o, label, more) => L('layer', 'Delay', key, o, label, more);
  W('dlyctl', 0x0a, 'Delay Control', { disp: 11, hi: 255 }); W('dlymin', 0x0b, 'Min Delay', { disp: 5, hi: 255 }); W('dlymax', 0x0c, 'Max Delay', { disp: 5, hi: 255 });
  const pedals = (key, label, choices, get, set, help) => out.push({ key, section: 'layer', group: 'Pedals and release', label, control: 'list', options: choices, help, get: (d) => get(d[at(6)(d)]), set: (d, v) => { const a = at(6)(d); d[a] = set(d[a], v); }, dynamic: (d) => (kb3(d) ? { hidden: true } : {}) });
  pedals('suspdl', 'Sustain Pedal', [[0x42, 'Off'], [0, 'On'], [0x40, 'On2']], (b) => (b & 2 ? 0x42 : b & 0x40), (b, v) => (b & ~0x42) | v, 'On2: also holds notes that are already fading.');
  for (const [key, label, bit, inv, help] of [['sospdl', 'Sostenuto Pedal', 4, true], ['frzpdl', 'Freeze Pedal', 8, true], ['ignrel', 'Ignore Release', 1, false], ['thratt', 'Through Attack', 16, false, 'On: a note let go early still plays its attack to the end.'], ['tildec', 'Till Decay', 32, false, 'On: a note let go early still plays up to the decay.']])
    pedals(key, label, OFF_ON, (b) => ((b & bit) !== 0) !== inv ? 1 : 0, (b, v) => (b & ~bit) | ((v === 1) !== inv ? bit : 0), help);
  // KEYMAP
  const K = (key, o, label, more) => L('keymap', 'Keymap', key, o, label, more), stereo = (d) => !!(d[at(7)(d)] & 0x20), KEYMAPS = (ctx, now) => choicesOf(T.KEYMAP, ctx, now, [[0, '0 None']]);
  chooser('keymap');
  K('stereo', 7, 'Stereo', { mask: 0x20, choices: OFF_ON, relayout: true });
  K('km', 0x8e, 'Keymap', { n: 2, list: KEYMAPS, hide: null, show: (d) => ({ label: kb3(d) ? 'Upper Keymap' : stereo(d) ? 'Keymap Left' : 'Keymap' }) }); K('km2', 0x8a, 'Keymap Right', { n: 2, list: KEYMAPS, hide: (d) => kb3(d) || !stereo(d) });
  K('xpose', 0x84, 'Transpose', { disp: 14, lo: -128, hi: 127 }); K('xfine', 0x85, 'Transpose Fine', { disp: 17, lo: -100, hi: 100 }); K('xkey', 0x86, 'Key Tracking', { disp: 15, lo: -120, hi: 120 }); K('xvel', 0x87, 'Velocity Tracking', { disp: 53, lo: -123, hi: 123 });
  out.push(value(at(0x92), { key: 'timbre', section: 'keymap', group: 'Keymap', label: 'Timbre Shift', disp: 14, lo: -60, hi: 60, hide: kb3, help: 'Other samples, same notes.' }));
  { const p = out.at(-1), set = p.set; p.set = (d, v) => { const l = layerAt(shownLayer(d)), by = v - s8(d[l + 0x92]); set(d, v); d[l + 0x84] = d[l + 0x84] - by & 255; d[l + 0x94] = d[l + 0x94] + by & 255; }; }
  K('playback', 0x9f, 'Playback Mode', { mask: 6, disp: 16, lo: 0, hi: 3, choices: count(['Normal', 'Reverse', 'BiDirect', 'Noise']) });
  K('altctl', 0x91, 'Alt Control', { disp: 11, hi: 255, help: 'Starts the samples at their alternative start.' }); K('altmethod', 0x8d, 'Alt Method', { mask: 0x20, choices: count(['Switched', 'Continuous']) });
  L('keymap', 'Layer input', 'altin', 0x83, 'Alternative Input', { choices: [[0x7f, 'None'], ...range(0, 32).map((n) => [n, `Layer ${n + 1}`])], show: (d) => ({ options: [[0x7f, 'None'], ...range(0, 32).filter((n) => n !== shownLayer(d) || n === d[at(0x83)(d)]).map((n) => [n, `Layer ${n + 1}`])] }), help: 'Takes the sound of another layer in place of the keymap.' });
  // ALGORITHM
  chooser('dsp');
  out.push({
    key: 'algorithm', section: 'dsp', group: 'Algorithm', label: 'Algorithm', control: 'list', relayout: true, options: ALGORITHMS, help: 'Which blocks there are and how the sound goes through them.', get: (d) => algorithmOf(d, layerAt(shownLayer(d))),
    set: (d, v) => {
      const l = layerAt(shownLayer(d)); if (v === algorithmOf(d, l)) return;
      d[l + 0x9e] = v >> 8; d[l + 0xa0] = v & 255;
      for (const [b, wide, fns] of D.ALGS[v] ?? []) if (!fns.includes(d[l + SLOT[b] + 1])) putFunction(d, l, b, 60, wide);
    },
    dynamic: (d) => { if (kb3(d)) return { hidden: true }; const v = algorithmOf(d, layerAt(shownLayer(d))); return ALGORITHMS.some(([x]) => x === v) ? {} : { options: [...ALGORITHMS, [v, String(v)]] }; },
  });
  for (const b of [0, 1, 3, 4]) {
    const here = (d) => (kb3(d) ? null : (algOf(d, layerAt(shownLayer(d))) ?? []).find(([x]) => x === b) ?? null), n = b < 2 ? b + 1 : b;
    out.push({
      key: `f${n}`, section: 'dsp', group: 'Algorithm', label: `F${n}`, control: 'list', relayout: true, options: [[60, 'NONE']], help: 'Another function starts with its own standard values.',
      get: (d) => { const v = d[layerAt(shownLayer(d)) + SLOT[b] + 1]; return v || 60; }, set: (d, v) => { const h = here(d); if (h && v !== (d[layerAt(shownLayer(d)) + SLOT[b] + 1] || 60)) putFunction(d, layerAt(shownLayer(d)), b, v, h[1]); },
      dynamic: (d) => { const h = here(d); if (!h) return { hidden: true }; const now = d[layerAt(shownLayer(d)) + SLOT[b] + 1] || 60, list = h[2].map((v) => [v, FUN_NAME(v)]).sort((x, y) => (x[0] === 60 ? -1 : y[0] === 60 ? 1 : x[1] < y[1] ? -1 : 1)); return { options: list.some(([v]) => v === now) ? list : [...list, [now, FUN_NAME(now)]], label: `F${n}${h[1] > 1 ? `-F${n + h[1] - 1}` : ''}` }; },
    });
  }
  // the values of each block; block 2 is the layer's volume
  const WORDS = { Frq: 'Frequency', Fq: 'Frequency', Res: 'Resonance', Wid: 'Width', Wi: 'Width', Wid1: 'Width 1', Wid2: 'Width 2', Pch: 'Pitch', Lvl: 'Level', Shp: 'Shaper', Amt: 'Amount', Sep: 'Separation', Sep1: 'Separation 1', Sep2: 'Separation 2', Dist: 'Distortion', Treb: 'Treble', Bss: 'Bass', Bal: 'Balance', Shlf: 'Shelf', Tri: 'Triangle', Sqr: 'Square', Sin: 'Sine', 'Sin+': 'Sine+', Noiz: 'Noise', Quant: 'Quantize', MastWid: 'Master Width', Slv: 'Slave', SyncPch: 'Sync Pitch', SyncOff: 'Sync Offset', XFade: 'Crossfade' };
  const words = (t) => t.split(' ').map((w) => WORDS[w] ?? w).join(' '); // the unit's names, written out
  const SIDE = [['amount', 'Adjust', 2], ['fine', 'Fine', 3], ['hz', 'Fine Hz', 0x0f], ['key', 'Key Tracking', 4], ['vel', 'Velocity Tracking', 5], ['pad', 'Pad', 0x0c], ['src1', 'Source 1', 6], ['depth', 'Depth', 7], ['src2', 'Source 2', 0x0b], ['dctl', 'Depth Control', 8], ['min', 'Min Depth', 9], ['max', 'Max Depth', 0x0a]];
  for (const b of [0, 1, 3, 4, 2]) for (const [key, label, off] of SIDE) {
    const row = (d) => {
      if (kb3(d) && b !== 2) return null;
      const p = partOf(d, layerAt(shownLayer(d)), b); if (!p) return null;
      if (kb3(d) && ['key', 'vel'].includes(key)) return null;
      const r = b === 2 ? AMP : p[0] === 60 ? EMPTY : D.FUNCS[p[0]][2][p[1]]; if (!r[0] && key !== 'pad') return null;
      const [name, disp, lo, hi, fine, hz, deep, pad, kt, vt] = r;
      const spec = { amount: [disp, lo, hi], fine: fine && [fine[1], fine[2], fine[3]], hz: hz && [hz[1], hz[2], hz[3]], key: kt, vel: vt, pad: pad && pad[1] && [pad[1], 0, 3], depth: deepest(deep), min: deepest(deep), max: deepest(deep) }[key] ?? (key.startsWith('src') || key === 'dctl' ? [11, 0, 255] : null);
      return spec ? { spec, label: { amount: b === 2 ? 'Amp' : words(name), fine: fine?.[0], hz: hz?.[0], pad: pad?.[0] }[key] || label } : null;
    };
    const a = (d) => layerAt(shownLayer(d)) + SLOT[b] + off;
    out.push({
      key: `b${b}.${key}`, section: 'dsp', group: b === 2 ? 'F5 AMP' : `F${b < 2 ? b + 1 : b}`, label, min: 0, max: 127,
      get: (d) => { const r = row(d); if (!r) return 0; const v = d[a(d)]; return r.spec[1] < 0 && v > 127 ? v - 256 : v; }, set: (d, v) => { if (row(d)) d[a(d)] = v & 255; },
      dynamic: (d) => { const r = row(d); if (!r) return { hidden: true }; const [disp, lo, hi] = r.spec, v = d[a(d)], now = lo < 0 && v > 127 ? v - 256 : v, ui = uiOf(disp, Math.min(lo, now), Math.max(hi, now)); return { options: undefined, format: undefined, control: undefined, min: undefined, max: undefined, ...ui, ...(ui.options ? {} : { control: 'knob' }), label: r.label }; },
    });
  }
  // PITCH
  const PITCH = [['coarse', 0x94, 'Coarse', 14, -128, 127], ['fine', 0x95, 'Fine', 17, -100, 100], ['hz', 0xa1, 'Fine Hz', 43, -100, 100], ['key', 0x96, 'Key Tracking', 15, -120, 120], ['vel', 0x97, 'Velocity Tracking', 53, -123, 123], ['src1', 0x98, 'Source 1', 11, 0, 255], ['depth', 0x99, 'Depth', 53, -127, 127], ['src2', 0x9d, 'Source 2', 11, 0, 255], ['dctl', 0x9a, 'Depth Control', 11, 0, 255], ['min', 0x9b, 'Min Depth', 53, -127, 127], ['max', 0x9c, 'Max Depth', 53, -127, 127]];
  chooser('pitch');
  for (const [key, o, label, disp, lo, hi] of PITCH) L('pitch', 'Pitch', `pitch.${key}`, o, label, {
    disp, lo, hi, hide: ['hz', 'key', 'vel'].includes(key) ? kb3 : null, // of a KB3 program the unit puts the pitch into every block as well
    after: (d, v) => { if (!isKb3(d)) return; const l = layerAt(0); for (const s of SLOT) for (const [k, off] of [[0x94, 2], [0x95, 3], [0x98, 6], [0x99, 7], [0x9a, 8], [0x9b, 9], [0x9c, 0x0a], [0x9d, 0x0b]]) if (k === o && s !== SLOT[2]) d[l + s + off] = v & 255; },
  });
  // OUTPUT
  const O = (key, o, label, more) => L('output', 'Output', key, o, label, more);
  chooser('output');
  O('pan', 0xdd, 'Pan', { lo: -64, hi: 64, hide: null, show: (d) => ({ label: !kb3(d) && stereo(d) ? 'Pan 1' : 'Pan' }) }); O('pan2', 0xd1, 'Pan 2', { lo: -64, hi: 64, hide: (d) => kb3(d) || !stereo(d) });
  O('panmode', 0xdc, 'Pan Mode', { mask: 0x60, choices: count(['Fixed', '+MIDI', 'Auto', 'Reverse']), hide: null, help: '+MIDI: moved by MIDI pan. Auto and Reverse: also by the key played.' });
  O('pantable', 0x13, 'Pan Table', { list: (ctx, now) => choicesOf(T.PANTABLE, ctx, now, [[0, 'None']]), help: 'Places each key in the stereo picture.' });
  O('lgain', 0xde, 'Out Gain', { n: 2, disp: 42, lo: -96, hi: 48, hide: null }); O('lpanmode', 0xe1, 'Out Pan Mode', { disp: 60, lo: 0, hi: 1 }); O('lpan', 0xe2, 'Out Pan', { lo: -64, hi: 64, show: (d) => ({ label: stereo(d) ? 'Out Pan 1' : 'Out Pan' }) }); O('lpan2', 0xe3, 'Out Pan 2', { lo: -64, hi: 64, hide: (d) => kb3(d) || !stereo(d) });
  L('output', 'Crossfade', 'xfade', 0x0d, 'Crossfade', { disp: 11, hi: 255 }); L('output', 'Crossfade', 'xfsense', 7, 'Crossfade Sense', { mask: 0x10, choices: [[0, 'Norm'], [1, 'Rvrs']] });
  // ENVELOPES
  const natural = (d) => kb3(d) || !!(d[at(0x3e)(d)] & 1), STAGES = ['Att1', 'Att2', 'Att3', 'Dec1', 'Rel1', 'Rel2', 'Rel3'];
  chooser('env');
  L('env', 'AMPENV', 'ampmode', 0x3e, 'Mode', { mask: 1, choices: count(['User', 'Natural']), relayout: true, help: 'Natural: the envelope that comes with the sample.' });
  for (const [name, a, hide] of [['AMPENV', 0x53, natural], ['ENV2', 0x63, kb3], ['ENV3', 0x73, kb3]]) {
    const amp = name === 'AMPENV';
    STAGES.forEach((t, i) => { L('env', name, `${name}.t${i}`, a + 2 + 2 * i, `${t} Time`, { disp: 20, hi: 255, hide, format: (v) => `${textOf(20, v).replace(/^\./, '0.').replace(/s$/, '')} s` }); if (!(amp && i === 6)) L('env', name, `${name}.l${i}`, a + 1 + 2 * i, `${t} Level`, { disp: 21, lo: amp ? 0 : -100, hi: amp && i > 3 ? 150 : 100, hide }); });
    L('env', name, `${name}.loop`, a, 'Loop', { mask: 7, choices: [[0, 'Off'], [1, 'seg1F'], [2, 'seg2F'], [3, 'seg3F'], [5, 'seg1B'], [6, 'seg2B'], [7, 'seg3B']], hide, help: 'F: forwards from this segment. B: there and back.' }); L('env', name, `${name}.count`, a, 'Loop Count', { mask: 0xf8, choices: range(0, 32).map((v) => [v, textOf(24, v)]), hide });
  }
  const ctl = (group, key, o, label, disp, lo, hi) => L('env', group, key, o, label, { disp, lo, hi });
  for (const [t, a, vel] of [['Attack', 0x3f, 1], ['Decay', 0x44, 0], ['Release', 0x48, 0]]) { const g = `ENVCTL ${t}`; [['Adjust', 35, -43, 43], ['Key Tracking', 35, -43, 43], ...(vel ? [['Velocity Tracking', 35, -43, 43]] : []), ['Source', 11, 0, 255], ['Depth', 35, -43, 43]].forEach(([label, ...s], i) => ctl(g, `${g}.${i}`, a + i, label, ...s)); }
  [['Adjust', 36, -120, 120], ['Key Tracking', 37, -100, 100], ['Velocity Tracking', 36, -120, 120], ['Source', 11, 0, 255], ['Depth', 36, -120, 120]].forEach(([label, ...s], i) => ctl('ENVCTL Impact', `impact.${i}`, 0x4d + i, label, ...s));
  // LFO, ASR, FUN: a program with Globals has the second ones in its common part
  const glob = (d) => !!(d[X + P.FLAGS] & 4), own2 = glob, shared = (d) => !glob(d), always = null;
  chooser('mod');
  const lfo = (g, where, hide) => [['rate', 0, 'Rate Control', { disp: 11, hi: 255 }], ['min', 1, 'Min Rate', { choices: MIN_RATES }], ['max', 2, 'Max Rate', { disp: 7, hi: 184, hide: (d) => !!hide?.(d) || d[where(d) + 1] > 184 }], ['shape', 4, 'Shape', { choices: SHAPES }], ['phase', 3, 'Phase', { disp: 27, hi: 3 }]].forEach(([k, o, label, more]) => put('mod', g, `${g}.${k}`, (d) => where(d) + o, label, { hide, ...more, ...(k === 'min' ? { relayout: true, help: 'A note value follows the tempo.' } : {}) }));
  const asr = (g, where, hide) => [['trig', 0, 'Trigger', { disp: 11, hi: 255 }], ['mode', 1, 'Mode', { disp: 28, hi: 2 }], ['delay', 2, 'Delay', { disp: 20, hi: 249 }], ['attack', 3, 'Attack', { disp: 20, hi: 249 }], ['release', 4, 'Release', { disp: 20, hi: 249 }]].forEach(([k, o, label, more]) => put('mod', g, `${g}.${k}`, (d) => where(d) + o, label, { hide, ...more }));
  const fun = (g, where, hide) => [['a', 1, 'Input a', { disp: 11, hi: 255 }], ['b', 2, 'Input b', { disp: 11, hi: 255 }], ['op', 0, 'Function', { disp: 29, hi: 70 }]].forEach(([k, o, label, more]) => put('mod', g, `${g}.${k}`, (d) => where(d) + o, label, { hide, ...more }));
  const all = (o) => () => X + o;
  lfo('LFO1', at(0x2a), always); lfo('LFO2', at(0x30), own2); lfo('GLFO2', all(0x4c), shared); asr('ASR1', at(0x16), always); asr('ASR2', at(0x1c), own2); asr('GASR2', all(0x42), shared);
  fun('FUN1', at(0x22), always); fun('FUN2', at(0x26), own2); fun('GFUN2', all(0x48), shared); fun('FUN3', at(0x36), always); fun('FUN4', at(0x3a), own2); fun('GFUN4', all(0x52), shared);
  for (const [i, sh] of [[1, 0], [2, 4]]) { L('mod', 'VTRIG', `vtrig${i}`, 8, `VTRIG${i} Level`, { disp: 4, mask: 7 << sh, lo: 0, hi: 7, help: 'Not on the unit\'s panel. The source VTRIG is on from this velocity up.' }); L('mod', 'VTRIG', `vsense${i}`, 8, `VTRIG${i} Sense`, { mask: 8 << sh, choices: count(['Norm', 'Rvrs']) }); }
  // EFFECTS
  const CHAINS = (ctx, now) => choicesOf(T.CHAIN, ctx, now, [[0, '0 None']]);
  const sends = (section, g, key, base, hide) => {
    for (const n of [1, 2]) {
      const send = (d) => base(d) + 2 + n, percent = (d) => !!(d[base(d)] & 2 * n), o = { section, group: g, hide };
      out.push(value(send, { key: `${key}send${n}`, ...o, label: `Aux${n} Send`, mask: 0x7f, choices: SEND, show: (d) => (percent(d) ? { options: PERCENT } : {}) }));
      out.push(value(send, { key: `${key}pre${n}`, ...o, label: `Aux${n} Pre/Post`, mask: 0x80, choices: count(['Post', 'Pre']), hide: (d) => hide?.(d) || percent(d), help: 'Pre: taken before the insert effects.' }));
      out.push(value(base, { key: `${key}type${n}`, ...o, label: `Aux${n} Type`, mask: 2 * n, choices: count(['dB', '%']), relayout: true, after: (d) => { d[send(d)] = 0; }, help: 'Another type starts at nothing sent.' }));
      out.push(value((d) => base(d) + 6 + n, { key: `${key}mod${n}`, ...o, label: `Aux${n} Mod`, disp: 152, hi: 255, help: 'What moves the send.' }));
    }
  };
  [['Insert', 0x58], ['Aux1', 0x64], ['Aux2', 0x70]].forEach(([g, o], i) => {
    put('fx', g, `fx${i}.chain`, X + o + 1, 'Chain', { n: 2, list: CHAINS }); put('fx', g, `fx${i}.out`, X + o, 'Output', { mask: 1, choices: count(['Main', 'Sec.']) });
  });
  sends('fx', 'Insert', 'fx.', () => X + 0x58);
  chooser('lfx');
  const B = at(0x113), own = (d) => kb3(d) || d[B(d) + 5] !== 1;
  L('lfx', 'Layer effects', 'lfx.mode', 0x118, 'Layer FX Mode', { choices: count(['Use Program FX', 'Layer-Specific FX', 'Use Another Layer\'s FX']), relayout: true });
  L('lfx', 'Layer effects', 'lfx.other', 0x119, 'Layer', { choices: range(0, 32).map((n) => [n, String(n + 1)]), hide: (d) => kb3(d) || d[B(d) + 5] !== 2, help: 'Whose effects it uses.' });
  put('lfx', 'Layer effects', 'lfx.chain', (d) => B(d) + 1, 'Insert Chain', { n: 2, list: CHAINS, hide: own }); put('lfx', 'Layer effects', 'lfx.out', B, 'Output', { mask: 1, choices: count(['Main', 'Sec.']), hide: own });
  sends('lfx', 'Layer effects', 'lfx.', B, own);
  // CONTROLLERS: what each does in this program, in its own words, and where it starts
  for (const [cc, name] of [[6, 'Slider A'], [13, 'Slider B'], [22, 'Slider C'], [23, 'Slider D'], [24, 'Slider E'], [25, 'Slider F'], [26, 'Slider G'], [27, 'Slider H'], [28, 'Slider I'], [1, 'Mod Wheel'], [2, 'Breath'], [29, 'Switch 2']])
    put('ctl', 'Start values', `start${cc}`, X + P.STARTS[cc], `${name} (${cc})`, { ...(cc === 29 ? { choices: [[-1, 'None'], [0, '0'], [127, '127']] } : { disp: 112, lo: -1, hi: 127 }), show: (d) => { const t = infoOf(d).find((x) => x.cc === cc)?.text.trim(); return t ? { help: `Here: ${t}` } : {}; } });
  // ARPEGGIATOR and pads
  const arpAt = (o) => ARP + o, A = (key, o, label, more) => put('arp', 'Arpeggiator', `arp.${key}`, arpAt(o), label, more);
  A('on', 2, 'Active', { choices: OFF_ON }); A('low', 0, 'Low Key', { disp: 1 }); A('high', 1, 'High Key', { disp: 1 });
  A('latch', 3, 'Latch', { disp: 114, hi: 9 }); A('order', 4, 'Play Order', { disp: 115, hi: 8 }); A('gliss', 5, 'Glissando', { choices: OFF_ON });
  A('beats', 8, 'Beats', { n: 2, disp: 113, lo: 1, hi: 384, input: 'number', help: '16: sixteenth notes.' }); A('dur', 0x0b, 'Duration', { disp: 21, lo: 0, hi: 100 });
  arpVelocity((key, o, label, more) => A(key, o, label, more), { mode: 0x0e, fixed: 0x0f, ctl: 0x10, pattern: 6 }, (d) => d[arpAt(0x0e)]);
  arpShift((key, o, label, more) => A(key, o, label, more), { amount: 0x11, limit: 0x12, option: 0x13, pattern: 0x15 });
  A('sync', 0x18, 'Sync Type', { disp: 150, hi: 10 }); A('syncto', 0x1a, 'Sync To', { disp: 149, hi: 35 }); A('nbeats', 0x1b, 'Number of Beats', { lo: 1, hi: 32 });
  out.push({ key: 'pad.program', section: 'arp', group: 'Pads', label: 'Program', control: 'list', options: [], get: (d) => { const v = u16(d, arpAt(0x24)); return u16(d, arpAt(0x22)) === 0xffff ? -1 : v; }, set: (d, v) => { put16(d, arpAt(0x22), v < 0 ? 0xffff : 0); put16(d, arpAt(0x24), v < 0 ? 0xffff : v); }, dynamic: (d, ctx) => ({ options: choicesOf(T.PROGRAM, ctx, u16(d, arpAt(0x22)) === 0xffff ? -1 : u16(d, arpAt(0x24)), [[-1, 'This program']]) }) });
  put('arp', 'Pads', 'pad.aux', arpAt(0x29), 'Aux Send', { disp: 21, lo: 0, hi: 100 }); put('arp', 'Pads', 'pad.mode', arpAt(0x2d), 'Mode', { choices: count(['0', '1']), help: 'Not on the unit\'s panel.' });
  for (const n of range(0, 8)) put('arp', 'Pads', `pad.${n + 1}`, arpAt(0x2e + n), `Pad ${n + 1}`, { disp: 1 });
  out.push(...kb3Params());
  return out;
}
const CATEGORIES = count(['None', 'Piano', 'E.Piano', 'Clavier', 'Organ', 'Leads', 'Pads', 'Synth', 'SynBass', 'Strings', 'Brass', 'Winds', 'Ensemble', 'Guitar', 'Bass', 'Drums', 'Perc', 'Voices', 'Mallets', 'Hybrid', 'Misc']);
// two lists whose stored numbers have gaps: the shapes of an LFO, and its slowest rate, which can follow the tempo
// 29 is a shape only where the list has Smp+Hold (PC4)
const SHAPES = [...range(0, textOf(26, 29) === 'Smp+Hold' ? 30 : 29), ...range(40, 12), 54, 55, 58, 59].map((v, i) => [v, textOf(26, i)]);
const MIN_RATES = [185, 186, 187, 188, ...range(0, 185)].map((v) => [v, textOf(146, v > 184 ? v - 189 : v)]);
const PERCENT = range(0, 101).map((v) => [v, `${v}%`]);
const SEND = range(0, 121).map((v) => [v, v ? `${v - 96}dB` : 'off']);
const EMPTY = ['', 19, 0, 0, 0, 0, 19, ['Pad', 44]];
const AMP = ['Level', 42, -96, 24, 0, 0, 42, 0, [51, -100, 100], [42, -96, 96]];
const ALGORITHMS = Object.entries(D.ALGS).map(([i, blocks]) => [Number(i), `${i} (${blocks.map(([, wide]) => wide).join('-')})`]);

/** How loud the notes of an arpeggiator are: a source, or patterns. mode(d): what is chosen. */
function arpVelocity(add, at, mode) {
  add('vel', at.mode, 'Velocity', { disp: 117, hi: 23, relayout: true }); add('fixed', at.fixed, 'Fixed Velocity', { lo: 1, hi: 127, hide: (d) => mode(d) !== 5 });
  add('pattern', at.pattern, 'Velocity Pattern', { n: 2, list: (ctx, now) => choicesOf(T.VELPATTERN, ctx, now, [[0, 'None']]) }); add('velctl', at.ctl, 'Velocity Control', { lo: 0, hi: 127 });
}
function arpShift(add, at) {
  add('shift', at.amount, 'Shift Amount', { disp: 167, lo: -88, hi: 88 }); add('limit', at.limit, 'Shift Limit', { lo: 0, hi: 60 }); add('option', at.option, 'Limit Option', { disp: 116, hi: 6 });
  add('shiftpattern', at.pattern, 'Shift Pattern', { n: 2, list: (ctx, now) => choicesOf(T.SHIFT, ctx, now, [[0, 'None']]) });
}

// ------------------------------------------------------------------ KB3: the tonewheel organ of a program
function kb3Params() {
  const out = [], not = (d) => !isKb3(d), at = HEAD + P.KB3, layer = (o) => layerAt(0) + o;
  const put = (group, key, o, label, more = {}) => out.push(value(typeof o === 'number' ? at + o : o[0], { key: `kb3.${key}`, section: 'kb3', group, label, ...more, hide: (d) => not(d) || !!more.hide?.(d) }));
  const SWITCH = [[0, 'Off'], [255, 'On']], both = (t) => count(t).map(([v, x]) => [v ? 255 : 0, x]), half = { disp: 94, hi: 192 };
  const bars = ['16\'', '5 1/3\'', '8\'', '4\'', '2 2/3\'', '2\'', '1 3/5\'', '1 1/3\'', '1\''];
  put('Tone wheels', 'wheels', 3, 'Tone Wheels', { lo: 24, hi: 91 }); put('Tone wheels', 'organmap', 0x0d, 'Organ Map', { disp: 82, hi: 7 }); put('Tone wheels', 'volmap', 0x17, 'Wheel Volume Map', { disp: 81, hi: 3 });
  put('Tone wheels', 'lower', 0x55, 'Lower Transpose', { disp: 14, lo: -120, hi: 127 }); out.push({ key: 'kb3.upper', section: 'kb3', group: 'Tone wheels', label: 'Upper Transpose', min: -127, max: 87, format: (v) => `${v}ST`, get: (d) => s8(d[layer(0x84)]) - 40, set: (d, v) => { d[layer(0x84)] = v + 40 & 255; }, dynamic: (d) => (not(d) ? { hidden: true } : {}) }); put('Tone wheels', 'uppervol', 0x19, 'Upper Volume Adjust', { disp: 42, lo: -96, hi: 24 }); put('Tone wheels', 'vol', 0x18, 'Volume Adjust', { disp: 42, lo: -96, hi: 96 });
  put('Drawbar mode', 'mode', 7, 'Mode', { choices: both(['Preset', 'Live']), help: 'Live: starts with the drawbars as the sliders stand.' }); put('Drawbar mode', 'steps', 8, 'Steps', { choices: both(['0-127', '0-8']), relayout: true });
  // (o.drawbars: the unit's manual says its sliders pull down for more as drawbars do; then they are drawn as drawbars: devices/generic/drawbar.js)
  bars.forEach((t, i) => put('Drawbars', `bar${i + 1}`, 0x48 + i, `${i + 1}  ${t}`, { lo: 0, hi: 127, control: o.drawbars ? 'drawbar' : 'fader', show: (d) => (d[at + 8] ? { format: (v) => String(Math.round(v * 8 / 127)) } : {}) })); 
  bars.forEach((t, i) => put('Drawbar pitch', `tune${i + 1}`, 0x0e + i, `${i + 1} Tune`, { lo: -12, hi: 127, help: 'Semitones from the key played.' }));
  put('Percussion', 'perc', 0x2b, 'Percussion', { choices: OFF_ON }); put('Percussion', 'percvol', 0x2e, 'Volume', { choices: count(['Soft', 'Loud']) }); put('Percussion', 'percdecay', 0x2d, 'Decay', { choices: count(['Slow', 'Fast']) }); put('Percussion', 'percharm', 0x2c, 'Harmonic', { choices: count(['Low', 'High']) });
  put('Percussion', 'lowharm', 0x30, 'Low Harmonic', { disp: 85, lo: 1, hi: 9 }); put('Percussion', 'highharm', 0x31, 'High Harmonic', { disp: 85, lo: 1, hi: 9 }); put('Percussion', 'steal', 0x2f, 'Steal Bar', { disp: 85, hi: 9 }); put('Percussion', 'percvel', 0x33, 'Velocity Tracking', { disp: 78, lo: 0, hi: 100 });
  ['Loud+Fast', 'Loud+Slow', 'Soft+Fast', 'Soft+Slow'].forEach((g, i) => { put(g, `level${i}`, 0x34 + i, 'Percussion Level', { disp: 89, hi: 240 }); put(g, `time${i}`, 0x38 + i, 'Decay Time', { disp: 90, hi: 255 }); put(g, `org${i}`, 0x3c + i, 'Organ Level', { disp: 89, lo: -120, hi: 120 }); });
  put('Key click', 'click', 9, 'Key Click', { choices: SWITCH }); put('Key click', 'clickvol', 0x29, 'Volume', half); put('Key click', 'clickdecay', 0x2a, 'Decay', { disp: 91, hi: 255 }); put('Key click', 'clickvel', 0x32, 'Velocity Tracking', { disp: 78, lo: 0, hi: 100 }); put('Key click', 'clickpitch', 0x28, 'Pitch', { lo: 1, hi: 120 });
  put('Key click', 'random', 0x53, 'Random', { disp: 78, lo: 0, hi: 100 }); put('Key click', 'retrig', 0x42, 'Retrigger Threshold', half); put('Key click', 'noteatt', 0x51, 'Note Attack', { disp: 92, hi: 3 }); put('Key click', 'noterel', 0x52, 'Note Release', { disp: 93, hi: 1 });
  put('Character', 'preamp', 5, 'Preamp Response', { choices: [[255, 'Off'], [0, 'On']] }); put('Character', 'leak', 0x0c, 'Leakage', half); put('Character', 'leakmode', 0x43, 'Leak Mode', { disp: 95, hi: 5 }); put('Character', 'noise', 0x27, 'Noise Level', half);
  put('Rotary and vibrato', 'speed', 0x44, 'Speed', { choices: count(['Slow', 'Fast']) }); put('Rotary and vibrato', 'vib', 0x45, 'Vibrato/Chorus', { choices: OFF_ON }); put('Rotary and vibrato', 'vibsel', 0x46, 'Vibrato/Chorus Type', { disp: 96, hi: 5 }); put('Pedals', 'leslie', 0x57, 'Leslie Pedal', { choices: count(['None', 'Sustain', 'Sost', 'Soft']), help: 'The pedal that turns the rotary speaker faster and slower.' });
  out.push(value(layer(6), { key: 'kb3.pedal', section: 'kb3', group: 'Pedals', label: 'Expression Pedal', mask: 0xc0, choices: count(['Expression/Foot', 'Expression', 'Foot', 'None']), hide: not }));
  for (const [g, gain, freq, width] of [['Low shelf', 0x1c, 0x1d, 0x40], ['Mid 1', 0x1e, 0x1f, 0x20], ['Mid 2', 0x21, 0x22, 0x23], ['High shelf', 0x24, 0x25, 0x41]]) { const k = g.replace(/\W/g, ''); put(g, `${k}g`, gain, 'Gain', { disp: 36, lo: -120, hi: 120 }); put(g, `${k}f`, freq, 'Frequency', { disp: 97, hi: 127 }); put(g, `${k}w`, width, 'Width', { disp: 98, lo: -64, hi: 64 }); }
  for (const [key, label, bit] of [['sus', 'Sustain', 2], ['sos', 'Sostenuto', 4]]) out.push({ key: `kb3.${key}`, section: 'kb3', group: 'Pedals', label, control: 'list', options: OFF_ON, get: (d) => (d[layer(6)] & bit ? 0 : 1), set: (d, v) => { d[layer(6)] = d[layer(6)] & ~bit | (v ? 0 : bit); }, dynamic: (d) => (not(d) ? { hidden: true } : {}) });
  return out;
}

// ------------------------------------------------------------------ setups
const shownZone = (d) => Math.min(view.zone, zonesOf(d) - 1);
const CONTROLLERS = [['Pitch Wheel Up', 0x27], ['Pitch Wheel Down', 0x3c], ['Mod Wheel', 0x51], ['Pressure', 0x66], ['Slider A', 0x7b], ['Slider B', 0x90], ['Slider C', 0xa5], ['Slider D', 0xba], ['Slider E', 0x14d], ['Slider F', 0x162], ['Slider G', 0x177], ['Slider H', 0x18c], ['Slider I', 0x1a1],
  ...range(9, (o.sliders ?? 9) - 9).map((i) => [`Slider ${String.fromCharCode(65 + i)}`, 0xf9 + 0x15 * i]),
  ['CC Pedal 1', 0xcf], ['CC Pedal 2', 0xe4], ['Breath', 0xf9], ['Ribbon 1', 0x10e], ['Ribbon 2', 0x123], ['Ribbon 3', 0x138]];
const SWITCHES = [['Arp Switch', 0x285], ['Switch', 0x2a0], ['Foot Switch 1', 0x2bb], ['Foot Switch 2', 0x2d6], ['Foot Switch 3', 0x2f1], ...range(0, o.switches ?? 8).map((i) => [`Programmable Switch ${i + 1}`, 0x30c + 0x1b * i])];
/** The effects a setup and the global settings share: 319 bytes from base. */
function sharedFx(put, section, base, setup) {
  const chain = (g, key, o, label) => put(section, g, key, base + o, label, { n: 2, list: (ctx, now) => choicesOf(T.CHAIN, ctx, now, [[0, '0 None']]) });
  for (const [n, at, output, mod, sendAt, preAt, over] of [[1, 0xa2, 0xab, 0xae, 0x22, 0x62, 0xa6], [2, 0xa4, 0xad, 0xaf, 0x42, 0x82, 0xa8]]) {
    const g = `Aux ${n}`;
    chain(g, `aux${n}`, at, 'Chain');
    put(section, g, `aux${n}out`, base + output, 'Output', { disp: 137, hi: 2 }); put(section, g, `aux${n}mod`, base + mod, 'Mod Override', { disp: 152, hi: 255, help: 'Moves the sends in place of what each program says.' });
    if (over) put(section, g, `aux${n}over`, base + over, 'Override', { n: 2, choices: SEND_WORDS, help: '[P]: each program\'s own send.' });
    for (const c of range(0, 16)) {
      put(section, `Aux ${n} sends`, `aux${n}send${c}`, base + sendAt + 2 * c, `Channel ${c + 1}`, { n: 2, choices: SEND_WORDS });
      put(section, `Aux ${n} pre or post`, `aux${n}pre${c}`, base + preAt + 1 + 2 * c, `Channel ${c + 1}`, { choices: [[0, '[P] Program\'s'], [1, 'Post'], [2, 'Pre']] });
    }
  }
  for (const c of range(0, 16)) put(section, 'Insert effects', `alloc${c}`, base + 2 + c, `Channel ${c + 1}`, { choices: [[0, 'No'], [1, 'Yes'], [2, '(Yes)']], help: '(Yes): wanted, but there is no room for it.' });
  const M = 'masterfx';
  put(M, 'Master effects', 'mfx.mode', base + 0x11c, 'Mode', { choices: count(['Master', 'Setup']), help: 'Setup: each setup brings its own.' }); put(M, 'Master effects', 'mfx.order', base + 0x11a, 'Order', { choices: count(['EQ, then Compressor', 'Compressor, then EQ']) }); put(M, 'Master effects', 'mfx.bypass', base + 0x11b, 'Bypass', { choices: count(['Master FX Enabled', 'Master FX Bypassed']) });
  return [...fxValues((d) => ({ id: u16(d, base + 0xb2), a: base + 0xb6 }), { section: M, group: 'Equaliser', key: 'eq.', count: 15 }), ...fxValues((d) => ({ id: u16(d, base + 0xdc), a: base + 0xe0 }), { section: M, group: 'Compressor', key: 'comp.', count: 26 })];
}
const SEND_WORDS = [[0xffff, '[P] Program\'s'], ...SEND];

function setupParams() {
  const out = [], put = (section, group, key, at, label, o) => out.push(value(at, { key, section, group, label, ...o }));
  const X = (group, key, o, label, more) => put('common', group, key, HEAD + o, label, more);
  X('Setup', 'mutes', 0x13, 'Mutes', { disp: 144, hi: 1, help: 'What the zone buttons do.' }); X('Setup', 'auxchan', 0x1a, 'Aux FX Channel', { choices: CHANNELS.map(([v, t]) => [v - 1, t]), help: 'The channel whose program brings the Aux effects.' }); X('Setup', 'kb3chan', 0x1c, 'KB3 Channel', { choices: CHANNELS.map(([v, t]) => [v - 1, t]), help: 'The one channel that can play KB3 programs.' });
  X('Arpeggiators', 'arpglobal', 0x17, 'Arp Global', { disp: 124, hi: 10, help: 'Which arpeggiator the panel button plays.' }); X('Arpeggiators', 'arpsync', 0x18, 'Arp Sync', { choices: OFF_ON, help: 'Not on the unit\'s panel.' });
  const tempo = (d) => u16(d, zoneAt(0) + 0x47c), TEMPO = zoneAt(0) + 0x47c; // the unit takes zone 1's for the whole setup
  X('Tempo', 'clock', S.COMMON + 0x47c, 'Clock Source', { choices: count(['Internal', 'External']), relayout: true }); Object.assign(out.at(-1), { offset: undefined, get: (d) => (tempo(d) ? 0 : 1), set: (d, v) => { if (v !== (tempo(d) ? 0 : 1)) put16(d, TEMPO, v ? 0 : 12000); }, dynamic: undefined });
  out.push({ key: 'tempo', section: 'common', group: 'Tempo', label: 'Tempo', min: 2000, max: 30000, format: (v) => (v / 100).toFixed(2), parse: (t) => Math.round(parseFloat(t) * 100), get: tempo, set: (d, v) => put16(d, TEMPO, v), dynamic: (d) => (tempo(d) ? tempo(d) < 2000 ? { min: 1 } : {} : { hidden: true }) });
  X('Ribbon', 'ribbon', 0x12, 'Ribbon Configuration', { choices: count(['One section', 'Three sections']), relayout: true });
  range(0, 3).forEach((i) => [['pos', 6, 'Position', { choices: count(['Absolute', 'Relative']), hide: (d) => i > 0 && !d[HEAD + 0x12] }], ['spring', 7, 'Spring', { choices: OFF_ON, hide: (d) => i > 0 && !d[HEAD + 0x12], help: 'On: goes back to its centre when let go.' }], ['center', 8, 'Center', { lo: 0, hi: 127, hide: (d) => i > 0 && !d[HEAD + 0x12] }]].forEach(([k, o, label, more]) => X('Ribbon', `ribbon${i + 1}${k}`, o + 4 * i, `${i + 1} ${label}`, more)));
  out.push(...sharedFx(put, 'fx', HEAD + S.SEG1, true));
  for (const z of range(0, S.ZONES)) {
    const a = zoneAt(z), section = `z${z + 1}`, off = (d) => z >= zonesOf(d), Z = (group, key, o, label, more = {}) => put(section, group, `${section}.${key}`, a + o, label, { ...more, hide: (d) => off(d) || !!more.hide?.(d) });
    Z('Zone', 'status', 2, 'Status', { choices: [[2, 'Active'], [1, 'Muted'], [6, 'Solo'], [5, 'Solo, muted']] });
    Z('Zone', 'program', 0x4b8, 'Program', { n: 2, list: (ctx, now) => choicesOf(T.PROGRAM, ctx, now), after: (d, v) => { const [bank, i] = slotOf(v); put16(d, a + 0x0b, bank); d[a + 0x0d] = i; }, help: 'Sets MIDI Bank and MIDI Program too.' });
    Z('Zone', 'channel', 3, 'Channel', { choices: CHANNELS }); Z('Zone', 'dest', 5, 'Destination', { choices: [1, 3, 5, 7, 2, 4, 6, 0].map((v) => [v, ['None', 'Local', 'MIDI', 'Local+MIDI', 'USB MIDI', 'Local+USB', 'MIDI+USB', 'Local+MIDI+USB'][v]]) });
    out.push(value(HEAD + S.SEG1 + 0x11e + z, { key: `${section}.out`, section, group: 'Zone', label: 'Out', choices: count(['Auto', 'Primary', 'Secondary']), hide: off, help: 'Which outputs the zone goes to. Auto: as its program says.' }));
    Z('Zone', 'input', 4, 'Input Channel', { choices: [[255, 'None'], ...range(0, 35).map((v) => [v, textOf(189, v).replace(/[()]/g, '')])], help: 'L+M: the keyboard and this MIDI channel. M: MIDI only.' }); Z('Zone', 'arpeg', 0x17, 'Arpeggiator', { choices: OFF_ON, help: 'Plays what an arpeggiator plays.' }); Z('Zone', 'arpno', 0x18, 'Arp Number', { choices: range(0, 16).map((v) => [v, String(v + 1)]) });
    Z('Keys', 'low', 0x12, 'Low Key', { disp: 1 }); Z('Keys', 'high', 0x13, 'High Key', { disp: 1 }); Z('Keys', 'map', 0x14, 'Note Map', { disp: 74, hi: 12 }); Z('Keys', 'transpose', 0x15, 'Transpose', { n: 2, disp: 14, lo: -128, hi: 127, input: 'number' });
    Z('Velocity', 'vlow', 0x23, 'Low Velocity', { lo: 1, hi: 127, input: 'number' }); Z('Velocity', 'vhigh', 0x24, 'High Velocity', { lo: 1, hi: 127, input: 'number' }); Z('Velocity', 'vscale', 0x1f, 'Velocity Scale', { n: 2, disp: 21, lo: -300, hi: 300 }); Z('Velocity', 'voffset', 0x21, 'Velocity Offset', { n: 2, lo: -128, hi: 127 }); Z('Velocity', 'vcurve', 0x25, 'Velocity Curve', { choices: CURVES });
    Z('Volume and pan', 'vol', 0x1b, 'Entry Volume', { disp: 76, lo: -1 }); Z('Volume and pan', 'volx', 0x1c, 'Exit Volume', { disp: 76, lo: -1 }); Z('Volume and pan', 'pan', 0x1d, 'Entry Pan', { disp: 76, lo: -1 }); Z('Volume and pan', 'panx', 0x1e, 'Exit Pan', { disp: 76, lo: -1 });
    Z('Pitch bend', 'bust', 6, 'Bend Up', { disp: 77, lo: -1, hi: 127, help: 'Prog: the program\'s own range.' }); Z('Pitch bend', 'buct', 7, 'Bend Up Cents', { disp: 148, lo: -1, hi: 100 }); Z('Pitch bend', 'bdst', 0x4ba, 'Bend Down', { disp: 77, lo: -1, hi: 127 }); Z('Pitch bend', 'bdct', 0x4bb, 'Bend Down Cents', { disp: 148, lo: -1, hi: 100 });
    Z('Pitch bend', 'aux1u', 8, 'Aux Bend 1 Up', { disp: 14, hi: 60 }); Z('Pitch bend', 'aux1d', 9, 'Aux Bend 1 Down', { disp: 14, hi: 60 }); Z('Pitch bend', 'aux2', 0x0a, 'Aux Bend 2 Range', { disp: 14, hi: 60 });
    Z('Sent program change', 'entry', 0x0e, 'Entry Program Change', { choices: OFF_ON, help: 'Sends the zone\'s program change when the setup is selected.' }); Z('Sent program change', 'bankmode', 0x0f, 'Bank Mode', { disp: 73, hi: 4 }); Z('Sent program change', 'bank', 0x0b, 'MIDI Bank', { n: 2, lo: -1, hi: 16383, input: 'number', help: '-1: none.' }); Z('Sent program change', 'pc', 0x0d, 'MIDI Program', { lo: 0, hi: 127, input: 'number' });
  }
  // the rest of a zone, for the zone chosen on the page
  const at = (o) => (d) => zoneAt(shownZone(d)) + o, W = (section, group, key, o, label, more) => put(section, group, key, at(o), label, more);
  const chooser = (section) => out.push({ key: `zone@${section}`, section, group: 'Zone', label: 'Show zone', view: true, relayout: true, control: 'list', options: [[0, '1 of 1']], get: (d) => shownZone(d), set: (_d, v) => { view.zone = v; }, dynamic: (d, ctx) => ({ options: range(0, zonesOf(d)).map((z) => { const n = nameFor(T.PROGRAM, u16(d, zoneAt(z) + 0x4b8), ctx); return [z, `${z + 1} of ${zonesOf(d)}${n ? ` (${n})` : ''}`]; }) }) });
  const CTRL = { n: 2, disp: 102, lo: -1, hi: 178 };
  for (const [section, from, to] of [['ctl', 0, 3], ['sliders', 4, CONTROLLERS.length - 7], ['pedals', CONTROLLERS.length - 6, CONTROLLERS.length - 1]]) {
    chooser(section);
    for (const [g, o] of CONTROLLERS.slice(from, to + 1)) {
      W(section, g, `${g}.to`, o, 'Destination', CTRL); W(section, g, `${g}.scale`, o + 0x0a, 'Scale', { n: 2, disp: 78, lo: -300, hi: 300 }); W(section, g, `${g}.offset`, o + 0x0c, 'Offset', { n: 2, lo: -128, hi: 127 });
      W(section, g, `${g}.curve`, o + 0x12, 'Curve', { choices: CURVES }); W(section, g, `${g}.entry`, o + 0x10, 'Entry Value', { disp: 76, lo: -1 }); W(section, g, `${g}.exit`, o + 0x11, 'Exit Value', { disp: 76, lo: -1 });
    }
  }
  chooser('switches');
  for (const [g, o] of SWITCHES) {
    W('switches', g, `${g}.type`, o + 0x18, 'Type', { choices: count(['Momentary', 'Toggled']) }); W('switches', g, `${g}.on`, o, 'On Control', CTRL); W('switches', g, `${g}.onv`, o + 0x14, 'On Value', { disp: 76, lo: -1 }); W('switches', g, `${g}.off`, o + 0x0a, 'Off Control', CTRL); W('switches', g, `${g}.offv`, o + 0x15, 'Off Value', { disp: 76, lo: -1 });
    W('switches', g, `${g}.entry`, o + 0x16, 'Entry State', { disp: 140, lo: -1, hi: 1 }); W('switches', g, `${g}.exit`, o + 0x17, 'Exit State', { disp: 140, lo: -1, hi: 1 });
  }
  chooser('arp');
  const A = (key, o, label, more) => W('arp', 'Arpeggiator', `arp.${key}`, o, label, more);
  A('on', 0x472, 'Active', { choices: OFF_ON }); A('low', 0x470, 'Low Key', { disp: 1 }); A('high', 0x471, 'High Key', { disp: 1 }); A('latch', 0x473, 'Latch', { disp: 114, hi: 9 }); A('order', 0x474, 'Play Order', { disp: 115, hi: 8 }); A('gliss', 0x475, 'Glissando', { choices: OFF_ON });
  A('beats', 0x478, 'Beats', { n: 2, disp: 113, lo: 1, hi: 384, input: 'number', help: '16: sixteenth notes.' }); A('dur', 0x47b, 'Duration', { disp: 21, lo: 1, hi: 100 });
  arpVelocity(A, { mode: 0x47e, fixed: 0x47f, ctl: 0x480, pattern: 0x476 }, (d) => d[at(0x47e)(d)]); arpShift(A, { amount: 0x481, limit: 0x482, option: 0x483, pattern: 0x485 });
  A('sync', 0x488, 'Sync Type', { disp: 150, hi: 10 }); A('syncto', 0x48a, 'Sync To', { disp: 149, hi: 35 }); A('nbeats', 0x48b, 'Number of Beats', { lo: 1, hi: 32 });
  chooser('riff');
  const riffOff = (d) => !d[at(0x492)(d)], F = (group, key, o, label, more = {}) => W('riff', group, `riff.${key}`, o, label, { hide: riffOff, ...more }), RELEASE = (d) => riffOff(d);
  F('Riff', 'on', 0x492, 'Riff', { choices: OFF_ON, hide: null, relayout: true, help: 'A song the zone plays.' }); F('Riff', 'song', 0x495, 'Song', { n: 2, list: (ctx, now) => choicesOf(T.SONG, ctx, now), after: (d) => put16(d, at(0x493)(d), 0) });
  F('Riff', 'loop', 0x497, 'Loop', { choices: [[1, 'Forever'], [2, 'Once']] }); F('Riff', 'track', 0x4a7, 'Track', { choices: [[255, 'All'], ...range(0, 16).map((v) => [v, String(v + 1)])] }); F('Riff', 'local', 0x4a0, 'Local', { choices: OFF_ON }); F('Riff', 'rechannel', 0x498, 'Rechannel', { choices: OFF_ON });
  F('Riff', 'transpose', 0x499, 'Transpose', { choices: OFF_ON, relayout: true }); F('Riff', 'root', 0x49a, 'Root Key', { disp: 1, hide: (d) => riffOff(d) || !d[at(0x499)(d)] });
  F('Trigger keys', 'lo', 0x49b, 'Trigger Low', { disp: 1 }); F('Trigger keys', 'hi', 0x49c, 'Trigger High', { disp: 1 }); F('Trigger keys', 'rlo', 0x49d, 'Release Low', { disp: 1, hide: RELEASE }); F('Trigger keys', 'rhi', 0x49e, 'Release High', { disp: 1, hide: RELEASE }); F('Trigger keys', 'cond', 0x49f, 'Conditional Release', { choices: OFF_ON });
  F('Sync', 'zone', 0x4a1, 'Sync Zone', { disp: 149, hi: 35 }); F('Sync', 'type', 0x4a2, 'Sync Type', { disp: 150, hi: 10 }); F('Sync', 'rzone', 0x4b6, 'Release Sync Zone', { disp: 149, hi: 35 }); F('Sync', 'rtype', 0x4b7, 'Release Sync Type', { disp: 150, hi: 10 });
  const bpm = (d) => { const a = at(0x4a3)(d); return u16(d, a) ? s16(d, a + 2) : u16(d, a + 2); };
  out.push({ key: 'riff.bpm', section: 'riff', group: 'Playing', label: 'BPM', min: -2, max: 40000, format: (v) => ({ '-2': 'Sequence', '-1': 'Setup', 0: 'External' }[v] ?? String(v / 100)), parse: (t) => { const v = { sequence: -2, setup: -1, external: 0 }[String(t).trim().toLowerCase()] ?? parseFloat(t); return v > 0 ? Math.round(v * 100) : Math.round(v); }, help: 'A tempo, or -2: the song\'s own, -1: the setup\'s, 0: external clock.', get: bpm, set: (d, v) => { put16(d, at(0x4a3)(d), v < 0 ? 0xffff : 0); put16(d, at(0x4a5)(d), v & 0xffff); }, dynamic: (d) => (riffOff(d) ? { hidden: true } : {}) });
  // where in the song it starts and stops: ticks, 960 a beat, shown as the unit does
  const place = (v) => `${Math.floor(v / 3840) + 1}:${Math.floor(v / 960) % 4 + 1}:${v % 960}`;
  for (const [key, o, label] of [['start', 0x4aa, 'Start'], ['stop', 0x4ae, 'Stop']]) out.push({ key: `riff.${key}`, section: 'riff', group: 'Riff', label, min: 0, max: 384000, format: place, parse: (t) => { const [bar, beat = 1, tick = 0] = String(t).split(':').map(Number); return (bar - 1) * 3840 + (beat - 1) * 960 + tick; }, help: 'Bar : beat : tick, 960 ticks a beat.', get: (d) => u16(d, at(o - 2)(d)) * 65536 + u16(d, at(o)(d)), set: (d, v) => { put16(d, at(o - 2)(d), v >> 16); put16(d, at(o)(d), v & 0xffff); }, dynamic: (d) => (riffOff(d) ? { hidden: true } : {}) });
  F('Playing', 'vel', 0x4b1, 'Velocity', { disp: 21, lo: 0, hi: 127 }); F('Playing', 'dur', 0x4b2, 'Duration', { n: 2, disp: 21, lo: 1, hi: 1000 }); F('Playing', 'offset', 0x4b4, 'Offset', { n: 2, lo: -1024, hi: 1024, help: 'In ticks.' });
  return out;
}
const CURVES = count(['Linear', 'Compress', 'Expand', 'Crossfade', 'Bump', 'Rvrs Linear', 'Rvrs Expand', 'Rvrs Compress', 'Rvrs Crossfade'], 1);

// ------------------------------------------------------------------ effects chains and single effects
const chooseEffect = (at, o, after) => ({
  control: 'list', relayout: true, options: EFFECT_LIST, help: 'Another effect starts with its own standard values.', ...o,
  get: (d) => u16(d, at(d) + 2), set: (d, v) => { if (FX[v] && v !== u16(d, at(d) + 2)) { startEffect(d, at(d), v); after?.(d); } },
});
function chainParams() {
  const out = [], none = (d) => !boxesOf(d), put = (section, group, key, at, label, o) => out.push(value(at, { key, section, group, label, ...o })), a = (d) => boxAt(shownBox(d));
  const title = (d, i) => { const id = u16(d, boxAt(i) + 2); return `${i + 1} ${FX[id]?.[0] ?? id}`; };
  out.push({ key: 'box', section: 'boxes', group: 'Effect', label: 'Show box', view: true, relayout: true, control: 'list', options: [[0, '1']], get: shownBox, set: (_d, v) => { view.box = v; }, dynamic: (d) => (none(d) ? { hidden: true } : { options: range(0, boxesOf(d)).map((i) => [i, title(d, i)]) }) });
  out.push({ key: 'effect', section: 'boxes', group: 'Effect', label: 'Effect', ...chooseEffect(a, {}, (d) => { const n = shownBox(d); for (const k of range(0, C.MOD_COUNT)) if (s16(d, modAt(k)) === n) clearMod(d, k); }), dynamic: (d) => (none(d) ? { hidden: true } : {}) });
  out.push({ key: 'units', section: 'boxes', group: 'Effect', label: 'Units used', readOnly: true, min: 0, max: 64, help: `The unit has ${o.fxUnits ?? 16} for everything that sounds.`, get: (d) => range(0, boxesOf(d)).reduce((n, i) => n + unitsOf(u16(d, boxAt(i) + 2)), 0), set: () => {} });
  out.push(...fxValues(box, { section: 'boxes', group: 'Values', key: '' }));
  for (const k of range(0, C.MOD_COUNT)) {
    const m = modAt(k), group = `Modulation ${k + 1}`, off = (d) => s16(d, m) < 0, slot = (d) => (off(d) ? null : FX[u16(d, boxAt(s16(d, m)) + 2)]?.[3][s16(d, m + 2)] ?? null), key = (t) => `mod${k + 1}.${t}`;
    out.push({ key: key('box'), section: 'mods', group, label: 'Box', control: 'list', relayout: true, options: [[-1, 'None']], get: (d) => s16(d, m), set: (d, v) => { if (v < 0) { clearMod(d, k); return; } if (off(d)) put16(d, m + 2, 0); put16(d, m, v); start(d); }, dynamic: (d) => ({ options: [[-1, 'None'], ...range(0, boxesOf(d)).map((i) => [i, title(d, i)])] }) });
    const start = (d) => { const s = slot(d) ?? (put16(d, m + 2, 0), slot(d)); if (s) { const f = FX[u16(d, boxAt(s16(d, m)) + 2)]; put16(d, m + 4, u16(d, boxAt(s16(d, m)) + 6 + 2 * (3 + tempoWord(f) + s16(d, m + 2)))); } };
    out.push({ key: key('param'), section: 'mods', group, label: 'Parameter', control: 'list', relayout: true, options: [[0, '1']], get: (d) => s16(d, m + 2), set: (d, v) => { put16(d, m + 2, v); start(d); }, dynamic: (d) => { const f = off(d) ? null : FX[u16(d, boxAt(s16(d, m)) + 2)]; return f ? { options: f[3].map(([n], i) => [i, n || `Value ${i + 1}`]) } : { hidden: true }; } });
    out.push({ key: key('adjust'), section: 'mods', group, label: 'Adjust', min: 0, max: 1, get: (d) => s16(d, m + 4), set: (d, v) => put16(d, m + 4, v & 0xffff), dynamic: (d) => { const s = slot(d), now = s16(d, m + 4); return s ? fxUi(s[1], Math.min(s[2], now), Math.max(s[3], now)) : { hidden: true }; } });
    out.push(value(m + 6, { key: key('src'), section: 'mods', group, label: 'Source', n: 2, disp: 152, lo: 0, hi: 255, hide: off }));
    out.push({ key: key('depth'), section: 'mods', group, label: 'Depth', min: -1, max: 1, get: (d) => s16(d, m + 8), set: (d, v) => put16(d, m + 8, v & 0xffff), dynamic: (d) => { const s = slot(d), now = s16(d, m + 8); return s ? fxUi(s[5], Math.min(s[6], now), Math.max(s[7], now)) : { hidden: true }; } });
  }
  const Y = HEAD;
  [0, 8].forEach((o, i) => { const g = `FXLFO${i + 1}`, w = (key, at, label, more) => put('ctl', g, `${g}.${key}`, Y + o + at, label, more); w('rate', 2, 'Rate Control', { disp: 11, hi: 255 }); w('min', 3, 'Min Rate', { choices: MIN_RATES }); w('max', 4, 'Max Rate', { disp: 7, hi: 184, hide: (d) => d[Y + o + 3] > 184 }); w('shape', 6, 'Shape', { choices: SHAPES }); w('phase', 5, 'Phase', { disp: 27, hi: 3 }); });
  [16, 24].forEach((o, i) => { const g = `FXASR${i + 1}`; [['trig', 2, 'Trigger', { disp: 11, hi: 255 }], ['mode', 3, 'Mode', { disp: 28, hi: 2 }], ['delay', 4, 'Delay', { disp: 20, hi: 249 }], ['attack', 5, 'Attack', { disp: 20, hi: 249 }], ['release', 7, 'Release', { disp: 20, hi: 249 }]].forEach(([k, at, label, more]) => put('ctl', g, `${g}.${k}`, Y + o + at, label, more)); });
  [32, 36, 40, 44].forEach((o, i) => { const g = `FXFUN${i + 1}`; put('ctl', g, `${g}.a`, Y + o + 2, 'Input a', { disp: 11, hi: 255 }); put('ctl', g, `${g}.b`, Y + o + 3, 'Input b', { disp: 11, hi: 255 }); put('ctl', g, `${g}.op`, Y + o + 1, 'Function', { disp: 29, hi: 70 }); });
  return out;
}
const modAt = (k) => HEAD + C.MODS + C.MOD * k;
function clearMod(d, k) { [0xffff, 0xffff, 0, 0, 0].forEach((v, i) => put16(d, modAt(k) + 2 * i, v)); }
function presetParams() {
  return [{ key: 'effect', section: 'main', group: 'Effect', label: 'Effect', ...chooseEffect(() => HEAD, {}) }, ...fxValues((d) => ({ id: u16(d, HEAD + 2), a: HEAD + 6 }), { section: 'main', group: 'Values', key: '' })];
}
const presetEffect = (id) => PRESET_EFFECT.get(id);

// ------------------------------------------------------------------ maps, patterns, Quick Access banks
const NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const intonationParams = () => NOTE.map((t, i) => value(HEAD + 2 * i, { key: `n${i}`, section: 'main', group: 'Intonation', label: t, n: 2, disp: 17, lo: -100, hi: 100, input: 'number' }));
const mapParams = () => range(0, 8).map((i) => value(HEAD + i, { key: `p${i + 1}`, section: 'main', group: 'Map', label: `In ${16 * (i + 1) - 1}`, lo: 0, hi: 127, help: 'What comes out when this is played; between the points it runs straight.' }));
function patternParams(shift) {
  const lo = shift ? -88 : -127, hi = -lo;
  return [
    { key: 'length', section: 'main', group: 'Pattern', label: 'Length', min: 1, max: STEPS, input: 'number', relayout: true, get: stepsOf, set: (d, v) => { const n = stepsOf(d); for (let i = n; i < v; i++) d[HEAD + 4 + i] = 0; put16(d, HEAD + 2, v); } },
    ...range(0, STEPS).map((i) => ({ key: `s${i + 1}`, section: 'main', group: 'Pattern', label: `Step ${i + 1}`, min: lo - 1, max: hi, format: (v) => (v < lo ? 'Rest' : `${v > 0 ? '+' : ''}${v}${shift ? 'ST' : ''}`), get: (d) => Math.max(lo - 1, s8(d[HEAD + 4 + i])), set: (d, v) => { d[HEAD + 4 + i] = (v < lo ? REST : v) & 255; }, dynamic: (d) => (i >= stepsOf(d) ? { hidden: true } : {}) })),
  ];
}
function qaParams() {
  const out = [];
  for (const i of [1, 2, 3, 4, 5, 6, 7, 8, 9, 0]) {
    const a = HEAD + 2 + 12 * (o.qaFirst ? (i + 9) % 10 : i), group = `Button ${i}`, setup = (d) => u16(d, a + 6) === T.SETUP;
    out.push({ key: `t${i}`, section: 'main', group, label: 'Kind', control: 'list', relayout: true, options: [[T.PROGRAM, 'Program'], [T.SETUP, o.setupWord ?? 'Setup']], get: (d) => u16(d, a + 6), set: (d, v) => { if (v !== u16(d, a + 6)) { put16(d, a + 4, 0); put16(d, a + 6, v); put16(d, a, 0); put16(d, a + 2, 1); } } });
    out.push({ key: `o${i}`, section: 'main', group, label: 'Program', control: 'list', options: [], get: (d) => u16(d, a + 2), set: (d, v) => { put16(d, a, 0); put16(d, a + 2, v); }, dynamic: (d, ctx) => ({ label: setup(d) ? o.setupWord ?? 'Setup' : 'Program', options: choicesOf(setup(d) ? T.SETUP : T.PROGRAM, ctx, u16(d, a + 2)) }) });
  }
  return out;
}

// ------------------------------------------------------------------ the global settings and the 16 MIDI channels
function masterParams() {
  const out = [], put = (section, group, key, at, label, o) => out.push(value(at, { key, section, group, label, ...o })), X = (section, group, key, o, label, more) => put(section, group, key, HEAD + o, label, more);
  const map = (type) => ({ n: 2, list: (ctx, now) => choicesOf(type, ctx, now) }), Q = (...x) => X('global', ...x), M = (...x) => X('midi', ...x);
  Q('Sound', 'tune', 3, 'Tune', { n: 2, disp: 17, lo: -100, hi: 100 }); Q('Sound', 'transpose', 5, 'Transpose', { n: 2, disp: 14, lo: -128, hi: 127, input: 'number' }); Q('Sound', 'inton', 0x0d, 'Intonation', map(T.INTONATION)); Q('Sound', 'intonkey', 0x10, 'Intonation Key', { choices: count(NOTE) }); Q('Sound', 'remap', 0x16, 'Drum Remap', { choices: count(['None', 'GM']) });
  Q('Keyboard', 'velmap', 7, 'Velocity Map', map(T.VELOCITY)); Q('Keyboard', 'padmap', 9, 'Pad Velocity Map', map(T.VELOCITY)); Q('Keyboard', 'pressmap', 0x0b, 'Pressure Map', map(T.PRESSURE)); Q('Keyboard', 'keyaction', 0x25, 'Key Action Map', { n: 2, lo: 0, hi: 32767, input: 'number' });
  Q('Outputs', 'digout', 0x12, 'Digital Output', { disp: 38, hi: 9 }); Q('Outputs', 'digvol', 0x23, 'Digital Output Volume', { choices: count(['Variable', 'Fixed']) }); Q('Outputs', 'auxpair', 0x2a, 'Aux Output Pair', { choices: count(['Normal', 'Mirror Primary Outputs']) });
  out.push({ key: 'tempo', section: 'global', group: 'Clock', label: 'Tempo', min: 2000, max: 30000, format: (v) => (v / 100).toFixed(2), parse: (t) => Math.round(parseFloat(t) * 100), get: (d) => u16(d, HEAD + 0x17), set: (d, v) => put16(d, HEAD + 0x17, v), offset: HEAD + 0x17, dynamic: (d) => { const v = u16(d, HEAD + 0x17); return v < 2000 || v > 30000 ? { min: Math.min(2000, v), max: Math.max(30000, v) } : {}; } });
  Q('Clock', 'clock', 0x1a, 'Clock Source', { choices: count(['Internal', 'External']) }); Q('Clock', 'clockout', 0x1c, 'Output Clock', { choices: OFF_ON });
  Q('Panel', 'fxmode', 0x48, 'FX Mode', { choices: count(['Performance', 'Multitrack']) }); Q('Panel', 'entry', 2, 'ID Entry', { choices: count(['Global', 'Bank']) }); Q('Panel', 'lock', 0x1f, 'Master Lock', { choices: OFF_ON }); Q('Panel', 'demo', 0x20, 'Demo Button', { choices: OFF_ON }); Q('Panel', 'buttons', 0x24, 'Buttons', { choices: OFF_ON }); Q('Panel', 'safe', G.AT[2] + 0x365, 'Safe Mode', { choices: OFF_ON }); Q('Panel', 'song', 0x21, 'Default Song', { n: 2, list: (ctx, now) => choicesOf(T.SONG, ctx, now, [[0, 'None']]) });
  Q('Panel', 'setupctls', 0x4c, 'Setup Controls', { choices: count(['Instant', 'PassEntry']), help: 'PassEntry: a slider counts once it passes the stored value.' }); Q('Panel', 'display', G.AT[2] + 0x359, 'Display', { choices: count(['Lyr/Zones', 'Ctls', 'Large']) }); Q('Panel', 'qacat', G.AT[2] + 0x361, 'QA/Category Buttons', { choices: count(['Favorite', 'MIDIState']) });
  M('Receive', 'mode', 0x35, 'MIDI Mode', { choices: [[1, 'Omni'], [2, 'Poly'], [3, 'Multi']] }); M('Receive', 'sysex', 0x3c, 'SysEx ID', { lo: 0, hi: 127, input: 'number', help: 'After a change, set the same ID on the Connect page.' }); M('Receive', 'bank', 0x3d, 'Bank Select', { choices: [[1, 'Ctl 0'], [2, 'Ctl 32'], [3, 'Ctl 0/32']], help: 'Ctl 0/32 or Ctl 32: programs can be selected from here in every bank.' }); M('Receive', 'ano', 0x36, 'All Notes Off', { choices: count(['Normal', 'Ignore']) });
  M('Receive', 'localkbd', 0x3e, 'Local Keyboard Channel', { choices: [[0, 'None'], ...CHANNELS], help: 'Notes on this channel play as the unit\'s own keyboard does.' }); M('Receive', 'pcmode', 0x37, 'Program Change Mode', { choices: count(['Extended', 'K2600', 'QAccess']) }); M('Receive', 'rvmap', 0x38, 'Velocity Map', map(T.VELOCITY)); M('Receive', 'rpmap', 0x3a, 'Pressure Map', map(T.PRESSURE));
  M('Transmit', 'ctlsetup', 0x2b, 'Control Setup', { n: 2, list: (ctx, now) => choicesOf(T.SETUP, ctx, now), help: 'Its zone 1 says what the sliders and pedals send in Program mode.' }); M('Transmit', 'dest', 0x2d, 'Destination', { choices: [1, 3, 5, 7, 2, 4, 6, 0].map((v) => [v, ['None', 'Local', 'MIDI', 'Local+MIDI', 'USB MIDI', 'Local+USB', 'MIDI+USB', 'Local+MIDI+USB'][v]]) }); M('Transmit', 'xpc', 0x32, 'Program Change', { choices: OFF_ON }); M('Transmit', 'xsetups', 0x33, 'Change Setups', { choices: count(['Immediate', 'All Keys Up'], 1), help: 'When a newly selected setup takes over.' });
  M('Transmit', 'xtrans', 0x3f, 'Transpose', { n: 2, disp: 14, lo: -128, hi: 127, input: 'number' }); M('Transmit', 'xvmap', 0x2e, 'Velocity Map', map(T.VELOCITY)); M('Transmit', 'xpmap', 0x30, 'Pressure Map', map(T.PRESSURE)); M('General MIDI', 'gm', 0x14, 'General MIDI', { choices: OFF_ON });
  out.push(...sharedFx(put, 'fx', HEAD + G.AT[1], false));
  for (const c of range(0, 16)) {
    const a = channelAt(c), section = `c${c + 1}`, Z = (key, o, label, more) => put(section, `Channel ${c + 1}`, `${section}.${key}`, a + o, label, more);
    Z('on', 2, 'Enable', { choices: [[0, 'On'], [1, 'Off']] }); Z('program', 0, 'Program', { n: 2, list: (ctx, now) => choicesOf(T.PROGRAM, ctx, now) }); Z('vol', 4, 'Volume', { help: MIX_HELP }); Z('pan', 3, 'Pan', { help: MIX_HELP });
    Z('lockp', 5, 'Program Lock', { choices: OFF_ON, help: 'On: MIDI does not change it.' }); Z('lockpan', 6, 'Pan Lock', { choices: [[0, 'Off'], [2, 'On']] }); Z('lockv', 7, 'Volume Lock', { choices: OFF_ON });
  }
  return out;
}
/** Where each controller stands when the program is chosen: the program's own, then those of the effects chains it uses. at: where the list
 *  begins, 4 bytes each (see kurzweil-vast-model.js); many(d): how many there are; disp: the texts of the controllers' names. */
function entryRows({ at, many, max, disp }) {
  const OF = [, 'Program', 'Aux 1', 'Aux 2', 'Insert'], NONE = { lo: -1, hi: 127, format: (v) => (v < 0 ? 'None' : String(v)), parse: (t) => (/^n/i.test(t) ? -1 : parseInt(t, 10)) };
  const what = (d, i) => { const [of, to] = [d[at + 4 * i], d[at + 4 * i + 1]], own = of === 1 && infoOf(d).find((x) => x.cc === to)?.text.replace(/\0/g, '').trim(); return `${of === 1 ? '' : `${OF[of] ?? `Layer insert ${of - 4}`}: `}${own || textOf(disp, to).replace(/ *\(.*\)$/, '')} (${to})`; };
  return range(0, max).flatMap((i) => {
    const row = (key, group, off, more) => ({ ...value(at + 4 * i + off, { key, section: 'ctl', group, label: `Entry ${i + 1}`, ...more }), dynamic: (d) => (i >= many(d) ? { hidden: true } : { label: what(d, i) }) });
    return [row(`entry${i + 1}`, 'Entry values', 2, NONE), row(`entryctl${i + 1}`, 'Moved by controller', 3, { ...NONE, input: 'number' })];
  });
}
const MIX_HELP = 'Taken while the channel is on and MIDI Mode is Multi.';
const channelAt = (c) => HEAD + G.AT[3] + 2 + 8 * c;
return {
  view, FACTORY, OWN, nameFor, choicesOf, textOf, uiOf, tempoWord, MAX_FX, unitsOf, fxUi, startEffect, shownBox, shownLayer, algorithmOf, blockAfter, putFunction,
  programParams, shownZone, setupParams, chainParams, modAt, clearMod, presetParams, presetEffect, intonationParams, mapParams, patternParams, qaParams, masterParams,
  channelAt, infoOf, setInfo,
  tools: { value, count, range, table, OFF_ON, CHANNELS, SEND, SEND_WORDS, CURVES, NOTE, fxValues, SLOT, entryRows, CONTROLLERS },
};
}
