// Connection page of a generic device: logo, facts from the firmware catalog, ports,
// MIDI channel, SysEx device ID and an identity request.
// A definition's `credits` (a line, {text, link, href}, or a list of them) shows as a box under its status: thanks to the makers of
// other editors whose ideas it adopted.
// A definition's `unitSetup` (documented in ../unit-setup.js) shows as the box "Set on the unit first" beside the ports:
// the settings the editor needs that only the unit's own panel can make.
// A definition's `speedTest` (documented in ../speedtest.js) lets the MIDI speed card measure a device that has no edit
// buffer the standard test can use: a safe target to write, a user slot (kept and put back), or requests only.

import { showControl } from '../../../core/ui/found.js';
import { h, clear, toast, shortNote, badge, confirmDialog } from '../../../core/ui/dom.js';
import { icon } from '../../../core/ui/icons.js';
import { portPicker, rescanButton, missingPortHelp } from '../../../core/ui/ports.js';
import { describeUniversal, manufacturerName } from '../../../core/midi/describe.js';
import { deviceLogo, MIDI_LABEL, getDevice, loadDef } from '../../registry.js';
import { isFullEditor, firmwareHold } from '../../levels.js';
import { hardwareVerified, verifiedLine, VERIFIED_TAG } from '../../verified.js';
import { enginesOf } from '../../engines.js';
import { measureSpeed, speedPlan, planTitle, speedSummary, pendingBackup, putBackBackup, lowerFirst, SPEED_GAPS } from '../speedtest.js';
import { selfTestCard } from './selftest.js';
import { unitSetupBox, setupHint, setupItems, SETUP_TITLE } from '../unit-setup.js';
import { fullDumpSteps } from '../fulldump.js';
import { findDevice, canFindDevice } from '../../identify.js';

const TYPE_NAMES = {
  syn: 'Synthesizer / sound module', smp: 'Sampler', drm: 'Drum machine', fx: 'Effects processor', seq: 'Sequencer',
  ctl: 'MIDI controller', if: 'MIDI interface / processor', mix: 'Mixer', gtr: 'Guitar or bass processor', pno: 'Piano / organ',
  arr: 'Arranger keyboard', rec: 'Recorder', voc: 'Vocal processor', cpu: 'Computer or card', data: 'Sound data', oth: 'Other',
};

const cardTitle = (name, text) => h('div.card-title', icon(name), h('h2', text));

export function introView(root, g, params = {}) {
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
    expect: g.demo ? null : def?.ports || null, // (demo mode: a simulated unit is connected, no port is missing)
    onEnable: () => host.ensureMidi(),
    outputOnly: !!def?.sendOnly,
    // choosing the ports connects as starting with remembered ports does: identity, then the
    // settings, edit buffers and memory names the definition reads (errors say what did not answer)
    onChange: (names) => { host.rememberPorts(names); g.renderStatus(); if (names.output) g.identify().then((r) => { showIdentity(r); g.loadStandard(); }); },
  });

  // Connected: the next step is named. It is the page the device showed last, else its first page after this one.
  const nextBox = h('div.row.intro-next');
  function showNext() {
    clear(nextBox);
    const pages = g.pages || [];
    if (!g.connected || pages.length < 2) return;
    const last = host.device.value.lastWorkPage;
    const page = pages.find((x, i) => i > 0 && x.key === last) || pages[1];
    nextBox.append(
      h('span.small', g.identityReply ? 'Connected: the unit answers.' : 'Ports selected.'),
      h('button.btn.primary', { title: `Go to the ${page.label} page`, onclick: () => g.nav(page.key) }, `Open ${page.label}`));
  }

  // "Find the [model]": this editor's identity request and read request go to each listed port (reads only, the same
  // messages as the scan of the device list). An answer selects both ports, and the SysEx device ID when the unit names
  // another one and answers with it. No answer: what to check, at the place of the failure.
  const canFind = !g.demo && !def?.sendOnly && g.transport?.supported !== false && canFindDevice(entry, def); // not where the browser has no MIDI at all
  const findOut = h('div.col.intro-find');
  let finding = null;
  const findLabel = `Find the ${entry.model}`;
  const findBtn = canFind ? h('button.btn', { title: `Ask each MIDI port for the ${entry.model}. Only read requests are sent.`, onclick: () => findUnit().catch((err) => g.error(err, findLabel)) }, findLabel) : null;
  async function findUnit() {
    if (finding) { finding.stop = true; return; }
    finding = { stop: false };
    let r = null;
    const line = h('div.small.muted', { role: 'status' });
    try {
      if (!g.transport.access) { await host.ensureMidi(); if (!g.transport.access && g.transport.init) await g.transport.init(); }
      const access = g.transport.access;
      if (!access?.outputs) { toast('MIDI is off. Click Enable MIDI first.', 'warn'); return; }
      findBtn.textContent = 'Stop';
      clear(findOut).append(line);
      g.setBusy(1, `Looking for the ${entry.model}`);
      r = await findDevice(access, entry, def, { at: { channel: g.channel, deviceId: g.deviceId }, onProgress: (t) => { line.textContent = `Asking port ${t}`; }, shouldStop: () => finding.stop });
    } finally { g.setBusy(0); finding = null; findBtn.textContent = findLabel; }
    clear(findOut);
    if (r.found) {
      const { inputs, outputs } = g.transport.ports();
      g.transport.open(inputs.find((p) => p.name === r.found.input)?.id, outputs.find((p) => p.name === r.found.output)?.id);
      host.rememberPorts({ input: r.found.input || '', output: r.found.output });
      if (r.found.deviceId !== undefined) { g.deviceId = r.found.deviceId; devId.value = r.found.deviceId; }
      g.renderStatus();
      findOut.append(h('div.small.c-good', { role: 'status' }, `Found on ${r.found.output}${r.found.deviceId !== undefined ? `, device ID ${r.found.deviceId}` : ''}.`));
      g.identify().then((raw) => { showIdentity(raw); g.loadStandard(); });
      return;
    }
    if (r.stopped) return;
    const required = setupItems(def).filter((x) => x.required);
    findOut.append(h('div.notice.warn.col', { role: 'status' },
      h('b', r.tried.length ? `No answer from the ${entry.model} on ${r.tried.length} port${r.tried.length === 1 ? '' : 's'}.` : 'No MIDI output is listed.'),
      h('ul.small',
        required.length ? h('li', `Set on the unit (see "${SETUP_TITLE}"): `, required.map((x, i) => [i ? '; ' : '', h('b', x.name), ` ${x.value}`]), '.') : null,
        h('li', 'Connect MIDI OUT of the unit to MIDI IN of the interface, and MIDI IN of the unit to MIDI OUT of the interface.'),
        r.busy.length ? h('li', `Another program holds ${r.busy.join(', ')}. Close it.`) : null,
        h('li', shortNote(missingPortHelp(g.transport), 'small')),
        def.identity === false ? h('li', `The ${entry.model} answers no identity request. Select its ports in the lists.`) : null),
      h('div.row', rescanButton({ transport: g.transport }))));
  }

  // The first good connection of a device: one line offers the backup (the Complete dump dialog of the Branch Library;
  // nothing is sent before Start). It goes when a complete dump was saved, or when the person hides it. Not for a
  // simulated unit: its answer would count for the real one.
  const backupBox = h('div.notice.row.intro-backup', { hidden: true });
  function showBackup() {
    const can = !!def && !g.demo && g.connected && !host.device.value.backupOffer && !g.job && g.pages?.some((x) => x.key === 'librarian')
      && !!(fullDumpSteps(def) || def.panelDump || typeof def.completeDump === 'function');
    backupBox.hidden = !can;
    clear(backupBox);
    if (!can) return;
    backupBox.append(
      h('span.grow', `Back up the ${entry.model} first: a complete dump reads its memory into the Branch Library.`),
      h('button.btn.small.primary', {
        title: fullDumpSteps(def) || typeof def.completeDump === 'function' ? 'Open the Complete dump dialog. Nothing is sent before Start.' : `Record a complete dump that you start on the ${entry.model}. Nothing is sent.`,
        onclick: () => g.nav('librarian', { dump: true }),
      }, 'Back up...'),
      h('button.btn.small', { title: `Do not show this line again for the ${entry.model}`, onclick: () => { host.device.update({ backupOffer: 'hidden' }); showBackup(); } }, 'Hide'));
  }

  const sysexName = def?.noSysex ? 'none: it takes no SysEx' : entry.sysex ? `${manufacturerName(entry.sysex)} (${entry.sysex})` : 'unknown';
  // what this editor is: a badge and one line, the details behind "More"
  const hold = firmwareHold(entry.id);
  const level = def ? badge(isFullEditor(entry) ? 'Full editor' : hold ? 'Mapped' : def.fromDocs ? 'Mapped from its documents' : 'Mapped from the firmware', isFullEditor(entry) ? 'live' : 'ram') : badge('Generic MIDI');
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
    if (def?.sendOnly) return null; // (nothing comes back that could be measured)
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
          h('span', { title: sp ? null : 'The default is slow enough for a MIDI cable (5-pin DIN). USB is often faster.' }, badge(sp ? `measured ${measured}` : def?.ownTiming && Number.isFinite(host.device.value.timing?.gap) ? 'set here' : 'default', sp ? 'live' : ''))),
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
          }, 'Measure speed') : def?.ownTiming ? ownTiming(draw) : h('span.small.muted', 'No edit buffer or request to measure with.'),
          saved ? h('button.btn', { title: 'Forget the measurement and use the default speed', onclick: () => { host.device.update({ speed: null }); g.client.setSettings(g.clientSettings()); draw(); } }, 'Use the defaults') : null),
        extra);
    };
    // def.ownTiming: {gap, note}: a unit that can stall, so its pace is set by hand (kept as the device's `timing`)
    function ownTiming(redraw) {
      const own = host.device.value.timing || {};
      const box = (key, label, value, min, max, step, title) => {
        const el = h('input', { type: 'number', min, max, step, value, disabled: g.demo, onchange: () => {
          host.device.update({ timing: { ...own, [key]: Math.max(min, Math.min(max, Math.round(Number(el.value) || 0))) } });
          g.client.setSettings(g.clientSettings()); redraw();
        } });
        return h('label.field', { title }, label, el);
      };
      return [
        box('gap', 'Gap between messages (ms)', g.client.s.minGap, 0, 2000, 10, 'The pause after each message before the next one goes out'),
        box('timeout', 'Reply timeout (ms)', g.client.s.timeout, 200, 30000, 100, 'How long to wait for an answer'),
        !g.demo && g.client.s.minGap < def.ownTiming.gap ? h('div.small.c-warn', def.ownTiming.note) : null,
        own.gap !== undefined || own.timeout !== undefined ? h('button.btn', { title: 'Use the MIDI timing of Settings', onclick: () => { host.device.update({ timing: null }); g.client.setSettings(g.clientSettings()); redraw(); } }, 'Use the defaults') : null,
      ];
    }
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

  const tests = def?.sendOnly ? null : selfTestCard(g); // editors not checked on the hardware: tests whose report goes to the author
  root.append(
    h('div.intro',
      h('div.intro-logo', h('pre.ascii-logo', deviceLogo(entry))),
      h('div.col.intro-text',
        h('div.eyebrow', entry.maker),
        h('h1', entry.title.startsWith(`${entry.maker} `) ? entry.title.slice(entry.maker.length + 1) : entry.title),
        status,
        def?.credits ? h('div.notice.credits', [].concat(def.credits).map((c) => (c.href ? h('div', c.text, ' ', h('a', { href: c.href, target: '_blank', rel: 'noopener noreferrer' }, c.link || c.href)) : h('div', c)))) : null,
        g.demo ? h('div.notice.row.demo-note', h('span.grow', 'Demo mode: a simulated unit answers.'),
          h('button.btn.small', { title: 'Go back to real MIDI ports', onclick: () => location.assign(`${location.pathname}#/d/${entry.id}`) }, 'Leave demo mode')) : null)),
    h('div.grid.cols-2',
      h('div.card.col',
        cardTitle('plug', 'MIDI ports'),
        ports,
        findBtn ? h('div.row', findBtn) : null,
        findOut,
        nextBox,
        backupBox,
        h('div.row',
          h('label.field', 'MIDI channel', chSel),
          // def.deviceId / def.identity: false: the unit's messages carry no device ID; it answers no identity request
          def?.deviceId === false ? null : h('label.field', 'SysEx device ID', devId),
          // def.connectTools: [{label, title, run(g, say)}]: what only this unit needs to be found
          ...(def?.connectTools || []).map((t) => h('button.btn', { title: t.title, disabled: g.demo, onclick: () => {
            const say = (text) => { clear(idOut).append(text); };
            t.run(g, say).then(() => { devId.value = g.deviceId; }).catch((err) => g.error(err, t.label));
          } }, t.label)),
          def?.identity === false ? null : h('button.btn', { onclick: async () => { if (!g.connected) await g.connect(); showIdentity(await g.identify()); } }, 'Identity request')),
        idOut,
        // connectOptions: [{key, label, help, default}]: a box kept with the device's settings. reopen: true (with line, more):
        // a switch that changes the device's pages (def.variant), so the device is opened again
        ...(def?.connectOptions || []).map((o) => {
          if (o.reopen) {
            const on = !!(host.device.value[o.key] ?? o.default);
            return h('div.col.connect-mode',
              h('div.row', h(`button.btn.toggle.switch${on ? '.on' : ''}`, { type: 'button', 'aria-pressed': on ? 'true' : 'false', onclick: () => {
                if (g.job) { toast(`${g.job.title} is running. Wait for it, or stop it first.`, 'warn'); return; }
                host.device.update({ [o.key]: !on });
                Promise.resolve(host.reopen?.('intro')).catch((err) => g.error(err, o.label));
              } }, h('span.lamp'), h('span', o.label))),
              o.more ? h('details.note-more.small.muted', h('summary', o.line), h('div', o.more)) : h('div.small.muted', o.line));
          }
          const box = h('input', {
            type: 'checkbox', checked: host.device.value[o.key] ?? o.default ?? false,
            onchange: () => host.device.update({ [o.key]: box.checked }),
          });
          return h('label.row.check', { title: o.help || '' }, box, h('span', o.label));
        })),
      unitSetupBox(def),
      enginesCard(g),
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
  showNext();
  showBackup();
  const off = g.on('identity', (raw) => { showIdentity(raw); showNext(); showBackup(); });
  const offPort = g.transport.on('connection', () => { redrawSpeed(); showNext(); showBackup(); }); // another port: its own speed
  // sent here by a page's error banner ("Find the [model]", params.find): start the search at once
  if (params?.find && findBtn) findUnit().catch((err) => g.error(err, findLabel));
  if (!g.connected && host.device.value.output) g.connect().catch((err) => toast(err.message, 'warn'));
  return { focusParam: (key) => (key === 'channel' ? showControl(chSel, { mark: chSel.parentNode || chSel }) : false), destroy() { off(); offPort?.(); ports.destroy?.(); tests?.destroy?.(); } };
}
/** The engines of a unit that holds several (js/devices/engines.js): how far each one's pages go, on the Connect page. */
function enginesCard(g) {
  const host = g.host.engines?.host, t = host && enginesOf(host);
  if (!t) return null;
  const row = (id, label, note, open) => {
    const entry = getDevice(id), hw = !note && hardwareVerified(id), hold = firmwareHold(id); // a note says where else the pages were checked
    return h('div.engine-line', h('b', label), ' ', badge(isFullEditor(entry) ? 'Full editor' : hold ? 'Mapped' : 'Mapped from the firmware', isFullEditor(entry) ? 'live' : 'ram'),
      hw ? [' ', badge(VERIFIED_TAG, 'ram', { title: verifiedLine(id), appearance: 'accent' })] : null, note ? h('div.small.muted', note) : null, open);
  };
  const cover = (id) => { // the engine's own text, loaded when it is opened
    const box = h('div.small', 'Loading');
    let asked = false;
    return h('details.small', { ontoggle: (ev) => { if (!ev.target.open || asked) return; asked = true; loadDef(id).then((d) => { box.textContent = d?.coverage || ''; }).catch(() => { box.textContent = 'The text did not load.'; }); } }, h('summary', 'What it covers'), box);
  };
  const views = t.engines.filter((e) => !e.id);
  return h('div.card.col.engines-card', cardTitle('layer-group', 'Engines'),
    h('div.small.muted', 'Select the engine under the name of the unit, at the left.'),
    row(host, t.own, '', cover(host)),
    ...t.engines.filter((e) => e.id).map((e) => row(e.id, e.label, e.note, cover(e.id))),
    views.length ? h('div.engine-line', h('b', views.map((e) => e.label).join(', ')), h('div.small.muted', 'PLUG-OUTs: the same Patch page with the names of the PLUG-OUT. Not checked with a real PLUG-OUT.')) : null);
}
