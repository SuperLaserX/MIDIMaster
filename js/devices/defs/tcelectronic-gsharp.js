// TC Electronic G-Sharp (OS 1.3), guitar effects and reverb; see docs/devices/tcelectronic-gsharp.md.
// tcelectronic-gsharp-common.js: messages, the numbers behind the knobs, simulator. Here: the controls, the translator and the pages.
import { partsDump } from '../generic/partsdump.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import * as X from './tcelectronic-gsharp-common.js';

const { EFFECTS, NAME, REVERBS, SIZE, USERS, V, amount, clampTo, decaySeconds, delayMs, equal, idOf, isDelay, isTremolo, nameOf, nearest, opts, parse, preDelayMs, range, setName, setSetting, setVal, setting, speedHz, tidyPreset, val } = X;
const UNIT = 'G-Sharp', EMPTY = '(empty)', unit = { target: 0, undo: [], settings: null, g: null }; let session;
const same = (ctx) => { if (ctx && ctx.loaded !== session) { session = ctx.loaded; unit.undo = []; unit.settings = null; } }, flat = (msgs) => Uint8Array.from(msgs.flatMap((m) => Array.from(m)));
const NO_ANSWER = `No answer. Connect both MIDI cables. The device ID here is the MIDI channel of the ${UNIT} minus 1 (127 for Omni).`, placeText = (n) => (n ? `Preset ${n}` : 'Sound in use');

// ------------------------------------------------------------------ the controls
const number = (t) => Number.parseFloat(String(t).replace(',', '.')), few = (v) => (v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2)), msText = (v) => `${v < 10 ? +v.toFixed(1) : Math.round(v)} ms`, percent = (v) => `${v < 10 ? +v.toFixed(1) : Math.round(v)}%`;
/** A knob: position 0-127 with the number that the sound program makes of it. f(position) is the number, text shows it. */
const knob = (f, text, typed = number) => ({ min: 0, max: 127, format: (v) => text(f(v)), parse: (t) => { const want = typed(t); return Number.isFinite(want) ? nearest(f, want) : NaN; } }), HIDE = { hidden: true };
const mix = knob((v) => (100 * v) / 127, percent), speed = (t) => { const k = knob((v) => Math.log(speedHz(t, v)), (v) => `${few(Math.exp(v))} Hz`, (x) => Math.log(number(x))); return { label: 'Speed', ...k }; };
const milliseconds = (t) => number(t) * (/\d\s*s/i.test(t) ? 1000 : 1), delayTime = (t, tap) => ({ label: 'Delay time', ...knob((v) => delayMs(t, v, tap), msText, milliseconds) });
const p = (i, key, label, group, more = {}) => ({ key, label, group, i, min: 0, max: 127, get: (d) => val(d, i), set: (d, v) => setVal(d, i, v), ...more });
export const params = [
  p(V.effect, 'effect', 'Effect', 'Effects', { options: opts(EFFECTS), relayout: true }),
  p(V.effectsMix, 'effectsMix', 'Effects mix', 'Effects', { ...mix, help: 'At 50% the dry and the effect sound are both full' }),
  p(V.tap, 'tap', 'Tap time', 'Effects', { min: X.TAP[0], max: X.TAP[1], relayout: true, format: (v) => `${v} ms (${Math.round(60000 / v)} BPM)`, parse: (t) => (/bpm/i.test(t) && !/ms/i.test(t) ? Math.round(60000 / number(t)) : number(t)), dynamic: (d) => (isDelay(val(d, V.effect)) && val(d, V.effect) !== X.SLAPBACK ? {} : HIDE), help: 'The time between two taps. You can type BPM' }),
  p(V.timing, 'timing', 'Timing', 'Effects', { dynamic: (d) => { const t = val(d, V.effect); return !t ? HIDE : isDelay(t) ? delayTime(t, val(d, V.tap)) : speed(t); }, help: 'For most delays this knob makes the tap time half to twice as long' }),
  p(V.feedback, 'feedback', 'Feedback', 'Effects', { dynamic: (d) => { const t = val(d, V.effect); return !t || t === X.SLAPBACK ? HIDE : { label: isDelay(t) ? 'Feedback' : 'Depth', ...knob((v) => amount(t, v), percent) }; } }),
  p(V.reverb, 'reverb', 'Reverb', 'Reverb', { options: opts(REVERBS), relayout: true }),
  p(V.reverbMix, 'reverbMix', 'Reverb mix', 'Reverb', { ...mix, help: 'At 50% the sound before the reverb and the reverb are both full' }),
  p(V.preDelay, 'preDelay', 'Pre delay', 'Reverb', { dynamic: (d) => { const t = val(d, V.reverb); return t ? knob((v) => preDelayMs(t, v), msText, milliseconds) : HIDE; }, help: 'Some reverbs have other times with a 48 kHz digital input' }),
  p(V.decay, 'decay', 'Decay', 'Reverb', { dynamic: (d) => { const t = val(d, V.reverb); return t ? knob((v) => decaySeconds(t, v), (v) => `${v < 10 ? v.toFixed(2) : v.toFixed(1)} s`, (x) => number(x) / (/ms/i.test(x) ? 1000 : 1)) : HIDE; }, help: 'Each reverb has its own range' }),
  p(V.color, 'color', 'Color', 'Reverb', { dynamic: (d) => (val(d, V.reverb) ? {} : HIDE), format: (v) => (v === 64 ? 'Normal' : `${v > 64 ? '+' : ''}${v - 64}`), parse: (t) => (/^n/i.test(t) ? 64 : 64 + number(t)), help: 'The tone of the reverb. Normal is the middle of the knob' }),
  p(V.gain, 'storedGain', 'Stored input gain', 'In the store only', { ...knob(X.gainDb, (v) => `${v > 0 ? '+' : ''}${v} dB`), help: 'The unit keeps it with the preset but does not use it. Set the gain on the Unit page' }),
];
const byKey = new Map(params.map((x) => [x.key, x]));

// ------------------------------------------------------------------ reading
async function asked(api, msg, ok) { for (let k = 0; k < 2; k++) { try { const r = await api.g.client.request(msg, { match: (_m, raw) => !!ok(raw), timeout: 1500 }); return ok(r.raw ?? r); } catch (err) { if (err?.cancelled) throw err; } } throw new Error(NO_ANSWER); }
/** Preset n: 1-99, 0 the sound in use. null: this place is empty. */
async function readPreset(api, n) { same(api.ctx); const m = await asked(api, X.request(idOf(api.ctx), n), (raw) => { if (n && X.isRefusal(raw)) return { empty: true }; const r = parse(raw); return r?.what === 'preset' && r.n === n ? r : null; }); return m.empty ? null : m.data; }
async function readSettings(api) { same(api.ctx); unit.g = api.g; const m = await asked(api, X.requestValues(idOf(api.ctx)), (raw) => { const r = parse(raw); return r?.what === 'settings' ? r : null; }); return (unit.settings = m.data); }
const keyed = (msgs, key) => Object.assign(msgs, { sendKey: `gsharp:${key}` }), whole = (ctx, d) => [X.presetMessage(idOf(ctx), 0, tidyPreset(d))];
async function open(api, n) { const d = await readPreset(api, n); if (!d) throw new Error(`${placeText(n)} is empty.`); for (const m of whole(api.ctx, d)) await api.g.client.send(m); return tidyPreset(d); }
/** The sound in use. The settings come first: the channel of the unit is known then. */
async function fetchEdit(api) { await readSettings(api); const d = await readPreset(api, 0); if (!d) throw new Error(NO_ANSWER); return tidyPreset(d); }

// ------------------------------------------------------------------ storing, the backup, Put back
/** The settings that a file may write. The channel, the Kill dry switch and Editor Mode belong to the unit; the rest is the sound in use. */
const KEPT = [V.gain, V.bypass, V.routing, V.pedal], keptOf = (d) => KEPT.map((i) => [i, setting(d, i)]), settingMessages = (id, d) => [X.valueMessage(id, keptOf(d))];
/** What messages write: [{n, data}]; n null: settings. */
const writes = (msgs) => [...new Map(msgs.map(parse).filter((m) => (m?.what === 'preset' && m.n) || m?.what === 'settings' || (m?.what === 'values' && m.values.some(([i]) => KEPT.includes(i)))).map((m) => (m.what === 'preset' ? [m.n, { n: m.n, data: m.data }] : [null, { n: null, want: m.values.filter(([i]) => KEPT.includes(i)) }]))).values()];
const textFor = (w) => { const q = w.filter((x) => x.n !== null); return [q.length === 1 ? placeText(q[0].n).toLowerCase() : q.length ? `${q.length} presets` : '', q.length < w.length ? 'the settings' : ''].filter(Boolean).join(' and '); };
/** Before a write: read what it replaces, into the Branch Library and for "Put back". */
async function beforeWrite(api, msgs) {
  const w = writes(msgs), id = idOf(api.ctx), undo = []; let empty = 0, old = null; if (!w.length) return true; for (const { n } of w) { if (n === null) { old = await readSettings(api); continue; } const d = await readPreset(api, n); if (d) undo.push(X.presetMessage(id, n, d)); else empty++; }
  const kept = [...undo, ...(old ? [X.settingsMessage(id, old)] : [])]; if (!kept.length) return true;
  if (api.g.host?.library?.put) { await api.g.host.library.put({ device: api.g.entry.id, name: `Before a store: ${textFor(w)}`, bytes: flat(kept), kind: 'sysex', notes: `${UNIT}, ${new Date().toLocaleString()}: what a store replaced. Send it to put it back.` }); api.g.emit?.('library'); }
  unit.undo.push({ msgs: [...undo, ...(old ? settingMessages(id, old) : [])], empty }); if (unit.undo.length > 20) unit.undo.shift(); return true;
}
/** Read back what was stored; what is different is stored once more. */
async function afterSend(api, msgs) {
  const lost = [], unread = [], id = idOf(api.ctx); for (const q of writes(msgs)) {
    const label = q.n === null ? 'Settings' : placeText(q.n), good = async () => { if (q.n === null) { const s = await readSettings(api); return q.want.every(([i, v]) => setting(s, i) === v); } return equal(await readPreset(api, q.n), q.data); };
    try { if (await good()) continue; await api.g.client.send(q.n === null ? X.valueMessage(id, q.want) : X.presetMessage(id, q.n, q.data)); if (!(await good())) lost.push(label); } catch (err) { if (err?.cancelled) throw err; unread.push(label); break; }
  } return { lost, unread };
}
const putBack = {
  label: 'Put back', title: 'Undo the last store: write what it replaced', available: () => unit.undo.length > 0,
  run: async (api) => {
    const last = unit.undo.at(-1); if (!last || !(await api.confirm('Put back', `Write back what the last store replaced: ${textFor(writes(last.msgs))}?`, 'Put back'))) return false;
    for (const m of last.msgs) await api.g.client.send(m); unit.undo.splice(unit.undo.indexOf(last), 1); const r = await afterSend(api, last.msgs), bad = [...r.lost, ...r.unread];
    if (bad.length) api.toast(`Not put back: ${bad.join(', ')}.`, 'warn', 10000); else api.toast(`The last store is undone.${last.empty ? ' Places that were empty stay full.' : ''}`, 'good'); api.g.emit?.('refresh'); return true;
  },
};
const nameIn = (ctx, i) => String(ctx?.names?.preset?.get?.(`0:${i}`) || '').trim(), store = (i, ctx, d) => [X.presetMessage(idOf(ctx), i + 1, tidyPreset(d))], shown = (d) => nameOf(d) || '(no name)';

// ------------------------------------------------------------------ translator
const FAMILY = 'tcelectronic-gsharp', num = (v) => typeof v === 'number' && Number.isFinite(v), part = (v) => Math.max(0, Math.min(1, v));
export function toCommon(d) {
  const e = {}, t = val(d, V.effect), r = val(d, V.reverb), level = val(d, V.effectsMix) / 127, a = t ? amount(t, val(d, V.feedback)) / 100 : 0;
  if (isDelay(t)) { const ms = delayMs(t, val(d, V.timing), val(d, V.tap)); e.delay = { type: EFFECTS[t], ms, time: ms / 1000, feedback: t === X.SLAPBACK ? 0 : a, level }; } else if (t) e.modulation = { type: EFFECTS[t], hz: speedHz(t, val(d, V.timing)), rate: val(d, V.timing) / 127, depth: a, level };
  if (r) { const seconds = decaySeconds(r, val(d, V.decay)), pre = preDelayMs(r, val(d, V.preDelay)); e.reverb = { type: REVERBS[r], seconds, time: part(seconds / 10), preDelayMs: pre, preDelay: part(pre / 500), level: val(d, V.reverbMix) / 127 }; }
  const data = Array.from(d); return { model: COMMON_MODEL, kind: 'effect', name: nameOf(d), effects: e, extra: { family: FAMILY, model: UNIT, type: summary(d), data, match: hashBytes(data) } };
}
const summary = (d) => [EFFECTS[val(d, V.effect)], REVERBS[val(d, V.reverb)]].filter((t) => t !== 'Off').join(', ') || 'No effect on';
const LIKE = [[/slap/i, 7], [/ping|pan|cross|stereo/i, 6], [/tape|echo|analog/i, 3], [/dynam|duck/i, 1], [/lo-?fi/i, 4], [/soft|dark/i, 2]], MOVES = [[/hard.*trem|square/i, 11], [/trem|pan/i, 10], [/vint.*phas|vibe/i, 8], [/phas/i, 9], [/flang/i, 13], [/vibr/i, 12], [/lush|dimension|ensemble/i, 14], [/chorus|detune/i, 15]];
const SPACES = [[/ambien|early/i, 9], [/spring/i, 3], [/church|cathedral/i, 14], [/stud|chamber/i, 2], [/club/i, 11], [/tile/i, 13], [/plate/i, 6], [/room/i, 12]], pick = (names, list, t) => { const i = names.findIndex((n, k) => k && n.toLowerCase() === t.toLowerCase()); return i > 0 ? [i, true] : [list.find(([re]) => re.test(t))?.[1], false]; };
export function fromCommon(c) {
  const r = emptyReport(), x = c?.extra; if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === SIZE) { r.mapped.push('Preset (exact)'); const d = Uint8Array.from(x.data); if (c.name && c.name !== nameOf(d)) setName(d, c.name); return { data: d, report: tidy(r) }; }
  const d = initPresetOff(c?.name || 'Init'), fx = c?.effects ?? {}, live = (e) => (e && (e.level ?? 1) > 0 ? e : null), done = new Set(), level = (i, e) => { if (num(e.level)) setVal(d, i, 127 * part(e.level)); }, delay = live(fx.delay), rev = live(fx.reverb);
  if (delay) {
    const name = String(delay.type ?? ''), ms = delay.ms ?? (num(delay.time) ? 1000 * delay.time : NaN), [like, exact] = pick(EFFECTS, LIKE, name), t = isDelay(like) ? like : ms < 100 ? X.SLAPBACK : 5; done.add('delay'); setVal(d, V.effect, t); r.mapped.push(`Delay as ${EFFECTS[t]}`); if (!exact) r.approximated.push('Delay type');
    if (t === X.SLAPBACK) setVal(d, V.timing, nearest((v) => delayMs(t, v, 0), num(ms) ? ms : 100)); else if (num(ms)) setVal(d, V.tap, clampTo(ms, 100, 2460)); if (num(ms) && Math.abs(delayMs(t, val(d, V.timing), val(d, V.tap)) - ms) > 3) r.approximated.push(`Delay ${Math.round(ms)} ms -> ${delayMs(t, val(d, V.timing), val(d, V.tap))} ms`);
    if (num(delay.feedback)) setVal(d, V.feedback, nearest((v) => amount(t, v), 100 * part(delay.feedback))); level(V.effectsMix, delay);
  }
  for (const key of ['modulation', 'modulation2', 'chorus', 'phaser', 'flanger', 'tremolo']) {
    const m = live(fx[key]); if (!m || (key === 'chorus' && fx.modulation)) continue; const name = String(m.type || key); if (val(d, V.effect)) { done.add(key); r.dropped.push(`${name}: the unit has one effect at a time`); continue; }
    const [like, exact] = pick(EFFECTS, MOVES, name), t = like && !isDelay(like) ? like : 15; done.add(key); setVal(d, V.effect, t); r.mapped.push(`${name} as ${EFFECTS[t]}`); if (!exact) r.approximated.push('Modulation type'); if (m.hz > 0) setVal(d, V.timing, nearest((v) => Math.log(speedHz(t, v)), Math.log(m.hz))); else if (num(m.rate)) { setVal(d, V.timing, 127 * part(m.rate)); r.approximated.push('Modulation speed'); } if (num(m.depth)) setVal(d, V.feedback, nearest((v) => amount(t, v), 100 * part(m.depth))); level(V.effectsMix, m);
  }
  if (rev) {
    const name = String(rev.type ?? ''), s = rev.seconds ?? (num(rev.time) ? 10 * part(rev.time) : NaN), [like, exact] = pick(REVERBS, SPACES, name), t = like ?? (s > 8 ? 1 : 15); done.add('reverb'); setVal(d, V.reverb, t); r.mapped.push(`Reverb as ${REVERBS[t]}`); if (!exact) r.approximated.push('Reverb type');
    if (num(s)) { setVal(d, V.decay, nearest((v) => decaySeconds(t, v), s)); const got = decaySeconds(t, val(d, V.decay)); if (Math.abs(got - s) > 0.1 * s) r.approximated.push(`Decay ${s.toFixed(1)} s -> ${got.toFixed(1)} s`); } if (num(rev.preDelayMs)) setVal(d, V.preDelay, nearest((v) => preDelayMs(t, v), rev.preDelayMs)); level(V.reverbMix, rev);
  }
  for (const k of Object.keys(fx)) if (!done.has(k) && fx[k]) r.dropped.push(`Effect ${k}`); if (!done.size) r.dropped.push('Nothing the unit has: the effects are off'); return { data: d, report: tidy(r) };
}
function initPresetOff(name) { const d = X.initPreset(name); setVal(d, V.effect, 0); setVal(d, V.reverb, 0); return d; }

// ------------------------------------------------------------------ the pages
/** The messages of one change. With a tremolo the unit works out a new speed when the tap time comes: the speed goes after it. */
const change = (q, d, ctx) => (q.i === V.gain ? [] : keyed([X.valueMessage(idOf(ctx), [[q.i, val(d, q.i)], ...(q.i === V.tap && isTremolo(val(d, V.effect)) ? [[V.timing, val(d, V.timing)]] : [])])], q.key));
/** What the unit reports from its panel in Editor Mode. */
function follow(raw, d) {
  const m = parse(raw); if (m?.what === 'preset' && !m.n) return tidyPreset(m.data); if (m?.what !== 'values') return null; const out = Uint8Array.from(d); for (const [i, v] of m.values) if ((i > V.gain && i <= V.color) || i === V.tap) setVal(out, i, v); return equal(out, d) ? null : out;
}
const presetObject = {
  key: 'preset', page: 'Preset', icon: '◆', label: 'Preset', size: SIZE, init: () => X.initPreset(), params, cols: 4, category: () => 'none', patchKinds: ['effect'], toCommon, fromCommon, layout: [{ group: 'Effects', wide: true }, { group: 'Reverb', wide: true }, { group: 'In the store only' }],
  sendParam: (q, _v, d, ctx) => change(q, d, ctx), receive: follow, name: nameOf, setName, nameField: { length: NAME, get: (d) => nameOf(d), set: setName, help: 'Up to 20 characters. The unit keeps the name but does not show it. Store sends it' },
  note: 'Changes play at once and are not stored. Store keeps them. To follow the knobs of the unit, switch on "Follow the knobs" on the Unit page.', target: { label: 'Preset', title: 'The preset for Send as a file', options: (ctx) => range(USERS).map((i) => { const t = nameIn(ctx, i); return [i, `${i + 1}${t && t !== EMPTY ? ` ${t}` : ''}`]; }), value: () => unit.target, set: (v) => { unit.target = Number(v); } },
  fetch: fetchEdit, toSyx: (d, ctx) => X.presetMessage(idOf(ctx), 1 + unit.target, tidyPreset(d)), fromSyx: (msgs) => { const m = msgs.map(parse).find((q) => q?.what === 'preset'); return m ? tidyPreset(m.data) : null; },
  sendAll: { label: 'Send', title: 'Send the whole preset: heard, not stored', memory: false, build: (d, ctx) => whole(ctx, d) }, actions: [putBack],
  slots: {
    label: 'Presets', banks: [[0, 'Presets 1-99']], count: () => USERS, slotLabel: (_b, i) => String(i + 1), name: shown, writable: () => true, scanNote: () => 'It takes about 10 seconds. The sound does not change.', note: () => 'Edit opens a preset here and plays it. A place that you fill cannot be emptied over MIDI.',
    fetch: (api, _b, i) => { unit.target = i; return open(api, i + 1); }, play: async (api, _b, i) => { await open(api, i + 1); }, fetchName: async (api, _b, i) => { const d = await readPreset(api, i + 1); return d ? shown(d) : EMPTY; },
    scanBank: async (api, _b, onName, stop) => { for (const i of range(USERS)) { if (stop?.()) return; const d = await readPreset(api, i + 1); onName(i, d ? shown(d) : EMPTY); } },
    store: (_b, i, ctx, d) => store(i, ctx, d), stored: async (api, _b, i, d) => { const r = await afterSend(api, store(i, api.ctx, d)); if (r.unread.length) throw new Error('No answer.'); return !r.lost.length; },
    storeQuestion: (_b, i, ctx, d) => { const was = nameIn(ctx, i); return `Store "${shown(d)}" as preset ${i + 1}?${was === EMPTY ? ' The place is empty. It cannot be emptied again over MIDI.' : ` It replaces ${was ? `"${was}"` : 'what is there'}.`}`; },
  },
};
const s = (i, key, label, group, options, help) => ({ key, label, group, i, options, get: (d) => { const v = setting(d, i); return options.some(([o]) => o === v) ? v : options[v ? 1 : 0][0]; }, set: (d, v) => setSetting(d, i, v), ...(help ? { help } : {}) }), ONOFF = [[0, 'Off'], [127, 'On']];
export const settingParams = [
  { key: 'gain', label: 'Input gain', group: 'Sound', i: V.gain, ...knob(X.gainDb, (v) => `${v > 0 ? '+' : ''}${v} dB`), get: (d) => Math.min(127, setting(d, V.gain)), set: (d, v) => setSetting(d, V.gain, clampTo(v, 0, 127)), help: 'For the guitar input. The digital input goes from -18 to +6 dB with the same knob' },
  s(V.routing, 'routing', 'Routing', 'Sound', [[0, 'Parallel'], [127, 'Serial']], 'Parallel: the effects and the reverb side by side. Serial: the effects go into the reverb'),
  s(V.killDry, 'killDry', 'Kill dry', 'Sound', ONOFF, 'Takes the dry signal away, for an effects loop. The switch on the back sets it too'),
  s(V.bypass, 'bypass', 'Bypass', 'Switches', ONOFF, 'With Kill dry on, it mutes the unit'), s(V.effectsOn, 'effectsOn', 'Effects', 'Switches', ONOFF), s(V.reverbOn, 'reverbOn', 'Reverb', 'Switches', ONOFF),
  s(V.editor, 'editor', 'Follow the knobs', 'Unit', ONOFF, 'The unit reports each knob to the editor. While it is on, the preset keys and program changes do not work'),
  s(V.pedal, 'pedal', 'Pedals', 'Unit', [[0, 'Preset up, preset down, bypass'], [127, 'Effects, reverb, tap']]), s(V.channel, 'channel', 'MIDI channel', 'Unit', [...range(16).map((i) => [i + 1, String(i + 1)]), [17, 'Omni']], 'The editor changes the device ID with it'),
];
/** The keys of the unit send controllers, also without Editor Mode. */
const KEYS = { 81: V.bypass, 82: V.effectsOn, 83: V.reverbOn };
const settingsObject = {
  key: 'settings', page: 'Unit', icon: '⚙', label: 'Unit', size: X.SETTINGS_SIZE, mainlib: false, generator: false, init: () => X.initSettings(), params: settingParams, cols: 4, layout: [{ group: 'Sound', wide: true }, { group: 'Switches', wide: true }, { group: 'Unit', wide: true }], fetch: readSettings,
  sendParam: (q, _v, d, ctx) => { const v = setting(d, q.i); if (q.i === V.channel && unit.g) { const g = unit.g; setTimeout(() => { g.deviceId = v === 17 ? 127 : v - 1; }, 0); } return keyed([X.valueMessage(idOf(ctx), [[q.i, v]])], `set:${q.key}`); },
  receive: (raw, d) => { const m = parse(raw), key = (raw[0] & 0xf0) === 0xb0 ? KEYS[raw[1]] : undefined; if (m?.what === 'settings') return m.data; if (m?.what !== 'values' && key === undefined) return null; const out = Uint8Array.from(d); for (const [i, v] of m ? m.values : [[key, raw[2] >= 64 ? 127 : 0]]) setSetting(out, i, v); return equal(out, d) ? null : out; },
  note: 'Changes work at once, and the unit remembers them.', sendAll: { label: 'Send', title: 'Send the input gain, the routing, the bypass and the pedals', memory: true, question: () => 'Replace the input gain, the routing, the bypass and the pedals of the unit?', build: (d, ctx) => settingMessages(idOf(ctx), d) }, actions: [putBack],
  toSyx: (d, ctx) => X.settingsMessage(idOf(ctx), d), fromSyx: (msgs) => msgs.map(parse).find((m) => m?.what === 'settings')?.data ?? null,
};

// ------------------------------------------------------------------ files and the definition
function describe(raw) { const m = parse(raw); if (!m) return null; return { ask: `${UNIT} request: ${placeText(m.n ?? 0).toLowerCase()}`, askValues: `${UNIT} request: values`, preset: `${UNIT} ${placeText(m.n ?? 0).toLowerCase()} "${m.what === 'preset' ? nameOf(m.data) : ''}"`, settings: `${UNIT} settings`, values: `${UNIT} change of ${m.values?.length > 1 ? `${m.values.length} values` : 'a value'}`, factory: `${UNIT} factory test or reset`, broken: `${UNIT}: damaged message` }[m.what] || `${UNIT} message ${m.op?.toString(16)}h`; }
const libraryItems = (msgs) => msgs.map((raw, i) => { const m = parse(raw), bytes = [Uint8Array.from(raw)]; if (m?.what === 'preset') return { key: `p${m.n}-${i}`, label: placeText(m.n), name: shown(m.data), object: 'preset', data: tidyPreset(m.data), msgs: bytes }; if (m?.what === 'settings') return { key: `s${i}`, label: 'Settings', name: '', object: 'settings', data: m.data, msgs: bytes }; return { key: `x${i}`, label: describe(raw) || 'Other message', name: '', object: null, msgs: bytes }; });
const sendQuestion = (msgs) => { const w = writes(msgs); return w.length ? { title: 'Store', ok: 'Send', text: `This replaces ${textFor(w)}.`, more: `The editor reads what is replaced first and keeps it in the Branch Library.${w.some((x) => x.n === null) ? ' Of the settings it sends the input gain, the routing, the bypass and the pedals. The MIDI channel stays.' : ''}` } : null; };
const dumpSpec = (g) => ({
  text: 'All presets and the settings. It takes about 10 seconds. The sound does not change.', name: 'Everything', what: 'all presets and the settings', notes: `${UNIT}: all presets and the settings. Send it to put them back.`,
  plan: () => [...range(USERS).map((k) => ({ label: placeText(k + 1), read: async () => { const d = await readPreset({ g, ctx: g.ctx }, k + 1); g.setSlotName?.('preset', 0, k, d ? shown(d) : EMPTY); return d && X.presetMessage(idOf(g.ctx), k + 1, d); } })), { label: 'Settings', read: async () => X.settingsMessage(idOf(g.ctx), await readSettings({ g, ctx: g.ctx })) }],
});
const completeDump = (g) => partsDump(g, dumpSpec(g)), missingParts = (g, entry) => partsDump(g, dumpSpec(g), entry);
/** Messages that never leave from a file. F0 00 20 1F <ID> 57 7E 00 F7 erases all presets. */
const refused = (raw) => { const m = parse(raw); if (!m || ['ask', 'askValues', 'preset', 'values', 'settings'].includes(m.what)) return null; return { broken: 'message(s) that are damaged', factory: 'message(s) of the factory: a test, or the reset that erases all presets' }[m.what] ?? 'message(s) of an unknown kind'; };
/** The ID of the unit goes into messages of files, values get their limits, and of the settings only those that a file may write. */
function rewriteOnSend(raw, ctx) { const m = parse(raw), id = idOf(ctx); if (m?.what === 'preset') { const c = X.presetMessage(id, m.n, tidyPreset(m.data)); return equal(c, raw) ? null : [c]; } return m?.what === 'settings' ? settingMessages(id, m.data) : m?.what === 'values' && m.id !== id ? [X.valueMessage(id, m.values)] : null; }
const gapAfter = (b) => { const m = b[0] === 0xf0 ? parse(b) : null; return m?.what === 'preset' ? (m.n ? 250 : 60) : m?.values?.some(([i]) => i === V.effect || i === V.reverb) ? 60 : 0; };

export const M = { UNIT, EMPTY, unit, KEPT, dumpSpec, readPreset, readSettings, writes, beforeWrite, afterSend, putBack, whole, change, follow, rewriteOnSend, refused, describe, libraryItems, sendQuestion, gapAfter, presetObject, settingsObject, byKey, settingMessages };
export const def = {
  unitSetup: [
    { name: 'MIDI cables', value: 'Both, IN and OUT', where: 'On the back', need: 'reading.', required: true },
    { name: 'MIDI channel', value: 'The device ID of this page plus 1', where: 'Hold PRESET ON/OFF, choose with UP and DOWN, press LOAD', need: 'everything.', required: true, more: 'Channel 1 is device ID 0. For Omni the device ID is 127. With the channel Off the unit does not answer.' },
  ],
  coverage: 'Edits every value of a preset live, with the milliseconds, seconds and Hz that the unit uses, and the settings. Reads and stores the 99 presets, loads files and can follow the knobs. OS 1.3. Checked with the unit\'s own OS in an emulator, not on hardware.',
  sysex: { manufacturer: [0x00, 0x20, 0x1f], model: X.MODEL, deviceIdDefault: 0 }, keyboard: false, controllers: false, panic: false, minGap: 2, gapAfter, describe, recognise: X.isOurs, isOwn: X.isOurs, isRequest: (raw) => ['ask', 'askValues'].includes(parse(raw)?.what),
  missingParts, completeDump, completeDumpTitle: 'Read all presets and the settings and save them in the Branch Library', skipOnSend: refused, rewriteOnSend, simulate: X.simulate, libraryItems, sendQuestion, beforeWrite, afterSend, objects: [presetObject, settingsObject],
  midiNotes: [
    'SysEx F0 00 20 1F <MIDI channel minus 1, 7F for Omni> 57 <type> <data> F7. Numbers have 14 bits, the low seven first.',
    'Request 45 <number>: 0 = the sound in use, 1-99 = a preset. The answer is type 20. For an empty place it is F0 7E <ID> 7E 00 F7.',
    'Type 20: number, 20 characters, tap time in ms, ten values, sum. Number 0 is heard at once, 1-99 store at once. No answer when it worked.',
    'Type 22 <count>, then <item> <value> for each: changes values at once. Type 47 13 reads all 19 values. The unit does not check the limits, the editor does.',
    'Never send type 7E. With one data byte 0 it erases all presets.',
    'Program changes 1-99 load presets. Controllers: 12 input gain, 13 effects mix, 14 reverb mix, 50 effect, 16 timing, 17 feedback, 51 reverb, 18 pre delay, 19 decay, 20 color, 80 tap, 81 bypass, 82 effects, 83 reverb on or off. The unit ignores notes.',
  ],
};
export default def;
