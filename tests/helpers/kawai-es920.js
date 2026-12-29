// The Kawai ES920's own program in our emulator (tools/kawai/es920_machine.py), for tests/kawai-es920-*-emu.test.js.
// Skipped without the program of the unit (re/, not in git) or without Python with unicorn.
import { existsSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import * as P from '../../js/devices/defs/kawai-es920-params.js';
import * as F from '../../js/devices/defs/kawai-es920-data.js';

const root = process.env.ES920_ROOT ?? fileURLToPath(new URL('../../', import.meta.url)), tool = fileURLToPath(new URL('../../tools/kawai/es920_machine.py', import.meta.url));
export const skip = !existsSync(tool) || !existsSync(`${root}/re/kawai/mpx/pkg/es920_v125/ES920_060.SYS`) ? 'program of the unit not here' : spawnSync('python', ['-c', 'import unicorn']).status !== 0 ? 'Python with unicorn not here' : false;

/** The unit, switched on, with its display in English. */
export async function unit() {
  const p = spawn('python', [tool], { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true }), lines = createInterface({ input: p.stdout })[Symbol.asyncIterator](), next = async () => { const l = await lines.next(); if (l.done) throw new Error('The emulator ended.'); const r = JSON.parse(l.value); if (r.error) throw new Error(r.error); return r; };
  const ask = async (op, more = {}) => { p.stdin.write(`${JSON.stringify({ op, ...more })}\n`); return next(); }; await next();
  return {
    ask, close: () => p.stdin.end(), state: async () => (await ask('state')).d, all: async () => (await ask('state')).all, text: async (op, more) => (await ask(op, more)).text, push: async (n) => (await ask('push', { n })).text, hold: async (n) => (await ask('hold', { n })).text,
    /** Whole messages, back to back; the messages it answers with. */
    send: async (msgs, ms = 200, want = msgs.length) => (await ask('send', { bytes: msgs.flatMap((m) => [...m]), ms, want })).out,
  };
}
export const BUTTON = { sounds: 1, reverb: 3, effects: 26, amp: 18, metronome: 0, menu: 7, enter: 15, up: 15, down: 14, back: 6, split: 8, rhythm: 12, registration: 16, second: 2, exit: 22 };
/** All pages from the shown one on, as [title, value]. */
export async function pages(u, now, most = 40) { const seen = []; while (!seen.includes(now) && seen.length < most) { seen.push(now); const was = now; now = await u.push(BUTTON.menu); if (now === was) now = await u.text('run', { ms: 200 }); if (now === was) now = await u.push(BUTTON.menu); } return seen.map((t) => t.split('|')); }
export const dice = (s) => (n) => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return (s >>> 8) % n; };
export const valuesOf = (p, d) => { const q = { ...p, ...p.dynamic?.(d) }; return q.options ? q.options.map((o) => o[0]) : Array.from({ length: q.max - q.min + 1 }, (_, i) => q.min + i); };
export const own = (p, d) => (p.get ? p.get(d) : d[p.offset]), put = (p, d, v) => { if (p.set) p.set(d, v); else d[p.offset] = v; };
/** What the editor shows for a setting. */
export const shown = (p, d) => { const q = { ...p, ...p.dynamic?.(d) }, v = own(p, d); return q.options ? String(q.options.find((o) => o[0] === v)?.[1]) : q.format ? q.format(v) : String(v); };
export const by = (key) => [...P.PARAMS, ...P.SYSTEM].find((p) => p.key === key);
/** The offsets of the settings in which two registrations differ. */
export const differ = (a, b, list = P.PARAMS) => list.filter((p) => own(p, a) !== own(p, b)).map((p) => `${p.key} ${own(p, a)} ${own(p, b)}`);
const TITLES = {
  'Reverb Type': 'reverbType', 'Reverb Depth': 'reverbDepth', 'Reverb Time': 'reverbTime', 'Effect Type': 'fxType', 'AMP Sim Type': 'ampType', 'AMP Sim Drive': 'ampDrive', 'AMP Sim Level': 'ampLevel', 'AMP Sim EQ Low': 'ampLow', 'AMP Sim EQ High': 'ampHigh',
  '1-1 Tone Control': 'tone', '1-1 Brilliance': 'brilliance', '1-1 User Low': 'eq0', '1-1 UserMidLoFrq': 'eqFreq1', '1-1 UserMidLo dB': 'eq1', '1-1 UserMidHiFrq': 'eqFreq2', '1-1 UserMidHi dB': 'eq2', '1-1 User High': 'eq3', '1-2 Wall EQ': 'wallEQ', '1-3 Speaker Vol.': 'speaker', '1-4LowVolBalance': 'lowBalance',
  '1-7 Tuning': 'tuning', '1-8 Damper Hold': 'damperHold', '1-9 GFP-3 Mode': 'triplePedal', '1-14AutoPowerOff': 'autoOff', '2-1 Touch Curve': 'touch', '2-2 Voicing': 'voicing', '2-3 Damper Res.': 'damperReso', '2-4 Damper Noise': 'damperNoise', '2-5 String Res.': 'stringReso', '2-6 UndampedRes.': 'undamped', '2-7 Cabinet Res.': 'cabinet',
  '2-8 KeyOffEffect': 'keyOff', '2-9 KeyActionNs.': 'fallBack', '2-10 HammerNoise': 'hammerNoise', '2-11 HammerDelay': 'hammerDelay', '2-12 Topboard': 'topboard', '2-13 Decay Time': 'decay', '2-14 ReleaseTime': 'release', '2-15 Minim.Touch': 'minTouch', '2-16 Temperament': 'temperament', '2-16 Temper. Key': 'temperKey',
  '2-16 StretchTune': 'stretch', '2-16 S.Curve': 'curve', '2-17 UserKeyVol.': 'keyVolume', '2-18HalfPedalAdj': 'halfPedal', '2-19SoftPedalDep': 'softPedal', '3-1 Lower Octave': 'lowerOctave', '3-2 Lower Pedal': 'lowerPedal', '3-3 SplitBalance': 'lowerBalance', '3-4 Layer Octave': 'layerOctave', '3-5 LayerDynamic': 'layerDynamics', '3-6 Dual Balance': 'layerBalance',
  '4-1 Rhythm Vol.': 'rhythmVolume', '4-2 Auto Fill-In': 'fillIn', '4-3 O.F. Ad-lib': 'adLib', '4-4 ACC Mode': 'acc', '4-4 Preset Chord': 'presetChord', '4-4 Bass Inv.': 'bassInversion', '5-1 SHS Mode': 'shs', '5-2 Phones Type': 'phones', '5-3 PhonesVolume': 'phonesVolume',
  '6-1 MIDI Channel': 'channel', '6-3 LocalControl': 'local', '6-4 Trans. PGM#': 'sendProgram', '6-5 Multi Timbre': 'multi', '7-1 Audio': 'btAudio', '7-2 Audio Volume': 'btVolume', '7-3 MIDI': 'btMidi',
};
/** In four hands mode these pages set the settings of that mode. */
const FOUR = { lowerOctave: 'fourOctave', lowerBalance: 'fourBalance' };
const HOLDS = { reverb: 3, effects: 26, amp: 18 };
/** Menu number n, its first page. A press may fall between two looks of the busy unit at its buttons, so the display decides. */
export async function menu(u, n) { for (let i = 0, t = ''; i < 12 && !t.startsWith(`${n} `); i++) { await u.push(BUTTON.menu); t = await u.text('run', { ms: 60 }); } return u.push(BUTTON.enter); }
/** Walks through all pages of settings; [key, what the unit shows, what the editor shows] for each, and the titles not known. */
export async function display(u, d, s) {
  await u.push(BUTTON.exit); await u.ask('keep'); const seen = [], unknown = [];
  for (const start of [...Object.keys(HOLDS), 1, 2, 3, 4, 5, 6, 7]) {
    await u.ask('back'); let now; if (HOLDS[start]) now = await u.hold(HOLDS[start]); else now = await menu(u, start);
    const list = await pages(u, now, 45);
    list.forEach(([title, value], i) => { const t = title.trim(), key = start === 'effects' && i ? `fx${i - 1}` : (d[1] === 3 && FOUR[TITLES[t]]) || TITLES[t], p = key && by(key); if (p) seen.push([key, value.replace(/^= ?/, '').replace('~PressREC', '').replace('S.Case ~', 'S.Case II').replace(/k +Hz/, ' kHz').trim(), shown(p, p.section === 'system' ? s : d)]); else unknown.push(`${t} ${value.trim()}`); });
  }
  await u.ask('back'); return { seen, unknown };
}
/** A registration with value number n of every setting that a message can set (n from 0 up: all values in turn), and such settings of the instrument. */
export function numbered(n, init, initSystem) {
  const d = init, s = initSystem, pick = (p, k) => { const v = valuesOf(p, d); return v[(n * (v.length > 40 ? 7 : 1) + k) % v.length]; };
  P.PARAMS.forEach((p, k) => { if (p.msg) put(p, d, pick(p, k)); }); P.SYSTEM.forEach((p, k) => { s[p.offset] = pick(p, k); });
  put(by('mode'), d, n % 4); put(by('transposeOn'), d, n & 1); if (d[0xc0] === 2) { d[0xc0] = 1; d[0x44] = n % 6; } if (!d[0xc0]) d[0x44] = 0;
  for (const [m, key] of [[1, 'layerBalance'], [2, 'lowerBalance'], [3, 'fourBalance']]) if (d[1] !== m) put(by(key), d, 64); return { d, s };
}
/** What the pages of the editor need, with the emulated unit at the other end: every message it sends gets the editor's immediate answer. */
export function editor(u, def) {
  const ctx = { channel: 0, data: {} }, log = [];
  const talk = async (msgs, seen) => { let out = await u.send(msgs, 400, msgs.length); for (let n = 0; out.length && n < 400; n++) { const back = []; for (const m of out) { log.push(m); seen?.(m); const a = def.answer(Uint8Array.from(m), ctx); if (a) back.push(a); } if (!back.length) break; out = await u.send(back, 400, 1); } };
  const client = { send: (m) => talk([m]), request: async (m, { collect, match }) => { const messages = []; let end = null; await talk([m], (raw) => { if (match({ raw }, raw)) end = raw; else if (collect({ raw }, raw)) messages.push(raw); }); if (!end) throw new Error('No answer.'); return { messages, end }; } };
  return { ctx, log, talk, api: { ctx, g: { client }, toast() {}, data: undefined } };
}
/** Settings number n sent over MIDI, then every page of the unit against the editor. The unit switches Local control on when the connection ends. */
export async function checkPages(n) {
  const u = await unit(), { d, s } = numbered(n, F.init(), P.initSystem());
  try {
    await u.send([P.OPEN, ...P.all(d), ...P.all(s, P.SYSTEM)], 400, 999); assert.deepEqual(differ(d, await u.state()), []); await u.send([P.CLOSE], 20, 0); await u.ask('run', { ms: 2500 }); d[0x8a] = 1;
    const { seen } = await display(u, d, s); assert.deepEqual(seen.filter((x) => x[1] !== x[2]), []); assert.ok(seen.length > 55, String(seen.length));
  } finally { u.close(); }
}
