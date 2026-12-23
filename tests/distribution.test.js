const { test } = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { existsSync, readdirSync, readFileSync, statSync } = require("node:fs");
const { join, sep } = require("node:path");

const root = join(__dirname, "..");
const shipped = join(root, "extension");
const rebuilt = join(root, "dist/english");

test("both folders in Download ZIP load the same extension", () => {
  const inner = require("../extension/manifest.json");
  const outer = require("../manifest.json");
  assert.equal(inner.version, require("../package.json").version);
  const expected = structuredClone(inner);
  for (const size of Object.keys(expected.icons)) expected.icons[size] = "extension/" + inner.icons[size];
  expected.action.default_popup = "extension/" + inner.action.default_popup;
  expected.background.service_worker = "extension/" + inner.background.service_worker;
  for (const entry of expected.content_scripts) entry.js = entry.js.map(file => "extension/" + file);
  assert.deepEqual(outer, expected);
  const files = [
    ...Object.values(outer.icons), outer.action.default_popup, outer.background.service_worker,
    ...outer.content_scripts.flatMap(entry => entry.js),
  ];
  for (const file of files) assert.ok(statSync(join(root, file)).isFile(), file);
});

test("Download ZIP includes every file of the independently rebuilt English edition", () => {
  const paths = readdirSync(rebuilt, { recursive: true })
    .filter(path => statSync(join(rebuilt, path)).isFile());
  assert.deepEqual(Object.keys(require("../extension/vendor/models.json")), ["en"]);
  for (const path of paths) {
    assert.ok(readFileSync(join(shipped, path)).equals(readFileSync(join(rebuilt, path))), path);
  }
  // A local build can hide missing files if they are ignored by Git.
  if (existsSync(join(root, ".git"))) {
    const tracked = execFileSync("git", ["ls-files", "-z", "--", "manifest.json", "extension"],
      { cwd: root, encoding: "utf8" }).split("\0").filter(Boolean);
    const expected = ["manifest.json", ...paths.map(path => "extension/" + path.split(sep).join("/"))];
    assert.deepEqual(tracked.sort(), expected.sort());
  }
});
