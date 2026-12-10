const STAGE = /^\.usagi-save-(?:[a-z0-9_]{8}|[0-9a-f]{32})$/;
const uncertain = 'Remote save outcome is unknown. Keep a copy of your draft and check the remote file before retrying.';
const unknownReason = new Map([
  ['transport-exit', 'The Herdr command exited without acknowledging the save. Check the connection and remote Python.'],
  ['invalid-ack', 'The remote worker did not return a valid acknowledgment.'],
  ['timeout', 'The remote save timed out.'],
]);

// The installed Herdr exec() does not expose stdin. Stage the two texts in a
// private directory and pass only references to the local bridge. It removes
// the stage before handing the draft to hc over stdin.
export async function remoteWrite({home, exec, writeTextFile}, machine, path, text, expected) {
  if (typeof machine !== 'string' || !machine || typeof expected !== 'string' || !path.startsWith('/')) {
    throw new Error('Remote save needs a machine, an absolute path, and an existing snapshot.');
  }
  const bridge = `${home}/mods/usagi-editor/remote_bridge.py`;
  async function run(op, ...args) {
    const out = await exec('python3', [bridge, op, home, ...args], {on: null, timeout: op === 'save' ? 16000 : 4000});
    if (out.code !== 0) throw new Error('Could not run the Usagi remote save bridge.');
    try { return JSON.parse(out.stdout); }
    catch { throw new Error('The remote save bridge returned an invalid response.'); }
  }
  const ready = await run('prepare');
  if (ready?.status !== 'ok' || typeof ready.stage !== 'string' || !STAGE.test(ready.stage)) {
    throw new Error(ready?.message || 'Could not prepare private save staging.');
  }
  const {stage} = ready;
  try {
    await writeTextFile(`${home}/${stage}/snapshot`, expected, null);
    await writeTextFile(`${home}/${stage}/draft`, text, null);
    let result;
    try { result = await run('save', stage, machine, path); }
    catch { throw new Error(uncertain); }
    if (result?.status === 'ok') return;
    if (result?.status === 'conflict' || result?.status === 'refused') {
      throw new Error(result.message || 'The remote save was refused.');
    }
    const reason = unknownReason.get(result?.reason);
    throw new Error(reason ? `${uncertain} ${reason}` : uncertain);
  } finally {
    // Cleanup is also done by the bridge before transport. This catches ordinary
    // early failures without masking the write result.
    try { await run('cleanup', stage); } catch { /* leave the private stage if the host died */ }
  }
}
