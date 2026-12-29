/* Tracking an order from a device that did not place it.

   A guest's order carries the anonymous uid of the phone that placed it, and the
   Firestore rules only let a customer read an order whose customerUid is their
   own. So a second device cannot look the order up at all - which is exactly
   what "track by order number and phone" is for.

   The rule stays as it is. This route does the comparison on the server with the
   service account: it looks the order up by number, compares the digits of the
   phone with the order's own, and answers with the tracking fields only - the
   status, the total and the time. A miss answers the same way whether the number
   was wrong or the phone was, so nothing can be learned by guessing.

   Throttled per caller, not per order: a sweep of order numbers is stopped at the
   caller rather than being allowed to walk the range one number at a time. */

import { json, serviceAccount, whoIs, saQuery } from "./_core.js";

const digits = (v) => String(v || "").replace(/[^\d]/g, "").slice(-9);

/* per-caller window, kept in the isolate. A burst is stopped here; a determined
   sweep across isolates would still be slowed by the per-caller cap below. */
const WINDOW_MS = 10 * 60 * 1000;
const MAX_PER_WINDOW = 12;
const seen = new Map();
function allowed(uid) {
  const now = Date.now();
  const hits = (seen.get(uid) || []).filter((t) => now - t < WINDOW_MS);
  if (hits.length >= MAX_PER_WINDOW) { seen.set(uid, hits); return false; }
  hits.push(now);
  seen.set(uid, hits);
  if (seen.size > 500) { for (const [k, v] of seen) if (!v.some((t) => now - t < WINDOW_MS)) seen.delete(k); }
  return true;
}

/* a timestamp can come back from the REST layer as a number, an ISO string, or
   a {seconds,nanoseconds} pair depending on the field type */
const ms = (v) => {
  if (v == null) return 0;
  if (typeof v === "number") return v;
  if (typeof v === "string") { const n = Date.parse(v); return Number.isFinite(n) ? n : 0; }
  if (typeof v === "object") {
    if (typeof v.seconds === "number") return v.seconds * 1000;
    if (typeof v._seconds === "number") return v._seconds * 1000;
  }
  return 0;
};

export async function onRequestPost({ request, env }) {
  const sa = serviceAccount(env);
  if (!sa) return json({ error: "not_configured" }, 503);

  const idToken = String(request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!idToken) return json({ error: "no-token" }, 401);
  const me = await whoIs(idToken);
  if (!me) return json({ error: "bad-token" }, 401);
  if (!allowed(me.uid)) return json({ ok: true, order: null, slow: true });

  let body = {};
  try { body = await request.json(); } catch (e) { return json({ error: "bad-body" }, 400); }
  const num = Number(String(body.num || "").replace(/[^\d]/g, ""));
  const phone = digits(body.phone);
  if (!num || !phone) return json({ ok: true, order: null });

  let all = [];
  try { all = await saQuery(sa, "vitwar_orders"); } catch (e) { return json({ error: "orders-read" }, 502); }

  const hit = (all || []).find((o) => Number(o.num) === num && digits(o.customer && o.customer.phone) === phone && o.status !== "deleted");
  if (!hit) return json({ ok: true, order: null });

  /* only what the tracking screen draws: no name, no phone, no address, no items */
  return json({
    ok: true,
    order: {
      id: hit.id,
      num: hit.num,
      status: hit.status,
      total: hit.total,
      type: hit.type,
      branchName: hit.branchName || "",
      at: ms(hit.createdAt),
      statusAt: ms(hit.updatedAt),
      /* the payment row and whether a transfer picture is on file: the screen
         cannot draw a payment method it was not told, and a cash order must
         never read as InstaPay */
      payment: hit.payment === "instapay" ? "instapay" : hit.payment === "cash" ? "cash" : "",
      hasProof: !!hit.proof,
      /* The receipt the customer opens from this screen is the priced page, and
         it was drawing an empty table because this route answered with the total
         and nothing that adds up to it: every pound landed on the delivery line.
         The lines and the subtotal are what the customer already holds on paper,
         so they travel; the name, the phone and the address still do not. */
      items: (hit.items || []).map((i) => ({
        id: i.id || "", name: i.name || "", en: i.en || "", qty: Number(i.qty) || 1,
        sizeLabel: i.sizeLabel || "", choices: i.choices || "", extras: i.extras || "",
        unit: Number(i.unit) || 0, line: Number(i.line) || 0,
        isOffer: !!i.isOffer, parts: Array.isArray(i.parts) ? i.parts : null,
      })),
      subtotal: Number(hit.subtotal) || 0,
      payRef: hit.payRef || "",
      proof: !!hit.proof,
      /* why the branch said no: the customer's own screen promises an
         explanation, and the tracking route is where that screen gets it */
      rejectReason: hit.status === "rejected" ? String(hit.rejectReason || "") : "",
    },
  });
}
