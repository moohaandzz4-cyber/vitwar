/* Obfuscate the shipped site JS. Source stays readable in public/js; this runs
   at deploy time and writes the protected copies into the deploy directory.
   Not applied to sw.js (a service worker with precache paths) or functions/. */
import fs from "node:fs";
import path from "node:path";
import JavaScriptObfuscator from "javascript-obfuscator";
import { minify } from "terser";

const SRC = process.argv[2];
const OUT = process.argv[3];
const FILES = ["site.js", "panel.js", "fb.js", "account.js", "i18n.js", "menu-data.js",
  "zones.js", "badges.js", "events.js", "upd.js", "receipt.js", "menu-live.js"];

const opts = {
  compact: true,
  controlFlowFlattening: false,
  controlFlowFlatteningThreshold: 0.12,
  deadCodeInjection: false,
  stringArray: true,
  stringArrayThreshold: 0.75,
  stringArrayEncoding: [],
  stringArrayRotate: true,
  stringArrayShuffle: true,
  identifierNamesGenerator: "hexadecimal",
  renameGlobals: false,
  selfDefending: false,
  simplify: true,
  transformObjectKeys: false,
  unicodeEscapeSequence: false,
  target: "browser",
  disableConsoleOutput: false,
};

let total = 0, done = 0;
for (const f of FILES) {
  const from = path.join(SRC, f);
  if (!fs.existsSync(from)) continue;
  const raw = fs.readFileSync(from, "utf8");
  const min = await minify(raw, { module: true, compress: false, mangle: false, format: { comments: false } });
  const code = min.code || raw;
  const res = JavaScriptObfuscator.obfuscate(code, opts).getObfuscatedCode();
  fs.writeFileSync(path.join(OUT, f), res);
  const before = Buffer.byteLength(raw), after = Buffer.byteLength(res);
  total += after; done++;
  console.log(`${f}: ${before} -> ${after}`);
}
console.log(`obfuscated ${done} files, ${total} bytes`);
