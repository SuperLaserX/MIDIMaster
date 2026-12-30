// The own programs of the Kawai CA97 and CA67 in our emulator (tools/kawai/ca97_machine.py), for tests/kawai-ca97-*-emu.test.js.
// Skipped without the programs (re/, not in git) or without Python with unicorn.
import { existsSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import * as F from '../../js/devices/defs/kawai-ca97-data.js';
import * as P from '../../js/devices/defs/kawai-ca97-params.js';

const root = process.env.CA97_ROOT ?? fileURLToPath(new URL('../../', import.meta.url)), tool = fileURLToPath(new URL('../../tools/kawai/ca97_machine.py', import.meta.url));
const here = (m) => existsSync(`${root}/re/kawai/mpx/pkg/${m.toLowerCase()}_v110/${m}_060.SYS`);
export const skip = !existsSync(tool) || !here('CA97') || !here('CA67') ? 'programs of the units not here' : spawnSync('python', ['-c', 'import unicorn']).status !== 0 ? 'Python with unicorn not here' : false;
const { S, R } = F;

/** The unit ('CA97' or 'CA67'), switched on, with its display in English. */
export async function unit(name) {
  const p = spawn('python', [tool, name], { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true }), lines = createInterface({ input: p.stdout })[Symbol.asyncIterator]();
  const next = async () => { const l = await lines.next(); if (l.done) throw new Error('the emulator ended'); const r = JSON.parse(l.value); if (r.error) throw new Error(r.error); return r; };
  const ask = async (op, more = {}) => { p.stdin.write(`${JSON.stringify({ op, ...more })}\n`); return next(); }; await next();
  return {
    ask, close: () => p.stdin.end(), push: async (n) => (await ask('push', { n })).text, hold: async (n) => (await ask('hold', { n })).text,
    /** What it plays as a registration of the editor, without a name. */
    state: async () => { const d = F.setName(new Uint8Array(F.SIZE), ''); d.set((await ask('state')).d, S); return d; },
    /** Whole messages, back to back, then ms of time; the messages it answers with. */
    send: async (msgs, ms = 60, want = 0) => (await ask('send', { bytes: msgs.flatMap((m) => [...m]), ms, want })).out,
    /** With the pauses that the editor keeps. */
    paced: async (msgs, ms = 60) => { let run = [], out = []; for (const m of msgs) { run.push(m); const w = P.pause(m); if (w) { out.push(...(await ask('send', { bytes: run.flatMap((x) => [...x]), ms: w })).out); run = []; } } out.push(...(await ask('send', { bytes: run.flatMap((x) => [...x]), ms })).out); return out; },
  };
}
export const upTo = (n, from = 0) => Array.from({ length: n - from }, (_, i) => i + from);
export const dice = (s) => (n) => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return (s >>> 8) % n; };
/** The values of a setting, without the "?" of one that is not known. */
export const valuesOf = (p, d) => { const q = { ...p, ...p.dynamic?.(d) }; return q.options ? q.options.filter((o) => o[1] !== '?').map((o) => o[0]) : upTo(p.max + 1, p.min); };
export const own = (p, d) => (p.get ? p.get(d) : d[p.offset]), put = (p, d, v) => { if (p.set) p.set(d, v); else d[p.offset] = v; };
/** What the editor shows for a setting. */
export const shown = (p, d) => { const q = { ...p, ...p.dynamic?.(d) }, v = own(p, d); return q.options ? String(q.options.find((o) => o[0] === v)?.[1]) : q.format ? q.format(v) : String(v); };
export const hidden = (p, d) => !!p.dynamic?.(d).hidden;
export const differ = (a, b, list) => list.filter((p) => a[p.offset] !== b[p.offset]).map((p) => `${p.key} ${a[p.offset]} ${b[p.offset]}`);
/** A registration with a value from the dice for every setting. */
export function any(params, m, seed) {
  const r = dice(seed), d = F.init(m); for (const p of params) { const v = valuesOf(p, d), one = v[r(v.length)]; put(p, d, one); } F.setName(d, `No ${seed}`); return d;
}

// ------------------------------------------------------------------ the display
const plain = (t) => String(t).replace(/~/g, ' ').toLowerCase().replace(/\.0(?=\s*k)/, '').replace(/:/g, '-').replace(/[^a-z0-9+#-]/g, '').replace(/^\+/, '');
const SHORT = { ClassicCho: 'Classic Chorus', ClassicTrm: 'Classic Tremolo', VibratoTrm: 'Vibrato Tremolo', 'Trm+Amp': 'Tremolo + Amp', ClassicPan: 'Classic Auto Pan', 'Pan+Amp': 'Auto Pan + Amp', 'Pha+Pan': 'Phaser + Auto Pan', ClassicPha: 'Classic Phaser', 'Pha+Amp': 'Phaser + Amp', 'Pha+Cho': 'Phaser + Chorus', 'Lo Damping': 'Low damping', 'HighLo Damping': 'High & low damping' };
export const same = (a, b) => { const x = String(a).replace(/~/g, ' ').trim(), y = plain(b); return plain(SHORT[x] ?? x) === y; };
const VT = ['touch', 'voicing', 'damperReso', 'damperNoise', 'stringReso', 'undamped', 'cabinet', 'keyOff', 'fallBack', 'hammerDelay', 'topboard', 'decay', 'minTouch', 'stretch', 'temperament', 'temperKey', 'keyVolume', 'halfPedal', 'softPedal'];
const LISTS = [[0, ['transpose', null, 'tone', null, null, null, 'tuning', 'damperHold']], [1, VT], [3, ['channel', null, 'local', 'sendProgram', 'multi']]], EQ = ['eq19', 'eq24', 'eq20', 'eq25', 'eq21', 'eq22'];
const PAGE = { 1: ['layerBalance', 'layerOctave', 'dynamics'], 2: ['lowerBalance', 'lowerOctave', 'lowerPedal', 'splitPoint'], 3: ['fourBalance', 'rightOctave', 'leftOctave', 'fourSplit'] };
/** Loads a registration as a file into place A-1 and opens it there. */
export async function openFile(u, d, m) { await u.ask('load', { kind: 6, bytes: [...F.writeFile(6, [d], m)], n: 0 }); for (const n of [2, 19]) await u.push(n); return u.push(19); }
/** What the unit shows for every setting, page by page: { key: text }. Its menus open only while one sound plays. */
export async function display(u, d, m) {
  const got = {}, names = (await u.ask('run', { ms: 20 })).text.map((l) => l.replace(/~/g, ' ').trim()).filter(Boolean), rest = (line) => line.replace(/~/g, ' ').trim().replace(/^(Balance|Octave|Dynamics|Pedal|SplitPoint|Type|Dry\/Wet|Time|Speed|Mono\/Stereo|Accel\.Speed|RotarySpeed|Depth)\s*/, ''), row = (t) => (t[0] === '~' ? t[3] : t[2]).replace(/\(TRS\/RCV\)|Press|REC\b/g, '');
  await u.ask('keep'); [['main'], ['main', 'layer'], ['main', 'lower'], ['right', 'left']][d[S]].forEach((k, i) => { got[k] = names[i] ?? ''; });
  if (d[S]) { const t = await u.push(19); PAGE[d[S]].forEach((k, i) => { got[k] = rest(t[i] ?? ''); }); await u.ask('back'); }
  let t = await u.hold(18); ['reverbType', 'reverbDepth', 'reverbTime'].forEach((k, i) => { got[k] = rest(t[i] ?? ''); }); await u.ask('back'); t = await u.hold(16); ['fxType', 'fx0', 'fx1'].forEach((k, i) => { got[k] = rest(t[i] ?? ''); });
  for (const [menu, all] of d[S] ? [] : LISTS) {
    const keys = all.filter((_k, i) => menu || i !== 5 || m.id !== 'kawai-ca67'); // no Wall EQ on the CA67
   
    await u.ask('back'); await u.push(19); for (let i = 0; i < menu; i++) await u.push(17); t = await u.push(19);
    for (const [i, k] of keys.entries()) { if (i) t = await u.push(17); if (k) got[k] = row(t); if (k === 'tone' && d[S + 0x12] === 6) { let q = await u.push(19); for (const [n, e] of EQ.entries()) { if (n) q = await u.push(17); got[e] = row(q); } await u.push(23); } }
  }
  await u.ask('back'); return got;
}
/** The places of a registration (without its name) in which a and b differ. */
export const places = (a, b) => upTo(F.SIZE, S).filter((i) => a[i] !== b[i]).map((i) => `${i < R ? `S${(i - S).toString(16)}` : `R${(i - R).toString(16)}`} ${a[i]} ${b[i]}`);
export const MODELS = [['CA97', 'ca97'], ['CA67', 'ca67']];
/** The editor's side of the connection. */
export function editor(u) { const ctx = { channel: 0, data: {} }, client = { request: async (m, { collect, match }) => { const out = await u.send([m], 3000, 57), messages = out.filter((x) => collect({ raw: x }, x)); if (!out.some((x) => match({ raw: x }, x))) throw new Error('no answer'); return { messages }; } }; return { ctx, api: { ctx, g: { client }, toast() {}, data: undefined } }; }
/** Every sound: single, in dual mode (CA67: every sixth) and every sixth in the other modes: names, and the settings shown go with a new sound. */
export async function checkSounds(name, key) {
  const M = F.MODELS[key], n = M.sounds.length, list = P.params(M), by = (k) => list.find((p) => p.key === k), u = await unit(name);
  try {
    for (const mode of [0, 1, 2, 3]) {
      const d = any(list, M, 10 + mode); put(by('mode'), d, mode); put(by('minTouch'), d, 7 + mode); await u.paced(P.all(list, d), 100);
      const [a, b] = [['main'], ['main', 'layer'], ['main', 'lower'], ['right', 'left']][mode];
      for (const i of upTo(n).filter((v) => mode < (key === 'ca97' ? 2 : 1) || v % 6 === 5)) {
        put(by(a), d, i); if (b) put(by(b), d, n - 1 - i); const whole = i % 24 === 5, msgs = P.messagesFor(list, by(a), d); await u.paced(whole ? msgs : msgs.filter((b) => b[4] !== 8), 60); const got = await u.state();
        assert.deepEqual(differ(d, got, list.filter((p) => p.msg && !hidden(p, d) && (whole ? !p.block || P.uses(p, d) : p.item === undefined && !p.block))), [], `mode ${mode} sound ${i}`);
        const t = (await u.ask('run', { ms: 100 })).text.map((l) => l.replace(/~/g, ' ').trim()).filter(Boolean); assert.ok(same(t[0], M.sounds[i]), `${t[0]} ${M.sounds[i]}`); if (b) assert.ok(same(t[1], M.sounds[n - 1 - i]), `${t[1]} ${M.sounds[n - 1 - i]}`);
      }
    }
  } finally { u.close(); }
}
