import test from 'node:test';
import assert from 'node:assert/strict';
import { editorTargetForTab } from './editor-target.js';

test('editor target prefers focused pane in active tab', () => {
  const focused = { tab: 'active', focused: true };
  assert.equal(editorTargetForTab([{ tab: 'other', focused: true }, focused], 'active'), focused);
});
test('without focus, editor target prefers terminal then any pane in active tab', () => {
  const terminal = { tab: 'active', terminal: true };
  const other = { tab: 'active' };
  assert.equal(editorTargetForTab([other, { tab: 'elsewhere', terminal: true }, terminal], 'active'), terminal);
  assert.equal(editorTargetForTab([other, { tab: 'elsewhere' }], 'active'), other);
  assert.equal(editorTargetForTab([{ tab: 'elsewhere', focused: true }], 'active'), null);
});
