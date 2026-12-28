/* A password reset for a customer who signed up with a mobile number.

   A mobile account is an email/password account whose address is derived from
   the number (010xxxxxxxx@mobile.vitwar.app). That address has no mailbox, so
   Firebase's own reset link can never arrive and "we sent you a message" would
   be a promise the system cannot keep.

   This route is the way out. The customer types the mobile, the route finds the
   account with the service account, and if the account carries an address the
   customer has actually confirmed, the reset goes there. The confirmation is
   read from Firebase's own record (emailVerified), never from a profile
   document or anything a page claims: an address that was typed but never
   confirmed gets no link, and the answer is the shop's number instead. */

import { json, serviceAccount, accessToken, PROJECT, API_KEY, saGet, saPatch, V } from "./_core.js";

const SHOP = "01022231335";
const MOBILE_DOMAIN = "mobile.vitwar.app";
const digits = (v) => String(v || "").replace(/\D/g, "");

/* The same address the page derives, so the two can never disagree about which
   account a number belongs to. */
function mobileEmail(m) {
  let d = digits(m);
  if (d.startsWith("0020")) d = d.slice(4);
  else if (d.startsWith("20") && d.length > 11) d = d.slice(2);
  if (!d.startsWith("0") && d.length === 10) d = "0" + d;
  return d + "@" + MOBILE_DOMAIN;
}

/* m•••@gmail.com - enough for the customer to recognise their own address,
   not enough to hand it to whoever typed the number. */
function mask(email) {
  const parts = String(email || "").split("@");
  return (parts[0] || "").slice(0, 1) + "•••@" + (parts[1] || "");
}

export async function onRequestPost({ request, env }) {
  const sa = serviceAccount(env);
  if (!sa) return json({ error: "not_configured" }, 503);

  const body = await request.json().catch(() => ({}));
  const mobile = digits(body.mobile);
  if (mobile.length < 9) return json({ error: "bad-mobile" }, 400);

  const at = await accessToken(sa);
  const r = await fetch("https://identitytoolkit.googleapis.com/v1/projects/" + PROJECT + "/accounts:lookup", {
    method: "POST",
    headers: { authorization: "Bearer " + at, "content-type": "application/json" },
    body: JSON.stringify({ email: [mobileEmail(mobile)] }),
  });
  if (!r.ok) return json({ error: "lookup" }, 502);
  const u = ((await r.json()).users || [])[0] || null;

  const confirmed = !!(
    u && u.emailVerified && u.email &&
    !new RegExp("@" + MOBILE_DOMAIN.replace(/\./g, "\\.") + "$", "i").test(u.email)
  );
  if (!confirmed) return json({ ok: true, sent: false, reason: "no_email", shop: SHOP });

  /* One link a minute per account. A reset is the one message an attacker could
     aim at somebody else's inbox, so the route does not become a way to flood
     it; the customer who really forgot only waits a minute. */
  const prof = await saGet(sa, "vitwar_customers/" + u.localId).catch(() => null);
  const last = prof && prof.lastResetAt ? Number(prof.lastResetAt) : 0;
  if (last && Date.now() - last < 60000) return json({ ok: true, sent: false, reason: "throttled", shop: SHOP });

  const sr = await fetch("https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=" + API_KEY, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ requestType: "PASSWORD_RESET", email: u.email }),
  });
  if (!sr.ok) return json({ ok: false, error: "send-failed" }, 502);

  await saPatch(sa, "vitwar_customers/" + u.localId, { lastResetAt: V.n(Date.now()) }, ["lastResetAt"]).catch(() => {});
  return json({ ok: true, sent: true, masked: mask(u.email) });
}
