// POSIX paths on either machine. Never resolve against a later focus.
export function fileTarget({ machine = null, cwd, path }) {
  if (machine !== null && (typeof machine !== 'string' || !machine.trim() || machine.includes('\0'))) {
    throw new Error('Invalid machine.');
  }
  if (typeof path !== 'string' || !path || path.includes('\0')) throw new Error('Invalid path.');
  const input = path.startsWith('/') ? path : typeof cwd === 'string' && cwd.startsWith('/') && !cwd.includes('\0') ? `${cwd}/${path}` : '';
  if (!input) throw new Error('An absolute file path or working directory is required.');
  const parts = [];
  for (const part of input.split('/')) {
    if (part === '..') parts.pop();
    else if (part && part !== '.') parts.push(part);
  }
  const resolved = `/${parts.join('/')}`;
  return { machine, path: resolved, key: JSON.stringify([machine, resolved]) };
}

export function directoryEntries(stdout, relativePaths = false) {
  if (!stdout) return [];
  const fields = stdout.split('\0');
  if (fields.pop() !== '' || fields.length % 2 !== 0) throw new Error('Incomplete directory listing.');
  const entries = [];
  for (let i = 0; i < fields.length; i += 2) {
    const [kind, path] = [fields[i], fields[i + 1]];
    if (relativePaths && !path.startsWith('./')) continue;
    const name = relativePaths ? path.slice(2) : path;
    // Do not follow directory or file symlinks from the tree.
    if ((kind === 'd' || kind === 'f') && name && name !== '.' && name !== '..' && !name.includes('/') && !name.includes('\uFFFD')) entries.push({ kind, name });
  }
  return entries.sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === 'd' ? -1 : 1));
}

export function documentFrom(target, snapshot) {
  if (typeof snapshot !== 'string') throw new Error('This file no longer exists.');
  if (snapshot.includes('\0')) throw new Error('Binary files cannot be edited.');
  const bom = snapshot.startsWith('\uFEFF') ? '\uFEFF' : '';
  const body = snapshot.slice(bom.length);
  const withoutCrlf = body.replace(/\r\n/g, '');
  const eol = body.includes('\r\n') ? '\r\n' : '\n';
  if (withoutCrlf.includes('\r') || (eol === '\r\n' && withoutCrlf.includes('\n'))) {
    throw new Error('Mixed or unsupported line endings: this file was not opened for editing.');
  }
  return { ...target, snapshot, baseline: body.replace(/\r\n/g, '\n'), bom, eol, saving: false };
}

const normalizeDraft = draft => draft.replace(/\r\n?/g, '\n');
export function dirty(doc, draft) { return doc.baseline !== normalizeDraft(draft); }

export async function saveDocument(doc, draft, write, writeRemote) {
  // Never pass a remote path to Herdr's local-only writeTextFile.
  if (doc.machine !== null && !writeRemote) return false;
  if (doc.saving || !dirty(doc, draft)) return false;
  if (draft.includes('\0')) throw new Error('Binary files cannot be saved.');
  doc.saving = true;
  try {
    const normalized = normalizeDraft(draft);
    const text = doc.bom + normalized.replace(/\n/g, doc.eol);
    // The host compares the exact saved snapshot, not the editor's normalized value.
    if (doc.machine === null) await write(doc.path, text, doc.snapshot);
    else await writeRemote(doc.machine, doc.path, text, doc.snapshot);
    doc.snapshot = text;
    doc.baseline = normalized;
    return true;
  } finally {
    doc.saving = false;
  }
}

export function nextMatch(text, query, from) {
  if (!query) return null;
  let start = text.indexOf(query, from);
  if (start < 0 && from > 0) start = text.indexOf(query);
  return start < 0 ? null : { start, end: start + query.length };
}

export function locationRange(text, line, column = 1) {
  if (!Number.isSafeInteger(line) || line < 1) return null;
  let start = 0;
  for (let n = 1; n < line; n++) {
    const next = text.indexOf('\n', start);
    if (next < 0) return { start: text.length, end: text.length };
    start = next + 1;
  }
  const next = text.indexOf('\n', start), end = next < 0 ? text.length : next;
  let index = Math.min(end, start + (Number.isSafeInteger(column) && column > 0 ? column - 1 : 0));
  const unit = text.charCodeAt(index);
  if (index > start && unit >= 0xDC00 && unit <= 0xDFFF) index--;
  return { start: index, end: index };
}
