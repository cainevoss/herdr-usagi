# Hermes Adventure Log

## Install the observer (Linux and macOS)

Installing or updating Usagi bundles the observer's files but does not register it with Hermes. Install it once on each machine where you want this feature. Herdr and Hermes must use the same profile: Herdr's settings helper uses `HERMES_HOME` from the Herdr app's environment, or `~/.hermes` if unset. A profile selected only in a terminal does not change which profile the Herdr app checks.

Run this from a local shell after installing Usagi. If Herdr uses custom `HERDR_APP_HOME` or `HERMES_HOME` values, set the same values in this shell first. The command stops rather than overwriting an existing observer directory.

```sh
(
  set -eu
  herdr_home=${HERDR_APP_HOME:-"$HOME/.config/herdr-app"}
  export HERMES_HOME=${HERMES_HOME:-"$HOME/.hermes"}
  src="$herdr_home/mods/usagi-chronicle/usagi_hermes_log"
  dst="$HERMES_HOME/plugins/usagi-hermes-log"
  for file in __init__.py follow.py wire.py plugin.yaml README.md; do
    test -f "$src/$file" || { printf 'Missing bundled file: %s\n' "$src/$file" >&2; exit 1; }
  done
  mkdir -p "$HERMES_HOME/plugins"
  mkdir "$dst"
  for file in __init__.py follow.py wire.py plugin.yaml README.md; do
    install -m 0644 "$src/$file" "$dst/$file"
  done
  hermes plugins enable usagi-hermes-log --no-allow-tool-override
  hermes plugins doctor --ci usagi-hermes-log
  python3 "$herdr_home/mods/usagi-chronicle/hermes_follow.py" list
)
```

Expect `"available": true` and `"enabled": false` on first setup: the observer is installed, but capture is still off. Reopen the Hooks settings if it was already open. Start a fresh Hermes process to load the observer; if the plugin command reports that the gateway already hot-reloaded, no gateway restart is needed.

## Enable capture

Turn on **Enable Hermes Quest Log** in **Usagi Settings → Hooks**. Every completed turn from a newly created local Hermes conversation in that profile appears in the regular Adventure Log with a short prompt and final-reply preview. This works whether Hermes is launched from a Herdr tab or directly from a shell. New conversations are captured automatically; no per-conversation setup is needed.

The setting is off by default. It captures only conversations created while enabled; turning it off stops new capture, and turning it back on does not adopt conversations already in progress. Existing sessions, branches, and sessions from remote or messaging surfaces are not included. The Adventure Log shows one session-owned quest per successful turn and omits duplicate status-only terminal start/completion rows from each logging period. Terminal help and errors remain visible. Turning the setting off does not delete saved journal entries.

Previews are stored locally and may contain private text even with recognized credentials redacted. The observer queues up to 2,048 completed turns while Chronicle is unavailable, then imports them into the local journal.

If Usagi reports an outdated observer, move the old `usagi-hermes-log` folder to a backup outside Hermes's `plugins/` directory, then rerun the install steps. This does not reset capture consent or journal history. Start a new Hermes process afterward, and reload the gateway if Hermes did not hot-reload it.

Conversation-owned quests do not currently show a character name. The observer identifies the Hermes session but has no reliable mapping to a Herdr terminal or tab, so it cannot safely use that terminal's assigned character.
