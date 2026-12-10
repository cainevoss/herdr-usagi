import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { mkdtemp, readFile, writeFile, mkdir, symlink, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';

// Exercise the same view callbacks that Herdr calls. Only the host bridge is
// substituted here; the test uses a real folder, find, snapshot, and writes.
registerHooks({ resolve(specifier, context, next) {
  if (['herdr', 'gpui-base', 'gpui-kit'].includes(specifier)) return {url: `test:${specifier}`, shortCircuit: true};
  return next(specifier, context);
}, load(url, context, next) {
  const bridge = {
    'test:herdr': `export const {checking, exec, focused, nextCommand, pickFolder, readTextFile, settings, spaces, theme, writeTextFile} = globalThis.editorHost;`,
    'test:gpui-kit': `export class View {}; export const div = () => ({});`,
    'test:gpui-base': `export const h_flex = () => ({}), v_flex = h_flex; export const Input = {}, Editor = {}; export const InputState = {}, EditorState = globalThis.editorState;`,
  }[url];
  return bridge ? {format: 'module', source: bridge, shortCircuit: true} : next(url, context);
}});
const runFile = promisify(execFile);
globalThis.editorHost = {
  checking: () => false,
  exec: async (cmd, args, options) => ({ ...(await runFile(cmd, args, {cwd: options.cwd})), code: 0 }),
  readTextFile: path => readFile(path, 'utf8'),
  writeTextFile: async (path, text, expected) => {
    if ((await readFile(path, 'utf8')) !== expected) throw new Error('File changed');
    await writeFile(path, text);
  },
  settings: () => ({}), theme: () => ({}),
};
globalThis.editorState = {new({value}) {
  return {value: () => value, set_value(text) { value = text; }, on() {}, focus() {}, release() {}};
}};
const {default: EditorView} = await import('./main.js');

test('browse a local fixture, edit and save, then retain both versions on conflict', async t => {
  const root = await mkdtemp(join(process.env.TMPDIR, 'usagi-editor-test-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  await mkdir(join(root, 'src'));
  const file = join(root, 'src', '- a\nb.js');
  await writeFile(file, 'first\n');
  await symlink('/etc/passwd', join(root, 'link'));
  const cx = {notify() {}, spawn(fn) {this.task = fn(this);}};
  const view = new EditorView();
  await view.setRoot(root, cx);
  assert.deepEqual(view.treeRows().map(row => row.name), ['src']);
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
  await view.openFile({machine: 'remote', path: file}, cx);
  assert.match(view.error, /remote/i);
});
