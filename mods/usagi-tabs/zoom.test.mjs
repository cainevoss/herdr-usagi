import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  clampZoom,
  zoomPercent,
  zoomDirection,
  zoomMeter,
  zoomTone,
  zoomCopy,
  hudPlacement,
  drawerPlacement,
  HUD_W,
  HUD_H,
} from "./zoom.js";

let ok = 0;
function test(name, fn) {
  fn();
  console.log(`ok   ${name}`);
  ok++;
}

test("clampZoom and zoomPercent handle float noise, bounds, and invalid inputs", () => {
  assert.equal(clampZoom(undefined), 1);
  assert.equal(clampZoom(NaN), 1);
  assert.equal(clampZoom(0.1), 0.5);
  assert.equal(clampZoom(5), 3.0);
  assert.equal(zoomPercent(0.8999999999999999), 90);
  assert.equal(zoomPercent(1.1000000000000001), 110);
  assert.equal(zoomPercent(1.0), 100);
  assert.equal(zoomPercent(0.5), 50);
  assert.equal(zoomPercent(3.0), 300);
});

test("zoomDirection distinguishes zoom in, zoom out, reset to 100%, and unchanged", () => {
  assert.equal(zoomDirection(100, 90), "out");
  assert.equal(zoomDirection(90, 80), "out");
  assert.equal(zoomDirection(80, 90), "in");
  assert.equal(zoomDirection(90, 100), "reset");
  assert.equal(zoomDirection(110, 100), "reset");
  assert.equal(zoomDirection(100, 110), "in");
  assert.equal(zoomDirection(100, 100), "same");
  assert.equal(zoomDirection(null, 90), "same");
});

test("zoomMeter shows distinct bar changes around 100% and spans 1..10 segments", () => {
  const m50 = zoomMeter(50);
  const m90 = zoomMeter(90);
  const m100 = zoomMeter(100);
  const m110 = zoomMeter(110);
  const m300 = zoomMeter(300);
  assert.equal(m50.filled, 1);
  assert.equal(m90.filled, 3);
  assert.equal(m100.filled, 4);
  assert.equal(m110.filled, 5);
  assert.equal(m300.filled, 10);
  assert.equal(m100.baseIndex, 3);
  assert.ok(m50.filled < m90.filled && m90.filled < m100.filled && m100.filled < m110.filled && m110.filled < m300.filled);
});

test("zoomCopy supports clean EN default (no stray CJK) and zh-CN localized labels", () => {
  for (const dir of ["in", "out", "reset", "same"]) {
    const en = zoomCopy(dir, "en");
    const zh = zoomCopy(dir, "zh-CN");
    assert.doesNotMatch(JSON.stringify(en), /[\u4e00-\u9fff]/, `unexpected CJK in EN copy for ${dir}`);
    assert.match(zh.badge, /[\u4e00-\u9fff]/, `expected Chinese in zh-CN badge for ${dir}`);
  }
  assert.equal(zoomTone("out", 90).glyph, "▼");
  assert.equal(zoomTone("in", 110).glyph, "▲");
  assert.equal(zoomTone("reset", 100).glyph, "★");
});

test("hudPlacement anchors cleanly to top-right and shifts below Windows controls", () => {
  const mac = hudPlacement({ viewportW: 1600, viewportH: 900, zoom: 1.0, hasWindowButtons: false });
  assert.equal(mac.x, 1600 - HUD_W - 16);
  assert.equal(mac.y, 14);
  assert.equal(mac.width, HUD_W);
  assert.equal(mac.height, HUD_H);

  const win = hudPlacement({ viewportW: 1600, viewportH: 900, zoom: 1.0, hasWindowButtons: true });
  assert.equal(win.y, 64);

  const zoomedOut = hudPlacement({ viewportW: 1600, viewportH: 900, zoom: 0.9, hasWindowButtons: false });
  assert.ok(zoomedOut.x > mac.x, "at 90% zoom, top-right x shifts right to stay flush with right margin");

  const tiny = hudPlacement({ viewportW: 200, viewportH: 200, zoom: 2.0, hasWindowButtons: false });
  assert.ok(tiny.x >= 12 && tiny.y >= 12);

  const drawer = drawerPlacement({ viewportW: 1600, viewportH: 1000, zoom: 1.0 });
  assert.equal(drawer.y, 62);
  assert.ok(drawer.width >= 620 && drawer.width <= 860);
  assert.equal(drawer.x + drawer.width, 1600 - 8);

  const drawerOut = drawerPlacement({ viewportW: 1440, viewportH: 900, zoom: 0.8 });
  assert.ok(drawerOut.x >= 8 && drawerOut.x + drawerOut.width * 0.8 <= 1440, "0.8x zoom must stay flush inside viewport");
  const drawerIn = drawerPlacement({ viewportW: 1440, viewportH: 900, zoom: 1.25 });
  assert.ok(drawerIn.x >= 8 && Math.abs((drawerIn.x + drawerIn.width * 1.25) - (1440 - 8)) <= 2, "1.25x zoom must dock flush to right edge");
  assert.equal(drawer.x + drawer.width, 1600 - 8);

  const narrowDrawer = drawerPlacement({ viewportW: 540, viewportH: 700, zoom: 1.0 });
  assert.ok(narrowDrawer.x >= 8);
  assert.ok(narrowDrawer.x + narrowDrawer.width <= 540);
});

test("usagi-tabs DATA() selects Linux session cache path in Windows WSL mode", () => {
  const src = readFileSync(new URL("./main.js", import.meta.url), "utf8")
    .replace(/^import[\s\S]*?from\s+["'][^"']+["'];\r?\n/gm, "")
    .replace("export default class UsagiTabs", "class UsagiTabs");
  const loadData = new Function("View", "settings", "appHome", "home", "window", "PathBuilder", `${src}\nreturn DATA;`);
  const pb = { fill: () => ({ move_to() { return this; }, line_to() { return this; }, close() { return this; }, build() { return null; } }) };
  const wslData = loadData(class {}, () => ({ wsl: "Ubuntu" }), () => "C:\\Herdr", () => "/home/alice", () => ({ platform: "windows" }), pb);
  const winData = loadData(class {}, () => ({}), () => "C:\\Herdr", () => "C:\\Users\\alice", () => ({ platform: "windows" }), pb);
  assert.equal(wslData(), "/home/alice/.local/share/herdr-sessions");
  assert.equal(winData(), "C:\\Users\\alice/AppData/Local/herdr-sessions");
});

test("the Editor toolbar button is visible on Linux and macOS, but not Windows or WSL", () => {
  const src = readFileSync(new URL("./main.js", import.meta.url), "utf8");
  const platformSetup = src.slice(src.indexOf("let _plat"), src.indexOf("const NORMAL_FONT"));
  const condition = src.match(/^\s*\.when\((.+), \(el\) => el\.child\(button\("panel-editor",/m)?.[1];
  assert.ok(condition, "Editor toolbar button has a visibility guard");
  const available = new Function("window", "home", "settings", `${platformSetup}\nreturn ${condition};`);
  assert.equal(available(() => ({ platform: "linux" }), () => "/home/alice", () => ({})), true);
  assert.equal(available(() => ({ platform: "macos" }), () => "/Users/alice", () => ({})), true);
  assert.equal(available(() => ({ platform: "windows" }), () => "C:\\Users\\alice", () => ({})), false);
  assert.equal(available(() => undefined, () => "/home/alice", () => ({ wsl: "Ubuntu" })), false);
});

console.log(`all passed (${ok})`);
