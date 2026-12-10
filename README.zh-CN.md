<div align="center">
  <h1>Herdr Usagi</h1>
  <p>专为 <a href="https://herdr.dev">Herdr</a> 打造的 16-bit 吉伊卡哇 &amp; 乌萨奇像素风主题布局（macOS / Linux / Windows）</p>
  <p><a href="README.md">English</a> | <strong>简体中文</strong> · <a href="CHANGELOG.zh-CN.md">更新日志</a></p>
</div>

![Herdr 中的 Usagi Pixel 布局主图](docs/usagi-pixel.png)

## 核心亮点

- **18 位高清角色 & 13 套场景** — 原生高清（`H=64`）吉伊卡哇 & 乌萨奇小队，可任选主角、18 种专属必杀技，13 套 `2560×1440` 每小时轮换场景与 0%–100% 实时背景模糊。
- **实时讨伐舞台** — 终端上方 76px 3 波战斗舞台，随 Agent 实时动作触发 15 种招式、大 Boss **那孩子 Anoko**、8 种营地休闲与 4 种胜利彩蛋。
- **智能侧边栏与提醒** — 紧凑 `SPACES`（20 款像素地标图标）、自适应 `SQUAD` 卡片、未发送草稿检测（`Draft`）、完成/提问提醒（`★ Done` / `?`），以及交互式 `HELP!` 回复弹窗（`Ctrl+Shift+H`，支持 Markdown 与贴图）。
- **用量分析与多厂商额度** — 顶栏右侧悬浮 **USAGE CHRONICLE** 抽屉（KPI、趋势图、53 周热力图）+ 侧栏多厂商额度卡片与 10 大历史会话源（Claude Code、Codex、Antigravity、Hermes、OpenCode、Pi、Gemini、Kimi、Copilot）。
- **双语切换与一键热更新** — 支持 `English / 简体中文` 实时切换、常规字体开关（`normalFont`），以及在「乌萨奇设置（`Ctrl+Shift+U`）」中一键无感热更新。
- **全平台独立共存** — 原生支持 macOS、Linux 与 Windows；全部 `usagi-*` mod 独立命名，可与 `frieren-pixel` 或默认布局自由并存。

## 效果预览

### 讨伐舞台与专属必杀技

当前标签页最多 4 个窗格并肩出战，SP 槽蓄满即可释放角色专属大招：

![实时讨伐舞台](docs/stage.gif)
![全部 18 种专属必杀技](docs/specials.gif)

### USAGE CHRONICLE 多 Agent 用量分析

点击顶栏右上角柱状图按钮即可滑出右侧悬浮统计抽屉，不挤压终端布局：

![USAGE CHRONICLE 用量分析抽屉](docs/usage-chronicle.png)

Hermes 筛选项显示本机 Hermes 配置目录（`HERMES_HOME`，默认 `~/.hermes`）中有 Token 记录的调用。它读取近期的 `logs/agent.log` 日志，并通过 `sqlite3` 识别本机的会话；不读取对话内容，也不计入网关会话。统计范围取决于日志保留和级别设置，调用费用未知。

### 13 套每小时轮换场景

每小时自动轮换（或点击左上角 `<主角名> · Day N` 手动切换），壁纸、配色、舞台条与场景怪物同步联动：

![13 套像素场景与动态配色](docs/scenes.gif)

<details>
<summary>查看更多动画、完整角色与场景列表</summary>

**角色动态动作**

![10 种动画动作](docs/motions.gif)

**全部 18 位成员** *（将标签页重命名为中/日/英别名如 `吉伊` / `Chiikawa`、`乌萨奇` / `Usagi`、`小八` / `Hachiware` 即可指定角色）*

![18 位小队成员](docs/roster.gif)

**多场景作战与 15 种工具招式**

![四支小队在不同场景作战](docs/battles.gif)
![15 种 Agent 工具动作](docs/kinds.gif)

**营地休闲、胜利彩蛋与提问状态** *（18 种必杀技静态总览：[docs/specials.png](docs/specials.png)）*

![营地休闲与胜利彩蛋](docs/pastimes.png)

**18 位角色与必杀技：** 吉伊卡哇（`PINK SASUMATA!`）、乌萨奇（`YAHA FIREWORKS!`）、小八（`NANTOKA NARE!`）、飞鼠（`LOOK AT ME!`）、海獭师傅（`HUNTER SLASH!`）、栗子馒头（`SODA SPLASH!`）、狮萨（`LION THUNDER!`）、古本屋（`CRAB RIBBON!`）、睡衣派对·绿（`PAJAMA GROOVE!`）、小独角仙（`BEETLE BONK!`）、奥德（`ODE SMASH!`）、便携包之铠（`POCHETTE FLASH!`）、劳动之铠（`PAYDAY STAMP!`）、拉面之铠（`GARLIC MAX!`）、伟大之铠（`ROYAL ORDER!`）、睡衣派对·粉（`STAR CHORUS!`）、垂耳乌萨奇（`FLOPPY METEOR!`）、魔法乌萨奇（`MAGICAL YAHA!`）。

**13 套场景：** 星夜除草草原、金秋枫叶全员露营祭、巨型布丁黄昏、睡衣派对夜舞台、魔法星光森林、呀哈夏日烟火祭、栗子馒头星空温泉、樱花月夜灯会大巡游、小八的星空洞穴之家、铠甲先生讨伐劳动所、古本屋暖灯旧书摊、全员星光花园茶会、人鱼岛星海港湾*（第 3 波大 Boss：那孩子 Anoko）*。

</details>

## 安装

### 环境要求

- [Herdr](https://herdr.dev) 桌面端（`hc` 在 PATH 中）、`git`、**Node.js 18+**、**Python 3.10+** 及 Pillow：
  ```bash
  python3 -m pip install pillow zstandard
  ```
- 可选：`sqlite3`（Hermes / OpenCode 历史会话与 SQLite 用量读取）、`ffmpeg`（视频封面缩略图）。Windows WSL 模式需在当前发行版内安装上述依赖。

### 方式一 — 让 Agent 一键安装（推荐）

在 Herdr 终端中直接对 Claude Code、Codex 或 Antigravity 说：

```text
Read ~/.config/herdr-app/AGENTS.md, then add this layout: https://github.com/cainevoss/herdr-usagi/tree/main
```

### 方式二 — 手动安装

<details>
<summary>展开 macOS / Linux 与 Windows PowerShell 手动安装命令</summary>

**macOS / Linux：**

```bash
git clone https://github.com/cainevoss/herdr-usagi /tmp/herdr-usagi
SRC=/tmp/herdr-usagi
H="$HOME/.config/herdr-app"
mkdir -p "$H/layouts" "$H/themes" "$H/backgrounds" "$H/mods"

# 每个 mod 务必先拷贝 mod.json，避免 Herdr 自动将其停靠进当前布局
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

**Windows（PowerShell）：**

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

然后将 [`keys.json`](keys.json) 合并进 `~/.config/herdr-app/keys.json`（不要覆盖已有快捷键），校验并切换布局：

```bash
for m in "$HOME/.config/herdr-app"/mods/usagi-*/; do herdr-app check "$m"; done
herdr-app do layout.switch --name usagi-pixel
```

</details>

> **版本更新（`v1.2.0+`）**：打开 **乌萨奇设置（`Ctrl+Shift+U`）→ 版本更新与快捷键**，一键在线热更新，无需关闭任何终端。

## 常用快捷键

| 快捷键 / 操作 | 说明 |
|---|---|
| `Cmd/Ctrl+Shift+L` | 切换布局（`usagi-pixel`、`main` 等） |
| `Ctrl+Shift+U` | 打开 **乌萨奇设置**（中英切换、主角、场景、模糊、热更新） |
| `Ctrl+Shift+H` | 打开交互式 **`HELP!` 讨伐任务板** |
| `Ctrl+Shift+J` | 打开 **乌萨奇冒险日志**（Chronicle 与 Hermes 记录） |
| `Ctrl+Shift+S` / `Ctrl+Shift+R` | 搜索历史会话 / 切换结果预览面板 |
| `Cmd+W` / `Cmd+Shift+W` | 关闭鼠标指向（或当前焦点）窗格，优先关闭前置弹窗 |
| 点击左上角 `<主角名> · Day N` | 立即切换下一套像素场景 |
| 点击顶栏右上角 **柱状图图标** | 打开 / 收起 **USAGE CHRONICLE** 用量分析抽屉 |

### Hermes 冒险日志

安装或更新乌萨奇只会安装冒险日志界面，不会向 Hermes 安装可选的观察插件。如果 **启用 Hermes 任务日志** 开关呈灰色，请先在当前设备上按 [观察插件安装与验证步骤](mods/usagi-chronicle/usagi_hermes_log/README.md) 操作，再到 **乌萨奇设置 → Hook 视觉特效** 打开开关。新建的本地 Hermes 会话中，每次完成一轮对话后，**冒险日志** 会显示简短提问和回复预览。预览保存在本地，但可能包含私密文本。已有会话不纳入记录。会话级日志目前不会显示角色名，因为 Hermes 会话无法可靠关联到 Herdr 终端分配的角色。

## 致谢与声明

- **上游基础**：基于 [**CHO-kr/frieren**](https://github.com/CHO-kr/frieren)（Apache-2.0）与 [**CHO-kr/frieren#1**](https://github.com/CHO-kr/frieren/pull/1)（`@HSUNEH`），其上游源自 [herdr-traveler](https://github.com/franky5440-afk/herdr-traveler) 及 Herdr 内置 mods。完整声明见 [`NOTICE`](NOTICE) 与 [`LICENSES/`](LICENSES/)。
- **像素字体**：[Galmuri](https://github.com/quiple/galmuri)（作者 Lee Minseo / `quiple`），采用 SIL Open Font License 1.1（`LICENSES/OFL-1.1-Galmuri.txt`）。
- **同人素材声明**：*Chiikawa*（ちいかわ）、乌萨奇及登场角色版权归 © Nagano 所有。本仓库角色与背景插画为仅供个人桌面美化的非商业同人创作，**不在 Apache-2.0 协议范围内**。
