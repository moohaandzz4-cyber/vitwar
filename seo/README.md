# Vitwar — crawlable menu pages (internal-linking phase)

Everything here is generated from the site's own data modules (`js/menu-data.js`, `js/zones.js`).
No prices, names, phone numbers or delivery areas are invented. Addresses and opening hours are
deliberately absent because they are not confirmed yet.

## What is in this bundle

    out/                          <- copy the CONTENTS into the deploy root (next to index.html)
      menu/index.html             hub: all ten categories
      menu/<category>/index.html  10 category pages with every item, description, size and price
      branches/tagamoa-1/         2 branch pages (delivery area + phone + how to order)
      branches/tagamoa-5/
      css/pages.css               all styling for these pages (no change to app.css)
      robots.txt
      sitemap.xml                 15 URLs
    build.mjs                     generator (run with `node build.mjs`)
    menu-data.mjs, zones.mjs      copies of the site's data modules the generator reads
    README.md

## Deploy

1. Copy the contents of `out/` into the site root, so that `/menu/waffles/` resolves to
   `menu/waffles/index.html`. Nothing in `index.html`, `css/app.css` or `build3/` is touched.
2. Deploy as usual.

Regenerating: prices are baked into the HTML on purpose (that is the whole point — Google can read
them). Whenever `menu-data.js` changes, copy the new file over `menu-data.mjs`, run `node build.mjs`,
and redeploy `out/`. Add this to the deploy script so the pages never drift from the real menu.

## Still to come (not in this bundle)

- **Homepage patch (held on purpose):** the header nav, the footer category list and the head
  canonical on `index.html`. Until that lands the new pages are reachable only through the sitemap,
  not through site navigation. That patch is the piece that completes the internal linking.
- **Branch address + opening hours:** both branch pages say "delivery inside the neighbourhood,
  or pick up from the branch" and carry the branch phone, but no street address and no hours,
  because neither is confirmed.
- **Structured data:** BreadcrumbList is on every generated page. Restaurant/LocalBusiness, Menu and
  Product markup wait for the confirmed branch list, official number and hours.
- **Item pages** for the items people search by name (نوتيلا، لوتس، كيندر، فستق، أوريو...).

## Notes for whoever deploys

- `robots.txt`: if Cloudflare's "managed robots.txt" is enabled on the project, it will override this
  file. Turn that off, or the file will not take effect.
- `/build3/` is disallowed in robots.txt until it replaces `/build`.
- Every generated page carries a self-referencing canonical, a unique title and description, one H1,
  a visible breadcrumb and a matching BreadcrumbList. No page is more than two clicks from `/menu/`.

## Round 2 (category pages, Dec 26)

Each category page now carries its own copy rather than only a shared template: an
explainer block written for that category and a short FAQ, both drawn from menu-data.js
and from facts the owner supplied (hours, payment methods, delivery areas). Nothing about
portions, sourcing or seasons is claimed.

Each category page also emits Menu structured data (`Menu` > `MenuSection` > `MenuItem`
with one `Offer` per size), alongside the existing BreadcrumbList. The shop-level
`Restaurant` blocks on the branch pages are unchanged.

`extras-copy.mjs` holds that per-category copy. Edit it there, not in build.mjs.

Measured visible text per page after the change (plain fetch, no JS):
waffles 2980, brownies 2401, mini 2349, extras 2175, casseroles 2035, miniclassic 1752,
konafa 1511, classic 1394, cheesecake 1147, drinks 1061 characters.

## Static first screen for the homepage menu (index.html)

`menu-first-screen.html` is pasted **inside** the empty `<div id="menuBody"></div>` in
index.html, so the raw HTML always carries products:

    <div id="menuBody">
      ...contents of menu-first-screen.html...
    </div>

`renderMenu()` sets `innerHTML` on that same div, so when js/site.js works it replaces the
block with the interactive version. If the script fails, the visitor and Google still get
17 items with names, descriptions, images and prices, plus links to all ten categories.
Regenerate it with `node gen-first-screen.mjs` after a menu change.

## Item pages (Dec 27)

13 dish pages under /menu/<category>/<item>/, chosen from Google autocomplete for Egypt in
Arabic rather than from guesses: وافل نوتيلا ولوتس، وافل نوتيلا وفواكه، وافل نوتيلا موز،
وافل نوتيلا وايت، وافل أوريو، وافل كيندر، وافل شوكولاتة، طاجن وافل نوتيلا، طاجن وافل لوتس،
براونيز نوتيلا، ميني بان كيك شوكولاتة، ميني بان كيك فستق.

Each carries a MenuItem block with one Offer per size, a BreadcrumbList, a unique lead line,
the ingredient list from menu-data.js, a price card per size, links to siblings and both
branches. Titles and H1s are written in the query form ("طاجن وافل نوتيلا"), not the menu form.

The list lives in items-copy.mjs (ITEM_PICK + ITEM_LEAD). Adding one: add its id there and
rebuild; sibling links only point at items that have a page, so nothing 404s.
Sitemap now emits 27 URLs.
