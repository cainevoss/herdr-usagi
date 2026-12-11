# Usagi Editor — local and remote editing

A standalone native editor pane for Herdr Desktop 0.1.21 on macOS and Linux. The book icon in Usagi's toolbar opens an editor split; the built-in Files and Changes panels remain available. Local browsing uses macOS or GNU `find` without running a shell. Remote browsing requires a Linux host with GNU `find`. Windows and WSL are not supported.

## Try it

Place `mods/usagi-editor/` under the Herdr app home’s `mods/` directory. Run `herdr-app check <app-home>/mods/usagi-editor`, then open **Usagi: Open Editor beside terminal** from Herdr's command palette. You can also split from the CLI (replace the example path):

```sh
herdr-app do pane.split '{"direction":"right","mod":"usagi-editor","props":{"machine":null,"cwd":"/absolute/local/project"}}'
```

The launcher uses the workspace folder when no other folder is passed. **Open folder** changes what the tree shows without closing any document tabs. Expand folders lazily and click a regular UTF-8 text file to open it. The refresh button reloads the tree. **Save** (Cmd+S on macOS, Ctrl+S on Linux) saves the selected tab; **Find** does literal find and single replacement in that tab. The dot marks a dirty tab. Closing a dirty file tab or using **Reload** asks before discarding its contents. Save before closing the whole Herdr pane or app: drafts are intentionally in memory only, and a host-level close does not ask for confirmation.

Local saves pass the original disk snapshot to Herdr. If the file was changed or removed after it was opened, Save fails and retains the draft. Reload is explicit; copy the draft elsewhere first if you want to keep both versions. The editor preserves UTF-8 BOM and LF/CRLF conventions; it rejects binary files, mixed or unsupported line endings, and files beyond the host's 1 MiB limit. The tree skips symlinks and special files and limits listings to 500 entries per folder, 5,000 visible rows, and 48 nested levels.

## Remote browsing and editing

Launch the editor from a connected Herdr workspace on a Linux machine with GNU `find`, or pass an existing Herdr machine name and a remote path explicitly from a local workspace:

```sh
herdr-app do pane.split '{"direction":"right","mod":"usagi-editor","props":{"machine":"farside","cwd":"/absolute/remote/project"}}'
```

Remote files open ready to edit, with the machine name visible in the tab and status bar. Typing and Replace only change the draft; Save writes it back. The same absolute path on two machines opens separate tabs, and Reload and Save always use the tab's original machine even if the tree has switched to a local folder. **Open local folder** changes only the tree; open remote tabs stay open.

Remote editing needs Python 3 on the local macOS or Linux machine and on the remote Linux host, plus local `hc` with `exec -i` support (verified with 0.1.23). Install `remote-save.js` and `remote_bridge.py` with the other mod files. There is no service or script to install on the remote machine. The bridge sends content via the existing Herdr connection's stdin, not command-line arguments. Desktop 0.1.21 requires a private local staging directory; the bridge unlinks both staged texts before sending the request. An interrupted local process can leave a private `.usagi-save-*` directory under the Herdr app home.

Remote Save compares the original snapshot on the machine that owns the file, rechecks it immediately before an atomic replacement, preserves basic permissions, and verifies the written bytes before acknowledging success. This is not a filesystem compare-and-swap against an unrelated process writing in the final instant before rename. If a file has already changed or been deleted, the editor keeps your draft and does not recreate or overwrite it. If the connection drops and the outcome is unknown, copy your draft elsewhere and check the remote file before retrying. Only existing, single-linked regular UTF-8 files you own and can write are supported. Symlinks in the path, special permission bits, and unsupported extended attributes (including ACLs) are refused. A SELinux label is allowed only when the staged file already has the same label; the bridge never relabels files.

## Image previews

Click a PNG, JPEG (`.jpg` or `.jpeg`), WebP, GIF, BMP, TIFF (`.tif` or `.tiff`), or ICO file to open a read-only preview. Animated and multi-image files show only the first frame or page. The preview fits inside the pane without stretching, shows the source machine and path, and supports Reload. It has no Save action and never modifies the original. SVG, PDF and video previews are not included.

Install `preview.py` alongside the other mod files. Previews use Python 3 and local ImageMagick (`magick`); on remote Linux machines only Python 3 is needed. The helper accepts up to 32 MiB for local images and 4 MiB for images transferred over the Herdr connection. It validates the format and limits decoding, then generates a PNG of at most 1600 × 1600 pixels. The private `.usagi-preview-*` directories in Herdr's app home are removed when previews close normally; an interrupted process can leave a cache behind.

## Open files from terminal output

Cmd-click on macOS or Ctrl-click on Linux on a file link that Herdr recognizes. Usagi opens a split beside the clicked terminal, or reuses the editor if there is just one in that tab. Paired Linux links resolve on the source machine, and relative paths use the clicked terminal's working directory.

The same handler works for every agent. It understands `:42`, `:42:7`, `:42-50`, `:42:7-50:3`, `#L42-L50`, and `#L42C7-L50C3`, including line anchors in `file:` links. Ranges jump to their start. If Herdr passes `:42:` or an incomplete `:42-` suffix, Usagi can still jump to line 42. Parenthesized positions such as `(42, 7)` work only if the whole suffix reaches the handler, for example in an explicit hyperlink. Usagi preserves existing literal filenames and leaves web links alone.

Herdr still decides what is clickable: bare filenames, truncated paths, and positions rendered outside the detected link may not reach Usagi. Remove `usagi-editor` from the layout's `link_handlers` to turn off this behavior.

File creation/rename/delete, project-wide search, and docking next to Files/Changes are not included.

## Development checks

```sh
node --test mods/usagi-editor/*.test.mjs
python3 mods/usagi-editor/remote_bridge_test.py
python3 mods/usagi-editor/preview_test.py
herdr-app check "$PWD/mods/usagi-editor"
```

`main.test.mjs` drives the same view callbacks with a test host, a real local filesystem, and `find`. The native Herdr smoke test should separately confirm click-to-open, save/readback, and a stale-save attempt while a draft remains visible.
