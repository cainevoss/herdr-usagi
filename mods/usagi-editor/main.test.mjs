import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { mkdtemp, readFile, writeFile, mkdir, symlink, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';

// Exercise the same view callbacks that Herdr calls. Only the host bridge is
// substituted here; the test uses a real folder, find, snapshot, and writes.
registerHooks({ resolve(specifier, context, next) {
  if (['herdr', 'gpui-base', 'gpui-kit'].includes(specifier)) return {url: `test:${specifier}`, shortCircuit: true};
  return next(specifier, context);
}, load(url, context, next) {
  const bridge = {
    'test:herdr': `export const {appHome, checking, exec, pickFolder, props, readTextFile, settings, spaces, theme, writeTextFile} = globalThis.editorHost; export const focused = () => globalThis.editorHost.focused(), nextCommand = () => globalThis.editorHost.nextCommand(), panes = () => globalThis.editorHost.panes();`,
    'test:gpui-kit': `export class View {}; export const div = () => ({}), image = div;`,
    'test:gpui-base': `export const h_flex = () => ({}), v_flex = h_flex; export const Input = {}, Editor = {}; export const InputState = {new: () => ({on() {}})}, EditorState = globalThis.editorState;`,
  }[url];
  return bridge ? {format: 'module', source: bridge, shortCircuit: true} : next(url, context);
}});
const runFile = promisify(execFile);
const remoteCalls = [];
let lastLocalListing;
let remoteText = 'remote preview\n';
let localWrites = 0;
let remoteAvailable = true;
let blockProps = null;
let hasFocus = true;
let activeSpace = {id: 'local', machine: null, folder: '/local/project'};
globalThis.editorHost = {
  appHome: () => '/app',
  checking: () => false,
  props: () => blockProps,
  focused: () => hasFocus ? {space: activeSpace.id, cwd: null} : null,
  spaces: () => [activeSpace],
  exec: async (cmd, args, {on, cwd}) => {
    if (on === null) {
      const result = await runFile(cmd, args, {cwd});
      if (cmd === 'find') lastLocalListing = result.stdout;
      return { ...result, code: 0 };
    }
    if (cmd === 'pwd') {
      remoteCalls.push(['pwd', on]);
      return {code: 0, stdout: '/remote/home\r\n'};
    }
    remoteCalls.push(['list', on, args[1]]);
    assert.equal(cmd, 'find');
    assert.deepEqual(args.slice(2), ['-mindepth', '1', '-maxdepth', '1', '-printf', '%y\\0%f\\0']);
    assert.equal(cwd, undefined);
    return { code: 0, stdout: args[1].endsWith('/src') ? 'f\0same.txt\0' : 'd\0src\0' };
  },
  readTextFile: (path, {on}) => {
    if (on === null) return readFile(path, 'utf8');
    remoteCalls.push(['read', on, path]);
    return remoteAvailable ? Promise.resolve(remoteText) : Promise.reject(new Error('machine unavailable'));
  },
  writeTextFile: async (path, text, expected) => {
    localWrites++;
    if ((await readFile(path, 'utf8')) !== expected) throw new Error('File changed');
    await writeFile(path, text);
  },
  settings: () => ({}), theme: () => ({}),
};
globalThis.editorState = {new({value, readonly}) {
  return {readonly, value: () => value, set_value(text) { value = text; }, selected_range: () => ({start: 0, end: 0}), set_selected_range() {}, on() {}, focus() {}, release() {}};
}};
const {default: EditorView} = await import('./main.js');
const {editorLinkCommand} = await import('./link-request.js');

test('a terminal link jumps within the open draft without replacing its editor', async t => {
  const root = await mkdtemp(join(tmpdir(), 'usagi-editor-link-view-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  const path = join(root, 'draft.txt');
  await writeFile(path, 'original\n');
  const jobs = [], view = new EditorView();
  const cx = {focus_handle: () => ({}), notify() {}, spawn(fn) { jobs.push(fn); }};
  view.init(null, cx);
  await view.openFile({machine: null, path}, cx);
  const doc = view.activeDocument();
  doc.editor.set_value('keep this\nsecond line\n');
  let selection;
  doc.editor.set_selected_range = value => { selection = value; };
  const host = globalThis.editorHost;
  const oldFocus = host.focused;
  host.focused = () => ({tab: 'active'});
  host.panes = () => [{pane: 'editor', tab: 'active', mod: 'usagi-editor'}];
  host.nextCommand = (() => {
    const pending = editorLinkCommand('active', 'editor', {machine: null, path, line: 2, column: 3});
    let sent = false;
    return async () => {
      if (!sent) { sent = true; return pending.slice('usagi-editor.'.length); }
      await jobs[2](cx);
      await view.close();
      return '';
    };
  })();
  try {
    await jobs[0](cx);
    assert.deepEqual(selection, {start: 12, end: 12});
    assert.equal(doc.editor.value(), 'keep this\nsecond line\n');
    assert.equal(await readFile(path, 'utf8'), 'original\n');
  } finally { host.focused = oldFocus; delete host.panes; delete host.nextCommand; }
});

test('a non-pane editor overlay ignores the pane’s broadcast terminal link', async () => {
  const host = globalThis.editorHost, oldFocus = host.focused;
  const jobs = [], view = new EditorView();
  const cx = {focus_handle: () => ({}), notify() {}, spawn(fn) { jobs.push(fn); }};
  const command = editorLinkCommand('active', 'editor', {machine: null, path: '/test/file.txt'}).slice('usagi-editor.'.length);
  let sent = false;
  host.focused = () => ({tab: 'active'});
  host.panes = () => [{pane: 'editor', tab: 'active', mod: 'usagi-editor'}];
  host.nextCommand = async () => {
    if (!sent) { sent = true; return command; }
    await view.close();
    return '';
  };
  try {
    view.init({overlay: 'other-editor'}, cx);
    await jobs[0](cx);
    assert.equal(jobs.length, 2, 'only the ordinary listener and startup jobs were queued');
  } finally { host.focused = oldFocus; delete host.panes; delete host.nextCommand; }
});

test('local find emits compact paths from a deep folder and keeps literal filenames', async t => {
  const root = await mkdtemp(join(tmpdir(), 'usagi-editor-list-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  const deep = join(root, 'long'.repeat(35));
  await mkdir(deep);
  const name = '- spaces\t%f\nback\\slash.txt';
  await writeFile(join(deep, name), 'fixture');
  const view = new EditorView();
  await view.setRoot(deep, {notify() {}});
  assert.deepEqual(view.treeRows().map(row => row.name), [name]);
  assert.equal(lastLocalListing, `f\0./${name}\0`);
});

test('closing during a text reload releases handles and never creates a replacement editor', async t => {
  const root = await mkdtemp(join(tmpdir(), 'usagi-editor-close-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  const path = join(root, 'draft.txt');
  await writeFile(path, 'draft');
  const view = new EditorView(), cx = {notify() {}};
  const doc = view.loadDocument({machine: null, path, key: 'local'}, 'draft');
  let releases = 0;
  doc.editor.release = () => releases++;
  const release = () => { releases++; return true; };
  view.findInput = {release};
  view.replaceInput = {release};
  const reload = view.reloadFromDisk(doc, cx);
  await Promise.all([view.close(), view.close(), reload]);
  assert.equal(releases, 3);
  assert.equal(view.documents.size, 0);
});

test('browse a local fixture, edit and save, then retain both versions on conflict', async t => {
  const root = await mkdtemp(join(tmpdir(), 'usagi-editor-test-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  await mkdir(join(root, 'src'));
  const file = join(root, 'src', '- a\nb.js');
  await writeFile(file, 'first\n');
  await symlink('/etc/passwd', join(root, 'link'));
  const linked = join(root, 'linked-start');
  await symlink(join(root, 'src'), linked);
  const cx = {notify() {}, spawn(fn) {this.task = fn(this);}};
  const view = new EditorView();
  await view.setRoot(root, cx);
  assert.deepEqual(view.treeRows().map(row => row.name), ['src']);
  const linkedView = new EditorView();
  await linkedView.setRoot(linked, cx);
  assert.deepEqual(linkedView.treeRows().map(row => row.name), ['- a\nb.js']);
  await view.toggleDirectory(join(root, 'src'), cx);
  assert.deepEqual(view.treeRows().map(row => row.name), ['src', '- a\nb.js']);
  await view.openFile({machine: null, path: file}, cx);
  const doc = view.activeDocument();
  doc.editor.set_value('saved\n');
  await view.save(cx);
  assert.equal(await readFile(file, 'utf8'), 'saved\n');
  await writeFile(file, 'agent\n');
  doc.editor.set_value('my draft\n');
  await view.save(cx);
  assert.match(doc.message, /changed/i);
  assert.equal(await readFile(file, 'utf8'), 'agent\n');
  assert.equal(doc.editor.value(), 'my draft\n');
  view.closeDocument(doc, cx);
  assert.equal(view.activeDocument(), doc);
  assert.equal(view.confirm.action, 'close');
});

test('remote files open editable; typing alone writes neither machine and reload stays on the source', async t => {
  const root = await mkdtemp(join(tmpdir(), 'usagi-editor-remote-test-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  await mkdir(join(root, 'src'));
  const path = join(root, 'src', 'same.txt');
  await writeFile(path, 'local original\n');
  const cx = {notify() {}};
  const view = new EditorView();
  await view.setRoot(root, cx, 'farside');
  assert.deepEqual(view.treeRows().map(row => row.name), ['src']);
  await view.toggleDirectory(join(root, 'src'), cx);
  assert.deepEqual(view.treeRows().map(row => row.name), ['src', 'same.txt']);
  await view.openFile({machine: 'farside', cwd: root, path: 'src/same.txt'}, cx);
  const remote = view.activeDocument();
  assert.equal(remote.machine, 'farside');
  assert.equal(remote.editor.readonly, false);
  assert.equal(remote.editor.value(), 'remote preview\n');
  await view.openFile({machine: null, path}, cx);
  const local = view.activeDocument();
  assert.notEqual(local, remote);
  assert.equal(local.editor.value(), 'local original\n');
  await view.setRoot(root, cx);
  await view.openFile({machine: 'farside', path}, cx);
  const before = localWrites;
  remote.editor.set_value('an unsaved remote edit\n');
  assert.equal(localWrites, before);
  assert.equal(await readFile(path, 'utf8'), 'local original\n');
  assert.equal(remoteText, 'remote preview\n');
  remote.editor.set_value('remote preview\n');
  remoteText = 'updated remote preview\n';
  await view.reload(remote, cx);
  assert.equal(view.activeDocument().editor.value(), remoteText);
  remoteAvailable = false;
  try {
    await view.reload(view.activeDocument(), cx);
    assert.match(view.activeDocument().message, /unavailable/);
    assert.equal(view.activeDocument().editor.value(), remoteText);
  } finally { remoteAvailable = true; }
  assert.deepEqual(remoteCalls, [
    ['list', 'farside', root], ['list', 'farside', join(root, 'src')],
    ['read', 'farside', path], ['read', 'farside', path], ['read', 'farside', path],
  ]);
});

test('launch reads split props, or falls back to the remote workspace folder', async () => {
  const callsBefore = remoteCalls.length;
  const runInit = async () => {
    const jobs = [];
    const cx = {focus_handle: () => ({}), notify() {}, spawn(fn) {jobs.push(fn);}};
    const view = new EditorView();
    view.init(null, cx);
    await jobs[1](cx); // First job is the long-lived focus command listener.
    return view;
  };
  blockProps = {machine: 'farside', cwd: '/remote/explicit'};
  try {
    await runInit();
    blockProps = null;
    activeSpace = {id: 'farside/space', machine: 'farside', folder: '/remote/workspace'};
    await runInit();
    assert.deepEqual(remoteCalls.slice(callsBefore), [
      ['list', 'farside', '/remote/explicit'], ['list', 'farside', '/remote/workspace'],
    ]);
    activeSpace = {id: 'local', machine: null, folder: null};
    const fallback = await runInit();
    assert.ok(fallback.root.startsWith('/'));
  } finally { blockProps = null; activeSpace = {id: 'local', machine: null, folder: '/local/project'}; }
});

test('explicit machine without cwd uses that machine home, not the focused workspace path', async () => {
  const before = remoteCalls.length, jobs = [];
  const cx = {focus_handle: () => ({}), notify() {}, spawn(fn) {jobs.push(fn);}};
  blockProps = {machine: 'farside'};
  try {
    new EditorView().init(null, cx);
    await jobs[1](cx);
    assert.deepEqual(remoteCalls.slice(before), [['pwd', 'farside'], ['list', 'farside', '/remote/home']]);
  } finally { blockProps = null; }
});

test('launch without pane focus uses the active remote workspace', async () => {
  const before = remoteCalls.length, jobs = [];
  const cx = {focus_handle: () => ({}), notify() {}, spawn(fn) {jobs.push(fn);}};
  const original = activeSpace;
  activeSpace = {id: 'remote', active: true, machine: 'farside', folder: '/remote/workspace'};
  hasFocus = false;
  try {
    new EditorView().init(null, cx);
    await jobs[1](cx);
    assert.deepEqual(remoteCalls.slice(before), [['list', 'farside', '/remote/workspace']]);
  } finally { activeSpace = original; hasFocus = true; }
});

test('closing during startup listing prevents opening the requested file or notifying', async () => {
  const before = remoteCalls.length, jobs = [];
  let notifications = 0;
  const cx = {focus_handle: () => ({}), notify() { notifications++; }, spawn(fn) { jobs.push(fn); }};
  const view = new EditorView();
  blockProps = {machine: 'farside', cwd: '/remote', path: '/remote/file.txt'};
  try {
    view.init(null, cx);
    const startup = jobs[1](cx);
    await view.close();
    await startup;
    assert.deepEqual(remoteCalls.slice(before), [['list', 'farside', '/remote']]);
    assert.equal(notifications, 1);
  } finally { blockProps = null; }
});

test('saving an unchanged buffer preserves its reload error', async () => {
  const view = new EditorView(), cx = {notify() {}};
  const doc = view.loadDocument({machine: 'farside', path: '/repo/file', key: 'file'}, 'unchanged');
  view.active = doc.key;
  doc.failed = true;
  doc.message = 'machine unavailable';
  await view.save(cx);
  assert.equal(doc.message, 'machine unavailable');
  assert.equal(doc.failed, true);
});
