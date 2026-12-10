# Usagi Editor — local preview

A standalone native editor pane for Herdr Desktop 0.1.21 on Linux. It leaves the existing Usagi layout, Files preview, and Changes panel alone. It uses Herdr's built-in editor and file APIs; GNU `find` lists the local tree without running a shell.

## Try it

Place `mods/usagi-editor/` under the Herdr app home’s `mods/` directory. Run `herdr-app check <app-home>/mods/usagi-editor`, then open **Usagi: Open Editor beside terminal** from Herdr's command palette. You can also split from the CLI (replace the example path):

```sh
herdr-app do pane.split '{"direction":"right","mod":"usagi-editor","props":{"machine":null,"cwd":"/absolute/local/project"}}'
```

The launcher uses the workspace folder when no other folder is passed. **Open folder** changes what the tree shows without closing any document tabs. Expand folders lazily and click a regular UTF-8 text file to open it. The refresh button reloads the tree. **Save** (Ctrl+S) saves the selected tab; **Find** does literal find and single replacement in that tab. The dot marks a dirty tab. Closing a dirty file tab or using **Reload** asks before discarding its contents. Save before closing the whole Herdr pane or app: drafts are intentionally in memory only, and a host-level close does not ask for confirmation.

Local saves pass the original disk snapshot to Herdr. If the file was changed or removed after it was opened, Save fails and retains the draft. Reload is explicit; copy the draft elsewhere first if you want to keep both versions. The editor preserves UTF-8 BOM and LF/CRLF conventions; it rejects binary files, mixed or unsupported line endings, and files beyond the host's 1 MiB limit. The tree skips symlinks and special files and limits listings to 500 entries per folder, 5,000 visible rows, and 48 nested levels.

This first version is local-only. Remote browsing/saving, agent-output link handling, file creation/rename/delete, project-wide search, and docking next to Files/Changes are not included. The internal open request is `{ machine, cwd, path, line?, column? }` so a later remote backend or link handler can use the same entry point.

## Development checks

```sh
node --test mods/usagi-editor/*.test.mjs
herdr-app check "$PWD/mods/usagi-editor"
```

`main.test.mjs` drives the same view callbacks with a test host, a real local filesystem, and `find`. The native Herdr smoke test should separately confirm click-to-open, save/readback, and a stale-save attempt while a draft remains visible.
