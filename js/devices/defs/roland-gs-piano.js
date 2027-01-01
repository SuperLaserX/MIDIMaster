// The GS pages of a unit that takes GS and an insertion effect over MIDI and never sends them: Roland FP-30, Atelier AT-300.
// The shared part is roland-gs-oneway.js; this adds whole sends in runs of bytes, tones that go to bank number 0 first, the insertion
// effect (40 03 xx, and 40 4p 23: the effect a part goes through) and the list of all tones.
//
//   gsPiano({
//     name                       the model
//     family                     family of the effect's sounds in the library
//     SC                         soundCanvas(...) with the options of the unit
//     MIDI_TONES                 [program from 0, CC 0, CC 32, name]
//     EFFECTS, EFX_TEXTS         the insertion effects (roland-sc88pro-efx.js)
//     lastCc                     the highest controller number of a part's CC1 and CC2
//     firstDrums(d)              what the drum maps hold after a GS reset, when it is not the first kit twice
//     resetMessages(set, reset)  the messages of the GS reset button
//     effectStays                a GS reset leaves the insertion effect as it is
//     startEffect                the bytes 40 03 00-1E after power on
//     insertion                  false: the unit has no insertion effect
//     freeMap                    see roland-gs-oneway.js
//   })
import { dt1, parseDt1 } from '../../core/midi/roland.js';
import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { GS_MODEL, PART_SIZE, BLOCK_OF_PART, drumByte } from './roland-gs.js';
import { oneWay } from './roland-gs-oneway.js';
import { insertionEffects } from './roland-sc88pro-efx.js';

const DEV = 0x10, OFFON = [[0, 'Off'], [1, 'On']], upTo = (n) => Array.from({ length: n }, (_, i) => i);

export function gsPiano({ name, family, SC, MIDI_TONES, EFFECTS, EFX_TEXTS, lastCc = 95, firstDrums = null, resetMessages: resetWith, insertion = true, effectStays = true, startEffect = [], freeMap = null }) {
  const { GS } = SC, TONE_RUN = [0x30, 0x37];
  for (const p of GS.PARTS) {
    if (p.mid !== 0x10) continue;
    if (p.a === 0x1f || p.a === 0x20) p.max = lastCc;
    if (p.a >= TONE_RUN[0] && p.a <= TONE_RUN[1]) { p.min = 0; p.max = 127; } // wider than 0E-72
  }
  const set = (addr, data) => dt1(GS_MODEL, DEV, addr, Array.from(data));
  /** Addresses of a part that go in one message: [middle nibble, first, last]. */
  const RUNS = [[0x10, 0x15, 0x15], [0x10, 0x00, 0x00], [0x10, 0x02, 0x02], [0x10, 0x03, 0x12], [0x10, 0x13, 0x14], [0x10, 0x16, 0x16], [0x10, 0x17, 0x17], [0x10, 0x19, 0x24], [0x10, 0x30, 0x37], [0x10, 0x40, 0x40],
    ...upTo(6).map((i) => [0x20, i * 16, i * 16 + 10])];
  const wires = new Map(GS.PARTS.filter((p) => p.wire && !p.hidden).map((p) => [`${p.block}/${p.mid}/${p.a}`, p.wire]));
  const partsSysex = (d) => upTo(16).flatMap((b) => RUNS.map(([mid, from, to]) => {
    const data = []; for (let a = from; a <= to; a++) data.push(...wires.get(`${b}/${mid}/${a}`).get(d));
    return set([0x40, mid | b, from], data);
  }));
  /** Every part to bank number 0: on a channel of its own, with everything received. What follows gives it its own settings. */
  const BANK_ZERO = upTo(16).flatMap((b) => [set([0x40, 0x10 | b, 2], [b]), set([0x40, 0x10 | b, 3], Array(16).fill(1)), set([0x40, 0x10 | b, 0x23], [1, 1])]).concat(upTo(16).flatMap((ch) => [[0xb0 | ch, 32, 0], [0xc0 | ch, 0]]));
  const partsMessages = (d) => [...BANK_ZERO, ...partsSysex(d)];
  const HALF = 64;
  const drumsMessages = (d, _ctx, maps = [0, 1]) => maps.flatMap((m) => [1, 2, 3, 4, 5, 6, 7, 8].flatMap((a) => [0, HALF].map((from) => {
    const at = drumByte(m, a - 1, from), bytes = d.subarray(at, at + HALF);
    return set([0x41, (m << 4) | a, from], Array.from(bytes, (x) => (a === 7 ? x & 1 : a === 8 ? (x >> 4) & 1 : x)));
  })));
  const isDrums = (d, b) => !!(d[b * PART_SIZE + 5] & 0x10);
  /** A tone alone: when its part has a channel to itself, CC 32 and a program change take it to bank number 0 first. */
  function sendPart(p, v, d, ctx) {
    const msg = GS.sendParam(p, v, d, ctx);
    if (p.mid !== 0x10 || p.a || isDrums(d, p.block)) return msg;
    const at = p.block * PART_SIZE, ch = d[at + 4];
    if (ch > 15 || upTo(16).some((b) => b !== p.block && d[b * PART_SIZE + 4] === ch)) return msg;
    return [[0xb0 | ch, 32, 0], [0xc0 | ch, v & 127], msg];
  }

  const ONE = oneWay(SC, { name, build: { gsParts: partsMessages, gsDrums: drumsMessages }, unnamed: ['gsSystem', 'gsDrums'], bulks: false, freeMap });

  // ------------------------------------------------------------------ the insertion effect: 40 03 xx, and 40 4p 23, the effect a part goes through
  const FX = 32, FX_SIZE = FX + 16, fxs = insertionEffects({ EFFECTS, EFX_TEXTS }), typeAt = (d) => d[0] * 256 + d[1];
  const startOf = (type) => fxs.byType.get(type)?.start ?? [];
  const joined = (d, b) => set([0x40, 0x40 | b, 0x23], d[FX + b] ? [d[0], d[1]] : [0, 0]);
  const FX_PARAMS = fxs.params({ at: 0 })
    .filter((p) => ![0x19, 0x1f, 2, 0x1a].includes(p.offset))
    .map((p) => (p.offset ? { ...p, send: (v) => set([0x40, 3, p.offset], [v]) } : {
      ...p, help: 'Sets its parameters to their starting values.', after: (d, v) => { startOf(v).forEach((x, i) => { d[3 + i] = x; }); },
      send: (v, _ctx, d) => [set([0x40, 3, 0], [v >> 8, v & 255]), ...upTo(16).filter((b) => d[FX + b]).map((b) => joined([v >> 8, v & 255, ...d.slice(2)], b))],
    }));
  for (const p of FX_PARAMS) if (/^Controller/.test(p.label)) p.help = 'What moves the effect while you play.';
  BLOCK_OF_PART.forEach((b, i) => FX_PARAMS.push({ key: `part${i + 1}`, label: `Part ${i + 1}`, group: 'Parts through the effect', offset: FX + b, options: OFFON, control: 'switch', send: (_v, _ctx, d) => joined(d, b) }));
  const firstEffect = () => { const d = new Uint8Array(FX_SIZE); d.set(startEffect); return d; };
  const effectMessages = (d) => [set([0x40, 3, 0], d.subarray(0, 2)), set([0x40, 3, 3], d.subarray(3, 0x17)), set([0x40, 3, 0x17], d.subarray(0x17, 0x19)), set([0x40, 3, 0x1b], d.subarray(0x1b, 0x1f)), ...upTo(16).map((b) => joined(d, b))];
  const isFx = (raw) => { if (!insertion) return null; const x = parseDt1(raw, GS_MODEL, 3); return x?.ok && x.addr[0] === 0x40 && (x.addr[1] === 3 || ((x.addr[1] & 0xf0) === 0x40 && x.addr[2] === 0x23)) ? x : null; };
  /** An effect message into the 48 bytes, as the unit does it; `types`: the type each part was last given. */
  function putFx(d, x, types) {
    if (x.addr[1] !== 3) { const b = x.addr[1] & 15; if (x.data.length < 2) return; types[b] = x.data[0] * 256 + x.data[1]; } else {
      let from = x.addr[2], data = x.data;
      if (!from) { if (data.length < 2) return; const now = typeAt(d), next = data[0] * 256 + data[1]; if (fxs.byType.has(next) && next !== now) { d.set(data.slice(0, 2)); startOf(next).forEach((v, i) => { d[3 + i] = v; }); } from = 2; data = data.slice(2); }
      data.forEach((v, i) => { const at = from + i; if (at > 2 && at < FX - 1 && at !== 0x19) d[at] = v; });
    }
    for (const b of upTo(16)) d[FX + b] = types[b] && types[b] === typeAt(d) ? 1 : 0;
  }
  const effectFrom = (msgs) => { const d = firstEffect(), types = Array(16).fill(0); let hit = false; for (const m of msgs) { const x = isFx(m); if (x) { putFx(d, x, types); hit = true; } } return hit ? d : null; };
  const effectPage = {
    key: 'gsEffect', page: 'Insertion effect', icon: '◎', label: 'Insertion effect', size: FX_SIZE, params: FX_PARAMS, init: firstEffect, cols: 3, generator: false,
    name: (d) => fxs.effectOf(typeAt(d)).name,
    sendAll: { label: `Send to ${name}`, title: 'The effect and the parts that go through it', memory: false, build: effectMessages }, toSyx: (d) => effectMessages(d).flat(), fromSyx: effectFrom,
    toCommon: (d) => ({ model: 1, kind: 'effect', name: fxs.effectOf(typeAt(d)).name, effects: { modulation: { type: fxs.effectOf(typeAt(d)).name } }, extra: { family, model: name, object: 'gsEffect', data: Array.from(d), match: hashBytes(d) } }),
    fromCommon(c, now) {
      const r = emptyReport(), x = c?.extra;
      if (x?.family === family && Array.isArray(x.data) && x.data.length === FX_SIZE) { r.mapped.push('Insertion effect (exact)'); return { data: Uint8Array.from(x.data, (v) => v & 127), report: tidy(r) }; }
      const d = Uint8Array.from(now?.length === FX_SIZE ? now : firstEffect()), want = String(c?.effects?.modulation?.type ?? '').toLowerCase(), hit = want && EFFECTS.find((e) => e.type[0] && want.includes(e.name.toLowerCase()));
      if (hit) { d.set(hit.type); d.set(hit.start, 3); r.approximated.push(`Effect: ${hit.name} with its starting values`); } else r.dropped.push('Nothing in the source fits an effect of the unit: it stays as it is');
      for (const key of Object.keys(c?.effects ?? {})) if (key !== 'modulation') r.dropped.push(`Effect ${key}`);
      return { data: d, report: tidy(r) };
    },
  };
  const everything = (g) => [...ONE.everything(g), ...(insertion ? effectMessages(g.objectData.gsEffect ?? firstEffect()) : [])];
  const ALL = { label: 'Send everything', title: 'The four GS pages, for example after switching the unit on', sends: true, run: async (api) => { api.send(everything(api.g)); return true; } };
  const LIST = MIDI_TONES.map(([pc, msb, lsb, name], i) => ({ value: String(i), label: `${String(pc + 1).padStart(3, '0')} ${name}`, msb, lsb, pc }));
  const MIDI_TONE = {
    label: 'All tones', title: 'Select one of all the unit\'s tones for a MIDI channel',
    run: async (api) => {
      const r = await api.form('Select a tone', [
        { key: 'ch', label: 'MIDI channel', type: 'select', value: '0', options: upTo(16).map((c) => ({ value: String(c), label: String(c + 1) })) },
        { key: 'tone', label: 'Tone', type: 'select', value: '0', options: LIST.map(({ value, label }) => ({ value, label })) },
      ], 'Send', 'Goes out as CC 0, CC 32 and a program change. The Tone list of this page has only the tones with CC 32 = 0, so it stays as it is.');
      if (!r) return; const t = LIST[Number(r.tone)], ch = Number(r.ch); if (!t) return;
      api.send([[0xb0 | ch, 0, t.msb], [0xb0 | ch, 32, t.lsb], [0xc0 | ch, t.pc]]);
    },
  };
  const resetMessages = (ctx) => resetWith(set, GS.reset(ctx));
  const RESET = { ...ONE.def.objects[0].actions[0], run: async (api) => {
    if (!(await api.confirm('GS reset', `Every part, drum map, reverb and chorus of the ${name} goes back to its starting value.${insertion ? ` The insertion effect ${effectStays ? 'stays' : 'goes off'}.` : ''} The pages here follow.`, 'Reset'))) return false;
    api.send(resetMessages(api.ctx)); if (insertion && !effectStays) api.g.setObjectData('gsEffect', firstEffect()); return true;
  } };
  const NOTE = `Send only: the ${name} cannot send its GS settings. Click GS reset to start with the values shown here.`;
  if (firstDrums) { const o = ONE.def.objects.find((x) => x.key === 'gsDrums'), standard = o.init; o.init = () => firstDrums(standard()); }
  for (const o of ONE.def.objects) {
    o.note = o.note.replace(/^.*?shown here\./, NOTE);
    o.actions = [RESET, ALL, ...(o.key === 'gsParts' ? [MIDI_TONE] : [])];
    if (o.key === 'gsParts') { o.sendParam = sendPart; o.toSyx = (d) => partsSysex(d).flat(); }
  }
  effectPage.actions = [ALL];
  effectPage.note = `Send only: the ${name} cannot send its effect${effectStays ? ', and a GS reset does not change it' : ''}. Click Send to ${name} to start with the values shown here.`;

  // ------------------------------------------------------------------ the library
  const recognise = (raw) => !!isFx(raw) || GS.carries(raw);
  function libraryItems(msgs) {
    const fx = msgs.filter(isFx), data = fx.length ? effectFrom(fx) : null;
    return [...GS.libraryItems(msgs.filter((m) => !isFx(m))), ...(data ? [{ key: 'gsEffect', label: effectPage.label, name: effectPage.name(data), object: 'gsEffect', data, msgs: fx }] : [])];
  }
  const describe = (raw) => (isFx(raw) ? 'GS insertion effect' : GS.describe(raw));
  /** The effect of a demo unit: `take(raw)` is true for a message of the effect. */
  const demoEffect = () => { const x = { effect: firstEffect(), types: Array(16).fill(0) }; return { x, take: (raw) => { const f = isFx(raw); if (f) putFx(x.effect, f, x.types); return !!f; } }; };
  return { ONE, GS, objects: [...ONE.def.objects, ...(insertion ? [effectPage] : [])], effectPage, partsMessages, partsSysex, drumsMessages, effectMessages, firstEffect, sendPart, everything, resetMessages, recognise, libraryItems, describe, isFx, demoEffect };
}
