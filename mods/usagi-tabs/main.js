// Usagi Tabs: pixel inventory tab bar with 18 Usagi/Chiikawa faces, project color bar, smart unnamed titles (names.js),
// "+N" overflow popup, Files/Changes toggles, and cross-platform macOS + Windows session cache paths.
import { View, div, svg, image, PathBuilder, Background } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agents, spaces, panes, terminals, run, openOverlay, closeOverlay, props, theme, window, shared, setShared, layout, settings, appHome, home, readTextFile, exec, checking, nextCommand } from "herdr";
import { character, charName, charRole, protagonistOf, facePath, entriesFor, canCommitParty, settle, effectiveGroupStatus, alpha, mix } from "./lib.js";
import { editorTargetForTab } from "./editor-target.js";
import { isUnnamed, tabFacts, projectColor, unnamedTip } from "./names.js";
import { HUD_HOLD_MS, HUD_LEAVE_MS, zoomPercent, zoomDirection, zoomMeter, zoomTone, zoomCopy, hudPlacement, drawerPlacement } from "./zoom.js";

let _plat = null;
let _normFont = null;
const platform = () => {
  if (_plat) return _plat;
  const wp = window()?.platform;
  if (wp) return (_plat = wp);
  const h = home();
  return /^[A-Za-z]:[\\/]/.test(h) ? "windows" : h.startsWith("/Users/") ? "macos" : "linux";
};
const NORMAL_FONT = () => {
  if (_normFont) return _normFont;
  const p = platform();
  const f = p === "windows" ? "Segoe UI" : p === "macos" ? ".SystemUIFont" : "sans-serif";
  return _plat ? (_normFont = f) : f;
};
const HAS_CJK = /[\u3400-\u9fff\uf900-\ufaff]/;
const uiFont = (pixel, text = "", normalFont = undefined) => {
  const useNorm = normalFont !== undefined ? normalFont : Boolean(shared("usagi.prefs")?.normalFont);
  return useNorm || HAS_CJK.test(String(text)) ? NORMAL_FONT() : pixel;
};
const JOBS_FILE = `${appHome()}/mods/usagi-party/jobs.json`;
const DATA = () => settings()?.wsl ? `${home()}/.local/share/herdr-sessions`
  : platform() === "windows" ? `${home()}/AppData/Local/herdr-sessions`
    : platform() === "macos" ? `${home()}/Library/Caches/herdr-sessions`
      : `${home()}/.local/share/herdr-sessions`;
const ICON = (n) => `mods/usagi-chrome/icons/${n}.svg`;
const ROOT_AGAIN = 10 * 60000;
const parse = (text) => { try { return JSON.parse(text); } catch { return null; } };

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

const GAP = 5;
const MORE_W = 58;
const TAB_GUESS = 200;
const STATUS_MARK = { working: "◐", blocked: "!", done: "★" };
const moreListHeight = (n) => Math.min(n, 12) * 40;
const RECT = () => PathBuilder.fill().move_to("0%", "0%").line_to("100%", "0%").line_to("100%", "100%").line_to("0%", "100%").close().build();

export default class UsagiTabs extends View {
  init(_props, cx) {
    const p = props() ?? _props;
    if (p?.overflow) return;
    if (p?.zoomHud) {
      this.alive = true;
      this.overlayId = p.overlay ?? null;
      this.hudHovered = false;
      this.hudDismissGen = 0;
      this.scheduleHudDismiss(HUD_HOLD_MS, cx);
      return;
    }
    this.pressed = null;
    this.stripW = null;
    this.tabW = {};
    this.jobs = {};
    this.jobsLoaded = false;
    this.prefsWaitDone = false;
    this.lastZoomPct = zoomPercent(settings()?.zoom);
    this.zoomOverlayId = null;
    this.zoomSeq = 0;
    this.hoveredTab = null;
    try { this.panels = JSON.parse(localStorage.getItem("panels") ?? "{}"); } catch { this.panels = {}; }
    this.claude = [];
    this.codex = [];
    this.roots = {};
    this.asking = new Set();
    if (checking()) return;
    cx.timer.after(600, (cx) => { this.prefsWaitDone = true; cx.notify(); });
    cx.spawn(async () => {
      for (;;) if (String(await nextCommand()).endsWith("toggle-usage-drawer")) this.showUsageDrawer();
    });
    cx.spawn(async (cx) => {
      const text = await readTextFile(JOBS_FILE).catch(() => null);
      try { const parsed = JSON.parse(text); if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) this.jobs = parsed; } catch {}
      this.jobsLoaded = true;
      cx.notify();
    });
    this.loadSessions(cx);
    cx.timer.every(60000, (cx) => this.loadSessions(cx));
  }

  loadSessions(cx) {
    cx.spawn(async (cx) => {
      const [c, x] = await Promise.all([
        readTextFile(`${DATA()}/claude-list.json`).catch(() => null),
        readTextFile(`${DATA()}/codex-list.json`).catch(() => null),
      ]);
      if (c === this.claudeText && x === this.codexText) return;
      this.claudeText = c;
      this.codexText = x;
      const claude = parse(c)?.sessions, codex = parse(x)?.threads;
      if (Array.isArray(claude)) this.claude = claude;
      if (Array.isArray(codex)) this.codex = codex;
      cx.notify();
    });
  }

  rootOf(machine, cwd, cx) {
    const key = JSON.stringify([machine ?? null, cwd]);
    const known = this.roots[key];
    if ((!known || Date.now() - known.at > ROOT_AGAIN) && !this.asking.has(key) && !checking()) {
      this.asking.add(key);
      cx.spawn(async (cx) => {
        let root = known?.root ?? null;
        try {
          const r = await exec("git", ["rev-parse", "--show-toplevel"], { cwd, on: machine ?? null, timeout: 10000 });
          root = r.code === 0 ? r.stdout.trim() || null : null;
        } catch {}
        this.asking.delete(key);
        this.roots[key] = { root, at: Date.now() };
        if (!known || known.root !== root) cx.notify();
      });
    }
    return known?.root;
  }

  syncPanel(space, panel, body, enabled) {
    if (!space || !panel) return;
    const now = panel.hidden ? null : body?.active ?? null;
    if (space.id !== this.space) {
      const first = this.space === undefined;
      this.space = space.id; this.pending = null;
      if (!(first && !(space.id in this.panels))) {
        const stored = this.panels[space.id] ?? null, want = enabled.includes(stored) ? stored : null;
        if (want !== now) {
          this.pending = { want, until: Date.now() + 1000 };
          if (want) { run("layout.select", { stack: "panel-body", child: want }); run("layout.show", { id: "panel" }); }
          else run("layout.hide", { id: "panel" });
          return;
        }
      }
    }
    if (this.pending) {
      if (this.pending.want !== now && Date.now() < this.pending.until) return;
      this.pending = null;
    }
    if (this.panels[space.id] === now) return;
    this.panels[space.id] = now;
    try { localStorage.setItem("panels", JSON.stringify(this.panels)); } catch {}
  }

  overflowList(t, { tabs }) {
    const zh = shared("usagi.prefs")?.lang === "zh-CN";
    const moreHead = zh ? `还有 ${tabs.length} 个标签页` : `${tabs.length} more ${tabs.length === 1 ? "tab" : "tabs"}`;
    const row = (x) => h_flex().id(`more-${x.id}`).h(40).px(8).gap(7).items_center().flex_none().cursor_pointer()
      .hover((s) => s.bg(t.hover)).tooltip(x.tip)
      .on_click(() => { closeOverlay(props().overlay); run("tab.select", { id: x.id }); })
      .child(div().w(4).h(26).flex_none().when(Boolean(x.mark), (el) => el.bg(x.mark)))
      .child(x.face ? image(x.face).size(30).flex_none() : div().size(30).flex_none())
      .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(x.name))
      .when(Boolean(STATUS_MARK[x.status]), (el) => el.child(div().flex_none().text_color(t[x.status] ?? t.muted).child(STATUS_MARK[x.status])));
    return v_flex().w_full().p(4).bg(t.popover).text_size(12.5)
      .child(div().px(8).pt(4).pb(4).flex_none().font_family(uiFont("Galmuri9", moreHead)).text_size(10).line_height(1.15).text_color(t.dim).child(moreHead))
      .child(v_flex().id("more-list").h(moreListHeight(tabs.length)).flex_none().overflow_y_scrollbar().children(tabs.map(row)));
  }

  close() {
    this.alive = false;
    if (this.zoomOverlayId) {
      closeOverlay(this.zoomOverlayId);
      this.zoomOverlayId = null;
    }
  }

  scheduleHudDismiss(ms, cx) {
    const gen = ++this.hudDismissGen;
    if (checking()) return;
    cx.timer.after(ms, () => {
      if (!this.alive || this.hudHovered || gen !== this.hudDismissGen) return;
      const id = this.overlayId ?? props()?.overlay;
      if (id) closeOverlay(id);
    });
  }

  showZoomHud(prevPct, pct) {
    const dir = zoomDirection(prevPct, pct);
    const seq = ++this.zoomSeq;
    const zoom = Number(settings()?.zoom) || 1;
    const vp = globalThis.window?.viewport_size?.();
    const pos = hudPlacement({
      viewportW: vp?.width,
      viewportH: vp?.height,
      zoom,
      hasWindowButtons: Boolean(window()?.buttons),
    });
    const prevId = this.zoomOverlayId;
    if (prevId) {
      closeOverlay(prevId);
      this.zoomOverlayId = null;
    }
    this.zoomOverlayId = openOverlay({
      mod: "usagi-tabs",
      kind: "window",
      frame: "none",
      width: pos.width,
      height: pos.height,
      at: { x: pos.x, y: pos.y },
      props: { zoomHud: { pct, prevPct, dir, seq } },
    });
  }

  renderZoomHud(t) {
    const p = props() ?? {};
    if (p.overlay) this.overlayId = p.overlay;
    const info = p.zoomHud ?? {};
    const pct = Number.isFinite(info.pct) ? info.pct : zoomPercent(settings()?.zoom);
    const dir = info.dir ?? "same";
    const lang = shared("usagi.prefs")?.lang === "zh-CN" ? "zh-CN" : "en";
    const lead = protagonistOf(shared("usagi.prefs")?.protagonist);
    const tone = zoomTone(dir, pct);
    const copy = zoomCopy(dir, lang);
    const meter = zoomMeter(pct);
    const edge = tone.accent;
    const stop = (_e, cx) => cx.stop_propagation();
    const stepBtn = (id, label, cmd, tip, wide = false) => div().id(id)
      .h(18).when(wide, (el) => el.px(5)).when(!wide, (el) => el.w(18))
      .flex_none().flex().items_center().justify_center().cursor_pointer()
      .border(1).border_color(alpha(edge, "70")).bg(alpha(t.background, "92"))
      .font_family(uiFont("Galmuri9", label)).text_size(9).line_height(1.15).text_color(t.foreground)
      .hover((s) => s.bg(alpha(edge, "34")).border_color(edge).text_color(edge))
      .tooltip(tip)
      .on_mouse_down("left", stop)
      .on_click((_e, cx) => { cx.stop_propagation(); run(cmd); })
      .child(label);

    const root = h_flex().id("usagi-zoom-hud").relative().size_full().px(10).py(8).gap(10).items_center()
      .bg(t.popover).border(2).border_color(edge).overflow_hidden().cursor_pointer()
      .tooltip(copy.tipDismiss)
      .on_hover((hovered, cx) => {
        this.hudHovered = Boolean(hovered);
        if (hovered) this.hudDismissGen++;
        else this.scheduleHudDismiss(HUD_LEAVE_MS, cx);
      })
      .on_mouse_down("left", stop)
      .on_click(() => { const id = this.overlayId ?? props()?.overlay; if (id) closeOverlay(id); });

    if (globalThis.window?.paint_path) {
      root.child(globalThis.window.paint_path(
        RECT(),
        Background.linear_gradient(180, mix(t.popover, edge, 0.14), mix(t.popover, "#000000", 0.36)),
      ).absolute().top(0).left(0).size_full());
    }

    const portrait = div().id("zh-face").relative().size(38).flex_none()
      .border(2).border_color(lead.color || edge).bg(alpha(t.background, "b8"))
      .flex().items_center().justify_center()
      .when(dir === "in", (el) => el.loop("top", { from: -2, to: 1, period: 240 }))
      .when(dir === "out", (el) => el.loop("top", { from: 0, to: 2, period: 300 }))
      .child(image(facePath(lead)).size(32));

    const bar = h_flex().w_full().h(7).gap(2).items_center()
      .children(Array.from({ length: meter.total }, (_, i) => {
        const lit = i < meter.filled;
        const isBase = i === meter.baseIndex;
        return div().flex_1().h(isBase ? 7 : 5)
          .bg(lit ? edge : alpha(t.foreground, "20"))
          .when(isBase, (el) => el.border(1).border_color(lit ? "#fff9e0" : alpha(t.accent, "88")));
      }));

    const right = v_flex().flex_1().min_w(0).gap(4).overflow_hidden()
      .child(h_flex().w_full().min_w(0).gap(4).items_center()
        .child(div().flex_none().font_family(uiFont("Galmuri14", `${pct}%`)).text_size(20).line_height(1).text_color(edge).child(`${pct}%`))
        .child(div().id("zh-spark").flex_none().font_family(uiFont("Galmuri9", "★")).text_size(10).text_color(edge)
          .frames(dir === "reset" ? ["★", "✦"] : dir === "in" ? ["✦", "✧"] : ["✧", "·"], 260))
        .child(div().flex_1())
        .child(stepBtn("zh-out", "-", "app.zoom_out", copy.tipMinus))
        .when(pct !== 100, (el) => el.child(stepBtn("zh-reset", copy.resetLabel, "app.zoom_reset", copy.tipReset, true)))
        .child(stepBtn("zh-in", "+", "app.zoom_in", copy.tipPlus)))
      .child(bar)
      .child(h_flex().w_full().min_w(0).gap(6).items_center().text_size(9).line_height(1.15)
        .child(div().flex_none().font_family(uiFont("Galmuri9", copy.badge)).text_color(edge).child(copy.badge))
        .child(div().flex_1().min_w(0).truncate().font_family(uiFont("Galmuri9", lead.cry ?? "")).text_color(t.muted).child(lead.cry ?? "")));

    return root
      .child(div().absolute().top(2).left(2).right(2).bottom(2).border(1).border_color(alpha(edge, "44")))
      .child(div().absolute().top(3).left(3).size(3).bg(edge))
      .child(div().absolute().top(3).right(3).size(3).bg(edge))
      .child(div().absolute().bottom(3).left(3).size(3).bg(edge))
      .child(div().absolute().bottom(3).right(3).size(3).bg(edge))
      .child(portrait)
      .child(right);
  }

  showUsageDrawer() {
    const existing = shared("usagi.usageDrawer.overlay");
    if (existing) {
      closeOverlay(existing);
      setShared("usagi.usageDrawer.overlay", null);
      return;
    }
    const zoom = Number(settings()?.zoom) || 1;
    const vp = globalThis.window?.viewport_size?.();
    const pos = drawerPlacement({ viewportW: vp?.width, viewportH: vp?.height, zoom });
    const id = openOverlay({
      mod: "usagi-usage-drawer",
      kind: "window",
      frame: "none",
      width: pos.width,
      height: pos.height,
      at: { x: pos.x, y: pos.y },
      props: {},
    });
    setShared("usagi.usageDrawer.overlay", id);
  }

  render(cx) {
    const t = theme();
    if (props()?.overflow) return this.overflowList(t, props().overflow);
    if (props()?.zoomHud) return this.renderZoomHud(t);
    const curZoomPct = zoomPercent(settings()?.zoom);
    if (!checking() && this.lastZoomPct != null && curZoomPct !== this.lastZoomPct) {
      const prevZoomPct = this.lastZoomPct;
      this.lastZoomPct = curZoomPct;
      this.showZoomHud(prevZoomPct, curZoomPct);
    } else if (this.lastZoomPct == null) {
      this.lastZoomPct = curZoomPct;
    }
    const sp = spaces();
    if (Object.keys(this.tabW).length > 64) {
      const liveTabs = new Set(sp.flatMap((s) => (s.tabs ?? []).map((tb) => tb.id)));
      for (const id of Object.keys(this.tabW)) if (!liveTabs.has(id)) delete this.tabW[id];
    }
    if (Object.keys(this.roots).length > 64) {
      const now = Date.now();
      for (const [k, v] of Object.entries(this.roots)) if (now - (v?.at ?? 0) > ROOT_AGAIN) delete this.roots[k];
    }
    const list = agents();
    const space = sp.find((p) => p.active);
    const shown = space?.tabs ?? [];
    const ps = panes().filter((p) => !(p.mod === "usagi-pane" && !p.terminal));
    const liveTerms = terminals();
    const argvs = new Map(liveTerms.map((k) => [k.address, k.argv]));
    const localHome = space?.machine ? null : home();
    const machine = space?.machine ?? null;
    const factsOf = (c) => tabFacts(ps.filter((p) => p.tab === c.id), {
      argvOf: (a) => argvs.get(a), rootOf: (cwd) => this.rootOf(machine, cwd, cx),
      claude: this.claude, codex: this.codex, home: localHome, machine,
    });
    const prefs = shared("usagi.prefs");
    const settledHelp = shared("usagi.settledHelp");
    const tabStatus = (c) => (c?.status === "blocked" ? effectiveGroupStatus(c.status, list.filter((a) => a.tab === c.id), settledHelp) : c?.status);
    const nf = Boolean(prefs?.normalFont);
    const stored = shared("usagi.party") ?? {};
    const tabEntries = sp.flatMap((s) => (s.tabs ?? []).map((tb) => ({ key: `tab:${tb.id}`, name: tb.name })));
    const needsTabCommit = tabEntries.some((e) => !character(stored[e.key]));
    const picks = needsTabCommit ? settle(stored, entriesFor(sp, list), this.jobs, prefs?.protagonist) : stored;
    if (needsTabCommit && canCommitParty(this.jobsLoaded, stored, prefs, this.prefsWaitDone)) {
      const merged = { ...picks };
      for (const [k, v] of Object.entries(stored)) {
        if (k.startsWith("agent:") && !(k in merged)) merged[k] = v;
      }
      if (JSON.stringify(merged) !== JSON.stringify(stored)) setShared("usagi.party", merged);
    }
    const zh = prefs?.lang === "zh-CN";
    const lang = zh ? "zh-CN" : "en";
    const stop = (_e, cx) => cx.stop_propagation();
    const button = (id, icon, action, tip, active = false) => div().id(id).size(30).flex_none().flex().items_center().justify_center().cursor_pointer()
      .border(active ? 2 : 1).border_color(active ? t.accent : alpha(t.border, "48")).bg(active ? alpha(t.accent, "24") : alpha(t.background, "45")).text_color(active ? t.accent : t.dim)
      .hover((s) => s.bg(t.hover).border_color(t.accent).text_color(t.accent)).when(Boolean(tip), (el) => el.tooltip(tip))
      .on_mouse_down("left", stop).on_click(action).child(svg(ICON(icon)).size(16));
    const look = (c) => {
      const program = ps.find((p) => p.tab === c.id && p.program?.agent)?.program ?? ps.find((p) => p.tab === c.id)?.program;
      const facts = factsOf(c);
      const derived = isUnnamed(c) ? facts.name : null;
      const name = derived ? `${c.index} · ${derived.text}` : /^tb\d+$/.test(c.name) ? program?.name ?? (zh ? "终端" : "Terminal") : c.name;
      const ch = character(picks[`tab:${c.id}`]);
      const mark = facts.project ? projectColor(facts.project.key, t) : null;
      const tip = [
        ch ? `${name} · ${charName(ch, lang)} (${charRole(ch, lang)}) "${ch.cry}"` : name,
        derived ? unnamedTip(derived.source, lang) : null,
        facts.project?.name ? `${zh ? "项目" : "Project"}: ${facts.project.name}` : null,
      ].filter(Boolean).join("\n");
      return { program, derived, name, ch, mark, tip };
    };
    const item = (c, i) => {
      const { program, derived, name, ch, mark, tip } = look(c);
      const st = tabStatus(c);
      const text = c.active ? t.foreground : t.muted;
      const labelText = derived ? `· ${derived.text}${c.zoomed ? " Z" : ""}` : (c.zoomed ? `${name} Z` : name);
      const label = derived
        ? h_flex().max_w(170).min_w(0).gap(5).items_center()
          .child(div().flex_none().font_family(uiFont("Galmuri11", String(c.index), nf)).line_height(1.15).child(String(c.index)))
          .child(div().min_w(0).truncate().font_family(uiFont("Galmuri11", labelText, nf)).line_height(1.15).text_color(mix(text, t.background, 0.3)).child(labelText))
        : div().max_w(180).truncate().font_family(uiFont("Galmuri11", labelText, nf)).line_height(1.15).child(labelText);
      const isTabHovered = this.hoveredTab === c.id;
      return h_flex().id(`tab-${c.id}`).h(40).pl(2).pr(9).gap(7).items_center().flex_none().cursor_pointer()
        .border(2).border_color(c.active ? t.accent : isTabHovered ? alpha(t.accent, "88") : alpha(t.border, "70")).bg(c.active ? alpha(t.accent, "1c") : alpha(t.background, "6b")).text_color(text)
        .hover((s) => s.bg(t.hover))
        .on_hover((h, cx) => { const next = h ? c.id : (this.hoveredTab === c.id ? null : this.hoveredTab); if (next !== this.hoveredTab) { this.hoveredTab = next; cx.notify(); } })
        .on_size_change((size, cx) => { if (Math.abs((this.tabW[c.id] ?? -9) - size.width) > 0.5) { this.tabW[c.id] = size.width; cx.notify(); } })
        .tooltip(tip)
        .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.pressed = i; if (e.click_count === 2) run("tab.rename", { id: c.id }); })
        .on_mouse_up("left", () => {
          const from = this.pressed; this.pressed = null;
          if (from !== null && from !== i) run("tab.move", { id: shown[from].id, index: space.tabs.findIndex((x) => x.id === c.id) + 1 });
          else run("tab.select", { id: c.id });
        })
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "menu", kind: "popup", width: 200, props: { tab: "tab", target: { id: c.id, space: space.id } } }); })
        .when(Boolean(mark) || Boolean(ch), (el) => el.child(h_flex().flex_none().gap(3).items_center()
          .when(Boolean(mark), (g) => g.child(div().w(4).h(28).flex_none().bg(mark).border_t(1).border_color("#ffffff59")))
          .when(Boolean(ch), (g) => g.child(div().relative().size(32).flex_none()
            .child(div().absolute().left(0).top(isTabHovered ? -2 : 0).size(32)
              .child(image(facePath(ch)).size(32).when(!c.active && !isTabHovered, (img) => img.opacity(0.8))))
            .when(isTabHovered, (sp2) => sp2.child(div().absolute().right(-1).top(-2).font_family(uiFont("Galmuri9", "✦", nf)).text_size(8.5).line_height(1).text_color(t.accent).child("✦")))))))
        .when(!ch && Boolean(program?.icon), (el) => el.child(program.tint ? svg(program.icon).size(14).text_color(t.muted) : image(program.icon).size(14)))
        .when(c.active, (el) => el.child(svg(ICON("cursor")).size(10).flex_none().text_color(t.accent)))
        .child(label)
        .when(st === "working", (el) => el.child(div().flex_none().text_color(t.working).frames(["◐", "◓", "◑", "◒"], 800)))
        .when(st === "blocked", (el) => el.child(div().flex_none().text_color(t.blocked).frames(["!", " "], 800)))
        .when(st === "done", (el) => el.child(div().flex_none().text_color(t.done).child("★")))
        .when(c.active, (el) => el.child(div().id(`close-${c.id}`).text_color(t.dim).hover((s) => s.text_color(t.blocked)).on_mouse_down("left", stop)
          .on_click((_e, cx) => { cx.stop_propagation(); run("tab.close", { id: c.id }); }).child(svg(ICON("close")).size(12))));
    };
    const root = layout(), sidebar = find(root, "sidebar"), w = window();
    const lightsPadding = w?.platform === "macos" && w.titlebar === "none" && !w.fullscreen && root?.traffic_lights
      ? Math.max(4, Math.ceil((root.traffic_lights[0] + 58) / (Number(settings()?.zoom) || 1) - (sidebar?.hidden ? 0 : sidebar?.size?.px ?? 0)))
      : 4;
    const panel = find(root, "panel"), body = find(root, "panel-body");
    const enabled = shared("workspace.panels") ?? ["files", "changes"];
    this.syncPanel(space, panel, body, enabled);
    const panelOpen = (id) => Boolean(panel && !panel.hidden && body?.active === id);
    const togglePanel = (id) => {
      if (panelOpen(id)) run("layout.hide", { id: "panel" });
      else { run("layout.select", { stack: "panel-body", child: id }); run("layout.show", { id: "panel" }); }
    };
    const panelButton = (id, label, icon) => {
      const on = panelOpen(id);
      return h_flex().id(`panel-${id}`).h(30).px(9).gap(6).flex_shrink(1).min_w(38).overflow_hidden().items_center().cursor_pointer().tooltip(label)
        .border(2).border_color(on ? t.accent : alpha(t.border, "70")).bg(on ? t.selected : alpha(t.background, "6b")).text_color(on ? t.foreground : t.muted)
        .hover((s) => s.bg(t.hover).border_color(t.accent)).on_mouse_down("left", stop)
        .on_click(() => togglePanel(id)).child(svg(icon).size(16).flex_none().text_color(t.accent))
        .child(div().min_w(0).truncate().font_family(uiFont("Galmuri11", label, nf)).child(label));
    };
    const currentTab = shown.find((tab) => tab.active);
    const editorPane = ps.find((p) => p.tab === currentTab?.id && p.mod === "usagi-editor");
    const openEditor = () => {
      const target = editorTargetForTab(ps, currentTab?.id);
      if (!editorPane && !target) return;
      // Hide the old dock without destroying any buffers it may still hold.
      if (panelOpen("files") && find(body, "files")?.content?.mod === "usagi-editor") run("layout.hide", { id: "panel" });
      if (editorPane) run("pane.focus", { pane: editorPane.pane });
      else run("pane.split", { pane: target.pane, direction: "right", mod: "usagi-editor",
        props: { machine, cwd: target.cwd || space?.folder || "" } });
    };
    const width = (c) => this.tabW[c.id] ?? TAB_GUESS;
    const total = shown.reduce((n, c) => n + width(c), 0) + GAP * Math.max(0, shown.length - 1);
    let fits = shown.map((_c, i) => i);
    if (this.stripW != null && total > this.stripW + 0.5) {
      const room = this.stripW - MORE_W - GAP;
      const at = shown.findIndex((c) => c.active);
      const keep = new Set(at >= 0 ? [at] : []);
      let used = at >= 0 ? width(shown[at]) : -GAP;
      for (let i = 0; i < shown.length; i++) {
        if (keep.has(i)) continue;
        if (used + GAP + width(shown[i]) > room) break;
        used += GAP + width(shown[i]);
        keep.add(i);
      }
      fits = [...keep].sort((a, b) => a - b);
    }
    const left = shown.filter((_c, i) => !fits.includes(i));
    const loudest = ["blocked", "done", "working"].find((s) => left.some((c) => tabStatus(c) === s));
    const openMore = () => openOverlay({
      mod: "usagi-tabs", kind: "popup", width: 300, height: 38 + moreListHeight(left.length),
      props: { overflow: { tabs: left.map((c) => {
        const l = look(c);
        return { id: c.id, name: c.zoomed ? `${l.name} Z` : l.name, tip: l.tip, face: l.ch ? facePath(l.ch) : null, mark: l.mark, status: tabStatus(c) };
      }) } },
    });
    const more = () => h_flex().id("tab-more").h(40).w(MORE_W).flex_none().gap(4).items_center().justify_center()
      .border(2).border_color(loudest === "blocked" ? t.blocked : alpha(t.border, "70")).bg(alpha(t.background, "6b")).text_color(t.muted)
      .hover((s) => s.bg(t.hover).text_color(t.accent))
      .tooltip(zh ? `还有 ${left.length} 个标签页：点击选择` : `${left.length} more ${left.length === 1 ? "tab" : "tabs"}: click to pick one`)
      .on_mouse_down("left", stop)
      .on_click(() => openMore())
      .child(div().child(`+${left.length}`))
      .child(loudest ? div().text_color(t[loudest]).child(STATUS_MARK[loudest]) : svg(ICON("chevron-down")).size(12).flex_none());
    const drawerOpen = Boolean(shared("usagi.usageDrawer.overlay"));
    const usageBtn = div().id("tab-usage-drawer").size(30).flex_none().flex().items_center().justify_center().cursor_pointer()
      .border(drawerOpen ? 2 : 1).border_color(drawerOpen ? t.accent : alpha(t.border, "70"))
      .bg(drawerOpen ? alpha(t.accent, "24") : alpha(t.background, "6b"))
      .text_color(drawerOpen ? t.accent : t.dim)
      .hover((s) => s.bg(t.hover).border_color(t.accent).text_color(t.accent))
      .tooltip(zh ? "使用统计与图表抽屉（浮层展开，不挤压左侧）" : "Usage Statistics Drawer (floating overlay)")
      .on_mouse_down("left", stop)
      .on_click(() => this.showUsageDrawer())
      .child(svg(ICON("usage-chart")).size(15));
    return h_flex().size_full().min_w(0).pr(6).pl(lightsPadding).gap(5).items_center().text_size(12)
      .on_mouse_up("left", () => { this.pressed = null; })
      .child(h_flex().id("tab-scroll").flex_1().min_w(0).h_full().items_center().gap(GAP).overflow_hidden()
        .on_size_change((size, cx) => { if (Math.abs((this.stripW ?? -9) - size.width) > 0.5) { this.stripW = size.width; cx.notify(); } })
        .children(fits.map((i) => item(shown[i], i)))
        .when(left.length > 0, (el) => el.child(more())))
      .child(button("tab-new", "plus", () => openOverlay({ mod: "usagi-new-menu", kind: "popup", width: 250, height: 560 }), zh ? "新建标签页" : "New tab"))
      .child(usageBtn)
      .when(enabled.includes("files"), (el) => el.child(panelButton("files", zh ? "文件" : "Files", "mods/usagi-tabs/icons/folder.svg")))
      .when(!settings()?.wsl && ["linux", "macos"].includes(platform()), (el) => el.child(button("panel-editor", "grimoire", openEditor, zh ? "编辑器" : "Editor", Boolean(editorPane))))
      .when(enabled.includes("changes"), (el) => el.child(panelButton("changes", zh ? "变更" : "Changes", ICON("quill"))))
      .when(w?.buttons, (el) => el.child(div().w(6))
        .child(button("minimize", "win-min", () => run("window.minimize")))
        .child(button("maximize", w.maximized ? "win-restore" : "win-max", () => run("window.maximize")))
        .child(button("close-window", "win-close", () => run("window.close"))));
  }
}
