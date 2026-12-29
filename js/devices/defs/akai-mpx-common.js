// What the Akai MPX16 and MPX8 editors share: the values of a kit as parameters, the SD card with its page, the kit files and the
// translator. Each unit gives its own kit file (F: akai-mpx16-files.js, akai-mpx8-files.js), sounds, ranges and texts.
import { h, clear, toast, shortNote, confirmDialog, formDialog, downloadBlob, pickFiles } from '../../core/ui/dom.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp as within, hashBytes, nearestName, tidy } from './translate-helpers.js';

export const n3 = (v) => String(v).padStart(3, '0');
const clamp = (v, a, b) => Math.max(a, Math.min(b, Math.round(v)));

/** The values of a kit: F the unit's kit file, SOUNDS its internal sounds, ROWS [key, label, group, shape, card only], padName(p). */
export function mpxParams({ F, SOUNDS, ROWS, padName }) {
  const PAD_NAMES = Array.from({ length: F.PADS }, (_, p) => padName(p));
  const soundText = (n) => `${n3(n + 1)}:${SOUNDS[n] ?? '?'}`;

  // the waves of the open card, and those the open kits name
  let waves = [];
  const find = (key) => waves.findIndex((w) => w.key === key);
  const setWaves = (list) => { waves = list.map((w) => ({ ...w })); };
  const waveList = () => waves;
  const now = (d, p) => { const w = F.wave(d, p); if (!w) return -1; if (find(w.key) < 0) waves.push({ ...w, missing: true }); return find(w.key); };
  const waveOptions = (d, p) => { const n = now(d, p); return [[-1, '<Empty>'], ...waves.map((w, i) => [i, w]).filter(([i, w]) => !w.missing || i === n).map(([i, w]) => [i, w.name])]; };

  const CARD = 1000; // in the table's sound list: the card's files follow this number

  const padOf = (d) => (d[F.PAD_AT] < F.PADS ? d[F.PAD_AT] : 0);
  function padParams(prefix, group, section, pad) {
    const one = section === 'pad', base = (key, more) => ({ key: prefix + key, group, section, offset: 0, ...(key === 'mid' || key === 'loc' ? { relayout: true } : {}), ...more }), sub = (name) => (one ? { group: name } : {});
    const inner = (d) => clamp(F.sound(d, pad(d)), 0, SOUNDS.length - 1);
    return [
      base('loc', { label: 'LOC', ...sub('Sound'), options: [[0, 'INT'], [1, 'CARD']], help: 'INT: a sound of the unit. CARD: a WAV file of the SD card', get: (d) => F.onCard(d, pad(d)), set: (d, v) => F.setOnCard(d, pad(d), v) }),
      ...(one ? [
        base('sound', { label: 'Sound', ...sub('Sound'), options: SOUNDS.map((_, i) => [i, soundText(i)]), control: 'list', get: inner, set: (d, v) => F.setSound(d, pad(d), v), dynamic: (d) => ({ hidden: !!F.onCard(d, pad(d)) }) }),
        base('wave', { label: 'WAV file', ...sub('Sound'), options: [[-1, '<Empty>']], control: 'list', help: 'A WAV file of the card. Files with names of more than 8 characters are not listed', get: (d) => now(d, pad(d)), set: (d, v) => F.setWave(d, pad(d), waves[v] ?? null), dynamic: (d) => ({ hidden: !F.onCard(d, pad(d)), options: waveOptions(d, pad(d)) }) }),
      ] : [
        // for the table: the internal sound or the file, as LOC says
        base('any', { label: 'Sound', options: SOUNDS.map((_, i) => [i, soundText(i)]), control: 'list', get: (d) => (F.onCard(d, pad(d)) ? CARD + 1 + now(d, pad(d)) : inner(d)), set: (d, v) => { if (F.onCard(d, pad(d))) F.setWave(d, pad(d), waves[v - CARD - 1] ?? null); else F.setSound(d, pad(d), v); }, dynamic: (d) => (F.onCard(d, pad(d)) ? { options: waveOptions(d, pad(d)).map(([i, t]) => [CARD + 1 + i, t]) } : {}) }),
      ]),
      ...ROWS.map(([key, label, page, spec, card]) => base(key, {
        label, ...sub(page), ...spec,
        get: (d) => clamp(F.value(d, pad(d), key), spec.options ? 0 : spec.min, spec.options ? spec.options.length - 1 : spec.max), set: (d, v) => F.setValue(d, pad(d), key, v),
        ...(card ? { dynamic: (d) => ({ hidden: !F.onCard(d, pad(d)) }) } : {}),
      })),
    ];
  }
  function kitParams() {
    const pick = { key: 'pad', label: 'Pad', group: 'Pad', section: 'pad', offset: F.PAD_AT, options: PAD_NAMES.map((t, p) => [p, t]), relayout: true, control: 'list', help: 'The pad the rest of this tab shows', get: padOf, set: (d, v) => { d[F.PAD_AT] = v; } };
    return [pick, ...padParams('pad.', 'Pad', 'pad', padOf), ...PAD_NAMES.flatMap((_, p) => padParams(`p${p}.`, 'Pads', `pad${p}`, () => p))];
  }
  return { PAD_NAMES, soundText, setWaves, waveList, padOf, kitParams };
}

/**
 * The SD card (in a reader, or a copy of it) in the editor: the kits in KITS and the WAV files beside that folder. A card is { label,
 * kits: [{ file, name, ok }], waves: [{ key, name }], long, bad: [{ name, why }], read(file), write(file, bytes) }.
 * selectKit(g, obj): gives the button that selects kit n of the unit itself, when messages can.
 */
export function mpxCard({ F, P, model, pickerId, cardNote, selectKit }) {
  const event = `${pickerId}-card`;
  const cards = new WeakMap(); // the card of each open device
  const cardOf = (g) => cards.get(g) ?? null;
  const setCard = (g, card) => { cards.set(g, card); if (card) P.setWaves(card.waves); g.emit?.(event); };
  const child = async (dir, name) => { for await (const [n, x] of dir.entries()) if (x.kind === 'directory' && n.toLowerCase() === name.toLowerCase()) return x; return null; };
  const bytesOf = async (handle, most) => { const f = await handle.getFile(); return new Uint8Array(await (most ? f.slice(0, most) : f).arrayBuffer()); };
  const isKitName = (n) => /^[^.].*\.kit$/i.test(n), isWave = (n) => /^[^.].*\.wav$/i.test(n);
  // the unit sorts its kits by name, by the character codes
  const order = (a, b) => { const x = F.fileKitName(a.file).toUpperCase(), y = F.fileKitName(b.file).toUpperCase(); return x < y ? -1 : x > y ? 1 : 0; };
  const entry = (file, bytes) => ({ file, name: F.fileKitName(file), ok: F.isKitFile(bytes) });

  /** The card in a folder the user chose: the card itself, or a copy of all of it. */
  async function openFolder(root) {
    const dir = await child(root, 'KITS');
    if (!dir) throw new Error(`No KITS folder in there. Select the SD card of the ${model} itself, or a copy of it. The ${model} makes the folder when it saves its first kit.`);
    const handles = new Map(), kits = [], waves = [], bad = []; let long = 0;
    for await (const [n, x] of dir.entries()) if (x.kind === 'file' && isKitName(n)) { handles.set(n, x); kits.push(entry(n, await bytesOf(x))); }
    for await (const [n, x] of root.entries()) {
      if (x.kind !== 'file' || !isWave(n)) continue;
      const why = F.waveCheck(await bytesOf(x, F.HEAD), (await x.getFile()).size); if (why) { bad.push({ name: n, why }); continue; }
      const w = F.waveOfFile(n); if (w) waves.push(w); else long++;
    }
    waves.sort((a, b) => a.name.localeCompare(b.name)); kits.sort(order);
    return {
      label: root.name || 'SD card', kits, waves, long, bad, read: async (f) => bytesOf(handles.get(f)),
      async write(f, bytes) { const handle = handles.get(f) ?? await dir.getFileHandle(f, { create: true }), w = await handle.createWritable(); await w.write(bytes); await w.close(); handles.set(f, handle); },
    };
  }
  /** A card in memory (demo mode, tests). files: { file name: kit file }. */
  const memoryCard = (files, waves, label = 'Demo card', bad = []) => ({ label, waves, long: 0, bad, files, kits: Object.entries(files).map(([n, b]) => entry(n, b)).sort(order), read: async (f) => files[f], write: async (f, bytes) => { files[f] = bytes; } });
  async function chooseCard(g) {
    if (!window.showDirectoryPicker) throw new Error('This browser cannot open folders: use Chrome, Edge or the desktop app, or open single kit files.');
    let root;
    try { root = await window.showDirectoryPicker({ mode: 'readwrite', id: pickerId }); } catch (err) { if (err?.name === 'AbortError') return null; throw err; }
    g.setBusy?.(1, 'Reading the card');
    try { const card = await openFolder(root); setCard(g, card); return card; } finally { g.setBusy?.(0); }
  }
  /** A kit's number on the unit's display: i01 to i10 in the unit, e01 to e99 on the card. The unit shows no kit names. */
  const kitNumber = (i) => (i < F.CARD_KITS ? `e${String(i + 1).padStart(2, '0')}` : '---');
  async function openKit(g, file) { const c = cardOf(g), d = F.readKit(await c.read(file), F.fileKitName(file)); c.open = file; g.setObjectData('kit', d); return d; }

  /** Write a kit onto the card and read it back. The file it replaces is kept for Put back. */
  async function saveKit(g, d, { form = formDialog, confirm = confirmDialog } = {}) {
    const c = cardOf(g);
    if (!c) throw new Error('Open the card first (Card page).');
    const own = F.kitName(d), fresh = `${F.cleanName(own) || 'KIT'}.KIT`, same = c.kits.find((x) => x.file.toLowerCase() === fresh.toLowerCase());
    const options = [...(same || c.kits.length >= F.CARD_KITS ? [] : [{ value: '', label: `New kit: ${F.fileKitName(fresh)}` }]), ...c.kits.map((x, i) => ({ value: x.file, label: `${kitNumber(i)} ${x.name}` }))];
    const r = await form('Save to the card', [{ key: 'file', label: 'Kit', type: 'select', value: same?.file ?? options[0].value, options }]);
    if (!r) return null;
    const old = c.kits.find((x) => x.file === r.file), file = old?.file ?? fresh;
    if (old && !(await confirm('Replace the kit', `Replace ${old.name}?`, 'Replace'))) return null;
    const copy = Uint8Array.from(d); if (old && F.cleanName(old.name) === old.name) F.setKitName(copy, old.name);
    const bytes = F.writeKit(copy), before = old ? Uint8Array.from(await c.read(file)) : null;
    await c.write(file, bytes);
    const back = await c.read(file);
    if (before) c.before = { file, bytes: before };
    if (!old) { c.kits.push(entry(file, bytes)); c.kits.sort(order); }
    if (back.length !== bytes.length || back.some((b, i) => b !== bytes[i])) throw new Error('The kit read back from the card is not the one written. Write it again, or use Put back, before you take the card out.');
    c.kits.find((x) => x.file === file).ok = true; c.open = file; g.emit?.(event);
    return file;
  }
  async function putBack(g) {
    const c = cardOf(g), b = c?.before; if (!b) return null;
    await c.write(b.file, b.bytes); const back = await c.read(b.file);
    if (back.length !== b.bytes.length || back.some((x, i) => x !== b.bytes[i])) throw new Error('The kit read back from the card is not the one written.');
    const x = c.kits.find((y) => y.file === b.file); if (x) x.ok = F.isKitFile(b.bytes);
    c.before = null; g.emit?.(event); return b.file;
  }
  const numberOf = (g, file) => kitNumber(cardOf(g)?.kits.findIndex((x) => x.file === file) ?? 0);

  const view = { scroll: 0 };
  function cardPage(root, g, def) {
    const obj = def.objects[0], top = h('div.obj-top.groove-top'), body = h('div'), guard = (what, fn) => async () => { try { await fn(); } catch (err) { g.error(err, what); } };
    root.append(top, body);
    const open = (x) => guard('Open the kit', async () => { await openKit(g, x.file); toast(`${x.name} is on the Kit page.`, 'good', 2500); render(); });
    const select = selectKit?.(g, obj);
    function render() {
      const c = cardOf(g); clear(top); clear(body);
      top.append(h('h1', 'Card'),
        h('button.btn.small.primary', { title: `The SD card of the ${model}, or a copy of it on this computer`, onclick: guard('Open the card', async () => { if (await chooseCard(g)) render(); }) }, c ? 'Open another card...' : 'Open the card...'),
        h('button.btn.small', { disabled: !c?.before, title: 'The kit file the last Save to card replaced', onclick: guard('Put back', async () => { const f = await putBack(g); if (f) toast(`${F.fileKitName(f)} is as it was before.`, 'good', 3000); render(); }) }, 'Put back'),
        shortNote(cardNote));
      const row = (first, name, last) => h('tr', h('td', { style: 'width: 8em' }, first), h('td', name), select && h('td', last));
      const wrap = h('div.table-wrap.kit-wrap', { onscroll: () => { view.scroll = wrap.scrollTop; } }, h('table.list', h('thead', h('tr', h('th', ''), h('th', 'Kit'), select && h('th', { title: 'A program change over USB' }, `On the ${model}`))),
        h('tbody', Array.from({ length: select ? F.PRESETS : 0 }, (_, i) => row('', `i${String(i + 1).padStart(2, '0')} (in the unit)`, select(i))),
          (c?.kits ?? []).map((x, i) => row(h('button.btn.small', { disabled: !x.ok, onclick: open(x) }, x.file === c.open ? 'Open again' : 'Open'), `${kitNumber(i)} ${x.name}${x.ok ? '' : ' (damaged)'}`, '')))));
      const waves = c && (c.waves.length || c.long || c.bad.length ? `${c.waves.length} WAV files${c.long ? `, ${c.long} more with names the editor cannot use` : ''}` : 'no WAV files');
      body.append(h('div.card.wide', h('div.row', h('b', c ? c.label : 'No card open'), h('span.muted', { title: c?.long ? 'Give them names of up to 8 letters and digits to use them here' : '' }, c ? `${c.kits.length} kits, ${waves}` : 'Single kits: Open kit file on the Kit page.')), select || c?.kits.length ? wrap : null));
      if (c?.bad.length) body.append(h('div.card.wide', h('b', `WAV files the ${model} does not play`), h('ul.small', c.bad.slice(0, 100).map((x) => h('li', `${x.name}: ${x.why}`))), h('div.small.muted', 'The Samples page converts them.')));
      setTimeout(() => { if (view.scroll) wrap.scrollTop = view.scroll; }, 0);
    }
    const off = g.on(event, render);
    render();
    return { destroy() { off?.(); } };
  }
  return { cardOf, setCard, openFolder, memoryCard, chooseCard, kitNumber, openKit, saveKit, putBack, numberOf, cardPage };
}

/** Kinds of drums by name: [any unit's names, the internal sounds of the kind]. */
const KINDS = [
  [/open.*(hat|hh)|(hat|hh).*op|ohh|\bhh o\b/i, [10]], [/\bhat\b|hi-?hat|\bhh\b|hhcl|chh|cl.*hat/i, [11, 2]], [/crash|splash|china|cym|ride/i, [19]],
  [/rim|stick/i, [17]], [/snare|snr|\bsd\b|\bsn\d?\b/i, [1]], [/clap/i, [3]], [/\btoms?\b|tom\d|tom$/i, [12]], [/kick|kik|\bbd\d?\b|bass ?dr/i, [0, 8, 16]],
];

/**
 * Kits <-> the shared model (core/mainlib/common.js): a kit is a rhythm set of its pads by the notes they stand on. A drum of another
 * unit is found by its name among the open card's WAV files, then among the internal sounds. max: the highest VOL, PAN and TUN, and
 * how many choke groups there are.
 */
export function mpxTranslate({ F, P, SOUNDS, FAMILY, max }) {
  function kitToCommon(d) {
    const notes = P.PAD_NAMES.flatMap((label, p) => {
      const v = (k) => F.value(d, p, k), w = F.onCard(d, p) ? F.wave(d, p) : null; if (F.onCard(d, p) && !w) return [];
      return [{ note: v('mid') & 127, label, name: w ? w.name : SOUNDS[F.sound(d, p)] ?? '', sound: w ? `${w.name}.WAV` : P.soundText(F.sound(d, p)), level: v('vol') / max.vol, pan: v('pan') / max.pan, coarse: v('tun'), fine: 0, ...(max.groups ? { muteGroup: v('cg') } : {}) }];
    });
    const f = F.writeKit(d);
    return { model: COMMON_MODEL, kind: 'rhythm', name: F.kitName(d), notes, extra: { family: FAMILY, model: FAMILY, kit: toBase64(f), match: hashBytes(f.subarray(0x80, F.SUM_END)) } };
  }

  /** What a name asks for: { wave } or { sound }, with exact; or null. */
  function findSound(name, sound = '') {
    const t = String(name).trim().toLowerCase(), wave = t && P.waveList().find((w) => !w.missing && w.name.toLowerCase() === t); if (wave) return { wave, exact: true };
    const at = SOUNDS.findIndex((x) => x.toLowerCase() === t); if (at >= 0) return { sound: at, exact: true };
    const kind = KINDS.find(([re]) => re.test(`${name}`)) ?? KINDS.find(([re]) => re.test(`${sound}`)); if (!kind) return null;
    const i = nearestName(name, kind[1].map((n) => SOUNDS[n]));
    return { sound: kind[1][i >= 0 ? i : 0], exact: false };
  }

  function kitFromCommon(c, base) {
    const r = emptyReport(), pad = base?.length === F.KIT ? base[F.PAD_AT] : 0;
    if (c?.extra?.family === FAMILY && c.extra.kit) { const d = F.readKit(fromBase64(c.extra.kit)); d[F.PAD_AT] = pad; r.mapped.push('the whole kit'); return { data: d, report: r }; }
    const d = F.makeKit(String(c?.name ?? 'KIT')), notes = (c?.notes ?? []).filter((x) => typeof x?.note === 'number'), used = new Set(), free = []; d[F.PAD_AT] = pad;
    let exact = 0, near = 0, tuned = 0; const missing = [];
    const place = (p, x) => {
      used.add(x); F.setValue(d, p, 'mid', x.note & 127); if (max.groups) F.setValue(d, p, 'cg', 0);
      const hit = findSound(x.name || x.sound || x.label || '', x.sound || '');
      if (!hit) missing.push(x.name || x.label || `note ${x.note}`);
      else if (hit.wave) { F.setWave(d, p, hit.wave); F.setOnCard(d, p, 1); } else F.setSound(d, p, hit.sound);
      if (hit?.exact) exact++; else if (hit) near++;
      F.setValue(d, p, 'vol', hit ? (typeof x.level === 'number' ? within(x.level * max.vol, 0, max.vol) : max.vol * 0.9) : 0);
      if (typeof x.pan === 'number') F.setValue(d, p, 'pan', within(x.pan * max.pan, -max.pan, max.pan));
      const semi = (x.coarse || 0) + (x.fine || 0) / 100; if (semi) { F.setValue(d, p, 'tun', within(semi, -max.tun, max.tun)); tuned++; }
      const g = x.muteGroup || 0; if (g > max.groups) r.dropped.push(max.groups ? `mute group ${g} (a kit has sixteen)` : `mute group ${g} (a kit has none)`); else if (max.groups) F.setValue(d, p, 'cg', g);
    };
    for (let p = 0; p < F.PADS; p++) { const x = notes.find((y) => y.note === 36 + p && !used.has(y)); if (x) place(p, x); else free.push(p); }
    for (const x of notes) if (!used.has(x) && free.length) place(free.shift(), x); // the rest, in order, on the pads still free
    for (const p of free) { F.setValue(d, p, 'vol', 0); if (max.groups) F.setValue(d, p, 'cg', 0); }
    if (exact) r.mapped.push(`${exact} sound(s) by name`);
    if (near) r.approximated.push(`${near} sound(s) by the nearest name or kind: listen and choose`);
    if (tuned) r.approximated.push(`tuning (whole semitones, ${max.tun} up or down)`);
    if (missing.length) r.dropped.push(`${missing.length} drum(s) with no sound like it: their pads are silent`);
    if (exact + near) r.mapped.push(`level, pan${max.groups ? ', note and mute group' : ' and note'} of each pad`);
    const left = notes.filter((x) => !used.has(x)).map((x) => x.note); if (left.length) r.dropped.push(`note(s) ${left.join(', ')}: no pad left for them`);
    return { data: d, report: tidy(r) };
  }
  return { kitToCommon, findSound, kitFromCommon };
}

/** What the two definitions share: kit files in and out, the pads table's tables, the files hook. */
export function mpxKit({ F, P, C, KITS, model, kind }) {
  async function openFile(api) {
    const [f] = await (api.pickFiles ?? pickFiles)('.kit', false) ?? [];
    if (f) api.g.setObjectData('kit', F.readKit(new Uint8Array(await f.arrayBuffer()), F.fileKitName(f.name ?? 'KIT')));
  }
  const saveFile = (api) => (api.download ?? downloadBlob)(F.writeKit(api.data), `${F.cleanName(F.kitName(api.data)) || 'KIT'}.KIT`);
  async function saveCard(api) {
    if (!C.cardOf(api.g)) { await C.chooseCard(api.g); if (!C.cardOf(api.g)) return; }
    const f = await C.saveKit(api.g, api.data, { form: api.form, confirm: api.confirm });
    if (f) api.toast(`${F.fileKitName(f)} is written and read back the same. Dismount the card, then select ${C.numberOf(api.g, f)} on the ${model}.`, 'good', 6000);
  }
  /** The tables of a kit: each note once in a table; pads that share a note go to a second one. The key says which pad is which. */
  function padMaps(d) {
    const tables = [];
    for (const [p, label] of P.PAD_NAMES.entries()) {
      const note = F.value(d, p, 'mid') & 127; let t = tables.find((x) => !x.some((y) => y.note === note));
      if (!t) tables.push(t = []);
      t.push({ note, label, p });
    }
    return tables.map((t, i) => ({ key: t.map((x) => `${x.note}:${x.p}`).join(' '), label: i ? `Same notes${i > 1 ? ` ${i}` : ''}` : 'Pads', title: i ? 'Pads that share their note with a pad of the first table. The note plays only the first pad that has it' : 'The pads, by their MIDI notes', kit: { label: '', notes: t.map(({ note, label }) => ({ note, label })) } }));
  }
  const padIn = (key, note) => { const x = String(key).split(' ').find((y) => y.startsWith(`${note}:`)); return x ? Number(x.split(':')[1]) : null; };
  const param = (key, col, note) => { const p = padIn(key, note); return p == null ? null : KITS.get(`p${p}.${col}`) ?? null; };
  const files = [{
    kind: `${kind}-kit`, label: `${model} kit`, accept: '.kit', ext: '.KIT',
    identify: (bytes) => (F.isKitFile(bytes) ? { name: F.kitName(bytes), notes: `A kit file of the ${model}'s card` } : null),
    patches: (bytes) => { const d = F.readKit(bytes); return [{ object: 'kit', name: F.kitName(d), data: d }]; },
    actions: [{ label: 'Open', title: 'On the Kit page', run: async (api, e) => { api.g.setObjectData('kit', F.readKit(Uint8Array.from(e.bytes), e.name)); api.toast('The kit is on the Kit page.', 'good', 2500); } }],
  }];
  return { openFile, saveFile, saveCard, padMaps, param, files };
}
