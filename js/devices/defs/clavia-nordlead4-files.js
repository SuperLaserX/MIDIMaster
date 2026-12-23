// Files of Clavia's Nord Sound Manager for the Nord Lead 4 generation: one program or performance per file, in a zip for a
// bank or a whole unit. A file: "CBIN", the kind in four letters, bank, place, category, version, then the sound as the unit
// keeps it. Its name is the file's name. The two check bytes at the end cover the place it once had, which later copies
// change, so they can't be used. Evidence: docs/devices/clavia-nordleada1.md.
import { isZip, readZip } from '../../core/disk/zip.js';
import { BytesSource } from '../../core/disk/source.js';

const text = (b, at, n) => String.fromCharCode(...b.subarray(at, at + n));
const base = (name) => String(name ?? '').replace(/^.*[\\/]/, '').replace(/\.[^.]*$/, '');

/** kinds: { program: 'nlas', performance: 'nlap' }; places: { program: [banks, count], ... } */
export function nordFiles({ D, kinds, places, place }) {
  const kindOf = (b) => (b.length > 40 && text(b, 0, 4) === 'CBIN' ? Object.keys(kinds).find((k) => kinds[k] === text(b, 8, 4)) : null) || null;
  /** One file -> { object, name, label, data, msgs, bank, at }, or null when it is not one of ours. */
  function readOne(name, b) {
    const object = kindOf(b); if (!object) return null;
    const data = D.fromFile(object, b.subarray(24, -2), base(name).trimEnd()), [banks, count] = places[object];
    const bank = b[12] < banks ? b[12] : 0, at = b[14] < count ? b[14] : 0;
    return { object, name: D.nameAt(data, object === 'program' ? D.BODY : D.PERF_NAME), label: `${object === 'program' ? 'Program' : 'Performance'} ${place(object, bank, at)}`, data, bank, at, msgs: [object === 'program' ? D.encodeStored(bank, at, data) : D.encodeStoredPerf(bank, at, data)] };
  }
  async function readAll(name, b) {
    if (!isZip(b)) { const one = readOne(name, b); return one ? [one] : []; }
    const zip = await readZip(new BytesSource(b, name)), out = [];
    for (const e of zip.entries) if (!e.dir && Object.values(kinds).some((x) => e.name.toLowerCase().endsWith(`.${x}`))) { const one = readOne(e.name, await zip.read(e)); if (one) out.push(one); }
    return out.sort((x, y) => (x.object === y.object ? x.bank - y.bank || x.at - y.at : x.object === 'program' ? -1 : 1));
  }
  const accept = [...Object.values(kinds).map((x) => `.${x}`), '.zip', '.nlab', '.nl4b'].join(',');
  /** Chosen files into the Branch Library: a sound an entry, of a zip a bank an entry. One sound also opens on its page. */
  const add = async (api, files) => {
    let n = 0, last = null;
    for (const f of files) {
      let all; try { all = await readAll(f.name, new Uint8Array(await f.arrayBuffer())); } catch (err) { api.toast(`${f.name}: ${err.message}`, 'warn'); continue; }
      if (!all.length) { api.toast(`${f.name} holds no sounds of this unit.`, 'warn'); continue; }
      const groups = new Map([...new Set(all.map((x) => `${x.object}:${x.bank}`))].map((k) => [k, all.filter((x) => `${x.object}:${x.bank}` === k)]));
      for (const list of groups.values()) {
        const one = list.length === 1, title = one ? list[0].name : `${base(f.name)}, ${list[0].label.replace(/^(\S+) (\S).*$/, '$1s bank $2')}`;
        await api.g.host.library.put({ device: api.g.entry.id, name: title, bytes: Uint8Array.from(list.flatMap((x) => x.msgs[0])), kind: 'sysex', notes: `Imported from ${f.name}` });
      }
      n += all.length; last = all[0];
    }
    if (!n) return;
    if (n === 1) { api.g.setObjectData(last.object, last.data); api.g.nav(last.object); }
    api.toast(n === 1 ? `${last.name} is open here and in the Branch Library. Nothing was sent.` : `${n} sounds are in the Branch Library.`, 'good');
  };
  const action = {
    label: 'Import Nord files...', title: `Programs and performances from Nord Sound Manager files (${accept}) into the Branch Library`,
    run: async (api) => {
      const { pickFiles } = await import('../../core/ui/dom.js'), files = await pickFiles(accept, true);
      if (files?.length) await add(api, files);
    },
  };
  /** For the Head Library: a single file. */
  const readFile = (name, b) => { const one = readOne(name, b); return one ? [one] : null; };
  return { readOne, readAll, readFile, add, action };
}
