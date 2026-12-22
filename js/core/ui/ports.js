// MIDI port picker used on every device's connection page.

import { h, clear, shortNote } from './dom.js';

const WINDOWS = () => /Windows|Win32|Win64/i.test(globalThis.navigator?.userAgent || globalThis.navigator?.platform || '');

/**
 * Why a port can be missing (row 78: the microX's USB ports were not in the list while Windows had them). MIDIMaster
 * lists every port the browser gives it. Chrome on Windows (Electron too: the same Chromium) opens every port when a
 * page first asks for MIDI; a port another program holds then (a script, a DAW, MIDI-OX, a second browser) fails to
 * open, is marked disconnected and left out of the list, and stays out after that program lets it go. Chrome tries it
 * again only when the device list changes (a replug), or when its MIDI starts again: that happens when the last page
 * using MIDI closes, so a reload brings the port back when no other tab uses MIDI. Refresh asks the same running MIDI.
 */
export const MISSING_PORT_HELP = 'Windows gives a MIDI port to one program at a time. A port another program (a DAW, MIDI-OX, a script, '
  + 'another browser) held when this browser started MIDI stays out of the list, even after that program closes. Close that '
  + 'program, then Reload with every other MIDIMaster tab closed, or replug the USB cable. Refresh does not bring it back.';

/** A Reload button: the browser's MIDI starts again (and opens every port again) when no other page uses it. */
export const reloadButton = () => (typeof location === 'undefined' || !location.reload ? null
  : h('button.btn.small', { type: 'button', title: 'Reload MIDIMaster: the browser opens every MIDI port again (with no other MIDIMaster tab open)', onclick: () => location.reload() }, 'Reload'));

/** The note when no listed port matches the device's own (USB) port names, or null. expect: {input, output} regexes. */
export function missingPortNote(expect, { inputs = [], outputs = [] } = {}, label = 'the device') {
  if (!expect || (!expect.input && !expect.output)) return null;
  const has = (list, re) => !re || list.some((p) => re.test(p.name || ''));
  if (has(inputs, expect.input) && has(outputs, expect.output)) return null;
  if (!WINDOWS()) return shortNote(`No USB port of ${label} is listed. Check the cable and that it is on, then press Refresh.`);
  return h('div.row.port-missing-row', shortNote(`No USB port of ${label} is listed: busy in another program? ${MISSING_PORT_HELP}`), reloadButton());
}

/**
 * opts: {transport, input, output, onChange({input, output}) names, onEnable(), label, expect}
 * Shows input/output selects for the shared Web MIDI transport. expect: the device's own port names ({input, output}
 * regexes, def.ports): when none is listed, a note says why a port can be missing.
 */
export function portPicker({ transport, input = '', output = '', onChange, onEnable, label = 'the device', expect = null }) {
  const inSel = h('select', { onchange: () => apply() });
  const outSel = h('select', { onchange: () => apply() });
  const wrap = h('div.col');
  const status = h('div.small.muted');
  const missing = h('div.port-missing');

  function fill() {
    const { inputs, outputs } = transport.ports();
    clear(inSel).append(h('option', { value: '' }, '(none)'), ...inputs.map((p) => h('option', { value: p.name }, p.name)));
    clear(outSel).append(h('option', { value: '' }, '(none)'), ...outputs.map((p) => h('option', { value: p.name }, p.name)));
    inSel.value = transport.input?.name || input || '';
    outSel.value = transport.output?.name || output || '';
    status.textContent = inputs.length + outputs.length ? '' : 'No MIDI ports found. Connect your interface and press Refresh.';
    clear(missing).append(missingPortNote(expect, { inputs, outputs }, label) || '');
  }

  function apply() {
    const { inputs, outputs } = transport.ports();
    const i = inputs.find((p) => p.name === inSel.value);
    const o = outputs.find((p) => p.name === outSel.value);
    transport.open(i?.id, o?.id);
    onChange?.({ input: inSel.value, output: outSel.value });
  }

  async function enable() {
    try {
      await onEnable?.();
      if (!transport.access && transport.init) await transport.init();
      render();
    } catch (err) { status.textContent = err.message; }
  }

  function render() {
    clear(wrap);
    if (!transport.supported) {
      wrap.append(h('div.notice.bad', 'This browser has no Web MIDI. Use Google Chrome or Microsoft Edge, and open MIDIMaster from http://localhost (run start.bat).'));
      return;
    }
    if (!transport.access) {
      wrap.append(h('div.row', h('button.btn.primary', { onclick: enable }, 'Enable MIDI'),
        h('span.small.muted', 'The browser asks for permission to use MIDI with SysEx.')), status);
      return;
    }
    fill();
    wrap.append(
      h('div.row',
        h('label.field', `Input (from ${label})`, inSel),
        h('label.field', `Output (to ${label})`, outSel),
        h('button.btn', { onclick: async () => { if (transport.init) await transport.init(); fill(); } }, 'Refresh')),
      status, missing);
  }

  render();
  const off = transport.on?.('ports', () => { if (transport.access) fill(); });
  wrap.destroy = () => off?.();
  return wrap;
}
