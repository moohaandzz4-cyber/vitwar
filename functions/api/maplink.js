/* Follows a maps.app.goo.gl short link and returns the coordinates in the
   destination. The owner should never type a latitude. */
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function parseLL(u) {
  const pats = [
    /@(-?\d{1,3}\.\d{3,}),(-?\d{1,3}\.\d{3,})/,
    /!3d(-?\d{1,3}\.\d{3,})!4d(-?\d{1,3}\.\d{3,})/,
    /[?&](?:q|query|ll|sll|center|destination|daddr)=(-?\d{1,3}\.\d{3,}),(-?\d{1,3}\.\d{3,})/,
  ];
  for (const re of pats) { const m = String(u).match(re); if (m) return [m[1], m[2]]; }
  return null;
}

export async function onRequestGet({ request }) {
  const raw = new URL(request.url).searchParams.get("u") || "";
  const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json", "cache-control": "no-store" } });
  if (!/^https?:\/\//i.test(raw)) return json({ error: "bad-url" }, 400);
  let cur = raw, hops = 0;
  try {
    while (hops++ < 6) {
      const r = await fetch(cur, { redirect: "manual", headers: { "user-agent": UA, "accept-language": "ar-EG,ar;q=0.9,en;q=0.8" } });
      const loc = r.headers.get("location");
      if (r.status >= 300 && r.status < 400 && loc) { cur = new URL(loc, cur).toString(); continue; }
      break;
    }
  } catch (e) {
    return json({ error: "unreachable", url: cur }, 502);
  }
  const ll = parseLL(cur);
  return json({ url: cur, lat: ll ? ll[0] : null, lng: ll ? ll[1] : null });
}
