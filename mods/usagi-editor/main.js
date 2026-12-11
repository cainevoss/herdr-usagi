import { View, div, image } from 'gpui-kit';
import { Editor, EditorState, Input, InputState, h_flex, v_flex } from 'gpui-base';
import { appHome, checking, exec, focused, nextCommand, panes, pickFolder, props, readTextFile, settings, spaces, theme, writeTextFile } from 'herdr';
import { editorLinkRequest } from './link-request.js';
import { directoryEntries, dirty, documentFrom, fileTarget, locationRange, nextMatch, saveDocument } from './model.js';
import { remoteWrite } from './remote-save.js';

const LIMIT = 500;
const leaf = path => path.split('/').at(-1) || '/';
const child = (path, name) => `${path === '/' ? '' : path}/${name}`;
const errorText = error => error?.message || String(error);
const address = ({machine, path}) => machine === null ? path : `${machine}:${path}`;
const isImage = path => /\.(png|jpe?g|webp|gif|bmp|tiff?|ico)$/i.test(path);
const modifiedFile = doc => Boolean(doc?.editor && dirty(doc, doc.editor.value()));

const language = name => ({js:'javascript', mjs:'javascript', ts:'typescript', py:'python', rs:'rust', sh:'bash', yml:'yaml', md:'markdown'})[name.split('.').at(-1)] || name.split('.').at(-1);

function button(id, label, t, action, disabled = false) {
  const el = div().id(id).px(8).h(27).flex().items_center().flex_none().rounded(5)
    .text_color(disabled ? t.dim : t.foreground).child(label);
  return disabled ? el : el.cursor_pointer().hover(s => s.bg(t.hover)).on_click((_event, cx) => action(cx));
}

export default class UsagiEditor extends View {
  root = '';
  rootMachine = null;
  folders = new Map();
  documents = new Map();
  opening = new Map();
  previewLoads = new Set();
  previewRemovals = new Map();
  active = null;
  error = '';
  confirm = null;
  showSearch = false;
  treeVisible = true;
  searchMessage = '';
  previewSize = {width: 0, height: 0};
  closed = false;

  init(initial, cx) {
    // A split's saved props are exposed by the host even if init's argument is empty.
    const p = { ...initial, ...props() };
    this.handle = cx.focus_handle();
    this.findInput = InputState.new({ placeholder: 'Find literal text' });
    this.replaceInput = InputState.new({ placeholder: 'Replace with…' });
    this.findInput.on('submit', (_event, cx) => this.findNext(cx));
    this.replaceInput.on('submit', (_event, cx) => this.replaceMatch(cx));
    if (checking()) return;
    cx.spawn(async cx => {
      while (!this.closed) {
        const command = await nextCommand();
        if (this.closed) return;
        if (command === 'focus') (this.activeDocument()?.editor ?? this.handle)?.focus();
        else if (!p.overlay && !p.float && command.startsWith('open-link:')) {
          const request = editorLinkRequest(command, focused()?.tab, panes());
          if (request) cx.spawn(cx => this.openFile(request, cx));
        }
      }
    });
    cx.spawn(async cx => {
      if (this.closed) return;
      try {
        const here = focused(), available = spaces();
        const space = available.find(s => s.id === here?.space) ?? available.find(s => s.active);
        const spaceMachine = space?.machine ?? null;
        const machine = p?.machine === undefined ? spaceMachine : p.machine;
        const workspaceCwd = space && spaceMachine === machine
          ? (here?.space === space.id ? here?.cwd : null) || space.folder : null;
        let root = p?.cwd || workspaceCwd || '';
        if (!root) {
          const start = await exec('pwd', [], {on: machine, timeout: 5000});
          if (start.code !== 0) throw new Error(start.stderr || 'Could not find the starting folder.');
          root = start.stdout.replace(/\r?\n$/, '');
        }
        if (root) await this.setRoot(root, cx, machine);
        if (p?.path) await this.openFile({ ...p, machine, cwd: root }, cx);
      } catch (error) {
        if (this.closed) return;
        this.error = errorText(error);
        cx.notify();
      }
    });
  }

  activeDocument() { return this.documents.get(this.active); }

  async previewCommand(op, ...args) {
    const home = appHome();
    const result = await exec('python3', [`${home}/mods/usagi-editor/preview.py`, op, home, ...args],
      {on: null, timeout: op === 'create' ? 20000 : 2000});
    if (result.code !== 0) throw new Error('Image preview helper did not complete.');
    const data = JSON.parse(result.stdout);
    if (data.error) throw new Error(data.error);
    return data;
  }

  loadPreview(doc) {
    const pending = this.previewCommand('create', doc.machine ?? '', doc.path).then(async preview => {
      if (this.closed) { await this.dropPreview(preview); return null; }
      return {...doc, preview, reloading: false, failed: false, message: ''};
    }).finally(() => this.previewLoads.delete(pending));
    this.previewLoads.add(pending);
    return pending;
  }

  dropPreview(preview) {
    if (!preview) return;
    const {asset} = preview;
    if (!this.previewRemovals.has(asset)) this.previewRemovals.set(asset,
      this.previewCommand('remove', asset).catch(() => {}).finally(() => this.previewRemovals.delete(asset)));
    return this.previewRemovals.get(asset);
  }

  async close() {
    if (this.closed) return;
    this.closed = true;
    for (const doc of this.documents.values()) {
      doc.editor?.release();
      this.dropPreview(doc.preview);
    }
    this.findInput?.release?.();
    this.replaceInput?.release?.();
    this.documents.clear();
    this.confirm = null;
    this.opening.clear();
    await Promise.allSettled([...this.previewLoads, ...this.previewRemovals.values()]);
  }

  async chooseFolder(cx) {
    if (this.closed) return;
    try {
      const path = await pickFolder({ prompt: 'Choose a local folder for Usagi Editor' });
      if (path) await this.setRoot(path, cx);
    } catch (error) { if (!this.closed) { this.error = errorText(error); cx.notify(); } }
  }

  async setRoot(path, cx, machine = null) {
    if (this.closed) return;
    let target;
    try { target = fileTarget({path, machine}); }
    catch (error) { this.error = errorText(error); cx.notify(); return; }
    this.root = target.path;
    this.rootMachine = target.machine;
    this.folders = new Map();
    this.error = '';
    await this.loadDirectory(this.root, cx);
  }

  async loadDirectory(path, cx) {
    if (this.closed) return;
    const folders = this.folders, machine = this.rootMachine;
    const state = { loading: true, expanded: true, entries: [], more: false, error: '' };
    folders.set(path, state);
    cx.notify();
    try {
      const local = machine === null;
      // BSD find has no -printf. Use the folder as cwd so NUL-delimited records stay short.
      const filters = local ? [
        '(', '-type', 'd', '-exec', 'printf', 'd\\0%s\\0', '{}', '+', ')', '-o',
        '(', '-type', 'f', '-exec', 'printf', 'f\\0%s\\0', '{}', '+', ')',
      ] : ['-printf', '%y\\0%f\\0'];
      const out = await exec('find', ['-H', local ? '.' : path, '-mindepth', '1', '-maxdepth', '1', ...filters],
        { on: machine, cwd: local ? path : undefined, timeout: 5000 });
      if (out.code !== 0) throw new Error(out.stderr?.trim() || 'Could not list this folder.');
      const entries = directoryEntries(out.stdout, local);
      state.entries = entries.slice(0, LIMIT);
      state.more = entries.length > LIMIT;
    } catch (error) { state.error = errorText(error); }
    finally {
      state.loading = false;
      if (!this.closed && this.folders === folders) cx.notify();
    }
  }

  async toggleDirectory(path, cx, machine = this.rootMachine) {
    if (this.closed || machine !== this.rootMachine) return;
    const state = this.folders.get(path);
    if (!state || (state.error && !state.expanded)) await this.loadDirectory(path, cx);
    else { state.expanded = !state.expanded; cx.notify(); }
  }

  treeRows() {
    const rows = [];
    const add = (path, depth) => {
      if (depth > 48 || rows.length >= 5000) return;
      const state = this.folders.get(path);
      if (!state?.expanded) return;
      for (const {kind, name} of state.entries) {
        if (rows.length >= 5000) return;
        const full = child(path, name);
        rows.push({ kind, name, ...fileTarget({machine: this.rootMachine, path: full}), depth });
        if (kind === 'd') add(full, depth + 1);
      }
      const status = state.loading ? 'Loading…' : state.error || (state.more ? `Showing the first ${LIMIT} entries.` : '');
      if (status) rows.push({ kind: 'info', name: status, ...fileTarget({machine: this.rootMachine, path}), depth });
    };
    add(this.root, 0);
    return rows;
  }

  async openFile(request, cx) {
    if (this.closed) return;
    let target;
    try { target = fileTarget(request); }
    catch (error) { this.error = errorText(error); cx.notify(); return; }
    const {machine, path, key} = target;
    this.error = '';
    this.confirm = null;
    this.active = key;
    cx.notify();
    if (!this.documents.has(key)) {
      const preview = isImage(path);
      if (!this.opening.has(key)) this.opening.set(key, preview ? this.loadPreview(target) : readTextFile(path, {on: machine}));
      const pending = this.opening.get(key);
      try {
        const snapshot = await pending;
        if (this.closed) { if (preview) await this.dropPreview(snapshot?.preview); return; }
        if (!this.documents.has(key)) {
          if (preview) this.documents.set(key, snapshot);
          else this.loadDocument(target, snapshot);
        }
      } catch (error) {
        if (!this.closed && this.active === key) {
          this.active = [...this.documents.keys()].at(-1) ?? null;
          this.error = `${address(target)}: ${errorText(error)}`;
        }
      } finally { if (this.opening.get(key) === pending) this.opening.delete(key); }
    }
    if (this.closed) return;
    const doc = this.documents.get(key);
    if (doc?.editor && this.active === key) {
      const range = locationRange(doc.editor.value(), request.line, request.column);
      if (range) doc.editor.set_selected_range(range);
      doc.editor.focus();
    } else if (doc && this.active === key) this.handle?.focus();
    cx.notify();
  }

  loadDocument(target, snapshot) {
    const {machine, path, key} = target;
    const doc = documentFrom({machine, path, key}, snapshot), name = leaf(path), t = theme();
    doc.editor = EditorState.new({ language: language(name), value: doc.baseline, readonly: false,
      font_family: settings().font_family, syntax: { keyword: t.ansi5, string: t.ansi2, comment: t.muted, number: t.ansi3, function: t.ansi4 } });
    doc.editor.on('change', (_event, cx) => {
      if (!doc.failed) doc.message = '';
      cx.notify();
    });
    this.documents.set(key, doc);
    return doc;
  }

  async save(cx) {
    const doc = this.activeDocument();
    if (this.closed || !doc?.editor || doc.saving || doc.reloading || !modifiedFile(doc)) return;
    doc.message = '';
    try {
      const saving = saveDocument(doc, doc.editor.value(), writeTextFile, (...args) =>
        remoteWrite({home: appHome(), exec, writeTextFile}, ...args));
      cx.notify();
      if (await saving) {
        doc.failed = false;
        if (!this.closed && !modifiedFile(doc)) {
          doc.message = 'Saved';
          if (this.confirm?.doc === doc) this.confirm = null;
        }
      }
    } catch (error) { doc.failed = true; doc.message = `${errorText(error)} Your draft is still open.`; }
    if (!this.closed) cx.notify();
  }

  closeDocument(doc, cx) {
    if (doc.saving || doc.reloading) return;
    if (modifiedFile(doc)) { this.confirm = {action: 'close', doc}; cx.notify(); return; }
    this.remove(doc, cx);
  }

  remove(doc, cx) {
    if (this.documents.get(doc.key) !== doc || doc.saving || doc.reloading) return;
    this.documents.delete(doc.key);
    doc.editor?.release();
    this.dropPreview(doc.preview);
    if (this.active === doc.key) this.active = [...this.documents.keys()].at(-1) ?? null;
    cx.notify();
  }

  async reload(doc, cx) {
    if (doc.saving || doc.reloading) return;
    if (modifiedFile(doc)) { this.confirm = {action: 'reload', doc}; cx.notify(); return; }
    await this.reloadFromDisk(doc, cx);
  }

  async reloadFromDisk(doc, cx) {
    if (this.documents.get(doc.key) !== doc || doc.saving || doc.reloading) return;
    const originalDraft = doc.editor?.value();
    doc.reloading = true;
    cx.notify();
    try {
      if (doc.preview) {
        const next = await this.loadPreview(doc);
        if (next && this.closed) await this.dropPreview(next.preview);
        else if (next) {
          this.documents.set(doc.key, next);
          cx.notify();
          await this.dropPreview(doc.preview);
        }
        return;
      }
      const snapshot = await readTextFile(doc.path, {on: doc.machine});
      if (this.closed) return;
      if (doc.editor.value() !== originalDraft) throw new Error('The draft changed while reloading. Nothing was discarded.');
      const next = this.loadDocument(doc, snapshot);
      next.message = 'Reloaded';
      doc.editor.release();
      if (this.active === doc.key) next.editor.focus();
    } catch (error) { doc.failed = true; doc.message = errorText(error); }
    finally { doc.reloading = false; if (!this.closed) cx.notify(); }
  }

  findNext(cx) {
    const doc = this.activeDocument(), query = this.findInput.value();
    if (!doc?.editor || !query) return;
    const range = nextMatch(doc.editor.value(), query, doc.editor.selected_range().end);
    this.searchMessage = range ? '' : 'No match';
    if (range) { doc.editor.set_selected_range(range); doc.editor.focus(); }
    cx.notify();
  }

  replaceMatch(cx) {
    const doc = this.activeDocument(), query = this.findInput.value();
    if (!doc?.editor || !query || doc.reloading) return;
    const editor = doc.editor, text = editor.value(), selection = editor.selected_range();
    const range = text.slice(selection.start, selection.end) === query ? selection : nextMatch(text, query, selection.end);
    this.searchMessage = range ? 'Replaced one match' : 'No match';
    if (range) { editor.set_selected_range(range); editor.replace(this.replaceInput.value()); editor.focus(); }
    cx.notify();
  }

  render(cx) {
    const t = theme(), doc = this.activeDocument();
    const modified = modifiedFile(doc);
    const b = (id, label, handler, disabled) => button(id, label, t, handler, disabled);
    const task = fn => cx => cx.spawn(fn);
    const bar = () => h_flex().h(34).flex_none().gap(3).items_center().px(5).bg(t.chrome);
    const root = v_flex().id('usagi-editor').track_focus(this.handle).size_full().min_w(0).min_h(0)
      .overflow_hidden().bg(t.background).text_color(t.foreground).text_size(12)
      .on_key_down((e, cx) => {
        if (e.keystroke === 'cmd-s' || e.keystroke === 'ctrl-s') { cx.stop_propagation(); cx.spawn(cx => this.save(cx)); }
      });
    root.child(bar()
      .child(b('tree-toggle', this.treeVisible ? 'Hide tree' : 'Show tree', cx => { this.treeVisible = !this.treeVisible; cx.notify(); }))
      .child(b('folder', this.rootMachine === null ? 'Open folder' : 'Open local folder', task(cx => this.chooseFolder(cx))))
      .when(!doc?.preview, el => el.child(b('save', doc?.saving ? 'Saving…' : 'Save', task(cx => this.save(cx)), !modified || doc?.saving || doc?.reloading)))
      .child(b('reload', 'Reload', task(cx => this.reload(doc, cx)), !doc || doc.saving || doc.reloading))
      .when(!doc?.preview, el => el.child(b('find', 'Find', cx => { this.showSearch = !this.showSearch; cx.notify(); }, !doc))));
    if (this.error) root.child(div().px(9).py(5).text_color(t.blocked).child(this.error));
    if (this.confirm) {
      const {action, doc} = this.confirm;
      root.child(bar().child(div().flex_1().min_w(0).truncate().child(`Discard unsaved changes to ${leaf(doc.path)}?`))
        .child(b('discard', action === 'close' ? 'Discard & close' : 'Discard & reload', cx => {
          this.confirm = null;
          if (action === 'close') this.remove(doc, cx);
          else cx.spawn(cx => this.reloadFromDisk(doc, cx));
        }))
        .child(b('cancel', 'Keep draft', cx => { this.confirm = null; cx.notify(); })));
    }
    const body = h_flex().flex_1().min_h(0).min_w(0).items_stretch();
    if (this.treeVisible) {
      body.child(v_flex().w(160).flex_none().min_h(0).border_r_1().border_color(t.border)
        .child(bar().child(div().flex_1().min_w(0).truncate().tooltip(this.root ? address({machine: this.rootMachine, path: this.root}) : 'No folder')
          .child(this.rootMachine === null ? leaf(this.root) : `${this.rootMachine} · ${leaf(this.root)}`))
          .child(b('refresh', '↻', task(cx => this.setRoot(this.root, cx, this.rootMachine)), !this.root)))
        .child(v_flex().id('usagi-editor-tree').flex_1().min_h(0).overflow_y_scrollbar().children(this.treeRows().map(row => {
          const el = div().id(`${row.kind}:${row.key}`).h(24).flex_none().pl(6 + Math.min(row.depth, 10) * 9).pr(5).truncate()
            .text_color(row.kind === 'info' ? t.muted : t.foreground);
          if (row.kind === 'info') return el.child(row.name);
          const mark = row.kind === 'd' ? this.folders.get(row.path)?.expanded ? '▾ ' : '▸ ' : '  ';
          return el.tooltip(address(row)).cursor_pointer().hover(s => s.bg(t.hover))
            .when(row.key === this.active, el => el.bg(t.selected))
            .on_click((_e, cx) => cx.spawn(cx => row.kind === 'd' ? this.toggleDirectory(row.path, cx, row.machine) : this.openFile(row, cx)))
            .child(mark + row.name);
        }))));
    }
    const edit = v_flex().min_w(0).min_h(0).flex_1();
    if (this.documents.size) edit.child(bar().id('usagi-editor-tabs').overflow_x_scrollbar().children([...this.documents.values()].map(file =>
      h_flex().id(`tab:${file.key}`).items_center().flex_none().rounded(5).when(file === doc, el => el.bg(t.selected))
        .child(b(`select:${file.key}`, `${file.machine === null ? '' : `${file.machine}: `}${leaf(file.path)}${modifiedFile(file) ? ' •' : ''}`, cx => {
          this.active = file.key; this.confirm = null; this.searchMessage = ''; cx.notify(); (file.editor ?? this.handle).focus();
        }).tooltip(address(file)))
        .child(b(`close:${file.key}`, '×', cx => this.closeDocument(file, cx), file.saving || file.reloading)))));
    if (doc?.preview) {
      const p = doc.preview;
      const scale = Math.min(1, (this.previewSize.width - 16) / p.width, (this.previewSize.height - 16) / p.height);
      edit.child(div().id('image-preview').flex_1().min_h(0).min_w(0).flex().items_center().justify_center().overflow_hidden()
        .on_size_change((size, cx) => {
          if (size.width !== this.previewSize.width || size.height !== this.previewSize.height) { this.previewSize = size; cx.notify(); }
        }).when(scale > 0, el => el.child(image(p.asset).w(Math.max(1, Math.floor(p.width * scale))).h(Math.max(1, Math.floor(p.height * scale))))));
      edit.child(div().p(6).flex_none().text_color(doc.failed ? t.blocked : t.dim)
        .child(`${p.format} preview · ${address(doc)}${doc.message ? ` · ${doc.message}` : ''}`));
    } else if (doc) {
      if (this.showSearch) edit.child(v_flex().flex_none()
        .child(bar().child(Input.new(this.findInput).flex_1().min_w(0)).child(b('next-match', 'Next', cx => this.findNext(cx)))
          .child(b('hide-search', '×', cx => { this.showSearch = false; cx.notify(); doc.editor.focus(); })))
        .child(bar().child(Input.new(this.replaceInput).flex_1().min_w(0)).child(b('replace-match', 'Replace one', cx => this.replaceMatch(cx)))));
      edit.child(Editor.new(doc.editor).flex_1().min_h(0).min_w(0));
      edit.child(div().px(8).py(4).flex_none().text_color(doc.failed ? t.blocked : t.dim)
        .child((doc.machine === null ? '' : `Remote · ${doc.machine} · `) + ((this.showSearch && this.searchMessage) || doc.message || (modified ? 'Unsaved changes' : doc.path))));
    } else edit.child(div().p(12).text_color(t.muted).child(this.opening.has(this.active) ? 'Opening file…' : 'Select a text file or image from the tree.'));
    return root.child(body.child(edit));
  }
}
