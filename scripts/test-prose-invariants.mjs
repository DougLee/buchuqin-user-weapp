import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const SRC = path.join(ROOT, "src");

function walk(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (/\.(ts|vue|scss|css)$/.test(entry.name)) out.push(full);
  }
  return out;
}

function stripComments(code) {
  return code
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/^\s*\/\/.*$/gm, "");
}

test("ADR-0004: no test-login, mock-login, or demo payment routes in user-weapp src", () => {
  for (const file of walk(SRC)) {
    const code = stripComments(fs.readFileSync(file, "utf8"));
    assert.doesNotMatch(
      code,
      /['"`]\/?auth\/(?:test-login|mock-login)|ALLOW_TEST_LOGIN|['"`]\/orders\/[^'"`]*\/pay['"`]/,
      `Forbidden demo/mock endpoint in ${path.relative(ROOT, file)}`,
    );
  }
});

test("ADR-0005: request layer enforces typed ApiError classification (business/network/server)", () => {
  const reqFile = fs.readFileSync(path.join(SRC, "api/request.ts"), "utf8");
  assert.match(reqFile, /export\s+type\s+ApiErrorKind\s*=\s*["']business["']\s*\|\s*["']network["']\s*\|\s*["']server["']/);
  assert.match(reqFile, /export\s+class\s+ApiError\s+extends\s+Error/);
  assert.match(reqFile, /readonly\s+kind:\s*ApiErrorKind/);
});

test("No stale auto-generated MASTER.md references in user-weapp src", () => {
  for (const file of walk(SRC)) {
    const raw = fs.readFileSync(file, "utf8");
    assert.doesNotMatch(
      raw,
      /design-system\/.*MASTER\.md/,
      `Stale design-system reference in ${path.relative(ROOT, file)}`,
    );
  }
});

test("WeChat subPackage boundary: main package and sibling subPackages must never import from a subPackage root", () => {
  const pagesJsonRaw = stripComments(
    fs.readFileSync(path.join(SRC, "pages.json"), "utf8"),
  );
  const pagesJson = JSON.parse(pagesJsonRaw);
  const subRoots = (pagesJson.subPackages || []).map((s) => s.root);
  const pkgOf = (rel) =>
    subRoots.find((sr) => rel === sr || rel.startsWith(sr + "/")) || "MAIN";
  for (const file of walk(SRC)) {
    if (!/\.(ts|vue)$/.test(file)) continue;
    const rel = path.relative(SRC, file).replace(/\\/g, "/");
    const myPkg = pkgOf(rel);
    const code = stripComments(fs.readFileSync(file, "utf8"));
    for (const m of code.matchAll(
      /\b(?:import|export)\b[^'"\n]*?\bfrom\s+["'](\.[^"']+)["']/g,
    )) {
      const target = path.posix.normalize(
        path.posix.join(path.posix.dirname(rel), m[1]),
      );
      const targetPkg = pkgOf(target);
      assert.ok(
        targetPkg === "MAIN" || targetPkg === myPkg,
        `Forbidden cross-subpackage import: ${rel} (${myPkg}) -> ${m[1]} (${targetPkg})`,
      );
    }
  }
});
