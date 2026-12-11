import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { mkdtemp, mkdir, rm, writeFile, symlink } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const runFile = promisify(execFile);
const host = { commands: [], checks: [], tab: 'tab', editors: [], wsl: false, original: null };
let source = { machine: null, terminal: 'term', pane: 'source', tab: 'tab', cwd: null };

globalThis.linkHost = {
  focused: () => ({tab: host.tab, cwd: '/not/the/source'}),
  panes: () => [{pane: 'source', terminal: host.original ?? source.terminal, tab: source.tab}, ...host.editors],
  settings: () => ({wsl: host.wsl}),
  window: () => ({platform: 'macos'}),
  run: (...args) => host.commands.push(args),
  exec: async (cmd, args, opts) => {
    host.checks.push({cmd, args, opts});
    assert.equal(opts.on, source.machine);
    if (cmd === 'printenv' && args[0] === 'HOME') return {code: 0, stdout: `${source.cwd}\n`};
    assert.equal(cmd, 'test', 'resolve the external utility through the host PATH');
    try { return {...await runFile(cmd, args), code: 0}; }
    catch (error) { if (typeof error.code !== 'number') throw error; return {code: error.code}; }
  },
};
registerHooks({
  resolve(specifier, _, next) { return specifier === 'herdr' ? {url: 'test:herdr', shortCircuit: true} : next(specifier, _); },
  load(url, context, next) {
    return url === 'test:herdr' ? {format: 'module', source: 'export const {exec, focused, panes, run, settings, window} = globalThis.linkHost;', shortCircuit: true} : next(url, context);
  },
});
const { handleLink } = await import('./link.js');
const { editorLinkRequest } = await import('./link-request.js');

async function fixture(t) {
  host.commands = []; host.checks = []; host.tab = 'tab'; host.editors = []; host.wsl = false; host.original = null;
  const dir = await mkdtemp(join(tmpdir(), 'usagi-editor-link-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  const path = join(dir, 'main:7.js');
  await writeFile(path, 'first\nsecond\n');
  source = { machine: null, terminal: 'term', pane: 'source', tab: 'tab', cwd: dir };
  return {dir, path};
}

test('opens a resolved local file beside the clicked source with Herdr’s line and column', async t => {
  const {dir, path} = await fixture(t);
  assert.equal(await handleLink({source, link: {kind: 'file', raw: './main:7.js:2:3', path, line: 2, column: 3}}), 'handled');
  assert.deepEqual(host.commands, [['pane.split', {pane: 'source', direction: 'right', mod: 'usagi-editor', props: {machine: null, cwd: dir, path, line: 2, column: 3}}]]);
});

test('a replacement terminal opens beside its containing pane, not its original pane', async t => {
  const {dir, path} = await fixture(t);
  host.original = 'previous-terminal-in-the-pane';
  assert.equal(await handleLink({source, link: {kind: 'file', raw: path, path}}), 'handled');
  assert.deepEqual(host.commands, [['pane.split', {pane: 'source', direction: 'right', mod: 'usagi-editor', props: {machine: null, cwd: dir, path}}]]);
});

test('reuses the sole editor in the source tab without broadcasting an open to other tabs', async t => {
  const {path} = await fixture(t);
  host.editors = [{pane: 'wrong', tab: 'other', mod: 'usagi-editor'}, {pane: 'editor', tab: 'tab', mod: 'usagi-editor'}];
  assert.equal(await handleLink({source, link: {kind: 'file', raw: './main:7.js:2', path, line: 2}}), 'handled');
  assert.deepEqual(host.commands[0], ['pane.focus', {pane: 'editor'}]);
  const command = host.commands[1][0].slice('usagi-editor.'.length);
  assert.equal(editorLinkRequest(command, 'other', host.editors), null);
  assert.equal(editorLinkRequest(command, 'tab', [...host.editors, {pane: 'extra', tab: 'tab', mod: 'usagi-editor'}]), null);
  assert.deepEqual(editorLinkRequest(command, 'tab', host.editors), {machine: null, cwd: source.cwd, path, line: 2});
  assert.equal(editorLinkRequest('open-link:{bad JSON', 'tab', host.editors), null);
});

test('passes URLs, missing or non-regular paths, unsupported clients, and stale source tabs', async t => {
  const {dir, path} = await fixture(t);
  const click = link => handleLink({source, link: {kind: 'file', raw: path, ...link}});
  assert.equal(await click({kind: 'url', url: 'https://example.com'}), 'pass');
  assert.equal(await click({path: null}), 'pass');
  assert.equal(await click({path: dir}), 'pass');
  assert.equal(await click({path: join(dir, 'not-there')}), 'pass');
  host.wsl = true;
  assert.equal(await click({path}), 'pass');
  host.wsl = false; host.tab = 'other';
  assert.equal(await click({path}), 'pass');
  assert.deepEqual(host.commands, []);
});

test('does not open a different file after lexically normalizing a symlink parent', async t => {
  const {dir, path} = await fixture(t);
  await mkdir(join(dir, 'other', 'sub'), {recursive: true});
  await writeFile(join(dir, 'other', 'main:7.js'), 'not the root file');
  await symlink(join(dir, 'other', 'sub'), join(dir, 'alias'));
  const raw = `${dir}/alias/../main:7.js`;
  assert.equal(await handleLink({source, link: {kind: 'file', raw, path: raw}}), 'pass');
  assert.deepEqual(host.commands, []);
  assert.equal(await handleLink({source, link: {kind: 'file', raw: path, path}}), 'handled');
});

test('a remote diagnostic path resolves against the clicked terminal and stays remote', async t => {
  const {dir, path} = await fixture(t);
  source = {...source, machine: 'farside', terminal: 'farside/term'};
  const link = {kind: 'file', raw: './main:7.js:2:3', path: '/untrusted/local/path', line: 2, column: 3};
  assert.equal(await handleLink({source, link}), 'handled');
  assert.deepEqual(host.commands, [['pane.split', {pane: 'source', direction: 'right', mod: 'usagi-editor', props: {machine: 'farside', cwd: dir, path, line: 2, column: 3}}]]);
  assert.ok(host.checks.length >= 2);
  assert.ok(host.checks.every(({opts}) => opts.on === 'farside'));
  assert.equal(host.checks[0].args[1], `${dir}/./main:7.js:2:3`);
});

test('a literal remote filename wins over its apparent diagnostic suffix', async t => {
  const {dir} = await fixture(t);
  source = {...source, machine: 'farside', terminal: 'farside/term'};
  const path = join(dir, 'main:7.js:2');
  await writeFile(path, 'literal filename');
  assert.equal(await handleLink({source, link: {kind: 'file', raw: path, path: null, line: 2}}), 'handled');
  assert.deepEqual(host.commands[0][1].props, {machine: 'farside', cwd: dir, path});
});

test('remote file URIs decode once and reject an explicit foreign host', async t => {
  const {dir} = await fixture(t);
  const path = join(dir, 'space here%20.txt');
  await writeFile(path, 'fixture');
  source = {...source, machine: 'farside', terminal: 'farside/term'};
  const encoded = path.split('/').map(encodeURIComponent).join('/');
  const click = raw => handleLink({source, link: {kind: 'file', raw, path: null}});
  assert.equal(await click(`file://elsewhere${encoded}`), 'pass');
  assert.equal(await click('file://elsewhere'), 'pass');
  assert.equal(await click(`file://${dir}/bad%ZZ`), 'pass');
  assert.deepEqual(host.checks, []);
  assert.equal(await click('src/missing.txt'), 'pass');
  assert.equal(await click(`file://localhost${encoded}`), 'handled');
  assert.deepEqual(host.commands[0][1].props, {machine: 'farside', cwd: dir, path});
});

test('remote line anchors use Herdr coordinates rather than interpreting a raw URI fragment', async t => {
  const {dir, path} = await fixture(t);
  source = {...source, machine: 'farside', terminal: 'farside/term'};
  assert.equal(await handleLink({source, link: {kind: 'file', raw: `${path}#L3-L5`, path: null, line: 3}}), 'handled');
  assert.deepEqual(host.commands[0][1].props, {machine: 'farside', cwd: dir, path, line: 3});
});

test('an L-prefixed remote colon range jumps to its first line', async t => {
  const {dir, path} = await fixture(t);
  source = {...source, machine: 'farside', terminal: 'farside/term'};
  assert.equal(await handleLink({source, link: {kind: 'file', raw: `${path}:3-L5`, path: null, line: 3}}), 'handled');
  assert.deepEqual(host.commands[0][1].props, {machine: 'farside', cwd: dir, path, line: 3});
});

test('an unresolved relative remote path is not looked up in the active local cwd', async t => {
  await fixture(t);
  source = {...source, machine: 'farside', terminal: 'farside/term', cwd: null};
  assert.equal(await handleLink({source, link: {kind: 'file', raw: './main:7.js', path: null}}), 'pass');
  assert.deepEqual(host.checks, []);
  assert.deepEqual(host.commands, []);
});

test('recovers coordinates from plain paths without Herdr’s typed position', async t => {
  const {dir, path} = await fixture(t);
  for (const machine of [null, 'farside']) {
    source = {...source, machine};
    for (const [suffix, wanted] of [
      [':2:', {line: 2}], [':2:3', {line: 2, column: 3}],
      [':2-', {line: 2}], [':2-L5', {line: 2}], [':2-5', {line: 2}],
      ['#L2', {line: 2}], ['#L2-L5', {line: 2}], ['#L2C3-L5C1', {line: 2, column: 3}],
      ['(2, 3)', {line: 2, column: 3}],
    ]) {
      const link = {kind: 'file', raw: `./main:7.js${suffix}`, path: null};
      assert.equal(await handleLink({source, link}), 'handled', `${machine}: ${suffix}`);
      assert.deepEqual(host.commands.pop()[1].props, {machine, cwd: dir, path, ...wanted});
    }
  }
});

test('uses the start of a Codex-style range with start and end columns', async t => {
  const {dir, path} = await fixture(t);
  for (const machine of [null, 'farside']) {
    source = {...source, machine};
    for (const [suffix, native] of [
      [':2:3-5:1', {line: 1}], // Herdr may parse just the final :1 on an unresolved path.
      [':2:3-5:', {}], [':2:3-5', {line: 3}], [':2:3–5:1', {}],
    ]) {
      const link = {kind: 'file', raw: `./main:7.js${suffix}`, path: null, ...native};
      assert.equal(await handleLink({source, link}), 'handled', `${machine}: ${suffix}`);
      assert.deepEqual(host.commands.pop()[1].props, {machine, cwd: dir, path, line: 2, column: 3});
    }
  }
});

test('keeps the native interpretation if a shorter suffix resolves to a different file', async t => {
  const {dir, path} = await fixture(t);
  source = {...source, machine: 'farside', terminal: 'farside/term'};
  for (const [literal, suffix, line] of [
    [`${path}:2:3-5`, ':1', 1],
    [`${path}:2:3-5`, ':2', 2], // The native and expanded interpretations have the same line.
    [`${path}:2`, ':3-5', 3],
  ]) {
    await writeFile(literal, 'literal');
    const link = {kind: 'file', raw: `${literal}${suffix}`, path: null, line};
    assert.equal(await handleLink({source, link}), 'handled');
    assert.deepEqual(host.commands.pop()[1].props, {machine:'farside', cwd:dir, path:literal, line});
    await rm(literal);
  }
});

test('recovers a position when a file URI has an explicit path suffix or line anchor', async t => {
  const {dir, path} = await fixture(t);
  for (const machine of [null, 'farside']) {
    source = {...source, machine};
    for (const [suffix, wanted] of [
      [':2:3', {line: 2, column: 3}], ['#L2-L5', {line: 2}],
      ['#L2C3', {line: 2, column: 3}], ['#line=2&column=3', {line: 2, column: 3}],
      ['#notes', {}],
    ]) {
      const link = {kind: 'file', raw: `file://${path}${suffix}`, path: machine === null ? path : null};
      assert.equal(await handleLink({source, link}), 'handled', `${machine}: ${suffix}`);
      assert.deepEqual(host.commands.pop()[1].props, {machine, cwd: dir, path, ...wanted});
    }
  }
});

test('does not treat percent-encoded filename punctuation as a URI location', async t => {
  const {dir, path} = await fixture(t);
  const literal = `${path}#L2:3`;
  await writeFile(literal, 'literal');
  source = {...source, machine: 'farside', terminal: 'farside/term'};
  const encoded = literal.split('/').map(encodeURIComponent).join('/');
  assert.equal(await handleLink({source, link: {kind: 'file', raw: `file://${encoded}`, path: null}}), 'handled');
  assert.deepEqual(host.commands.pop()[1].props, {machine:'farside', cwd:dir, path:literal});
  await rm(literal);
  assert.equal(await handleLink({source, link: {kind: 'file', raw: `file://${encoded}`, path: null}}), 'pass');
});

test('never substitutes another file for a verified local URI destination', async t => {
  const {dir, path} = await fixture(t);
  const literal = `${path}:2:3-5`;
  await writeFile(literal, 'literal');
  const link = {kind:'file', raw:`file://${literal}:1`, path:literal};
  assert.equal(await handleLink({source, link}), 'handled');
  assert.deepEqual(host.commands.pop()[1].props, {machine:null, cwd:dir, path:literal});
  await rm(literal);
  assert.equal(await handleLink({source, link}), 'pass');
});

test('a known local literal filename wins over a suffix recovery', async t => {
  const {dir, path} = await fixture(t);
  const literal = `${path}:2`;
  await writeFile(literal, 'literal');
  const link = {kind: 'file', raw: `./main:7.js:2`, path: literal};
  assert.equal(await handleLink({source, link}), 'handled');
  assert.deepEqual(host.commands.pop()[1].props, {machine:null, cwd:dir, path:literal});
});

test('a home-relative path uses HOME on the source machine', async t => {
  const {dir, path} = await fixture(t);
  source = {...source, machine: 'farside', terminal: 'farside/term'};
  assert.equal(await handleLink({source, link: {kind: 'file', raw: '~/main:7.js', path: null}}), 'handled');
  assert.deepEqual(host.commands[0][1].props, {machine: 'farside', cwd: dir, path});
  assert.equal(host.checks[0].cmd, 'printenv');
});
