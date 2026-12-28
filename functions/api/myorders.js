/* The customer's own order list, by mobile number as well as by uid.

   A customer can order as a guest and only later make an account. That guest
   order was written under the anonymous uid, and the Firestore rules only let a
   customer read an order whose customerUid is their own - so the page cannot
   even look it up to see whether the phone number matches. This route does the
   lookup with the service account, after checking the caller's token, and
   returns only the orders carrying the phone number on that caller's own
   profile. Nothing else is disclosed: no other customer's orders, no staff data. */

import { json, serviceAccount, whoIs, saGet, saQuery } from "./_core.js";

const digits = (v) => String(v || "").replace(/[^\d]/g, "");

export async function onRequestPost({ request, env }) {
  const sa = serviceAccount(env);
  if (!sa) return json({ error: "not_configured" }, 503);

  const idToken = String(request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!idToken) return json({ error: "no-token" }, 401);
  const me = await whoIs(idToken);
  if (!me) return json({ error: "bad-token" }, 401);

  const profile = await saGet(sa, "vitwar_customers/" + encodeURIComponent(me.uid)).catch(() => null);
  const phone = digits(profile && profile.phone);
  if (!phone) return json({ ok: true, orders: [] });

  let all = [];
  try { all = await saQuery(sa, "vitwar_orders"); } catch (e) { return json({ error: "orders-read" }, 502); }

  const mine = all
    .filter((o) => digits(o.customer && o.customer.phone) === phone)
    .filter((o) => o.status !== "deleted")
    .map((o) => ({ id: o.id, num: o.num, total: o.total, status: o.status, at: o.createdAt ? Date.parse(o.createdAt) : 0 }))
    .sort((a, b) => (b.at || 0) - (a.at || 0))
    .slice(0, 20);

  return json({ ok: true, orders: mine });
}
