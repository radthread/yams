import { parse } from "acorn";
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
    .map((match) => (match[1] ?? match[2] ?? match[3]).trim().replace(/^['"]|['"]$/g, ""))
    .filter((ref) => ref && !/^(?:[a-z][a-z\d+.-]*:|\/\/|#)/i.test(ref))
    .map((ref) => normalize(ref.split(/[?#]/)[0]));
}

function scriptAssetRefs(source) {
  const refs = [];
  const tree = parse(source, { ecmaVersion: "latest", sourceType: "script" });
  function visit(node) {
    if (!node || typeof node.type !== "string") return;
    if (node.type === "Literal" && typeof node.value === "string" && node.value.startsWith("assets/"))
      refs.push(node.value);
    if (
      node.type === "TemplateLiteral" &&
      node.expressions.length === 0 &&
      node.quasis[0].value.cooked.startsWith("assets/")
    )
      refs.push(node.quasis[0].value.cooked);
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) for (const child of value) visit(child);
      else if (value && typeof value === "object") visit(value);
    }
  }
  visit(tree);
  return refs;
}

test("files referenced by the packaged extension exist in dist", () => {
  assert.ok(existsSync(dist), "dist/ is missing, build it before running this test");

  const manifest = JSON.parse(read("manifest.json"));
  const html = read("index.html");
  const css = read("style.css");
  const script = read("script.js");
  const htmlCode = html.replace(/<!--[\s\S]*?-->/g, "");
  const cssCode = css.replace(/\/\*[\s\S]*?\*\//g, "");

  const refs = new Set([
    ...Object.values(manifest.icons),
    manifest.chrome_url_overrides.newtab,
    manifest.chrome_settings_overrides.homepage,
    ...localRefs(htmlCode, /\b(?:href|src)=(?:\"([^\"]+)\"|'([^']+)'|([^\s>]+))/g),
    ...localRefs(cssCode, /url\(([^)]+)\)/g),
    ...localRefs(cssCode, /@import\s+["']([^"']+)["']/g),
    ...scriptAssetRefs(script),
  ]);

  for (const ref of refs) {
    assert.ok(
      existsSync(join(dist, ref)),
      `missing referenced file in dist: ${ref}`,
    );
  }
});
