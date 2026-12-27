// The Yamaha reface units without memories, reface CS, CP and YC: their sound is the panel, one block at 30 00 00, live
// over MIDI. What the three editors and their simulators share. docs/devices/yamaha-reface-cs.md, yamaha-reface-cp.md,
// yamaha-reface-yc.md.

import * as R from './yamaha-reface-common.js';

const TONE = [0x30, 0, 0], SLIDERS = [0x0f, 0x01];
export const list = (names) => names.map((l, i) => [i, l]);
const rangeOf = (p) => (p.options ? [p.options[0][0], p.options[p.options.length - 1][0]] : [p.min, p.max]);

/**
 * A sound as bytes and messages. params: cc, the control change of a setting; steps: the first value of each position
 * after the first (without it the positions share 0-127); also: {another control change: its setting's key}.
 */
export function panelTone({ model, size, params, start, also = {} }) {
  const byKey = new Map(params.map((p) => [p.key, p])), byCc = new Map(params.filter((p) => p.cc).map((p) => [p.cc, p]));
  for (const [cc, key] of Object.entries(also)) byCc.set(Number(cc), byKey.get(key));
  const init = () => Uint8Array.from([...start, ...new Array(size - start.length).fill(0)]);
  const position = (p, v) => (p.steps ? p.steps.filter((s) => v >= s).length : p.max === 127 ? v : Math.floor((v * (rangeOf(p)[1] + 1)) / 128));
  const takes = (m) => (m.model === model && m.at[0] === 0x30 && (m.at[1] === 0 || (m.kind === 'bulk' && m.at[1] === 1)) ? m.at[2] : null);
  const legal = (d) => { for (const p of params) { const [lo, hi] = rangeOf(p), v = d[p.offset]; if (v < lo || v > hi) d[p.offset] = p.key === 'octave' ? 64 : Math.max(lo, Math.min(hi, v)); } return d; };
  return {
    model, size, params, init, rangeOf,
    /** A control change of the panel, as the unit reads one. */
    take(raw, d) {
      const p = byCc.get(raw[1]);
      if (!p) return false;
      const v = position(p, raw[2]);
      if (d[p.offset] === v) return false;
      d[p.offset] = v;
      return true;
    },
    /** The sound in a list of messages, or null: a sound is one block. */
    of(msgs) { const r = R.apply(msgs, init(), takes); return r.count ? legal(r.data) : null; },
    messages: (d, ctx) => R.wrap(model, R.EDIT, [[TONE, Array.from(d.slice(0, size))]], ctx),
  };
}

function libraryItems(tone, msgs) {
  const items = [];
  let tones = 0;
  for (const raw of msgs) {
    const m = R.parse(raw);
    if (R.isHead(m) || R.isFoot(m)) continue;
    if (m?.model === tone.model && m.kind === 'bulk' && m.at[0] === 0x30) { const data = tone.of([raw]); items.push({ key: `tone-${tones}`, label: tones ? `Sound ${tones + 1}` : 'Sound', name: '', object: 'tone', data, msgs: tone.messages(data, {}) }); tones++; } else if (m?.model === tone.model && m.at[0] === 0) items.push({ key: 'system', label: 'System', name: '', object: 'system', msgs: [raw] });
    else items.push({ key: `other-${items.length}`, label: 'Other message', name: '', object: null, msgs: [raw] });
  }
  return items;
}

/** A whole definition. more: what the sound's page adds (layout, groupInfo, the translators). */
export function panelDef({ name, tone, family, coverage, simulate, ...more }) {
  const M = tone.model;
  const read = async (api, place = R.EDIT) => { const d = tone.of(await R.readSound(api, M, place)); if (!d) throw new Error(`The ${name} sent no sound.`); return d; };
  const fromPanel = async (api) => { const d = await read(api, SLIDERS); api.send(tone.messages(d, api.ctx)); api.setData(d); };
  return {
    ...R.unitDef(M, family),
    coverage, simulate,
    unitSetup: [
      { name: 'MIDI control', value: 'on', where: 'hold the third white key from the left (E2) while you switch the unit on', need: 'the page to follow the panel of the unit.', more: 'Off as delivered. Edits from the computer work without it. You can also set it on the System page.' },
    ],
    status: R.followPanel('tone', tone.take),
    requests: [{ label: 'Sound', bytes: (ctx) => R.soundRequest(M, R.EDIT, ctx) }, { label: 'Slider positions', bytes: (ctx) => R.soundRequest(M, SLIDERS, ctx) }, { label: 'System', bytes: (ctx) => R.bulkRequest(M, R.SYSTEM_AT, ctx) }],
    fullDump: [
      { label: 'Sound', group: 'Sound', entry: 'Sound', seconds: 0.1, expect: 3, retry: 1, timeout: 1500, bytes: (ctx) => R.soundRequest(M, R.EDIT, ctx), accept: (raw) => { const m = R.parse(raw); return !!m?.ok && m.kind === 'bulk' && m.model === M && m.at[0] !== 0; } },
      R.systemStep(M),
    ],
    libraryItems: (msgs) => libraryItems(tone, msgs),
    objects: [
      {
        key: 'tone', page: 'Panel', icon: '◆', label: 'Sound', size: tone.size, autoLoad: true, cols: 3,
        init: tone.init, params: tone.params, fetch: (api) => read(api),
        sendParam: (p, v, _d, ctx) => R.change(M, [0x30, 0, p.offset], [v], ctx),
        note: `Live over MIDI. The ${name} keeps no sounds: save them in a file or in a library.`,
        sendAll: { label: `Send to ${name}`, title: 'Send the whole panel to the unit', memory: false, build: tone.messages },
        actions: [{ label: 'Use slider positions', title: 'Take the sound that the sliders and switches of the unit show now', run: fromPanel }],
        toSyx: (d, ctx) => tone.messages(d, ctx).flat(), fromSyx: tone.of,
        generator: { exclude: ['volume', 'octave'] },
        ...more,
      },
      R.systemObject(M, name),
    ],
  };
}
