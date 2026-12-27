// Applies the homepage edits for the internal-linking phase to index.html:
//   1. canonical in <head>
//   2. a "المنيو كامل" link -> /menu/ in BOTH navs (desktop header and mobile drawer)
//   3. the footer category list becomes ten real category URLs instead of four #menu anchors
// Idempotent: running it twice changes nothing. Fails loudly if a marker is missing
// rather than guessing, so a header restructure is caught before it ships.
//
//   node patch-index.mjs path/to/index.html [--write]

import { readFileSync, writeFileSync } from 'node:fs';
import { CATEGORIES } from './menu-data.mjs';

const file = process.argv[2];
const doWrite = process.argv.includes('--write');
if (!file) {
  console.error('usage: node patch-index.mjs index.html [--write]');
  process.exit(2);
}

const original = readFileSync(file, 'utf8');
let html = original;
const notes = [];

// 1. canonical
if (/rel="canonical"/.test(html)) {
  notes.push('canonical: already present, skipped');
} else if (/<\/head>/i.test(html)) {
  html = html.replace(/<\/head>/i, '<link rel="canonical" href="https://vitwar.pages.dev/">\n</head>');
  notes.push('canonical: added');
} else {
  console.error('FAIL: no </head> found');
  process.exit(1);
}

// 2. "المنيو كامل" -> /menu/ in every nav that carries the in-page menu link
const MENU_LINK = /(^[ \t]*)<a href="#menu">المنيو<\/a>\n/gm;
if (/href="\/menu\/"/.test(html)) {
  notes.push('nav /menu/: already present, skipped');
} else {
  const matches = html.match(MENU_LINK) || [];
  if (!matches.length) {
    console.error('FAIL: no nav marker found (<a href="#menu">المنيو</a>)');
    process.exit(1);
  }
  html = html.replace(MENU_LINK, (m, indent) => m + `${indent}<a href="/menu/">المنيو كامل</a>\n`);
  notes.push(`nav /menu/: added to ${matches.length} nav(s)`);
}

// 3. footer category list
const footerBlock = CATEGORIES.map((c) => `        <a href="/menu/${c.id}/">${c.ar}</a>`).join('\n');
const oldFooter =
  '        <a href="#menu">الوافل</a>\n' +
  '        <a href="#menu">طواجن وافل</a>\n' +
  '        <a href="#menu">براونيز</a>\n' +
  '        <a href="#menu">ميني بان كيك</a>';

if (html.includes(footerBlock)) {
  notes.push('footer categories: already patched, skipped');
} else if (html.includes(oldFooter)) {
  html = html.replace(oldFooter, footerBlock);
  notes.push('footer categories: replaced 4 anchors with 10 category URLs');
} else {
  console.error('FAIL: footer category block not found in the expected shape');
  process.exit(1);
}

// 4. official business number in the footer contact column, above the branch lines
const officialLine = '<a href="tel:+201022231335" dir="ltr">الرقم الرسمي · 01022231335</a>';
const branchFirst = '        <a href="tel:01066403999" dir="ltr">التجمع الأول · 01066403999</a>';
if (html.includes('01022231335')) {
  notes.push('footer official number: already present, skipped');
} else if (html.includes(branchFirst)) {
  html = html.replace(branchFirst, '        ' + officialLine + '\n' + branchFirst);
  notes.push('footer official number: added above the branch lines');
} else {
  console.error('FAIL: footer contact block not found in the expected shape');
  process.exit(1);
}

console.log(notes.join('\n'));
console.log(`\nbytes: ${Buffer.byteLength(original)} -> ${Buffer.byteLength(html)}`);

if (html === original) {
  console.log('no change');
  process.exit(0);
}

if (doWrite) {
  writeFileSync(file, html, 'utf8');
  console.log('written: ' + file);
} else {
  console.log('dry run (pass --write to apply)');
}
