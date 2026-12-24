// Device picker: every device in the firmware collection, searchable, sorted by type, manufacturer or name.

import { h, clear, badge, shortNote, contextMenu } from '../core/ui/dom.js';
import { missingPortHelp, rescanButton } from '../core/ui/ports.js';
import { icon } from '../core/ui/icons.js';
import { DEVICES, MIDI_LABEL } from '../devices/registry.js';
import { isFullEditor, firmwareHold } from '../devices/levels.js';
import { hardwareVerified, verifiedLine, VERIFIED_TAG } from '../devices/verified.js';
import { FAMILIES, deviceFamily } from '../devices/families.js';
import { RESEARCHED, LEFT_OUT } from '../devices/researched.js';
import { recentDevices, connectedDevices, continueTarget, pinnedDevices, setPinned, pageState, savePageState } from '../core/settings.js';

// how the port scan found a device (js/devices/identify.js)
const HOW = {
  identity: ['Identity reply', 'live'], request: ['Answered a request', 'live'], port: ['Port name', 'ram'],
  'maker-name': ['Maker replied, model from the port name', 'warn'], name: ['Port name only', 'warn'], 'identity-unknown': ['Unknown model', 'warn'],
  maker: ['Identity reply: maker only', 'warn'], // scans saved before 2026-11-30
};

/**
 * Front page counts, always current (the registry, and js/devices/researched.js from the researched device list).
 * editors: app devices with an editor. planned: every other device MIDIMaster means to support: the researched MIDI
 * devices without an editor (those whose firmware is still wanted too) and the app's MIDI devices without an editor
 * that no researched device stands for; never the devices kept out of the list (no MIDI, only controllers, audio and
 * MIDI interfaces, mixers, sequencers, recorders, music computers) nor the catalog's unidentified firmware entries.
 * wanted: planned devices whose firmware is still wanted. midi / total: the app catalog (devices with MIDI, all).
 * verified: editors checked on a real unit (levels.js HARDWARE_VERIFIED, the "Hardware verified" tag).
 * The README (tools/readme_devices.mjs) lists the same planned devices through plannedDevices.
 */
export function deviceCounts(list = DEVICES, researched = RESEARCHED, leftOut = LEFT_OUT) {
  const hasEditor = (d) => !!d && !!(d.hasModule || d.hasDef);
  const { fromList, fromApp } = plannedDevices(list, researched, leftOut);
  return {
    editors: list.filter(hasEditor).length,
    verified: list.filter((d) => hasEditor(d) && hardwareVerified(d.id)).length,
    planned: fromList.length + fromApp.length,
    wanted: fromList.filter((r) => !r[3]).length,
    researched: researched.length,
    midi: list.filter((d) => d.openable).length,
    total: list.length,
  };
}

/**
 * The planned devices behind deviceCounts: fromList, the researched rows ([id, maker, model, firmware in the
 * collection (1/0), app catalog ids]) without an editor; fromApp, the app's MIDI devices without an editor that no
 * researched row stands for.
 */
export function plannedDevices(list = DEVICES, researched = RESEARCHED, leftOut = LEFT_OUT) {
  const hasEditor = (d) => !!d && !!(d.hasModule || d.hasDef);
  const byId = new Map(list.map((d) => [d.id, d]));
  const covered = new Set(researched.flatMap((r) => r[4] || []));
  const skip = new Set(leftOut);
  const fromList = researched.filter((r) => !(r[4] || []).some((id) => hasEditor(byId.get(id))));
  const fromApp = list.filter((d) => d.openable && !hasEditor(d) && !covered.has(d.id) && !skip.has(d.id)
    && d.maker !== 'Unknown' && !/unidentified/i.test(d.model));
  return { fromList, fromApp };
}

/** "x devices with an editor. y devices planned." */
export const countsText = (c = deviceCounts()) => `${c.editors} devices with an editor. ${c.planned} devices planned.`;

/** The counts' tooltip: what "planned" covers. */
export const countsTitle = (c = deviceCounts()) => `Planned: every other MIDI device researched for MIDIMaster, `
  + `including ${c.wanted} whose firmware is still wanted (${c.editors + c.planned} devices in all). `
  + 'Those in the device list open in the generic MIDI tools until their editor is built.';

const TYPE_NAMES = {
  syn: 'Synthesizer', smp: 'Sampler', drm: 'Drum machine', fx: 'Effects', seq: 'Sequencer', ctl: 'Controller',
  if: 'MIDI interface', mix: 'Mixer', gtr: 'Guitar/bass', pno: 'Piano/organ', arr: 'Arranger', rec: 'Recorder',
  voc: 'Vocal', cpu: 'Computer/card', data: 'Sound data', oth: 'Other',
};
const STORE = 'homeFilter'; // the filters, kept between sessions (core/settings.js pageState)
const SORT_STORE = 'midimaster.homeSort';
const SCAN = 'Find my units'; // the port scan's button

/** The front page's orders: [key, text]. The first is the default (the user, 2026-12-23). */
export const SORTS = [['type', 'Sort by type'], ['maker', 'Sort by manufacturer'], ['name', 'Sort by name']];

const natural = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

/**
 * Devices in the chosen order, as groups [{ label, devices }]: by type (devices/families.js: FM, analog, samplers,
 * effects...), by manufacturer (alphabetical), or by name (one group without a label, by model name).
 */
export function groupDevices(list, sort = SORTS[0][0]) {
  const byName = (a, b) => natural(a.model, b.model) || natural(a.maker, b.maker);
  if (sort === 'name') return list.length ? [{ label: '', devices: [...list].sort(byName) }] : [];
  const groups = new Map();
  const add = (label, d) => { if (!groups.has(label)) groups.set(label, []); groups.get(label).push(d); };
  if (sort === 'maker') {
    for (const d of list) add(d.maker, d);
    return [...groups].sort((a, b) => natural(a[0], b[0])).map(([label, devices]) => ({ label, devices: devices.sort(byName) }));
  }
  for (const d of list) add(deviceFamily(d), d);
  return FAMILIES.filter((f) => groups.has(f.key)).map((f) => ({
    label: f.label, devices: groups.get(f.key).sort((a, b) => natural(a.maker, b.maker) || byName(a, b)),
  }));
}

export function homeView(root, shell) {
  const saved = pageState(STORE);
  const text = (v) => (typeof v === 'string' ? v : '');
  const st = { q: text(saved.q), maker: text(saved.maker), type: text(saved.type), status: text(saved.status) || 'midi' };
  const save = () => savePageState(STORE, st);

  let sort = '';
  try { sort = localStorage.getItem(SORT_STORE) || ''; } catch { /* ignore */ }
  if (!SORTS.some(([k]) => k === sort)) sort = SORTS[0][0];

  // devices without MIDI are not listed: there is nothing to edit over MIDI (the user, 2026-12-02, removed the setting)
  const universe = DEVICES.filter((d) => d.openable);
  const makers = [...new Set(universe.map((d) => d.maker))].sort((a, b) => a.localeCompare(b));
  const types = [...new Set(universe.map((d) => d.type))].sort();
  const STATUS = [['midi', 'All devices'], ['editors', 'Devices with an editor'], ['verified', VERIFIED_TAG]];
  // a stored filter that is no longer a choice (a maker that left the list) is dropped: it would hide devices unseen
  if (!makers.includes(st.maker)) st.maker = '';
  if (!types.includes(st.type)) st.type = '';
  if (!STATUS.some(([v]) => v === st.status)) st.status = 'midi';
  const q = h('input', { type: 'search', placeholder: 'Search devices (name, maker, CPU...)', 'aria-label': 'Search devices', value: st.q, oninput: () => { st.q = q.value; save(); render(); } });
  const makerSel = h('select', { onchange: () => { st.maker = makerSel.value; save(); render(); } },
    h('option', { value: '' }, 'All makers'), ...makers.map((m) => h('option', { value: m, selected: m === st.maker }, m)));
  const typeSel = h('select', { onchange: () => { st.type = typeSel.value; save(); render(); } },
    h('option', { value: '' }, 'All types'), ...types.map((t) => h('option', { value: t, selected: t === st.type }, TYPE_NAMES[t] || t)));
  const statusSel = h('select', { onchange: () => { st.status = statusSel.value; save(); render(); } },
    STATUS.map(([v, l]) => h('option', { value: v, selected: v === st.status }, l)));
  const sortSel = h('select', { 'aria-label': 'Sort devices', title: 'The order of the devices below', onchange: () => { sort = sortSel.value; try { localStorage.setItem(SORT_STORE, sort); } catch { /* ignore */ } render(); } },
    SORTS.map(([v, l]) => h('option', { value: v, selected: v === sort }, l)));
  const count = h('span.small.muted');
  // a filter hides devices: said beside the count, with the way back
  const filtered = () => !!(st.q || st.maker || st.type || st.status !== 'midi');
  const clearFilters = () => { Object.assign(st, { q: '', maker: '', type: '', status: 'midi' }); q.value = ''; makerSel.value = ''; typeSel.value = ''; statusSel.value = 'midi'; save(); render(); };
  const mark = h('span.row.filter-mark', { hidden: true }, badge('Filtered', 'warn', { title: 'The search text or a list above hides devices.' }),
    h('button.btn.small', { title: 'Show every device again', onclick: clearFilters }, 'Clear filters'));
  const grid = h('div.dev-sections');

  // the person's own picks (core/settings.js pinnedDevices): a star on each card, "My devices" above Recent
  let pins = new Set(pinnedDevices());
  const stars = new Set();
  const pinText = (id) => (pins.has(id) ? 'Remove from My devices' : 'Add to My devices');
  const paintStar = (b) => { const on = pins.has(b.dataset.id); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); b.title = pinText(b.dataset.id); b.setAttribute('aria-label', b.title); };
  function togglePin(d) {
    pins = new Set(setPinned(d.id, !pins.has(d.id)));
    for (const b of stars) { if (b.isConnected === false) stars.delete(b); else paintStar(b); }
    renderPins();
    shell.renderNav?.();
  }
  // the star is not a tab stop in the long list (tab: one of the few cards of My devices): the card's menu does the same
  function star(d, tab = false) {
    const b = h('button.dev-pin', { type: 'button', tabindex: tab ? null : -1, dataset: { id: d.id }, onclick: (ev) => { ev.stopPropagation(); togglePin(d); } }, icon('star'));
    stars.add(b);
    paintStar(b);
    return b;
  }
  const pinMenu = (d) => (ev) => { ev.preventDefault?.(); contextMenu(ev, [{ label: pinText(d.id), run: () => togglePin(d) }]); };

  // an editor on hold until its firmware can be used (levels.js FIRMWARE_NEEDED): "Firmware Needed" / "Firmware Encrypted"
  const holdBadge = (d) => { const hold = firmwareHold(d.id); return hold ? badge(hold.tag, 'warn', { title: hold.line }) : null; };
  // checked on a real unit, by the author or by a user's passed device tests (levels.js HARDWARE_VERIFIED, devices/verified.js)
  const verifiedBadge = (d) => (hardwareVerified(d.id) ? badge(VERIFIED_TAG, 'ram', { title: verifiedLine(d.id), appearance: 'accent' }) : null);

  function card(d, tab = false) {
    // a full editor is the normal case and has no mark: the marks are for what differs (mapped only, generic MIDI,
    // no MIDI, firmware missing) and for a check on a real unit
    const badges = [
      isFullEditor(d) ? null : d.hasModule || d.hasDef ? badge('Mapped', 'ram') : d.openable ? badge('Generic MIDI') : null,
      verifiedBadge(d),
      !['Y', 'R'].includes(d.midi) ? badge(MIDI_LABEL[d.midi] || d.midi, d.openable ? 'warn' : '') : d.midi === 'R' ? badge(MIDI_LABEL.R, 'warn') : null,
      holdBadge(d),
    ];
    return h('div.dev-pin-wrap', h('button.dev-card' + (d.openable ? '' : '.off'), {
      title: `${d.title}\n${TYPE_NAMES[d.type] || d.type}${d.cpu?.length ? `, CPU ${d.cpu[0]}` : ''}\n${d.archives.length} firmware file(s)`,
      onclick: () => { if (d.openable) shell.go(`#/d/${d.id}`); },
      oncontextmenu: d.openable ? pinMenu(d) : null,
    },
    h('div.dev-maker', d.maker),
    h('div.dev-model', d.model),
    h('div.dev-type', TYPE_NAMES[d.type] || d.type),
    h('div.row.dev-badges', ...badges)), d.openable ? star(d, tab) : null);
  }

  const available = (d) => d.hasModule || d.hasDef;

  function row(d) {
    const tag = isFullEditor(d) ? null : d.hasModule || d.hasDef ? badge('Mapped', 'ram')
      : !['Y', 'R'].includes(d.midi) ? badge(MIDI_LABEL[d.midi] || d.midi, d.openable ? 'warn' : '') : null;
    const cls = d.openable ? (available(d) ? '' : '.pending') : '.off';
    return h('button.dev-row' + cls, {
      title: `${d.title}
${TYPE_NAMES[d.type] || d.type}${d.cpu?.length ? `, CPU ${d.cpu[0]}` : ''}
${MIDI_LABEL[d.midi] || d.midi}, ${d.archives.length} firmware file(s)${d.openable && !available(d) ? '\nNo editor yet: opens the generic MIDI tools.' : ''}`,
      onclick: () => { if (d.openable) shell.go(`#/d/${d.id}`); },
      oncontextmenu: d.openable ? pinMenu(d) : null,
    }, h('span.dev-model', sort === 'type' ? d.title : d.model), sort === 'name' ? h('span.dev-type.by', d.maker) : null, h('span.dev-type', TYPE_NAMES[d.type] || d.type), tag,
    verifiedBadge(d), holdBadge(d));
  }

  /** Rows of devices, one card per group. */
  const rowGroups = (list) => groupDevices(list, sort).map((g) => h('section.card.dev-group' + (sort === 'maker' ? '' : '.wide'),
    g.label ? h('h2.dev-family-head', g.label, h('span.count', String(g.devices.length))) : null,
    h('div.dev-list', g.devices.map(row))));

  function render() {
    const words = st.q.toLowerCase().split(/\s+/).filter(Boolean);
    const list = universe.filter((d) => {
      if (st.status === 'editors' && !available(d)) return false;
      if (st.status === 'verified' && !hardwareVerified(d.id)) return false;
      if (st.maker && d.maker !== st.maker) return false;
      if (st.type && d.type !== st.type) return false;
      const hay = `${d.maker} ${d.model} ${d.id} ${(d.cpu || []).join(' ')} ${TYPE_NAMES[d.type] || ''}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
    count.textContent = `${list.length} of ${universe.length} devices`;
    mark.hidden = !filtered();
    // Available editors first, then everything else greyed out below them.
    const ready = list.filter(available);
    const rest = list.filter((d) => !available(d));
    clear(grid);
    if (ready.length) {
      grid.append(h('section.dev-section',
        h('h2.dev-section-head', 'Available editors', h('span.count', String(ready.length))),
        ...groupDevices(ready, sort).map((g) => h('div.dev-family',
          g.label ? h('h3.dev-family-head', g.label, h('span.count', String(g.devices.length))) : null,
          h('div.dev-grid', g.devices.map((d) => card(d)))))));
    }
    if (rest.length) {
      grid.append(h('section.dev-section.pending',
        h('h2.dev-section-head', 'Not yet available', h('span.count', String(rest.length))),
        h('div.dev-section-note', 'These devices have no editor yet. They open the generic MIDI tools: controllers, programs, a SysEx Branch Library and a SysEx console.'),
        h('div.dev-groups', rowGroups(rest))));
    }
    if (!list.length) grid.append(h('div.empty', 'No device matches.'));
  }

  // ------------------------------------------------------------ recent and connected devices
  const pinBox = h('div');
  function renderPins() {
    const mine = [...pins].map((id) => DEVICES.find((d) => d.id === id && d.openable)).filter(Boolean);
    clear(pinBox).append(mine.length ? h('div.card.col',
      h('div.card-head-row', h('span.card-title', icon('star'), h('h2', 'My devices'))),
      h('div.dev-grid', mine.map((d) => card(d, true)))) : '');
  }
  const recentBox = h('div');
  function renderRecent() {
    const recent = recentDevices().map((id) => DEVICES.find((d) => d.id === id)).filter(Boolean);
    // "Continue": the device opened last, on the page it showed last (core/settings.js continueTarget)
    const t = recent.length ? continueTarget({ demo: !!shell.demo, resume: shell.ux?.resumeLastPage ?? true }) : null;
    const dev = t ? DEVICES.find((d) => d.id === t.id && d.openable) : null;
    clear(recentBox).append(recent.length ? h('div.card.col',
      h('div.card-head-row', h('span.card-title', icon('clock-rotate-left'), h('h2', 'Recent')), h('span.grow'), h('button.btn.small', { title: 'Clear the list of recently opened devices (here and in the sidebar)', onclick: () => shell.clearRecent() }, 'Clear')),
      dev ? h('div.row', h('button.btn.primary.continue', { title: `Open the ${dev.title} on the page shown last`, onclick: () => shell.go(`#/d/${dev.id}${t.page ? `/${t.page}` : ''}`) },
        icon('arrow-right'), `Continue: ${dev.model}${t.label ? `, ${t.label}` : ''}`)) : null,
      h('div.dev-grid', recent.map((d) => card(d)))) : '');
    renderStart();
  }

  // First run (no recent device, no scan yet): one card that names the first step. After the first use the Connected
  // card stands in its place. The simulated unit: core/ux.js.
  const startBox = h('div');
  const firstRun = () => !recentDevices().length && !connectedDevices() && !scan.running;
  const scanButton = (cls = '.small') => h('button.btn.primary' + cls, { disabled: scan.running, title: 'Ask each MIDI port which unit is on it', dataset: { scan: '1' }, onclick: runScan }, SCAN);
  const scanNote = () => h('div.small.muted', { title: 'Do not scan while another program sends data to a unit. Each output gets an identity request, then the read requests of the editors.' },
    `${SCAN} asks each listed MIDI port which unit is on it and shows the answers here. It sends only read requests.`);
  function renderStart() {
    clear(startBox);
    if (!firstRun()) return;
    const sim = shell.ux?.simulatedDevice && !shell.demo ? DEVICES.find((d) => d.id === shell.ux.simulatedDeviceId && d.openable) : null;
    startBox.append(h('div.card.col.first-run',
      h('div.card-head-row', h('span.card-title', icon('plug'), h('h2', 'Start'))),
      h('div', 'Connect a unit to the computer and switch it on. Then click Find my units.'),
      h('div.row.first-run-btns',
        scanButton(''),
        h('button.btn', { title: 'Go to the search box of the device list', onclick: () => { q.focus(); q.scrollIntoView?.({ block: 'center' }); } }, 'Select a device'),
        sim ? h('button.btn', { title: `Open the ${sim.title} editor with a simulated unit. No MIDI port is used.`, onclick: () => location.assign(`?demo#/d/${sim.id}`) }, 'Try demo mode') : null),
      scanNote()));
  }

  // devices found on the MIDI ports by the last scan (shell.scanConnected -> devices/identify.js)
  const connBox = h('div');
  const scan = { running: false, progress: h('span.small.muted') };
  function connectedCard(d) {
    const e = d.id ? DEVICES.find((x) => x.id === d.id) : null;
    const [how, cls] = HOW[d.how] || [d.how, ''];
    const ports = `${d.output}${d.input && d.input !== d.output ? ` / ${d.input}` : ''}`;
    const alts = (d.alternatives || []).map((id) => DEVICES.find((x) => x.id === id)).filter(Boolean);
    const noEditor = e && !(e.hasDef || e.hasModule);
    return h('div.dev-card' + (e ? '' : '.off'), { title: `${d.detail || ''}
Out: ${d.output}
In: ${d.input || '(none found)'}${noEditor ? '\nNo editor yet: opens the generic MIDI tools.' : ''}`, onclick: () => { if (e) shell.openConnected(d); } },
      e ? h('div.dev-maker', e.maker) : null,
      h('div.dev-model', e ? e.model : d.title),
      h('div.dev-ports', ports),
      h('div.row.dev-badges', badge(how, cls), noEditor ? badge('No editor yet') : null),
      alts.length ? h('select.small', { onclick: (ev) => ev.stopPropagation(), onchange: (ev) => { if (ev.target.value) shell.openConnected(d, ev.target.value); } },
        h('option', { value: '' }, `Or another model (${alts.length})...`), ...alts.map((x) => h('option', { value: x.id }, x.title))) : null);
  }
  function renderConnected() {
    const last = connectedDevices();
    const devs = last?.devices || [];
    const notes = [];
    if (last?.silent?.length) notes.push(`No answer from ${last.silent.join(', ')} (units made before about 1995 often do not answer: open them from the list below).`);
    if (last?.busy?.length) notes.push(`In use by another program: ${last.busy.join(', ')}.`);
    renderStart();
    if (firstRun()) { clear(connBox); return; } // the Start card holds the scan button
    clear(connBox).append(h('div.card.col',
      h('div.card-head-row', h('span.card-title', icon('plug'), h('h2', 'Connected')), h('span.grow'), scan.running ? h('span.spinner') : null, scan.running ? scan.progress : null,
        scanButton(),
        last && !scan.running ? h('button.btn.small', { title: 'Forget the scan (here and in the sidebar)', onclick: () => shell.clearConnected() }, 'Clear') : null),
      scanNote(),
      devs.length ? h('div.dev-grid', devs.map(connectedCard)) : last && !scan.running ? h('div.small.muted', 'No known device answered.') : null,
      last && !scan.running ? h('div.small.muted', `Scanned ${new Date(last.at).toLocaleString()}. ${notes.join(' ')}`) : null,
      // a device's port missing from the scan (row 78; 2026-12-22: the browser missed a device that arrived later)
      last && !scan.running ? h('div.row.port-missing-row', shortNote(`Is the port of a unit not in the list? ${missingPortHelp(shell.real)}`), rescanButton({ transport: shell.real })) : null));
  }
  async function runScan() {
    scan.running = true;
    scan.progress.textContent = 'Starting...';
    renderConnected();
    try { await shell.scanConnected((t) => { scan.progress.textContent = t; }); } catch (err) { shell.error(err, SCAN); } finally { scan.running = false; renderConnected(); }
  }

  const stats = deviceCounts();

  const stat = (n, label, title) => h('div.stat', { title }, h('b', String(n)), h('span', label));
  root.append(h('div.home',
    h('header.hero',
      h('div',
        h('h1', 'Devices'),
        h('div.sub', { title: countsTitle(stats) }, countsText(stats))),
      h('div.hero-stats', stat(stats.editors, 'With an editor'), stat(stats.planned, 'Planned', countsTitle(stats)))),
    // demo mode (?demo): said on the page, with the way out
    shell.demo ? h('div.notice.row.demo-note', h('span.grow', 'Demo mode: simulated units answer. No MIDI port is used.'),
      h('button.btn.small', { title: 'Go back to real MIDI ports', onclick: () => location.assign(`${location.pathname}#/`) }, 'Leave demo mode')) : null,
    h('div.home-top', startBox, pinBox, recentBox, connBox),
    h('div.row.dev-filters', h('div.search', icon('magnifying-glass'), q), makerSel, typeSel, statusSel, sortSel, count, mark),
    grid));
  render();
  renderPins();
  renderRecent();
  renderConnected();
  // the top bar's connection chip leads here (shell.openConnection): the scan button takes the focus, else the search box
  const toScan = shell.homeFocus === 'scan';
  if (toScan) shell.homeFocus = null;
  setTimeout(() => {
    const b = toScan ? root.querySelector?.('[data-scan]') : null;
    if (b) { b.scrollIntoView?.({ block: 'center' }); b.focus(); } else q.focus();
  }, 0);
  const offs = [shell.on('recent', renderRecent), shell.on('connected', () => { if (!scan.running) renderConnected(); })];
  return { destroy() { offs.forEach((off) => off?.()); } };
}
