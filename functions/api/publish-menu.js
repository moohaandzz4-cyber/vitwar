/* POST /api/publish-menu
   Rebuilds the document customers are served from: the menu, its categories, the
   add-ons and the shop's settings, read fresh from Firestore and written to KV.

   The panel asks for this after it saves an item, a category or a setting, and
   never waits for the answer - a save must not depend on a publish. What is
   published is always what the database holds at that moment, never what a
   browser believes it holds, so a panel looking at a filtered list cannot
   publish half a menu.

   Who may ask: a real Firebase ID token, and a staff document, exactly as the
   revenue route checks. Any staff member may ask, owner or branch admin, because
   publishing writes nothing to Firestore and can only restate what the caller
   could already read.

   Safety: an empty menu is refused rather than written. The route can fail; it
   can never empty the shop. */

import { json, serviceAccount, saGet, saQuery, whoIs } from "./_core.js";

const KEY = "menu:v1";

/* A document as the browser will see it: no REST bookkeeping. */
function clean(doc) {
  const o = {};
  for (const k of Object.keys(doc || {})) {
    if (k === "_name" || k === "updateTime") continue;
    o[k] = doc[k];
  }
  return o;
}

/* Everything in a collection, page by page. The menu is 69 documents today and
   the page size is 300, so this is one request; the loop is here so that a menu
   that grows past the page size does not quietly publish its first 300 items. */
async function all(sa, collectionId) {
  const seen = new Map();
  let cursor = null;
  for (let page = 0; page < 20; page++) {
    const docs = await saQuery(sa, collectionId, cursor);
    for (const d of docs) if (!seen.has(d.id)) seen.set(d.id, d);
    if (docs.length < 300) break;
    cursor = docs[docs.length - 1]._name || null;
    if (!cursor) break;
  }
  return [...seen.values()];
}

export async function onRequestPost({ request, env }) {
  const auth = request.headers.get("authorization") || "";
  const idToken = auth.replace(/^Bearer\s+/i, "");
  if (!idToken) return json({ ok: false, error: "no-token" }, 401);

  const me = await whoIs(idToken);
  if (!me) return json({ ok: false, error: "bad-token" }, 401);

  const sa = serviceAccount(env);
  if (!sa) return json({ ok: false, error: "no-service-account" }, 500);
  if (!env.MENU_KV) return json({ ok: false, error: "no-binding" }, 500);

  let staff = null;
  try {
    staff = await saGet(sa, "vitwar_staff/" + me.uid);
  } catch (e) {
    return json({ ok: false, error: "staff-read" }, 502);
  }
  if (!staff) return json({ ok: false, error: "not-staff" }, 403);

  let items = [], cats = [], extras = [], settings = {};
  try {
    items = await all(sa, "vitwar_menu");
    cats = await all(sa, "vitwar_cats");
    extras = await all(sa, "vitwar_extras");
    settings = (await saGet(sa, "vitwar_settings/app")) || {};
  } catch (e) {
    return json({ ok: false, error: String(e.message || e) }, 502);
  }

  /* Never publish nothing. If the read came back empty the shop keeps serving
     the copy it already has. */
  if (!items.length) return json({ ok: false, error: "empty-menu" }, 409);

  const payload = {
    v: 1,
    stamp: new Date().toISOString(),
    items: items.map(clean),
    cats: cats.map(clean),
    extras: extras.map(clean),
    settings: clean(settings),
  };
  const body = JSON.stringify(payload);
  try {
    await env.MENU_KV.put(KEY, body);
  } catch (e) {
    return json({ ok: false, error: "kv-write" }, 502);
  }
  return json({ ok: true, items: payload.items.length, cats: payload.cats.length, extras: payload.extras.length, bytes: body.length, stamp: payload.stamp });
}

export async function onRequest({ request, env }) {
  if (request.method === "POST") return onRequestPost({ request, env });
  return json({ ok: false, error: "method" }, 405);
}
