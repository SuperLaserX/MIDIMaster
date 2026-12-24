// Demo mode: an XW-P1 in memory, with tones of our own. It answers as OS 1.11 does (tests/casio-xw-p1-emu.test.js).

import * as X from './casio-xw-p1-codec.js';
import * as P from './casio-xw-p1-params.js';
import * as Q from './casio-xw-p1-seq.js';
import { writeParam } from '../../core/model/memmap.js';

const { CAT, CMD, MEM } = X;
const NAMES = { solo: ['Copper Lead', 'Glass Bass', 'Slow Bloom'], hex: ['Wide Room', 'Six Bells'], organ: ['Plain Jazz', 'Full Stops'], pcm: ['Soft Keys', 'Night Pad'], drums: ['Demo Kit'] };
const BITS = Object.fromEntries([[CAT.tone, { 7: [40, 16], 9: [176, 16] }], [CAT.performance, { 150: [1856, 16] }], [CAT.dsp, { 0: [0, 16] }]]);

export function simulate({ init, demo }) {
  const user = new Map(), edit = new Map(), id = (c, n) => `${c}:${n}`;
  const get = (cat, mem, n) => {
    if (mem === MEM.edit) return edit.get(cat) ?? null;
    if (mem === MEM.preset) { // the demo has no factory sounds: each preset place answers with the starting tone
      if (cat === CAT.tone && n < P.PRESET_TONES) { const k = P.KINDS.find((x) => x.preset.some((r) => n >= r[0] && n < r[0] + r[3])); const w = P.TONE_NAME.set(init[k.key]().slice(0, P.WRAP), P.presetLabel(n)); P.put(w, P.WRAPPER.content, 0); return w; }
      const k = P.KINDS.find((x) => x.cat === cat); if (k) return init[k.key]().slice(P.WRAP);
      return cat === CAT.performance && n < 100 ? init.performance() : cat === CAT.dsp && n < 100 ? init.dsp() : null;
    }
    return user.get(id(cat, n)) ?? null;
  };
  // the user memory
  for (const k of P.KINDS) k.user.forEach((r) => { for (let i = 0; i < r[3]; i++) {
    const n = r[0] + i, name = NAMES[k.key][i], d = name ? demo(k.key, i) : init[k.key]();
    P.TONE_NAME.set(d, name ?? 'Untitled'); P.put(d, P.WRAPPER.content, P.contentOf(n));
    user.set(id(CAT.tone, n), d.slice(0, P.WRAP)); user.set(id(k.cat, P.contentOf(n) - k.contents), d.slice(P.WRAP));
  } });
  for (let i = 0; i < 100; i++) {
    user.set(id(CAT.performance, i), P.PERFORMANCE_NAME.set(init.performance(), i ? 'Untitled' : 'Demo Stage')); user.set(id(CAT.dsp, i), P.DSP_NAME.set(init.dsp(), i ? 'Untitled' : 'Demo Delay'));
    user.set(id(CAT.sequence, i), i ? Q.SEQUENCE_NAME.set(Q.initSequence(), 'Untitled') : demo('sequence', 0)); user.set(id(CAT.chain, i), Q.CHAIN_NAME.set(Q.initChain(), i ? 'Untitled' : 'Demo Chain'));
    user.set(id(CAT.arpeggio, i), Q.ARPEGGIO_NAME.set(Q.initArpeggio(), i ? 'Untitled' : 'Demo Arp')); user.set(id(CAT.phrase, i), Q.PHRASE_NAME.set(Q.initPhrase(), i ? 'Untitled' : 'Demo Phrase'));
  }
  const load = (n) => {
    const at = n >= P.USER_FIRST ? n - P.USER_FIRST : n, w = get(CAT.tone, n >= P.USER_FIRST ? MEM.user : MEM.preset, at); if (!w) return;
    const k = P.KINDS.find((x) => x.type === P.stored(w, P.WRAPPER.type)), c = P.stored(w, P.WRAPPER.content);
    edit.set(CAT.tone, Uint8Array.from(w)); edit.set(k.cat, Uint8Array.from(c >= k.contents ? get(k.cat, MEM.user, c - k.contents) : get(k.cat, MEM.preset, c)));
  };
  edit.set(CAT.performance, Uint8Array.from(user.get(id(CAT.performance, 0)))); edit.set(CAT.dsp, init.dsp()); edit.set(CAT.setup, init.setup());
  for (const k of P.KINDS) edit.set(k.cat, init[k.key]().slice(P.WRAP));
  load(P.USER_FIRST);

  const packets = (cat, mem, n, d) => { const out = []; for (let i = 0; i < d.length; i += X.PACKET) out.push(X.packet(CMD.bulk, cat, mem, n, d.slice(i, i + X.PACKET))); out.push(X.setEnd(cat, mem, n)); return out; };
  let coming = [];
  function handle(raw) {
    const m = X.parse(raw); if (!m) return null;
    const ok = X.answer(raw), at = [m.cat, m.mem, m.number];
    if (m.cmd === CMD.request) return null;
    if (m.cmd === CMD.askBulk) { const d = get(...at); return d ? packets(...at, d) : [X.setEnd(...at)]; }
    if (m.cmd === CMD.bulk) { if (!coming.length || X.parse(coming[0]).cat !== m.cat) coming = []; coming.push(raw); return [ok]; }
    if (m.cmd === CMD.setEnd) {
      const [s] = X.sets([...coming, raw]); coming = [];
      if (s?.complete && s.good && (m.mem === MEM.user || (m.mem === MEM.edit && m.cat !== CAT.setup)) && (!X.SIZE[s.cat] || s.data.length === X.SIZE[s.cat])) (s.mem === MEM.user ? user.set(id(s.cat, s.number), s.data) : edit.set(s.cat, s.data));
      return [ok];
    }
    if (m.cmd === CMD.ask) {
      const p = X.readParamMessage(X.frame(CMD.set, m.body)), text = BITS[m.cat]?.[p?.param], d = get(...at);
      return d && text ? [X.setParam({ cat: m.cat, mem: m.mem, number: m.number, param: p.param }, Array.from(d.slice(text[0] >> 3, (text[0] >> 3) + text[1])), 7)] : null;
    }
    if (m.cmd === CMD.set && m.mem === MEM.edit) {
      const p = X.readParamMessage(raw), d = edit.get(m.cat); if (!d) return null;
      const text = BITS[m.cat]?.[p.param];
      if (text) { d.set(p.values(7), text[0] >> 3); return null; }
      const f = P.field(m.cat, p.param, { block: p.blocks[0], index: p.index }); if (m.cat === CAT.drums && (p.param === 7 || p.param === 8)) f.offset += 4 * p.blocks[1];
      const [v] = p.values(f.bits), kind = P.KINDS.find((k) => k.cat === m.cat);
      if (m.cat === CAT.tone && p.param === 1) d[38] = v; // the effect has the reverb send too
      if ((m.cat === CAT.organ && p.param === 5) || (m.cat === CAT.drums && p.param === 7)) { // these move others along
        const all = Uint8Array.from([...edit.get(CAT.tone), ...d]), at = (x) => x.at.param === p.param && (x.at.blocks[0] ?? 0) === p.blocks[0] && (x.at.blocks[1] ?? 0) === p.blocks[1];
        P.TONES[kind.key].params.find((x) => x.at.cat === m.cat && at(x)).set(all, v); d.set(all.slice(P.WRAP)); return null;
      }
      writeParam(d, { ...f, min: 0, max: 2 ** f.bits - 1 }, v);
      // the part keeps the wider of its zone's two bend ranges
      if (m.cat === CAT.performance && (p.param === 0xbb || p.param === 0xbc)) d[16 + 12 * p.blocks[0]] = Math.max(d[391 + 10 * p.blocks[0]], d[392 + 10 * p.blocks[0]]);
      if (m.cat === CAT.performance && p.param === 0x69 && !p.blocks[0]) load(v);
      if (m.cat === CAT.setup && p.param === 0) { const x = get(CAT.performance, v < 100 ? MEM.preset : MEM.user, v % 100); if (x) edit.set(CAT.performance, Uint8Array.from(x)); }
    }
    return null;
  }
  return { state: { user, edit, get }, handle };
}
