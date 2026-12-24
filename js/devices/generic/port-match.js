// The ports of a device that was never connected before, found by their names when MIDI starts (module.js start()):
// a unit on USB names its ports after itself. Only a clear case is taken: one output whose name carries this
// model's name (as the port scan reads names: ../identify.js byPortName, whole words, never the maker alone), with
// an input of the same name. Everything else is left to the person (the lists on the Connect page).

/** A port's name without the number some drivers add at the end ("microX 1" / "microX"); digits of the model's own name stay ("JP-8080"). */
const base = (name) => String(name || '').replace(/\s+\d+$/, '').trim();

/**
 * {input, output} (port names) for catalog entry `entry` among `ports` ({inputs, outputs}: [{name}]), or null when
 * no output or more than one names the model, when another model fits the name better, or when no input pairs
 * with the output.
 */
export async function portsByModel(entry, ports) {
  const outputs = ports?.outputs || [];
  const inputs = ports?.inputs || [];
  if (!entry?.id || !outputs.length || !inputs.length) return null;
  const { byPortName } = await import('../identify.js');
  const names = (name) => {
    const found = byPortName(name);
    return found.length > 0 && found.some((c) => c.entry.id === entry.id && c.score === found[0].score);
  };
  const mine = outputs.filter((o) => names(o.name));
  if (mine.length !== 1) return null;
  const out = mine[0].name;
  const inp = inputs.find((i) => i.name === out) || inputs.find((i) => base(i.name) === base(out) && names(i.name));
  return inp ? { input: inp.name, output: out } : null;
}
