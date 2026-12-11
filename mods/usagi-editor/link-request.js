export const EDITOR_MOD = 'usagi-editor';
const OPEN_LINK = 'open-link:';

export function editorsInTab(panes, tab) {
  return panes.filter(p => p.tab === tab && p.mod === EDITOR_MOD);
}

export function editorLinkCommand(tab, pane, request) {
  return `${EDITOR_MOD}.${OPEN_LINK}${JSON.stringify({tab, pane, request})}`;
}

// Herdr broadcasts mod commands to shown copies, not to one pane. Consume a
// request only when the intended tab has exactly one editor and it still matches.
export function editorLinkRequest(command, tab, panes) {
  if (!tab || typeof command !== 'string' || !command.startsWith(OPEN_LINK)) return null;
  let message;
  try { message = JSON.parse(command.slice(OPEN_LINK.length)); } catch { return null; }
  if (message?.tab !== tab || !message.request) return null;
  const copies = editorsInTab(panes, tab);
  return copies.length === 1 && copies[0].pane === message.pane ? message.request : null;
}
