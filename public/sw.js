const CACHE = "vitwar-v3";
const SHELL_CACHE = CACHE;

/* Everything the customer site needs to open with the network off. The page
   loads its modules through site.js, so a shell without them is a white screen:
   every local module is here, not only the ones index.html names. */
const CORE = [
  "/", "/index.html",
  "/css/app.css", "/css/controls.css", "/css/pages.css", "/css/motion.css", "/css/motion.css",
  "/js/site.js", "/js/fb.js", "/js/menu-data.js", "/js/menu-live.js", "/js/motion.js", "/js/motion.js",
  "/js/account.js", "/js/badges.js", "/js/events.js", "/js/i18n.js",
  "/js/upd.js", "/js/receipt.js", "/js/zones.js",
  "/assets/hero.webp", "/assets/logo.png", "/assets/logo-cream.png", "/assets/fonts/emoji7.woff2",
  "/assets/icon-192.png", "/assets/icon-512.png", "/assets/apple-touch-icon.png",
  "/manifest.webmanifest"
];
/* The panels get their own shells so staff can still open them offline. */
const PANELS = ["/admin/", "/admin/index.html", "/owner/", "/owner/index.html", "/css/panel.css", "/js/panel.js"];

// how long a navigation may wait for the network before the offline copy is used
const NAV_TIMEOUT_MS = 3500;

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(SHELL_CACHE)
      .then(c => c.addAll(CORE).catch(() => {})
        .then(() => c.addAll(PANELS).catch(() => {})))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

const FRESH_FIRST = /\/(js|css)\//;

/* Vitwar's own offline page: Arabic, the brand colours, and it says what to do
   rather than what went wrong. */
function offlinePage() {
  /* Matches the app's own no-connection screen: deep maroon, the plaque with the
     one-colour mark in cream, the same words, one gold action. */
  const html = `<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>فيتوار — مفيش اتصال بالنت</title>
<meta name="theme-color" content="#4B0919">
<style>
  *{box-sizing:border-box}
  html,body{margin:0;height:100%}
  body{background:radial-gradient(120% 80% at 50% 0%,#560E1E 0%,#4B0919 52%,#3C0713 100%);
    color:#FCFAFB;font-family:system-ui,-apple-system,"Segoe UI",Tahoma,sans-serif;
    display:flex;align-items:center;justify-content:center;padding:26px;text-align:center;min-height:100svh}
  .of{width:100%;max-width:330px;display:flex;flex-direction:column;align-items:center}
  .of__plaque{width:150px;height:150px;border-radius:36px;display:flex;align-items:center;justify-content:center;
    background:linear-gradient(180deg,rgba(255,255,255,.07),rgba(255,255,255,.02));
    border:1.5px solid rgba(216,169,75,.55);box-shadow:0 18px 40px -22px rgba(0,0,0,.85)}
  .of__plaque img{width:106px;height:auto;display:block}
  .of h1{font-size:22px;margin:26px 0 12px;letter-spacing:.01em}
  .of p{font-size:14.5px;line-height:1.95;color:rgba(252,250,251,.78);margin:0 0 26px}
  .of button{font:inherit;font-size:16px;font-weight:700;padding:13px 40px;border:0;border-radius:99px;
    background:#D8A94B;color:#3A0A14;box-shadow:0 16px 30px -18px rgba(0,0,0,.9)}
  .of button:active{transform:scale(.98)}
</style></head>
<body><div class="of">
  <div class="of__plaque"><img src="/assets/logo-cream.png" alt="Vitwar"></div>
  <h1>مفيش اتصال بالنت</h1>
  <p>فيتوار محتاج نت عشان يجيب المنيو والطلبات. اتأكد من الواي فاي أو الداتا وجرب تاني.</p>
  <button onclick="location.reload()">جرّب تاني</button>
</div></body></html>`;
  return new Response(html, { status: 503, statusText: "Offline", headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}

function shellFor(pathname) {
  if (pathname === "/" || pathname === "/index.html") return "/index.html";
  if (pathname.startsWith("/admin")) return "/admin/index.html";
  if (pathname.startsWith("/owner")) return "/owner/index.html";
  return null;
}

/* Network first, but never more than NAV_TIMEOUT_MS: on a slow connection the
   offline copy opens instead of the customer staring at nothing. */
async function navigate(req) {
  const url = new URL(req.url);
  const shell = shellFor(url.pathname);
  const cached = (shell ? await caches.match(shell) : null) || await caches.match("/index.html");
  const network = fetch(req).then((res) => {
    const copy = res.clone();
    caches.open(SHELL_CACHE).then(c => c.put(req, copy)).catch(() => {});
    return res;
  });
  if (!cached) {
    try { return await network; } catch (e) { return offlinePage(); }
  }
  return new Promise((resolve) => {
    let done = false;
    const finish = (r) => { if (!done) { done = true; resolve(r); } };
    const timer = setTimeout(() => finish(cached), NAV_TIMEOUT_MS);
    network.then((r) => { clearTimeout(timer); finish(r); }).catch(() => { clearTimeout(timer); finish(cached); });
  });
}

/* ---------- push ----------
   A message from the shop can reach the phone with the app closed. The send
   side is a plain data message, so this handler is the one that draws it: a
   push event with a listener never auto-shows, which means one message in,
   exactly one notification out.

   The payload is read tolerantly (FCM's notification shape or a bare data
   shape) so a change on the sending side cannot turn into a silent drop. */
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { try { d = { title: e.data.text() }; } catch (e2) { d = {}; } }
  const n = d.notification || {};
  const x = d.data || d;
  const title = n.title || x.title || "فيتوار";
  const body = n.body || x.body || "";
  const icon = n.icon || x.icon || "/assets/icon-192.png";
  const url = (d.fcmOptions && d.fcmOptions.link) || x.url || "/";
  const tag = x.tag || "vitwar";
  e.waitUntil(self.registration.showNotification(title, {
    body, icon, badge: "/assets/icon-192.png", dir: "rtl", lang: "ar",
    tag, renotify: true, data: { url }
  }));
});

/* Tapping the notification goes where the message points. If the site is
   already open in a tab, that tab is used rather than a second copy of it. */
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || "/";
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const c of all) {
      try {
        if (new URL(c.url).origin === location.origin) {
          await c.focus();
          if (c.navigate) { try { await c.navigate(url); } catch (err) {} }
          return;
        }
      } catch (err) {}
    }
    return self.clients.openWindow(url);
  })());
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;

  /* The API is never answered from this cache. /api/menu is the menu the shop
     publishes, and an old copy of it would show yesterday's prices until the
     next deploy: the page's own HTTP cache is the only cache it should have. */
  if (url.pathname.startsWith("/api/")) { e.respondWith(fetch(req)); return; }

  if (req.mode === "navigate") { e.respondWith(navigate(req)); return; }

  if (FRESH_FIRST.test(url.pathname)) {
    e.respondWith(
      fetch(req).then(r => { const copy = r.clone(); caches.open(CACHE).then(c => c.put(req, copy)).catch(() => {}); return r; })
        .catch(() => caches.match(req))
    );
    return;
  }

  e.respondWith(
    caches.match(req).then(hit => {
      const net = fetch(req).then(r => {
        if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(req, copy)).catch(() => {}); }
        return r;
      }).catch(() => hit);
      return hit || net;
    })
  );
});
