// Roland VG-99: V-Guitar system. The editor is shared by the VG-99 and the VB-99: roland-vg-common.js.
import { vgDef } from './roland-vg-common.js';
import * as fw from './roland-vg99-fw.js';

export const MODEL = [0x00, 0x00, 0x1c];
const { def, T } = vgDef({
  id: 'vg99', name: 'VG-99', model: MODEL, family: 0x1c, fw, instrument: 'Guitar',
  setup: [{ name: 'DEVICE ID', value: '1', need: 'every message of this editor.', required: true, more: 'DEVICE ID 1 is SysEx device ID 0 on this page. For another number, set one less here.' }],
});
export default def;
export const _test = T;
