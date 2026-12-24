// The session's messages behind the bell in the top bar. Every message shown in the corner (core/ui/dom.js toast) is
// also kept here, the newest first: its time, the device that was open, and its buttons while they still apply (the
// same device is open). The bell counts the errors that came since the list was last opened, so an error that came
// while the person looked at the unit is not lost. Nothing is kept between sessions.
//
// mountMessages(shell, {bell, count, panel}) -> {list(), toggle(open?), destroy()}
//   bell: the button; count: the number on it; panel: the list's box (hidden until opened)

import { h, clear, onToast } from '../core/ui/dom.js';
import { icon } from '../core/ui/icons.js';

const MOST = 50;
// kind -> icon and word: the state is never said by colour alone
const KIND = {
  info: ['circle-info', 'Note'], good: ['circle-check', 'Done'], warn: ['triangle-exclamation', 'Warning'], bad: ['circle-exclamation', 'Error'],
};
const timeText = (at) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

export function mountMessages(shell, { bell, count, panel }) {
  const st = { list: [], unseen: 0, open: false };
  const deviceNow = () => shell.device?.entry || null;

  function showCount() {
    if (count) { count.hidden = !st.unseen; count.textContent = st.unseen > 9 ? '9+' : String(st.unseen || ''); }
    bell?.setAttribute('title', st.unseen ? `Messages: ${st.unseen} new error${st.unseen === 1 ? '' : 's'}` : 'Messages');
  }

  function item(m) {
    const [name, word] = KIND[m.kind] || KIND.info;
    const here = m.device === (deviceNow()?.id || '');
    return h(`div.msg-item.msg-${m.kind}`,
      h('div.msg-meta', icon(name), h('b', word), h('span', timeText(m.at)), m.model ? h('span', m.model) : null, m.times > 1 ? h('span', `${m.times} times`) : null),
      h('div.msg-text', m.text),
      // a button acts on the device that was open when the message came
      here && m.actions.length ? h('div.row.msg-actions', m.actions.map((a) => h('button.btn.small', {
        type: 'button', title: a.title || null,
        onclick: () => { toggle(false); Promise.resolve().then(() => a.run?.()).catch((err) => console.error(err)); },
      }, a.label))) : null);
  }

  function render() {
    clear(panel).append(
      h('div.row.msg-head', h('h2.grow', 'Messages'),
        st.list.length ? h('button.btn.small', { type: 'button', title: 'Empty this list', onclick: () => { st.list = []; render(); } }, 'Clear list') : null,
        h('button.btn.small', { type: 'button', onclick: () => { toggle(false); bell?.focus(); } }, 'Close')),
      st.list.length ? h('div.msg-list', st.list.map(item)) : h('div.small.muted.msg-empty', 'No messages in this session.'));
  }

  function toggle(open = !st.open) {
    st.open = !!open;
    panel.hidden = !st.open;
    bell?.setAttribute('aria-expanded', String(st.open));
    if (!st.open) return;
    st.unseen = 0;
    showCount();
    render();
    panel.querySelector?.('button')?.focus?.();
  }

  const offToast = onToast((m) => {
    const dev = deviceNow();
    const first = st.list[0];
    // the same message again (a knob turned while the unit is off): one entry, counted
    if (first && first.text === m.text && first.kind === m.kind && first.device === (dev?.id || '')) {
      first.times += 1;
      first.at = Date.now();
      first.actions = m.actions;
    } else {
      st.list.unshift({ text: m.text, kind: m.kind, actions: m.actions || [], at: Date.now(), device: dev?.id || '', model: dev?.model || '', times: 1 });
      if (st.list.length > MOST) st.list.length = MOST;
    }
    if (m.kind === 'bad' && !st.open) st.unseen += 1;
    showCount();
    if (st.open) render();
  });

  const onBell = () => toggle();
  const onKey = (ev) => { if (ev.key === 'Escape' && st.open) { ev.stopPropagation(); toggle(false); bell?.focus(); } };
  // a click anywhere else closes the list
  const onDown = (ev) => { if (st.open && !panel.contains(ev.target) && !bell?.contains(ev.target)) toggle(false); };
  bell?.addEventListener('click', onBell);
  panel.addEventListener('keydown', onKey);
  bell?.addEventListener('keydown', onKey);
  document.addEventListener?.('pointerdown', onDown);
  showCount();

  return {
    list: () => st.list,
    toggle,
    destroy() { offToast(); bell?.removeEventListener('click', onBell); document.removeEventListener?.('pointerdown', onDown); },
  };
}
