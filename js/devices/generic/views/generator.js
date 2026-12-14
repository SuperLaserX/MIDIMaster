// Generator page of an object that opts in (obj.generator, views/editor.js): Genetics (children of two sounds: mix,
// morph, mutate, random, with parts kept from the mother), the Morpher (a slider from A to B, a pad over two parameters
// or four sounds, played as it moves) and the Patch Maker (each part from another sound). The logic is
// ../generator.js; this page picks the sounds (the object's page, a file, a memory slot, a child) and sends results the
// way the object is sent (sendMode: the whole object, then only what changed; a change of several messages goes one
// message at a time, each keyed, so a queue never drops part of an NRPN; generator.shorter: the whole object instead
// when it is fewer bytes than the changes). generator.progress (a slow object: a program with thousands of parameters)
// makes the brood child by child with "Making child n of N" shown, and works the morpher's result out when the slider
// pauses instead of at every move. generator.options: a row of switches above the tools, their state given to every
// child, morph and patch made (the definition's allow() reads it); the patch maker says which parts allow() kept as
// the first part's sound. generator.shorter 'time': the whole object when it takes less time to send than the changes
// (the client's bytes per second, its pause before each SysEx message and the definition's gapAfter after a message).
// generator.pause(m) -> ms: the page waits that long after such a message before the next (a unit that switches a
// mode a moment after its message, while the next messages depend on it); every send of the page then goes in order
// through one chain. generator.note: a short line above the tools (shortNote: the first sentence, the rest under More).

import { h, clear, toast, formDialog, downloadBlob, pickFiles, safeFileName, shortNote } from '../../../core/ui/dom.js';
import { sysexMessages } from '../../../core/midi/smf.js';
import { sendOut, objectApi } from '../objects.js';
import { generatorOf, genesOf, rng, brood, child, morph4, morphName, withName, patchMaker, padParams, withPad, sendMode, changeMessages, optionsOf } from '../generator.js';

const HOWS = [['mix', 'Mix'], ['morph', 'Morph'], ['mutate', 'Mutate'], ['random', 'Random']];
const HOW_HELP = 'Mix: each setting from the mother or the father. Morph: in steps from A to B (the first child is A, the last B). Mutate: values between the parents, plus the spread. Random: anything in range (no parents needed).';

export function generatorView(root, g, params, obj) {
  const cfg = generatorOf(obj) || {};
  const { parts } = genesOf(obj);
  const mode = sendMode(obj);
  const page = obj.page || obj.label;
  const what = obj.label.toLowerCase();
  const st = {
    a: null, b: null, c: null, d: null, how: 'mix', n: 16, spread: 0, keep: new Set(), kids: [], sent: null, pick: {},
    t: 0.5, pad: 'params', x: null, y: null, xy: [0.5, 0.5], choice: Object.fromEntries(parts.map((p) => [p.key, 'a'])),
    options: optionsOf(obj),
  };
  const body = h('div.col.gen');
  root.append(body);
  let timer = null;

  const current = () => g.objectData[obj.key] || obj.init();
  const nameOf = (d) => (d ? (obj.name?.(d) ?? [].concat(obj.nameField || [])[0]?.get(d) ?? '') : '');
  const shown = (d) => nameOf(d).trim() || `(${what})`;
  const can = (needs) => !g.cannot || g.can(needs);

  // ------------------------------------------------------------ sending
  // a change of several messages (an NRPN: four controllers) goes one message at a time, each with its own key: queued
  // behind a whole object, one key for all of them would keep only the last (a newer change of the same parameter still
  // replaces its older queued messages, in place and in order)
  // generator.pause: sends go in order through one chain, waiting after the messages it names
  let chain = Promise.resolve();
  const inOrder = (fn) => { if (!cfg.pause) { fn(); return; } chain = chain.then(fn).catch((err) => { try { g.error(err, 'Send'); } catch { /* the next send still goes */ } }); };
  const pauseAfter = (m) => { try { return Number(cfg.pause?.(m)) || 0; } catch { return 0; } };
  const sendChange = (c) => {
    const one = (m, i) => sendOut(g, [m], c.out.length > 1 ? `${obj.key}:${c.key}:${i}` : `${obj.key}:${c.key}`);
    if (!cfg.pause) { c.out.forEach(one); return; }
    inOrder(async () => {
      for (const [i, m] of c.out.entries()) {
        one(m, i);
        const ms = pauseAfter(m);
        if (ms) await new Promise((r) => setTimeout(r, ms));
      }
    });
  };
  function sendWhole(d) {
    if (!obj.sendAll) { for (const c of changeMessages(obj, st.sent || current(), d, g.ctx, { partial: true })) sendChange(c); return true; }
    const needs = obj.sendAll.needs ?? obj.needs;
    if (!can(needs)) { toast(g.cannot(needs), 'warn'); return false; }
    const whole = obj.sendAll.build(d, g.ctx);
    inOrder(() => sendOut(g, whole, `${obj.key}:generator`));
    return true;
  }
  const msgsOf = (out) => (!out ? [] : Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out : [out]);
  const bytes = (out) => msgsOf(out).reduce((n, m) => n + m.length, 0);
  // shorter 'time': ms to send, at the client's pace (each SysEx message waits its pause, and the device's own pause
  // after a message, def.gapAfter: e.g. the time a unit takes to load a whole program; device-client.js)
  const after = (m) => { try { return Number(g.def?.gapAfter?.(m)) || 0; } catch { return 0; } };
  const ms = (out) => {
    const gap = g.client?.s?.minGap ?? g.def?.minGap ?? 0, bps = g.client?.s?.bytesPerSecond || 3125;
    return msgsOf(out).reduce((t, m) => t + (m.length * 1000) / bps + (m[0] === 0xf0 ? gap : 0) + after(m), 0);
  };
  const cost = cfg.shorter === 'time' ? ms : bytes;
  function sendChanges(from, d) {
    const list = changeMessages(obj, from, d, g.ctx, { partial: mode === 'params' });
    if (!list) return sendWhole(d);
    // generator.shorter: the whole object when it is shorter than the changes (a morph between two sequences changes
    // hundreds of steps: thousands of NRPN bytes against one edit buffer); 'time': when it is quicker to send
    if (cfg.shorter && mode === 'auto' && obj.sendAll && list.reduce((n, c) => n + cost(c.out), 0) > cost(obj.sendAll.build(d, g.ctx))) return sendWhole(d);
    for (const c of list) sendChange(c);
    return true;
  }
  /** d to the unit: the whole object (or, without one, the changed parameters). */
  function play(d) {
    if (mode === 'none') { toast(`This ${what} goes to the unit from its own page.`, 'info'); return; }
    if (mode === 'params' ? sendChanges(st.sent || current(), d) : sendWhole(d)) st.sent = Uint8Array.from(d);
  }
  /** d to the unit as the morpher moves: the whole object once, then only what changed ('all': the whole each time).
   *  d may be a function giving it (worked out when the pause comes, for a slow object: generator.progress). */
  function stream(d) {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (mode === 'none') return;
      if (typeof d === 'function') d = d();
      if (!d) return;
      const ok = mode === 'all' || (mode === 'auto' && !st.sent) ? sendWhole(d) : sendChanges(st.sent || current(), d);
      if (ok) st.sent = Uint8Array.from(d);
    }, 120);
  }
  const toEditor = (d) => { g.setObjectData(obj.key, d); toast(`${shown(d)}: on the ${page} page`, 'good', 1800); };

  // ------------------------------------------------------------ files and memory
  const slots = obj.slots;
  const banksOf = () => (typeof slots.banks === 'function' ? slots.banks(g.ctx) : slots.banks) || [];
  const countOf = (bank) => (typeof slots.count === 'function' ? slots.count(bank, g.ctx) : slots.count);
  const slotText = (bank, i) => `${slots.slotLabel ? slots.slotLabel(bank, i) : i + 1} ${g.slotNames?.[obj.key]?.get(`${bank}:${i}`) ?? ''}`.trim();

  async function readItems(file) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (cfg.file?.read) return cfg.file.read(bytes, file.name);
    const msgs = sysexMessages(bytes);
    const items = (g.def?.libraryItems?.(msgs) || []).filter((it) => it.object === obj.key && it.data)
      .map((it) => ({ data: Uint8Array.from(it.data), name: it.name ?? nameOf(it.data), label: it.label }));
    if (items.length) return items;
    const one = obj.fromSyx?.(msgs, g.ctx);
    if (!one) throw new Error(`No ${what} in ${file.name}.`);
    return [{ data: Uint8Array.from(one), name: nameOf(one) }];
  }
  async function fromFile(title) {
    const [file] = await pickFiles(cfg.file?.accept || '.syx,.mid');
    if (!file) return null;
    const items = await readItems(file);
    if (items.length === 1) return items[0].data;
    const r = await formDialog(`${title} from ${file.name}`, [{ key: 'i', label: obj.label, type: 'select', value: '0',
      options: items.map((it, i) => ({ value: String(i), label: `${it.label || i + 1}  ${it.name ?? ''}`.trim() })) }], 'Load');
    return r ? items[Number(r.i)].data : null;
  }
  async function fromSlot(bank, i) {
    const d = await slots.fetch(objectApi(g, obj), bank, i);
    g.setSlotName?.(obj.key, bank, i, slots.name?.(d) ?? nameOf(d));
    return d;
  }
  async function store(d) {
    const banks = banksOf().filter(([b]) => slots.writable?.(b, g.ctx) !== false);
    if (!banks.length) return;
    let bank = banks[0][0];
    if (banks.length > 1) {
      const r = await formDialog(`Store ${shown(d)}`, [{ key: 'bank', label: 'Bank', type: 'select', value: String(bank), options: banks.map(([v, l]) => ({ value: String(v), label: l })) }], 'Next');
      if (!r) return;
      bank = banks.find(([v]) => String(v) === r.bank)[0];
    }
    const r = await formDialog(`Store ${shown(d)}`, [{ key: 'i', label: 'Slot', type: 'select', value: '0',
      options: Array.from({ length: countOf(bank) }, (_, i) => ({ value: String(i), label: slotText(bank, i) })) }], 'Store', `Replaces the ${what} in that slot.`);
    if (!r) return;
    const i = Number(r.i);
    sendOut(g, slots.store(bank, i, g.ctx, d), `${obj.key}:store`);
    g.setSlotName?.(obj.key, bank, i, slots.name?.(d) ?? nameOf(d));
    toast(`Stored in ${slotText(bank, i)}`, 'good');
  }
  async function save(d) {
    if (cfg.file?.save) { const f = await cfg.file.save(d); downloadBlob(f.bytes, f.name); return; }
    const bytes = obj.toSyx(d, g.ctx);
    downloadBlob(Uint8Array.from(Array.isArray(bytes?.[0]) ? bytes.flat() : bytes), `${safeFileName(`${g.entry?.model || ''} ${nameOf(d) || obj.label}`)}.syx`);
  }

  /** Buttons that choose a sound: the object's page, a file, a memory slot (the bank and slot shown stay across redraws). */
  function picker(key, title, onPick) {
    const out = [h('button.btn.small', { title: `The ${what} on the ${page} page`, onclick: () => onPick(Uint8Array.from(current())) }, `${page} page`)];
    out.push(h('button.btn.small', { title: cfg.file?.label || 'A .syx file', onclick: async () => {
      try { const d = await fromFile(title); if (d) onPick(d); } catch (err) { toast(err.message, 'warn'); }
    } }, 'File…'));
    if (slots?.fetch && banksOf().length) {
      const was = (st.pick[key] ??= { bank: String(banksOf()[0][0]), slot: '0' });
      const bankSel = h('select', { 'aria-label': 'Bank' }, banksOf().map(([v, l]) => h('option', { value: String(v), selected: String(v) === was.bank }, l)));
      const slotSel = h('select', { 'aria-label': 'Slot', onchange: () => { was.slot = slotSel.value; } });
      const fill = () => { clear(slotSel).append(...Array.from({ length: countOf(bankOf()) }, (_, i) => h('option', { value: String(i), selected: String(i) === was.slot }, slotText(bankOf(), i)))); };
      const bankOf = () => banksOf().find(([v]) => String(v) === bankSel.value)?.[0] ?? banksOf()[0][0];
      bankSel.addEventListener('change', () => { was.bank = bankSel.value; was.slot = '0'; fill(); });
      fill();
      const needs = slots.needs ?? obj.needs;
      const read = async () => {
        try { g.setBusy?.(1, `Reading ${slotText(bankOf(), Number(slotSel.value))}`); onPick(await fromSlot(bankOf(), Number(slotSel.value))); } catch (err) { g.error(err, `Read the ${what}`); } finally { g.setBusy?.(0); }
      };
      out.push(bankSel, slotSel, h('button.btn.small', can(needs) ? { title: `Read this ${what} from the unit`, onclick: read } : { disabled: true, title: g.cannot(needs) }, 'Read'));
    }
    return h('div.row.gen-picker', out);
  }
  const parent = (key, label) => h('div.col.gen-parent', h('b', `${label}: ${st[key] ? shown(st[key]) : 'none'}`),
    picker(key, label, (d) => { st[key] = d; st.sent = null; render(); }));

  function rowButtons(d) {
    const writable = slots?.store && banksOf().some(([b]) => slots.writable?.(b, g.ctx) !== false);
    return [
      mode !== 'none' ? h('button.btn.small', { title: 'Send to the unit to hear it (nothing is stored)', onclick: () => play(d) }, 'Play') : null,
      h('button.btn.small', { title: `Open it on the ${page} page`, onclick: () => toEditor(d) }, 'Edit'),
      writable ? h('button.btn.small', { title: 'Write it into a memory slot of the unit', onclick: () => store(d).catch((err) => g.error(err, 'Store')) }, 'Store…') : null,
      cfg.file?.save || obj.toSyx ? h('button.btn.small', { title: cfg.file?.saveLabel || 'Save as a .syx file', onclick: () => save(d).catch((err) => g.error(err, 'Save')) }, 'Save') : null,
    ];
  }

  // ------------------------------------------------------------ the morpher
  const pads = padParams(obj);
  // a knob's text on the pad lists: its card and label, or its part's label where that repeats (two timbres' Cutoff)
  const padText = (() => {
    const plain = (p) => `${p.group}: ${p.label}`;
    const n = new Map();
    for (const p of pads) n.set(plain(p), (n.get(plain(p)) || 0) + 1);
    const { partOf } = genesOf(obj);
    return (p) => (n.get(plain(p)) > 1 ? `${parts.find((x) => x.key === partOf.get(p.key))?.label ?? p.group}: ${p.label}` : plain(p));
  })();
  const morphed = () => {
    if (st.pad === 'four') return st.a && st.b ? morph4(obj, [st.a, st.b, st.c, st.d], st.xy[0], st.xy[1], { ctx: g.ctx, options: st.options }) : null;
    return st.a && st.b ? child(obj, st.a, st.b, 'morph', { t: st.t, keep: ['name'], ctx: g.ctx, options: st.options }) : null;
  };
  const result = () => {
    const m = morphed();
    if (st.pad === 'four') return m;
    return st.x || st.y ? withPad(obj, m || current(), [[st.x, st.xy[0]], [st.y, st.xy[1]]], { ctx: g.ctx }) : m;
  };
  function moved() {
    // the pad alone moves the page's own sound: the unit holds it already
    const padOnly = () => { if (!st.sent && mode === 'auto' && st.pad !== 'four' && !(st.a && st.b) && (st.x || st.y)) st.sent = Uint8Array.from(current()); };
    if (cfg.progress) { padOnly(); stream(result); return; } // a slow object: worked out once the slider pauses
    const d = result();
    if (!d) return;
    if (!st.sent && !morphed() && mode === 'auto') st.sent = Uint8Array.from(current());
    stream(d);
  }

  // ------------------------------------------------------------ the page
  function genetics() {
    const howSel = h('select', { 'aria-label': 'How', title: HOW_HELP, onchange: () => { st.how = howSel.value; } },
      HOWS.map(([v, t]) => h('option', { value: v, selected: v === st.how }, t)));
    const nSel = h('select', { 'aria-label': 'Children', onchange: () => { st.n = Number(nSel.value); } },
      [8, 16, 32].map((n) => h('option', { value: String(n), selected: n === st.n }, `${n} children`)));
    const spreadSel = h('select', { 'aria-label': 'Spread', title: 'Mutate only: how far values may go beyond the parents (a share of each range)', onchange: () => { st.spread = Number(spreadSel.value); } },
      [0, 0.05, 0.1, 0.25].map((s) => h('option', { value: String(s), selected: s === st.spread }, `Spread ${Math.round(s * 100)} %`)));
    const keepBoxes = parts.map((p) => h('label.small.gen-keep', h('input', { type: 'checkbox', checked: st.keep.has(p.key), onchange: (e) => { if (e.target.checked) st.keep.add(p.key); else st.keep.delete(p.key); } }), ` ${p.label}`));
    const generate = async () => {
      if (st.how !== 'random' && (!st.a || !st.b)) { toast('Choose both parents (A and B) first.', 'warn'); return; }
      const a = st.a || current();
      const opts = { random: rng(Date.now()), keep: [...st.keep], spread: st.spread, ctx: g.ctx, options: st.options };
      if (!cfg.progress) { st.kids = brood(obj, a, st.b || a, st.how, st.n, opts); render(); return; }
      // a slow object: child by child, the page showing how far it is (the same children brood() makes)
      if (st.making) return;
      st.making = true;
      const kids = [];
      try {
        for (let i = 0; i < st.n; i++) {
          g.setBusy?.(1, `Making child ${i + 1} of ${st.n}`);
          await new Promise((r) => setTimeout(r, 0));
          kids.push(child(obj, a, st.b || a, st.how, { ...opts, t: st.n > 1 ? i / (st.n - 1) : 0.5 }));
        }
        st.kids = kids;
        render();
      } catch (err) { g.error(err, 'Generate'); } finally { st.making = false; g.setBusy?.(0); }
    };
    return h('div.card', h('div.card-head', h('h2', `${obj.label} Genetics`)),
      h('p.muted.small', { title: `${HOW_HELP} Ticked parts keep the mother's settings. Names are bred too.` }, 'Two parents make a brood of children. Play them, keep the good ones.'),
      parent('a', 'Mother (A)'), parent('b', 'Father (B)'),
      h('div.row', howSel, nSel, spreadSel, h('button.btn.primary', { onclick: generate }, 'Generate'),
        h('button.btn.small', { title: 'Swap mother and father', onclick: () => { [st.a, st.b] = [st.b, st.a]; st.sent = null; render(); } }, 'Swap A / B')),
      h('div.small.gen-keeps', h('span.muted', 'Keep the mother\'s: '), keepBoxes),
      st.kids.length ? h('div.table-wrap', h('table.list.gen-kids', h('tbody', st.kids.map((d, i) => h('tr',
        h('td.mono.muted', String(i + 1)), h('td', shown(d)),
        h('td.row.slot-btns', ...rowButtons(d),
          h('button.btn.small', { title: 'Make this child the mother', onclick: () => { st.a = d; st.sent = null; render(); } }, 'As A'),
          h('button.btn.small', { title: 'Make this child the father', onclick: () => { st.b = d; st.sent = null; render(); } }, 'As B'))))))) : null);
  }

  function morpher() {
    const tLabel = h('span.small.mono', `${Math.round(st.t * 100)} % B`);
    const slider = h('input.grow', { type: 'range', min: 0, max: 100, value: Math.round(st.t * 100), 'aria-label': 'From A to B',
      oninput: () => { st.t = Number(slider.value) / 100; tLabel.textContent = `${Math.round(st.t * 100)} % B`; moved(); } });
    const padSel = h('select', { 'aria-label': 'Pad', onchange: () => { st.pad = padSel.value; st.sent = null; render(); } },
      [['params', 'Pad: two settings'], ['four', 'Pad: four sounds (A, B, C, D)']].map(([v, t]) => h('option', { value: v, selected: v === st.pad }, t)));
    const opt = (sel) => [h('option', { value: '' }, '(none)'), ...pads.map((p) => h('option', { value: p.key, selected: p.key === sel }, padText(p)))];
    const xSel = h('select', { onchange: () => { st.x = xSel.value || null; } }, opt(st.x));
    const ySel = h('select', { onchange: () => { st.y = ySel.value || null; } }, opt(st.y));
    const dot = h('div.gen-dot');
    const place = () => { dot.style.left = `calc(${st.xy[0] * 100}% - 6px)`; dot.style.top = `calc(${(1 - st.xy[1]) * 100}% - 6px)`; };
    place();
    const corners = st.pad === 'four' ? [['bl', 'A'], ['br', 'B'], ['tl', 'C'], ['tr', 'D']].map(([at, t]) => h(`span.gen-corner.${at}`, t)) : null;
    const pad = h('div.gen-pad', { tabindex: 0, role: 'slider', 'aria-label': 'Morph pad (arrow keys move it)',
      title: st.pad === 'four' ? 'A bottom left, B bottom right, C top left, D top right' : 'Across and up set the two chosen settings' }, corners, dot);
    const setXY = (x, y) => { st.xy = [Math.max(0, Math.min(1, x)), Math.max(0, Math.min(1, y))]; place(); moved(); };
    const fromEvent = (e) => { const r = pad.getBoundingClientRect(); setXY((e.clientX - r.left) / r.width, 1 - (e.clientY - r.top) / r.height); };
    pad.addEventListener('pointerdown', (e) => { pad.setPointerCapture?.(e.pointerId); fromEvent(e); });
    pad.addEventListener('pointermove', (e) => { if (e.buttons) fromEvent(e); });
    pad.addEventListener('keydown', (e) => {
      const step = e.shiftKey ? 0.1 : 0.02;
      const move = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key];
      if (move) { e.preventDefault(); setXY(st.xy[0] + move[0], st.xy[1] + move[1]); }
    });
    const keep = () => {
      const d = result();
      if (!d) { toast('Choose A and B first.', 'warn'); return; }
      toEditor(st.a && st.b ? withName(obj, d, morphName(obj, st.a, st.b)) : d);
    };
    return h('div.card', h('div.card-head', h('h2', `${obj.label} Morpher`)),
      h('p.muted.small', { title: `Every amount moves from A to B in a straight line; lists and switches change half way. ${mode === 'auto' ? `The first move sends the whole ${what}, then only what changed.` : ''} The pad sets two settings on top, or blends four sounds.` },
        mode === 'none' ? 'Slide from A to B; Keep opens the result.' : 'Slide from A to B; the result plays on the unit as you move.'),
      st.pad === 'four' ? null : h('div.row', h('span', 'A'), slider, h('span', 'B'), tLabel),
      h('div.row.gen-morph', pad,
        h('div.col', padSel,
          st.pad === 'four' ? [parent('c', 'C (top left)'), parent('d', 'D (top right)')]
            : [h('label.field', 'Pad across', xSel), h('label.field', 'Pad up', ySel)],
          h('button.btn.small', { title: `Open the result as it sounds now on the ${page} page`, onclick: keep }, `Keep on the ${page} page`))));
  }

  function maker() {
    const sources = () => ({ a: st.a, b: st.b, p: current(), ...Object.fromEntries(st.kids.slice(0, 8).map((d, i) => [`k${i}`, d])) });
    const choices = [['a', 'A'], ['b', 'B'], ['p', `${page} page`], ...st.kids.slice(0, 8).map((_, i) => [`k${i}`, `Child ${i + 1}`])];
    const sel = (key) => h('select', { 'aria-label': key, onchange: (e) => { st.choice[key] = e.target.value; } },
      choices.map(([v, t]) => h('option', { value: v, selected: st.choice[key] === v }, t)));
    const build = () => {
      const src = sources();
      const base = src[st.choice[parts[0]?.key]] || current();
      const skipped = new Set();
      const d = patchMaker(obj, base, src, st.choice, { ctx: g.ctx, options: st.options, skipped });
      if (mode !== 'none') play(d);
      toEditor(d);
      // parts the definition's rule kept as the first part's sound (e.g. an operator with another role there)
      if (skipped.size) {
        const why = (cfg.options || []).filter((o) => st.options[o.key]).map((o) => o.label).join(', ');
        toast(`${parts.filter((p) => skipped.has(p.key)).map((p) => p.label).join(', ')}: kept as in ${choices.find(([v]) => v === st.choice[parts[0].key])?.[1] ?? 'the first part'}${why ? ` (${why})` : ''}`, 'info', 5000);
      }
    };
    return h('div.card', h('div.card-head', h('h2', 'Patch Maker')),
      h('p.muted.small', { title: `A new ${what} put together part by part from others; a part whose sound is not chosen yet stays as the first part's sound.` }, 'Take each part from another sound.'),
      h('div.table-wrap', h('table.list.gen-parts', h('tbody', parts.map((p) => h('tr', h('td', p.label), h('td', sel(p.key))))))),
      h('div.row', h('button.btn', { onclick: build }, mode === 'none' ? `Build and open` : 'Build, play and open')));
  }

  /** The definition's switches (generator.options), for every tool on the page. */
  function optionRow() {
    if (!cfg.options?.length) return null;
    return h('div.row.small.gen-options', cfg.options.map((o) => h('label.gen-option', { title: o.help || '' },
      h('input', { type: 'checkbox', checked: !!st.options[o.key], onchange: (e) => { st.options[o.key] = e.target.checked; } }), ` ${o.label}`)));
  }

  function render() {
    clear(body).append(cfg.note ? shortNote(cfg.note) : null, optionRow(), genetics(), cfg.morph === false ? null : morpher(), maker());
  }
  render();
  return { destroy: () => clearTimeout(timer) };
}
