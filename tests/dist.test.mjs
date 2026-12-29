import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist");
const read = (path) => readFileSync(join(dist, path), "utf8");

function localRefs(text, pattern) {
  return [...text.matchAll(pattern)]
    .map((match) => match[1].trim().replace(/^['"]|['"]$/g, ""))
    .filter((ref) => ref && !/^(?:[a-z][a-z\d+.-]*:|\/\/|#)/i.test(ref))
    .map((ref) => normalize(ref.split(/[?#]/)[0]));
}

test("files referenced by the packaged extension exist in dist", () => {
  assert.ok(existsSync(dist), "dist/ is missing, build it before running this test");

  const manifest = JSON.parse(read("manifest.json"));
  const html = read("index.html");
  const css = read("style.css");
  const script = read("script.js");

  const refs = new Set([
    ...Object.values(manifest.icons),
    manifest.chrome_url_overrides.newtab,
    manifest.chrome_settings_overrides.homepage,
    ...localRefs(html, /\b(?:href|src)="([^"]+)"/g),
    ...localRefs(css, /url\(([^)]+)\)/g),
    ...localRefs(script, /"(assets\/[^"]+)"/g),
  ]);

  for (const ref of refs) {
    assert.ok(
      existsSync(join(dist, ref)),
      `missing referenced file in dist: ${ref}`,
    );
  }
});
