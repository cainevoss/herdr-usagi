export function editorTargetForTab(panes, tabId) {
  if (!tabId) return null;
  const inTab = panes.filter((pane) => pane.tab === tabId);
  return inTab.find((pane) => pane.focused) ?? inTab.find((pane) => pane.terminal) ?? inTab[0] ?? null;
}