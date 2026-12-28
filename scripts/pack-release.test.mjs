import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createZipFromDir, inspectZip, packRelease, crc32 } from "./pack-release.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

test("version 0.4.0 is consistent across manifest, package.json, package-lock.json and README ZIP links", () => {
  const manifest = JSON.parse(readFileSync(join(root, "manifest.json"), "utf8"));
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  const lock = JSON.parse(readFileSync(join(root, "package-lock.json"), "utf8"));
  assert.equal(manifest.version, "0.4.0");
  assert.equal(pkg.version, manifest.version);
  assert.equal(lock.version, manifest.version);
  assert.equal(lock.packages[""].version, manifest.version);
  const readme = readFileSync(join(root, "README.md"), "utf8");
  assert.ok(readme.includes("releases/download/v" + manifest.version + "/nju-helper-v" + manifest.version + ".zip"));
  assert.ok(!readme.includes(".crx)") && !readme.includes("releases/download/v0.3.5/"));
  assert.ok(!existsSync(join(root, "scripts", "pack-crx.mjs")), "pack-crx script is removed");
});

test("crc32 matches standard check value", () => {
  assert.equal(crc32(Buffer.from("123456789", "ascii")), 0xcbf43926);
});

test("createZipFromDir puts manifest.json at root and round-trips file contents", () => {
  const tmp = mkdtempSync(join(tmpdir(), "nju-zip-test-"));
  try {
    mkdirSync(join(tmp, "dist", "ddddocr"), { recursive: true });
    const manifest = JSON.parse(readFileSync(join(root, "manifest.json"), "utf8"));
    writeFileSync(join(tmp, "manifest.json"), JSON.stringify(manifest));
    writeFileSync(join(tmp, "popup.html"), "<!doctype html><title>NJU Helper</title>");
    writeFileSync(join(tmp, "dist", "content.bundle.js"), "console.log('ok');");

    const zipBuf = createZipFromDir(tmp);
    const entries = inspectZip(zipBuf);
    assert.ok(entries.has("manifest.json"), "manifest.json must be at ZIP root");
    assert.ok(!entries.has("manifest.json/" ) && !Array.from(entries.keys()).some(k => k.startsWith("src/")));
    assert.equal(JSON.parse(entries.get("manifest.json").toString("utf8")).version, "0.4.0");
    assert.equal(entries.get("dist/content.bundle.js").toString("utf8"), "console.log('ok');");
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("packRelease writes nju-helper-v<version>.zip and enforces manifest version", () => {
  const tmp = mkdtempSync(join(tmpdir(), "nju-release-test-"));
  try {
    const src = join(tmp, "src");
    const outDir = join(tmp, "release");
    mkdirSync(src, { recursive: true });
    const manifest = JSON.parse(readFileSync(join(root, "manifest.json"), "utf8"));
    writeFileSync(join(src, "manifest.json"), JSON.stringify(manifest));
    writeFileSync(join(src, "popup.html"), "<p>ok</p>");

    const res = packRelease({ sourceDir: src, version: "0.4.0", outDir });
    assert.equal(res.pkgName, "nju-helper-v0.4.0");
    assert.equal(res.zipPath, join(outDir, "nju-helper-v0.4.0.zip"));
    assert.ok(existsSync(res.zipPath));
    assert.equal(JSON.parse(inspectZip(readFileSync(res.zipPath)).get("manifest.json").toString("utf8")).version, "0.4.0");
    assert.ok(!existsSync(join(outDir, "nju-helper-v0.4.0.crx")));

    assert.throws(() => packRelease({ sourceDir: src, version: "0.4.1", outDir }), /does not match release version/);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("pack-release CLI works end-to-end", () => {
  const tmp = mkdtempSync(join(tmpdir(), "nju-pack-cli-"));
  try {
    const src = join(tmp, "src");
    mkdirSync(src, { recursive: true });
    writeFileSync(join(src, "manifest.json"), '{"manifest_version":3,"version":"0.4.0"}');
    const outDir = join(tmp, "out");
    const r = spawnSync(process.execPath, [join(root, "scripts", "pack-release.mjs"), src, "0.4.0", outDir], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    assert.ok(existsSync(join(outDir, "nju-helper-v0.4.0.zip")));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
