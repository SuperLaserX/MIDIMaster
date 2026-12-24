// Waldorf Quantum and Iridium files (both units share the formats): patches (.qpat), presets of one module (.qpre),
// wavetables (.wtrs) and sample maps (.map). Layouts read from the factory packs, docs/devices/waldorf-packs.md.
//
//   .qpat  one or two layers, each: 512-byte header (magic, version, name 32, author 32, five attributes of 32,
//          u16 parameter count at 0xE8, sixteen resources {type, offset, length} at 0xEC), parameters of 68 bytes
//          (float value, key 32, shown text 32), then the resources: type 1-3 the wavetable of oscillator 1-3,
//          type 4-6 its sample map
//   .qpre  the same with a module's name in the first attribute
//   .wtrs  name 16, frames, samples a frame, ..., total samples at 0x24, data offset at 0x28, float samples
//   .map   text, a line a zone: "path", then tab-separated root, low key, high key, gain, low and high velocity,
//          pan, start, end, loop, loop start, loop end (the names of the columns are read off the values)
// Memory the unit left in unused header bytes and behind texts is never shown and never counts as a difference.

import { categorize } from '../categories.js';
import { toBase64 } from '../format.js';
import { Output, nativeFile, wavetableEntry, contentSum, concat, words, latin } from './common.js';

const MAGIC = 0x0033ecb4;
const HEAD = 512;
const PARAM = 68;
const view = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);

export const isQuantumPatch = (b) => b.length >= HEAD && view(b).getUint32(0, true) === MAGIC;

/** The layers of a .qpat (or the module of a .qpre): [{name, author, attributes, params: [{key, value, text}], resources}]. */
export function readLayers(bytes) {
  if (!isQuantumPatch(bytes)) throw new Error('not a Quantum / Iridium patch file');
  const v = view(bytes);
  const layers = [];
  for (let o = 0; o < bytes.length;) {
    if (o + HEAD > bytes.length || v.getUint32(o, true) !== MAGIC) throw new Error('the patch file is damaged (no layer where one should start)');
    const count = v.getUint16(o + 0xe8, true);
    const body = o + HEAD + count * PARAM;
    const params = [];
    for (let i = 0; i < count && o + HEAD + (i + 1) * PARAM <= bytes.length; i++) {
      const p = o + HEAD + i * PARAM;
      params.push({ key: latin(bytes, p + 4, 32), value: v.getFloat32(p, true), text: latin(bytes, p + 36, 32) });
    }
    const resources = [];
    let end = body;
    for (let k = 0; k < 16; k++) {
      const [type, at, len] = [0, 4, 8].map((x) => v.getUint32(o + 0xec + 12 * k + x, true));
      if (!len) continue;
      end = Math.max(end, body + at + len);
      if (end > bytes.length) throw new Error('the patch file is cut short');
      resources.push({ type, bytes: bytes.subarray(body + at, body + at + len) });
    }
    if (end > bytes.length) throw new Error('the patch file is cut short');
    layers.push({
      version: v.getUint32(o + 4, true), name: latin(bytes, o + 8, 32).trim(), author: latin(bytes, o + 0x28, 32).trim(),
      attributes: [0, 1, 2, 3, 4].map((k) => latin(bytes, o + 0x48 + 32 * k, 32).trim()), params, resources,
    });
    o = end;
  }
  return layers;
}

/** A wavetable (.wtrs, or inside a patch) as {name, frameLength, frames}. */
export function readWtrs(bytes, name = '') {
  if (bytes.length < 88) throw new Error('not a Quantum / Iridium wavetable');
  const v = view(bytes);
  const [frames, len] = [v.getUint32(16, true), v.getUint32(20, true)];
  const [total, at] = [v.getUint32(36, true), v.getUint32(40, true)];
  if (!frames || !len || total !== frames * len || at < 44 || at + 4 * total > bytes.length) throw new Error('not a Quantum / Iridium wavetable');
  return {
    name: latin(bytes, 0, 16).trim() || name, frameLength: len,
    frames: Array.from({ length: frames }, (_, f) => Float32Array.from({ length: len }, (_x, i) => v.getFloat32(at + 4 * (f * len + i), true))),
  };
}

/** The zones of a sample map: [{path, root, low, high, gain, lowVel, highVel, pan, start, end, loop, loopStart, loopEnd}]. */
export function readMap(text) {
  const zones = [];
  for (const line of String(text).split('\0')[0].split(/\r?\n/)) {
    if (!line.trim()) continue;
    const m = /^"([^"]*)"\t(.+)$/.exec(line);
    const n = m?.[2].split('\t').map(Number);
    if (!m || n.length < 9 || n.some(Number.isNaN)) throw new Error('not a Quantum / Iridium sample map');
    const [root, low, high, gain, lowVel, highVel, pan, start, end, loop = 0, loopStart = 0, loopEnd = 1] = n;
    zones.push({ path: m[1].replace(/^\d*:/, ''), root, low, high, gain, lowVel, highVel, pan, start, end, loop, loopStart, loopEnd });
  }
  return zones;
}

/** Which unit: chosen, or named by the archive or folder; the files themselves do not say. */
export function quantumDevice(pack, opts = {}) {
  const types = ['Synthesizer', 'Sampler'];
  const want = opts.device || (/iridium/i.test(pack.trail) ? 'waldorf-iridium' : /quantum/i.test(pack.trail) ? 'waldorf-quantum' : '');
  if (want === 'waldorf-iridium') return { id: 'waldorf-iridium', maker: 'Waldorf', model: 'Iridium', types };
  if (want === 'waldorf-quantum') return { id: 'waldorf-quantum', maker: 'Waldorf', model: 'Quantum', types };
  return { id: 'waldorf-quantum', maker: 'Waldorf', model: 'Quantum / Iridium', types };
}

// The unit's attributes, the telling ones first, as Head Library categories.
const ATTRIBUTES = [
  ['Piano', 'ac-piano'], ['Organ', 'organ'], ['Bells', 'bell'], ['Strings', 'strings'], ['Brass', 'synth-brass'], ['Vocal', 'vox'], ['Drum', 'drums'],
  ['Bass', 'synth-bass'], ['Lead', 'hard-lead'], ['Percussive', 'percussion'], ['Arp', 'pulsating'], ['Sequenced', 'pulsating'], ['Loop', 'beat-groove'],
  ['Pad', 'soft-pad'], ['Pads', 'soft-pad'], ['Keys', 'keyboards'], ['FX', 'synth-fx'], ['Noise', 'synth-fx'], ['Atmo', 'soft-pad'], ['Cinematic', 'soft-pad'], ['Synth', 'other-synth'],
];
export const categoryOfAttributes = (list) => ATTRIBUTES.find(([a]) => list.includes(a))?.[1] || null;

const shown = (p) => p.text.trim() || String(Number(p.value.toFixed(4)));
const ENGINES = { waveform: 'Waveform', wavetable: 'Wavetable', particle: 'Particle', resonator: 'Resonator' };
const EFFECTS = ['Reverb', 'Chorus', 'Phaser', 'Flanger', 'Delay', 'Eq', 'Drive', 'Compressor', 'Tremolo'];
// what the unit's screen had selected, and settings of the unit rather than the patch
const SCREEN = /^(Selected|Load[A-Z]|Calib|Last|CV|Codec|Playback|Recording|ButtonPress|LFOSelect|EnvGroupSelect|Change[TP]|KeymapNote|MatrixSlotSelection|SeqSelStep|KomplexStep[AB]Selection|IRPadSelected|FXOff|Development|CCGot|AfterTouch(Value|Key)|MainVolume|MainCompression|Input[A-Z]|Global[A-Z]|LocalController|V4Macro(Dest)?Selection|.*TableChanged$)/;

/** Settings by group, with the unit's own words; the parts not in use are left out. {settings, left} */
export function quantumSettings(params) {
  const at = new Map(params.map((p) => [p.key, p]));
  const text = (k) => at.get(k)?.text.trim() || '';
  const out = {};
  let left = 0;
  const effects = new Set([1, 2, 3, 4, 5].map((n) => text(`FX${n}Type`).toLowerCase()));
  const put = (g, k, v) => { (out[g] ??= {})[k] = v; };
  for (const p of params) {
    const k = p.key;
    if (!k || SCREEN.test(k)) continue;
    let m;
    if ((m = /^(?:V4)?Osc([123])(.*)$/.exec(k)) && !/^Destination/.test(m[2])) {
      const type = text(`Osc${m[1]}Type`).toLowerCase();
      const g = `Oscillator ${m[1]}`;
      const kernel = /^V4/.test(k);
      const own = /^(Waveform|Wavetable|Particle|Resonator)(.+)$/.exec(m[2]);
      if (type === 'off' && m[2] !== 'Type') { left++; continue; }
      if (kernel) {
        const n = /^Kernel(\d)/.exec(m[2])?.[1];
        const macro = /^Macro(\d)(Dest|Amount)(\d)$/.exec(m[2]);
        if (type !== 'kernels' || (n && text(`V4Osc${m[1]}Kernel${n}Active`) === 'Off' && !/Active$/.test(m[2])) || (macro && text(`V4Osc${m[1]}Macro${macro[1]}Dest${macro[3]}`) === 'Off')) { left++; continue; }
        put(`${g} kernels`, words(m[2]), shown(p));
      } else if (own) {
        if (ENGINES[type] !== own[1]) { left++; continue; }
        put(g, words(own[2]), shown(p));
      } else put(g, words(m[2]), shown(p));
    } else if ((m = /^Matrix(Src|Control|Dst|Amount|ControlAmount|OnOff)(\d+)$/.exec(k))) {
      if (m[1] !== 'Src') continue;
      const [src, dst] = [text(k), text(`MatrixDst${m[2]}`)];
      if (!src || src === 'Off' || !dst || dst === 'Off') { left++; continue; }
      const ctl = text(`MatrixControl${m[2]}`);
      const num = (x) => at.get(`${x}${m[2]}`)?.value.toFixed(3) ?? '';
      put('Modulation matrix', `Slot ${m[2]}`, `${src} to ${dst}, amount ${num('MatrixAmount')}${ctl && ctl !== 'Off' ? `, controlled by ${ctl} (${num('MatrixControlAmount')})` : ''}${text(`MatrixOnOff${m[2]}`) === 'Disabled' ? ', disabled' : ''}`);
    } else if (/^(Komplex|Seq)Step\d/.test(k) || /^(IRPad|Tuning)/.test(k)) left++;
    else if ((m = new RegExp(`^(${EFFECTS.join('|')})(.+)$`).exec(k))) {
      if (![...effects].some((e) => e.startsWith(m[1].toLowerCase()))) { left++; continue; }
      put(`${m[1] === 'Eq' ? 'EQ' : m[1]}`, words(m[2]), shown(p));
    } else {
      const g = (m = /^(AmpEnv|Filter[12]Env|FreeEnv[123]|Lfo\d|Komplex|Filter[12]|Filter|DigiFormer|RingMod|Arp|Seq|FX|Pad1|Unisono|Layer|Glide|Osc)/.exec(k)) ? GROUPS[m[1].replace(/\d/, '')]?.replace('#', /\d/.exec(m[1])?.[0] ?? '') : 'Playing';
      put(g, words(k), shown(p));
    }
  }
  return { settings: out, left };
}
const GROUPS = {
  AmpEnv: 'Amp envelope', FilterEnv: 'Filter # envelope', FreeEnv: 'Free envelope #', Lfo: 'LFO #', Komplex: 'Komplex modulator', Filter: 'Filter', DigiFormer: 'Digital Former',
  RingMod: 'Ring modulation', Arp: 'Arpeggiator', Seq: 'Sequencer', FX: 'Effects', Pad: 'Pad', Unisono: 'Unison', Layer: 'Layer', Glide: 'Glide', Osc: 'Routing',
};

/** What a patch sounds like: its parameters and resources, without leftover memory. */
async function soundSum(layers) {
  const enc = new TextEncoder();
  const parts = [];
  for (const l of layers) {
    parts.push(enc.encode(l.params.filter((p) => p.key && !SCREEN.test(p.key)).map((p) => `${p.key}=${p.value}|${p.text}`).join('\n')));
    for (const r of l.resources) {
      if (r.type <= 3) { const t = readWtrs(r.bytes); parts.push(enc.encode(`w${r.type}|${t.frameLength}`), ...t.frames.map((f) => new Uint8Array(f.buffer))); } else parts.push(enc.encode(`m${r.type}|${latin(r.bytes, 0, r.bytes.length)}`));
    }
  }
  return contentSum(concat(parts));
}

/** Zones as settings, and the samples they use: {settings, samples, missing}. */
function zonesOf(pack, zones) {
  const settings = {};
  const samples = new Map();
  const missing = new Set();
  zones.forEach((z, i) => {
    const ref = pack.findAudio(z.path);
    if (ref) samples.set(ref.id, { ...samples.get(ref.id), ...ref, root: Math.round(z.root) }); else missing.add(z.path);
    settings[`${i + 1}. ${z.path.split('/').pop()}`] = `root ${Number(z.root.toFixed(2))}, keys ${z.low}-${z.high}, velocity ${z.lowVel}-${z.highVel}${z.loop ? ', looped' : ''}${ref ? '' : ' (sample not in this import)'}`;
  });
  return { settings, samples: [...samples.values()], missing: [...missing] };
}

/** What the editor takes: the patch as its data (native.bytes, beside the whole file) and the shared model. */
async function editorPatch(bytes, iridium) {
  const { decode } = await import('../../../devices/defs/waldorf-quantum-file.js');
  const { toCommon } = await import('../../../devices/defs/waldorf-quantum-translate.js');
  try {
    const data = decode(bytes, iridium ? 'iridium' : 'quantum');
    const common = toCommon(data);
    delete common.extra.patch; // native.bytes has it
    return { native: { object: 'patch', bytes: toBase64(data) }, common };
  } catch { return { native: {} }; }
}

export async function importQuantumPatch(bytes, file, pack, opts) {
  const layers = readLayers(bytes);
  const out = new Output(pack, opts);
  const device = quantumDevice(pack, opts);
  const module = /\.qpre$/i.test(file);
  const first = layers[0];
  const settings = {};
  const samples = new Map();
  const missing = new Set();
  const links = [];
  let left = 0;
  for (const [n, l] of layers.entries()) {
    const pre = layers.length > 1 ? `Layer ${n + 1} / ` : '';
    let groups;
    if (module) groups = { [words(first.attributes[0] || 'Module')]: Object.fromEntries(l.params.filter((p) => p.key).map((p) => [words(p.key), shown(p)])) };
    else { const s = quantumSettings(l.params); groups = s.settings; left += s.left; }
    for (const [g, kv] of Object.entries(groups)) settings[pre + g] = kv;
    for (const r of l.resources) {
      const osc = ((r.type - 1) % 3) + 1;
      if (r.type <= 3) {
        const { patch } = await wavetableEntry(out, readWtrs(r.bytes, `${first.name} osc ${osc}`), { device, file, slot: `${first.name}, ${pre}oscillator ${osc}`.replace(' / ', ' ') });
        links.push({ role: `${pre}Oscillator ${osc}`, id: patch.id, name: patch.name, kind: patch.kind });
      } else if (r.type <= 6) {
        const z = zonesOf(pack, readMap(latin(r.bytes, 0, r.bytes.length)));
        settings[`${pre}Oscillator ${osc} samples`] = z.settings;
        for (const s of z.samples) samples.set(s.id, s);
        for (const m of z.missing) missing.add(m);
      }
    }
  }
  const attributes = module ? [] : first.attributes.filter(Boolean);
  const notes = [
    module ? '' : `Settings with no text of their own show the stored number. ${left} settings of parts not in use, and of the step tables, are only in the stored file.`,
    missing.size ? `Samples not in this import: ${[...missing].join(', ')}. Import them together with the patch to keep them with it.` : '',
  ].filter(Boolean).join(' ');
  const slot = /^(\d{3,5})-/.exec(file)?.[1] || '';
  const { native, common } = module ? { native: {} } : await editorPatch(bytes, device.id === 'waldorf-iridium');
  const patch = out.add({
    name: first.name || file.replace(/\.[^.]+$/, ''), kind: module ? 'module-preset' : 'patch', device,
    category: categorize(module ? '' : first.name, categoryOfAttributes(attributes.slice(1))),
    tags: [...new Set([...attributes, first.author, ...(module ? [first.attributes[0]] : [])].filter(Boolean))],
    source: { file, bank: attributes[0] || '', slot }, settings, samples: [...samples.values()], links, notes, common,
    native: { ...(await nativeFile(bytes, file, { sum: await soundSum(layers) })), ...native },
  });
  out.patches.sort((a, b) => (b === patch) - (a === patch));
  return out.result(file, device.model, missing.size ? `${missing.size} sample(s) not in this import` : undefined);
}

export async function importWtrs(bytes, file, pack, opts) {
  const out = new Output(pack, opts);
  const device = quantumDevice(pack, opts);
  const table = readWtrs(bytes, file.replace(/\.[^.]+$/, ''));
  const { repeated } = await wavetableEntry(out, table, { device, file, native: await nativeFile(bytes, file) });
  return out.result(file, device.model, repeated ? 'the same wavetable is already in this import' : undefined);
}

export async function importMap(bytes, file, pack, opts) {
  const zones = readMap(latin(bytes, 0, bytes.length));
  if (!zones.length) throw new Error('the sample map is empty');
  const out = new Output(pack, opts);
  const device = quantumDevice(pack, opts);
  const z = zonesOf(pack, zones);
  const name = file.replace(/\.[^.]+$/, '');
  out.add({
    name, kind: 'sample-map', device, category: categorize(name), source: { file }, settings: { Zones: z.settings }, samples: z.samples,
    native: await nativeFile(bytes, file), notes: z.missing.length ? `Samples not in this import: ${z.missing.join(', ')}.` : '',
  });
  return out.result(file, device.model, z.missing.length ? `${z.missing.length} sample(s) not in this import` : undefined);
}
