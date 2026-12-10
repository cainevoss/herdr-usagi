import test from 'node:test';
import assert from 'node:assert/strict';
import { fileTarget, directoryEntries, documentFrom, dirty, saveDocument, nextMatch, locationRange } from './model.js';

test('resolve a path relative to its source and keep local and remote identities separate', () => {
  const local = fileTarget({ cwd: '/repo', path: './src/../main.js' });
  const remote = fileTarget({ machine: 'remote', cwd: '/repo', path: 'main.js' });
  assert.equal(local.path, '/repo/main.js');
  assert.equal(remote.path, local.path);
  assert.notEqual(remote.key, local.key);
  assert.equal(fileTarget({ path: '/repo/file with spaces' }).path, '/repo/file with spaces');
  assert.throws(() => fileTarget({ path: 'x' }), /absolute/i);
  assert.throws(() => fileTarget({ path: '/repo/a\0b' }), /path/i);
  assert.throws(() => fileTarget({ machine: '', path: '/repo/file' }), /machine/i);
});

test('the explorer orders directories first and preserves literal spaces and newlines', () => {
  assert.deepEqual(directoryEntries('f\0a\nf\0l\0alias\0d\0src\0f\0- a\0'), [
    {kind: 'd', name: 'src'}, {kind: 'f', name: '- a'}, {kind: 'f', name: 'a\nf'},
  ]);
  assert.throws(() => directoryEntries('d\0'), /incomplete/i);
});

test('accepts only immediate relative children in local find records', () => {
  assert.deepEqual(directoryEntries('d\0./src\0f\0./- %s\nback\\slash.txt\0f\0./nested/a\0f\0/elsewhere/b\0d\0./.\0d\0./..\0', true), [
    {kind: 'd', name: 'src'}, {kind: 'f', name: '- %s\nback\\slash.txt'},
  ]);
  assert.throws(() => directoryEntries('f\0./truncated', true), /incomplete/i);
});

test('save uses the original on-disk snapshot and keeps a conflicting draft', async () => {
  const doc = documentFrom(fileTarget({path: '/repo/file'}), 'original');
  let disk = 'agent edit';
  const writer = async (path, next, expected) => {
    assert.equal(path, '/repo/file');
    assert.equal(expected, 'original');
    if (disk !== expected) throw new Error('file changed');
    disk = next;
  };
  await assert.rejects(saveDocument(doc, 'my draft', writer), /changed/);
  assert.equal(disk, 'agent edit');
  assert.equal(doc.snapshot, 'original');
  assert.equal(dirty(doc, 'my draft'), true);
  assert.equal(doc.saving, false);
});

test('save preserves BOM and CRLF and does not mark later typing clean', async () => {
  const doc = documentFrom(fileTarget({path: '/repo/file'}), '\uFEFFold\r\nline\r\n');
  assert.equal(doc.baseline, 'old\nline\n');
  let finish;
  const saving = saveDocument(doc, 'new\nline\n', (path, next, expected) => {
    assert.equal(path, '/repo/file');
    assert.equal(expected, '\uFEFFold\r\nline\r\n');
    assert.equal(next, '\uFEFFnew\r\nline\r\n');
    return new Promise(resolve => { finish = resolve; });
  });
  assert.equal(await saveDocument(doc, 'another draft', () => assert.fail()), false);
  finish();
  assert.equal(await saving, true);
  assert.equal(dirty(doc, 'new\nline\n'), false);
  assert.equal(dirty(doc, 'newer\nline\n'), true);
});

test('remote buffers save only through the remote writer on their original machine', async () => {
  const doc = documentFrom(fileTarget({machine: 'farside', path: '/repo/file'}), 'old');
  const writes = [];
  const local = () => assert.fail('must not call the local writer');
  const remote = async (...args) => { writes.push(args); };
  assert.equal(await saveDocument(doc, 'new', local), false);
  assert.equal(await saveDocument(doc, 'new', local, remote), true);
  assert.deepEqual(writes, [['farside', '/repo/file', 'new', 'old']]);
});

test('disk snapshots reject mixed or lone-CR endings while normalizing CRLF', async () => {
  const crlf = documentFrom(fileTarget({path: '/repo/crlf'}), 'a\r\nb\r\n');
  assert.equal(crlf.baseline, 'a\nb\n');
  assert.equal(crlf.eol, '\r\n');
  for (const content of ['a\rb', 'a\r\nb\n']) assert.throws(() => documentFrom(fileTarget({path: '/repo/file'}), content), /line endings/i);
  assert.throws(() => documentFrom(fileTarget({path: '/repo/file'}), 'x\0y'), /binary/i);
  assert.equal(documentFrom(fileTarget({path: '/repo/blank'}), '').baseline, '');
});

test('save normalizes pasted CRLF, rejects NUL, and preserves concurrent typing', async () => {
  const doc = documentFrom(fileTarget({path: '/repo/file'}), 'old\r\n');
  let written, finish;
  const pending = saveDocument(doc, 'pasted\r\ntext', async (_path, text, snapshot) => {
    written = [text, snapshot]; await new Promise(resolve => { finish = resolve; });
  });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(written, ['pasted\r\ntext', 'old\r\n']);
  assert.equal(await saveDocument(doc, 'newer', () => assert.fail()), false);
  finish();
  assert.equal(await pending, true);
  assert.equal(doc.baseline, 'pasted\ntext');
  assert.equal(dirty(doc, 'pasted\r\ntext'), false);
  assert.equal(dirty(doc, 'newer'), true);
  let writes = 0;
  await assert.rejects(saveDocument(doc, 'bad\0draft', async () => writes++), /binary/i);
  assert.equal(writes, 0);
});

test('find is literal, wraps, and uses UTF-16 selection offsets', () => {
  assert.deepEqual(nextMatch('🐇 [a] and [a]', '[a]', 4), {start: 11, end: 14});
  assert.deepEqual(nextMatch('🐇 [a] and [a]', '[a]', 14), {start: 3, end: 6});
  assert.equal(nextMatch('text', '.*', 0), null);
  assert.equal(nextMatch('text', '', 0), null);
});

test('one-based positions clamp to the line and do not land inside a surrogate pair', () => {
  assert.deepEqual(locationRange('abc\n🐇x\nabc', 2, 2), {start: 4, end: 4});
  assert.deepEqual(locationRange('abc\n🐇x\nabc', 2, 20), {start: 7, end: 7});
});
