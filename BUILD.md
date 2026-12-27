# Building and shipping Vitwar

Production is **https://vitwar.pages.dev**, a Cloudflare Pages project with Functions.
The live build is a built bundle: obfuscated JS, minified CSS, hashed file names.
What is in this repo is the **source** — the files a person edits — plus the build
step that turns them into what is actually served.

## Layout

- `public/` — the site source: pages, `css/`, `js/` (readable modules), `assets/`,
  `vendor/`, the generated menu pages under `menu/`, `admin/`, `owner/`.
- `functions/api/` — the Cloudflare Functions (`menu`, `publish-menu`, `revenue`,
  `push`, `tg`, `maplink`). `_core.js` holds the shared helpers.
- `seo/` — the generator for the 27 static menu pages. `regen.sh` rebuilds them
  from `js/menu-data.js` and the live settings, then splices the home page's
  first screen back in.
- `tools/build_obf.mjs` — the build. `tools/obf.mjs` — the JS obfuscator alone.
- `firestore.rules` — the ruleset as released, for restoring the database rules.

## Build

```
node tools/build_obf.mjs public dist v6.153 vitwar-v276
```

Arguments: source dir, output dir, version, service-worker cache name.

What it does, in this order (the order matters):

1. Works out a new hashed name for every file in `js/` and `css/` from the hash of
   its source.
2. Rewrites every reference to them: `href`/`src` in the HTML, **relative import
   specifiers inside the modules** (`./fb.js`), and the precache list in `sw.js`.
   CSS `@import url("controls.css")` is written as a bare name and is rewritten
   too — missing either of those two breaks the site silently.
3. Obfuscates the JS (and minifies the CSS), then writes it under the hashed name.
4. Sets the service-worker cache name to the one passed in, so an old worker can
   never serve a stale list against renamed files.

`js/motion.js` is copied byte for byte, only renamed: it is the file that was
reviewed and approved.

## Deploy

```
cd dist
sed -i 's/content="v[0-9][0-9.p]*"/content="v6.153"/' index.html admin/index.html owner/index.html
npx wrangler pages deploy . --project-name vitwar --branch main --commit-dirty=true
```

Always deploy the built output, never `public/` directly — `public/` holds readable
source and readable file names.

Before promoting a build, deploy it to a review branch first
(`--branch review`) and pass it there: a cold 390px load, add to cart with nothing
touched, the sauce item's label, the empty cart, checkout step two, the reveal with
nothing stuck, no console errors, view source clean, and an offline reload that
still opens the app shell.

## Menu data

Prices and items live in Firestore (`vitwar_menu`, `vitwar_cats`, `vitwar_extras`)
and in `public/js/menu-data.js` as the offline fallback. A menu change means both,
then `seo/regen.sh`, because the prices are baked into the static pages.

## Rules

Firestore rules are shared with another project on the same database. Read the live
ruleset before editing, diff it, release, then read it back. Never deploy a rules
file from the repo without that check.
