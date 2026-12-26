// Yamaha A3000 (1997, OS version 2), A4000 and A5000 (1999): samplers with 128 programs of up to 999 samples or sample banks, three effects (A5000
// six), and waves in their memory. One editor, made for each of the three. Everything travels as SysEx, the waves too (yamaha-aseries-wire.js); their
// floppy disks are read and written as images (yamaha-aseries-disk.js). Checked by running their OS 2.00 and 1.50 (tools/yamaha/a3000_emu.mjs,
// a5000_emu.mjs, tests/yamaha-a3000-emu.test.js, yamaha-a4000-emu.test.js); docs/devices/yamaha-a3000.md, yamaha-a4000.md.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes, paramIO, clamp, tidy, adsr } from './translate-helpers.js';
import { each } from './yamaha-aseries-models.js';
import { make as wire } from './yamaha-aseries-wire.js';
import { make as paramsOf } from './yamaha-aseries-params.js';
import { make as soundOf } from './yamaha-aseries-sound.js';
import { make as sim } from './yamaha-aseries-sim.js';
import { make as link } from './yamaha-aseries-link.js';
import { make as pagesOf } from './yamaha-aseries-pages.js';

export const make = each((M) => {
const W = wire(M), P = paramsOf(M), S = soundOf(M);
const { simulator } = sim(M);
const { NAME, LISTS, cur, silent, dev, three, open, busy, wait, ask, catalog, setCatalog, SETTLE, noteBulk, stillBusy, askProgram, PROGRAM_MS } = link(M);
const { samplesPage, sequencesPage, diskPage, panelPage } = pagesOf(M);

const { nameOf, bulk } = W;
const TAG = { program: 'PG', sample: 'SP', bank: 'SB' }, KIND = { PG: 'program', SP: 'sample', SB: 'bank' }, WORD = { program: 'program', sample: 'sample', bank: 'sample bank' };

const ASKS = new Set([13, 15, 16, 18]); // the places in the wave
const states = new WeakMap(), stateOf = (x) => { const key = x?.loadedKeys ?? x?.loaded ?? x ?? states; if (!states.has(key)) states.set(key, {}); return states.get(key); };
const nameAt = (kind) => (kind === 'program' ? three(cur.program + 1) : cur.cat?.[LISTS[kind]][cur[kind]]);
const took = (kind, d, x) => { stateOf(x)[kind] = nameOf(d); if (kind === 'program') cur.names[Number(nameOf(d)) - 1] = W.text(d, 0x40, 8); };
/** Is what the page shows the object chosen in the unit? Else a change here must not reach another one. */
const own = (kind, d, ctx) => { const n = stateOf(ctx)[kind]; return !!n && n === nameOf(d) && n === nameAt(kind); };
async function read(api, kind) {
  if (kind !== 'program' || !cur.cat) await catalog(api); const name = nameAt(kind); if (!name) throw new Error(`The ${NAME} holds no ${WORD[kind]}.${kind === 'bank' ? ' New bank makes one.' : ' The Samples page can send one.'}`);
  const p = await (kind === 'program' ? askProgram(api.g, name) : ask(api.g, TAG[kind], name, 9000)); if (!p) throw new Error(`The ${NAME} did not send ${WORD[kind]} "${name}".`); took(kind, p.data, api.g); return p.data;
}
const reload = async (kind, api) => { const d = await read(api, kind); api.setData?.(d, { fromUnit: true }); api.refresh?.(); return d; };

// ------------------------------------------------------------------ writing
/** After a whole sample: the unit does not compute its equalizer, detune and dephase from the record, but it does from the settings. */
function settle(kind, d, ctx) {
  const ch = dev(ctx), off = kind === 'bank' ? 0x30 : 0, on = (n) => kind !== 'bank' || P.flagged(d, n), set = (n, v) => W.setObject([2, n, 0], v, 1, ch), out = [];
  if ([49, 50, 51].some(on)) out.push(set(50, d[0xeb - off])); for (const [n, at] of [[29, 0xda], [30, 0xdb]]) { const v = W.s8(d[at - off]); if (v && on(n)) out.push(set(n, 0), set(n, v)); }
  return out.length ? [W.pick(nameOf(d), W.TAGS[TAG[kind]], ch), ...out] : [];
}
/** An object as messages; the waves, samples and banks that it names must be there or come before it. */
const whole = (kind, d, ctx) => [open(ctx), ...W.bulks(TAG[kind], nameOf(d), d, dev(ctx)), ...(kind === 'program' ? [] : settle(kind, d, ctx))];
function missing(kind, d) {
  if (!cur.cat) return []; const c = cur.cat; if (kind === 'sample') return S.waveNames(d).filter((n) => !c.waves.includes(n)).map((n) => `wave "${n}"`);
  if (kind === 'bank') return W.members(d).filter((n) => !c.samples.includes(n)).map((n) => `sample "${n}"`); return W.links(d).filter((x) => !c[x.type === W.SB ? 'banks' : 'samples'].includes(x.name)).map((x) => `${x.type === W.SB ? 'bank' : 'sample'} "${x.name}"`);
}
const some = (l) => `${l.slice(0, 3).join(', ')}${l.length > 3 ? ` and ${l.length - 3} more` : ''}`;
function sendOver(kind, given, ctx) {
  const d = Uint8Array.from(given), gone = missing(kind, d); if (kind === 'program') W.setName(d, nameAt(kind)); else if (!nameOf(d)) W.setName(d, 'No name');
  if (kind === 'sample' && (gone.length || !S.waveNames(d).length)) throw new Error(gone.length ? `The ${NAME} does not hold ${some(gone)}. Send the sound first: Samples page or Disk page.` : 'This sample has no wave. Read one from the unit, or send a sound on the Samples page.');
  const l = cur.cat?.[LISTS[kind]], n = nameOf(d); if (l) { if (!l.includes(n)) l.push(n); cur[kind] = l.indexOf(n); } took(kind, d, ctx); if (cur.g?.objectData) cur.g.objectData[kind] = d; return whole(kind, d, ctx);
}
/** Sends an object made here and reads it back: the unit leaves out what it does not find. */
async function sendAndRead(api, kind, d, say) {
  await busy(api, async () => { for (const m of whole(kind, d, api.g.ctx)) await api.g.client.send(m); api.g.setBusy?.(1, `Sending "${nameOf(d)}"`); await wait(SETTLE.ms); if (kind !== 'program') { await catalog(api); cur[kind] = Math.max(0, cur.cat[LISTS[kind]].indexOf(nameOf(d))); } const there = await reload(kind, api), lost = kind === 'bank' ? W.members(d).filter((n) => !W.members(there).includes(n)) : [];
    if (lost.length) api.toast(`The ${NAME} did not add ${some(lost.map((n) => `"${n}"`))}: a sample can be in one bank only.`, 'warn', 8000); else api.toast(say, 'good', 4000); });
}
/** ms after a message until the unit takes the next one. It reads without a pause, 80 KB in a row were checked; settings are done in order. */
function gapAfter(b) {
  if (W.asked(b)) return 20; if (b[3] === 0x7a) { noteBulk(b.length); return 30; }
  return b[3] === 0x58 && b[4] === 1 && b[5] === 2 && ASKS.has(b[6]) ? stillBusy() : 0; // (it is followed by a request for the sample)
}
const needOwn = (kind, api) => { if (cur.cat && own(kind, api.data, api.g)) return true; api.toast(`This ${WORD[kind]} is not the one in the ${NAME}: get it from the device or send it first.`, 'warn', 6000); return false; };

const choices = (l, type) => l.map((n) => ({ value: `${type}${n}`, label: type === 'b' ? `${n} (bank)` : n }));
async function addToProgram(api) {
  if (!needOwn('program', api)) return; const d = Uint8Array.from(api.data), there = new Set(W.links(d).map((x) => x.name)), c = await catalog(api), l = [...choices(c.banks, 'b'), ...choices(c.samples, 's')].filter((x) => !there.has(x.value.slice(1)));
  if (!l.length) { api.toast('Every sample is in this program.', 'warn', 5000); return; } if (W.linkCount(d) >= W.MAX_LINKS) { api.toast('This program is full.', 'warn', 5000); return; }
  const r = await api.form('Add sample', [{ key: 'what', label: 'Sample or bank', type: 'select', value: l[0].value, options: l }], 'Add'); if (!r) return; const name = r.what.slice(1), type = r.what[0] === 'b' ? W.SB : W.SP;
  await sendAndRead(api, 'program', W.addLink(d, name, type), `"${name}" is in program ${nameOf(d)}.`); if (!W.links(cur.g.objectData?.program ?? d).some((x) => x.name === name)) api.toast(`The ${NAME} did not add "${name}": a sample in a bank of the program cannot be in it once more.`, 'warn', 8000);
}
async function dropFromProgram(api) {
  if (!needOwn('program', api)) return; const d = Uint8Array.from(api.data), l = W.links(d); if (!l.length) { api.toast('There is no sample in this program.', 'warn', 5000); return; }
  const r = await api.form('Remove sample', [{ key: 'i', label: 'Sample', type: 'select', value: '0', options: l.map((x, i) => ({ value: String(i), label: `${i + 1} ${x.name}${x.type === W.SB ? ' (bank)' : ''}` })) }], 'Remove', 'The sample stays in the memory of the unit.'); if (!r) return; await sendAndRead(api, 'program', W.dropLink(d, Number(r.i)), `"${l[Number(r.i)].name}" is out of program ${nameOf(d)}.`);
}
async function newBank(api) {
  const c = await catalog(api); if (!c.samples.length) { api.toast(`The ${NAME} holds no sample.`, 'warn', 5000); return; }
  const r = await api.form('New bank', [{ key: 'name', label: 'Name', type: 'text', value: 'New bank' }, { key: 'first', label: 'First sample', type: 'select', value: c.samples[0], options: c.samples.map((n) => ({ value: n, label: n })) }], 'Add'); if (!r) return;
  const name = W.clean(r.name).slice(0, 16).trim(); if (!name || c.banks.includes(name)) { api.toast(name ? `There is a bank "${name}" already.` : 'A bank needs a name.', 'warn', 5000); return; } await sendAndRead(api, 'bank', W.addMember(S.newBank(name), r.first), `Bank "${name}" added.`);
}
async function addToBank(api) {
  if (!needOwn('bank', api)) return; const d = Uint8Array.from(api.data), c = await catalog(api), there = W.members(d), l = c.samples.filter((n) => !there.includes(n)); if (!l.length || there.length >= W.MAX_MEMBERS) { api.toast(l.length ? 'This bank is full.' : 'Every sample is in this bank.', 'warn', 5000); return; }
  const r = await api.form('Add sample', [{ key: 'name', label: 'Sample', type: 'select', value: l[0], options: l.map((n) => ({ value: n, label: n })) }], 'Add'); if (r) await sendAndRead(api, 'bank', W.addMember(d, r.name), `"${r.name}" is in the bank.`);
}
async function dropFromBank(api) {
  if (!needOwn('bank', api)) return; const d = Uint8Array.from(api.data), l = W.members(d); if (l.length < 2) { api.toast('A bank keeps at least one sample.', 'warn', 5000); return; }
  const r = await api.form('Remove sample', [{ key: 'i', label: 'Sample', type: 'select', value: '0', options: l.map((n, i) => ({ value: String(i), label: `${i + 1} ${n}` })) }], 'Remove', 'The sample stays in the memory of the unit.'); if (r) await sendAndRead(api, 'bank', W.dropMember(d, Number(r.i)), `"${l[Number(r.i)]}" is out of the bank.`);
}
async function release(api) {
  if (!needOwn('bank', api)) return; const d = Uint8Array.from(api.data), l = [...P.bankNames()].filter(([n]) => P.flagged(d, n)); if (!l.length) { api.toast('Each sample keeps its own settings already.', 'warn', 5000); return; }
  const r = await api.form('Release setting', [{ key: 'n', label: 'Setting', type: 'select', value: 'all', options: [{ value: 'all', label: `All ${l.length}` }, ...l.map(([n, t]) => ({ value: String(n), label: t.join(', ') }))] }], 'Release', 'Each sample of the bank plays its own value again.'); if (!r) return;
  for (const [n] of l) if (r.n === 'all' || Number(r.n) === n || (n >= 49 && n <= 51 && r.n >= 49 && r.n <= 51)) P.setFlag(d, n, false); await sendAndRead(api, 'bank', d, 'Released.');
}
async function readNames(api) { await busy(api, async () => { for (let i = 0; i < W.PROGRAMS; i++) { api.g.setBusy?.(1, `Reading the names: ${i + 1} of ${W.PROGRAMS}`); const p = await askProgram(api.g, three(i + 1)); if (!p) throw silent(); cur.names[i] = W.text(p.data, 0x40, 8); } api.refresh?.(); }); }

// ------------------------------------------------------------------ changes as they are made
const PLACES = new Set(['start', 'end', 'loopStart', 'loopEnd']);
const objectParam = (kind) => (p, _v, d, ctx) => {
  if (!p.io || !own(kind, d, ctx)) return []; const ch = dev(ctx), at = p.get(d); if (cur.asked?.kind === kind) cur.asked.later.push([p, at]);
  const out = [W.pick(nameOf(d), W.TAGS[TAG[kind]], ch), W.setObject(p.io.addr, at, p.io.bytes, ch)]; if (kind === 'sample' && PLACES.has(p.key)) { cur.asked = { kind, later: [] }; out.push(W.ask('SP', nameOf(d), ch)); } return out;
};
/** The unit keeps the places inside the wave: they are read again; what was changed meanwhile stands. */
const receive = (kind) => (raw, d) => { if (raw[3] !== 0x7a || cur.asked?.kind !== kind) return null; const p = W.parse(raw); if (p?.tag !== TAG[kind] || p.name !== nameOf(d)) return null; const o = p.data; for (const [q, v] of cur.asked.later) if (!PLACES.has(q.key)) q.set(o, v); cur.asked = null; return o; };

// ------------------------------------------------------------------ the shared synth model
const FAMILY = M.later ? 'yamaha-a4000' : 'yamaha-a3000', PITCH_WAVES = ['saw', 'triangle', 'square', 'sample-hold'];
const TYPES = { 0: ['off'], 1: ['lpf', 12], 2: ['lpf', 24], 3: ['hpf', 12], 4: ['hpf', 24], 5: ['bpf', 12], 6: ['notch', 12], 7: ['lpf', 18] };
function translator(kind, params) {
  const { get } = paramIO(params), r7 = (v) => v / 127, slow = (v) => 1 - v / 127, okay = (d) => !!d?.length && W.goodSize(TAG[kind], d) && d[0] === W.TAGS[TAG[kind]];
  return {
    toCommon: (d) => {
      const [type, slope] = TYPES[get(d, 'filter')] ?? ['lpf', 12];
      return {
        model: COMMON_MODEL, kind: 'patch', name: nameOf(d), voice: { mode: get(d, 'mono') ? 'mono' : 'poly', portamento: { on: !!get(d, 'porta') }, bendUp: get(d, 'bend'), bendDown: get(d, 'bend') },
        osc: [{ wave: `sample:${FAMILY}`, coarse: get(d, 'coarse'), fine: get(d, 'fine') }], mix: { balance: -1 }, pitch: { lfo1: r7(get(d, 'lfoPitch')), env: get(d, 'pRange') / 63 },
        filter: { type, ...(slope ? { slope } : {}), cutoff: r7(get(d, 'cutoff')), resonance: get(d, 'q') / 31, envDepth: get(d, 'fL1') / 127, env: adsr(slow(get(d, 'fAttack')), slow(get(d, 'fDecay')), clamp(get(d, 'fL2'), 0, 127) / 127, slow(get(d, 'fRelease'))) },
        amp: { level: r7(get(d, 'level')), env: adsr(slow(get(d, 'aAttack')), slow(get(d, 'aDecay')), r7(get(d, 'aSustain')), slow(get(d, 'aRelease'))) },
        lfo: [{ wave: PITCH_WAVES[get(d, 'lfoWave')], rate: r7(get(d, 'lfoSpeed')), fade: r7(get(d, 'lfoDelay')) }], velocity: { on: true, depths: { amp: get(d, 'velSens') / 127, filter: clamp(get(d, 'velCut'), -63, 63) / 63 } },
        extra: { family: FAMILY, model: M.id, kind, record: toBase64(d), match: hashBytes(d.slice(0x40)) },
      };
    },
    fromCommon(c, start) {
      const r = emptyReport(), x = c.extra; if ((x?.family === FAMILY || (M.later && x?.family === 'yamaha-a3000')) && x.kind === kind && x.record) { const d = S.upgrade(fromBase64(x.record)); if (okay(d)) { r.mapped.push(kind === 'bank' ? 'the whole bank' : 'the whole sample'); r.approximated.push(kind === 'bank' ? 'its samples by name: they must be in the unit' : 'its wave by name: it must be in the unit'); return { data: d, report: r }; } }
      const d = okay(start) ? Uint8Array.from(start) : kind === 'bank' ? S.newBank() : S.newSample(), { set } = paramIO(params, r), f = c.filter || {}, e = c.amp?.env || {}, o = (c.osc || []).find(Boolean) || {}, l = (c.lfo || []).find(Boolean), v = c.velocity?.on === false ? {} : c.velocity?.depths || {}; if (c.name) W.setName(d, c.name);
      const put = (k, val, what, m = 127, lo = 0) => { if (Number.isFinite(val)) set(d, k, clamp(val * m, lo, m), what); }, rate = (k, t, what) => { if (Number.isFinite(t)) set(d, k, clamp((1 - t) * 127, 0, 127), what); };
      put('level', c.amp?.level, 'level'); rate('aAttack', e.attack, 'amp attack'); rate('aDecay', e.decay, 'amp decay'); put('aSustain', e.sustain, 'amp sustain'); rate('aRelease', e.release, 'amp release');
      if (Number.isFinite(o.coarse)) set(d, 'coarse', clamp(o.coarse + 12 * (c.voice?.octave || 0), -127, 127), 'tuning'); if (Number.isFinite(o.fine)) set(d, 'fine', clamp(o.fine, -63, 63));
      if (f.type) set(d, 'filter', { lpf: f.slope >= 24 ? 2 : f.slope === 18 ? 7 : 1, hpf: f.slope >= 24 ? 4 : 3, bpf: 5, notch: 6, off: 0 }[f.type] ?? 1, 'filter type'); put('cutoff', f.cutoff, 'filter cutoff'); put('q', f.resonance, 'resonance', 31);
      if (Number.isFinite(f.envDepth)) { put('fL1', f.envDepth, 'filter envelope amount', 127, -127); if (f.env) { rate('fAttack', f.env.attack, 'filter attack'); rate('fDecay', f.env.decay, 'filter decay'); rate('fRelease', f.env.release, 'filter release'); put('fL2', (f.env.sustain ?? 0) * f.envDepth, 'filter sustain', 127, -127); } }
      if (l) { const w = PITCH_WAVES.indexOf(l.wave); if (w >= 0) set(d, 'lfoWave', w, 'LFO wave'); else r.approximated.push('LFO wave: as a triangle'); if (w < 0) set(d, 'lfoWave', 1); put('lfoSpeed', l.rate, 'LFO rate'); put('lfoDelay', l.fade, 'LFO delay'); } put('lfoPitch', c.pitch?.lfo1, 'vibrato');
      put('velSens', v.amp, 'velocity to level', 127, -127); put('velCut', v.filter, 'velocity to filter', 63, -63); if (c.voice?.mode) set(d, 'mono', c.voice.mode === 'poly' ? 0 : 1, 'voices'); if (c.voice?.portamento) set(d, 'porta', c.voice.portamento.on ? (M.later ? 3 : 1) : 0, 'portamento'); if (Number.isFinite(c.voice?.bendUp)) set(d, 'bend', clamp(Math.abs(c.voice.bendUp), 0, 24), 'pitch bend');
      r.dropped.push('the waves: it plays those of the sample it starts from'); if (c.effects?.modulation?.level || c.effects?.delay?.level || c.effects?.reverb?.level) r.dropped.push('effects: they belong to a program'); return { data: d, report: tidy(r) };
    },
  };
}

// ------------------------------------------------------------------ pages
const sent = (p, d) => (p.io.out ? p.io.out(p.get(d)) : p.get(d));
const sParams = P.sampleParams(false), bParams = P.sampleParams(true), yParams = P.systemParams();
const listOf = (kind) => () => (cur.cat?.[LISTS[kind]].length ? cur.cat[LISTS[kind]].map((n, i) => [i, n]) : [[0, 'None read yet']]), target = (kind, label, options) => ({ label, title: `The ${WORD[kind]} of the ${NAME} edited here`, options, value: () => cur[kind], set: (v) => { cur[kind] = Number(v); } });
const CHARS = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).filter((c) => c !== '"').join('');
const nameField = (kind) => ({ length: 16, chars: CHARS, help: `The ${NAME} cannot rename by MIDI: Send makes a new ${WORD[kind]} with this name`, get: nameOf, set: (d, t) => W.setName(Uint8Array.from(d), t) });
const KEEPS = `The ${NAME} forgets everything when it is switched off. Save to its disk, or as files on the Samples and Disk pages. After a send it says "MIDI Bulk was received": press OK on it.`;
const warning = (kind) => () => { const d = cur.g?.objectData?.[kind]; if (!d || !cur.g?.loadedKeys?.has(kind)) return `No ${WORD[kind]} was read from the ${NAME} yet: changes are not sent.`; return own(kind, d, cur.g) ? null : `This ${WORD[kind]} is not in the ${NAME}: changes are not sent before Send.`; };
const question = (kind) => () => { const n = nameAt(kind), d = cur.g?.objectData?.[kind]; return kind === 'program' ? `Replaces program ${n} in the ${NAME}.` : d && cur.cat?.[LISTS[kind]].includes(nameOf(d)) ? `Replaces ${WORD[kind]} "${nameOf(d)}" in the ${NAME}.` : `Adds ${WORD[kind]} "${d ? nameOf(d) : ''}" to the ${NAME}.`; };
const sendAll = (kind) => ({ memory: true, label: 'Send', title: `Send this ${WORD[kind]} to the ${NAME}`, question: question(kind), build: (d, ctx) => sendOver(kind, d, ctx) });
const files = (kind) => ({ toSyx: (d) => whole(kind, d, null), fromSyx: (l) => { for (const m of l) { const p = W.parse(m); if (p?.tag === TAG[kind] && W.goodSize(p.tag, p.data)) return p.data; } return null; } });
const env = (a, levels, start, bipolar) => ({ envelope: { rates: a, levels, start, sustain: 1, ...(bipolar ? { bipolar: true } : {}) } });
const groupInfo = { 'Amplitude envelope': env(['aAttack', 'aDecay', 'aRelease'], ['aTop', 'aSustain', 'aLast'], 'aInit'), 'Filter envelope': env(['fAttack', 'fDecay', 'fRelease'], ['fL1', 'fL2', 'fL3'], 'fL0', true), 'Pitch envelope': env(['pAttack', 'pDecay', 'pRelease'], ['pL1', 'pL2', 'pL3'], 'pL0', true) };
const sound = (kind, params) => ({ key: kind, params, sections: P.SECTIONS, cols: 3, groupInfo, name: nameOf, nameField: nameField(kind), target: target(kind, kind === 'bank' ? 'Bank' : 'Sample', listOf(kind)), fetch: (api) => busy(api, () => read(api, kind)), sendParam: objectParam(kind), sendAll: sendAll(kind), warning: warning(kind), ...files(kind), ...translator(kind, params) });

/** The samples of a program as the page has them: 128, or more once a program holds more (the page is then opened again); the table shows 128 at a time. */
const places = { size: P.STEP, first: 0, of: null, params: P.programParams(), sections: P.programSections() };
function fit(g) {
  const d = g?.objectData?.program; if (!d) return; const n = W.linkCount(d), size = Math.max(P.STEP, Math.ceil(n / P.STEP) * P.STEP);
  if (places.of !== nameOf(d) || places.first >= n) { places.first = 0; places.of = nameOf(d); }
  if (size > places.size) { Object.assign(places, { size, params: P.programParams(size), sections: P.programSections(size) }); queueMicrotask(() => g.nav?.('program')); }
}
async function otherPlaces(api) {
  const n = W.linkCount(api.data), l = Array.from({ length: Math.ceil(n / P.STEP) }, (_, i) => ({ value: String(i * P.STEP), label: `${i * P.STEP + 1}-${Math.min(n, (i + 1) * P.STEP)}` }));
  const r = await api.form('Samples in the table', [{ key: 'first', label: 'Samples', type: 'select', value: String(places.first), options: l }], 'Show', 'The Section list has every sample.'); if (r) { places.first = Number(r.first); api.refresh?.(); }
}
const program = {
  key: 'program', page: 'Program', icon: '▤', label: 'Program', autoLoad: true, mainlib: false, generator: false, init: () => S.newProgram(), get params() { return places.params; }, get sections() { return places.sections; }, cols: 3, ...(M.later ? { groupInfo: { 'Step wave': { note: 'Each step sets the level of the program LFO, 0 to 127.' } } } : {}), name: (d) => W.text(d, 0x40, 8), target: target('program', 'Program', () => cur.names.map((n, i) => [i, `${three(i + 1)}${n ? ` ${n}` : ''}`])),
  nameField: { length: 8, chars: CHARS, help: 'Up to 8 characters', get: (d) => W.text(d, 0x40, 8), set: (d, t) => W.putText(Uint8Array.from(d), 0x40, t, 8), send: (d, ctx, before) => { if (!own('program', before, ctx)) return null; took('program', d, ctx); return [W.pick(nameOf(d), W.PG, dev(ctx)), W.setText([1, 0], W.text(d, 0x40, 8), 8, dev(ctx))]; } },
  fetch: (api) => busy(api, () => read(api, 'program')), sendParam: objectParam('program'), sendAll: sendAll('program'), warning: warning('program'), note: KEEPS, ...files('program'), emptySection: (s) => (/^s\d/.test(String(s)) ? 'There is no sample at this place of the program.' : null),
  multi: { tab: 'samples', label: 'Samples', count: (d) => Math.max(0, Math.min(P.STEP, W.linkCount(d) - places.first)), section: (i) => `s${places.first + i + 1}`, partLabel: (i) => `Sample ${places.first + i + 1}`, channels: [[-1, 'As the sample'], ...P.CHANNELS],
    columns: [{ label: 'Sample', params: ['Sample'] }, { label: 'MIDI channel', params: ['MIDI channel'], role: 'channel' }, { label: 'Level', params: ['Level'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Low key', params: ['Low key'] }, { label: 'High key', params: ['High key'] }, { label: 'Output', params: ['Main output'] }, { label: 'Solo', params: ['Solo'] }], note: 'Levels, pans and rates are added to those of the sample. Add sample puts one in; it plays on its own keys and channel.' },
  actions: [{ label: 'Add sample', title: 'Put a sample or a sample bank of the unit into this program', run: addToProgram }, { label: 'Remove sample', title: 'Take a sample out of this program', run: dropFromProgram }, { label: 'More samples', title: 'The table shows 128 samples at a time', available: (g) => { fit(g); return W.linkCount(g?.objectData?.program ?? S.newProgram()) > P.STEP; }, run: otherPlaces }, { label: 'Read names', title: 'Read the names of all 128 programs, about a minute', run: readNames }],
};
const sample = {
  ...sound('sample', sParams), page: 'Sample', icon: '♪', label: 'Sample', size: W.SIZE.SP, init: () => S.newSample(), receive: receive('sample'), note: `${KEEPS} The sound itself: Samples page.`,
  generator: { send: 'params', parts: [{ key: 'filter', label: 'Filter', groups: ['Filter', 'Filter velocity'] }, { key: 'amp', label: 'Amplitude envelope', groups: ['Amplitude envelope'] }, { key: 'fenv', label: 'Filter envelope', groups: ['Filter envelope'] }, { key: 'penv', label: 'Pitch envelope', groups: ['Pitch envelope'] }, { key: 'lfo', label: 'LFO', groups: ['LFO', 'LFO depth'] }, { key: 'eq', label: 'Equalizer', groups: ['Equalizer'] }, { key: 'level', label: 'Level and expand', groups: ['Level', 'Expand'] }] },
};
const bank = {
  ...sound('bank', bParams.filter((p) => !PLACES.has(p.key))), page: 'Sample bank', icon: '♫', label: 'Sample bank', generator: false, init: () => S.newBank(), note: 'Several samples played as one. A setting changed here is set for all its samples; Release setting gives each its own again.',
  actions: [{ label: 'New bank', title: 'Make a sample bank', run: newBank }, { label: 'Add sample', title: 'Put a sample into this bank', run: addToBank }, { label: 'Remove sample', title: 'Take a sample out of this bank', run: dropFromBank }, { label: 'Release setting', title: 'Let each sample keep its own value of a setting again', run: release }],
};
const system = {
  key: 'system', page: 'Setup', icon: '⚙', label: 'Settings of the unit', size: W.SIZE.SY, mainlib: false, generator: false, init: S.newSystem, params: yParams, sections: P.SYSTEM_SECTIONS, cols: 3, name: () => NAME,
  fetch: async (api) => { cur.g = api.g; const p = await ask(api.g, 'SY', '', 2500) ?? await ask(api.g, 'SY', '', 2500); if (!p) throw silent(); return p.data; }, sendParam: (p, _v, d, ctx) => (p.io ? W.setUnit(p.io.addr, sent(p, d), p.io.bytes, dev(ctx)) : []),
  sendAll: { memory: true, label: 'Send', title: 'Send all these settings', build: (d, ctx) => yParams.map((p) => W.setUnit(p.io.addr, sent(p, d), p.io.bytes, dev(ctx))) }, note: `Its device number and bulk protect are not here: they decide whether it hears the editor. On its panel only: the recording effects switch (${M.later ? 'RECORD, F4, ON/OFF' : 'RECORD, F4, RecEfSW'}) and the click (RECORD, F6).${M.later ? ' In Multi mode each channel plays a program of its own: tab MIDI.' : ''}`, toSyx: (d) => [W.protect(false), bulk('SY', '', d)], fromSyx: (l) => { for (const m of l) { const p = W.parse(m); if (p?.tag === 'SY' && W.goodSize('SY', p.data)) return p.data; } return null; },
};

// ------------------------------------------------------------------ files, dumps
const LABEL = { PG: 'Program', SP: 'Sample', SB: 'Sample bank', SY: 'Settings of the unit', WD: 'Wave', SQ: 'Sequence' };
function libraryItems(msgs) {
  const out = [], join = W.joiner(); let run = []; for (const m of msgs) { const one = W.parse(m); if (!one || one.tag === 'OL') continue; run = one.no ? [...run, m] : [m]; const p = join(one); if (!p || !W.goodSize(p.tag, p.data)) continue; // (a wave in packets)
    const object = p.tag === 'SY' ? 'system' : KIND[p.tag] ?? null; out.push({ key: `o${out.length}`, label: `${LABEL[p.tag]}${p.tag === 'PG' ? ` ${nameOf(p.data)}` : ''}`, name: p.tag === 'PG' ? W.text(p.data, 0x40, 8) : p.tag === 'SY' ? NAME : nameOf(p.data), object, data: object ? p.data : null, msgs: run }); } return out;
}
const step = (tag, name, label, entry, seconds) => ({ label, entry, group: entry, seconds, quiet: 1500, timeout: tag === 'PG' ? PROGRAM_MS : 9000, bytes: (ctx) => W.ask(tag, name, dev(ctx)), accept: (b) => { const p = W.parse(b); return p?.tag === tag && (tag === 'SY' || p.name === name); }, expect: 1 });
function dumpSteps() {
  const c = cur.cat ?? { samples: [], banks: [], sequences: [] };
  return [step('SY', '', 'Settings of the unit', 'Settings', 0.6), ...Array.from({ length: W.PROGRAMS }, (_, i) => step('PG', three(i + 1), `Program ${three(i + 1)}`, 'Programs', 0.6)), ...c.samples.map((n) => step('SP', n, `Sample ${n}`, 'Samples', 0.3)), ...c.banks.map((n) => step('SB', n, `Sample bank ${n}`, 'Sample banks', 0.4)), ...c.sequences.map((n) => step('SQ', n, `Sequence ${n}`, 'Sequences', 2))];
}
const isSetting = (b) => b?.[0] === 0xf0 && b[1] === W.YAMAHA && b[3] === 0x58;
/** Messages that must never go out: its service test, an OS update, and the device number (Off: it hears nothing any more). */
function neverSend(b) {
  if (b?.[0] !== 0xf0 || b[1] !== W.YAMAHA) return null; if (isSetting(b)) { if (b[4] === 0x7f) return 'the service test'; if (b[4] === 0x08) return 'an OS update'; if (b[4] === 0x5a) return 'a service message'; const s = W.parseSetting(b); if (s?.kind === 'unit' && M.deaf[s.addr.join()]) return `${M.deaf[s.addr.join()]}: it would not hear the editor any more`; }
  return (b[2] & 0xf0) === 0x10 && b[3] === 0x18 && b[4] === 0x5a ? 'a service message' : null;
}
function describe(b) {
  if (b?.[0] !== 0xf0 || b[1] !== W.YAMAHA) return null; const a = W.asked(b); if (a) return `${NAME}: ask for ${(LABEL[a.tag] ?? 'the list of objects').toLowerCase()}${a.name ? ` "${a.name}"` : ''}`;
  if (b[3] === 0x7a) { const p = W.parse(b); return p ? `${NAME}: ${p.tag === 'OL' ? `list of ${p.list.length} objects` : `${LABEL[p.tag].toLowerCase()}${p.name ? ` "${p.name}"` : ''}`}` : null; } if (!isSetting(b)) return null;
  const s = W.parseSetting(b); return s ? `${NAME}: ${{ pick: `select "${s.name}"`, object: 'a setting', unit: 'a setting of the unit', link: `${s.on ? 'add' : 'remove'} "${s.to}"`, panel: 'panel key', other: 'message' }[s.kind]}` : `${NAME}: ${(b[2] & 0xf0) === 0x30 ? 'ask for a setting' : 'message'}`;
}
const def = {
  id: M.id, brand: 'Yamaha', model: NAME,
  coverage: `Edits the ${NAME} with OS version ${M.later ? '1.5' : '2'} over MIDI: programs with their samples, ${M.effects === 6 ? 'six ' : ''}effects and controllers, samples, sample banks and settings. Samples as WAV files both ways, sequences as MIDI files, floppy disk images. Made from its own OS ${M.os} and checked by running it in an emulator, not on hardware.`,
  sysex: { manufacturer: [W.YAMAHA] }, identity: false, sds: false, minGap: 1, gapAfter, neverSend,
  recognise: (b) => { const p = b?.[1] === W.YAMAHA && b[3] === 0x7a ? W.parse(b) : null; return !!p && p.tag !== 'OL' && (!M.later || p.code === M.code); }, isOwn: (b) => b?.[0] === 0xf0 && b[1] === W.YAMAHA && ((b[3] === 0x7a && (!!W.parse(b) || !!W.asked(b))) || !!W.parseSetting(b)), isRequest: (b) => !!W.asked(b) || (isSetting(b) && (b[2] & 0xf0) === 0x30),
  describe, libraryItems, simulate: () => simulator(def),
  /** Bulk Protect off before the first object; the sounds of a file must be in the unit, or in the file before what plays them. */
  rewriteOnSend: (b, ctx) => { const p = W.parse(b); return p && p.tag !== 'OL' ? [open(ctx), b] : null; }, skipOnSend: (b) => (W.parse(b)?.tag === 'OL' ? 'the list of objects' : W.asked(b) ? 'a request' : null),
  completeDump: async (g, { standard }) => { await catalog({ g }); return standard(); }, completeDumpTitle: `Read the settings, programs, samples, banks and sequences of the ${NAME}. Not the sounds: save them on the Samples page.`, get fullDump() { return dumpSteps(); },
  unitSetup: [
    M.later ? { name: 'Device#', value: 'all, or 1 as here', where: 'UTILITY, F6 until SysEx shows', need: 'everything: it must hear and answer.', required: true, more: `Off: it takes no SysEx at all.${M.channels > 16 ? ' ReceivePort beside it: the MIDI input, A or B, that the computer is on.' : ''}` }
      : { name: 'Device Number', value: 'all, or 1 as here', where: 'UTILITY, F6, page Bulk', need: 'everything: it must hear and answer.', required: true, more: 'Off: it takes no SysEx at all.' },
    { name: 'OK', value: 'press it', where: 'its display, after a send', need: 'its panel: it says "MIDI Bulk was received".', more: 'MIDI goes on meanwhile. Bulk Protect is on after each start; the editor switches it off before it sends.' },
  ],
  objects: [program, sample, bank, system], pages: [samplesPage, sequencesPage, diskPage, panelPage],
  midiNotes: ['Notes, velocity, pitch bend, channel aftertouch, controllers and program changes, on the channels of the samples and the basic channel.', 'It sends the settings of its knobs and function keys as controllers and notes.'],
};
def._test = { cur, places, fit, ask, catalog, setCatalog, read, whole, settle, sendOver, stateOf, own, dumpSteps, SETTLE };

return { def, gapAfter, neverSend };
});
