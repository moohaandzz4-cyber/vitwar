/* "Which state is this account's email in?" - asked before anyone is signed in.

   Both the site and the native app need to tell four cases apart to show the
   right sentence, and neither can read it themselves: the rules refuse a read
   before sign-in, and a record's id is the uid, so there is nothing to look up
   by number from a client.

   The answer is a state and nothing else. No password is involved because
   nothing is being granted here - no sign-in, no reset, no mail. No address is
   returned either: the caller typed the address it is asking about, so it
   already knows it.

   What this does disclose, plainly: whether a given number has an account, and
   whether a given address is the one on it. That is the minimum needed for the
   message, and it is why nothing else comes back with it. */

import { json, serviceAccount, saQuery } from "./_core.js";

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
  if (!sa) return json({ state: "unavailable" }, 503);

  const body = await request.json().catch(() => ({}));
  const phone = key(body.phone);
  const email = String(body.email || "").trim().toLowerCase();
  if (phone.length < 9) return json({ state: "unknown-number" });

  let all = [];
  try { all = await saQuery(sa, "vitwar_customers"); } catch (e) { return json({ state: "unavailable" }, 502); }
  const hit = all.find((d) => key(d.phone) === phone);
  if (!hit) return json({ state: "unknown-number" });

  const stored = String(hit.email || "").trim().toLowerCase();
  if (!stored) return json({ state: "no-email" });
  if (email && stored !== email) return json({ state: "email-mismatch" });
  return json({ state: "ok" });
}
