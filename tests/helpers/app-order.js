// A change as the app makes it (js/devices/generic/module.js setParam, views/editor.js): the value is written, its message goes out, and only then
// the parameter's after() runs. A test that runs after() first hides a value that the page shows and the unit never got.
import { writeShown, readParam } from '../../js/core/model/memmap.js';
import { asList } from '../../js/devices/generic/objects.js';

/** Parameter p of object o set to v in d; send(message) for each message. False when nothing changed. */
export function change(o, p, v, d, ctx, send) {
  if (!writeShown(d, p, v, ctx)) return false;
  const now = readParam(d, p);
  for (const m of asList(p.send ? p.send(now, ctx, d) : o?.sendParam?.(p, now, d, ctx))) send(m);
  p.after?.(d, now, ctx);
  return true;
}
