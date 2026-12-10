import test from 'node:test';
import assert from 'node:assert/strict';
import { remoteWrite } from './remote-save.js';

function host(status, reason = undefined) {
  const calls = [];
  const privateWrites = [];
  return {
    calls, privateWrites, home: '/app',
    writeTextFile: async (...args) => { privateWrites.push(args); },
    exec: async (cmd, args, options) => {
      calls.push(args.slice(1));
      assert.equal(cmd, 'python3');
      assert.equal(options.on, null);
      if (args[1] === 'prepare') return {code: 0, stdout: '{"status":"ok","stage":".usagi-save-test_789"}'};
      if (args[1] === 'save') return {code: 0, stdout: JSON.stringify({status, reason, message: 'The remote file changed.'})};
      return {code: 0, stdout: '{"status":"ok"}'};
    },
  };
}

test('remote save sends only staging references in argv and cleans after success', async () => {
  const api = host('ok');
  await remoteWrite(api, 'farside', '/folder/a;b.txt', 'private draft', 'private snapshot');
  assert.deepEqual(api.calls, [
    ['prepare', '/app'], ['save', '/app', '.usagi-save-test_789', 'farside', '/folder/a;b.txt'],
    ['cleanup', '/app', '.usagi-save-test_789'],
  ]);
  assert.deepEqual(api.privateWrites, [
    ['/app/.usagi-save-test_789/snapshot', 'private snapshot', null],
    ['/app/.usagi-save-test_789/draft', 'private draft', null],
  ]);
});

test('reports conflicts and unconfirmed writes without retrying', async () => {
  for (const [status, message] of [['conflict', /changed/], ['unknown', /outcome is unknown/i]]) {
    const api = host(status);
    await assert.rejects(remoteWrite(api, 'farside', '/file', 'new', 'old'), message);
    assert.equal(api.calls.filter(([op]) => op === 'save').length, 1);
    assert.equal(api.calls.at(-1)[0], 'cleanup');
  }
});

test('a failed local stage never calls save', async () => {
  const api = host('ok');
  api.writeTextFile = async () => { throw new Error('no space left'); };
  await assert.rejects(remoteWrite(api, 'farside', '/file', 'new', 'old'), /no space left/i);
  assert.deepEqual(api.calls.map(([op]) => op), ['prepare', 'cleanup']);
});

test('a transport timeout gives a diagnostic without making the outcome certain', async () => {
  const api = host('unknown', 'timeout');
  await assert.rejects(remoteWrite(api, 'farside', '/file', 'new', 'old'), /outcome is unknown.*timed out/i);
  assert.equal(api.calls.filter(([op]) => op === 'save').length, 1);
});
