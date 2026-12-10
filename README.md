<div align="center">
  <h1>Herdr Usagi</h1>
  <p>A 16-bit <em>Chiikawa</em> &amp; Usagi pixel-art layout for <a href="https://herdr.dev">Herdr</a> (macOS, Linux &amp; Windows)</p>
  <p><strong>English</strong> | <a href="README.zh-CN.md">简体中文</a> · <a href="CHANGELOG.md">Changelog</a></p>
</div>

![Herdr Usagi layout](docs/usagi-pixel.png)

## Highlights

- **18 Native-HD Characters & 13 Scenes** — Canonical *Chiikawa* & Usagi cast (`H=64`) with selectable protagonist, 18 signature specials, and 13 hourly rotating `2560×1440` scenes with 0%–100% live background blur.
- **Live Battle Stage** — 76px 3-wave battle strip above your terminals driven by real agent activity (15 tool animations, Boss **Anoko**, 8 camp pastimes, and 4 victory scenes).
- **Smart Sidebar & Alerts** — Compact `SPACES` (20 pixel landmark icons), adaptive `SQUAD` cards, unsent-draft detection (`Draft`), done/question highlights (`★ Done` / `?`), and interactive `HELP!` replies (`Ctrl+Shift+H`, Markdown + image paste).
- **Usage Chronicle & Multi-Provider Quota** — Floating right-edge analytics drawer (KPIs, trend charts, 53-week heatmap) + sidebar quota cards and 10-source session history across Claude Code, Codex, Antigravity, Hermes, OpenCode, Pi, Gemini, Kimi, and Copilot.
- **Bilingual UI & Hot Updater** — Live `English / 简体中文` switching, optional system-font mode (`normalFont`), and one-click in-place updates inside **Usagi Settings** (`Ctrl+Shift+U`).
- **Cross-Platform & Isolated** — Native macOS, Linux, and Windows support; all `usagi-*` mods coexist cleanly alongside `frieren-pixel` or built-in layouts.

## Showcase

### Battle Stage & Specials

Up to 4 panes per tab fight side by side through 3 waves and unleash signature specials when their SP gauge fills:

![Live battle stage strip](docs/stage.gif)
![All 18 signature special moves](docs/specials.gif)

### Usage Chronicle

Click the top-right bar-chart icon in the tab bar to open the floating multi-agent analytics drawer:

![USAGE CHRONICLE drawer](docs/usage-chronicle.png)

The Hermes filter shows recorded calls with token counts from the local Hermes profile (`HERMES_HOME`, or `~/.hermes`). It reads recent `logs/agent.log` files and uses `sqlite3` to identify local sessions. It does not read conversations or include gateway sessions. Coverage depends on log retention and verbosity; cost is unavailable for these calls.

### 13 Hourly Pixel Scenes

Every hour (or click `<Protagonist> · Day N` top-left), the wallpaper, palette, stage strip, and monster shift together:

![13 pixel scenes and dynamic palettes](docs/scenes.gif)

<details>
<summary>More animations &amp; full cast / scenes list</summary>

**Character motions**

![10 animated motions](docs/motions.gif)

**Full 18-member roster** *(rename any tab to an English/Chinese/Japanese alias like `Chiikawa` / `吉伊`, `Usagi` / `乌萨奇`, `Hachiware` / `小八` to pin that character)*

![18 squad members](docs/roster.gif)

**4 squads in action & 15 agent tool animations**

![Four squads fighting](docs/battles.gif)
![15 kinds of agent work](docs/kinds.gif)

**Camp pastimes, victories & question state** *(all 18 specials stills: [docs/specials.png](docs/specials.png))*

![Pastimes and victories](docs/pastimes.png)

**Cast (18):** Chiikawa (`PINK SASUMATA!`), Usagi (`YAHA FIREWORKS!`), Hachiware (`NANTOKA NARE!`), Momonga (`LOOK AT ME!`), Rakko (`HUNTER SLASH!`), Kurimanju (`SODA SPLASH!`), Shisa (`LION THUNDER!`), Furuhonya (`CRAB RIBBON!`), Pajama Green (`PAJAMA GROOVE!`), Chiikabu (`BEETLE BONK!`), Ode (`ODE SMASH!`), Pochette Yoroi (`POCHETTE FLASH!`), Labor Yoroi (`PAYDAY STAMP!`), Ramen Yoroi (`GARLIC MAX!`), Great Yoroi (`ROYAL ORDER!`), Pajama Pink (`STAR CHORUS!`), Lop Usagi (`FLOPPY METEOR!`), Magical Usagi (`MAGICAL YAHA!`).

**Scenes (13):** Starry Weeding Meadow, Golden Maple Autumn Camp, Giant Pudding Twilight, Pajama Party Night Stage, Magical Starlight Forest, Yaha Fireworks Festival, Kurimanju Starlight Onsen, Sakura Moonlit Parade, Hachiware's Starry Cave, Yoroi Labor & Quest Plaza, Furuhonya's Moonlit Bookshop, Starlit Garden Banquet, Siren Island Moonlit Cove *(Wave 3 Boss: Anoko)*.

</details>

## Install

### Requirements

- [Herdr](https://herdr.dev) desktop app (`hc` on `PATH`), `git`, **Node.js 18+**, and **Python 3.10+** with Pillow:
  ```bash
  python3 -m pip install pillow zstandard
  ```
- Optional: `sqlite3` (Hermes / OpenCode history & SQLite usage), `ffmpeg` (video thumbnails). For Windows WSL mode, install these inside the active distro.

### Option 1 — Ask your agent (Recommended)

In a Herdr terminal, ask Claude Code, Codex, or Antigravity:

```text
Read ~/.config/herdr-app/AGENTS.md, then add this layout: https://github.com/cainevoss/herdr-usagi/tree/main
```

### Option 2 — Manual install

<details>
<summary>macOS / Linux &amp; Windows PowerShell commands</summary>

**macOS / Linux:**

```bash
git clone https://github.com/cainevoss/herdr-usagi /tmp/herdr-usagi
SRC=/tmp/herdr-usagi
H="$HOME/.config/herdr-app"
mkdir -p "$H/layouts" "$H/themes" "$H/backgrounds" "$H/mods"

# Copy mod.json first so Herdr never auto-docks mods into your current layout
for m in "$SRC"/mods/*/; do
  name=$(basename "$m")
  mkdir -p "$H/mods/$name"
  cp "$m/mod.json" "$H/mods/$name/mod.json"
  cp -R "$m"/* "$H/mods/$name/"
done

cp "$SRC"/layouts/* "$H/layouts/"
cp "$SRC"/themes/* "$H/themes/"
cp "$SRC"/backgrounds/* "$H/backgrounds/"
```

**Windows (PowerShell):**

```powershell
git clone https://github.com/cainevoss/herdr-usagi "$env:TEMP\herdr-usagi"
$src = "$env:TEMP\herdr-usagi"; $h = "$HOME\.config\herdr-app"
foreach ($d in 'layouts','themes','backgrounds','mods') { New-Item -ItemType Directory -Force "$h\$d" | Out-Null }
foreach ($m in Get-ChildItem "$src\mods" -Directory) {
  New-Item -ItemType Directory -Force "$h\mods\$($m.Name)" | Out-Null
  Copy-Item "$($m.FullName)\mod.json" "$h\mods\$($m.Name)" -Force
  Copy-Item "$($m.FullName)\*" "$h\mods\$($m.Name)" -Exclude mod.json -Recurse -Force
}
Copy-Item "$src\layouts\*" "$h\layouts" -Force
Copy-Item "$src\themes\*" "$h\themes" -Force
Copy-Item "$src\backgrounds\*" "$h\backgrounds" -Force
```

Then merge [`keys.json`](keys.json) into `~/.config/herdr-app/keys.json` (without overwriting existing bindings), verify, and switch:

```bash
for m in "$HOME/.config/herdr-app"/mods/usagi-*/; do herdr-app check "$m"; done
herdr-app do layout.switch --name usagi-pixel
```

</details>

> **Updating (`v1.2.0+`)**: open **Usagi Settings (`Ctrl+Shift+U`) → Updates & Shortcuts** to hot-update in one click without closing any terminals.

## Shortcuts

| Shortcut / Action | Description |
|---|---|
| `Cmd/Ctrl+Shift+L` | Switch layouts (`usagi-pixel`, `main`, etc.) |
| `Ctrl+Shift+U` | Open **Usagi Settings** (language, protagonist, scenes, blur, updates) |
| `Ctrl+Shift+H` | Open interactive **HELP!** Quest Board |
| `Ctrl+Shift+J` | Open **Usagi Log** (Chronicle & Hermes activity) |
| `Ctrl+Shift+S` / `Ctrl+Shift+R` | Session search / Results panel |
| `Cmd+W` / `Cmd+Shift+W` | Close hovered (or focused) pane, dismissing overlays first |
| Click `<Protagonist> · Day N` | Cycle through all 13 scenes |
| Click top-right **Usage Chart** | Toggle **USAGE CHRONICLE** analytics drawer |

### Hermes Adventure Log

Usagi installs the Adventure Log UI, but does not install the optional Hermes observer into Hermes. If **Enable Hermes Quest Log** is greyed out, follow the [observer setup and verification steps](mods/usagi-chronicle/usagi_hermes_log/README.md) on that machine, then turn it on under **Usagi Settings → Hooks**. Completed turns from new local Hermes sessions appear in the **Adventure Log** with short prompt and reply previews. Previews are stored locally and may contain private text. Existing sessions are not included. Conversation-owned entries currently have no character name because they cannot be reliably linked to a Herdr terminal's character assignment.

## Credits & License

- **Upstream**: Adapted from [**CHO-kr/frieren**](https://github.com/CHO-kr/frieren) (Apache-2.0) and [**CHO-kr/frieren#1**](https://github.com/CHO-kr/frieren/pull/1) (`@HSUNEH`), originally derived from [herdr-traveler](https://github.com/franky5440-afk/herdr-traveler) and Herdr's built-in mods. See [`NOTICE`](NOTICE) and [`LICENSES/`](LICENSES/).
- **Font**: [Galmuri](https://github.com/quiple/galmuri) by Lee Minseo (`quiple`), SIL Open Font License 1.1 (`LICENSES/OFL-1.1-Galmuri.txt`).
- **Fan-Art Notice**: *Chiikawa* (ちいかわ), Usagi, and all depicted characters are © Nagano. Visual assets in this repository are non-commercial fan art for personal desktop customization and are **not** covered by Apache-2.0.
