// Device picker: every device in the firmware collection, searchable, sorted by type, manufacturer or name.

import { h, clear, badge, shortNote, contextMenu } from '../core/ui/dom.js';
import { missingPortHelp, rescanButton } from '../core/ui/ports.js';
import { icon } from '../core/ui/icons.js';
import { emptyState } from '../core/ui/states.js';
import { DEVICES, MIDI_LABEL, getDevice } from '../devices/registry.js';
import { hostOf, engineOf, enginesOf, listedId, listedIds, listedOnly } from '../devices/engines.js';
import { FAMILIES, deviceFamily } from '../devices/families.js';
import { deviceFinder } from './finddevice.js';
import { goToRow, byLetter, partsOf } from './gotorow.js';
import { recentDevices, connectedDevices, continueTarget, pinnedDevices, setPinned, pageState, savePageState, startCards, saveStartCards } from '../core/settings.js';

/** The planned devices, the counts and what each editor is marked with (planned.js, with two large lists): loaded after the first paint. */
let planned = null;
export const TAG = 'Hardware verified'; // (verified.js VERIFIED_TAG)
const isFullEditor = (d) => (planned ? planned.isFullEditor(d) : true), firmwareHold = (id) => planned?.firmwareHold(id) ?? null, hardwareVerified = (id) => planned?.hardwareVerified(id) ?? null; // (no mark until then)
export const loadPlanned = async () => (planned ??= await import('./planned.js'));

// how the port scan found a device (js/devices/identify.js)
const HOW = {
  identity: ['Identity reply', 'live'], request: ['Answered a request', 'live'], port: ['Port name', 'ram'],
  'maker-name': ['Maker replied, model from the port name', 'warn'], name: ['Port name only', 'warn'], 'identity-unknown': ['Unknown model', 'warn'],
  maker: ['Identity reply: maker only', 'warn'], // scans saved before 2026-11-30
};

const TYPE_NAMES = {
  syn: 'Synthesizer', smp: 'Sampler', drm: 'Drum machine', fx: 'Effects', seq: 'Sequencer', ctl: 'Controller',
  if: 'MIDI interface', mix: 'Mixer', gtr: 'Guitar/bass', pno: 'Piano/organ', arr: 'Arranger', rec: 'Recorder',
  voc: 'Vocal', cpu: 'Computer/card', data: 'Sound data', oth: 'Other',
};

/** "SYSTEM-8, JUPITER-8" for an engine of a unit (devices/engines.js), else ''. */
const engineName = (id) => (hostOf(id) ? `${getDevice(hostOf(id)).model}, ${engineOf(id).label}` : '');

/** What the page needs to show Recent and My devices before the device list is here (js/shell/early.js). */
export function keepStartCards(counts = null) {
  const cards = {};
  for (const id of [...pinnedDevices(), ...recentDevices()]) {
    const d = getDevice(id);
    const unit = d && getDevice(listedId(id));
    if (d) cards[id] = { maker: d.maker, model: unit.model, type: TYPE_NAMES[d.type] || d.type, ...(unit !== d ? { unit: unit.id, full: engineName(id) } : {}) };
  }
  const was = startCards();
  const now = { counts: counts || was.counts || '', cards };
  if (JSON.stringify(was) !== JSON.stringify(now)) saveStartCards(now);
}

const STORE = 'homeFilter'; // the filters, kept between sessions (core/settings.js pageState)
const SORT_STORE = 'midimaster.homeSort';
const SCAN = 'Find my units'; // the port scan's button

/** The front page's orders: [key, text]. The first is the default (the user, 2026-12-23). */
export const SORTS = [['type', 'Sort by type'], ['maker', 'Sort by manufacturer'], ['name', 'Sort by name']];

const natural = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

/**
 * Devices in the chosen order, as groups [{ label, devices }]: by type (devices/families.js: FM, analog, samplers,
 * effects...), by manufacturer (alphabetical), or by name (one group without a label, by model name).
 * rank (a search, finddevice.js): the devices that fit the text best stand first, and so does their group.
 */
export function groupDevices(list, sort = SORTS[0][0], rank = null) {
  if (rank) {
    const of = (d) => rank.get(d) || 0, best = (g) => Math.max(...g.devices.map(of));
    return groupDevices(list, sort).map((g) => ({ ...g, devices: [...g.devices].sort((a, b) => of(b) - of(a)) })).sort((a, b) => best(b) - best(a)); // (sort keeps the order of equals)
  }
  const byName = (a, b) => natural(a.model, b.model) || natural(a.maker, b.maker);
  if (sort === 'name') return list.length ? [{ label: '', devices: [...list].sort(byName) }] : [];
  const groups = new Map();
  const add = (label, d) => { if (!groups.has(label)) groups.set(label, []); groups.get(label).push(d); };
  if (sort === 'maker') {
    for (const d of list) add(d.maker, d);
    return [...groups].sort((a, b) => natural(a[0], b[0])).map(([label, devices]) => ({ label, devices: devices.sort(byName) }));
  }
  const family = (d) => { const f = deviceFamily(d); return d.family && f === 'synth' ? d.family : f; };
  for (const d of list) add(family(d), d);
  return FAMILIES.filter((f) => groups.has(f.key)).map((f) => ({
    label: f.label, devices: groups.get(f.key).sort((a, b) => natural(a.maker, b.maker) || byName(a, b)),
  }));
}

/** What a device is found by. */
export const searchItem = (d) => ({
  label: d.model, names: [`${d.maker} ${d.model}`, d.also].filter(Boolean),
  words: `${d.id} ${enginesOf(d.id)?.engines.map((e) => e.label).join(' ') ?? ''} ${(d.cpu || []).join(' ')} ${TYPE_NAMES[d.type] || ''} ${FAMILIES.find((f) => f.key === deviceFamily(d))?.label ?? ''}`,
});
const findDevices = deviceFinder(searchItem);

export function homeView(root, shell) {
  const saved = pageState(STORE);
  const text = (v) => (typeof v === 'string' ? v : '');
  const st = { q: text(saved.q), maker: text(saved.maker), type: text(saved.type), status: text(saved.status) || 'midi' };
  const save = () => savePageState(STORE, st);

  let sort = '';
  try { sort = localStorage.getItem(SORT_STORE) || ''; } catch { /* ignore */ }
  if (!SORTS.some(([k]) => k === sort)) sort = SORTS[0][0];

  // devices without MIDI are not listed: there is nothing to edit over MIDI (the user, 2026-12-02, removed the setting)
  // the editors at once; the planned devices with the researched list, after the first paint (loadPlanned)
  let listed = [], others = [], makers = [], types = [];
  function readLists() {
    ({ listed, others } = planned ? planned.listedDevices() : { listed: listedOnly(DEVICES).filter((d) => d.openable && d.hasDef), others: [] });
    const universe = [...listed, ...others];
    makers = [...new Set(universe.map((d) => d.maker))].sort((a, b) => a.localeCompare(b));
    types = [...new Set(universe.map((d) => d.type))].sort();
  }
  readLists();
  const STATUS = [['midi', 'All devices'], ['editors', 'Devices with an editor'], ['planned', 'Planned devices'], ['verified', TAG]];
  // a stored filter that is no longer a choice (a maker that left the list) is dropped: it would hide devices unseen
  const dropGone = () => {
    if (!planned) return; // (it may be the maker of a planned device)
    if (!makers.includes(st.maker)) st.maker = '';
    if (!types.includes(st.type)) st.type = '';
  };
  dropGone();
  if (!STATUS.some(([v]) => v === st.status)) st.status = 'midi';
  const q = h('input', { type: 'search', placeholder: 'Search devices (name, maker, CPU...)', 'aria-label': 'Search devices', value: st.q, oninput: () => { st.q = q.value; save(); render(); },
    // Enter opens the device that fits best (named beside the count), Down goes to its card
    onkeydown: (ev) => {
      if (ev.isComposing || !['Enter', 'ArrowDown'].includes(ev.key)) return;
      if (ev.key === 'Enter' ? first : grid.querySelector?.('.dev-card, .dev-row:not(.plain)')) ev.preventDefault();
      if (ev.key === 'Enter') { if (first) shell.go(`#/d/${first.id}`); } else grid.querySelector?.('.dev-card, .dev-row:not(.plain)')?.focus();
    } });
  const goRow = goToRow(); // (gotorow.js)
  let first = null; // the device Enter opens
  let rank = null; // how well each device fits the text (finddevice.js), null without one
  const makerSel = h('select', { 'aria-label': 'Maker', onchange: () => { st.maker = makerSel.value; save(); render(); } });
  const typeSel = h('select', { 'aria-label': 'Type of device', onchange: () => { st.type = typeSel.value; save(); render(); } });
  function fillFilters() {
    clear(makerSel).append(h('option', { value: '' }, 'All makers'), ...makers.map((m) => h('option', { value: m, selected: m === st.maker }, m)));
    clear(typeSel).append(h('option', { value: '' }, 'All types'), ...types.map((t) => h('option', { value: t, selected: t === st.type }, TYPE_NAMES[t] || t)));
  }
  fillFilters();
  const statusSel = h('select', { onchange: () => { st.status = statusSel.value; save(); render(); } },
    STATUS.map(([v, l]) => h('option', { value: v, selected: v === st.status }, l)));
  const sortSel = h('select', { 'aria-label': 'Sort devices', title: 'The order of the devices below', onchange: () => { sort = sortSel.value; try { localStorage.setItem(SORT_STORE, sort); } catch { /* ignore */ } render(); } },
    SORTS.map(([v, l]) => h('option', { value: v, selected: v === sort }, l)));
  const count = h('span.small.muted', { role: 'status' });
  const enterHint = h('span.small.muted.enter-hint', { hidden: true });
  // a filter hides devices: said beside the count, with the way back
  const filtered = () => !!(st.q || st.maker || st.type || st.status !== 'midi');
  const clearFilters = () => { Object.assign(st, { q: '', maker: '', type: '', status: 'midi' }); q.value = ''; makerSel.value = ''; typeSel.value = ''; statusSel.value = 'midi'; save(); render(); };
  const mark = h('span.row.filter-mark', { hidden: true }, badge('Filtered', 'warn', { title: 'The search text or a list above hides devices.' }),
    h('button.btn.small', { title: 'Show every device again', onclick: clearFilters }, 'Clear filters'));
  const grid = h('div.dev-sections');
  const waiting = h('div.boot-line', { role: 'status' }, h('span.spinner'), h('span', 'Loading the planned devices'));

  // the person's own picks (core/settings.js pinnedDevices): a star on each card, "My devices" above Recent
  let pins = new Set(pinnedDevices());
  const stars = new Set();
  const pinned = (id) => [...pins].some((x) => listedId(x) === id); // (an engine that was pinned stands as its unit)
  const pinText = (id) => (pinned(id) ? 'Remove from My devices' : 'Add to My devices');
  const paintStar = (b) => { const on = pinned(b.dataset.id); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); b.title = pinText(b.dataset.id); b.setAttribute('aria-label', b.title); };
  function togglePin(d) {
    if (pinned(d.id)) for (const x of [...pins].filter((y) => listedId(y) === d.id)) pins = new Set(setPinned(x, false));
    else pins = new Set(setPinned(d.id, true));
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
  // (a green check after the name; its words are the tooltip and what a screen reader says)
  const verifiedMark = (d) => (hardwareVerified(d.id) ? h('span.dev-verified', { title: `${TAG}. ${planned.verifiedLine(d.id)}` }, icon('circle-check', { label: TAG })) : null);

  /** A device's card. tab: its star is a tab stop. bare: {maker, type}: the lines its group says already. */
  function card(d, { tab = false, bare = {} } = {}) {
    // a full editor is the normal case and has no mark: the marks are for what differs (mapped only, generic MIDI,
    // no MIDI, firmware missing) and for a check on a real unit
    const badges = [
      isFullEditor(d) || firmwareHold(d.id) ? null : d.hasDef ? badge('Mapped') : d.openable ? badge('Generic MIDI') : null,
      !['Y', 'R'].includes(d.midi) ? badge(MIDI_LABEL[d.midi] || d.midi, d.openable ? 'warn' : '') : d.midi === 'R' ? badge(MIDI_LABEL.R, 'warn') : null,
      holdBadge(d),
    ].filter(Boolean);
    return h('div.dev-pin-wrap', h('button.dev-card' + (d.openable ? '' : '.off'), {
      title: `${d.title}\n${TYPE_NAMES[d.type] || d.type}${d.cpu?.length ? `, CPU ${d.cpu[0]}` : ''}\n${d.archives.length} firmware file(s)`,
      onclick: () => { if (d.openable) shell.go(`#/d/${d.id}`); },
      oncontextmenu: d.openable ? pinMenu(d) : null,
    },
    bare.maker ? null : h('div.dev-maker', d.maker),
    h('div.dev-model', h('span', d.model), verifiedMark(d)),
    bare.type ? null : h('div.dev-type', TYPE_NAMES[d.type] || d.type),
    badges.length ? h('div.row.dev-badges', badges) : null), d.openable ? star(d, tab) : null);
  }

  const available = (d) => d.hasDef;

  /** A planned device the app has no firmware entry for: a line to read, nothing to open. */
  const plainRow = (d, bare = {}) => h('div.dev-row.plain', { title: `${d.title}\n${TYPE_NAMES[d.type] || d.type}\nPlanned: no editor yet.${d.wanted ? ' Its firmware is still wanted.' : ''}` },
    h('span.dev-model', sort === 'type' ? d.title : d.model), sort === 'name' ? h('span.dev-type.by', d.maker) : null, bare.type ? null : h('span.dev-type', TYPE_NAMES[d.type] || d.type));

  function row(d, bare = {}) {
    if (!d.openable) return plainRow(d, bare);
    const tag = isFullEditor(d) || (available(d) && firmwareHold(d.id)) ? null : d.hasDef ? badge('Mapped')
      : !['Y', 'R'].includes(d.midi) ? badge(MIDI_LABEL[d.midi] || d.midi, d.openable ? 'warn' : '') : null;
    const cls = d.openable ? (available(d) ? '' : '.pending') : '.off';
    return h('button.dev-row' + cls, {
      title: `${d.title}
${TYPE_NAMES[d.type] || d.type}${d.cpu?.length ? `, CPU ${d.cpu[0]}` : ''}
${MIDI_LABEL[d.midi] || d.midi}, ${d.archives.length} firmware file(s)${d.openable && !available(d) ? '\nNo editor yet: opens the generic MIDI tools.' : ''}`,
      onclick: () => { if (d.openable) shell.go(`#/d/${d.id}`); },
      oncontextmenu: d.openable ? pinMenu(d) : null,
    }, h('span.dev-model', h('span', sort === 'type' ? d.title : d.model), verifiedMark(d)), sort === 'name' ? h('span.dev-type.by', d.maker) : null, bare.type ? h('span.grow') : h('span.dev-type', TYPE_NAMES[d.type] || d.type), tag, holdBadge(d));
  }

  /** What the heading of a group says for its cards: the maker in that order; the type most of them have (a card of
   *  another type names it). */
  function saidBy(g) {
    if (sort !== 'type') return () => ({ maker: sort === 'maker' });
    const n = new Map();
    for (const d of g.devices) n.set(d.type, (n.get(d.type) || 0) + 1);
    const most = [...n].sort((a, b) => b[1] - a[1])[0]?.[0];
    return (d) => ({ type: d.type === most });
  }

  /** Rows of devices, one card per group. */
  const rowGroups = (list) => groupDevices(list, sort, rank).map((g) => h('section.card.dev-group' + (sort === 'maker' ? '' : '.wide'),
    g.label ? h('h2.dev-family-head', g.label, h('span.count', String(g.devices.length))) : null,
    h('div.dev-list', ((bare) => g.devices.map((d) => row(d, bare(d))))(saidBy(g)))));

  /** The links of the "Go to" row: the groups of the first section (types, or letters), then the other sections. */
  function goTargets(sections) {
    if (rank || !sections.length) return []; // (a search has its own order)
    const [{ el, groups }] = sections, kids = partsOf(el, 'dev-family', 'dev-group');
    const own = sort === 'type' ? groups.map((g, i) => ({ label: g.label.replace(/ \(.*\)$/, '').replace(/^(?!Other)(.*) synthesizers$/, '$1'), name: g.label, el: kids[i] }))
      : sort === 'maker' ? byLetter(groups.map((g, i) => [g.label, kids[i]])).map((x) => ({ ...x, name: `Manufacturers: ${x.label}` }))
      : ((els) => byLetter(groups.flatMap((g) => g.devices).map((d, i) => [d.model, els[i]])).map((x) => ({ ...x, name: `Names: ${x.label}` })))(partsOf(el, 'dev-pin-wrap', 'dev-row'));
    return [...own, ...sections.slice(1).map((s) => ({ label: s.label, el: s.el }))];
  }

  function render() {
    const found = findDevices([...listed, ...others], st.q);
    rank = found.rank;
    const match = (d) => {
      if (st.status === 'editors' && !available(d)) return false;
      if (st.status === 'planned' && !d.planned) return false;
      if (st.status === 'verified' && !hardwareVerified(d.id)) return false;
      if (st.maker && d.maker !== st.maker) return false;
      if (st.type && d.type !== st.type) return false;
      return !rank || rank.has(d);
    };
    const list = listed.filter(match), more = others.filter(match);
    // the line counts what the sentence under the title counts; the rest is named only when a filter finds it
    count.textContent = !planned ? '' : `${list.length} of ${listed.length} devices${more.length && filtered() ? `, ${more.length} with no editor planned` : ''}${found.near && list.length + more.length ? '. No exact match: these names are similar' : ''}`;
    mark.hidden = !filtered();
    // Available editors first, then everything else greyed out below them.
    const ready = list.filter(available);
    const rest = list.filter((d) => !available(d));
    first = rank ? [groupDevices(ready, sort, rank), groupDevices(rest, sort, rank), groupDevices(more, sort, rank)].flat().flatMap((g) => g.devices).find((d) => d.openable) ?? null : null;
    enterHint.hidden = !first;
    if (first) clear(enterHint).append(h('kbd.key', 'Enter'), ` opens the ${first.title}`);
    clear(grid);
    const sections = []; // [{label, el, groups}] as drawn, for the "Go to" row
    const section = (label, groups, el) => { sections.push({ label, el, groups }); grid.append(el); };
    if (ready.length) {
      section('Available editors', groupDevices(ready, sort, rank), h('section.dev-section',
        h('h2.dev-section-head', 'Available editors', h('span.count', String(ready.length))),
        ...groupDevices(ready, sort, rank).map((g) => h('div.dev-family',
          g.label ? h('h3.dev-family-head', g.label, h('span.count', String(g.devices.length))) : null,
          h('div.dev-grid', ((bare) => g.devices.map((d) => card(d, { bare: bare(d) })))(saidBy(g)))))));
    }
    if (rest.length) {
      section('Planned', groupDevices(rest, sort, rank), h('section.dev-section.pending',
        h('h2.dev-section-head', 'Planned', h('span.count', String(rest.length))),
        h('div.dev-section-note', 'These devices have no editor yet. Those with a bright name open the generic MIDI tools: controllers, programs, a SysEx Branch Library and a SysEx console.'),
        h('div.dev-groups', rowGroups(rest))));
    }
    if (more.length) {
      section('No editor planned', groupDevices(more, sort, rank), h('section.dev-section.pending',
        h('h2.dev-section-head', 'No editor planned', h('span.count', String(more.length))),
        h('div.dev-section-note', 'Controllers, interfaces, mixers, sequencers and recorders. They open the generic MIDI tools.'),
        h('div.dev-groups', rowGroups(more))));
    }
    goRow.set(goTargets(sections));
    if (!planned) grid.append(waiting);
    else if (!list.length && !more.length) grid.append(emptyState({ icon: 'magnifying-glass', title: 'No device matches', text: 'Try fewer words, or another maker, type or status.', action: filtered() ? { label: 'Show all devices', run: clearFilters } : null }));
  }

  // ------------------------------------------------------------ recent and connected devices
  const pinBox = h('div');
  function renderPins() {
    keepStartCards();
    const mine = listedIds([...pins]).map((id) => DEVICES.find((d) => d.id === id && d.openable)).filter(Boolean);
    clear(pinBox).append(mine.length ? h('div.card.col',
      h('div.card-head-row', h('span.card-title', icon('star'), h('h2', 'My devices'))),
      h('div.dev-grid', mine.map((d) => card(d, { tab: true })))) : '');
  }
  const recentBox = h('div');
  function renderRecent() {
    const recent = listedIds(recentDevices()).map((id) => DEVICES.find((d) => d.id === id)).filter(Boolean);
    // "Continue": the device opened last, on the page it showed last (core/settings.js continueTarget)
    const t = recent.length ? continueTarget({ demo: !!shell.demo, resume: shell.ux?.resumeLastPage ?? true }) : null;
    const dev = t ? DEVICES.find((d) => d.id === t.id && d.openable) : null;
    clear(recentBox).append(recent.length ? h('div.card.col',
      h('div.card-head-row', h('span.card-title', icon('clock-rotate-left'), h('h2', 'Recent')), h('span.grow'), h('button.btn.small', { title: 'Clear the list of recently opened devices (here and in the sidebar)', onclick: () => shell.clearRecent() }, 'Clear')),
      dev ? h('div.row', h('button.btn.primary.continue', { title: `Open the ${dev.title} on the page shown last`, onclick: () => shell.go(`#/d/${dev.id}${t.page ? `/${t.page}` : ''}`) },
        icon('arrow-right'), `Continue: ${engineName(dev.id) || dev.model}${t.label ? `, ${t.label}` : ''}`)) : null,
      h('div.dev-grid', recent.map((d) => card(d)))) : '');
    renderStart();
  }

  // First run (no recent device, no scan yet): one card that names the first step. After the first use the Connected
  // card stands in its place. The simulated unit: core/ux.js.
  const startBox = h('div');
  const firstRun = () => !recentDevices().length && !connectedDevices() && !scan.running;
  const scanButton = (cls = '.small') => h('button.btn.primary' + cls, { disabled: scan.running, title: 'Ask each MIDI port which unit is on it', dataset: { scan: '1' }, onclick: runScan }, SCAN);
  const SCAN_TIP = 'Ask each MIDI port which unit is on it. Only read requests are sent. Do not scan while another program sends data to a unit.';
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
    const e = d.id ? DEVICES.find((x) => x.id === listedId(d.id)) : null; // (a scan kept from before may name an engine)
    const [how, cls] = HOW[d.how] || [d.how, ''];
    const ports = `${d.output}${d.input && d.input !== d.output ? ` / ${d.input}` : ''}`;
    const alts = listedIds(d.alternatives).filter((id) => id !== listedId(d.id)).map((id) => DEVICES.find((x) => x.id === id)).filter(Boolean);
    const noEditor = e && !e.hasDef;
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
    if (!last && !scan.running) { // nothing asked yet: one line
      const off = !shell.demo && !!shell.real && !shell.real.access;
      clear(connBox).append(h('div.card.conn-line', h('span.card-title', icon('plug'), h('h2', 'Connected')), h('span.small.muted', off ? 'MIDI off' : 'Not looked for yet'), h('span.grow'),
        h('button.btn.small', { title: SCAN_TIP, dataset: { scan: '1' }, onclick: runScan }, icon('magnifying-glass'), SCAN)));
      return;
    }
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

  const filters = h('div.row.dev-filters', h('div.search', icon('magnifying-glass'), q), makerSel, typeSel, statusSel, sortSel, count, enterHint, mark);
  // the heading of a group stays under the filters while its cards scroll (css .dev-family-head)
  const barWatch = typeof ResizeObserver === 'function' ? new ResizeObserver(() => { root.style.setProperty('--dev-filters-h', `${filters.offsetHeight}px`); root.style.setProperty('--dev-goto-h', `${goRow.el.offsetHeight}px`); }) : null;
  barWatch?.observe(filters);
  barWatch?.observe(goRow.el);
  const sub = h('div.sub');
  function renderCounts() {
    if (!planned) { sub.textContent = startCards().counts || `${listed.length} devices with an editor.`; return; } // (as it was the last time)
    const stats = planned.deviceCounts();
    sub.textContent = planned.countsText(stats);
    sub.title = planned.countsTitle(stats);
    keepStartCards(sub.textContent);
  }
  renderCounts();
  root.append(h('div.home',
    h('header.hero',
      h('h1', 'Devices'),
      sub),
    // demo mode (?demo): said on the page, with the way out
    shell.demo ? h('div.notice.row.demo-note', h('span.grow', 'Demo mode: simulated units answer. No MIDI port is used.'),
      h('button.btn.small', { title: 'Go back to real MIDI ports', onclick: () => location.assign(`${location.pathname}#/`) }, 'Leave demo mode')) : null,
    h('div.home-top', startBox, pinBox, recentBox, connBox),
    filters, goRow.el,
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
  // the planned devices: their list is large, so the page is drawn first
  let gone = false;
  if (!planned) {
    const fetchThem = () => loadPlanned().then(() => {
      if (gone || root.isConnected === false) return;
      readLists(); dropGone(); fillFilters(); renderCounts(); render();
    }).catch((err) => {
      console.error(err);
      if (!gone && root.isConnected !== false) clear(waiting).append(h('span', 'The list of planned devices did not load. Reload the page to try again.'));
    });
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => setTimeout(fetchThem)); else setTimeout(fetchThem);
  }
  const offs = [shell.on('recent', renderRecent), shell.on('connected', () => { if (!scan.running) renderConnected(); })];
  return { destroy() { gone = true; offs.forEach((off) => off?.()); goRow.destroy(); barWatch?.disconnect(); for (const x of ['--dev-filters-h', '--dev-goto-h']) root.style.removeProperty?.(x); } };
}
