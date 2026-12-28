import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, normalize } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(join(root, path), "utf8");
const manifest = JSON.parse(read("manifest.json"));
const html = read("index.html");
const css = read("style.css");
const script = read("script.js");

const runtimeFiles = [
  "manifest.json",
  "index.html",
  "script.js",
  "style.css",
  "LICENSE",
  "assets/brand/librewolf.svg",
  "assets/fonts/FONT-LICENSE.txt",
  "assets/fonts/font.woff2",
  "assets/icons/icon-light.svg",
  "assets/icons/icon.svg",
];

function localRefs(text, pattern) {
  return [...text.matchAll(pattern)]
    .map((match) => match[1].trim().replace(/^['"]|['"]$/g, ""))
    .filter((ref) => ref && !/^(?:[a-z][a-z\d+.-]*:|\/\/|#)/i.test(ref))
    .map((ref) => normalize(ref.split(/[?#]/)[0]));
}

test("manifest has the required Firefox fields", () => {
  assert.equal(manifest.manifest_version, 3);
  assert.match(manifest.name, /\S/);
  assert.match(manifest.version, /^\d+(?:\.\d+){0,3}$/);
  assert.match(manifest.description, /\S/);
  assert.deepEqual(manifest.permissions, ["storage"]);
  assert.equal(manifest.host_permissions, undefined);
  assert.equal(manifest.chrome_url_overrides.newtab, "index.html");
  assert.equal(manifest.chrome_settings_overrides.homepage, "index.html");
  assert.match(manifest.browser_specific_settings.gecko.id, /@/);
  assert.deepEqual(
    manifest.browser_specific_settings.gecko.data_collection_permissions.required,
    ["none"],
  );
});

test("files referenced by the manifest, page, styles, and script exist", () => {
  const refs = new Set([
    ...Object.values(manifest.icons),
    manifest.chrome_url_overrides.newtab,
    manifest.chrome_settings_overrides.homepage,
    ...localRefs(html, /\b(?:href|src)="([^"]+)"/g),
    ...localRefs(css, /url\(([^)]+)\)/g),
    ...localRefs(script, /"(assets\/[^"]+)"/g),
  ]);

  for (const ref of refs) {
    assert.ok(existsSync(join(root, ref)), `missing referenced file: ${ref}`);
  }
});

test("the page loads only local code and styles", () => {
  assert.doesNotMatch(html, /<(?:script|link)\b[^>]+\b(?:src|href)="(?:https?:)?\/\//i);
  assert.doesNotMatch(html, /<script\b(?![^>]*\bsrc=)[^>]*>/i);
  assert.doesNotMatch(html, /\son[a-z]+\s*=/i);
  assert.doesNotMatch(css, /url\(\s*['"]?(?:https?:)?\/\//i);
  assert.doesNotMatch(script, /\b(?:eval|Function|fetch|XMLHttpRequest|importScripts)\s*\(/);
});

test("index.html keeps the elements script.js expects", () => {
  assert.match(html, /^<!doctype html>/i);
  assert.match(html, /<meta charset="utf-8"\s*\/?>/i);
  assert.match(html, /<title>[^<]+<\/title>/i);

  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
  assert.equal(new Set(ids).size, ids.length, "element ids should be unique");
  for (const id of ["brand", "clock", "date", "groups", "edit", "panel"]) {
    assert.ok(ids.includes(id), `missing #${id}`);
  }
  assert.equal((html.match(/<script\b[^>]*\bsrc="script\.js"/g) || []).length, 1);
  assert.equal((html.match(/<link\b[^>]*\bhref="style\.css"/g) || []).length, 1);
});

test("style.css is structurally sound", () => {
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, "");
  assert.equal(
    (withoutComments.match(/{/g) || []).length,
    (withoutComments.match(/}/g) || []).length,
    "CSS braces should balance",
  );
  assert.match(css, /@font-face\s*{[^}]*url\(assets\/fonts\/font\.woff2\)/s);
});

test("the Firefox zip contains only runtime files", () => {
  const work = mkdtempSync(join(tmpdir(), "yams-ci-"));
  try {
    const dist = join(work, "dist");
    for (const file of runtimeFiles) {
      cpSync(join(root, file), join(dist, file), { recursive: true });
    }

    const zip = join(work, "yams-firefox.zip");
    execFileSync("zip", ["-qr", zip, "."], { cwd: dist });
    const entries = execFileSync("unzip", ["-Z1", zip], { encoding: "utf8" })
      .trim()
      .split("\n")
      .filter((entry) => !entry.endsWith("/"))
      .sort();

    assert.deepEqual(entries, [...runtimeFiles].sort());
    assert.ok(entries.includes("manifest.json"));
    assert.ok(entries.includes("LICENSE"));
    assert.ok(entries.includes("assets/fonts/FONT-LICENSE.txt"));
    assert.ok(!entries.some((entry) => entry.startsWith(".github/")));
    assert.ok(!entries.includes("README.md"));
    assert.ok(!entries.some((entry) => entry.startsWith("assets/previews/")));
    assert.ok(!entries.some((entry) => entry.startsWith("tests/")));
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});
