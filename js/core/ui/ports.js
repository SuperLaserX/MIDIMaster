// MIDI port picker used on every device's connection page.

import { h, clear, shortNote, toast } from './dom.js';
import { rescanPorts } from '../midi/rescan.js';

/**
 * Why a port can be missing (row 78; found 2026-12-22): MIDIMaster lists every port the browser gives it, and a page
 * cannot make Chrome look for devices again. Chrome can miss a device that arrives after its MIDI started (the
 * microX, on Korg's own USB driver, never showed up in a Chrome running since before it was connected, power cycles
 * included); Refresh only re-read Chrome's own list and a reload starts the page again before Chrome lets its MIDI
 * go. Chrome stops its MIDI about a second after the last page using it leaves, and scans afresh when a page asks
 * again: Rescan ports (core/midi/rescan.js) does that with every MIDIMaster tab. Another site using MIDI keeps
 * Chrome's MIDI running.
 */
export const MISSING_PORT_HELP = 'The browser looks for MIDI devices when its MIDI starts and can miss one connected or switched on '
  + 'later (some makers\' USB drivers). Rescan ports starts it over: every MIDIMaster tab reloads for a moment. Still missing? '
  + 'Another page or program using MIDI (a web synth, a DAW, MIDI-OX) keeps the browser\'s MIDI running or holds the port: '
  + 'close it, then Rescan ports again.';

/**
 * The Rescan ports button: the transport's own re-scan where it has one (native MIDI, queue row 79), else every
 * MIDIMaster tab leaves MIDI for a moment so the browser scans again (core/midi/rescan.js).
 */
export const rescanButton = ({ transport = null, small = true } = {}) => h(small ? 'button.btn.small' : 'button.btn', {
  type: 'button',
  title: 'Look for MIDI devices again (a device connected or switched on after MIDIMaster opened). Every MIDIMaster tab reloads for a moment.',
  onclick: async (ev) => {
    const btn = ev?.currentTarget;
    if (btn) btn.disabled = true;
    try {
      const r = await rescanPorts({ transport });
      if (!r.ok) toast(r.reason, 'warn', 8000);
    } catch (err) { toast(`Rescan failed: ${err?.message || err}`, 'bad'); } finally { if (btn) btn.disabled = false; }
  },
}, 'Rescan ports');

/** The note when no listed port matches the device's own (USB) port names, or null. expect: {input, output} regexes. */
export function missingPortNote(expect, { inputs = [], outputs = [] } = {}, label = 'the device', transport = null) {
  if (!expect || (!expect.input && !expect.output)) return null;
  const has = (list, re) => !re || list.some((p) => re.test(p.name || ''));
  if (has(inputs, expect.input) && has(outputs, expect.output)) return null;
  return h('div.row.port-missing-row', shortNote(`No USB port of ${label} is listed. ${MISSING_PORT_HELP}`), rescanButton({ transport }));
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
    status.textContent = inputs.length + outputs.length ? '' : 'No MIDI ports found. Connect your interface, then Rescan ports.';
    clear(missing).append(missingPortNote(expect, { inputs, outputs }, label, transport) || '');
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
        rescanButton({ transport, small: false })),
      status, missing);
  }

  render();
  const off = transport.on?.('ports', () => { if (transport.access) fill(); });
  wrap.destroy = () => off?.();
  return wrap;
}
