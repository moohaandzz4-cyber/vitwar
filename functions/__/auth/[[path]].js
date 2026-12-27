/* Firebase's auth handler served from our own origin.
 *
 * The handler lived on mohand-e526f.firebaseapp.com while the site runs on
 * vitwar.pages.dev. Browsers that partition storage per site would not let the
 * handler read the sign-in state the page wrote, and the round trip came back
 * as "missing initial state". Proxying /__/auth/* here puts the handler on the
 * same origin as the app, so the state is the same storage again.
 */
export async function onRequest(context) {
  const { request } = context;
  const url = new URL(request.url);
  const target = new URL(url.pathname + url.search, "https://mohand-e526f.firebaseapp.com");

  const headers = new Headers(request.headers);
  for (const h of ["host", "cf-connecting-ip", "cf-ray", "cf-visitor", "x-forwarded-proto", "x-real-ip"]) headers.delete(h);

  const init = { method: request.method, headers, redirect: "manual" };
  if (request.method !== "GET" && request.method !== "HEAD") init.body = await request.arrayBuffer();

  const res = await fetch(target.toString(), init);

  const out = new Headers(res.headers);
  out.delete("content-encoding"); // fetch hands us a decoded body
  out.delete("content-length");
  return new Response(res.body, { status: res.status, headers: out });
}
