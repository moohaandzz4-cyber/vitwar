/* English on the generated pages.
 *
 * /menu/, /menu/<section>/ and /branches/<branch>/ are written out as static
 * Arabic HTML, and nothing in them runs JavaScript. This file is the only thing
 * they load: it reads the same language choice the storefront keeps, flips the
 * page to LTR, swaps the copy through the shop's own dictionary, and puts a
 * language switch in the header so a visitor who lands here from a search can
 * change it without going back to the site first.
 *
 * Nothing here rewrites the Arabic: the HTML stays exactly as the shop wrote it,
 * which is what search engines read. English is a rendering on top.
 */
import { initLang, setLang, isEN, t, localizeDom } from "./i18n.js";

const norm = (s) => String(s == null ? "" : s).replace(/\s+/g, " ").trim();

/* the words that live in the head rather than the body */
function localizeHead() {
  const title = norm(document.title);
  const titleEn = t(title);
  if (titleEn !== title) document.title = titleEn;
  [["meta[name=description]", "content"], ["meta[property='og:title']", "content"],
   ["meta[property='og:description']", "content"], ["meta[name='twitter:title']", "content"],
   ["meta[name='twitter:description']", "content"]].forEach(([sel, attr]) => {
    const el = document.querySelector(sel);
    if (!el) return;
    const v = norm(el.getAttribute(attr));
    const en = t(v);
    if (en !== v) el.setAttribute(attr, en);
  });
}

/* The switch sits in the header, where the storefront keeps it, and it is the
   same control: it sets the same choice and reloads, so the two never disagree. */
function addSwitch() {
  const host = document.querySelector(".pg-top__in") || document.querySelector(".pg-top");
  if (!host || host.querySelector(".pg-lang")) return;
  const a = document.createElement("button");
  a.type = "button";
  a.className = "pg-lang";
  a.textContent = isEN() ? "عربي" : "EN";
  a.setAttribute("aria-label", isEN() ? "العربية" : "English");
  a.onclick = () => { setLang(isEN() ? "ar" : "en"); location.reload(); };
  host.appendChild(a);
}

initLang();
if (isEN()) {
  localizeDom(document.body);
  localizeHead();
}
addSwitch();
