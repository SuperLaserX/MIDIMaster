// Connection page of a generic device: logo, facts from the firmware catalog, ports,
// MIDI channel, SysEx device ID and an identity request.
// A definition's `credits` (a line or a list of lines) shows as a box under its status: thanks to the makers of
// other editors whose ideas it adopted.
// A definition's `unitSetup` (documented in ../unit-setup.js) shows as the box "Set on the unit first" beside the ports:
// the settings the editor needs that only the unit's own panel can make.
// A definition's `speedTest` (documented in ../speedtest.js) lets the MIDI speed card measure a device that has no edit
// buffer the standard test can use: a safe target to write, a user slot (kept and put back), or requests only.

import { h, clear, toast, shortNote, badge, confirmDialog } from '../../../core/ui/dom.js';
import { icon } from '../../../core/ui/icons.js';
import { portPicker } from '../../../core/ui/ports.js';
import { describeUniversal, manufacturerName } from '../../../core/midi/describe.js';
import { deviceLogo, MIDI_LABEL } from '../../registry.js';
import { isFullEditor, firmwareHold } from '../../levels.js';
import { hardwareVerified, verifiedLine, VERIFIED_TAG } from '../../verified.js';
import { measureSpeed, speedPlan, planTitle, speedSummary, pendingBackup, putBackBackup, lowerFirst, SPEED_GAPS } from '../speedtest.js';
import { selfTestCard } from './selftest.js';
import { unitSetupBox, setupHint } from '../unit-setup.js';

const TYPE_NAMES = {
  syn: 'Synthesizer / sound module', smp: 'Sampler', drm: 'Drum machine', fx: 'Effects processor', seq: 'Sequencer',
  ctl: 'MIDI controller', if: 'MIDI interface / processor', mix: 'Mixer', gtr: 'Guitar or bass processor', pno: 'Piano / organ',
  arr: 'Arranger keyboard', rec: 'Recorder', voc: 'Vocal processor', cpu: 'Computer or card', data: 'Sound data', oth: 'Other',
};

const cardTitle = (name, text) => h('div.card-title', icon(name), h('h2', text));

export function introView(root, g) {
  const { entry, def, host } = g;
  const idOut = h('div.small.mono.muted');

  function showIdentity(raw) {
    if (def?.identity === false) return;
    const d = raw ? Uint8Array.from(raw) : null;
    clear(idOut).append(d ? (def?.describeIdentity?.(d) || describeUniversal(d, entry.sysex || '')) : `No identity reply. That is normal for most units made before about 1995.${setupHint(def)}`);
  }

  const chSel = h('select', { title: 'Used by the audition keyboard, the Controllers page and messages sent on a channel', onchange: () => { g.channel = Number(chSel.value); } },
    Array.from({ length: 16 }, (_, i) => h('option', { value: i, selected: i === g.channel }, `Channel ${i + 1}`)));
  const devId = h('input', { type: 'number', min: 0, max: 127, value: g.deviceId, title: 'The number the unit expects in its SysEx messages: often 0, 1 or 16. Some units call it the system channel.', onchange: () => { g.deviceId = Number(devId.value); } });
  const ports = portPicker({
    transport: g.transport,
    input: host.device.value.input,
    output: host.device.value.output,
    label: `the ${entry.model}`,
    // the device's own (USB) port names: a note says why one can be missing from the list (row 78)
    expect: def?.ports || null,
    onEnable: () => host.ensureMidi(),
    // choosing the ports connects as starting with remembered ports does: identity, then the
    // settings, edit buffers and memory names the definition reads (errors say what did not answer)
    onChange: (names) => { host.rememberPorts(names); g.renderStatus(); if (names.output) g.identify().then((r) => { showIdentity(r); g.loadStandard(); }); },
  });

  const sysexName = def?.noSysex ? 'none: it takes no SysEx' : entry.sysex ? `${manufacturerName(entry.sysex)} (${entry.sysex})` : 'unknown';
  // what this editor is: a badge and one line, the details behind "More"
  const hold = firmwareHold(entry.id);
  const level = def ? badge(isFullEditor(entry) ? 'Full editor' : hold ? 'Mapped' : 'Mapped from the firmware', isFullEditor(entry) ? 'live' : 'ram') : badge('Generic MIDI');
  // checked on a real unit (levels.js HARDWARE_VERIFIED): beside the editor status, who / when / how as its tooltip
  const verified = def && hardwareVerified(entry.id) ? badge(VERIFIED_TAG, 'ram', { title: verifiedLine(entry.id), appearance: 'accent' }) : null;
  const status = h('div.intro-status',
    verified ? h('div.row.intro-badges', level, verified) : level,
    // an editor on hold until the device's own firmware can be used (levels.js FIRMWARE_NEEDED)
    hold ? badge(hold.tag, 'warn') : null,
    hold ? h('div.small', hold.line) : null,
    def ? shortNote(def.coverage || 'Its SysEx parameters and dumps are on their own pages.', 'small')
      : h('div.small', `Programs, controllers, a SysEx Branch Library${entry.type === 'smp' ? ', Sample Dump transfers' : ''} and a SysEx console. Its own SysEx messages are not mapped yet.`));
  const facts = [
    ['Maker', entry.maker],
    ['Model', entry.model],
    ['Type', TYPE_NAMES[entry.type] || entry.type],
    ['MIDI', MIDI_LABEL[entry.midi] || entry.midi],
    ['SysEx ID', sysexName],
  ];

  // MIDI speed: the device's measured pace instead of DIN-MIDI defaults (speedtest.js). An editor without an edit
  // buffer the test can use measures by what its definition declares (def.speedTest, documented in speedtest.js): a
  // safe target to write, a user slot (kept and put back; asks first), or requests only.
  let redrawSpeed = () => {};
  function speedCard() {
    const box = h('div.col');
    const plan = speedPlan(def);
    const needs = plan?.needs;
    const draw = (extra = null) => {
      const saved = host.device.value.speed;
      const sp = g.measuredSpeed();
      const sum = speedSummary(sp);
      const kept = pendingBackup(g);
      const measured = sp ? `${new Date(sp.measured).toLocaleDateString()}${sp.port ? ` on ${sp.port}` : ''}` : '';
      clear(box).append(
        cardTitle('gauge-high', 'MIDI speed'),
        h('div.speed-line',
          h('b', `${g.client.s.minGap} ms`), h('span.small', 'between messages'),
          badge(sp ? `measured ${measured}` : 'default (DIN MIDI)', sp ? 'live' : '')),
        saved && !sp ? h('div.small.muted', `Measured on ${saved.port}, not this port.`) : null,
        sum ? h('div.small.muted', { title: sum.title }, sum.line) : null,
        // a slot test cut short: its copy is kept until it is back
        kept ? h('div.notice.warn.row', h('span.grow', `The last test did not put back ${kept.label}.`),
          h('button.btn.small', { disabled: !g.connected || g.demo, title: 'Store the copy that the test kept, then read it back to check', onclick: putBack }, 'Put it back')) : null,
        h('div.row',
          plan ? h('button.btn', {
            disabled: !g.connected || g.demo || !!g.cannot?.(needs),
            title: g.cannot?.(needs) || planTitle(plan),
            onclick: run,
          }, 'Measure speed') : h('span.small.muted', 'No edit buffer or request to measure with.'),
          saved ? h('button.btn', { title: 'Forget the measurement and use the DIN-MIDI defaults', onclick: () => { host.device.update({ speed: null }); g.client.setSettings(g.clientSettings()); draw(); } }, 'Use the defaults') : null),
        extra);
    };
    async function putBack() {
      const kept = pendingBackup(g);
      try {
        g.setBusy(1, `Putting back ${kept.label}`);
        const ok = await putBackBackup(g);
        toast(ok ? `${kept.label} is back as it was.` : `${kept.label} did not read back as the copy. The copy is kept.`, ok ? 'good' : 'warn', 6000);
      } catch (err) { g.error(err, 'Put it back'); } finally { g.setBusy(0); draw(); }
    }
    async function run() {
      if (plan.method === 'slot' && !(await confirmDialog('Measure speed', `The test changes ${plan.label} on the ${entry.model}. First it reads it and keeps a copy. After the test it stores the copy again and reads it back to check.`, 'Measure'))) return;
      const msg = h('div.small.mono');
      draw(msg);
      try {
        g.setBusy(1, 'Measuring MIDI speed');
        const r = await measureSpeed(g, { onProgress: (t) => { msg.textContent = t; } });
        const runs = r.runs.map((x) => `${x.timed ? 'timed ' : ''}${x.bulk ? 'whole ' : ''}${x.gap} ms: ${x.ok}/${x.total}${x.noAnswer ? ' (no answer)' : ''}`).join(', ');
        // "the kit", "program 99" (a user slot)
        const what = `${r.slot ? '' : 'the '}${lowerFirst(r.object)}`;
        const back = r.method === 'read' ? '' : r.restored ? ` ${what.charAt(0).toUpperCase()}${what.slice(1)} is back as it was.` : ` Check ${what}: it did not read back as before.`;
        // nothing to keep: changes lost at every gap (a read-only test keeps a reply speed on its own)
        if (r.sendGap === null && (r.method !== 'read' || !r.receiveBps)) {
          const tried = r.runs.filter((x) => !x.timed);
          draw(h('div.notice.warn', { title: runs }, `${r.method === 'read' ? 'Some answers' : 'Some changes'} were lost even ${tried[tried.length - 1]?.gap ?? SPEED_GAPS[SPEED_GAPS.length - 1]} ms apart, so the defaults stay.${back}`));
          return;
        }
        host.device.update({ speed: { sendGap: r.sendGap, receiveBps: r.receiveBps, sendBps: r.sendBps, bulkGap: r.bulkGap, intakeBps: r.intakeBps, method: r.method, measured: Date.now(), object: r.object, port: g.transport.output?.name || '' } });
        g.client.setSettings(g.clientSettings());
        const details = `${r.method === 'read' ? `${r.probe ? `${r.probe}s` : 'Requests'}` : `${r.params} changes`} per burst: ${runs}.${r.bytes ? ` Replies: ${r.bytes} bytes in ${r.seconds.toFixed(2)} s.` : ''}${r.diff.length ? ` Bytes ${r.diff.slice(0, 8).join(', ')} are kept by the ${entry.model} itself.` : ''}`;
        draw(h('div.small', { title: details }, `Done.${back}`));
        toast(`${entry.model}: ${g.client.s.minGap} ms between messages from now on`, 'good');
      } catch (err) { g.error(err, 'Measure speed'); draw(); } finally { g.setBusy(0); }
    }
    draw();
    redrawSpeed = () => draw();
    return h('div.card.col', box);
  }

  const tests = selfTestCard(g); // editors not checked on the hardware: tests whose report goes to the author
  root.append(
    h('div.intro',
      h('div.intro-logo', h('pre.ascii-logo', deviceLogo(entry))),
      h('div.col.intro-text',
        h('div.eyebrow', entry.maker),
        h('h1', entry.title.startsWith(`${entry.maker} `) ? entry.title.slice(entry.maker.length + 1) : entry.title),
        status,
        def?.credits ? h('div.notice.credits', [].concat(def.credits).map((t) => h('div', t))) : null,
        g.demo ? h('div.notice', 'Demo mode: a simulated unit answers.') : null)),
    h('div.grid.cols-2',
      h('div.card.col',
        cardTitle('plug', 'MIDI ports'),
        ports,
        h('div.row',
          h('label.field', 'MIDI channel', chSel),
          // def.deviceId / def.identity: false: the unit's messages carry no device ID; it answers no identity request
          def?.deviceId === false ? null : h('label.field', 'SysEx device ID', devId),
          def?.identity === false ? null : h('button.btn', { onclick: async () => { if (!g.connected) await g.connect(); showIdentity(await g.identify()); } }, 'Identity request')),
        idOut,
        ...(def?.connectOptions || []).map((o) => {
          const box = h('input', {
            type: 'checkbox', checked: host.device.value[o.key] ?? o.default ?? false,
            onchange: () => host.device.update({ [o.key]: box.checked }),
          });
          return h('label.row.check', { title: o.help || '' }, box, h('span', o.label));
        })),
      unitSetupBox(def),
      h('div.card.col',
        cardTitle('microchip', 'Device'),
        h('dl.facts', facts.map(([k, v]) => [h('dt', k), h('dd', v)])),
        h('details', h('summary.small', 'Firmware'),
          h('div.small', `CPU: ${entry.cpu?.length ? entry.cpu.join(', ') : 'not detected'}`),
          h('ul.small', entry.archives.map((a) => h('li', a))),
          entry.strings?.length ? h('details', h('summary.small', 'Text found in the firmware'), h('pre.small.mono.wrap', entry.strings.join('\n'))) : null)),
      speedCard(),
      tests));

  if (g.identityReply) showIdentity(g.identityReply);
  const off = g.on('identity', showIdentity);
  const offPort = g.transport.on('connection', () => redrawSpeed()); // another port: its own speed
  if (!g.connected && host.device.value.output) g.connect().catch((err) => toast(err.message, 'warn'));
  return { destroy() { off(); offPort?.(); ports.destroy?.(); tests?.destroy?.(); } };
}
