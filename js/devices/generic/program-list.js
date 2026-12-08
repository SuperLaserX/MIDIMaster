// A parameter that picks a stored sound (a program, patch, voice, performance...) is a list of the device's numbers
// and names, never a knob (the user, 2026-12-08: "Program should be a dropdown list of patch names and numbers, not
// knobs. This needs to be the standard across all devices"). tests/program-lists.test.js holds every definition to it.
//
//   { ...param, ...programList({ object: 'program', count: 100 }) }
//
// gives the parameter `options` (the numbers, so it is a list before any name is known) and `dynamic` (the numbers
// with the names the editor has read for `object`'s slots: ctx.names[object], keyed 'bank:slot'). An object that
// shows such a list should name the source object in `namesFrom`, so its page redraws when names arrive.
//   values    the stored values in list order (default 0 .. count - 1)
//   label(v)  the number as the device shows it (default two digits)
//   slot(v)   where value v is in the slots: [bank, index] (default [bank, v]); null for a value with no slot
//   bank      the slot bank of the default slot()

const two = (v) => String(v).padStart(2, '0');

export function programChoices(ctx, { object = 'program', count = 128, values = null, label = two, slot = null, bank = 0, names = null } = {}) {
  const list = values ?? Array.from({ length: count }, (_, i) => i);
  const map = names ?? ctx?.names?.[object];
  return list.map((v) => {
    const at = slot ? slot(v) : [bank, v];
    const name = at && map?.get?.(`${at[0]}:${at[1]}`);
    return [v, name ? `${label(v)} ${String(name).trim()}` : label(v)];
  });
}

/** `options` and `dynamic` for a parameter that picks a stored sound (see the header). */
export function programList(opts = {}) {
  return {
    options: programChoices(null, opts),
    dynamic: (d, ctx) => ({ options: programChoices(ctx, { ...opts, ...(typeof opts.bankOf === 'function' ? { bank: opts.bankOf(d) } : {}) }) }),
  };
}
