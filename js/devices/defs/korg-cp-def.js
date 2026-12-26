// What the definitions of the Korg CommonProduct units share (modwave, wavestate, multi/poly): the layers' MIDI channels page and
// the files of the Branch Library and the Head Library.

import { isKorg } from './korg-cp-files.js';

const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** The layers' values on the MIDI channels page (views/multi.js), as hidden copies in sections chA, chB ... */
const GLOBAL_CH = -2;
const CHANNELS = [[GLOBAL_CH, 'Global'], [-1, 'None'], ...Array.from({ length: 16 }, (_, k) => [k, String(k + 1)])];
function layerCopies(obj, unit, layers) {
  const byKey = new Map(obj.params.map((p) => [p.key, p]));
  return layers.flatMap((L, i) => {
    const sec = `ch${L}`;
    const of = (k) => { const p = byKey.get(`Tr.${i}.IT.Co.${k}`); if (!p) throw new Error(`${unit}: no layer ${L} ${k}`); return p; };
    const base = { section: sec, group: `Layer ${L}`, hidden: true, gene: false, generator: false, unitPath: null, unitValue: null };
    // a value the sound does not hold (no layer track) is shown, not changed
    const copy = (short, q) => ({
      ...q, ...base, key: `${sec}.${short}`, meta: { alias: [q] },
      ...(q.dynamic ? { dynamic: (d, ctx) => { const v = q.dynamic(d, ctx); return v.hidden ? { ...v, hidden: false, readOnly: true } : v; } } : {}),
    });
    const ug = of('UGMC.Va');
    const mic = of('MIC.Va');
    const name = byKey.get(`L${L}.Na`) || byKey.get(`X${L}.Na`); // its program's name; the four-layer units' short codes for C and D are XC, XD
    if (!name) throw new Error(`${unit}: no program name of layer ${L}`);
    return [
      copy('on', of('ET2.Va')),
      {
        ...base, key: `${sec}.program`, label: 'Program', readOnly: true, options: [[0, '']],
        get: () => 0, set: (d) => d,
        dynamic: (d) => ({ options: [[0, String(name?.get(d) ?? '').trim() || '(no name)']] }),
        help: `The program layer ${L} plays: selected and edited on the Performance page.`, meta: { alias: [] },
      },
      {
        ...base, key: `${sec}.channel`, label: 'MIDI Channel', options: CHANNELS, min: GLOBAL_CH, max: 15,
        get: (d) => (ug.get(d) ? GLOBAL_CH : mic.get(d)),
        set: (d, v) => {
          if (v === GLOBAL_CH) { if (!ug.get(d)) ug.set(d, 1); return d; }
          if (ug.get(d)) ug.set(d, 0);
          if (mic.get(d) !== v) mic.set(d, v);
          return d;
        },
        help: `The MIDI channel layer ${L} takes notes on: Global is the ${unit}'s Global MIDI Channel (Use Global MIDI Channel On); None, no channel.`,
        meta: { alias: [ug, mic] },
      },
      copy('bottom', of('KZ.Ra3.Mi.Va')),
      copy('top', of('KZ.Ra3.Ma2.Va')),
      copy('damper', of('EMD.Va')),
      copy('other', of('EMOC.Va')),
    ];
  });
}
/** The MIDI channels page of a Performance object: a row for each layer. note: its line. */
export function layerChannels(perf, { unit, layers, note }) {
  perf.params.push(...layerCopies(perf, unit, layers));
  perf.multi = {
    page: 'MIDI channels', label: 'Layers', count: layers.length,
    section: (i) => `ch${layers[i]}`,
    partLabel: (i) => `Layer ${layers[i]}`,
    columns: [
      { label: 'On', params: ['Enable'], role: 'on' },
      { label: 'Program', params: ['Program'], role: 'patch' },
      { label: 'MIDI channel', params: ['MIDI Channel'], role: 'channel' },
      { label: 'Keys', params: ['Bottom Key', 'Top Key'] },
      { label: 'Damper', params: ['Enable Damper'] },
      { label: 'Other controllers', params: ['Enable Other Controllers'] },
    ],
    note,
  };
}

/** files: a createFiles result; soundsOf: the unit's; exts: a file name's ending taken off; own: the names whose sounds are read. */
export function soundFiles({ unit, files: F, soundsOf, exts, own }) {
  
  /** What a file holds, in words: "3 performances, 1 wavetable". */
  function contentsOf(bytes) {
    const items = F.itemsOf(bytes);
    if (!items.length) return null;
    const n = new Map();
    for (const x of items) n.set(x.sound?.label || x.type, (n.get(x.sound?.label || x.type) || 0) + 1);
    return { items, text: [...n].map(([k, c]) => plural(c, k.toLowerCase())).join(', ') };
  }
  function identify(kinds) {
    return (bytes, fileName = '') => {
      const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
      const f = F.readFile(b);
      const c = contentsOf(b);
      if (!f && !c) return null;
      if (f && kinds && !kinds.includes(f.kind)) return null;
      const one = c?.items.length === 1 ? F.infoOf(c.items[0].info)?.name?.trim() : '';
      return { name: String(fileName).replace(exts, '') || one || `${unit} file`, notes: c?.text || (f?.kind === 'Backup' ? 'settings only' : 'empty') };
    };
  }
  /** The performances and programs of a file as Head Library patches. */
  const filePatches = (bytes) => soundsOf(bytes).map((x, i) => ({ object: x.object, name: x.name, data: x.data, slot: String(i + 1).padStart(3, '0'), tags: [x.category].filter(Boolean) }));
  /** Head Library import: the performances and programs of any of the unit's files. */
  function readFile(name, bytes) {
    const b = bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes);
    if (!own.test(String(name?.name ?? name ?? '')) && !isKorg(b)) return null;
    let list = [];
    try { list = soundsOf(b); } catch { return null; }
    if (!list.length) return null;
    return list.map((x) => ({ object: x.object, data: x.data, label: x.object === 'perf' ? 'Performance' : 'Program', name: x.name }));
  }
  return { contentsOf, identify, filePatches, readFile };
}
