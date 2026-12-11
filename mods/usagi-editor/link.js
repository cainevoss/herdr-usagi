import { exec, focused, panes, run, settings, window } from 'herdr';
import { fileTarget } from './model.js';
import { EDITOR_MOD, editorLinkCommand, editorsInTab } from './link-request.js';

const absolute = path => typeof path === 'string' && path.startsWith('/') && !path.includes('\0');
const dirname = path => path.slice(0, path.lastIndexOf('/')) || '/';
const optionsFor = on => ({on, timeout: 4000});

async function regularFile(path, machine) {
  if (!absolute(path)) return null;
  try {
    const target = fileTarget({machine, path}).path;
    const options = optionsFor(machine);
    if ((await exec('test', ['-f', path], options)).code !== 0) return null;
    // The editor normalizes paths lexically. A symlink before .. can make the
    // normalized path point to another inode; never open that other file.
    if (target !== path && (await exec('test', [path, '-ef', target], options)).code !== 0) return null;
    return target;
  } catch { return null; }
}

const positive = n => Number.isSafeInteger(n) && n > 0 && n <= 0xffffffff;
function location(line, column) {
  line = Number(line);
  column = Number(column);
  return positive(line) ? {line, ...(positive(column) ? {column} : {})} : null;
}

function colonLocation(raw) {
  return /:([0-9]+)(?::([0-9]+))?$/.exec(raw);
}

function nativeTail(raw) {
  return /:([0-9]+)-L?[0-9]+$/.exec(raw) ?? colonLocation(raw);
}

function splitLocation(raw, trim = true) {
  // A producer can leave a diagnostic colon at the end, or wrap right after
  // a range's dash. The start line is usable even if the end was not linked.
  const bare = trim ? raw.replace(/[.:]$/, '') : raw;
  const hit = /#L([0-9]+)(?:C([0-9]+))?(?:-(?:L?[0-9]+(?:C[0-9]+)?)?)?$/.exec(bare)
    ?? /:([0-9]+)(?::([0-9]+))?[-–](?:L?[0-9]+(?::[0-9]+)?)?$/.exec(bare)
    ?? colonLocation(bare)
    ?? /\(([0-9]+),\s*([0-9]+)\)$/.exec(bare);
  const at = hit && location(hit[1], hit[2]);
  return at ? {spelling: bare.slice(0, hit.index), at} : null;
}

async function resolveFileUri(raw, machine, known) {
  const uri = /^file:(?:\/\/([^/?#]*)(\/[^?#]*)|(\/(?!\/)[^?#]*))(?:\?[^#]*)?(?:#(.*))?$/i.exec(raw);
  if (!uri || (uri[1] && uri[1].toLowerCase() !== 'localhost')) return null;
  const spelling = uri[2] ?? uri[3];
  const fragment = uri[4] ?? '';
  const anchor = /^L([0-9]+)(?:C([0-9]+))?(?:-L?[0-9]+(?:C[0-9]+)?)?$/.exec(fragment)
    ?? /^line=([0-9]+)(?:&column=([0-9]+))?$/.exec(fragment);
  const at = anchor && location(anchor[1], anchor[2]);
  try {
    // A verified local URI destination takes precedence over a broader suffix
    // interpretation, even when that interpretation also names a real file.
    if (known) {
      if (at) return {path: known, ...at};
      const suffix = splitLocation(spelling, false);
      const path = suffix && await regularFile(decodeURIComponent(suffix.spelling), machine);
      return {path: known, ...(path === known ? suffix.at : null)};
    }
    const literal = await regularFile(decodeURIComponent(spelling), machine);
    if (literal) return {path: literal, ...at};
    // Only an unescaped suffix can be a location. %3A and %23 belong to the filename.
    const suffix = splitLocation(spelling, false);
    if (!suffix) return null;
    const tail = nativeTail(spelling);
    if (tail && tail.index > suffix.spelling.length) {
      const path = await regularFile(decodeURIComponent(spelling.slice(0, tail.index)), machine);
      if (path) return {path, ...(at ?? location(tail[1], tail[2]))};
    }
    const path = await regularFile(decodeURIComponent(suffix.spelling), machine);
    return path ? {path, ...(at ?? suffix.at)} : null;
  } catch { return null; }
}

async function plainPath(raw, {machine, cwd}) {
  if (absolute(raw)) return raw;
  if (raw.startsWith('~/') || raw.startsWith('$HOME/')) {
    try {
      const result = await exec('printenv', ['HOME'], optionsFor(machine));
      const home = result.stdout?.replace(/\r?\n$/, '');
      if (result.code !== 0 || !absolute(home)) return null;
      return `${home}/${raw.slice(raw.indexOf('/') + 1)}`;
    } catch { return null; }
  }
  if (!absolute(cwd) || raw.includes('://')) return null;
  if (raw.startsWith('$PWD/')) raw = raw.slice(5);
  else if (raw.startsWith('$')) return null;
  return `${cwd}/${raw}`;
}

async function resolveFile(link, source) {
  const {machine} = source;
  const raw = link.raw;
  const known = machine === null ? await regularFile(link.path, null) : null;
  if (machine === null && link.path != null && !known) return null;
  if (typeof raw === 'string' && /^file:/i.test(raw)) return resolveFileUri(raw, machine, known);

  const at = location(link.line, link.column);
  const fallback = known ? {path: known, ...at} : null;
  if ((known && at) || typeof raw !== 'string' || !raw.includes('/') || raw.includes('\0')) return fallback;
  const suffix = splitLocation(raw);
  if (!suffix && machine === null) return fallback;
  const spelling = await plainPath(raw, source);
  if (!spelling) return fallback;

  // Try real filenames first, even when their spelling looks like diagnostics.
  const literal = await regularFile(spelling, machine);
  if (literal) return fallback ?? {path: literal};
  const bare = spelling.replace(/[.:]$/, '');
  if (bare !== spelling) {
    const unpunctuated = await regularFile(bare, machine);
    if (unpunctuated) return fallback ?? {path: unpunctuated};
  }
  if (!suffix) return fallback;
  // Native parsing may see only the final :column or :start-end. Try its
  // longer filename before the extended range, even if both start lines match.
  const tail = nativeTail(raw.replace(/[.:]$/, ''));
  const tailAt = tail && location(tail[1], tail[2]);
  const longer = tailAt && tail.index > suffix.spelling.length && (!at || tailAt.line === at.line);
  if (!known && longer) {
    const path = await regularFile(spelling.slice(0, tail.index - raw.length), machine);
    if (path) return {path, ...tailAt, ...at};
  }
  if (at && at.line !== suffix.at.line && !longer) return fallback;
  const length = raw.length - suffix.spelling.length;
  const path = await regularFile(spelling.slice(0, -length), machine);
  if (!path || (known && known !== path)) return fallback;
  return {path, ...suffix.at, ...(!longer ? at : null)};
}

function sourcePanes(source) {
  if (!source?.pane || !source.tab || !source.terminal || focused()?.tab !== source.tab) return null;
  const all = panes();
  // The click names the terminal actually drawn in the pane. panes() may
  // still report the original terminal when terminal.show swaps another in.
  return all.some(p => p.pane === source.pane && p.terminal && p.tab === source.tab) ? all : null;
}

export async function handleLink({link, source}) {
  const machine = source?.machine;
  if (link?.kind !== 'file' || (machine !== null && (typeof machine !== 'string' || !machine)) || settings()?.wsl || window()?.platform === 'windows') return 'pass';
  if (!sourcePanes(source)) return 'pass';
  const file = await resolveFile(link, source);
  if (!file?.path) return 'pass';
  const all = sourcePanes(source); // The target tab or terminal may have gone away while checking the path.
  if (!all) return 'pass';
  const request = {machine, cwd: absolute(source.cwd) ? source.cwd : dirname(file.path), ...file};
  const editors = editorsInTab(all, source.tab);
  if (editors.length > 1) return 'pass'; // No per-pane mod command in Herdr 0.1.21.
  if (editors.length === 1) {
    const {pane} = editors[0];
    run('pane.focus', {pane});
    run(editorLinkCommand(source.tab, pane, request));
  } else run('pane.split', {pane: source.pane, direction: 'right', mod: EDITOR_MOD, props: request});
  return 'handled';
}
