// The sounds behind the tones of a Roland VR-760, VK-88, VK-8 or VK-8M: patches and rhythm sets of the XV family, block for block, in the memory of
// the parts. No manual names them; the operating systems read and write them over SysEx. docs/devices/roland-vr760.md
import { readText, readParam } from '../../core/model/memmap.js';
import { rq1, dt1, readBlock, intToAddr, addrToInt, parseDt1 } from '../../core/midi/roland.js';
import { byteName, charRange, paramChanges } from '../generic/namefield.js';
import { categoryFromRoland } from '../../core/mainlib/categories.js';
import { addUnit, waveParams, noteName, num3 } from './roland-xv-map.js';
import { xvBlocks, TONE_CARDS, ENVELOPES, NAME_HELP } from './roland-xv-build.js';
import { xvTranslator, setXvName } from './roland-xv-translate.js';
import { MFX_TYPES, CHORUS_TYPES, REVERB_TYPES } from './roland-xv-fw.js';
import { WAVES } from './roland-ckp-waves.js';
import { A, range } from './roland-ckp.js';

const KEYS = range(88, (i) => 21 + i), KINDS = { patch: 'Patch', rhythm: 'Rhythm set' };

/**
 * K: the unit's ckp(); id: of its tables; uid: the editor's id; places: {patch, rhythm: [{key, label, at: address, empty(read): a promise
 * of the reason why nothing is there, or of null, demo(mem): its name in the simulator, or null}]}; synth: {shared wave: a wave's name};
 * labels: {kind: name of its page}; cards: groupInfo of effect cards;
 * noFx: why the effects of the tones do not play.
 */
export function ckpTones({ K, N, id, uid, places, synth, note, labels = {}, cards = {}, noFx }) {
  const { MODEL } = K, NAMES = WAVES[id], effectsPlay = !noFx, FX_TAB = effectsPlay ? [{ key: 'mfx', label: 'Effects' }] : [];
  // the effects that this sound engine has: the XV-5050's up to 63. Two more, 64 and 65, belong to the pianos; higher numbers start nothing
  addUnit(id, { types: { mfx: MFX_TYPES.slice(0, 64), chorus: CHORUS_TYPES.slice(0, 3), reverb: REVERB_TYPES.slice(0, 5) } });
  const OPTIONS = [[0, 'OFF'], ...NAMES.map((s, i) => [i + 1, `${num3(i + 1)} ${s}`])], shared = waveParams({});
  const wave = {
    ...shared,
    wave: (label, back) => { const p = shared.wave(label, back); return { ...p, dynamic: (d, ctx, q) => { if (d[q.offset - back - 1] !== 0) return p.dynamic(d, ctx, q); const now = readParam(d, { offset: q.offset, nibbles: q.nibbles }); return { options: now <= NAMES.length ? OPTIONS : [...OPTIONS, [now, String(now)]] }; } }; },
  };
  const X = xvBlocks({ sysex: MODEL, model: id, caps: { wave }, bankOptions: () => [], programOptions: () => [] });
  const target = { patch: 0, rhythm: 0 }, placeOf = (kind) => places[kind][target[kind]];
  const effects = [['pMfx', 'x', 0x100, 'MFX'], ['pChorus', 'c', 0x200, 'Chorus'], ['pReverb', 'r', 0x300, 'Reverb']].map(([fw, key, address, group]) => ({ fw, key, address, group, section: effectsPlay ? 'mfx' : 'common' }));
  const at = (kind) => (a) => a + placeOf(kind).at; // the blocks are built at address 0
  const BUILT = {
    patch: X.build([{ fw: 'patch', key: 'p', address: 0, section: 'common' }, ...effects, { fw: 'tmt', key: 'm', address: 0x800, section: 'tmt' }, ...range(4, (n) => ({ fw: 'tone', key: `t${n}`, address: 0x1000 + n * 0x100, section: `t${n}` }))], at('patch')),
    rhythm: X.build([{ fw: 'rhythm', key: 'r', address: 0, section: 'common' }, ...effects.map((b) => ({ ...b, key: `f${b.key}` })), ...KEYS.map((k, i) => ({ fw: 'key', key: `k${k}`, address: 0x800 + i * 0x100, section: `k${k}` }))], at('rhythm')),
  };

  for (const b of Object.values(BUILT)) for (const p of b.params) {
    if (p.block === 'pReverb' || (!effectsPlay && /^p(Mfx|Chorus)$/.test(p.block))) p.hidden = true; // the unit plays the reverb (and the effects) of the registration
    else if (p.fx === 'mfx') p.dynamic = (d) => (d[p.offset] < 64 ? {} : { options: [...p.options, [d[p.offset], `${d[p.offset]} (effect of the pianos)`]] });
  }

  // ---------------------------------------------------------------- reading and writing
  function writeParts(kind, d, dev, base) {
    const built = BUILT[kind], inside = new Set(built.params.flatMap((p) => range((p.nibbles || 1) - 1, (i) => p.offset + i + 1)));
    return built.parts.flatMap((part) => {
      const end = part.offset + part.size, out = [];
      for (let from = part.offset; from < end;) { // never cut inside a value
        let next = Math.min(end, from + 128);
        while (next < end && inside.has(next)) next--;
        out.push(dt1(MODEL, dev, intToAddr(base + part.address + from - part.offset), Array.from(d.slice(from, next))));
        from = next;
      }
      return out;
    });
  }
  async function fetch(api, kind) {
    const place = placeOf(kind), read = (a, n) => readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(a), n), why = await place.empty?.(read);
    if (why) throw new Error(why);
    const out = X.defaults(BUILT[kind]);
    for (const p of BUILT[kind].parts) out.set(await read(place.at + p.address, p.size), p.offset);
    return out;
  }
  const last = (kind) => { const p = BUILT[kind].parts.at(-1); return p.address + p.size; };
  /** The sound an address belongs to: {object, base, key, label}. */
  function place(a) {
    for (const kind of Object.keys(KINDS)) for (const p of places[kind]) if (a >= p.at && a < p.at + last(kind)) return { object: kind, base: p.at, key: `${kind} ${p.key}`, label: `${KINDS[kind]}: ${p.label}` };
    return null;
  }
  function lay(kind, d, raw, base) {
    const p = parseDt1(raw, MODEL);
    if (!p?.ok) return false;
    const a = addrToInt(p.addr) - base;
    let hit = false;
    for (const part of BUILT[kind].parts) for (let i = Math.max(0, part.address - a); i < p.data.length && a + i < part.address + part.size; i++) { d[part.offset + a + i - part.address] = p.data[i]; hit = true; }
    return hit;
  }
  const fromSyx = (kind) => (msgs) => {
    const d = X.defaults(BUILT[kind]);
    let base = null;
    for (const m of msgs) {
      const p = parseDt1(m, MODEL), w = p?.ok && place(addrToInt(p.addr));
      if (w && w.object === kind && (base === null || w.base === base) && lay(kind, d, m, w.base)) base = w.base;
    }
    return base === null ? null : d;
  };
  const nameOf = (d) => readText(d, 0, 12);

  const waveName = (type, group, n) => (type === 0 && group === 1 ? NAMES[n - 1] ?? null : null);
  const TR = xvTranslator({ patch: BUILT.patch, performance: { params: [], parts: [] }, rhythm: BUILT.rhythm }, {
    id: uid, name: N, parts: [], family: 'roland-ckp', sameBlocks: true, waves: { id: 1, names: NAMES, synth, at: (i) => [0, 1, i + 1], nameOf: waveName }, ...(noFx ? { noFx } : {}),
  });
  const object = (kind) => ({
    key: kind, page: labels[kind] ?? KINDS[kind], label: labels[kind] ?? KINDS[kind], icon: kind === 'patch' ? '◆' : '▤', cols: 3,
    init: () => X.defaults(BUILT[kind]), params: BUILT[kind].params, size: BUILT[kind].size,
    receive: (raw, data) => { const d = Uint8Array.from(data); return lay(kind, d, raw, placeOf(kind).at) ? d : null; },
    sendAll: { label: `Send to ${N}`, memory: false, build: (d, ctx) => writeParts(kind, d, ctx.deviceId, placeOf(kind).at) },
    toSyx: (d, ctx) => writeParts(kind, d, ctx.deviceId, places[kind][0].at).flat(), fromSyx: fromSyx(kind), fetch: (api) => fetch(api, kind),
    name: nameOf, setName: setXvName, note,
    target: { label: 'Edit', title: kind === 'patch' ? 'The part whose tone you edit' : 'Where the rhythm set you edit plays', options: () => places[kind].map((p, i) => [String(i), p.label]), value: () => String(target[kind]), set: (v) => { target[kind] = Number(v); } },
  });
  const objects = [
    {
      ...object('patch'), category: (d) => categoryFromRoland(d[12]), setCategory: (d, c) => TR.setCategory(d, c), toCommon: (d) => TR.patchToCommon(d), fromCommon: (c, base) => TR.patchFromCommon(c, base),
      sections: [{ key: 'common', label: 'Common' }, { key: 'tmt', label: 'Tone mix' }, ...range(4, (n) => ({ key: `t${n}`, label: `Tone ${n + 1}` })), ...FX_TAB],
      groupInfo: { ...ENVELOPES, ...cards }, layout: X.cardOrder(BUILT.patch, TONE_CARDS), nameField: X.nameFieldOf(BUILT.patch),
    },
    {
      ...object('rhythm'), toCommon: (d) => TR.rhythmToCommon(d), fromCommon: (c, base) => TR.rhythmFromCommon(c, base),
      sections: [{ key: 'common', label: 'Common' }, ...FX_TAB, ...KEYS.map((k) => ({ key: `k${k}`, label: `Key ${k} ${noteName(k)}` }))], sectionLabel: 'Key',
      groupInfo: { ...ENVELOPES, ...cards }, layout: X.cardOrder(BUILT.rhythm, TONE_CARDS),
      nameField: [X.nameFieldOf(BUILT.rhythm), ...KEYS.map((k, i) => {
        const keys = BUILT.rhythm.params.filter((p) => p.section === `k${k}` && p.group === 'Name').map((p) => p.key);
        return { ...byteName({ at: BUILT.rhythm.parts[4 + i].offset, length: 12 }), chars: charRange(32, 126), help: NAME_HELP, label: 'Key name', section: `k${k}`, card: 'Name', keys, send: (d, ctx, before) => paramChanges(BUILT.rhythm, keys, d, ctx, before) };
      })],
    },
  ];

  /** In the simulator a part's sound is there while the part holds that kind of sound. */
  function simulate(mem) {
    const all = Object.keys(KINDS).flatMap((kind) => places[kind].map((p) => ({ kind, p, was: undefined })));
    return () => {
      for (const x of all) {
        const now = x.p.demo(mem);
        if (now === x.was) continue;
        x.was = now;
        const d = X.defaults(BUILT[x.kind]);
        if (now) for (let i = 0; i < 12; i++) d[i] = now.charCodeAt(i) || 32;
        for (const part of BUILT[x.kind].parts) for (let i = 0; i < part.size; i++) if (now === null) mem.delete(x.p.at + part.address + i); else mem.set(x.p.at + part.address + i, d[part.offset + i]);
      }
    };
  }
  return { objects: objects.filter((o) => places[o.key].length), BUILT, place, simulate, target, places, writeParts, nameOf, defaults: (kind) => X.defaults(BUILT[kind]), requests: (kind, i) => (ctx) => BUILT[kind].parts.map((p) => rq1(MODEL, ctx.deviceId, intToAddr(places[kind][i].at + p.address), p.size)), KEYS };
}
