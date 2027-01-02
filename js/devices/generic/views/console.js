// SysEx console: send any message, see every reply, decoded.

import { h, clear, confirmDialog } from '../../../core/ui/dom.js';
import { fieldError } from '../../../core/ui/states.js';
import { describeMessage } from '../../../core/midi/describe.js';
import { hex } from '../../../core/bits.js';

const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

/** True when a typed message needs a question first: a SysEx message that the editor does not know as a request or one of its own
 *  templates, on an editor without a list of dangerous messages (neverSend). Others can erase a memory or start an update. */
export function askBeforeSend(def, bytes, templates = [], ctx = {}) {
  if (bytes[0] !== 0xf0 || def?.neverSend) return false;
  if (bytes[1] === 0x7e && bytes[3] === 0x06 && bytes[4] === 0x01) return false;
  if (templates.some((t) => { try { return same([...t.bytes(ctx)], [...bytes]); } catch { return false; } })) return false;
  try { return !def?.isRequest?.(Uint8Array.from(bytes)); } catch { return true; }
}

export function consoleView(root, g) {
  const templates = [
    ...(g.def?.sendOnly ? [] : [{ label: 'Identity request (all devices)', bytes: () => [0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7] },
    { label: 'Identity request (device ID)', bytes: (c) => [0xf0, 0x7e, c.deviceId & 0x7f, 0x06, 0x01, 0xf7] }]),
    { label: 'GM System On', bytes: () => [0xf0, 0x7e, 0x7f, 0x09, 0x01, 0xf7] },
    ...(g.def?.requests || []).map((r) => ({ label: r.label, bytes: r.bytes })),
    ...(g.def?.templates || []),
  ];
  const sel = h('select', { onchange: () => { if (sel.value !== '') inp.value = hex(templates[Number(sel.value)].bytes(g.ctx)).toUpperCase(); } },
    h('option', { value: '' }, 'Templates...'), ...templates.map((t, i) => h('option', { value: String(i) }, t.label)));
  const inp = h('input', { type: 'text', class: 'mono', placeholder: 'F0 7E 7F 06 01 F7', 'aria-label': 'Bytes to send, in hex', style: { minWidth: 'min(420px, 100%)', flex: '1' }, oninput: () => fieldError(inp, wrong, null) });
  const wrong = h('div.field-error', { hidden: true }); // what is wrong with the text, under the field
  const out = h('div.log', { style: { height: '320px' } });
  const decode = g.host.shell.device?.instance?.decode;

  function line(dir, data) {
    const el = h('div.ln.' + dir, `${dir === 'out' ? '→' : '←'}  `, h('span.lname', describeMessage(data, decode)), h('div.small.mono.muted', hex(data.slice(0, 96)) + (data.length > 96 ? ' ...' : '')));
    out.append(el);
    out.scrollTop = out.scrollHeight;
  }

  async function send() {
    const words = inp.value.trim().split(/[\s,]+/).filter(Boolean);
    const bad = words.find((x) => !/^(0x)?[0-9a-f]{1,2}$/i.test(x));
    if (!words.length || bad !== undefined) {
      fieldError(inp, wrong, words.length ? `"${bad}" is not a hex byte. Write each byte as two characters, 0 to 9 and A to F, with a space between bytes.` : 'Type the bytes to send, in hex, with a space between bytes.');
      inp.focus?.();
      return;
    }
    fieldError(inp, wrong, null);
    const bytes = words.map((x) => parseInt(x, 16));
    const never = g.def?.neverSend?.(Uint8Array.from(bytes)); // (opt-in) messages a definition never lets out: a text why
    if (never) { g.error(new Error(`Not sent: ${never}.`), 'Console'); return; }
    if (askBeforeSend(g.def, bytes, templates, g.ctx) && !(await confirmDialog('Send this message?', `The editor does not know this message. Some messages erase the memory of the ${g.entry.model} or start a firmware update.`, 'Send', true))) return;
    try {
      if (bytes[0] === 0xf0) await g.client.send(Uint8Array.from(bytes)); else g.client.sendNow(bytes);
      line('out', Uint8Array.from(bytes));
    } catch (err) { g.error(err, 'Console'); }
  }

  const off = g.transport.on('sysex', (d) => line('in', d));
  const offMidi = g.transport.on('midi', (d) => line('in', d));
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') send(); });
  root.append(
    h('h1', 'SysEx Console'),
    h('div.sub', `Sends exactly the bytes you type to the ${g.entry.model}, throttled like every other SysEx message${g.def?.sendOnly ? '' : ', and shows everything that comes back'}.`),
    h('div.card.col', h('div.row', sel, inp, h('button.btn.primary', { onclick: send }, 'Send'), h('button.btn', { onclick: () => clear(out) }, 'Clear')), wrong),
    out);
  return { destroy() { off(); offMidi(); } };
}
