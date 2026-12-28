/* GET /api/menu
   The menu, its categories and the shop's settings, as one document the customer
   site is served from. Written by /api/publish-menu whenever the panel saves.

   This is the whole point of the route: a customer page load costs no Firestore
   document reads at all, because it reads one cached document from the edge
   instead of 69 item documents and a settings document.

   Nothing here can leave the site without a menu. An empty, missing or unreadable
   document answers 503 with no-store, and the client falls through to the path it
   has always used, which ends at the list in menu-data.js. */

import { json } from "./_core.js";

const KEY = "menu:v1";
/* The edge holds the document for a minute. A publish is instant in KV, but a
   cached copy somewhere has to expire before it is seen; a minute is short enough
   that an edit shows up while the panel is still open, and long enough that a
   busy evening is a handful of KV reads rather than one per page load. */
/* A menu served stale is a wrong price on a customer's screen: the edge was still
   handing out yesterday's copy long after the shop had published a new one. So
   the copy is revalidated on every load instead of trusted for a minute:
   unchanged costs a 304, changed is fresh at once. */
const CACHE = "no-cache, must-revalidate";

export async function onRequestGet({ env, request }) {
  try {
    if (!env || !env.MENU_KV) return json({ ok: false, error: "no-binding" }, 503);
    const raw = await env.MENU_KV.get(KEY, "text");
    if (!raw) return json({ ok: false, error: "empty" }, 503);
    let stamp = "";
    try {
      stamp = String(JSON.parse(raw).stamp || "");
    } catch (e) {
      return json({ ok: false, error: "corrupt" }, 503);
    }
    const etag = '"' + (stamp || String(raw.length)) + '"';
    if (request.headers.get("if-none-match") === etag) {
      return new Response(null, { status: 304, headers: { etag, "cache-control": CACHE } });
    }
    return new Response(raw, {
      status: 200,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": CACHE,
        etag,
      },
    });
  } catch (e) {
    return json({ ok: false, error: "kv-error" }, 503);
  }
}

export async function onRequest({ request, env }) {
  if (request.method === "GET" || request.method === "HEAD") return onRequestGet({ env, request });
  return json({ ok: false, error: "method" }, 405);
}
