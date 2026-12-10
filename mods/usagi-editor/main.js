import { View, div } from 'gpui-kit';
import { Editor, EditorState, Input, InputState, h_flex, v_flex } from 'gpui-base';
import { checking, exec, focused, nextCommand, pickFolder, props, readTextFile, settings, spaces, theme, writeTextFile } from 'herdr';
import { directoryEntries, dirty, documentFrom, fileTarget, locationRange, nextMatch, saveDocument } from './model.js';

const LIMIT = 500;
const leaf = path => path.split('/').at(-1) || '/';
const child = (path, name) => `${path === '/' ? '' : path}/${name}`;
const errorText = error => error?.message || String(error);
const address = ({machine, path}) => machine === null ? path : `${machine}:${path}`;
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
  active = null;
  error = '';
  confirm = null;
  showSearch = false;
  treeVisible = true;
  searchMessage = '';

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
      for (;;) {
        if (await nextCommand() === 'focus') (this.activeDocument()?.editor ?? this.handle)?.focus();
      }
    });
    cx.spawn(async cx => {
      const here = focused(), space = spaces().find(s => s.id === here?.space);
      const machine = p?.machine === undefined ? space?.machine ?? null : p.machine;
      let root = p?.cwd || (space && space.machine === machine ? here?.cwd || space.folder : '');
      try {
        if (!root && machine) {
          const start = await exec('pwd', [], {on: machine, timeout: 5000});
          if (start.code !== 0) throw new Error(start.stderr || 'Could not find the remote home folder.');
          root = start.stdout.replace(/\n$/, '');
        }
        if (root) await this.setRoot(root, cx, machine);
        if (p?.path) await this.openFile({ ...p, machine, cwd: root }, cx);
      } catch (error) {
        this.error = errorText(error);
        cx.notify();
      }
    });
  }

  activeDocument() { return this.documents.get(this.active); }

  async chooseFolder(cx) {
    try {
      const path = await pickFolder({ prompt: 'Choose a local folder for Usagi Editor' });
      if (path) await this.setRoot(path, cx);
    } catch (error) { this.error = errorText(error); cx.notify(); }
  }

  async setRoot(path, cx, machine = null) {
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
    const folders = this.folders, machine = this.rootMachine;
    const state = { loading: true, expanded: true, entries: [], more: false, error: '' };
    folders.set(path, state);
    cx.notify();
    try {
      // No shell: path is a single absolute argv value; NUL records preserve spaces and newlines.
      const out = await exec('find', ['-P', path, '-mindepth', '1', '-maxdepth', '1', '-printf', '%y\\0%f\\0'], { on: machine, timeout: 5000 });
      if (out.code !== 0) throw new Error(out.stderr?.trim() || 'Could not list this folder.');
      const entries = directoryEntries(out.stdout);
      state.entries = entries.slice(0, LIMIT);
      state.more = entries.length > LIMIT;
    } catch (error) { state.error = errorText(error); }
    finally {
      state.loading = false;
      if (this.folders === folders) cx.notify();
    }
  }

  async toggleDirectory(path, cx, machine = this.rootMachine) {
    if (machine !== this.rootMachine) return;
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
    let target;
    try { target = fileTarget(request); }
    catch (error) { this.error = errorText(error); cx.notify(); return; }
    const {machine, path, key} = target;
    this.error = '';
    this.confirm = null;
    this.active = key;
    cx.notify();
    if (!this.documents.has(key)) {
      if (!this.opening.has(key)) this.opening.set(key, readTextFile(path, {on: machine}));
      const pending = this.opening.get(key);
      try {
        const snapshot = await pending;
        if (!this.documents.has(key)) this.loadDocument(target, snapshot);
      } catch (error) {
        if (this.active === key) {
          this.active = [...this.documents.keys()].at(-1) ?? null;
          this.error = `${address(target)}: ${errorText(error)}`;
        }
      } finally { if (this.opening.get(key) === pending) this.opening.delete(key); }
    }
    const doc = this.documents.get(key);
    if (doc && this.active === key) {
      const range = locationRange(doc.editor.value(), request.line, request.column);
      if (range) doc.editor.set_selected_range(range);
      doc.editor.focus();
    }
    cx.notify();
  }

  loadDocument(target, snapshot) {
    const {machine, path, key} = target;
    const doc = documentFrom({machine, path, key}, snapshot), name = leaf(path), t = theme();
    doc.editor = EditorState.new({ language: language(name), value: doc.baseline, readonly: machine !== null,
      font_family: settings().font_family, syntax: { keyword: t.ansi5, string: t.ansi2, comment: t.muted, number: t.ansi3, function: t.ansi4 } });
    doc.editor.on('change', (_event, cx) => cx.notify());
    this.documents.set(key, doc);
    return doc;
  }

  async save(cx) {
    const doc = this.activeDocument();
    if (!doc || doc.machine !== null || doc.saving || doc.reloading) return;
    doc.message = '';
    try {
      const saving = saveDocument(doc, doc.editor.value(), writeTextFile);
      cx.notify();
      if (await saving) { doc.message = 'Saved'; doc.failed = false; }
    } catch (error) { doc.failed = true; doc.message = `${errorText(error)} Your draft is still open.`; }
    cx.notify();
  }

  closeDocument(doc, cx) {
    if (doc.saving || doc.reloading) return;
    if (dirty(doc, doc.editor.value())) { this.confirm = {action: 'close', doc}; cx.notify(); return; }
    this.remove(doc, cx);
  }

  remove(doc, cx) {
    if (this.documents.get(doc.key) !== doc || doc.saving || doc.reloading) return;
    this.documents.delete(doc.key);
    doc.editor.release();
    if (this.active === doc.key) this.active = [...this.documents.keys()].at(-1) ?? null;
    cx.notify();
  }

  async reload(doc, cx) {
    if (doc.saving || doc.reloading) return;
    if (dirty(doc, doc.editor.value())) { this.confirm = {action: 'reload', doc}; cx.notify(); return; }
    await this.reloadFromDisk(doc, cx);
  }

  async reloadFromDisk(doc, cx) {
    if (this.documents.get(doc.key) !== doc || doc.saving || doc.reloading) return;
    const originalDraft = doc.editor.value();
    doc.reloading = true;
    cx.notify();
    try {
      const snapshot = await readTextFile(doc.path, {on: doc.machine});
      if (doc.editor.value() !== originalDraft) throw new Error('The draft changed while reloading. Nothing was discarded.');
      const next = this.loadDocument(doc, snapshot);
      next.message = 'Reloaded';
      doc.editor.release();
    } catch (error) { doc.failed = true; doc.message = errorText(error); }
    finally { doc.reloading = false; cx.notify(); }
  }

  findNext(cx) {
    const doc = this.activeDocument(), query = this.findInput.value();
    if (!doc || !query) return;
    const range = nextMatch(doc.editor.value(), query, doc.editor.selected_range().end);
    this.searchMessage = range ? '' : 'No match';
    if (range) { doc.editor.set_selected_range(range); doc.editor.focus(); }
    cx.notify();
  }

  replaceMatch(cx) {
    const doc = this.activeDocument(), query = this.findInput.value();
    if (!doc || doc.machine !== null || !query || doc.reloading) return;
    const editor = doc.editor, text = editor.value(), selection = editor.selected_range();
    const range = text.slice(selection.start, selection.end) === query ? selection : nextMatch(text, query, selection.end);
    this.searchMessage = range ? 'Replaced one match' : 'No match';
    if (range) { editor.set_selected_range(range); editor.replace(this.replaceInput.value()); editor.focus(); }
    cx.notify();
  }

  render(cx) {
    const t = theme(), doc = this.activeDocument();
    const readonly = doc && doc.machine !== null, modified = doc && !readonly && dirty(doc, doc.editor.value());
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
      .when(!readonly, el => el.child(b('save', doc?.saving ? 'Saving…' : 'Save', task(cx => this.save(cx)), !modified || doc?.saving || doc?.reloading)))
      .child(b('reload', 'Reload', task(cx => this.reload(doc, cx)), !doc || doc.saving || doc.reloading))
      .child(b('find', 'Find', cx => { this.showSearch = !this.showSearch; cx.notify(); }, !doc)));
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
        .child(b(`select:${file.key}`, file.machine === null ? `${leaf(file.path)}${dirty(file, file.editor.value()) ? ' •' : ''}` : `${file.machine}: ${leaf(file.path)}`, cx => {
          this.active = file.key; this.confirm = null; this.searchMessage = ''; cx.notify(); file.editor.focus();
        }).tooltip(address(file)))
        .child(b(`close:${file.key}`, '×', cx => this.closeDocument(file, cx), file.saving || file.reloading)))));
    if (doc) {
      if (this.showSearch) edit.child(v_flex().flex_none()
        .child(bar().child(Input.new(this.findInput).flex_1().min_w(0)).child(b('next-match', 'Next', cx => this.findNext(cx)))
          .child(b('hide-search', '×', cx => { this.showSearch = false; cx.notify(); doc.editor.focus(); })))
        .when(!readonly, el => el.child(bar().child(Input.new(this.replaceInput).flex_1().min_w(0)).child(b('replace-match', 'Replace one', cx => this.replaceMatch(cx))))));
      edit.child(Editor.new(doc.editor).flex_1().min_h(0).min_w(0));
      edit.child(div().px(8).py(4).flex_none().text_color(doc.failed ? t.blocked : t.dim)
        .child((readonly ? `Read-only · ${doc.machine} · ` : '') + ((this.showSearch && this.searchMessage) || doc.message || (modified ? 'Unsaved changes' : doc.path))));
    } else edit.child(div().p(12).text_color(t.muted).child(this.opening.has(this.active) ? 'Opening file…' : 'Select a text file from the tree.'));
    return root.child(body.child(edit));
  }
}
