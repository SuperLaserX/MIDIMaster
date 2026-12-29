// Roland SPD-8 Total Percussion Pad (1990): 32 patches of 8 pads. Its owner's manual gives the message that holds a patch, not what its bytes mean, so the
// patches are saved, sorted out and sent back as they are; nothing is edited. docs/devices/roland-spd-8.md. Nothing ran in an emulator or on hardware.
//
//   F0 41 <basic channel less 1> 3B 12 <4 x patch, or 2 more: its second half> 00 <data> <sum> F7
// It answers no request: its own dump starts on the panel.
const MODEL = 0x3b, PATCHES = 32, CHANNEL = 9, dev = (ctx) => (ctx?.channel ?? CHANNEL) & 15;
const sum = (body) => (128 - (body.reduce((a, v) => a + v, 0) & 127)) & 127;
const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && raw[3] === MODEL && raw[4] === 0x12;
/** { n: patch 0-31, half: 0 | 1 } of a whole message, else null. */
export function parse(raw) {
  const b = Uint8Array.from(raw ?? []); if (!isOwn(b) || b.length < 10 || b[b.length - 1] !== 0xf7) return null;
  const body = b.subarray(5, b.length - 2);
  return body.every((v) => v < 128) && sum(body) === b[b.length - 2] && body[1] === 0 && !(body[0] & 1) ? { n: body[0] >> 2, half: (body[0] >> 1) & 1 } : null;
}
export const message = (channel, n, half, data) => Uint8Array.from([0xf0, 0x41, channel, MODEL, 0x12, 4 * n + 2 * half, 0, ...data, sum([4 * n + 2 * half, ...data]), 0xf7]);

const bytes = (m) => Uint8Array.from(m.raw ?? m);
function patchesOf(msgs) {
  const out = new Map();
  for (const m of msgs ?? []) { const p = parse(bytes(m)); if (p) { if (!out.has(p.n)) out.set(p.n, []); out.get(p.n)[p.half] = bytes(m); } }
  return [...out].map(([n, halves]) => ({ n, whole: !!halves[0] && !!halves[1], msgs: halves.filter(Boolean) })).sort((a, b) => a.n - b.n);
}
const describe = (raw) => { if (!isOwn(raw)) return null; const p = parse(raw); return p ? `SPD-8 patch ${p.n + 1}, part ${p.half + 1} of 2` : 'SPD-8 data (damaged)'; };
const libraryItems = (msgs) => patchesOf(msgs).map((p) => ({ key: `patch${p.n}`, label: `Patch ${p.n + 1}${p.whole ? '' : ' (a part)'}`, name: '', object: null, data: p.msgs[0], msgs: p.msgs }));
function sendQuestion(msgs) {
  const l = patchesOf(msgs); if (!l.length) return null;
  const part = l.filter((p) => !p.whole).length, list = l.slice(0, 8).map((p) => p.n + 1).join(', ');
  return `This replaces on the SPD-8: ${l.length === PATCHES ? 'all 32 patches' : `patch ${list}${l.length > 8 ? ' ...' : ''}`}.${part ? ` Of ${part} only one part is here.` : ''} Go on?`;
}

/** Demo: a unit with patches of our own; it takes a patch and answers nothing. */
export function simulate() {
  const st = { memory: new Map(), patch: 0, errors: 0 };
  return { state: st, handle(raw) {
    const b = Uint8Array.from(raw); if (b[0] === (0xc0 | CHANNEL) && b[1] < PATCHES) { st.patch = b[1]; return []; }
    if (!isOwn(b)) return null; const p = parse(b); if (p && b[2] === CHANNEL) st.memory.set(2 * p.n + p.half, b); else st.errors++; return [];
  } };
}

export const def = {
  simulate, fromDocs: true,
  coverage: 'Saves the SPD-8\'s 32 patches and sends them back. Its manual does not say what their bytes mean, so they cannot be edited here. Not checked on a unit.',
  sysex: { manufacturer: [0x41], model: [MODEL], deviceIdDefault: CHANNEL }, deviceId: false, defaultChannel: CHANNEL, identity: false,
  gapAfter: (raw) => (isOwn(raw) ? 60 : 0),
  unitSetup: [
    { name: 'Basic channel', value: '10', where: 'hold EDIT while you switch it on, then VALUE', need: 'sending patches back.', required: true, more: 'It must be the channel that the SPD-8 had when the patches were saved. Another channel works too.' },
    { name: 'Edit mode', value: 'on', where: 'EDIT', need: 'sending patches back.', required: true, more: 'The SPD-8 takes data in Edit mode only.' },
  ],
  panelDump: { text: 'hold EDIT while you switch it on, press MIDI, choose EAL with VALUE (all patches), then press ALL/ENTER', quiet: 4000, expect: 2 * PATCHES },
  recognise: (raw) => !!parse(raw), isOwn, isRequest: () => false, describe, libraryItems, sendQuestion,
  objects: [],
  midiNotes: ['A note on the basic channel plays the pad that has this note.', 'Program changes 1-32 select a patch.', 'It answers no request: save its patches with a dump from its panel.'],
};
export default def;
export const _test = { dev, patchesOf };
