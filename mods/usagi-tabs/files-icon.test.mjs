import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
test("Files button uses a packaged Usagi folder icon", () => {
  const main = readFileSync(new URL("main.js", import.meta.url), "utf8");
  const icon = "mods/usagi-tabs/icons/folder.svg";
  assert.ok(main.includes(icon), "Files button must use its bundled icon");
  assert.ok(existsSync(new URL("icons/folder.svg", import.meta.url)), "folder icon must exist in packaged source");
});
