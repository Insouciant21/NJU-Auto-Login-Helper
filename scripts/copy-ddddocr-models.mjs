import { existsSync, mkdirSync, copyFileSync, readdirSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const modelSource = join(projectRoot, "ddddocr");
const modelTarget = join(projectRoot, "dist", "ddddocr");
const ortSource = join(projectRoot, "node_modules", "onnxruntime-web", "dist");
// `onnxruntime-web/all` loads the JSEP build of the WASM runtime.
const ortRuntimeFiles = [
  "ort-wasm-simd-threaded.jsep.mjs",
  "ort-wasm-simd-threaded.jsep.wasm"
];

rmSync(modelTarget, { recursive: true, force: true });
mkdirSync(modelTarget, { recursive: true });
for (const name of ["common_old.onnx", "common_old.json"]) {
  copyFileSync(join(modelSource, name), join(modelTarget, name));
}

for (const name of readdirSync(join(projectRoot, "dist"))) {
  if (/^ort-wasm-simd-threaded.*\.(?:mjs|wasm)$/.test(name) && !ortRuntimeFiles.includes(name)) {
    rmSync(join(projectRoot, "dist", name), { force: true });
  }
}
for (const name of ortRuntimeFiles) {
  if (!existsSync(join(ortSource, name))) {
    throw new Error("Missing ONNX Runtime file in onnxruntime-web: " + name);
  }
  copyFileSync(join(ortSource, name), join(projectRoot, "dist", name));
}
