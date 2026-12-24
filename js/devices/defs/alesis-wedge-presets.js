// Programs of the Wedge and the MIDIVerb 4 that are not the user's: a start for each configuration, the demo unit's programs, and
// the preset bank read from the unit (the editor holds only its names). The two share one software family.
import { nearestName } from './translate-helpers.js';
import { neutralIndex, varied } from './neutral-values.js';
import { needsUnit } from './unit-presets.js';

/** at: the first parameter byte, count: their number; the rest as the definition has it. */
export function wedgePresets({ unit, ALGORITHMS, PRESET_NAMES, paramInfo, setName, nameOf, SIZE, at, count, table, msg, is, op, decode }) {
  /** Neutral settings of configuration `cfg`: 250 ms, the taps one after another. */
  function start(cfg, name = 'Init') {
    const d = new Uint8Array(SIZE), a = ALGORITHMS[cfg];
    d[0] = a.pages[0].page * 4; d[1] = cfg; setName(d, name);
    for (let i = 0; i < count; i++) {
      const p = paramInfo(a, i), tap = p?.label.match(/^Time(\d)$/);
      if (!p) continue;
      const digit = { '100mS': 2, '10mS': 5, '1mS': 0 }[p.label];
      d[at + i] = Math.min(p.max, digit ?? (tap ? Math.round((p.max * tap[1]) / 6) : neutralIndex(`${p.label} ${p.long}`, p.texts.slice(0, p.max + 1))));
    }
    return d;
  }
  /** Demo programs: named, the configuration by the words of the name, settings of our own. */
  function demo(name, n) {
    const k = nearestName(name, ALGORITHMS.map((a) => a.name)), d = start(k >= 0 ? k : (n * 5) % ALGORITHMS.length, name);
    for (let i = 0; i < count; i++) { const p = paramInfo(ALGORITHMS[d[1]], i); if (p && p.max > 20) d[at + i] = varied(d[at + i], p.max, n + i); }
    return d;
  }
  /**
   * Preset n, by recalling it into the edit buffer. The unit follows a program change with PChg On, or through its program change
   * table (tbL, as a reset leaves it): the table's entry n points to preset n for the moment. The edit position tells whether it
   * did: a recall sets it to 0, so another one goes out first.
   */
  async function read(api, n) {
    needsUnit(api, unit);
    const ask = (code, o) => api.request(msg.request(api.ctx, code), (r) => is(r) && op(r) === o, (r) => r);
    const edit = async () => decode(await ask(0x42, 2), 7);
    const before = await edit(), raw = await ask(0x41, 1), sys = new Uint8Array(table + 128);
    for (let k = 0; k < 128; k++) sys[table + k] = (raw[7 + 2 * k] << 4) | raw[8 + 2 * k];
    const moved = Uint8Array.from(before), turned = Uint8Array.from(sys), other = [1, 2, 3, 4, 5].find((i) => paramInfo(ALGORITHMS[before[1]], i));
    moved[0] = other; turned[table + n] = n;
    const swap = sys[table + n] !== n;
    if (swap) api.send(msg.table(api.ctx, turned));
    let d;
    try {
      const ch = (api.ctx?.channel ?? 0) & 15;
      api.send([msg.edit(api.ctx, moved), [0xb0 | ch, 0, 0], [0xc0 | ch, n]]);
      d = await edit();
    } finally { if (swap) api.send(msg.table(api.ctx, sys)); }
    if (d[0] !== 0 || nameOf(d) !== PRESET_NAMES[n]) {
      api.send(msg.edit(api.ctx, before));
      throw new Error(`The ${unit} did not select the preset. Set PChg to On on its Util MIDI page, and its MIDI channel to the one of the editor.`);
    }
    return d;
  }
  return { start, demo, read, note: `Edit reads the preset from the unit, which has to be connected. The ${unit} selects it for that, so store your changes first. ` };
}
