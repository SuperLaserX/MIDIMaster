import { engineDef } from './roland-system8-engines.js';

const def = engineDef('SYSTEM-100');
// The Modules page: the instrument's modules with their jacks and the patch cords (roland-system8-system100-page.js,
// loaded when the page opens). The Patch page stays as it is: slots, effects, chord memory, step sequencer.
def.pages = [{
  key: 'modules', first: true, label: 'Modules', icon: '▤',
  view(root, g) {
    let page = null, gone = false;
    import('./roland-system8-system100-page.js').then((m) => { if (!gone) page = m.modulesPage(root, g, def); }).catch((err) => g.error(err, 'Opening the Modules page'));
    return { destroy() { gone = true; page?.destroy?.(); } };
  },
}];
def.coverage += ' Modules page: the modules with their controls and jacks, the 15 patch cords and their colours.';
export default def;
