import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const SOURCE_ORDER = [
  "src/utils.js",
  "src/capture.js",
  "src/RawPage.js",
  "src/Settings.js",
  "src/index.js",
];

function stripModuleSyntax(code) {
  return code
    .replace(/^\s*import\s+[\s\S]*?from\s+["'][^"']+["'];?\s*$/gm, "")
    .replace(/\bexport\s+(?=(const|let|var|function|class)\b)/g, "")
    .trim();
}

async function build() {
  const parts = [];
  for (const rel of SOURCE_ORDER) {
    const raw = await readFile(resolve(rel), "utf8");
    parts.push(`// --- ${rel} ---\n${stripModuleSyntax(raw)}`);
  }

  const bundle = `(function(exports, patcher, assets, utils, metro, common, toasts, ui) {
"use strict";

${parts.join("\n\n")}

const __plugin = createPlugin({ patcher, assets, utils, metro, common, toasts, ui });
exports.onLoad = __plugin.onLoad;
exports.onUnload = __plugin.onUnload;
exports.settings = __plugin.settings;
exports.default = __plugin;
return exports;
})({}, vendetta.patcher, vendetta.ui.assets, vendetta.utils, vendetta.metro, vendetta.metro.common, vendetta.ui.toasts, vendetta.ui);
`;

  await mkdir(resolve("dist"), { recursive: true });
  const outJsPath = resolve("dist/index.js");
  await writeFile(outJsPath, bundle, "utf8");

  const manifest = JSON.parse(await readFile(resolve("manifest.json"), "utf8"));
  manifest.main = "index.js";
  manifest.hash = createHash("sha256").update(bundle).digest("hex");

  await writeFile(resolve("dist/manifest.json"), JSON.stringify(manifest, null, 2) + "\n", "utf8");
  console.log(`Built dist/index.js (${bundle.length} bytes)`);
  console.log(`Hash: ${manifest.hash}`);
}

build().catch((err) => {
  console.error(err);
  process.exit(1);
});
