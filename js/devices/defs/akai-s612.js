// Akai S612 (1985): one 12-bit sample of 32,256 words, six voices, and the settings of its panel. Read from its own
// code (v1.0 and v1.1, 8 KB, Z80) and checked by running it (tools/akai/s612_machine.mjs, check_s612.mjs);
// docs/devices/akai-s612.md.
//
//   F0 47 0c 41 20 41 F7            ask for the settings;  ... 44 20 41 <32 values as low 7 bits, bit 7> F7: the settings
//   F0 47 0c 41 20 21 [bb] F7       ask for the sample: v1.0 takes a block number, v1.1 starts at the first without one
//   F0 47 0c 42 20 21 F7            the next block;  ... 45 20 21 F7: there is none (v1.0 answers 4E)
//   F0 47 0c 40 20 21 bb F7         block bb (0-125) follows;  ... 44 20 21 <256 words> F7: a block
//   the unit answers 4D (taken) or 4E (refused). c: its MIDI channel, any at "0".
//
// The settings take effect as they arrive. A knob counts again once it is moved; only TUNE is added to the Tune sent.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes, paramIO, clamp, tidy } from './translate-helpers.js';
import { ask, sleep, wireMs, wordAt, putWord, peakOf, waveCard } from './akai-sampler-common.js';
import { importSample, saveSample, wordsText } from './akai-wav.js';
import { toB64, fromB64 } from '../../core/sample/keep.js';

export const WORDS = 32256, BLOCKS = 126, SIZE = 32, SAMPLE_SIZE = 2 * WORDS;
const BASE = 0x8200, SHORTEST = 100, FAMILY = 'akai-s612'; // it refuses a loop under 100 words

// ------------------------------------------------------------------ messages
const msg = (ch, op, what, body = []) => Uint8Array.from([0xf0, 0x47, ch, op, 0x20, what, ...body, 0xf7]);
const PARAM = 0x41, WAVE = 0x21;
export const isUnit = (b) => b?.[0] === 0xf0 && b[1] === 0x47 && b[4] === 0x20 && (b[5] === WAVE || b[5] === PARAM) && b[2] < 16 && [0x40, 0x41, 0x42, 0x44, 0x45, 0x4d, 0x4e].includes(b[3]);
const isOp = (op, what) => (b) => isUnit(b) && op.includes(b[3]) && b[5] === what;
const isAck = isOp([0x4d, 0x4e], WAVE);
export const settingsMsg = (d, ch = 0) => msg(ch, 0x44, PARAM, [...d].flatMap((v) => [v & 127, v >> 7]));
export function settingsOf(b) {
  if (!isOp([0x44], PARAM)(b) || b.length !== 7 + 2 * SIZE) return null;
  const d = Uint8Array.from({ length: SIZE }, (_, i) => b[6 + 2 * i] | ((b[7 + 2 * i] & 1) << 7));
  return valid(d) ? d : null;
}
const isBlock = (b) => isOp([0x44], WAVE)(b) && b.length === 7 + 512;
export const blockMsgs = (d, i, ch = 0) => [msg(ch, 0x40, WAVE, [i]), msg(ch, 0x44, WAVE, d.subarray(i * 512, (i + 1) * 512))];
export const sampleMsgs = (d, ch = 0) => Array.from({ length: BLOCKS }, (_, i) => blockMsgs(d, i, ch)).flat();
/** The sample from a dump's blocks: each after its number, or in order as the unit sends them. */
export function sampleOf(msgs) {
  const d = new Uint8Array(SAMPLE_SIZE), got = new Set(); let next = 0;
  for (const b of msgs) {
    if (isOp([0x40], WAVE)(b)) next = b[6];
    else if (isBlock(b) && next < BLOCKS) { d.set(b.subarray(6, 518), next * 512); got.add(next); next++; }
  }
  return got.size === BLOCKS ? d : null;
}

// ------------------------------------------------------------------ the settings, 32 bytes in the unit's order
const AT = { loop: 0, loopLen: 2, scan: 4, dir1: 5, dir2: 6, start: 10, len: 12, mono: 14, speed: 16, depth: 17, delay: 18, filter: 20, decay: 21, tune: 22, trans: 23, end: 24, splice: 26 };
const w = (d, o) => d[o] | (d[o + 1] << 8), put = (d, o, v) => { d[o] = v & 255; d[o + 1] = (v >> 8) & 255; };
const signed = (v) => (v > 127 ? v - 256 : v);
/** The points as words from the start of the memory; end is the first word not played. Backwards: end is below start. */
export function points(d) {
  const start = w(d, AT.start) - BASE, end = w(d, AT.end) - BASE, loop = w(d, AT.loop) - BASE;
  return { start, end, loop, back: !!(d[AT.dir2] & 0x20) };
}
/** Every address, length and direction as the unit works them out from its levers. */
export function setPoints(d, { start, end, loop }, moved = 'start') {
  const lim = (v) => clamp(v, 0, WORDS - 1);
  start = lim(start); end = lim(end);
  if (Math.abs(end - start) < SHORTEST) { // the point just moved gives way
    const up = moved === 'end' ? end >= start : start > end, o = moved === 'end' ? start : end;
    let v = o + (up ? SHORTEST : -SHORTEST); if (v < 0 || v >= WORDS) v = o + (up ? -SHORTEST : SHORTEST);
    if (moved === 'end') end = v; else start = v;
  }
  const back = start > end;
  loop = back ? clamp(loop, end + SHORTEST, WORDS - 1) : clamp(loop, 0, end - SHORTEST);
  const loopLen = Math.abs(end - loop) - 1;
  put(d, AT.start, BASE + start); put(d, AT.end, BASE + end); put(d, AT.loop, BASE + loop);
  put(d, AT.len, Math.abs(end - start) - 1); put(d, AT.loopLen, loopLen); put(d, AT.splice, loopLen);
  d[AT.dir1] = back ? 0x28 : 0x08; d[AT.dir2] = back ? 0x38 : 0x18;
}
/** Settings the unit can hold; anything else is not sent. */
export function valid(d) {
  const p = points(d), n = signed(d[AT.trans]);
  return d.length === SIZE && d[AT.scan] >= 1 && d[AT.scan] <= 3 && p.start >= 0 && p.end >= 0 && p.loop >= 0 && p.start !== p.end && d[AT.speed] >= 4 && d[AT.speed] <= 19 && d[AT.filter] <= 63 && Math.abs(signed(d[AT.tune])) <= 16 && n >= -24 && n <= 36;
}
const point = (key, label, help) => ({ group: 'Scanning', key, label, offset: 0, size: 1, min: 0, max: WORDS - 1, control: 'number', input: 'number', generator: false, help, get: (d) => points(d)[key], set: (d, v) => setPoints(d, { ...points(d), [key]: v }, key) });
const raw = (group, key, label, at, max, help, get = (v) => v, set = get) => ({ group, key, label, offset: at, size: 1, min: 0, max, help, get: (d) => get(d[at]), set: (d, v) => { d[at] = set(v); } });
const semis = (v) => (v > 0 ? `+${v}` : String(v));
export const PARAMS = [
  { group: 'Scanning', key: 'scan', label: 'Mode', offset: AT.scan, size: 1, options: [[2, 'One shot'], [3, 'Looping'], [1, 'Alternating']] },
  point('start', 'Start', 'The word the sound starts at. Above End, it plays backwards'),
  point('end', 'End', 'Where the sound stops or loops'),
  point('loop', 'Splice point', 'Looping jumps back to it, Alternating turns round there. The loop runs from here to End, at least 100 words'),
  raw('LFO', 'speed', 'Speed', AT.speed, 15, 'Speed of the vibrato', (v) => clamp(v - 4, 0, 15), (v) => v + 4),
  raw('LFO', 'depth', 'Depth', AT.depth, 255, 'Depth of the vibrato. The modulation wheel changes it too'),
  { group: 'LFO', key: 'delay', label: 'Delay', offset: AT.delay, size: 1, min: 0, max: 255, help: 'How slowly the vibrato comes in after a key', get: (d) => clamp(255 - w(d, AT.delay) / 4, 0, 255), set: (d, v) => put(d, AT.delay, 4 * (255 - v)) },
  raw('Output', 'filter', 'Filter', AT.filter, 63, 'Low-pass filter: 63 is open (HIGH)', (v) => 63 - Math.min(v, 63)),
  raw('Output', 'decay', 'Decay', AT.decay, 255, 'How long a note sounds after the key is let go'),
  { group: 'Pitch', key: 'tune', label: 'Tune', offset: AT.tune, size: 1, min: -16, max: 16, format: (v) => `${semis(v * 12.5)} ct`, help: 'Steps of 12.5 cents. The TUNE knob of the S612 is added to it', get: (d) => signed(d[AT.tune]), set: (d, v) => { d[AT.tune] = v & 255; } },
  { group: 'Pitch', key: 'trans', label: 'Transpose', offset: AT.trans, size: 1, min: -24, max: 36, format: (v) => `${semis(v)} st`, help: 'In semitones, as set with KEY TRANS', get: (d) => signed(d[AT.trans]), set: (d, v) => { d[AT.trans] = v & 255; } },
  { group: 'MIDI', key: 'mono', label: 'Mode', offset: AT.mono, size: 1, options: [[0, 'Poly'], [255, 'Mono']], generator: false, help: 'Mono: a MIDI channel for each voice, from the unit\'s channel up', get: (d) => (d[AT.mono] ? 255 : 0) },
].map((p) => ({ ...p, sendKey: 'all' })); // every change is all the settings: one waiting to go out is replaced by the newer
export function initSettings() {
  const d = new Uint8Array(SIZE);
  d[AT.scan] = 2; d[AT.speed] = 12; put(d, AT.delay, 4 * 255);
  setPoints(d, { start: 0, end: 0xfd00 - BASE + 0x200, loop: 0 }, 'end');
  return d;
}

// ------------------------------------------------------------------ talking to it
const states = new WeakMap();
function stateOf(x) {
  const key = x?.loadedKeys ?? x?.loaded ?? x ?? states;
  if (!states.has(key)) states.set(key, { ch: null, old: null, off: 0, checked: false, checking: false, before: null, read: null, extra: null });
  return states.get(key);
}
const NO_ANSWER = 'The S612 does not answer. Connect its MIDI IN and MIDI OUT, and let it finish sampling or using the disk.';
/** Ask for the settings on the channel known, else on each of its nine in turn. */
async function askSettings(api) {
  const st = stateOf(api.g);
  for (const ch of new Set([...(st.ch === null ? [] : [st.ch]), ...Array(9).keys()])) {
    const r = await ask(api, msg(ch, 0x41, PARAM), isOp([0x44], PARAM), wireMs(71) + 250);
    if (!r) continue;
    st.ch = ch;
    const d = settingsOf(r);
    if (!d) throw new Error('The S612 sent settings that do not add up. Nothing was changed.');
    return d;
  }
  throw new Error(NO_ANSWER);
}
/** What goes out for the Tune wanted: less what the TUNE knob adds. */
function outgoing(d, st) {
  const o = Uint8Array.from(d);
  o[AT.tune] = clamp(signed(d[AT.tune]) - st.off, -16, 16) & 255;
  return settingsMsg(o, st.ch ?? 0);
}
/** After the first change: does the TUNE knob add something? Then send again without it. */
async function checkTune(g) {
  const st = stateOf(g);
  if (st.checked || st.checking || !g.client || !g.transport?.on) return;
  st.checking = true;
  try {
    await sleep(400);
    const d = g.objectData?.sound, r = d && (await ask({ g }, msg(st.ch ?? 0, 0x41, PARAM), isOp([0x44], PARAM), wireMs(71) + 250)), back = r && settingsOf(r);
    if (!back) return;
    st.off = clamp(signed(back[AT.tune]) - signed(Uint8Array.from(d)[AT.tune]), -8, 8);
    st.checked = true;
    if (st.off) await g.client.send(outgoing(d, st));
  } finally { st.checking = false; }
}
let open = null; // the device whose page was opened last: sendParam gets no api

async function readSample(api, progress = 'Reading the sample') {
  const g = api.g, st = stateOf(g), d = new Uint8Array(SAMPLE_SIZE);
  await askSettings(api);
  const ch = st.ch, wait = wireMs(519) + 500;
  // v1.0 takes the block's number and refuses a request without one; v1.1 ignores a request with a number
  const start = async () => {
    if (st.old !== false) { const r = await ask(api, msg(ch, 0x41, WAVE, [0]), isBlock, wait); if (r) { st.old = true; return r; } }
    const r = await ask(api, msg(ch, 0x41, WAVE), isBlock, wait); if (r) st.old = false;
    return r;
  };
  for (let i = 0; i < BLOCKS; i++) {
    const r = i === 0 ? await start() : await ask(api, st.old ? msg(ch, 0x41, WAVE, [i]) : msg(ch, 0x42, WAVE), isBlock, wait);
    if (!r) throw new Error(`The S612 stopped answering at ${Math.round((100 * i) / BLOCKS)}%. Nothing was changed.`);
    d.set(r.subarray(6, 518), i * 512);
    if (i % 6 === 0) g.setBusy?.(1, `${progress}: ${Math.round((100 * i) / BLOCKS)}%`);
  }
  return d;
}
const reading = async (api) => { try { return await readSample(api); } finally { api.g.setBusy?.(0); } };
/** settings (was -> wanted): the settings that go with the sample, sent after it; null leaves the unit's. */
async function writeSample(api, d, title, text, settings = null) {
  const g = api.g, st = stateOf(g);
  if (d.length !== SAMPLE_SIZE || d.some((v) => v > 127)) throw new Error('This is no S612 sample.');
  if (!(await api.confirm(title, `${text} Takes about a minute and a half. Do not play or touch the S612 meanwhile.`, title))) return;
  try {
    const was = settings && await askSettings(api);
    st.before = { sample: await readSample(api, 'Reading the sample on the S612 first'), settings: was };
    for (let i = 0; i < BLOCKS; i++) {
      for (const m of blockMsgs(d, i, st.ch)) {
        const r = await ask(api, m, isAck, 1000);
        if (r?.[3] !== 0x4d) throw new Error(`The S612 did not take block ${i + 1} of ${BLOCKS}: its sample is now a mix. Send again, or use Put back.`);
      }
      if (i % 6 === 0) g.setBusy?.(1, `Sending the sample: ${Math.round((100 * i) / BLOCKS)}%`);
    }
    const back = await readSample(api, 'Checking what it holds'), n = back.reduce((k, v, i) => k + (v !== d[i]), 0);
    const kept = !settings || await putSettings(api, settings(was)); if (kept && settings && st.extra?.hash === hashBytes(d)) st.extra.sent = true;
    api.toast(n ? `Read back different in ${n} places. Send again.` : kept ? 'Sent and read back: the same.' : 'The sample is the same. The S612 did not take its settings: set them on the Sound page.', n || !kept ? 'warn' : 'good', 6000);
  } finally { g.setBusy?.(0); }
}
/** All settings at once, read back; what the TUNE knob adds is taken off. True when the unit holds them. */
async function putSettings(api, d) {
  const g = api.g, st = stateOf(g);
  g.loadedKeys?.delete('sound'); // the Sound page reads them again
  for (let i = 0; i < 2; i++) {
    await g.client.send(outgoing(d, st));
    const back = await askSettings(api), knob = signed(back[AT.tune]) - signed(d[AT.tune]);
    if (back.every((v, k) => v === d[k])) return true;
    if (!knob) return false;
    st.off = clamp(st.off + knob, -8, 8); st.checked = true;
  }
  return false;
}

// ------------------------------------------------------------------ WAV files (akai-wav.js)
const KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
/** The rates of its keys C2 to C5, 4 to 32 kHz: no message holds the one used, so the user says it. */
export const RATES = Array.from({ length: 37 }, (_, i) => ({ hz: Math.round(4000 * 2 ** (i / 12)), key: `${KEYS[i % 12]}${2 + Math.floor(i / 12)}` })).map((x) => ({ ...x, text: `own pitch at key ${x.key}` }));
const UNIT = { family: FAMILY, model: 'S612', words: WORDS, rates: RATES };
/** The points of a new sound: all of it, or up to the end of its loop. -> { points: { scan, end, loop }, tell } */
export function pointsFor(words, loop) {
  const tell = []; let scan = 2, end = words, at = 0;
  if (loop && loop.end + 1 - loop.start >= SHORTEST) {
    scan = loop.alternate ? 1 : 3; end = loop.end + 1; at = loop.start;
    if (end < words) tell.push('It loops: the part after the loop is stored and does not sound.');
  } else if (loop) tell.push(`Its loop is shorter than ${SHORTEST} words, the shortest of the S612: it becomes One shot.`);
  if (words < WORDS) tell.push('The rest of the memory becomes silence.');
  return { points: { scan, end: clamp(end, SHORTEST, WORDS - 1), loop: at }, tell };
}
const withPoints = (d, p) => { const o = Uint8Array.from(d); o[AT.scan] = p.scan; setPoints(o, { start: 0, end: p.end, loop: p.loop }, 'end'); return o; };
/** What came with the sample on the page from its files, if it is still that sample. */
const extraOf = (st, d) => (st.extra?.hash === hashBytes(d) ? st.extra : null), withSet = (x) => (x?.settings || x?.points ? x : null);
function sendSample(api) {
  const d = Uint8Array.from(api.data), x = withSet(extraOf(stateOf(api.g), d));
  const text = !x ? '' : x.settings ? ' Its settings (points, LFO, output, pitch) are replaced with those saved with the WAV file.' : ` Its points are set too: ${x.points.scan === 2 ? 'One shot' : x.points.scan === 3 ? 'Looping' : 'Alternating'}, End ${wordsText(x.points.end)}.`;
  return writeSample(api, d, 'Send sample', `Replaces the sample in the S612 with this one.${text}`, x && ((was) => (x.settings ? Uint8Array.from(x.settings) : withPoints(was, x.points))));
}
async function saveWav(api) {
  const g = api.g, st = stateOf(g), d = Uint8Array.from(api.data), was = extraOf(st, d), x = withSet(was);
  const known = x && !x.sent ? x.settings : g.loadedKeys?.has('sound') ? Uint8Array.from(g.objectData.sound) : st.read?.hash === hashBytes(d) ? st.read.settings : x?.settings, more = known || x?.points;
  const r = await api.form('Save as WAV', [
    { key: 'name', label: 'Name', value: 'S612 sample', maxlength: 40 },
    { key: 'rate', label: 'Sampling rate', type: 'select', value: String(RATES.some((q) => q.hz === was?.hz) ? was.hz : 16000), options: [...RATES].reverse().map((q) => ({ value: String(q.hz), label: `${(q.hz / 1000).toFixed(1)} kHz: sampled at key ${q.key}` })) },
    ...(more ? [{ key: 'with', label: 'Settings', type: 'select', value: 'yes', options: [{ value: 'yes', label: x && !x.sent ? 'As imported with the sample' : 'With those of the S612 (loop, LFO, output, pitch)' }, { value: 'no', label: 'Only the sample' }] }] : []),
  ], 'Save', `The S612 does not say at which rate it sampled. The rate sets the speed at which other programs play the file, not the samples in it.${more ? '' : ' Its settings were not read, so the file has no loop.'}`);
  if (!r) return;
  const hz = Number(r.rate), keep = { hz }; let loop = null;
  if (more && r.with !== 'no') {
    const p = known ? { ...points(known), scan: known[AT.scan] } : { ...x.points, back: false };
    if (known) keep.settings = toB64(known); else keep.points = x.points;
    if (p.scan !== 2 && !p.back) loop = { start: p.loop, end: p.end - 1, ...(p.scan === 1 ? { alternate: true } : {}) };
  }
  saveSample(api, d, { ...UNIT, name: r.name || 'S612 sample', rate: hz, loop, keep });
}
async function importWav(api) {
  const r = await importSample(api, UNIT); if (!r) return;
  const st = stateOf(api.g), d = initSample(); let extra = null, tell = [];
  if (r.keep) {
    if (r.d.length !== SAMPLE_SIZE) throw new Error('The settings file is damaged.');
    if (r.keep.settings) { const s = fromB64(r.keep.settings); if (s.length !== SIZE || !valid(s)) throw new Error('The settings file is damaged.'); extra = { settings: s }; } else if (r.keep.points) {
      const { scan, end, loop } = r.keep.points; if (![1, 2, 3].includes(scan) || !(end >= SHORTEST && end < WORDS) || !(loop >= 0 && loop <= end - SHORTEST)) throw new Error('The settings file is damaged.'); extra = { points: { scan, end, loop } };
    }
    extra = { hz: r.keep.hz, ...extra };
  } else { const p = pointsFor(r.d.length >> 1, r.loop); extra = { hz: r.rate.hz, points: p.points }; tell = p.tell; }
  d.set(r.d);
  st.extra = { ...extra, hash: hashBytes(d) };
  api.setData(d); api.refresh?.();
  api.toast(`Imported "${r.name}". ${[r.text, ...tell].join(' ')} Send sample puts it into the S612.`, 'good', 12000);
}
async function putSampleBack(api) {
  const b = stateOf(api.g).before;
  if (!b) { api.toast('No sample was sent to the S612 since it was connected.', 'info', 4000); return; }
  await writeSample(api, b.sample, 'Put sample back', `Replaces the sample in the S612 with the one it had before the last send${b.settings ? ', and its settings' : ''}.`, b.settings && (() => b.settings));
}

// ------------------------------------------------------------------ Head Library
function toCommon(d) {
  const { get } = paramIO(PARAMS), depth = get(d, 'depth') / 255, t = get(d, 'tune') * 12.5;
  return {
    model: COMMON_MODEL, kind: 'patch', name: '', voice: { mode: get(d, 'mono') ? 'mono' : 'poly' },
    osc: [{ wave: 'sample:akai-s612', coarse: get(d, 'trans'), fine: t }], mix: { balance: -1 },
    pitch: { lfo1: depth }, filter: { type: 'lpf', cutoff: get(d, 'filter') / 63, resonance: 0, envDepth: 0 },
    amp: { level: 1, env: { attack: 0, decay: 0, sustain: 1, release: get(d, 'decay') / 255 } },
    lfo: [{ wave: 'sine', rate: get(d, 'speed') / 15, fade: get(d, 'delay') / 255 }],
    extra: { family: FAMILY, model: FAMILY, settings: toBase64(d), match: hashBytes(d) },
  };
}
function fromCommon(c, base) {
  const d = Uint8Array.from(base?.length ? base : initSettings()), r = emptyReport();
  if (c.extra?.family === FAMILY && c.extra.settings) { r.mapped.push('all settings (same model)'); return { data: fromBase64(c.extra.settings), report: r }; }
  const { set } = paramIO(PARAMS, r), u = (k, v, max, what) => { if (Number.isFinite(v)) set(d, k, clamp(v * max, 0, max), what); };
  const o = (c.osc || []).find(Boolean) || {};
  set(d, 'trans', clamp((Number(o.coarse) || 0) + 12 * (c.voice?.octave || 0), -24, 36), 'transpose');
  set(d, 'tune', clamp((Number(o.fine) || 0) / 12.5, -8, 8), 'tune');
  u('filter', c.filter?.cutoff, 63, 'filter cutoff'); u('decay', c.amp?.env?.release, 255, 'release as Decay');
  u('depth', Math.abs(c.pitch?.lfo1 ?? 0), 255, 'vibrato depth'); u('speed', c.lfo?.[0]?.rate, 15, 'LFO speed'); u('delay', c.lfo?.[0]?.fade, 255, 'LFO delay');
  if (c.voice?.mode && c.voice.mode !== 'poly') r.dropped.push('mono (its MONO is for MIDI channels)');
  r.dropped.push('the waves: it plays the sample it holds');
  if (c.filter?.resonance) r.dropped.push('resonance');
  if (c.filter?.envDepth) r.dropped.push('the filter envelope');
  if (c.amp?.env && (c.amp.env.attack || (c.amp.env.sustain ?? 1) < 1)) r.dropped.push('attack, decay and sustain');
  if (c.filter?.type && c.filter.type !== 'lpf') r.approximated.push(`filter type ${c.filter.type} as low-pass`);
  if (c.effects?.modulation?.level || c.effects?.delay?.level) r.dropped.push('effects');
  if (c.name) r.dropped.push('the name (the S612 has none)');
  return { data: d, report: tidy(r) };
}
const sampleTitle = (d) => (peakOf(d) > 1 ? `Sample, peak ${peakOf(d)}%` : 'Silence');
const sampleCommon = {
  toCommon: (d) => ({ model: COMMON_MODEL, kind: 'sequence', name: sampleTitle(d), extra: { family: `${FAMILY}-sample`, model: FAMILY, memory: toBase64(d), match: hashBytes(d) } }),
  fromCommon: (c, base) => {
    const r = emptyReport();
    if (c?.extra?.family === `${FAMILY}-sample` && c.extra.memory) { r.mapped.push('the whole sample'); return { data: fromBase64(c.extra.memory), report: r }; }
    r.dropped.push('samples of another model (they do not translate)');
    return { data: Uint8Array.from(base?.length ? base : initSample()), report: r };
  },
};

// ------------------------------------------------------------------ demo mode: a v1.1 answering as its OS does
export function initSample() { const d = new Uint8Array(SAMPLE_SIZE); for (let i = 0; i < WORDS; i++) putWord(d, i, 2048); return d; }
function demoSample() {
  const d = new Uint8Array(SAMPLE_SIZE);
  for (let i = 0; i < WORDS; i++) { const e = Math.min(1, i / 300) * (0.35 + 0.65 * Math.exp(-i / 6000)), t = i / 61.15; putWord(d, i, clamp(2048 + 1700 * e * (0.7 * Math.sin(2 * Math.PI * t) + 0.3 * Math.sin(6 * Math.PI * t + i / 9000)), 0, 4095)); }
  return d;
}
function simulate() {
  const sound = initSettings(), { set } = paramIO(PARAMS);
  for (const [k, v] of Object.entries({ scan: 3, loop: 24000, depth: 20, delay: 120, filter: 50, decay: 60 })) set(sound, k, v);
  const st = { sound, sample: demoSample(), next: 0, sel: null, channel: 0, knob: 0 };
  const reply = (op, what, body) => [msg(st.channel, op, what, body)], block = () => { if (st.next >= BLOCKS) return reply(0x45, WAVE); const i = st.next++; return reply(0x44, WAVE, st.sample.slice(i * 512, (i + 1) * 512)); };
  return {
    state: st,
    handle(b) {
      if (!isUnit(b) || b[2] !== st.channel) return [];
      const n = b.length - 7, wave = b[5] === WAVE;
      if (b[3] === 0x41 && !n) { if (!wave) return reply(0x44, PARAM, [...settingsMsg(st.sound).slice(6, -1)]); st.next = 0; return block(); }
      if (b[3] === 0x42 && wave && !n) return block();
      if (b[3] === 0x40 && wave && n === 1) { st.sel = b[6] < BLOCKS ? b[6] : null; return reply(st.sel === null ? 0x4e : 0x4d, WAVE); }
      if (b[3] === 0x44 && wave && n) { const at = (st.sel ?? 0) * 512, had = st.sel !== null; st.sel = null; st.sample.set(b.subarray(6, 6 + Math.min(n, SAMPLE_SIZE - at)), at); return had ? reply(0x4d, WAVE) : []; }
      if (b[3] === 0x44 && !wave && n === 64) { st.sound = Uint8Array.from({ length: SIZE }, (_, i) => b[6 + 2 * i] | (b[7 + 2 * i] << 7)); st.sound[AT.tune] = clamp(signed(st.sound[AT.tune]) + st.knob, -16, 16) & 255; }
      return [];
    },
  };
}

// ------------------------------------------------------------------ monitor text, library
const describe = (b) => {
  if (!isUnit(b)) return null;
  const wave = b[5] === WAVE;
  return { 0x40: `S612: block ${(b[6] ?? 0) + 1} follows`, 0x41: `S612: ask for the ${wave ? 'sample' : 'settings'}`, 0x42: 'S612: ask for the next block', 0x44: wave ? `S612 sample: ${(b.length - 7) >> 1} words` : 'S612 settings', 0x45: 'S612: end of the sample', 0x4d: 'S612: taken', 0x4e: 'S612: refused' }[b[3]];
};
function libraryItems(msgs) {
  const own = msgs.filter(isUnit), out = [];
  own.forEach((m, i) => { const d = settingsOf(m); if (d) out.push({ key: `p${i}`, label: 'Settings', name: '', object: 'sound', data: d, msgs: [m] }); });
  const waves = own.filter((m) => m[5] === WAVE && (m[3] === 0x40 || m[3] === 0x44)), d = sampleOf(waves);
  if (d) out.push({ key: 's', label: 'Sample', name: sampleTitle(d), object: 'sample', data: d, msgs: waves });
  else if (waves.length) out.push({ key: 'x', label: 'Part of a sample', name: '', object: null, msgs: waves });
  return out;
}
const loadedSample = (g) => (g?.loadedKeys?.has?.('sample') ? g.objectData.sample : null);
const marksOf = (d) => { const p = points(d); return [[p.start, 'Start'], [p.end, 'End'], ...(d[AT.scan] === 2 ? [] : [[p.loop, 'Splice']])]; };

const fact = (key, label, get, help) => ({ key, label, help, group: 'Sample', readOnly: true, offset: 0, size: 1, get: () => 0, set: () => {}, options: [[0, '']], dynamic: (d) => ({ options: [[0, String(get(d))]] }) });
const sound = {
  key: 'sound', page: 'Sound', icon: '♪', label: 'Settings', size: SIZE, init: initSettings, params: PARAMS, cols: 3,
  name: () => '',
  fetch: async (api) => { open = api.g; const d = await askSettings(api); Object.assign(stateOf(api.g), { off: 0, checked: false }); return d; },
  groupInfo: { Scanning: { wide: true, envelope: false, draw: ({ data, g }) => { const s = loadedSample(g); if (s) return waveCard(s, WORDS, marksOf(data)); const p = document.createElement('p'); p.className = 'muted'; p.textContent = 'Read the sample (Sample page) to see it here with its points.'; return p; } } },
  note: 'The settings of the sample in the S612, heard at once. Moving a knob or lever on the unit takes that setting back.',
  sendParam: (p, v, d, ctx) => { const st = stateOf(ctx); if (!st.checked && open) checkTune(open).catch(() => {}); return outgoing(d, st); },
  sendAll: { label: 'Send', title: 'Send these settings to the S612', build: (d, ctx) => { if (open) checkTune(open).catch(() => {}); return outgoing(d, stateOf(ctx)); } },
  toSyx: (d) => settingsMsg(d),
  fromSyx: (msgs) => msgs.map(settingsOf).find(Boolean) ?? null,
  generator: { send: 'all', parts: [{ key: 'lfo', label: 'LFO', groups: ['LFO'] }, { key: 'out', label: 'Output', groups: ['Output'] }, { key: 'pitch', label: 'Pitch', groups: ['Pitch'] }, { key: 'scan', label: 'Scanning', groups: ['Scanning'] }] },
  toCommon, fromCommon,
};
const sample = {
  key: 'sample', page: 'Sample', icon: '∿', label: 'Sample', size: SAMPLE_SIZE, autoLoad: false, fetchOnOpen: false, init: initSample, notLive: true,
  fetch: async (api) => {
    open = api.g; const st = stateOf(api.g), settings = await askSettings(api), d = await reading(api);
    st.read = { hash: hashBytes(d), settings }; st.extra = null; return d;
  },
  params: [
    fact('peak', 'Peak', (d) => `${peakOf(d)}%`, 'The loudest point; 100% is as loud as it stores'),
    fact('size', 'Length', () => '32,256 words, 12 bit', 'Always the whole memory. It lasts 1 second at 32 kHz to 8 seconds at 4 kHz'),
    fact('rate', 'Sampling rate', () => 'Not stored', 'The key played last before sampling sets it: C2 4 kHz, C3 8 kHz, C4 16 kHz, C5 32 kHz. That key plays the sample at its own pitch'),
  ],
  cols: 3,
  groupInfo: { Sample: { wide: true, envelope: false, draw: ({ data }) => waveCard(data, WORDS) } },
  name: () => '',
  note: 'The S612 loses its sample when it is switched off: save it in the Branch Library or as WAV. Reading takes about 25 seconds.',
  actions: [
    { label: 'Send sample', title: 'Send this sample: it replaces the one in the S612', run: sendSample },
    { label: 'Put back', title: 'Send the sample the S612 had before the last send from here', run: putSampleBack },
    { label: 'Import WAV', title: 'Load a WAV or AIFF file, or a ZIP file of Save as WAV, into this page', run: importWav },
    { label: 'Save as WAV', title: 'Save this sample as a WAV file with its loop, and its settings beside it', disabled: (g) => (g.loadedKeys?.has('sample') ? null : 'Read or import a sample first'), run: saveWav },
  ],
  toSyx: (d) => sampleMsgs(d),
  fromSyx: (msgs) => sampleOf(msgs.filter(isUnit)),
  ...sampleCommon,
};

const def = {
  coverage: 'Edits every setting the S612 keeps with its sample (scanning, start, end and splice points, LFO, filter, decay, tune, transpose, mono / poly). Reads and sends the sample, WAV files too. Checked with its own OS (v1.0 and v1.1) in an emulator, not on hardware.',
  sysex: { manufacturer: [0x47] },
  sds: false, // it does not know the Sample Dump Standard
  minGap: 5,
  unitSetup: [
    { name: 'MIDI CH', value: '0 (all channels) or 1-9', where: 'MIDI CHANNEL {up} UP / {down} DOWN buttons', need: 'answering the editor.', more: 'The editor finds the channel by itself. At 0 the S612 takes messages and notes on every channel.' },
    { name: 'NEW, OVERDUB', value: 'Off (lights out)', where: 'REC MODE buttons', need: 'reading and sending the sample.', required: true },
  ],
  recognise: (b) => !!settingsOf(b) || isBlock(b),
  isOwn: isUnit,
  isRequest: (b) => isUnit(b) && [0x40, 0x41, 0x42].includes(b[3]),
  describe, simulate, libraryItems,
  sendQuestion: (msgs) => (msgs.some((m) => isBlock(m)) ? 'This replaces the sample in the S612.' : null),
  objects: [sound, sample],
  midiNotes: ['Notes 36-96 (others are moved by octaves), velocity, pitch bend, CC 1 vibrato depth, CC 64 hold, CC 123-127 (all notes off, omni, mono, poly). No program change.'],
};
def._test = { importWav, saveWav, extraOf, simulate, libraryItems, readSample, writeSample, askSettings, stateOf, outgoing, checkTune, AT, wordAt };
export default def;
