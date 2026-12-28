/* Build the shipped tree: obfuscated JS, minified CSS, hashed file names, and a
   service worker whose precache list carries those same hashed names.

   Order matters and is the whole point of this file:
     1. work out the new name of every js and css file from the hash of its SOURCE
     2. rewrite every reference to them - import specifiers inside the modules,
        href/src in the HTML, and the precache list in sw.js
     3. only then obfuscate / minify, so nothing has to be rewritten inside
        obfuscated text (the obfuscator hides those strings in its string array)
     4. bump the cache name so an old worker can never serve a stale list
*/
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import JavaScriptObfuscator from 'javascript-obfuscator';
import { minify } from 'terser';

const SRC = process.argv[2] || '/workspace/vitwar/public';
const OUT = process.argv[3] || '/tmp/dist';
const VERSION = process.argv[4] || 'v0.0';
const SWCACHE = process.argv[5] || 'vitwar-v0';

const JS_FILES = ['site.js', 'panel.js', 'fb.js', 'account.js', 'i18n.js', 'menu-data.js',
  'zones.js', 'badges.js', 'events.js', 'upd.js', 'receipt.js', 'menu-live.js',
  'branchcopy.js', 'page-lang.js', 'i18n-en.js', 'push.js', 'motion.js', 'motion2.js'];

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 10);

fs.rmSync(OUT, { recursive: true, force: true });
fs.cpSync(SRC, OUT, { recursive: true });

// ---- 1. names
const map = new Map();           // old path -> new path
for (const f of JS_FILES) {
  const p = path.join(OUT, 'js', f);
  if (!fs.existsSync(p)) continue;
  map.set('/js/' + f, '/js/' + sha(fs.readFileSync(p)) + '.js');
}
const cssDir = path.join(OUT, 'css');
for (const f of fs.readdirSync(cssDir)) {
  if (!f.endsWith('.css')) continue;
  map.set('/css/' + f, '/css/' + sha(fs.readFileSync(path.join(cssDir, f))) + '.css');
}
console.log('files to hash:', map.size);

// ---- 2. rewrite every reference
const rewrite = (s) => {
  let out = s;
  for (const [from, to] of map) {
    out = out.split(from).join(to);
    const bare = from.replace(/^\//, '');
    out = out.split(bare).join(to.replace(/^\//, ''));
  }
  return out;
};

// html
let htmlCount = 0;
const walk = (dir) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { walk(p); continue; }
    if (!e.name.endsWith('.html')) continue;
    const s = fs.readFileSync(p, 'utf8');
    const r = rewrite(s);
    if (r !== s) { fs.writeFileSync(p, r); htmlCount++; }
  }
};
walk(OUT);
console.log('html rewritten:', htmlCount);

// js: import specifiers and any string that names one of our files
const relMap = [];
for (const [from, to] of map) {
  if (!from.startsWith('/js/')) continue;
  relMap.push(['./' + path.basename(from), './' + path.basename(to)]);
}
for (const f of JS_FILES) {
  const p = path.join(OUT, 'js', f);
  if (!fs.existsSync(p)) continue;
  let s = fs.readFileSync(p, 'utf8');
  s = rewrite(s);
  /* the modules import each other by relative name - ./fb.js and friends - and
     those have to be renamed too, or every import resolves to a file that no
     longer exists */
  for (const [from, to] of relMap) s = s.split("'" + from + "'").join("'" + to + "'").split('"' + from + '"').join('"' + to + '"');
  fs.writeFileSync(p, s);
}

// sw.js: the precache list and the cache name
const swPath = path.join(OUT, 'sw.js');
if (fs.existsSync(swPath)) {
  let s = fs.readFileSync(swPath, 'utf8');
  s = rewrite(s);
  s = s.replace(/const CACHE\s*=\s*"[^"]*"/, 'const CACHE = "' + SWCACHE + '"');
  s = s.replace(/vitwar-v\d+[a-z0-9]*/g, SWCACHE);
  fs.writeFileSync(swPath, s);
  console.log('sw precache rewritten');
}

// ---- 3. obfuscate js, minify css, then move to the hashed names
const opts = {
  compact: true, controlFlowFlattening: false, deadCodeInjection: false,
  stringArray: true, stringArrayThreshold: 0.75, stringArrayEncoding: [],
  stringArrayRotate: true, stringArrayShuffle: true, identifierNamesGenerator: 'hexadecimal',
  renameGlobals: false, selfDefending: false, simplify: true, transformObjectKeys: false,
  unicodeEscapeSequence: false, target: 'browser',
};

for (const [from, to] of map) {
  const src = path.join(OUT, from);
  if (!fs.existsSync(src)) continue;
  const dest = path.join(OUT, to);
  const isCss = from.endsWith('.css');
  if (isCss) {
    let s = fs.readFileSync(src, 'utf8');
    /* a stylesheet may @import another one by name, and those have to be
       renamed too or the browser asks for a file that no longer exists.
       The import is written as url("controls.css") - a bare name, no path -
       so the bare name is what has to be swapped, not just the full path. */
    s = rewrite(s);
    for (const [f2, t2] of map) {
      if (!f2.endsWith('.css')) continue;
      const ob = path.basename(f2), nb = path.basename(t2);
      if (ob === nb) continue;
      s = s.split('url("' + ob + '")').join('url("' + nb + '")')
           .split("url('" + ob + "')").join("url('" + nb + "')")
           .split('url(' + ob + ')').join('url(' + nb + ')');
    }
    s = s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ').replace(/\s*([{}:;,>])\s*/g, '$1').trim();
    fs.writeFileSync(dest, s);
  } else if (false) {
    /* nothing is copied verbatim any more: motion.js used to be, and it was the
       one readable file left in the precache list */
    fs.copyFileSync(src, dest);
  } else {
    const code = fs.readFileSync(src, 'utf8');
    let outCode;
    /* obfuscation cache: the same source always obfuscates the same way, and a
       build that gets cut off can resume instead of starting over */
    const key = crypto.createHash('sha256').update(code).digest('hex');
    const cacheFile = path.join('/tmp/obf-cache', key + '.js');
    fs.mkdirSync('/tmp/obf-cache', { recursive: true });
    if (fs.existsSync(cacheFile)) { outCode = fs.readFileSync(cacheFile, 'utf8'); }
    else {
      try { outCode = JavaScriptObfuscator.obfuscate(code, opts).getObfuscatedCode(); }
      catch (e) { console.log('obf failed, minifying instead:', from, String(e).slice(0, 80)); outCode = (await minify(code, { module: true })).code; }
      fs.writeFileSync(cacheFile, outCode);
    }
    fs.writeFileSync(dest, outCode);
  }
  if (src !== dest) fs.rmSync(src);
}
// ---- 4. VERIFY: every referenced asset exists in the output
// A stylesheet or module that is referenced but missing ships as a 404 and the
// page silently loses that layer. This makes the build fail instead.
{
  const missing = new Set();
  const walkRefs = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { walkRefs(p); continue; }
      if (!e.name.endsWith('.html')) continue;
      const s = fs.readFileSync(p, 'utf8');
      for (const m of s.matchAll(/(?:href|src)="(\/(?:css|js)\/[^"]+)"/g)) {
        if (!fs.existsSync(path.join(OUT, m[1]))) missing.add(m[1] + '  (from ' + path.relative(OUT, p) + ')');
      }
    }
  };
  walkRefs(OUT);
  if (missing.size) {
    console.error('BUILD BROKEN - referenced but not in the output:\n  ' + [...missing].join('\n  '));
    process.exit(1);
  }
  console.log('verified: every referenced css/js file exists');
}
console.log('built', OUT);
