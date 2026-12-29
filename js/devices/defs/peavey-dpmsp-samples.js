// The Samples page of the Peavey DPM-SP and SP+: its waves as WAV files and back, by the MIDI Sample Dump Standard. What the unit's own
// programs do with the messages (run in an emulator, docs/devices/peavey-dpmsp.md):
//
// - A sample number is a wave number, 0 to 199. A request for an empty one, or one that does not fit, is answered with Cancel (7D).
// - A dump to a number that is there would replace that wave: the editor sends to empty numbers only. The new wave is called "wave??".
// - Words have 16 bits; loops, forward and in both directions, come back as they were sent. Packets are numbered on from the last dump.
// - Of a stereo wave only the left side is sent.
import { wavOf, openOne, askNew, wordsText, khz, checkOf, toB64, fromB64, PICK } from '../../core/sample/keep.js';
import { SampleDump, rateFromPeriod } from '../../core/midi/sds.js';
import { zipBytes } from '../../core/disk/zipwrite.js';
import { h, clear, toast, confirmDialog, formDialog, pickFiles, downloadBlob, shortNote } from '../../core/ui/dom.js';
import { startTransfer } from '../generic/dumpjob.js';
import { withArticle } from '../../core/article.js';
import * as D from './peavey-dpmsp-data.js';

const NAME = 'DPM-SP', ID = 'peavey-dpmsp', DEV = 0x7f, { M } = D, MOST = 16 * 1048576;
const SILENT = `The ${NAME} did not answer. Check the cables in both directions.`;
const long = (s) => (s < 90 ? `about ${Math.max(1, Math.round(s))} seconds` : `about ${Math.round(s / 60)} minutes`), seconds = (words) => (words / 40) * 0.047;
const word4 = (d, at) => ((d[at] << 24) | (d[at + 1] << 16) | (d[at + 2] << 8) | d[at + 3]) >>> 0, put4 = (d, at, v) => d.set([v >>> 24, (v >> 16) & 255, (v >> 8) & 255, v & 255], at);
const three = (b, i) => b[i] | (b[i + 1] << 7) | (b[i + 2] << 14), to3 = (v) => [v & 127, (v >> 7) & 127, (v >> 14) & 127], sds = (sub, ...l) => Uint8Array.from([0xf0, 0x7e, DEV, sub, ...l, 0xf7]);
const isWave = (m) => m[1] === 0x7e && [1, 2, 0x7d].includes(m[3]), pcmOf = (values) => Int16Array.from(values, (v) => v - 32768);
/** What the header of a wave says of its sound. */
export function soundOf(d) {
  const words = word4(d, 0x20), start = word4(d, 0x24), end = word4(d, 0x28), period = word4(d, 0x30) || 22676;
  return { words, period, rate: rateFromPeriod(period), stereo: !!(d[0x0e] & 0x20), loop: d[0x0e] & 0x80 && end > start ? { start, end, alternate: !!(d[0x0e] & 0x40) } : null };
}

async function transfer(g, title, direction, fn) { await g.client?.drain?.(); return startTransfer(g, { title, direction, stopped: 'Stopped.', done: () => null, run: fn }); }
const DONE = (m) => m.kind === 'answer';
export function sampleTools() {
  const ask = async (io, bytes, take, wait = 2500) => { const p = io.waitFor((m) => { const x = D.parse(m); return !!x && (take(x) || (x.kind === 'answer' && !!x.code)); }, wait); io.send(bytes); const m = await p; if (!m) throw new Error(SILENT); return D.parse(m); };
  const header = async (io, n) => { const x = await ask(io, M.ask('wave', n), (m) => m.kind === 'wave' && m.n === n); return x.kind === 'wave' ? x.data : null; };
  async function readList(io) {
    const l = await ask(io, M.list('wave'), (m) => m.kind === 'list' && m.of === 'wave', 5000), out = []; if (l.kind !== 'list') return { waves: [], free: null };
    for (const [i, x] of l.items.entries()) { const d = await header(io, x.n); if (d) out.push({ n: x.n, name: D.nameOf(d), data: d, ...soundOf(d) }); io.progress(i + 1, l.items.length, `Wave ${x.n}`); }
    const s = await ask(io, M.space(), (m) => m.kind === 'space'); return { waves: out, free: s.free ?? null, total: s.total ?? null };
  }
  async function readOne(io, s, progress = () => {}) {
    let m = io.waitFor(isWave, 5000); io.send(sds(3, s.n & 127, s.n >> 7)); m = await m; if (!m) throw new Error(SILENT);
    const other = `Wave ${s.n} has changed. Read the list again.`; if (m[3] !== 1 || three(m, 10) !== s.words) { io.send(sds(0x7d, 0)); throw new Error(other); }
    const out = new Uint16Array(s.words); let at = 0, next = null, bad = 0, p = io.waitFor(isWave, 5000); io.send(sds(0x7f, 0));
    while (at < out.length) {
      m = await p; if (!m) throw new Error('The sound stopped arriving. Try again.'); if (m[3] !== 2) throw new Error(other);
      let x = 0; for (let i = 1; i < m.length - 2; i++) x ^= m[i];
      if ((x & 127) !== m.at(-2) || m.length !== 127 || (next !== null && m[4] !== next)) { if (++bad > 20) { io.send(sds(0x7d, m[4])); throw new Error('The sound arrives damaged. Check the cables.'); } p = io.waitFor(isWave, 5000); io.send(sds(0x7e, next ?? m[4])); continue; }
      for (let i = 5; i < 125 && at < out.length; i += 3) out[at++] = (m[i] << 9) | (m[i + 1] << 2) | (m[i + 2] >> 5);
      next = (m[4] + 1) & 127; if (at < out.length) p = io.waitFor(isWave, 5000); io.send(sds(0x7f, m[4])); progress(at / out.length);
    }
    return out;
  }
  const fileOf = (s) => `${String(s.n).padStart(3, '0')} ${(s.name || 'wave').replace(/[\\/:*?"<>|]/g, '_').trim()}`;
  async function save(g, list, { save: put = downloadBlob } = {}) {
    const total = list.reduce((a, s) => a + s.words, 0);
    const files = await transfer(g, list.length === 1 ? `Reading wave ${list[0].n}` : `Reading ${list.length} waves`, 'read', async (io) => {
      const out = []; let before = 0;
      for (const s of list) {
        const v = await readOne(io, s, (f) => io.progress(Math.round(before + f * s.words), total, `Wave ${s.n}`)), file = `${fileOf(s)}.wav`;
        out.push({ name: file, bytes: wavOf(v, s.rate, s.loop, 16) }, { name: `${fileOf(s)}.json`, bytes: new TextEncoder().encode(JSON.stringify({ device: ID, file, rate: s.rate, words: v.length, check: checkOf(v), wave: toB64(s.data) })) });
        before += s.words; await io.wait(60);
      }
      return out;
    });
    if (!files) return null;
    const name = list.length === 1 ? `${fileOf(list[0])}.zip` : 'dpm-sp-waves.zip'; put(zipBytes(files), name, 'application/zip');
    toast(`Saved ${list.length === 1 ? 'one wave' : `${list.length} waves`} as WAV in ${name}.`, 'good', 6000); return files;
  }
  const side = (bytes) => { try { const s = JSON.parse(new TextDecoder().decode(bytes)); return s?.device === ID && s.wave ? s : null; } catch { return null; } };
  const freeOf = (used, most) => Array.from({ length: most }, (_, n) => n).find((n) => !used.has(n)) ?? null;
  /** A WAV or AIFF file becomes a new wave, with a tone, a map and a preset when asked for. -> the new wave's number, or null. */
  async function add(g, { pick = pickFiles, form = formDialog } = {}) {
    const picked = []; for (const f of await pick(PICK, true)) picked.push({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
    if (!picked.length) return null;
    const there = await transfer(g, 'Reading the list of waves', 'read', readList); if (!there) return null;
    const n = freeOf(new Set(there.waves.map((s) => s.n)), D.COUNT.wave); if (n === null) throw new Error('All 200 wave numbers are in use. Delete a wave on the unit first.');
    const room = there.free === null ? MOST : there.free * 1024, r = await openOne(picked, { readSide: side, mine: (s) => s.device === ID, words: Math.min(room, MOST), bits: 16 });
    let values, loop, period, own = null, text = '';
    if (r.values) { own = fromB64(r.side.wave); if (own.length !== D.SIZE.wave) throw new Error('The settings file is damaged.'); ({ values } = r); own[0x0e] |= 0x80; const s = soundOf(own); ({ loop, period } = s); own[0x0e] = fromB64(r.side.wave)[0x0e]; /* (the loop goes along when it is off, too) */ text = `${wordsText(values.length)} words, as the unit had them${r.changed ? ', with the sound of the changed file' : ''}.`; } else {
      const rate = Math.min(48000, r.sound.rate), x = await askNew({ g, form }, r, { model: NAME, words: Math.min(room, 2097151), bits: 16, rates: [...new Set([rate, 48000, 44100, 32000, 22050, 16000, 11025])].map((hz) => ({ hz, text: (w) => long(seconds(w)) })) }); if (!x) return null;
      ({ values, loop, text } = x); period = Math.round(1e9 / x.rate.hz);
    }
    const words = values.length; if (words < 2) throw new Error('The sound is too short.');
    const go = await form('Send sample', [{ key: 'name', label: 'Name', type: 'text', value: (own ? D.nameOf(own) : r.name).slice(0, D.NAME), maxLength: D.NAME }, { key: 'make', label: 'Also make', type: 'select', value: 'tone', options: [{ value: 'none', label: 'Nothing' }, { value: 'tone', label: 'A tone' }, { value: 'preset', label: 'A tone, a map and a preset' }] }, { key: 'check', label: 'Check', type: 'select', value: 'no', options: [{ value: 'no', label: 'None' }, { value: 'yes', label: 'Read it back' }] }], 'Send',
      `It becomes wave ${n}, an empty number, and replaces nothing. ${wordsText(words)} words take ${long(seconds(words))}.`); if (!go) return null;
    const name = String(go.name ?? '').trim() || 'wave', made = [`wave ${n}`];
    const done = await transfer(g, `Sending "${r.name}"`, 'send', async (io) => {
      const dump = new SampleDump({ send: (b) => { if (!io.signal.aborted) io.send(b); else g.transport.send(Uint8Array.from(b)); }, on: (e, f) => g.transport.on(e, f) }, DEV); io.signal.addEventListener('abort', () => dump.cancel(), { once: true });
      if (await header(io, n)) throw new Error('The waves in the unit have changed. Read the list again.'); // (this number would be replaced)
      const label = (f) => `${wordsText(Math.round(f * words))} of ${wordsText(words)} words`;
      try { await dump.send(pcmOf(values), { number: n, sampleRate: 1e9 / period, ...(loop ? { loop: true, loopStart: loop.start, loopEnd: loop.end, alternate: loop.alternate } : {}), onProgress: (f) => io.progress(Math.round(f * words), words, label(f)), strict: SILENT }); } catch (e) { if (/rejected the sample header/.test(e.message)) throw new Error(`The ${NAME} refused the sound. Its sample memory is full.`); throw e; }
      await io.wait(300); const d = await header(io, n); if (!d) throw new Error('The sound was sent, but it could not be read back.');
      const store = async (kind, at, data) => { const a = await ask(io, M.dump(kind, at, data), DONE); if (a.code) throw new Error(`The wave is there. The ${NAME} refused ${withArticle(kind)}: ${D.ERRORS[a.code] ?? a.code}.`); };
      const x = d.slice(); D.setName(x, name); if (own) { x[0x0e] = (x[0x0e] & 0x7f) | (own[0x0e] & 0x80); x[0x0f] = own[0x0f]; for (const [a, b] of [[0x18, 0x20], [0x24, 0x30], [0x36, 0x38]]) x.set(own.slice(a, b), a); if (word4(x, 0x1c) >= words) put4(x, 0x1c, words - 1); }
      await store('wave', n, x);
      if (go.make !== 'none') {
        const next = async (kind) => { const l = await ask(io, M.list(kind), (m) => m.kind === 'list' && m.of === kind, 5000), f = freeOf(new Set((l.items ?? []).map((i) => i.n)), D.COUNT[kind]); if (f === null) throw new Error(`The wave is there, but there is no empty ${kind}.`); return f; };
        const t = await next('tone'), tone = D.init.tone(name); tone[0x0f] = n; await store('tone', t, tone); made.push(`tone ${t}`);
        if (go.make === 'preset') { const m = await next('map'), map = D.init.map(name); map[D.FIRST_ZONE + 1] = t; await store('map', m, map); const p = await next('preset'), preset = D.init.preset(name); for (const o of D.LAYERS) preset.fill(m, o + 2, o + 6); await store('preset', p, preset); made.push(`map ${m}`, `preset ${p}`); }
      }
      if (go.check === 'yes') { const back = await readOne(io, { n, words }, (f) => io.progress(Math.round(f * words), words, label(f))); if (back.some((v, i) => v !== values[i])) throw new Error('The sound was read back different. Send it again.'); }
      return true;
    });
    if (!done) return null;
    toast(`"${name}": ${made.join(', ')}. ${text}${r.ignored.length ? ` Not used: ${r.ignored.join(', ')}.` : ''} Save the bank on the unit's disk: its memory is empty after power off.`, 'good', 12000); return n;
  }
  /** Two mono waves become one stereo wave with the number of the left one; the right one's number is empty then. */
  async function merge(g, list, form = formDialog) {
    const mono = list.filter((s) => !s.stereo); if (mono.length < 2) throw new Error('There must be two mono waves.');
    const options = mono.map((s) => ({ value: String(s.n), label: `${s.n} ${s.name}` }));
    const x = await form('Merge as stereo', [{ key: 'left', label: 'Left', type: 'select', value: options[0].value, options }, { key: 'right', label: 'Right', type: 'select', value: options[1].value, options }], 'Merge', 'The unit makes one stereo wave of both. It takes the number of the left wave, and the right wave is gone. The right side cannot be read over MIDI after that, so save both as WAV first.');
    if (!x) return false; if (x.left === x.right) throw new Error('Select two different waves.');
    return transfer(g, 'Merging two waves', 'send', async (io) => { const a = await ask(io, M.merge(Number(x.left), Number(x.right)), DONE, 60000); if (a.code) throw new Error(`The ${NAME} refused it: ${D.ERRORS[a.code] ?? a.code}.`); toast('Merged.', 'good'); return true; });
  }
  return { readList, readOne, save, add, merge, transfer };
}

// ------------------------------------------------------------------ the page
export function samplesPage() {
  const T = sampleTools(), lists = new WeakMap(); // the list as last read, while the unit's pages are open
  function view(root, g) {
    const buttons = h('div.row'), content = h('div.col'); let busy = false;
    const run = (what, f) => async () => { if (busy) return; busy = true; draw(); try { await f(); } catch (e) { toast(`${what}: ${e.message}`, 'bad', 12000); } finally { busy = false; draw(); } };
    const read = async () => { const l = await T.transfer(g, 'Reading the list of waves', 'read', T.readList); if (l) lists.set(g, l); };
    const saveAll = async (list) => { const words = list.reduce((a, s) => a + s.words, 0), left = list.some((s) => s.stereo) ? ' Of a stereo wave only the left side is sent.' : ''; if (await confirmDialog('Save as WAV', `${list.length === 1 ? '1 wave' : `${list.length} waves`} with ${wordsText(words)} words. This takes ${long(seconds(words))}.${left}`, 'Read')) await T.save(g, list); };
    const button = (label, title, f, off = false) => h('button.btn', { type: 'button', title, disabled: off || busy, onclick: f }, label);
    function draw() {
      const l = lists.get(g), list = l?.waves;
      clear(buttons).append(
        button('Read list', 'Read which waves are in the unit', run('Read list', read)),
        button('Save all as WAV', list?.length ? 'A WAV file and its settings for each wave, in a ZIP file' : 'First read the list', run('Save all as WAV', () => saveAll(list)), !list?.length),
        button('Import WAV…', 'A WAV or AIFF file, or a ZIP file saved here, becomes a new wave', run('Import WAV', async () => { if (await T.add(g) !== null) await read(); })),
        button('Merge as stereo…', list?.length > 1 ? 'Two mono waves become one stereo wave' : 'First read the list', run('Merge as stereo', async () => { if (await T.merge(g, list)) await read(); }), !(list?.length > 1)));
      clear(content);
      if (!list) { content.append(h('p.muted', 'The list was not read yet.')); return; }
      if (l.free !== null) content.append(h('p', `Free: ${wordsText(l.free)} of ${wordsText(l.total)} kwords.`));
      if (!list.length) { content.append(h('p.muted', 'There are no waves in the unit.')); return; }
      content.append(h('div.table-wrap', h('table.table', h('thead', h('tr', ...['Wave', 'Name', 'Type', 'Words', 'Length', 'Rate', 'Loop', ''].map((t) => h('th', t)))), h('tbody', list.map((s) => h('tr',
        h('td', String(s.n)), h('td', s.name), h('td', s.stereo ? 'stereo' : 'mono'), h('td', wordsText(s.words)), h('td', `${(s.words / s.rate).toFixed(2)} s`), h('td', khz(s.rate)), h('td', s.loop ? `from ${wordsText(s.loop.start)}` : '-'),
        h('td', button('Save as WAV', 'Read this wave and save it as a WAV file', run('Save as WAV', () => saveAll([s]))))))))));
    }
    root.append(
      h('div.card.col', h('div.card-title', h('h2', 'Waves in the unit')), buttons,
        shortNote('A new sound always goes to an empty number. Nothing is replaced or deleted from here.'),
        shortNote('A saved ZIP file makes the same wave again: the sound, the rate, the name, the pitch and the loop.'),
        shortNote('The memory of the unit is empty after power off. Save the bank to its disk.')),
      h('div.card.col', content));
    draw();
  }
  return { key: 'samples', label: 'Samples', icon: '∿', view };
}

// ------------------------------------------------------------------ the unit's side, for demo mode
export function simulateSamples(st) {
  let out = null, into = null, counter = 0; const answer = (sub, n = 0) => Uint8Array.from([0xf0, 0x7e, 0, sub, n & 127, 0xf7]);
  const packet = () => {
    if (out.at >= out.words.length) { out = null; return []; }
    const b = [0x7e, 0, 2, counter & 127]; for (let i = 0; i < 40; i++) { const w = out.words[out.at + i] ?? 32768; b.push(w >> 9, (w >> 2) & 127, (w & 3) << 5); }
    out.at += 40; counter++; return [Uint8Array.from([0xf0, ...b, b.reduce((x, y) => x ^ y, 0), 0xf7])];
  };
  return (b) => {
    if (b[1] !== 0x7e) return null;
    if (b[3] === 3) {
      const n = b[4] | (b[5] << 7), d = st.wave.get(n); if (!d) return [answer(0x7d, counter)]; const s = soundOf(d); out = { words: st.sounds.get(n), at: 0 };
      return [Uint8Array.from([0xf0, 0x7e, 0, 1, b[4], b[5], 16, ...to3(s.period), ...to3(s.words), ...to3(s.loop?.start ?? 0), ...to3(s.loop?.end ?? 0), s.loop ? (s.loop.alternate ? 1 : 0) : 0x7f, 0xf7])];
    }
    if (b[3] === 1) { const words = three(b, 10); if (words > st.free * 1024) return [answer(0x7d)]; into = { n: b[4] | (b[5] << 7), period: three(b, 7), words: new Uint16Array(words), at: 0, loop: [three(b, 13), three(b, 16)], type: b[19] }; return [answer(0x7c), answer(0x7f)]; }
    if (b[3] === 2 && into) {
      for (let i = 5; i < 125 && into.at < into.words.length; i += 3) into.words[into.at++] = (b[i] << 9) | (b[i + 1] << 2) | (b[i + 2] >> 5);
      if (into.at >= into.words.length) { const d = D.setName(D.init.wave(), 'wave??'); d[0x0e] = into.type === 0x7f ? 0 : into.type ? 0xc0 : 0x80; put4(d, 0x1c, into.words.length - 1); put4(d, 0x20, into.words.length); put4(d, 0x24, into.loop[0]); put4(d, 0x28, into.loop[1]); put4(d, 0x30, into.period); st.wave.set(into.n, d); st.sounds.set(into.n, into.words); st.free -= Math.ceil(into.words.length / 1024); into = null; }
      return [answer(0x7f, b[4])];
    }
    if (b[3] === 0x7f && out) return packet(); if (b[3] === 0x7e && out) { out.at -= 40; counter--; return packet(); }
    if (b[3] === 0x7d) { out = null; into = null; } return [];
  };
}
