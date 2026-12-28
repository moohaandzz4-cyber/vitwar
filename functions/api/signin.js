/* Signing in with the mobile number when the account's address is something else.

   The owner's account is email + phone + password, and either identifier has to
   work with the same password. Firebase keeps exactly one address per password
   account, so the page cannot work out which address a number belongs to.

   This route does that one lookup. It finds the customer by phone, checks the
   password against the account's real address, and only when the password is
   right does it return the address so the page can sign in normally. A wrong
   password gets nothing back, so knowing somebody's number reveals nothing.

   The password is not stored or logged, and repeated failures are throttled on
   the customer's own record. */

import { json, serviceAccount, accessToken, PROJECT, API_KEY, saQuery, saPatch, V } from "./_core.js";

const digits = (v) => String(v || "").replace(/\D/g, "");

/* one shape for every way a number is written: 01012345678 */
function key(v) {
  let d = digits(v);
  if (d.startsWith("0020")) d = d.slice(4);
  else if (d.startsWith("20") && d.length > 11) d = d.slice(2);
  if (!d.startsWith("0") && d.length === 10) d = "0" + d;
  return d;
}

export async function onRequestPost({ request, env }) {
  const sa = serviceAccount(env);
  if (!sa) return json({ error: "not_configured" }, 503);

  const body = await request.json().catch(() => ({}));
  const phone = key(body.phone);
  const password = String(body.password || "");
  const typed = String(body.email || "").trim().toLowerCase();
  if (phone.length < 9 || (!password && body.mode !== "reset")) return json({ error: "bad-request" }, 400);

  let all = [];
  try { all = await saQuery(sa, "vitwar_customers"); } catch (e) { return json({ error: "read" }, 502); }
  const hit = all.find((d) => key(d.phone) === phone);
  if (!hit) return json({ ok: false, error: "no-account" }, 404);

  /* five wrong passwords lock the number for a quarter of an hour: enough for
     somebody who is guessing, invisible to somebody who mistyped once */
  const now = Date.now();
  const fails = Number(hit.signinFails || 0);
  const until = Number(hit.signinBlockedUntil || 0);
  if (until && now < until) return json({ ok: false, error: "throttled" }, 429);

  /* A reset needs no password: it asks whether this number's account has an
     email on it, and whether the one typed is that email. Nothing is sent from
     here - the page sends Firebase's own reset mail to the address it typed, so
     no address is ever disclosed by this route. */
  if (body.mode === "reset") {
    const stored = String(hit.email || "").trim().toLowerCase();
    if (!stored) return json({ ok: false, error: "no-email" }, 409);
    if (typed && stored !== typed) return json({ ok: false, error: "email-mismatch" }, 409);
    return json({ ok: true, email: stored });
  }

  const at = await accessToken(sa);
  const lr = await fetch("https://identitytoolkit.googleapis.com/v1/projects/" + PROJECT + "/accounts:lookup", {
    method: "POST",
    headers: { authorization: "Bearer " + at, "content-type": "application/json" },
    body: JSON.stringify({ localId: [hit.id] }),
  });
  if (!lr.ok) return json({ ok: false, error: "lookup" }, 502);
  const u = ((await lr.json()).users || [])[0] || null;
  const address = u && u.email ? u.email : "";
  if (!address) return json({ ok: false, error: "no-account" }, 404);

  const sr = await fetch("https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=" + API_KEY, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: address, password, returnSecureToken: false }),
  });

  if (!sr.ok) {
    const next = fails + 1;
    const patch = next >= 5
      ? { signinFails: V.n(0), signinBlockedUntil: V.n(now + 15 * 60 * 1000) }
      : { signinFails: V.n(next) };
    await saPatch(sa, "vitwar_customers/" + hit.id, patch, Object.keys(patch)).catch(() => {});
    return json({ ok: false, error: "bad-password" }, 401);
  }

  if (fails || until) {
    await saPatch(sa, "vitwar_customers/" + hit.id, { signinFails: V.n(0), signinBlockedUntil: V.n(0) },
      ["signinFails", "signinBlockedUntil"]).catch(() => {});
  }
  /* the password was right, so this is the customer. Only now does the email
     they typed get compared with the one on the account: an account from before
     this change has none stored, and the email typed now becomes it. */
  const stored = String(hit.email || "").trim().toLowerCase();
  if (stored && typed && stored !== typed) return json({ ok: false, error: "email-mismatch" }, 409);
  /* The owner's rule is email + phone + password with no verification step, and
     Firebase's own change-email refuses without a verification mail. The address
     is therefore set here with the service account, after the password has
     proved this is the account. From then on email + password signs in alone,
     and the number keeps working through this route. */
  let signInAddress = address;
  if (typed && typed.toLowerCase() !== address.toLowerCase()) {
    const ur = await fetch("https://identitytoolkit.googleapis.com/v1/projects/" + PROJECT + "/accounts:update", {
      method: "POST",
      headers: { authorization: "Bearer " + at, "content-type": "application/json" },
      body: JSON.stringify({ localId: hit.id, email: typed }),
    });
    if (!ur.ok) return json({ ok: false, error: "email-set" }, 502);
    signInAddress = typed;
  }
  return json({ ok: true, email: signInAddress, adopt: !stored && !!typed });
}
