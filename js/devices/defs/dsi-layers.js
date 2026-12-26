// The two layers of a program of the Prophet 12 and the Prophet Rev2: copy one to the other, swap them, and load one
// layer of a stored program into layer A or B. What moves is what each OS moves (docs/devices/dsi-prophet12.md,
// dsi-rev2.md): everything but the settings of the whole program (`keep`: words of a layer that stay). The Prophet 12
// can load a layer by NRPN too (500 / 501, not in its manual), but that writes over two characters of the name and
// loads twice, so both editors read the program and send the edit buffer.

/** size: the words of a layer; keep(word): stays; unit: its name; banks, count, place(bank, i): the stored programs.
 *  sequence: { copy(d, from), swap(d) } where the unit can also move the sequence alone. */
export function dsiLayers({ size, keep, unit, banks, count, place, sequence = null }) {
  const letter = (l) => (l ? 'B' : 'A');
  /** `d` with layer `from` of `source` in its layer `to`. */
  function placeLayer(d, to, source, from) {
    const next = Uint8Array.from(d);
    for (let w = 0; w < size; w++) if (!keep(w)) next[size * to + w] = source[size * from + w];
    return next;
  }
  const copyLayer = (d, from) => placeLayer(d, 1 - from, d, from);
  const swapLayers = (d) => placeLayer(placeLayer(d, 0, d, 1), 1, d, 0);
  /** The program goes into the editor and into the unit's edit buffer; nothing is stored. */
  function use(api, next, said) {
    api.setData(next);
    api.send(api.obj.sendAll.build(next, api.ctx));
    api.toast(said, 'good', 2500);
  }
  const NOTE = `The name goes with the layer. This changes the edit buffer of the ${unit}, not a stored program.`;
  const choice = (key, label, value, list) => ({ key, label, type: 'select', value, options: list.map(([v, l]) => ({ value: String(v), label: l })) });
  const programs = (api) => banks.flatMap(([b]) => Array.from({ length: count }, (_, i) => {
    const name = api.g?.slotNames?.[api.obj.key]?.get(`${b}:${i}`);
    return [b * count + i, `${place(b, i)}${name ? `  ${name}` : ''}`];
  }));
  const actions = [
    { label: 'Copy or swap layers', title: `Copies layer A to B or B to A, or swaps them${sequence ? '; the whole layer or its sequence only' : ''}`,
      async run(api) {
        const r = await api.form('Copy or swap layers', [choice('do', 'Do', 'ab', [['ab', 'Copy layer A to B'], ['ba', 'Copy layer B to A'], ['swap', 'Swap A and B'],
          ...(sequence ? [['sab', 'Copy the sequence of A to B'], ['sba', 'Copy the sequence of B to A'], ['sswap', 'Swap the sequences']] : [])])], 'OK', NOTE);
        if (!r) return;
        if (r.do === 'sswap') { use(api, sequence.swap(api.data), 'Sequences swapped'); return; }
        if (r.do[0] === 's' && r.do !== 'swap') { const from = r.do === 'sab' ? 0 : 1; use(api, sequence.copy(api.data, from), `Sequence of ${letter(from)} copied to ${letter(1 - from)}`); return; }
        if (r.do === 'swap') use(api, swapLayers(api.data), 'Layers swapped');
        else use(api, copyLayer(api.data, r.do === 'ab' ? 0 : 1), r.do === 'ab' ? 'Layer A copied to B' : 'Layer B copied to A');
      } },
    { label: 'Load a layer', title: 'Puts one layer of a stored program into layer A or B', needs: 'reply',
      async run(api) {
        if (api.needsConnection && !api.needsConnection({ both: true, what: 'Load a layer' })) return;
        const AB = [[0, 'Layer A'], [1, 'Layer B']];
        const r = await api.form('Load a layer', [choice('program', 'Program', '0', programs(api)), choice('from', 'Its layer', '0', AB), choice('to', 'Into', '1', AB)], 'Load', NOTE);
        if (!r) return;
        const b = Math.floor(Number(r.program) / count), i = Number(r.program) % count, from = Number(r.from), to = Number(r.to);
        const source = await api.obj.slots.fetch(api, b, i);
        use(api, placeLayer(api.data, to, source, from), `Layer ${letter(from)} of ${place(b, i)} loaded into layer ${letter(to)}`);
      } },
  ];
  return { placeLayer, copyLayer, swapLayers, sequence, actions };
}
