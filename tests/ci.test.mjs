import { parse } from "acorn";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(join(root, path), "utf8");
const manifest = JSON.parse(read("manifest.json"));
const chromeManifest = JSON.parse(read("manifest.chrome.json"));
const html = read("index.html");
const css = read("style.css");
const script = read("script.js");
// Regex checks run on code with comments removed, so a word like fetch(
// inside a comment does not fail the local-only test.
const htmlCode = html.replace(/<!--[\s\S]*?-->/g, "");
const cssCode = css.replace(/\/\*[\s\S]*?\*\//g, "");

// Acorn parses script.js properly, so it knows a trailing comment and a
// string like "fetch()" from an actual fetch() call. A regex cannot.
function bannedScriptCalls(source) {
  const banned = new Set([
    "eval",
    "Function",
    "fetch",
    "XMLHttpRequest",
    "importScripts",
    "WebSocket",
    "EventSource",
    "Worker",
    "SharedWorker",
    "sendBeacon",
  ]);
  const calls = [];
  const tree = parse(source, {
    ecmaVersion: "latest",
    sourceType: "script",
  });

  function visit(node) {
    if (!node || typeof node.type !== "string") return;

    if (node.type === "ImportExpression") calls.push("import()");

    if (node.type === "CallExpression" || node.type === "NewExpression") {
      const callee = node.callee;
      let name;
      if (callee.type === "Identifier") {
        name = callee.name;
      } else if (
        callee.type === "MemberExpression" &&
        callee.property.type === "Identifier"
      ) {
        name = callee.property.name;
      } else if (
        callee.type === "MemberExpression" &&
        callee.property.type === "Literal"
      ) {
        name = callee.property.value;
      }
      if (banned.has(name)) calls.push(name);
    }

    for (const value of Object.values(node)) {
      if (Array.isArray(value)) {
        for (const child of value) visit(child);
      } else if (value && typeof value === "object") {
        visit(value);
      }
    }
  }

  visit(tree);
  return calls;
}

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

test("manifest has the required Firefox fields", () => {
  assert.equal(manifest.manifest_version, 3);
  assert.match(manifest.name, /\S/);
  assert.match(manifest.version, /^\d+(?:\.\d+){0,3}$/);
  assert.match(manifest.description, /\S/);
  assert.deepEqual(manifest.permissions, ["storage"]);
  assert.equal(manifest.host_permissions, undefined);
  assert.match(
    manifest.content_security_policy.extension_pages,
    /connect-src 'none'/,
  );
  assert.equal(manifest.chrome_url_overrides.newtab, "index.html");
  assert.equal(manifest.chrome_settings_overrides.homepage, "index.html");
  assert.equal(manifest.browser_specific_settings.gecko.id, "yams@radwire");
  assert.deepEqual(
    manifest.browser_specific_settings.gecko.data_collection_permissions.required,
    ["none"],
  );
});

test("chrome manifest matches the firefox one where it should", () => {
  assert.equal(chromeManifest.manifest_version, 3);
  assert.equal(chromeManifest.name, manifest.name);
  assert.equal(chromeManifest.version, manifest.version);
  assert.match(chromeManifest.description, /\S/);
  assert.ok(chromeManifest.description.length <= 132);
  assert.deepEqual(chromeManifest.permissions, ["storage"]);
  assert.equal(chromeManifest.host_permissions, undefined);
  assert.equal(
    chromeManifest.content_security_policy.extension_pages,
    manifest.content_security_policy.extension_pages,
  );
  assert.equal(chromeManifest.chrome_url_overrides.newtab, "index.html");
  assert.equal(chromeManifest.chrome_settings_overrides, undefined);
  assert.equal(chromeManifest.browser_specific_settings, undefined);
  for (const icon of Object.values(chromeManifest.icons))
    assert.match(icon, /\.png$/);
});

test("files referenced by the manifest, page, styles, and script exist", () => {
  const refs = new Set([
    ...Object.values(manifest.icons),
    ...Object.values(chromeManifest.icons),
    chromeManifest.chrome_url_overrides.newtab,
    manifest.chrome_url_overrides.newtab,
    manifest.chrome_settings_overrides.homepage,
    ...localRefs(htmlCode, /\b(?:href|src)=(?:\"([^\"]+)\"|'([^']+)'|([^\s>]+))/g),
    ...localRefs(cssCode, /url\(([^)]+)\)/g),
    ...localRefs(cssCode, /@import\s+["']([^"']+)["']/g),
    ...scriptAssetRefs(script),
  ]);

  for (const ref of refs) {
    assert.ok(existsSync(join(root, ref)), `missing referenced file: ${ref}`);
  }
});

test("license files that ship with the extension exist", () => {
  for (const path of ["LICENSE", "assets/fonts/FONT-LICENSE.txt"]) {
    assert.ok(existsSync(join(root, path)), `missing license file: ${path}`);
  }
});

test("the page loads only local code and styles", () => {
  assert.doesNotMatch(htmlCode, /<(?:script|link)\b[^>]+\b(?:src|href)=["']?(?:https?:)?\/\//i);
  assert.doesNotMatch(htmlCode, /<script\b(?![^>]*\bsrc=)[^>]*>/i);
  assert.doesNotMatch(htmlCode, /\son[a-z]+\s*=/i);
  assert.doesNotMatch(cssCode, /url\(\s*['"]?(?:https?:)?\/\//i);
  assert.doesNotMatch(cssCode, /@import\s+(?:url\()?\s*['"]?(?:https?:)?\/\//i);
  assert.deepEqual(bannedScriptCalls(script), []);
});

test("index.html keeps the elements script.js expects", () => {
  assert.match(html, /^<!doctype html>/i);
  assert.match(html, /<meta charset="utf-8"\s*\/?>/i);
  assert.match(html, /<title>[^<]+<\/title>/i);

  const ids = [...htmlCode.matchAll(/\bid=(?:\"([^\"]+)\"|'([^']+)'|([^\s>]+))/g)].map(
    (match) => match[1] ?? match[2] ?? match[3],
  );
  const duplicates = ids.filter((id, i) => ids.indexOf(id) !== i);
  assert.deepEqual(duplicates, [], `duplicate element ids: ${duplicates.join(", ")}`);
  for (const id of ["brand", "clock", "date", "groups", "edit", "panel"]) {
    assert.ok(ids.includes(id), `missing #${id}`);
  }
  assert.equal(
    (htmlCode.match(/<script\b[^>]*\bsrc=["']?script\.js["']?(?=[\s>])/g) || []).length,
    1,
  );
  assert.equal(
    (htmlCode.match(/<link\b[^>]*\bhref=["']?style\.css["']?(?=[\s>])/g) || []).length,
    1,
  );
});

test("style.css is structurally sound", () => {
  const withoutStrings = cssCode.replace(/"[^"]*"|'[^']*'/g, "");
  assert.equal(
    (withoutStrings.match(/{/g) || []).length,
    (withoutStrings.match(/}/g) || []).length,
    "CSS braces should balance",
  );
  assert.match(cssCode, /@font-face\s*{[^}]*url\(assets\/fonts\/font\.woff2\)/s);
});

