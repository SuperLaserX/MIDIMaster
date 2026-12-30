// Fractal Audio Axe-Fx III, FM3 and FM9: the preset, scene, blocks, tempo, looper and tuner that play. Messages from the maker's document
// "Axe-Fx III MIDI for Third-Party Devices" 1.4 (docs/devices/fractal-axe-fx-iii.md): F0 00 01 74 <model> <command> .. <xor> F7.
// The document has no message for the sound settings of a block or for a whole preset, so none is here.
import { ask } from './akai-sampler-common.js';
import { clamp } from './translate-helpers.js';

const upTo = (n) => Array.from({ length: n }, (_, i) => i), SCENES = 8, NAME = 32, NONE = 0x7f, CHANNELS = 'ABCDEFGH';
export const CMD = { bypass: 0x0a, channel: 0x0b, scene: 0x0c, preset: 0x0d, sceneName: 0x0e, looper: 0x0f, tap: 0x10, tuner: 0x11, status: 0x13, tempo: 0x14, answer: 0x64 };

// The blocks in the order of the document, four of each kind unless it says otherwise.
const KINDS = [['Input', 5], ['Output', 4], 'Compressor', 'Graphic EQ', 'Parametric EQ', 'Amp', 'Cab', 'Reverb', 'Delay', 'Multitap Delay', 'Chorus', 'Flanger', 'Rotary', 'Phaser', 'Wah', 'Formant', 'Volume / Pan', 'Tremolo / Pan', 'Pitch', 'Filter', 'Drive', 'Enhancer', 'Mixer', 'Synth', 'Vocoder', 'Megatap Delay', 'Crossover', 'Gate / Expander', 'Ring Modulator', 'Multiband Compressor', 'Ten-Tap Delay', 'Resonator', 'Looper', 'Tone Match', 'Realtime Analyzer', 'Plex Delay', 'Send', 'Return', ['Scene MIDI', 1], 'Multiplexer', 'IR Player'];
/** [number of the block, name] */
export const BLOCKS = [[2, 'Controllers'], [35, 'Tuner'], [36, 'IR Capture']];
for (const k of KINDS) { const [name, n] = Array.isArray(k) ? k : [k, 4]; for (let i = 1; i <= n; i++) BLOCKS.push([BLOCKS.at(-1)[0] + 1, n > 1 ? `${name} ${i}` : name]); }
BLOCKS.push([BLOCKS.at(-1)[0] + 1, 'Foot Controller'], [BLOCKS.at(-1)[0] + 2, 'Preset FC']);
const LAST = BLOCKS.at(-1)[0];

// ------------------------------------------------------------------ the page's data
const AT = { number: 0, name: 2, scene: 34, tempo: 35, looper: 37, note: 38, string: 39, cents: 40, scenes: 41, blocks: 41 + SCENES * NAME }, SIZE = AT.blocks + LAST + 1, HERE = 0x80;
const text = (b) => Array.from(b, (c) => (c >= 32 && c < 127 ? String.fromCharCode(c) : ' ')).join('').trimEnd();
const putText = (d, at, b) => { for (let i = 0; i < NAME; i++) d[at + i] = b[i] >= 32 && b[i] < 127 ? b[i] : 32; };
export const pairOf = (d, at) => d[at] | (d[at + 1] << 7);
const putPair = (d, at, v) => { d[at] = v & 127; d[at + 1] = v >> 7; }, block = (d, id) => d[AT.blocks + id];
const NOTES = ['A', 'A#', 'B', 'C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#'], STATES = ['Record', 'Play', 'Overdub', 'Once', 'Reverse', 'Half speed'];
const init = () => { const d = new Uint8Array(SIZE); d.fill(32, AT.name, AT.name + NAME); d.fill(32, AT.scenes, AT.scenes + SCENES * NAME); putPair(d, AT.tempo, 120); d[AT.note] = NONE; return d; };

export function makeFractal(M) {
  const N = M.name, head = [0xf0, 0x00, 0x01, 0x74, M.member], xor = (b) => b.reduce((a, x) => a ^ x, 0) & 127, chan = (ctx) => (ctx?.channel ?? 0) & 15;
  const msg = (cmd, ...data) => { const b = [...head, cmd, ...data]; return Uint8Array.from([...b, xor(b), 0xf7]); }, two = (v) => [v & 127, v >> 7];
  const isUnit = (b) => b?.length > 6 && b[b.length - 1] === 0xf7 && head.every((x, i) => b[i] === x), slot = (n) => String(n).padStart(3, '0');
  /** { cmd, data } of a message with the right check sum. The tempo beat and the tuner come without one. */
  const read = (b) => { if (!isUnit(b)) return null; const cmd = b[5], pushed = (cmd === CMD.tap && b.length === 7) || (cmd === CMD.tuner && b.length === 10); if (pushed) return { cmd, data: Array.from(b.slice(6, -1)), pushed }; return b.length >= 8 && xor(Array.from(b.slice(0, -2))) === b[b.length - 2] ? { cmd, data: Array.from(b.slice(6, -2)) } : null; };

  // ---------------------------------------------------------------- what the unit tells
  /** Writes an answer into the data. A preset name counts for the preset that plays only (the list asks for the others). */
  function apply(d, m, playing = false) {
    const x = m.data;
    if (m.cmd === CMD.preset && x.length >= 2 + NAME) { if (!playing && pairOf(x, 0) !== pairOf(d, AT.number)) return false; putPair(d, AT.number, pairOf(x, 0)); putText(d, AT.name, x.slice(2)); return true; }
    if (m.cmd === CMD.sceneName && x.length >= 1 + NAME && x[0] < SCENES) { putText(d, AT.scenes + x[0] * NAME, x.slice(1)); return true; }
    if (m.cmd === CMD.scene && x.length === 1 && x[0] < SCENES) { d[AT.scene] = x[0]; return true; }
    if (m.cmd === CMD.tempo && x.length === 2) { putPair(d, AT.tempo, pairOf(x, 0)); return true; }
    if (m.cmd === CMD.looper && x.length === 1) { d[AT.looper] = x[0]; return true; }
    if (m.cmd === CMD.tuner && m.pushed) { d[AT.note] = x[0]; d[AT.string] = x[1]; d[AT.cents] = x[2]; return true; }
    if (m.cmd === CMD.status && x.length % 3 === 0) { d.fill(0, AT.blocks); for (let i = 0; i < x.length; i += 3) { const id = pairOf(x, i); if (id <= LAST) d[AT.blocks + id] = HERE | x[i + 2]; } return true; }
    const id = pairOf(x, 0), at = AT.blocks + id; if (id > LAST || x.length !== 3 || !(d[at] & HERE)) return false;
    if (m.cmd === CMD.bypass) { d[at] = (d[at] & ~1) | (x[2] & 1); return true; } if (m.cmd === CMD.channel) { d[at] = (d[at] & ~14) | ((x[2] & 7) << 1); return true; }
    return false;
  }
  const question = async (api, cmd, ...data) => {
    const b = await ask(api, msg(cmd, ...data), (r) => { const m = read(r); return !!m && !m.pushed && (m.cmd === cmd || (m.cmd === CMD.answer && m.data[0] === cmd && m.data[1])); }, 2000), m = b && read(b);
    if (!m) throw new Error(`The ${N} did not answer.`); if (m.cmd === CMD.answer) throw new Error(`The ${N} did not take the question (code ${m.data[1]}).`); return m;
  };
  const fetch = async (api) => {
    const d = init(); apply(d, await question(api, CMD.preset, NONE, NONE), true); apply(d, await question(api, CMD.scene, NONE));
    for (let s = 0; s < SCENES; s++) apply(d, await question(api, CMD.sceneName, s));
    apply(d, await question(api, CMD.status)); apply(d, await question(api, CMD.tempo, NONE, NONE)); apply(d, await question(api, CMD.looper, NONE)); return d;
  };
  const select = (n, ctx) => [[0xb0 | chan(ctx), 0, n >> 7], [0xc0 | chan(ctx), n & 127]];
  const load = async (api, b, i) => { for (const m of select(b * 128 + i, api.ctx)) await api.g.client.send(m); await new Promise((r) => { setTimeout(r, 300); }); const d = await fetch(api); api.g.setObjectData('preset', d, { fromUnit: true }); };

  // ---------------------------------------------------------------- the page
  const sceneName = (d, i) => text(d.slice(AT.scenes + i * NAME, AT.scenes + (i + 1) * NAME)), onOff = { options: [[0, 'Off'], [1, 'On']], control: 'switch' };
  const count = (d, id) => Math.max(1, (block(d, id) >> 4) & 7), channel = (d, id) => (block(d, id) >> 1) & 7;
  const params = [
    { key: 'scene', label: 'Scene', group: 'Preset', offset: AT.scene, size: 1, min: 0, max: SCENES - 1, control: 'list', options: upTo(SCENES).map((i) => [i, `Scene ${i + 1}`]), dynamic: (d) => ({ options: upTo(SCENES).map((i) => [i, `${i + 1} ${sceneName(d, i)}`.trim()]) }), help: 'Which blocks are on, and their channels', send: (v) => [msg(CMD.scene, v), msg(CMD.status)] },
    { key: 'tempo', label: 'Tempo (BPM)', group: 'Preset', size: 2, min: 20, max: 250, control: 'number', get: (d) => pairOf(d, AT.tempo), set: (d, v) => putPair(d, AT.tempo, v), send: (v) => msg(CMD.tempo, ...two(v)) },
    { key: 'looper', label: 'Looper', group: 'Looper and tuner', offset: AT.looper, size: 1, min: 0, max: 63, readOnly: true, format: (v) => STATES.filter((_, i) => v & (1 << i)).join(', ') || 'Stopped' },
    { key: 'note', label: 'Tuner', group: 'Looper and tuner', offset: AT.note, size: 1, min: 0, max: 127, readOnly: true, help: 'Only from MIDI OUT, with Send Realtime Sysex on', format: (v) => (v > 11 ? 'No note' : NOTES[v]), dynamic: (d) => ({ format: (v) => (v > 11 ? 'No note' : `${NOTES[v]}, string ${6 - d[AT.string]}, ${d[AT.cents] > 63 ? '+' : ''}${d[AT.cents] - 63} cents`) }) },
    ...BLOCKS.flatMap(([id, name]) => [
      { key: `on${id}`, label: name, group: 'Blocks', keepNext: true, size: 1, min: 0, max: 1, ...onOff, get: (d) => 1 - (block(d, id) & 1), set: (d, v) => { d[AT.blocks + id] = (block(d, id) & ~1) | (1 - v); }, dynamic: (d) => (block(d, id) & HERE ? {} : { hidden: true }), send: (v) => msg(CMD.bypass, ...two(id), 1 - v) },
      { key: `ch${id}`, label: 'Channel', help: `Channel of ${name}`, group: 'Blocks', size: 1, min: 0, max: 7, control: 'list', options: upTo(8).map((i) => [i, CHANNELS[i]]), get: (d) => channel(d, id), set: (d, v) => { d[AT.blocks + id] = (block(d, id) & ~14) | (v << 1); }, dynamic: (d) => (block(d, id) & HERE && count(d, id) > 1 ? { options: upTo(Math.max(count(d, id), channel(d, id) + 1)).map((i) => [i, CHANNELS[i]]) } : { hidden: true }), send: (v) => msg(CMD.channel, ...two(id), v) },
    ]),
  ];
  const whole = (d) => [msg(CMD.scene, d[AT.scene]), ...BLOCKS.filter(([id]) => block(d, id) & HERE).flatMap(([id]) => [...(count(d, id) > 1 ? [msg(CMD.channel, ...two(id), channel(d, id))] : []), msg(CMD.bypass, ...two(id), block(d, id) & 1)]), msg(CMD.tempo, ...two(pairOf(d, AT.tempo)))];
  const press = (label, title, m, icon) => ({ label, title, ...(icon ? { icon } : {}), run: (api) => api.send(m) });
  const preset = {
    key: 'preset', page: 'Preset', icon: '◆', label: 'Preset', autoLoad: true, size: SIZE, init, cols: 3, mainlib: false, generator: false, patchKinds: [], params, layout: [{ group: 'Preset' }, { group: 'Looper and tuner' }, { group: 'Blocks', wide: true }],
    name: (d) => `${slot(pairOf(d, AT.number))} ${text(d.slice(AT.name, AT.name + NAME))}`, fetch,
    note: (_ctx, g) => { const d = g?.objectData?.preset; return `${d ? `${preset.name(d)}. ` : ''}Store the preset on the ${N} to keep changes. The sound of a block can be changed only there or in ${M.editor}.`; },
    receive: (raw, d) => { const m = read(raw); if (!m) return null; const n = Uint8Array.from(d); return apply(n, m) ? n : null; },
    sendAll: { memory: false, label: 'Send', title: 'Scene, blocks and tempo of this page. Nothing is stored', build: whole },
    actions: [press('Tap tempo', 'Press it in time: each press is one tap', msg(CMD.tap)), press('Record', 'Looper: record, or play over the loop', msg(CMD.looper, 0)), press('Play', 'Looper: play or stop', msg(CMD.looper, 1)), press('Undo', 'Looper: take the last recording back', msg(CMD.looper, 2)), press('Once', 'Looper: play the loop once', msg(CMD.looper, 3)), press('Reverse', 'Looper: backwards or forwards', msg(CMD.looper, 4)), press('Half speed', 'Looper: half or full speed', msg(CMD.looper, 5)), press('Tuner on', 'Opens the tuner', msg(CMD.tuner, 1)), press('Tuner off', 'Closes the tuner', msg(CMD.tuner, 0))],
    slots: {
      label: 'Presets', banks: upTo(M.count / 128).map((b) => [b, `Bank ${CHANNELS[b]}: ${slot(b * 128)} to ${slot(b * 128 + 127)}`]), count: 128, slotLabel: (b, i) => slot(b * 128 + i), writable: () => false, namesOnOpen: true, note: M.bankNote,
      fetchName: async (api, b, i) => text((await question(api, CMD.preset, ...two(b * 128 + i))).data.slice(2, 2 + NAME)), recall: (b, i, ctx) => select(b * 128 + i, ctx), play: load,
    },
  };

  // ---------------------------------------------------------------- messages, words
  const KNOWN = { [CMD.bypass]: [3, 'bypass of a block'], [CMD.channel]: [3, 'channel of a block'], [CMD.scene]: [1, 'scene'], [CMD.preset]: [2, 'name of a preset'], [CMD.sceneName]: [1, 'name of a scene'], [CMD.looper]: [1, 'looper'], [CMD.tap]: [0, 'tempo tap'], [CMD.tuner]: [1, 'tuner'], [CMD.status]: [0, 'state of all blocks'], [CMD.tempo]: [2, 'tempo'] };
  return {
    coverage: `The preset that plays: scene, the blocks on or off, their channels, tempo, looper and tuner; the list of presets by name. The maker's document has no message for the sound of a block or for whole presets, so there is no backup here. Not checked on hardware.`,
    fromDocs: true, sysex: { manufacturer: [0x00, 0x01, 0x74] }, deviceId: false, defaultChannel: 0, minGap: 5, identity: false, speedTest: { only: true },
    gapAfter: (b) => ((b[0] & 0xf0) === 0xc0 ? 300 : isUnit(b) && b[5] === CMD.scene && b[6] !== NONE ? 80 : 0),
    isOwn: isUnit, isRequest: (b) => { const m = read(b); return !!m && (m.cmd === CMD.status ? !m.data.length : [CMD.preset, CMD.sceneName].includes(m.cmd) ? m.data.length <= 2 : m.data.at(-1) === NONE && m.cmd !== CMD.answer); }, recognise: () => false,
    describe: (b) => { const m = read(b); if (!m) return isUnit(b) ? `${N}: message ${b[5].toString(16)}` : null; if (m.cmd === CMD.preset && m.data.length > 2) return `${N}: preset ${slot(pairOf(m.data, 0))} ${text(m.data.slice(2))}`; if (m.cmd === CMD.answer) return `${N}: answer to ${m.data[0]?.toString(16)}, code ${m.data[1] ?? 0}`; return `${N}: ${KNOWN[m.cmd]?.[1] ?? `message ${m.cmd.toString(16)}`}`; },
    // Firmware, cabs and presets have messages of their own that the document does not describe: none of them is sent.
    skipOnSend: (b) => { if (!isUnit(b)) return null; const k = KNOWN[b[5]]; return !k ? `a message that ${M.maker} does not describe: firmware, cabs or presets. Send such files with Fractal-Bot` : !read(b) || b.length !== 8 + k[0] ? 'a damaged message' : null; },
    unitSetup: [
      { name: 'MIDI Channel', value: '1 to 16, or OMNI', where: 'SETUP, MIDI/Remote, General', need: 'Play in the list of presets.', required: true, more: 'The same channel as on the Connect page.' },
      { name: 'Program Change', value: 'ON', where: 'SETUP, MIDI/Remote, General', need: 'Play in the list of presets.', required: true, more: 'With PC Mapping on, or with a MIDI PC Offset, another preset loads than the list says.' },
      { name: 'Send Realtime Sysex', value: 'ON', where: 'SETUP, MIDI/Remote, General', need: 'the notes of the tuner on this page.', more: 'These come only from the MIDI OUT socket, not over USB.' },
    ],
    credits: { text: 'The order of the tuner notes and the form of the error answer come from AxeFxControl by fab672000. We used it for reference; no code was copied. Thank you.', link: 'The project', href: 'https://github.com/fab672000/AxeFxControl' },
    objects: [preset], simulate: () => simulate({ M, msg, read }),
    midiNotes: [M.port, 'The page reads the unit when it opens. After a change on the unit itself press Get from device.', `For sounds, cabs, backup and firmware use ${M.editor} and Fractal-Bot.`],
    _test: { M, msg, read, preset, isUnit },
  };
}

// ------------------------------------------------------------------ demo mode
function simulate({ M, msg, read }) {
  const letters = (t) => Array.from({ length: NAME }, (_, i) => t.charCodeAt(i) || 32), ids = [37, 46, 58, 62, 66, 70, 78, 118, 42], names = ['Clean', 'Crunch', 'Rhythm', 'Lead', 'Ambient', 'Solo', 'Thin', 'Full'];
  const st = { number: 0, bank: 0, scene: 0, tempo: 120, looper: 0, tuner: 0, blocks: new Map() }, load = (n) => { st.number = n; st.scene = 0; st.blocks = new Map(ids.map((id, i) => [id, upTo(SCENES).map((s) => ({ off: +((n + i * s) % 3 === 2), ch: (n + i + s) % 4 }))])); }; load(0);
  const two = (v) => [v & 127, v >> 7], state = (id) => st.blocks.get(id)?.[st.scene];
  return { state: st, handle(b) {
    if ((b[0] & 0xf0) === 0xb0 && b[1] === 0) { st.bank = b[2]; return []; } if ((b[0] & 0xf0) === 0xc0) { const n = st.bank * 128 + b[1]; if (n < M.count) load(n); return []; }
    const m = read(b); if (!m) return []; const x = m.data, ask1 = x.at(-1) === NONE, id = pairOf(x, 0), s = state(id);
    switch (m.cmd) {
      case CMD.bypass: if (!s) return [msg(CMD.answer, m.cmd, 5)]; if (!ask1) s.off = x[2] & 1; return [msg(m.cmd, ...two(id), s.off)];
      case CMD.channel: if (!s) return [msg(CMD.answer, m.cmd, 5)]; if (!ask1) s.ch = x[2] & 3; return [msg(m.cmd, ...two(id), s.ch)];
      case CMD.scene: if (!ask1 && x[0] < SCENES) st.scene = x[0]; return [msg(m.cmd, st.scene)];
      case CMD.preset: { const n = x[0] === NONE && x[1] === NONE ? st.number : id; return n < M.count ? [msg(m.cmd, ...two(n), ...letters(`Demo preset ${n}`))] : [msg(CMD.answer, m.cmd, 5)]; }
      case CMD.sceneName: { const n = ask1 ? st.scene : x[0]; return n < SCENES ? [msg(m.cmd, n, ...letters(names[n]))] : []; }
      case CMD.looper: if (!ask1) st.looper = x[0] === 0 ? (st.looper & 2 ? st.looper ^ 4 : (st.looper & 1 ? 2 : 1)) : x[0] === 1 ? (st.looper & 2 ? 0 : 2) : x[0] === 2 ? st.looper & ~4 : st.looper ^ (1 << x[0]); return [msg(m.cmd, st.looper)];
      case CMD.tuner: st.tuner = x[0]; return st.tuner ? [Uint8Array.from([0xf0, 0, 1, 0x74, M.member, CMD.tuner, 7, 0, 61, 0xf7])] : [];
      case CMD.status: return [msg(m.cmd, ...[...st.blocks.keys()].flatMap((k) => [...two(k), state(k).off | (state(k).ch << 1) | (4 << 4)]))];
      case CMD.tempo: if (!(x[0] === NONE && x[1] === NONE)) st.tempo = clamp(id, 20, 250); return [msg(m.cmd, ...two(st.tempo))];
      default: return [];
    }
  } };
}
