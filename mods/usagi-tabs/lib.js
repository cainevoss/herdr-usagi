// Usagi & Chiikawa pixel party: pure functions only (no herdr / gpui-kit calls).
// Roster, org groups, font version, and scene IDs come from tools/chiikawa-manifest.json via ./manifest-data.js.
// tools/sync_theme.py keeps this file identical across usagi-party, usagi-tabs, usagi-pane, and usagi-chronicle,
// and generates usagi-help/party.js, usagi-chrome/scenes.js, usagi-hooks/{roster-data,prefs-schema}.js, and usagi-settings/prefs-schema.js.
// Character picks use shared("usagi.party") and mods/usagi-party/jobs.json so they never collide with frieren-pixel.

import { FONT_VERSION, DEFAULT_PROTAGONIST, GROUPS, ROSTER, LEGACY_CHARACTERS, SCENE_IDS, LEGACY_SCENES } from "./manifest-data.js";
export { FONT_VERSION, DEFAULT_PROTAGONIST, GROUPS, ROSTER, LEGACY_CHARACTERS, SCENE_IDS, LEGACY_SCENES };

export function editorTargetForTab(panes, tabId) {
  const inTab = panes.filter((pane) => pane.tab === tabId);
  return inTab.find((pane) => pane.focused) ?? inTab.find((pane) => pane.terminal) ?? inTab[0] ?? null;
}

const BY_ID = new Map(ROSTER.map((c) => [c.id, c]));
const GROUP_BY_ID = new Map(GROUPS.map((g) => [g.id, g]));
export const character = (id) => BY_ID.get(LEGACY_CHARACTERS[id] ?? id) ?? null;
export const charName = (c, lang = "en") => (lang === "zh-CN" && c?.zh ? c.zh : (c?.name ?? ""));
export const charRole = (c, lang = "en") => (lang === "zh-CN" && c?.zhRole ? c.zhRole : (c?.role ?? ""));
export const protagonistOf = (id) => character(id) ?? character(DEFAULT_PROTAGONIST) ?? ROSTER[0];
export function orderedRoster(leadId = DEFAULT_PROTAGONIST) {
  const lead = protagonistOf(leadId);
  return [lead, ...ROSTER.filter((r) => r.id !== lead.id)];
}
export const groupOf = (c) => GROUP_BY_ID.get(c?.group) ?? null;
export const facePath = (c) => (c ? `mods/usagi-party/faces/${c.id}.png` : null);
// Each character's native-HD (H=64) animations live in mods/usagi-party/fonts/UsagiDot<v>-<id>.ttf (+ .layers.json for macOS).
export const familyOf = (c) => `UsagiDot${FONT_VERSION} ${c.id}`;

// Sprite animations: one glyph per frame. Stage glyphs are 80x32 art-grid units (160x64 native HD),
// solo glyphs 36x32 art-grid units (72x64 native HD). Shown at text_size 64 with line_height 1.
const ANIMS = {
  rest: [0xe000, 4, 450],
  stand: [0xe004, 2, 650],
  think: [0xe006, 4, 170],
  cast: [0xe00a, 12, 90],
  read: [0xe016, 6, 220],
  write: [0xe01c, 8, 150],
  fly: [0xe024, 6, 140],
  summon: [0xe02a, 8, 130],
  alert: [0xe032, 2, 380],
  victory: [0xe034, 8, 170],
  eat: [0xe03c, 4, 320],
  eat_l: [0xe040, 4, 320],
  rest_l: [0xe044, 4, 450],
  stand_l: [0xe048, 2, 650],
  alert_l: [0xe04a, 2, 380],
};
const LOOKS = { test: "cast", build: "write", git: "cast", install: "read", delete: "cast", search: "read", plan: "read", wait: "stand", media: "summon" };
const BATTLE_ANIMS = {
  hurt: [0xec01, 2, 140],
  guard: [0xec03, 2, 220],
};
export const ART = { height: 32, stage: 80, solo: 36, scale: 2 };

export function frames(anim, solo) {
  if (BATTLE_ANIMS[anim]) {
    const [base, n, ms] = BATTLE_ANIMS[anim];
    return { list: Array.from({ length: n }, (_, i) => String.fromCodePoint(base + i)), ms };
  }
  const [base, n, ms] = ANIMS[anim] ?? ANIMS[LOOKS[anim]] ?? ANIMS.stand;
  const first = base + (solo ? 0x400 : 0);
  return { list: Array.from({ length: n }, (_, i) => String.fromCodePoint(first + i)), ms };
}

// macOS CoreText does not paint COLRv0 tables in GPUI; colrfont.mac_layers() builds monochrome layer fonts
// alongside each COLRv0 TTF so macOS composites every color layer identically to Windows COLRv0.
export const layerFile = (family) => `UsagiDot${FONT_VERSION}-${family.split(" ").pop().toLowerCase()}.ttf.layers.json`;

export function layered(map, list) {
  // Deduplicate by unique input frame string so long battle timelines (400-500 frames)
  // share a single JSString per unique frame instead of allocating ~600k+ duplicate strings.
  const uniq = [...new Set(list)];
  const parsed = new Map();
  const used = new Set();
  for (const s of uniq) {
    const arr = [...s].map((ch) => map.g[ch.codePointAt(0)] ?? ch);
    parsed.set(s, arr);
    for (const e of arr) if (typeof e !== "string") for (let i = 1; i < e.length; i++) used.add(e[i]);
  }
  return [...used].sort((a, b) => a - b).map((c) => {
    const outBy = new Map();
    let first = null, same = true;
    for (const [s, arr] of parsed) {
      let out;
      if (arr.length === 1) {
        const e = arr[0];
        if (typeof e === "string") out = e;
        else {
          const i = e.indexOf(c, 1);
          out = String.fromCodePoint(e[0] + (i > 0 ? i - 1 : e.length - 1));
        }
      } else {
        out = arr.map((e) => {
          if (typeof e === "string") return e;
          const i = e.indexOf(c, 1);
          return String.fromCodePoint(e[0] + (i > 0 ? i - 1 : e.length - 1));
        }).join("");
      }
      outBy.set(s, out);
      if (first === null) first = out;
      else if (out !== first) same = false;
    }
    return { color: map.palette[c], list: same ? [first ?? ""] : list.map((s) => outBy.get(s)) };
  });
}

export const alpha = (c, a) => `${String(c ?? "#000000").slice(0, 7)}${a}`;
export function mix(a, b, k) {
  const ch = (c, i) => parseInt(String(c).slice(1 + i * 2, 3 + i * 2), 16) || 0;
  return `#${[0, 1, 2].map((i) => Math.round(ch(a, i) * (1 - k) + ch(b, i) * k).toString(16).padStart(2, "0")).join("")}`;
}

export function backdrop(scene, solo) {
  const id = LEGACY_SCENES[scene] ?? scene;
  return SCENE_IDS.includes(id)
    ? `mods/usagi-party/backdrops/${id}-${solo ? "solo" : "stage"}.png`
    : `mods/usagi-party/backdrop-${solo ? "solo" : "stage"}.png`;
}

export function animFor(status, activity) {
  if (status === "blocked") return "alert";
  if (status === "done") return "victory";
  if (status === "working") return activity?.kind ?? "think";
  if (status === "idle") return "rest";
  return "stand";
}

const ATTACK = {
  bolt: 'shouts "YAHA!!" & launches fireworks',
  slash: 'yells "URA!!" & swings into battle',
  holy: 'chants "PURUYA!!" & casts starlight',
};
const ATTACK_ZH = {
  bolt: '大喊“呀哈!!”发射烟花',
  slash: '高呼“呜啦!!”冲锋讨伐',
  holy: '咏唱“噗噜呀!!”施放星光',
};

export function battleLine(ch, status, activity, lang = "en") {
  const anim = animFor(status, activity);
  const zh = lang === "zh-CN";
  const who = charName(ch, lang);
  const cry = ch.cry ?? "Yaha!";
  const lines = zh
    ? {
      alert: `${who}：“${cry}” 需要你来回复!`,
      victory: `讨伐完成！巨型布丁时间！`,
      rest: `${who} 正在打盹休息… Zzz`,
      stand: `${who} · “${cry}” 待命中`,
      think: `${who} 蹦蹦跳跳思考中…`,
      cast: `${who} ${ATTACK_ZH[ch.style] ?? ATTACK_ZH.bolt}！`,
      read: `${who} 正在研读除草检验教材`,
      write: `${who} 正在书写发光符文`,
      fly: `${who} 飞越星夜天空搜寻情报`,
      summon: `${who} 召唤伙伴支援！“${cry}”`,
      test: `${who} 发动呀哈连击测试！`,
      build: `${who} 正在铠甲铁砧旁锻造`,
      git: `${who} 举起睡衣派对集结旗`,
      install: `${who} 正在补给巨型郎拉面`,
      delete: `${who} 降下烟花风暴清理战场！`,
      search: `${who} 正在嗅探线索与零食`,
      plan: `${who} 正在绘制讨伐作战图`,
      wait: `${who} 守在零食旁静静守望`,
      media: `${who} 幻化出双子镜像分身`,
    }
    : {
      alert: `${who}: "${cry}" Needs your answer!`,
      victory: `Tōbatsu complete! Giant Pudding time!`,
      rest: `${who} is snoozing… Zzz`,
      stand: `${who} · "${cry}" standing by`,
      think: `${who} hops along, plotting…`,
      cast: `${who} ${ATTACK[ch.style] ?? ATTACK.bolt}!`,
      read: `${who} studies for Weeding Exam`,
      write: `${who} scribbles glowing runes`,
      fly: `${who} zooms across the starry sky`,
      summon: `${who} calls backup pals! "${cry}"`,
      test: `${who} unleashes a Yaha combo!`,
      build: `${who} crafts at the Yoroi anvil`,
      git: `${who} raises the Pajama Party flag`,
      install: `${who} grabs Giant Ramen refills`,
      delete: `${who} drops a firework storm!`,
      search: `${who} sniffs out snacks & clues`,
      plan: `${who} sketches the Tōbatsu map`,
      wait: `${who} guards the snacks on watch`,
      media: `${who} conjures twin mirror clones`,
    };
  return { anim, text: lines[anim] ?? lines.stand, detail: anim === "think" || anim === "rest" || anim === "stand" ? null : activity?.detail ?? null };
}

export const ACTING = {
  think: "Plotting", cast: "Yaha!", read: "Studying", write: "Scribbling", fly: "Zooming", summon: "Calling",
  test: "Combo!", build: "Crafting", git: "Rallying", install: "Refilling", delete: "Boom!", search: "Sniffing",
  plan: "Mapping", wait: "Watching", media: "Cloning",
};
export const ACTING_ZH = {
  think: "思考中", cast: "呀哈!", read: "研读中", write: "书写中", fly: "巡航中", summon: "召唤中",
  test: "连击中!", build: "锻造中", git: "集结中", install: "补给中", delete: "清场中!", search: "搜寻中",
  plan: "规划中", wait: "守望中", media: "分身中",
};
export const actingLabel = (anim, lang = "en") => (lang === "zh-CN" ? (ACTING_ZH[anim] ?? "行动中") : (ACTING[anim] ?? "Acting"));

// ----- reading what an agent is doing from its screen (`hc read <terminal>`) -----
const SKIP = /esc to interrupt|⏵⏵|shift\+tab|^\s*[│╭╰─┌└]|^\s*[❯›>](?:\s|$)|^\s*$/;
const SPINNER = /^\s*[^\w\s●⏺•⎿]\s+\S+…/;
const TOP = /^(\s{0,2})([●⏺•]\s+)?(\S.*)$/;
const RULES = [
  ["summon", /^(?:Agent|Task|Explore|Spawn(?:ed|ing)?|Launch(?:ed|ing)? \S+ agents?)\b|sub-?agent/i],
  ["plan", /^(?:Plan|Update(?:d)? Todos|TodoWrite|Todos?|Updat(?:e|ed|ing) (?:the )?plan|Planning)\b/i],
  ["fly", /^(?:Web ?Search(?:ed|ing)?|Web ?Fetch|Fetch(?:ed|ing)?|Search(?:ed|ing)? the web|Brows(?:e|ed|ing)|web\.run)\b/i],
  ["write", /^(?:Update[d]?|Updating|Edit(?:ed|ing)?|MultiEdit|Write|Wrote|Writing|Creat(?:e|ed|ing)|NotebookEdit|Added|Deleted|Patch(?:ed|ing)?|Made \d+ \S*\s*edits?)\b|apply_patch/i],
  ["search", /^(?:Search(?:ed|ing)?|Grep|Glob|List(?:ed|ing)?|Explor(?:e|ed|ing)|Found|Scann(?:ed|ing))\b/i],
  ["read", /^(?:Read(?:ing)?|Skill|Look(?:ed|ing) at|View(?:ed|ing)?)\b/i],
  ["wait", /^(?:Monitor|Wait(?:ed|ing)?|Sleep(?:ing)?|BashOutput|Polling)\b/i],
  ["cast", /^(?:Bash|PowerShell|Shell|Run(?:ning)?|Ran|Exec(?:ut(?:ed|ing))?)\b/i],
];
const COMMANDS = [
  ["test", /\b(?:test|tests|pytest|jest|vitest|mocha|spec|lint|eslint|ruff|mypy|tsc --noEmit|check)\b/i],
  ["git", /^(?:git|gh)\b/i],
  ["install", /\b(?:install|i|add|upgrade|update)\b.*|^(?:pip|pipx|uv|npm|pnpm|yarn|brew|winget|choco|scoop|cargo add)\b.*\b(?:install|add|i|upgrade)\b/i],
  ["delete", /^(?:rm|del|rmdir|rd|Remove-Item|unlink|shred)\b|\b(?:clean|prune|purge|uninstall)\b/i],
  ["media", /\b(?:gen_image|image|img|tts|speech|voice|video|grok|dall-?e|imagine|katana|fish)\w*/i],
  ["build", /\b(?:build|compile|make|cmake|bundle|webpack|vite|rollup|esbuild|tsc|cargo|gradle|msbuild|dotnet|render|ffmpeg|encode|export|pack)\w*/i],
  ["wait", /^(?:sleep|Start-Sleep|timeout|wait|Wait-Job|Get-Content .* -Wait|tail -f)\b/i],
  ["fly", /^(?:curl|wget|Invoke-WebRequest|Invoke-RestMethod|iwr|irm|http|ssh|scp|ping)\b/i],
  ["search", /^(?:grep|rg|find|fd|Select-String|Get-ChildItem|ls|dir|gci|where|which|tree)\b/i],
  ["read", /^(?:cat|type|Get-Content|gc|head|tail|less|more|bat)\b/i],
];
const commandKind = (cmd) => {
  const c = String(cmd ?? "").trim().replace(/^(?:\$\s*|cd [^;&]+(?:&&|;)\s*)/, "");
  if (/^git\b/i.test(c) || /^gh\b/i.test(c)) return "git";
  return COMMANDS.find(([, re]) => re.test(c))?.[0] ?? "cast";
};
const clean = (s) => s.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "").replace(/\(ctrl\+o to expand\)/g, "").replace(/\s+/g, " ").trim();
const kindOf = (text) => RULES.find(([, re]) => re.test(text))?.[0] ?? null;
const refine = (kind, cmd) => (kind === "cast" ? commandKind(cmd) : kind);

export function classify(screen) {
  const lines = String(screen ?? "").split(/\r?\n/).slice(-80);
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    if (SKIP.test(line) || SPINNER.test(line)) continue;
    const m = line.match(TOP);
    if (!m) continue;
    const bullet = Boolean(m[2]);
    const head = clean(m[3]).replace(/\s·\s\d+(?:\.\d+)?m?s$/, "").replace(/\s·\ssummary$/, "");
    if (/^⎿/.test(head)) continue;
    if (/^(?:Working|Thinking)\b.*\(/.test(head)) continue;
    const cmd = lines.slice(i + 1, i + 4).map(clean).map((l) => l.match(/^⎿\s*\$\s*(.+)$/)).find(Boolean);
    if (cmd) return { kind: commandKind(cmd[1]), detail: cut(/^\w[\w ]*\(.*\)$/.test(head) ? cmd[1] : head) };
    const call = head.match(/^(\w[\w ]*?)\s*\((.*)\)$/);
    if (call && kindOf(call[1])) return { kind: refine(kindOf(call[1]), call[2]), detail: cut(call[2]) };
    if (/…$/.test(head)) {
      const part = head.replace(/…$/, "").split(/,\s*/).pop();
      const k = kindOf(part);
      if (k) return { kind: k, detail: cut(head), count: Number(head.match(/(\d+)\s+(?:\S+\s+)?agents?/i)?.[1]) || undefined };
    }
    if (!bullet) {
      if (/^(?:Read|Searched|Ran|Listed|Found|Fetched|Wrote|Edited|Made|Updated|Created)\b.*\d/.test(head)) return { kind: "think", detail: null };
      continue;
    }
    const k = kindOf(head);
    if (!k) return { kind: "think", detail: null };
    const rest = head.replace(RULES.find(([n]) => n === k)[1], "").replace(/^[\s:·-]+/, "");
    return { kind: refine(k, rest), detail: cut(rest || head) };
  }
  return { kind: "think", detail: null };
}

export const isAgentPane = (q) => /claude|codex/i.test(`${q?.app ?? ""} ${q?.program?.key ?? ""}`);
const pick = (s) => [...String(s)].reduce((h, c) => (Math.imul(h, 31) + c.codePointAt(0)) >>> 0, 7);

// --- BEGIN SHARED HELP SETTLE ---
export function screenStatus(screen) {
  const lines = String(screen ?? "").split(/\r?\n/).slice(-30);
  const tail = lines.join("\n");
  if (/Do you want to (?:proceed|make this edit|create|allow|run)|Allow (?:once|always)|❯\s*1\.\s*Yes\b/i.test(tail)) return "blocked";
  if (/esc to interrupt/i.test(tail) || lines.some((l) => SPINNER.test(l))) return "working";
  return "idle";
}

export function detectScreenHook(screen) {
  const lines = String(screen ?? "").split(/\r?\n/).slice(-60).map((l) => l.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, ""));
  const excerpt = () => lines
    .map((l) => l.trimEnd())
    .filter((l) => l.trim())
    .slice(-40)
    .join("\n") || null;
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    const blk = line.match(/(Stop|PreToolUse|PostToolUse|SessionStart|UserPromptSubmit)\s+hook\s+blocked(?:\s+termination)?(?::\s*([^\n]{1,180}))?/i);
    if (blk) {
      const detail = clean(blk[2] ?? "");
      const tag = detail.match(/\[([A-Z0-9_-]{3,32})\]/);
      return { hook: tag ? tag[1].toLowerCase() : `${blk[1].toLowerCase()}-hook`, event: blk[1], status: "blocked", detail: detail || "Hook blocked termination", log: excerpt() };
    }
    const runM = line.match(/Running\s+(Stop|PreToolUse|PostToolUse|SessionStart|UserPromptSubmit)\s+hook(?::\s*([^\n]{1,100}))?/i);
    if (runM) {
      return { hook: clean(runM[2] ?? "") || `${runM[1].toLowerCase()}-hook`, event: runM[1], status: "running", detail: "Running hook…", log: excerpt() };
    }
  }
  return null;
}

const CHOICE_MENU_HINT_RE = /(?:↑\s*\/\s*↓\s*Navigate|←\s*\/\s*→\s*(?:Switch|Step|Question)|Space\s+to\s+(?:toggle|select)|Enter\s+to\s+(?:confirm|submit|select|continue)|Esc\s+to\s+(?:cancel|reject)|Tab\s+to\s+(?:amend|switch|next)|上一步|下一步|空格切换|回车确认)/i;
const IDLE_CHAT_CHROME_RE = /^(?:\?\s*(?:for\s+shortcuts\b|[●•]|$)|[⏵▸●•○◐◓◑◒⏸]+\s*(?:auto(?:-|\s+)accept\b|accept\s+edits\b|auto\s+mode\b|bypass\s+permissions\b|plan\s+mode\b|\d+\s*(?:运行中|running)\b|\[?\d{2}:\d{2}|Agent\()|(?:shift\+tab|ctrl\+[a-z]|alt\+[a-z]\s+to\b)|(?:auto|fast|manual)\s*·\s*(?:Gemini|Claude|GPT|Codex|Opus|Sonnet)|.*(?:\bshift\+tab\s+to\s+cycle\b|(?:上下文|context)\s*:?\s*\d+%|\d+%\s*context\b|\d+(?:\.\d+)?\s*t\/s\s*\|))/i;
const CONFIRM_RULE_RE = /^\s*(?:[─━═╌┄┈╍┅┉\-]{8,}|[╭┌╔╰└╚][─━═╌┄┈╍┅┉─]{4,}[╮┐╗╯┘╝]?)\s*$/;
const FLAT_RULE_RE = /^\s*[─━═╌┄┈╍┅┉\-]{8,}\s*$/;
const BOX_SIDE_RE = /^\s*[│┃║]|\s*[│┃║]\s*$/;
const BLOCK_CURSOR_RE = /[█▌▎▏▉▊▋▍▁\u200b-\u200d\ufeff]/g;
const CONFIRM_OPT_RE = /^(\s*)([❯›▶▸➤→>●]\s*)?(\d{1,2})[.)]\s+(\S.*?)\s*$/;
const CONFIRM_CHECK_RE = /^(?:\[[ xX✓✔✗*]?\]|[☐☑☒◻◼□■])\s*\S/;
const OPTION_TAG_SUFFIX_RE = /\((?:Recommended|esc|y|n|yes|no)\)\s*$/i;
const ACTION_LABEL_CORE = "(?:(?:Yes|No|Allow|Always|Once|Deny|Reject|Cancel|Confirm|Approve|Skip|Retry)(?:\\b|[\\s,.:()[\\]])|(?:是|否)(?:$|[\\s,，.。:：()（）[\\]【】])|(?:允许|拒绝|确认|取消|同意|跳过|重试))";
const UNNUM_CURSOR_OPT_RE = /^(\s*)([❯›▶▸➤→>●])\s+([^\n]{1,56})$/;
const UNNUM_SIBLING_OPT_RE = new RegExp(`^\\s*(?:(?:\\[[ xX✓✔✗*]?\\]|[☐☑☒◻◼□■○◌])\\s*\\S|(?:Continue|Abort|Quit)\\b|${ACTION_LABEL_CORE})`, "i");
const UNNUM_DOMAIN_SIBLING_RE = /^(?:\s{0,8}(?:[○◌◻◼□■]|\[\s?\])\s+\S|\s{2,8}\S)[^\n;；。！]{0,55}$/;
const EXPLICIT_RADIO_SIBLING_RE = /^\s{0,8}(?:[○◌◻◼□■]|\[\s?\])\s+\S/;
const SELECT_HEADER_RE = /^(?:\?\s+\S.*[:：?？]$|(?:[?？]\s*)?(?:(?:Select|Choose|Pick|Which|Where|What|Specify)\b|(?:请选择|选择|请指定)).*[:：?？]$|.*(?:\b(?:model|environment|target|branch|profile|provider|account|mode|option|action|workspace)s?\b|(?:环境|模型|目标|分支|配置|账号|模式|选项|范围)).*[:：?？]$)/i;
const MENU_HEADER_RE = /^(?:\?\s+\S.*[:：?？]$|(?:[?？]\s*)?(?:(?:Select|Choose|Pick|Which|Where|What|Specify|Do|Would|Should|Can|May|Could|Will|Shall|Allow|Approve|Permit|Confirm|Run|Execute|Apply|Install|Delete|Remove|Overwrite|Continue|Proceed|Use|Enable|Disable)\b|(?:请选择|选择|请指定|是否|确认|允许|要执行|是否要|要不要)).*[:：?？]$|.*(?:\b(?:model|environment|target|branch|profile|provider|account|mode|option|action|workspace|database|adapter|command|script|permission)s?\b|(?:环境|模型|目标|分支|配置|账号|模式|选项|范围|数据库|命令|脚本|权限)).*[:：?？]$)/i;
const UNNUM_ACTION_WORD_RE = new RegExp(`^${ACTION_LABEL_CORE}`, "i");
const BARE_PROMPT_ACTION_RE = /^(?:(?:Yes|No|Allow|Always|Once|Deny|Reject|Cancel|Confirm|Approve)(?:$|[\s,.:()[\]])|(?:是|否|允许|拒绝|确认|取消)(?:$|[\s,，.。:：()（）[\]【】]))/i;
const TUI_BTN_WORD = "(?:Allow|Always|Once|Deny|Reject|Yes|No|Confirm|Approve|Cancel|允许|拒绝|确认|取消|是|否|同意|跳过|重试)";
const TUI_BUTTON_BAR_RE = new RegExp(`(?:\\[\\s*${TUI_BTN_WORD}\\s*\\]|\\(\\s*${TUI_BTN_WORD}\\s*\\)).*(?:\\[\\s*${TUI_BTN_WORD}\\s*\\]|\\(\\s*${TUI_BTN_WORD}\\s*\\))`, "i");
const INLINE_CONFIRM_RE = /(?:Do you want to (?:proceed|make this edit|create|allow|run|continue|delete|overwrite)|Would you like to\b|Allow (?:once|always|for this session)|(?:Approve|Allow|Permit|Confirm)\b.*\b(?:tool|command|edit|action|execution)\b|\[(?:y\/n|yes\/no)\]|(?:\s|^)\(y\/n\)(?:\s|:|$)|Press Enter to (?:confirm|continue|approve)|needs your (?:approval|permission))/i;
const ACTIVE_SPINNER_LINE_RE = /^\s*(?:[✻✶✢✳✽◐◓◑◒\u2801-\u28ff]\s+\S|\(?esc to interrupt\)?\s*$)/i;

/**
 * Distinguish genuine mid-run confirmation / choice prompts (`true`, must keep `HELP!` until confirmed)
 * from finished CLI answers that left OSC 7501 in `"blocked"` at an ordinary `>` chat prompt (`false`,
 * e.g. Antigravity CLI after turn completion or artifact review notice).
 * Conservative by design: returns `false` ONLY when the screen positively ends at a clean chat input prompt.
 */
export function hasPendingScreenConfirmation(screen) {
  const raw = String(screen ?? "");
  const rawTail = raw
    .split(/\r?\n/)
    .slice(-48)
    .map((l) => l.replace(/\x1b(?:\[[0-9;?]*[A-Za-z]|\][^\x07\x1b]*(?:\x07|\x1b\\))/g, "")
      .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069]/g, "")
      .replace(BLOCK_CURSOR_RE, "")
      .replace(/\s+$/, ""));
  while (rawTail.length && !rawTail[rawTail.length - 1].trim()) rawTail.pop();
  if (!rawTail.length) return true;

  const cleanLines = rawTail.map((l) => l.replace(/^(\s*)[│┃║]\s?/, "$1").replace(/\s?[│┃║]\s*$/, "").replace(/\s+$/, ""));
  const body = [...cleanLines];
  const rawBody = [...rawTail];
  while (body.length && (!body[body.length - 1].trim() || IDLE_CHAT_CHROME_RE.test(body[body.length - 1].trim()))) {
    body.pop();
    rawBody.pop();
  }
  if (!body.length) return true;

  // Locate a closed bottom composer/dialog box (`topRule .. botRule`) if present so finished assistant prose
  // strictly above `topRule` is never mistaken for an active confirmation modal, while still validating
  // everything inside and below `topRule` (in case `topRule .. botRule` itself is a boxed choice/permission dialog).
  const rules = [];
  for (let i = Math.max(0, body.length - 36); i < body.length; i++) {
    if (CONFIRM_RULE_RE.test(body[i])) rules.push(i);
  }
  let chatBox = null;
  for (let k = rules.length - 1; k >= 1; k--) {
    const topRule = rules[k - 1];
    const botRule = rules[k];
    const span = botRule - topRule - 1;
    if (span < 1 || span > 28) continue;
    if (body.length - 1 - botRule > 12) break;
    const belowBot = body.slice(botRule + 1).filter((l) => !CONFIRM_RULE_RE.test(l) && l.trim());
    if (belowBot.some((l) => !IDLE_CHAT_CHROME_RE.test(l.trim()))) {
      break;
    }
    const inner = body.slice(topRule + 1, botRule).filter((l) => !CONFIRM_RULE_RE.test(l) && l.trim());
    if (inner.length >= 1 && /^[>❯›»](?:\s|$)/.test(inner[0].trim())) {
      chatBox = { topRule, botRule };
      break;
    }
  }

  const scanStart = chatBox ? chatBox.topRule : 0;
  if (chatBox) {
    const aboveStatus = body.slice(0, chatBox.topRule).filter((l) => l.trim()).slice(-16);
    if (aboveStatus.some((l) => ACTIVE_SPINNER_LINE_RE.test(l))) return true;
    if (detectScreenHook(rawTail.slice(scanStart).join("\n"))?.status === "blocked") return true;
  } else {
    if (detectScreenHook(raw)?.status === "blocked") return true;
    if (screenStatus(raw) === "working") return true;
  }

  // Positive choice-menu navigation hints (`↑/↓ Navigate`, `Enter to confirm`, `Esc to cancel`, etc.) inside/below `scanStart`.
  const hintSlice = chatBox ? cleanLines.slice(scanStart) : cleanLines.slice(-8);
  if (hintSlice.some((l) => CHOICE_MENU_HINT_RE.test(l.trim()))) {
    return true;
  }

  const sBody = body.slice(scanStart);
  const sRawBody = rawBody.slice(scanStart);
  const headerAboveBox = chatBox
    ? (body.slice(0, chatBox.topRule).map((l) => l.trim()).filter(Boolean).pop() ?? "")
    : "";
  const hasPromptHeaderAboveBox = Boolean(
    headerAboveBox && (MENU_HEADER_RE.test(headerAboveBox) || INLINE_CONFIRM_RE.test(headerAboveBox)),
  );

  // 1. Active numbered choice / multi-select / permission menu near the bottom (or inside `topRule .. botRule`).
  let lastOpt = -1;
  for (let i = sBody.length - 1; i >= Math.max(0, sBody.length - 14); i--) {
    if (CONFIRM_OPT_RE.test(sBody[i])) {
      lastOpt = i;
      break;
    }
  }
  if (lastOpt >= 0) {
    const rows = [{ i: lastOpt, m: sBody[lastOpt].match(CONFIRM_OPT_RE) }];
    const baseIndent = sBody[lastOpt].length - sBody[lastOpt].trimStart().length;
    let n = Number(rows[0].m[3]);
    for (let i = lastOpt - 1; n > 1 && i >= 0 && rows[0].i - i <= 6; i--) {
      const m = sBody[i].match(CONFIRM_OPT_RE);
      const ind = sBody[i].length - sBody[i].trimStart().length;
      if (m && Number(m[3]) === n - 1 && ind <= baseIndent + 2) {
        rows.unshift({ i, m });
        n--;
      }
    }
    if (n === 1 && rows.length >= 2) {
      const markedCount = rows.filter((r) => Boolean(r.m[2])).length;
      const multi = rows.some((r) => CONFIRM_CHECK_RE.test(r.m[4]));
      if (markedCount === 1 || multi) {
        const top = rows[0].i;
        let topRuleIdx = -1;
        for (let j = top - 1; j >= Math.max(0, top - 30); j--) {
          if (CONFIRM_RULE_RE.test(sBody[j])) {
            topRuleIdx = j;
            break;
          }
        }
        const said = topRuleIdx >= 0
          ? sBody.slice(topRuleIdx + 1, top).filter((l) => l.trim() && !CONFIRM_RULE_RE.test(l))
          : [];
        const hasClosingFlatRule = sRawBody.slice(lastOpt + 1).some((l) => FLAT_RULE_RE.test(l));
        const hasSideBorders = rows.some((r) => BOX_SIDE_RE.test(sRawBody[r.i] ?? ""));
        const hasOptionHintSuffix = rows.some((r) => OPTION_TAG_SUFFIX_RE.test(r.m[4].trim()));
        const hasActionOptionLabel = rows.some((r) => UNNUM_ACTION_WORD_RE.test(r.m[4].trim()));
        // Exempt ONLY a user's own numbered draft typed directly inside an unboxed `────\n> 1. ...\n  2. ...\n────` input box.
        const isUserDraftInChatBox = Boolean(
          !multi
          && topRuleIdx >= 0
          && FLAT_RULE_RE.test(sRawBody[topRuleIdx] ?? "")
          && !said.length
          && hasClosingFlatRule
          && !hasSideBorders
          && !hasOptionHintSuffix
          && !hasActionOptionLabel
          && !hasPromptHeaderAboveBox
          && rows[0].m[2]?.trim() === ">",
        );
        if (!isUserDraftInChatBox) {
          return true;
        }
      }
    }
  }

  // 2. Unnumbered vertical cursor menu (`❯ Yes / No`, `> Allow / Deny`, or boxed/ruled single-select `❯ Staging / Production`),
  //    horizontal TUI button bar, or inline confirmation.
  const tailOffset = Math.max(0, sBody.length - 10);
  const tailSlice = sBody.slice(tailOffset);
  const tailText = tailSlice.join("\n");
  if (TUI_BUTTON_BAR_RE.test(tailText) || INLINE_CONFIRM_RE.test(tailText)) {
    return true;
  }
  for (let i = 0; i < tailSlice.length; i++) {
    const m = tailSlice[i].match(UNNUM_CURSOR_OPT_RE);
    if (!m) continue;
    const marker = m[2];
    const label = m[3].trim();
    const prevRaw = i > 0 ? tailSlice[i - 1] : "";
    const nextRaw = i + 1 < tailSlice.length ? tailSlice[i + 1] : "";
    const prev = prevRaw.trim();
    const next = nextRaw.trim();
    if (UNNUM_ACTION_WORD_RE.test(label) && (UNNUM_SIBLING_OPT_RE.test(prev) || UNNUM_SIBLING_OPT_RE.test(next))) {
      return true;
    }
    const hasDomainSibling = (!CONFIRM_RULE_RE.test(prevRaw) && UNNUM_DOMAIN_SIBLING_RE.test(prevRaw))
      || (!CONFIRM_RULE_RE.test(nextRaw) && UNNUM_DOMAIN_SIBLING_RE.test(nextRaw));
    if (hasDomainSibling && !/[;；。！]/.test(label)) {
      const rawLine = sRawBody[tailOffset + i] ?? "";
      const hasExplicitRadio = EXPLICIT_RADIO_SIBLING_RE.test(prevRaw) || EXPLICIT_RADIO_SIBLING_RE.test(nextRaw);
      const shortCapitalOrCjkItems = label.length <= 40 && /^[A-Z0-9\u4e00-\u9fff\[(<]/.test(label);
      const boxedMenu = BOX_SIDE_RE.test(rawLine) && (marker !== ">" || hasExplicitRadio || hasPromptHeaderAboveBox);
      const ruledSelectMenu = (marker !== ">" && hasPromptHeaderAboveBox)
        || SELECT_HEADER_RE.test(headerAboveBox)
        || hasExplicitRadio
        || (hasPromptHeaderAboveBox && shortCapitalOrCjkItems);
      if (!chatBox || boxedMenu || ruledSelectMenu) {
        return true;
      }
    }
  }

  // 3. Require positive evidence of an ordinary chat input prompt at the bottom to settle `blocked` -> `idle`:
  if (chatBox) {
    return false;
  }

  // Bare bottommost chat prompt line (`>` / `❯` / `›`) on CLIs without rule borders.
  const lastLine = sBody[sBody.length - 1].trim();
  if (/^[>❯›»](?:\s+\S.*)?$/.test(lastLine)) {
    const afterPrompt = lastLine.slice(1).trim();
    if (!afterPrompt || !BARE_PROMPT_ACTION_RE.test(afterPrompt)) {
      return false;
    }
  }

  // 4. Conservative default: keep `HELP!` active for any unrecognized modal, password prompt, or TUI gate.
  return true;
}

export function isHelpDialogOpenOrArmed(helpOpenObj, now = Date.now()) {
  if (!helpOpenObj || typeof helpOpenObj !== "object") return false;
  return Boolean(helpOpenObj.open || Number(helpOpenObj.armUntil) > now);
}

export function mergeHelpOpenState(prev, patch, now = Date.now()) {
  const cur = prev && typeof prev === "object" ? prev : null;
  return {
    open: patch?.open !== undefined ? Boolean(patch.open) : Boolean(cur?.open),
    nonce: patch?.nonce !== undefined ? patch.nonce : (cur?.nonce ?? null),
    armUntil: patch?.armUntil !== undefined ? patch.armUntil : (Number(cur?.armUntil) > now ? cur.armUntil : 0),
    terminal: patch?.terminal !== undefined ? patch.terminal : (cur?.terminal ?? null),
    at: patch?.at ?? cur?.at ?? now,
  };
}

export function effectiveAgentStatus(address, status, seq = null, settledHelp = null) {
  if (status !== "blocked" || !address || !settledHelp) return status;
  const tok = settledHelp[address];
  if (tok == null) return status;
  if (seq != null && tok !== "*" && String(seq) !== String(tok)) return status;
  return "idle";
}

export function reconcileSettledHelp(localSettled, sharedSettled, rawItems, patchUpdates = null) {
  const merged = {
    ...(localSettled && typeof localSettled === "object" ? localSettled : {}),
    ...(sharedSettled && typeof sharedSettled === "object" ? sharedSettled : {}),
  };
  if (patchUpdates && typeof patchUpdates === "object") {
    for (const [addr, val] of Object.entries(patchUpdates)) {
      if (val == null) delete merged[addr];
      else merged[addr] = String(val);
    }
  }
  const byAddr = new Map((rawItems ?? []).filter((a) => a?.address).map((a) => [a.address, a]));
  const next = {};
  const prunedAddrs = [];
  for (const [addr, tok] of Object.entries(merged)) {
    if (tok == null) continue;
    const cur = byAddr.get(addr);
    const seqMismatch = Boolean(cur && !cur.docked && !cur.unreported && cur.seq != null && tok !== "*" && String(cur.seq) !== String(tok));
    if (!cur || cur.status !== "blocked" || seqMismatch) {
      prunedAddrs.push(addr);
      continue;
    }
    next[addr] = String(tok);
  }
  return {
    settled: next,
    prunedAddrs,
    sharedChanged: JSON.stringify(sharedSettled ?? {}) !== JSON.stringify(next),
  };
}
// --- END SHARED HELP SETTLE ---

export function effectiveGroupStatus(rawStatus, groupAgents, settledHelp = null) {
  if (rawStatus !== "blocked" || !settledHelp || !Object.keys(settledHelp).length) return rawStatus;
  let sawSettledBlocked = false;
  let hasWorking = false;
  let hasDone = false;
  for (const a of groupAgents ?? []) {
    const st = effectiveAgentStatus(a.address, a.status, a.seq, settledHelp);
    if (st === "blocked") return "blocked";
    if (a.status === "blocked" && st !== "blocked") sawSettledBlocked = true;
    if (st === "working") hasWorking = true;
    else if (st === "done") hasDone = true;
  }
  if (!sawSettledBlocked) return rawStatus;
  return hasWorking ? "working" : hasDone ? "done" : "idle";
}

export function partyFor(qs, all, picks, acts, ownPane, max = 4, leadId = DEFAULT_PROTAGONIST, settledHelp = null) {
  const order = orderedRoster(leadId);
  const used = new Set();
  let out = (qs ?? []).filter((q) => q.terminal).map((q) => {
    const ag = (all ?? []).find((a) => a.address === q.terminal) ?? null;
    let c = character(picks?.[ag ? agentKey(ag, all) : `tab:${q.tab}`]) ?? order[0];
    if (used.has(c.id)) {
      const pool = order.filter((r) => !used.has(r.id));
      c = pool[pick(q.pane) % pool.length] ?? c;
    }
    used.add(c.id);
    const act = acts?.[q.terminal] ?? null;
    const rawSt = ag?.status ?? q.status ?? (isAgentPane(q) ? act?.status ?? null : null);
    const st = effectiveAgentStatus(q.terminal, rawSt, ag?.seq ?? null, settledHelp);
    return { pane: q.pane, terminal: q.terminal, ch: c, st, act, anim: animFor(st, act), own: q.pane === ownPane, key: q.pane, summons: act?.count };
  });
  if (out.length > max) out = out.filter((m, i) => i < max - 1 || m.own).slice(0, max);
  return out;
}

function cut(s, max = 60) {
  const t = clean(String(s ?? ""));
  return [...t].length > max ? [...t].slice(0, max - 1).join("") + "…" : t;
}

const norm = (s) => (typeof s === "string" ? s.trim().toLowerCase() : "");

export function characterFor(name, jobs) {
  const wanted = norm(name);
  if (!wanted) return null;
  if (jobs && typeof jobs === "object" && !Array.isArray(jobs)) {
    for (const key of Object.keys(jobs)) {
      if (norm(key) !== wanted) continue;
      const mapped = norm(jobs[key]);
      const c = BY_ID.get(LEGACY_CHARACTERS[mapped] ?? mapped);
      if (c) return c.id;
    }
  }
  const direct = LEGACY_CHARACTERS[wanted] ?? wanted;
  const named = ROSTER.find((c) => norm(c.name) === wanted || norm(c.zh) === wanted || c.id === direct || (c.aliases ?? []).some((a) => norm(a) === wanted));
  return named ? named.id : null;
}

export function entriesFor(spaces, agents) {
  const withAgent = new Set((agents ?? []).map((a) => a.tab));
  const tabs = (spaces ?? []).flatMap((s) => s.tabs ?? []);
  const entries = [
    ...tabs.filter((t) => withAgent.has(t.id)).map((t) => ({ key: `tab:${t.id}`, name: t.name })),
    ...tabs.filter((t) => !withAgent.has(t.id)).map((t) => ({ key: `tab:${t.id}`, name: t.name })),
  ];
  const first = new Map();
  for (const a of agents ?? []) {
    if (!first.has(a.tab)) first.set(a.tab, a.address);
    else entries.push({ key: `agent:${a.address}`, name: null });
  }
  return entries;
}

export function agentKey(a, agents) {
  const first = (agents ?? []).find((x) => x.tab === a.tab);
  return first && first.address !== a.address ? `agent:${a.address}` : `tab:${a.tab}`;
}

export function canCommitParty(jobsLoaded, stored, prefs, prefsWaitDone = false) {
  if (!jobsLoaded) return false;
  if (stored && typeof stored === "object" && Object.keys(stored).length > 0) return true;
  return prefs !== undefined || Boolean(prefsWaitDone);
}

export function settle(prev, entries, jobs, leadId = DEFAULT_PROTAGONIST) {
  const order = orderedRoster(leadId);
  const next = {};
  const used = new Set();
  for (const e of entries) {
    const c = characterFor(e.name, jobs);
    if (c && !used.has(c)) { next[e.key] = c; used.add(c); }
  }
  for (const e of entries) {
    if (next[e.key]) continue;
    const rawPrev = prev?.[e.key];
    const c = LEGACY_CHARACTERS[rawPrev] ?? rawPrev;
    if (BY_ID.has(c) && !used.has(c)) { next[e.key] = c; used.add(c); }
  }
  for (const e of entries) {
    if (next[e.key]) continue;
    if (used.size >= order.length) used.clear();
    const c = order.find((r) => !used.has(r.id)).id;
    next[e.key] = c;
    used.add(c);
  }
  return next;
}

function words(argv) {
  return (argv ?? []).flatMap((a) => String(a).match(/'[^']*'|"[^"]*"|\S+/g) ?? []).map((w) => w.replace(/^['"]|['"]$/g, ""));
}

export function launched(argv) {
  const w = words(argv);
  const at = w.findIndex((x) => /^(claude|codex)\d*(\.cmd|\.exe)?$/i.test(x.split(/[\\/]/).pop()));
  if (at < 0) return null;
  const after = (...names) => {
    const i = w.findIndex((x, n) => n > at && names.includes(x));
    return i >= 0 ? w[i + 1] ?? null : null;
  };
  const account = w[at].split(/[\\/]/).pop().replace(/\.(cmd|exe)$/i, "").toLowerCase();
  return { account, model: after("--model", "-m"), resume: after("--resume", "resume") };
}

export function modelName(m) {
  if (typeof m !== "string" || !m.trim()) return null;
  const s = m.trim();
  const full = s.match(/^claude-([a-z]+)-(\d+)-(\d+)/);
  if (full) return `${full[1][0].toUpperCase()}${full[1].slice(1)} ${full[2]}.${full[3]}`;
  if (/^(opus|sonnet|haiku|fable)$/i.test(s)) return s[0].toUpperCase() + s.slice(1).toLowerCase();
  return s;
}

const BAD_CHARS = new RegExp("[" + [[0x00, 0x1f], [0x7f, 0x9f], [0x2028, 0x2029], [0x202a, 0x202e], [0x2066, 0x2069]].map(([a, b]) => String.fromCharCode(a) + "-" + String.fromCharCode(b)).join("") + "]", "g");
export function cleanText(value, max = 80) {
  if (typeof value !== "string") return null;
  const s = value.replace(BAD_CHARS, "").replace(/\s+/g, " ").trim();
  return s === "" ? null : [...s].slice(0, max).join("");
}

export function gauges(acc, now, lang = "en") {
  const zh = lang === "zh-CN";
  const winName = (l) => {
    const s = String(l ?? "");
    if (!zh || !s) return s;
    const k = s.toLowerCase().trim();
    if (k === "weekly" || k === "7d") return "每周";
    if (k === "limit") return "额度";
    const hm = k.match(/^(\d+(?:\.\d+)?)h$/);
    if (hm) return `${hm[1]}小时`;
    const dm = k.match(/^(\d+(?:\.\d+)?)d$/);
    if (dm) return `${dm[1]}天`;
    return s;
  };
  const ws = (acc?.windows ?? []).map((w) => (acc.stale && w.resets != null && w.resets <= now ? { ...w, used: null } : w));
  const short = ws.find((w) => /^\d+h$/.test(w.label ?? "")) ?? null;
  const long = ws.find((w) => w.label === "weekly") ?? ws.filter((w) => w !== short).at(-1) ?? null;
  const one = (w, what) => {
    if (!w) return { pct: null, text: "—", tip: zh ? `${what}：当前账号无此周期限额。` : `${what}: this account has no such limit.` };
    const wl = winName(w.label);
    if (w.used == null) return { pct: null, text: "—", tip: zh ? `${what} (${wl})：暂未获取到数据` : `${what} (${w.label}): not known yet` };
    const left = Math.max(0, Math.min(100, 100 - w.used));
    const resetPart = w.resets ? (zh ? ` · ${until(w.resets, now, lang)}重置` : ` · resets ${until(w.resets, now, lang)}`) : "";
    return {
      pct: left,
      text: `${left}%`,
      tip: zh ? `${what} (${wl})：剩余 ${left}% · 已用 ${w.used}%${resetPart}` : `${what} (${w.label}): ${left}% left · ${w.used}% used${resetPart}`,
      stale: Boolean(acc.stale),
    };
  };
  return { hp: one(short, "HP"), mp: one(long, "MP") };
}

export function until(ms, now, lang = "en") {
  const zh = lang === "zh-CN";
  const m = Math.max(0, Math.round((ms - now) / 60000));
  if (m < 60) return zh ? `${m} 分钟后` : `in ${m}m`;
  if (m < 24 * 60) return zh ? `${Math.floor(m / 60)} 小时 ${m % 60} 分后` : `in ${Math.floor(m / 60)}h ${m % 60}m`;
  const d = new Date(ms);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
