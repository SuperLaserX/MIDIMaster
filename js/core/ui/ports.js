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
export const MISSING_PORT_HELP = 'The browser looks for MIDI units when its MIDI starts. It can miss a unit that you connect or switch on '
  + 'later (the USB drivers of some makers). Rescan ports starts the search again: every MIDIMaster tab reloads for a moment. '
  + 'If the port is still missing, another page or program that uses MIDI (a web synth, a DAW, MIDI-OX) holds the port '
  + 'or keeps the MIDI of the browser running. Close it, then click Rescan ports again.';

/** The same with native MIDI (core/midi/native.js): the list is the system's own. */
export const MISSING_PORT_HELP_NATIVE = 'Check its cable, power and driver, then click Rescan ports.';
export const missingPortHelp = (transport) => (transport?.native ? MISSING_PORT_HELP_NATIVE : MISSING_PORT_HELP);

/**
 * The Rescan ports button: the transport's own re-scan where it has one (native MIDI, queue row 79), else every
 * MIDIMaster tab leaves MIDI for a moment so the browser scans again (core/midi/rescan.js).
 */
export const rescanButton = ({ transport = null, small = true } = {}) => h(small ? 'button.btn.small' : 'button.btn', {
  type: 'button',
  title: `Look for MIDI units again: for a unit that you connected or switched on after MIDIMaster opened.${transport?.native ? '' : ' Every MIDIMaster tab reloads for a moment.'}`,
  onclick: async (ev) => {
    const btn = ev?.currentTarget;
    if (btn) btn.disabled = true;
    try {
      const r = await rescanPorts({ transport });
      if (!r.ok) toast(r.reason, 'warn', 8000);
      else if (r.how === 'native') { const p = transport.ports(); toast(`${p.inputs.length} inputs, ${p.outputs.length} outputs.`, 'good'); }
    } catch (err) { toast(`Rescan failed: ${err?.message || err}`, 'bad'); } finally { if (btn) btn.disabled = false; }
  },
}, 'Rescan ports');

/** What to say of the chosen ports when they do not work, or ''. */
export const linkText = (transport) => (transport?.link === 'lost' ? 'Reconnecting: the unit is switched off, or another program uses its port.'
  : transport?.link === 'missing' ? 'The unit is not connected. MIDIMaster uses it again when it is back.' : '');

/** The note when no listed port matches the device's own (USB) port names, or null. expect: {input, output} regexes.
 *  button false: without its own Rescan ports button (the port lists have one beside them). */
export function missingPortNote(expect, { inputs = [], outputs = [] } = {}, label = 'the device', transport = null, { button = true } = {}) {
  if (!expect || (!expect.input && !expect.output)) return null;
  const has = (list, re) => !re || list.some((p) => re.test(p.name || ''));
  if (has(inputs, expect.input) && has(outputs, expect.output)) return null;
  return h('div.row.port-missing-row', shortNote(`No USB port of ${label} is listed. ${missingPortHelp(transport)}`), button ? rescanButton({ transport }) : null);
}

/**
 * opts: {transport, input, output, onChange({input, output}) names, onEnable(), label, expect}
 * Shows input/output selects for the shared MIDI transport. expect: the device's own port names ({input, output}
 * regexes, def.ports): when none is listed, a note says why a port can be missing.
 */
export function portPicker({ transport, input = '', output = '', onChange, onEnable, label = 'the device', expect = null, outputOnly = false }) {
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
    status.textContent = inputs.length + outputs.length ? linkText(transport) : 'No MIDI ports found. Connect your interface, then click Rescan ports.';
    clear(missing).append(missingPortNote(expect, { inputs, outputs }, label, transport, { button: false }) || ''); // (one Rescan ports button: beside the lists)
  }

  function apply() {
    const { inputs, outputs } = transport.ports();
    const i = outputOnly ? null : inputs.find((p) => p.name === inSel.value);
    const o = outputs.find((p) => p.name === outSel.value);
    // what the person selected is what the lists show from now on ("(none)" too), not the names the page opened with
    input = inSel.value;
    output = outSel.value;
    transport.open(i?.id, o?.id);
    onChange?.(outputOnly ? { output: outSel.value } : { input: inSel.value, output: outSel.value }); // (outputOnly: the input chosen before stays remembered)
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
      wrap.append(h('div.notice.bad', 'This browser has no Web MIDI. Use Google Chrome or Microsoft Edge, and open MIDIMaster from http://localhost (run start.bat). In other browsers, MIDIMaster can open the ports itself after you run "npm install" in its folder.'));
      return;
    }
    if (!transport.access) {
      wrap.append(h('div.row', h('button.btn.primary', { onclick: enable }, 'Enable MIDI'),
        transport.nativeLink ? null : h('span.small.muted', 'The browser asks for permission to use MIDI with SysEx.')), status);
      return;
    }
    fill();
    wrap.append(
      h('div.row',
        outputOnly ? null : h('label.field', `Input (from ${label})`, inSel),
        h('label.field', `Output (to ${label})`, outSel),
        rescanButton({ transport, small: false })),
      status, missing);
  }

  render();
  // native: found after the page opened; ready: MIDI started; connection: ports selected by something else than these
  // lists (the device's own choice when MIDI starts: generic/module.js start())
  const offs = [transport.on?.('link', () => { if (transport.access) status.textContent = linkText(transport); }), transport.on?.('ports', () => { if (transport.access) fill(); }), transport.on?.('native', render), transport.on?.('ready', render),
    transport.on?.('connection', () => { if (transport.access && inSel.parentNode) { inSel.value = transport.input?.name || ''; outSel.value = transport.output?.name || ''; } })];
  wrap.destroy = () => offs.forEach((off) => off?.());
  return wrap;
}
